import { revalidateTag } from "next/cache";
import { z } from "zod";
import { apiError, apiSuccess, generateRequestId } from "@/lib/http/response";
import {
  acquireInFlightLock,
  type CheckRateLimitResult,
  checkRateLimit,
  rateLimitExceededResponse,
} from "@/lib/rate-limit";
import { clientIpHash, hashValueWithSalt, verifyHmacSignature } from "@/lib/security";

export const dynamic = "force-dynamic";

const MAX_WEBHOOK_BYTES = 16_384;
const REVALIDATE_RATE_LIMIT = 30;
const REVALIDATE_RATE_WINDOW_SECONDS = 60;
const REVALIDATE_MAX_SKEW_SECONDS = 300;
const REVALIDATE_REPLAY_TTL_SECONDS = REVALIDATE_MAX_SKEW_SECONDS * 2 + 5;
const ALLOWED_TAGS = ["jobs-catalog", "portal-status"] as const;

const revalidateBodySchema = z
  .object({
    tags: z.array(z.enum(ALLOWED_TAGS)).min(1).max(10).optional(),
  })
  .strict();

export async function POST(req: Request) {
  const requestId = generateRequestId();
  const secret = process.env.REVALIDATE_WEBHOOK_SECRET?.trim();
  if (!secret) {
    return apiError({
      code: "INTERNAL_ERROR",
      status: 503,
      message: "Konfigurasi webhook belum lengkap.",
      requestId,
    });
  }

  const timestamp = req.headers.get("x-lamarin-timestamp") ?? "";
  const signature = req.headers.get("x-lamarin-signature") ?? "";

  let rawBody = "";
  try {
    const contentLength = req.headers.get("content-length");
    if (contentLength) {
      const len = Number(contentLength);
      if (Number.isFinite(len) && len > MAX_WEBHOOK_BYTES) {
        return apiError({
          code: "VALIDATION_ERROR",
          status: 413,
          message: "Ukuran payload webhook melebihi batas.",
          requestId,
        });
      }
    }

    rawBody = await req.text();
    if (Buffer.byteLength(rawBody, "utf8") > MAX_WEBHOOK_BYTES) {
      return apiError({
        code: "VALIDATION_ERROR",
        status: 413,
        message: "Ukuran payload webhook melebihi batas.",
        requestId,
      });
    }
  } catch {
    return apiError({
      code: "VALIDATION_ERROR",
      status: 400,
      message: "Payload webhook tidak dapat dibaca.",
      requestId,
    });
  }

  const isSignatureValid = verifyHmacSignature(
    rawBody,
    signature,
    timestamp,
    secret,
    REVALIDATE_MAX_SKEW_SECONDS,
  );

  // Isolate invalid-signature traffic into a per-IP bucket so unauthenticated floods
  // (even when non-Vercel proxy headers collapse to "unknown") cannot starve valid HMAC webhooks.
  let rl: CheckRateLimitResult;
  try {
    const bucketKey = isSignatureValid
      ? "api:internal:revalidate:verified"
      : `api:internal:revalidate:invalid:ip:${clientIpHash(req)}`;
    rl = await checkRateLimit({
      bucketKey,
      limit: REVALIDATE_RATE_LIMIT,
      windowSeconds: REVALIDATE_RATE_WINDOW_SECONDS,
    });
  } catch {
    return apiError({
      code: "INTERNAL_ERROR",
      status: 503,
      message: "Layanan revalidasi sementara tidak tersedia.",
      requestId,
    });
  }

  if (!rl.allowed) {
    return rateLimitExceededResponse(
      rl,
      "Terlalu banyak permintaan revalidasi. Silakan tunggu sebentar.",
      requestId,
    );
  }

  if (!isSignatureValid) {
    return apiError({
      code: "FORBIDDEN",
      status: 403,
      message: "Tanda tangan webhook tidak valid atau kadaluwarsa.",
      requestId,
    });
  }

  const normalizedTimestamp = timestamp.trim();
  const normalizedSignature = signature
    .trim()
    .replace(/^sha256=/i, "")
    .toLowerCase();
  const replayKeyHash = hashValueWithSalt(`${normalizedTimestamp}.${normalizedSignature}`, secret);

  let replayLock: string | null;
  try {
    replayLock = await acquireInFlightLock(
      `webhook:revalidate:replay:${replayKeyHash}`,
      REVALIDATE_REPLAY_TTL_SECONDS,
    );
  } catch {
    return apiError({
      code: "INTERNAL_ERROR",
      status: 503,
      message: "Layanan revalidasi sementara tidak tersedia.",
      requestId,
    });
  }

  if (!replayLock) {
    return apiError({
      code: "FORBIDDEN",
      status: 403,
      message: "Permintaan webhook duplikat (replay) ditolak.",
      requestId,
    });
  }

  let parsedJson: unknown = {};
  if (rawBody.trim().length > 0) {
    try {
      parsedJson = JSON.parse(rawBody);
    } catch {
      return apiError({
        code: "VALIDATION_ERROR",
        status: 400,
        message: "Format JSON webhook tidak valid.",
        requestId,
      });
    }
  }

  const parsed = revalidateBodySchema.safeParse(parsedJson);
  if (!parsed.success) {
    return apiError({
      code: "VALIDATION_ERROR",
      status: 400,
      message: "Parameter tags revalidasi tidak valid.",
      requestId,
    });
  }

  const tagsToRevalidate = parsed.data.tags ?? [...ALLOWED_TAGS];
  for (const tag of tagsToRevalidate) {
    revalidateTag(tag, { expire: 0 });
  }

  return apiSuccess(
    {
      revalidated: tagsToRevalidate,
      revalidatedAt: new Date().toISOString(),
    },
    {
      status: 200,
      requestId,
      headers: {
        ...rl.headers,
        "Cache-Control": "no-store",
      },
    },
  );
}
