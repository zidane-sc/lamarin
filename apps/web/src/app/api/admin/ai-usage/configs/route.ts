import { listAiFeatureConfigs, recordAdminAuditLog, updateAiFeatureConfig } from "@lamarin/db";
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

const ADMIN_AI_CONFIG_RATE_LIMIT = 60 as const;
const ADMIN_AI_CONFIG_WINDOW_SECONDS = 60 as const;

const FEATURE_LABELS: Readonly<
  Record<"cv_review" | "cv_builder" | "deep_match" | "nl_search", string>
> = {
  cv_review: "AI CV Review",
  cv_builder: "AI CV Builder",
  deep_match: "AI Deep Review",
  nl_search: "Pencarian Pintar AI",
};

const updateConfigSchema = z
  .object({
    featureKey: z.enum(["cv_review", "cv_builder", "deep_match", "nl_search"]),
    isEnabled: z.boolean(),
    creditCost: z.number().int().min(0).max(1000),
    geminiModel: z.string().trim().max(120).optional().nullable(),
    temperature: z.number().min(0).max(2).optional().nullable(),
    maxOutputTokens: z.number().int().min(256).max(8192).optional().nullable(),
    burstLimitPerMin: z.number().int().min(1).max(120),
    dailyQuotaLimit: z.number().int().min(1).max(5000).optional().nullable(),
    maintenanceMessage: z.string().trim().max(320).optional().nullable(),
    customGuidance: z.string().trim().max(1500).optional().nullable(),
  })
  .strict();

export async function GET() {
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
        bucketKey: ["api", "admin", "ai-usage", "configs", "get", auth.user.userId].join(":"),
        limit: ADMIN_AI_CONFIG_RATE_LIMIT,
        windowSeconds: ADMIN_AI_CONFIG_WINDOW_SECONDS,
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
    return rateLimitExceededResponse(rl, "Terlalu banyak permintaan konfigurasi AI.", requestId);
  }

  try {
    const result = await timing.measure("db.admin.aiConfigs.list", () => listAiFeatureConfigs());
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
      message: "Gagal memuat konfigurasi fitur AI.",
      requestId,
      timing,
    });
  }
}

export async function PATCH(req: Request) {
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
        bucketKey: ["api", "admin", "ai-usage", "configs", "patch", auth.user.userId].join(":"),
        limit: ADMIN_AI_CONFIG_RATE_LIMIT,
        windowSeconds: ADMIN_AI_CONFIG_WINDOW_SECONDS,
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
    return rateLimitExceededResponse(
      rl,
      "Terlalu banyak perubahan konfigurasi AI. Tunggu sebentar.",
      requestId,
    );
  }

  const parsed = await parseJsonBody(req, updateConfigSchema, {
    maxBytes: 16_384,
    requestId,
  });
  if (!parsed.ok) {
    return parsed.response;
  }

  try {
    const res = await timing.measure("db.admin.aiConfigs.update", () =>
      updateAiFeatureConfig({
        ...parsed.data,
        updatedByUserId: auth.user.userId,
      }),
    );

    if (!res.ok) {
      return apiError({
        code: "INTERNAL_ERROR",
        status: 503,
        message: res.message,
        requestId,
        timing,
      });
    }

    const featureLabel = FEATURE_LABELS[res.config.featureKey];
    await recordAdminAuditLog({
      adminUserId: auth.user.userId,
      adminEmail: auth.user.email,
      action: "ai.config_update",
      targetType: "ai_config",
      targetId: res.config.featureKey,
      targetLabel: featureLabel,
      summary: `${featureLabel}: status=${res.config.isEnabled ? "aktif" : "maintenance"}, tarif=${res.config.creditCost} cr, burst=${res.config.burstLimitPerMin}/mnt`,
      metadataJson: {
        isEnabled: res.config.isEnabled,
        creditCost: res.config.creditCost,
        geminiModel: res.config.geminiModel,
        temperature: res.config.temperature,
        maxOutputTokens: res.config.maxOutputTokens,
        burstLimitPerMin: res.config.burstLimitPerMin,
        dailyQuotaLimit: res.config.dailyQuotaLimit,
      },
    }).catch(() => undefined);

    return apiSuccess(
      { config: res.config },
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
      message: "Gagal menyimpan konfigurasi fitur AI.",
      requestId,
      timing,
    });
  }
}
