import {
  cleanupOldAiUsageLogs,
  cleanupOldGeminiKeyEvents,
  deleteAdminQueryCacheEntry,
  listAdminQueryEmbeddingCache,
  purgeAdminQueryCache,
  recordAdminAuditLog,
} from "@lamarin/db";
import { z } from "zod";
import { requireAdmin } from "@/lib/auth";
import {
  apiError,
  apiSuccess,
  generateRequestId,
  parseJsonBody,
  ServerTiming,
} from "@/lib/http/response";
import {
  type CheckRateLimitResult,
  checkRateLimit,
  rateLimitExceededResponse,
} from "@/lib/rate-limit";
import { assertSameOrigin, buildOriginErrorResponse } from "@/lib/security";

export const dynamic = "force-dynamic";

const ADMIN_CACHE_RATE_LIMIT = 60 as const;
const ADMIN_CACHE_WINDOW_SECONDS = 60 as const;

const maintenanceActionSchema = z
  .object({
    action: z.enum(["cleanup_expired", "flush_all", "cleanup_key_events", "cleanup_usage_logs"]),
    retentionDays: z.number().int().min(1).max(365).optional(),
  })
  .strict();

function parseCacheStatusFilter(raw: string | null): "all" | "active" | "expired" {
  if (raw === "active" || raw === "expired") {
    return raw;
  }
  return "all";
}

export async function GET(req: Request) {
  const requestId = generateRequestId();
  const timing = new ServerTiming();

  const auth = await timing.measure("auth", () => requireAdmin(requestId));
  if (!auth.ok) {
    return auth.response;
  }

  let rl: CheckRateLimitResult;
  try {
    rl = await timing.measure("ratelimit", () =>
      checkRateLimit({
        bucketKey: ["api", "admin", "ai-usage", "search-cache", "get", auth.user.userId].join(":"),
        limit: 90,
        windowSeconds: ADMIN_CACHE_WINDOW_SECONDS,
      }),
    );
  } catch {
    return apiError({
      code: "INTERNAL_ERROR",
      status: 503,
      message: "Layanan pembatas permintaan admin sementara tidak tersedia.",
      requestId,
      timing,
    });
  }

  if (!rl.allowed) {
    return rateLimitExceededResponse(rl, "Terlalu banyak permintaan daftar Cache L2.", requestId);
  }

  const url = new URL(req.url);
  const q = url.searchParams.get("q")?.trim() ?? "";
  const status = parseCacheStatusFilter(url.searchParams.get("status"));
  const pageRaw = Number.parseInt(url.searchParams.get("page") ?? "1", 10);
  const limitRaw = Number.parseInt(url.searchParams.get("limit") ?? "25", 10);

  try {
    const result = await timing.measure("db.admin.searchCache.list", () =>
      listAdminQueryEmbeddingCache({
        q: q.length > 0 ? q.slice(0, 120) : null,
        status,
        page: Number.isFinite(pageRaw) ? pageRaw : 1,
        limit: Number.isFinite(limitRaw) ? limitRaw : 25,
      }),
    );

    return apiSuccess(result, {
      requestId,
      timing,
      headers: {
        ...rl.headers,
        "Cache-Control": "private, no-store",
      },
    });
  } catch {
    return apiError({
      code: "INTERNAL_ERROR",
      status: 500,
      message: "Gagal memuat daftar cache embedding L2.",
      requestId,
      timing,
    });
  }
}

export async function POST(req: Request) {
  const requestId = generateRequestId();
  const timing = new ServerTiming();

  const originCheck = assertSameOrigin(req);
  if (!originCheck.ok) {
    return buildOriginErrorResponse(originCheck.reason, requestId);
  }

  const auth = await timing.measure("auth", () => requireAdmin(requestId));
  if (!auth.ok) {
    return auth.response;
  }

  let rl: CheckRateLimitResult;
  try {
    rl = await timing.measure("ratelimit", () =>
      checkRateLimit({
        bucketKey: ["api", "admin", "ai-usage", "search-cache", "post", auth.user.userId].join(":"),
        limit: ADMIN_CACHE_RATE_LIMIT,
        windowSeconds: ADMIN_CACHE_WINDOW_SECONDS,
      }),
    );
  } catch {
    return apiError({
      code: "INTERNAL_ERROR",
      status: 503,
      message: "Layanan pembatas permintaan admin sementara tidak tersedia.",
      requestId,
      timing,
    });
  }

  if (!rl.allowed) {
    return rateLimitExceededResponse(rl, "Terlalu banyak aksi pemeliharaan cache AI.", requestId);
  }

  const parsed = await parseJsonBody(req, maintenanceActionSchema, {
    maxBytes: 4_096,
    requestId,
  });
  if (!parsed.ok) {
    return parsed.response;
  }

  try {
    if (parsed.data.action === "cleanup_key_events") {
      const retentionDays = parsed.data.retentionDays ?? 30;
      const deletedCount = await timing.measure("db.admin.keyEvents.cleanup", () =>
        cleanupOldGeminiKeyEvents(retentionDays),
      );

      await recordAdminAuditLog({
        adminUserId: auth.user.userId,
        adminEmail: auth.user.email,
        action: "ai.key_events_cleanup",
        targetType: "ai_cache",
        targetId: "gemini_key_events",
        targetLabel: `Log Kunci Gemini (>${retentionDays} hari)`,
        summary: `Membersihkan ${deletedCount} log kendala kunci Gemini lebih lama dari ${retentionDays} hari`,
        metadataJson: { retentionDays, deletedCount },
      }).catch(() => undefined);

      return apiSuccess(
        { action: "cleanup_key_events", deletedCount, retentionDays },
        {
          requestId,
          timing,
          headers: {
            ...rl.headers,
            "Cache-Control": "private, no-store",
          },
        },
      );
    }

    if (parsed.data.action === "cleanup_usage_logs") {
      const retentionDays = parsed.data.retentionDays ?? 90;
      const deletedCount = await timing.measure("db.admin.aiUsageLogs.cleanup", () =>
        cleanupOldAiUsageLogs(retentionDays),
      );

      await recordAdminAuditLog({
        adminUserId: auth.user.userId,
        adminEmail: auth.user.email,
        action: "ai.logs_cleanup",
        targetType: "ai_cache",
        targetId: "ai_usage_logs",
        targetLabel: `Log Eksekusi AI (>${retentionDays} hari)`,
        summary: `Membersihkan ${deletedCount} baris ai_usage_logs lebih lama dari ${retentionDays} hari`,
        metadataJson: { retentionDays, deletedCount },
      }).catch(() => undefined);

      return apiSuccess(
        { action: "cleanup_usage_logs", deletedCount, retentionDays },
        {
          requestId,
          timing,
          headers: {
            ...rl.headers,
            "Cache-Control": "private, no-store",
          },
        },
      );
    }

    const mode = parsed.data.action === "flush_all" ? "all" : "expired";
    const purged = await timing.measure("db.admin.searchCache.purge", () =>
      purgeAdminQueryCache(mode),
    );

    await recordAdminAuditLog({
      adminUserId: auth.user.userId,
      adminEmail: auth.user.email,
      action: "ai.cache_cleanup",
      targetType: "ai_cache",
      targetId: "query_embedding_cache",
      targetLabel: mode === "all" ? "Flush Semua Cache L2" : "Bersihkan Cache L2 Expired",
      summary: `Menghapus ${purged.deletedCount} entri cache L2 AI Search (mode: ${mode})`,
      metadataJson: { mode, deletedCount: purged.deletedCount },
    }).catch(() => undefined);

    return apiSuccess(
      { action: parsed.data.action, ...purged },
      {
        requestId,
        timing,
        headers: {
          ...rl.headers,
          "Cache-Control": "private, no-store",
        },
      },
    );
  } catch {
    return apiError({
      code: "INTERNAL_ERROR",
      status: 500,
      message: "Gagal menjalankan pemeliharaan cache & log AI.",
      requestId,
      timing,
    });
  }
}

export async function DELETE(req: Request) {
  const requestId = generateRequestId();
  const timing = new ServerTiming();

  const originCheck = assertSameOrigin(req);
  if (!originCheck.ok) {
    return buildOriginErrorResponse(originCheck.reason, requestId);
  }

  const auth = await timing.measure("auth", () => requireAdmin(requestId));
  if (!auth.ok) {
    return auth.response;
  }

  let rl: CheckRateLimitResult;
  try {
    rl = await timing.measure("ratelimit", () =>
      checkRateLimit({
        bucketKey: ["api", "admin", "ai-usage", "search-cache", "delete", auth.user.userId].join(
          ":",
        ),
        limit: ADMIN_CACHE_RATE_LIMIT,
        windowSeconds: ADMIN_CACHE_WINDOW_SECONDS,
      }),
    );
  } catch {
    return apiError({
      code: "INTERNAL_ERROR",
      status: 503,
      message: "Layanan pembatas permintaan admin sementara tidak tersedia.",
      requestId,
      timing,
    });
  }

  if (!rl.allowed) {
    return rateLimitExceededResponse(rl, "Terlalu banyak aksi hapus entri cache AI.", requestId);
  }

  const url = new URL(req.url);
  const rawKey = url.searchParams.get("cacheKey")?.trim() ?? "";
  if (rawKey.length === 0 || rawKey.length > 128) {
    return apiError({
      code: "VALIDATION_ERROR",
      status: 400,
      message: "Parameter cacheKey wajib diisi (1–128 karakter).",
      requestId,
      timing,
    });
  }

  try {
    const res = await timing.measure("db.admin.searchCache.deleteOne", () =>
      deleteAdminQueryCacheEntry(rawKey),
    );
    if (!res.deleted) {
      return apiError({
        code: "NOT_FOUND",
        status: 404,
        message: "Entri cache query tidak ditemukan.",
        requestId,
        timing,
      });
    }

    await recordAdminAuditLog({
      adminUserId: auth.user.userId,
      adminEmail: auth.user.email,
      action: "ai.cache_delete",
      targetType: "ai_cache",
      targetId: res.cacheKey,
      targetLabel: res.cacheKey,
      summary: `Menghapus entri cache L2 AI Search "${res.cacheKey}"`,
      metadataJson: { cacheKey: res.cacheKey },
    }).catch(() => undefined);

    return apiSuccess(res, {
      requestId,
      timing,
      headers: {
        ...rl.headers,
        "Cache-Control": "private, no-store",
      },
    });
  } catch {
    return apiError({
      code: "INTERNAL_ERROR",
      status: 500,
      message: "Gagal menghapus entri cache L2.",
      requestId,
      timing,
    });
  }
}
