import { MAX_MISSION_PROOF_BYTES, submitManualMissionProof } from "@lamarin/db";
import type { SupabaseClient } from "@supabase/supabase-js";
import { requireVerifiedUser } from "@/lib/auth";
import { detectProofImageMagicBytes } from "@/lib/credits/proof-image";
import { apiError, apiSuccess, generateRequestId, ServerTiming } from "@/lib/http/response";
import {
  type CheckRateLimitResult,
  checkRateLimit,
  rateLimitExceededResponse,
} from "@/lib/rate-limit";
import { assertSameOrigin, buildOriginErrorResponse } from "@/lib/security";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

const YOUTUBE_MISSION_RATE_LIMIT = 10 as const;
const YOUTUBE_MISSION_WINDOW_SECONDS = 600 as const;
const MAX_PROOF_MULTIPART_BYTES = MAX_MISSION_PROOF_BYTES + 65_536;

function sanitizeOptionalNote(rawValue: FormDataEntryValue | null): string | null {
  if (typeof rawValue !== "string") {
    return null;
  }
  let cleaned = "";
  for (let i = 0; i < rawValue.length; i += 1) {
    const code = rawValue.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) {
      if (code === 0x20 || code === 0x09 || code === 0x0a) {
        cleaned += " ";
      }
      continue;
    }
    cleaned += rawValue[i];
  }
  const trimmed = cleaned.trim().slice(0, 300);
  return trimmed.length > 0 ? trimmed : null;
}

export async function POST(req: Request) {
  const requestId = generateRequestId();
  const timing = new ServerTiming();

  const originCheck = assertSameOrigin(req);
  if (!originCheck.ok) {
    return buildOriginErrorResponse(originCheck.reason, requestId);
  }

  const auth = await timing.measure("auth", () => requireVerifiedUser(requestId));
  if (!auth.ok) {
    return auth.response;
  }

  const userId = auth.user.userId;

  const rawContentLength = req.headers.get("content-length");
  if (rawContentLength) {
    const parsedLength = Number(rawContentLength);
    if (Number.isFinite(parsedLength) && parsedLength > MAX_PROOF_MULTIPART_BYTES) {
      return apiError({
        code: "VALIDATION_ERROR",
        status: 413,
        message: "Ukuran screenshot maksimal 3 MB.",
        requestId,
        timing,
      });
    }
  }

  const contentType = (req.headers.get("content-type") ?? "").toLowerCase();
  if (contentType.length > 0 && !contentType.includes("multipart/form-data")) {
    return apiError({
      code: "VALIDATION_ERROR",
      status: 400,
      message: "Unggah bukti misi harus menggunakan format multipart/form-data.",
      requestId,
      timing,
    });
  }

  let rl: CheckRateLimitResult;
  try {
    rl = await timing.measure("ratelimit", () =>
      checkRateLimit({
        bucketKey: `api:credits:youtube-proof:${userId}`,
        limit: YOUTUBE_MISSION_RATE_LIMIT,
        windowSeconds: YOUTUBE_MISSION_WINDOW_SECONDS,
      }),
    );
  } catch {
    return apiError({
      code: "INTERNAL_ERROR",
      status: 503,
      message: "Layanan pembatas permintaan sementara tidak tersedia.",
      requestId,
      timing,
    });
  }

  if (!rl.allowed) {
    return rateLimitExceededResponse(
      rl,
      "Terlalu banyak percobaan unggah bukti misi. Coba lagi beberapa menit lagi.",
      requestId,
    );
  }

  let formData: FormData;
  try {
    formData = await req.formData();
  } catch {
    return apiError({
      code: "VALIDATION_ERROR",
      status: 400,
      message: "Payload unggahan screenshot tidak valid.",
      requestId,
      timing,
    });
  }

  const rawFile = formData.get("file");
  if (!(rawFile instanceof File)) {
    return apiError({
      code: "VALIDATION_ERROR",
      status: 400,
      message: "File gambar screenshot wajib dilampirkan.",
      requestId,
      timing,
    });
  }

  const bytes = new Uint8Array(await rawFile.arrayBuffer());
  const detected = detectProofImageMagicBytes(bytes);
  if (!detected.valid) {
    return apiError({
      code: "VALIDATION_ERROR",
      status: bytes.byteLength > MAX_MISSION_PROOF_BYTES ? 413 : 400,
      message: detected.message,
      requestId,
      timing,
    });
  }

  const userNote = sanitizeOptionalNote(formData.get("note"));
  const storagePath = `${userId}/${crypto.randomUUID()}.${detected.extension}`;

  let adminSupabase: SupabaseClient;
  try {
    adminSupabase = createAdminSupabaseClient();
    const { error: uploadError } = await timing.measure("storage.upload", () =>
      adminSupabase.storage.from("mission-proofs").upload(storagePath, bytes, {
        contentType: detected.mimeType,
        upsert: false,
      }),
    );

    if (uploadError) {
      return apiError({
        code: "INTERNAL_ERROR",
        status: 503,
        message: "Gagal mengunggah screenshot bukti ke penyimpanan aman. Silakan coba lagi.",
        requestId,
        timing,
      });
    }
  } catch {
    return apiError({
      code: "INTERNAL_ERROR",
      status: 503,
      message: "Layanan penyimpanan bukti misi sementara tidak tersedia.",
      requestId,
      timing,
    });
  }

  try {
    const result = await timing.measure("db.credits.submitProof", () =>
      submitManualMissionProof({
        userId,
        missionKey: "youtube_engagement",
        proofStoragePath: storagePath,
        proofMimeType: detected.mimeType,
        proofSizeBytes: detected.sizeBytes,
        proofSha256: detected.sha256,
        userNote,
      }),
    );

    if (!result.ok) {
      await adminSupabase.storage
        .from("mission-proofs")
        .remove([storagePath])
        .catch(() => undefined);

      return apiError({
        code: "CONFLICT",
        status: 409,
        message: result.message,
        requestId,
        timing,
        details: { reason: result.reason },
        headers: {
          ...rl.headers,
          "Cache-Control": "private, no-store",
        },
      });
    }

    return apiSuccess(
      {
        submission: result.submission,
      },
      {
        status: 201,
        requestId,
        timing,
        headers: {
          ...rl.headers,
          "Cache-Control": "private, no-store",
        },
      },
    );
  } catch {
    await adminSupabase.storage
      .from("mission-proofs")
      .remove([storagePath])
      .catch(() => undefined);

    return apiError({
      code: "INTERNAL_ERROR",
      status: 500,
      message: "Gagal menyimpan pengajuan bukti misi YouTube. Silakan coba lagi.",
      requestId,
      timing,
    });
  }
}
