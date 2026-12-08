import { recordAdminAuditLog, recordManualQueuedScrapeRun } from "@lamarin/db";
import { revalidateTag } from "next/cache";
import { z } from "zod";
import { ADMIN_PORTAL_VALUES } from "@/lib/admin/types";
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
  deleteRateLimitBucket,
  rateLimitExceededResponse,
} from "@/lib/rate-limit";
import { assertSameOrigin, buildOriginErrorResponse } from "@/lib/security";

export const dynamic = "force-dynamic";

const DISPATCH_COOLDOWN_BUCKET = "admin:scraper:workflow-dispatch" as const;
const DISPATCH_COOLDOWN_SECONDS = 300;
const GITHUB_DISPATCH_TIMEOUT_MS = 10_000;
const GITHUB_OWNER_REGEX = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$/;
const GITHUB_REPO_REGEX = /^[A-Za-z0-9._-]{1,100}$/;

const triggerScraperBodySchema = z
  .object({
    portal: z.enum(ADMIN_PORTAL_VALUES).default("all"),
  })
  .strict();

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

  const parsedBody = await parseJsonBody(req, triggerScraperBodySchema, {
    maxBytes: 4_096,
    requestId,
  });
  if (!parsedBody.ok) {
    return parsedBody.response;
  }

  const { portal } = parsedBody.data;

  const dispatchToken = process.env.GITHUB_DISPATCH_TOKEN?.trim();
  const repoOwner = process.env.GITHUB_REPO_OWNER?.trim();
  const repoName = process.env.GITHUB_REPO_NAME?.trim();

  if (
    !dispatchToken ||
    !repoOwner ||
    !repoName ||
    !GITHUB_OWNER_REGEX.test(repoOwner) ||
    !GITHUB_REPO_REGEX.test(repoName) ||
    repoName === "." ||
    repoName === ".."
  ) {
    return apiError({
      code: "AI_UNAVAILABLE",
      status: 503,
      message: "Konfigurasi GitHub Actions dispatch belum tersedia di environment server.",
      requestId,
      timing,
    });
  }

  let rl: CheckRateLimitResult;
  try {
    rl = await timing.measure("ratelimit", () =>
      checkRateLimit({
        bucketKey: DISPATCH_COOLDOWN_BUCKET,
        limit: 1,
        windowSeconds: DISPATCH_COOLDOWN_SECONDS,
      }),
    );
  } catch {
    return apiError({
      code: "INTERNAL_ERROR",
      status: 503,
      message: "Layanan pembatas sinkronisasi sementara tidak tersedia.",
      requestId,
      timing,
    });
  }

  if (!rl.allowed) {
    return rateLimitExceededResponse(
      rl,
      "Sinkronisasi manual baru saja dipicu. Tunggu 5 menit sebelum memicu ulang.",
      requestId,
    );
  }

  const dispatchUrl = `https://api.github.com/repos/${encodeURIComponent(repoOwner)}/${encodeURIComponent(repoName)}/actions/workflows/scrape-jobs.yml/dispatches`;

  let githubResponse: Response;
  try {
    githubResponse = await timing.measure("github_dispatch", () =>
      fetch(dispatchUrl, {
        method: "POST",
        redirect: "manual",
        headers: {
          Accept: "application/vnd.github+json",
          Authorization: `Bearer ${dispatchToken}`,
          "Content-Type": "application/json",
          "X-GitHub-Api-Version": "2022-11-28",
          "User-Agent": "lamarin-admin-dispatcher",
        },
        body: JSON.stringify({
          ref: "main",
          inputs: { portal },
        }),
        signal: AbortSignal.timeout(GITHUB_DISPATCH_TIMEOUT_MS),
      }),
    );
  } catch {
    if (rl.hits === 1) {
      try {
        await deleteRateLimitBucket(DISPATCH_COOLDOWN_BUCKET);
      } catch {
        // Best-effort cleanup: preserve upstream 503 response
      }
    }
    return apiError({
      code: "AI_UNAVAILABLE",
      status: 503,
      message: "Gagal menghubungi layanan GitHub Actions dalam batas waktu. Silakan coba lagi.",
      requestId,
      timing,
    });
  }

  if (!githubResponse.ok) {
    if (rl.hits === 1) {
      try {
        await deleteRateLimitBucket(DISPATCH_COOLDOWN_BUCKET);
      } catch {
        // Best-effort cleanup: preserve upstream 503 response
      }
    }
    return apiError({
      code: "AI_UNAVAILABLE",
      status: 503,
      message: "Permintaan sinkronisasi ditolak oleh layanan GitHub Actions.",
      requestId,
      timing,
      details: {
        upstreamStatus: githubResponse.status,
      },
    });
  }

  let queuedRunId: string | null = null;
  try {
    queuedRunId = await recordManualQueuedScrapeRun({
      portal,
      triggeredByUserId: auth.user.userId,
    });
  } catch {
    // Best-effort tracking: workflow dispatch already succeeded
  }

  revalidateTag("portal-status", { expire: 0 });

  try {
    await recordAdminAuditLog({
      adminUserId: auth.user.userId,
      adminEmail: auth.user.email,
      action: "scraper.trigger",
      targetType: "scraper",
      targetId: queuedRunId ?? portal,
      targetLabel: `Portal: ${portal}`,
      summary: `Memicu sinkronisasi scraper GitHub Actions secara manual untuk portal "${portal}".`,
      metadataJson: { portal, queuedRunId },
    });
  } catch {
    // Best-effort audit logging
  }

  return apiSuccess(
    {
      dispatched: true,
      portal,
      queuedRunId,
      triggeredAt: new Date().toISOString(),
    },
    {
      status: 202,
      requestId,
      timing,
      headers: {
        ...rl.headers,
        "Cache-Control": "private, no-store",
      },
    },
  );
}
