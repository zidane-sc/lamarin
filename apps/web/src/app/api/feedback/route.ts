import { db, exhibitionFeedback } from "@lamarin/db";
import { z } from "zod";
import { VISITOR_ROLE_LABELS } from "@/components/info/feedback-constants";
import { getAuthSessionContext } from "@/lib/auth";
import {
  apiError,
  apiSuccess,
  generateRequestId,
  parseJsonBody,
  ServerTiming,
} from "@/lib/http/response";
import {
  buildUserOrIpBucket,
  type CheckRateLimitResult,
  checkRateLimit,
  rateLimitExceededResponse,
} from "@/lib/rate-limit";
import { assertSameOrigin, buildOriginErrorResponse, clientIpHash } from "@/lib/security";

export const dynamic = "force-dynamic";

const USER_FEEDBACK_RATE_LIMIT = 5;
const GUEST_FEEDBACK_RATE_LIMIT = 40;
const FEEDBACK_RATE_WINDOW_SECONDS = 900;

const feedbackSchema = z
  .object({
    visitorName: z
      .string()
      .trim()
      .min(2, "Nama minimal 2 karakter.")
      .max(100, "Nama maksimal 100 karakter.")
      .nullable()
      .optional(),
    visitorRole: z.enum(["profesional", "mahasiswa", "fresh_grad", "recruiter", "dosen", "umum"], {
      message: "Pilih peran pengunjung yang valid.",
    }),
    ratingUsability: z
      .number({ message: "Penilaian kemudahan penggunaan wajib dipilih." })
      .int("Penilaian kemudahan penggunaan harus berupa bilangan bulat.")
      .min(1, "Penilaian kemudahan penggunaan minimal 1.")
      .max(5, "Penilaian kemudahan penggunaan maksimal 5."),
    ratingUi: z
      .number({ message: "Penilaian tampilan antarmuka wajib dipilih." })
      .int("Penilaian tampilan antarmuka harus berupa bilangan bulat.")
      .min(1, "Penilaian tampilan antarmuka minimal 1.")
      .max(5, "Penilaian tampilan antarmuka maksimal 5."),
    ratingBusinessValue: z
      .number({ message: "Penilaian manfaat karir wajib dipilih." })
      .int("Penilaian manfaat karir harus berupa bilangan bulat.")
      .min(1, "Penilaian manfaat karir minimal 1.")
      .max(5, "Penilaian manfaat karir maksimal 5."),
    comment: z
      .string()
      .trim()
      .max(1000, "Saran dan masukan maksimal 1000 karakter.")
      .nullable()
      .optional(),
  })
  .strict();

export async function POST(req: Request) {
  const requestId = generateRequestId();
  const timing = new ServerTiming();

  const originCheck = assertSameOrigin(req);
  if (!originCheck.ok) {
    return buildOriginErrorResponse(originCheck.reason, requestId);
  }

  let ipHash: string;
  try {
    ipHash = clientIpHash(req);
  } catch {
    return apiError({
      code: "INTERNAL_ERROR",
      message: "Konfigurasi keamanan server belum lengkap.",
      requestId,
      timing,
    });
  }

  let userId: string | null = null;
  try {
    const session = await timing.measure("auth", () => getAuthSessionContext());
    userId = session?.userId ?? null;
  } catch {
    userId = null;
  }

  const rlTarget = buildUserOrIpBucket("api:feedback", userId, ipHash, {
    user: USER_FEEDBACK_RATE_LIMIT,
    guestIp: GUEST_FEEDBACK_RATE_LIMIT,
  });

  let rl: CheckRateLimitResult;
  try {
    rl = await timing.measure("ratelimit", () =>
      checkRateLimit({
        ...rlTarget,
        windowSeconds: FEEDBACK_RATE_WINDOW_SECONDS,
      }),
    );
  } catch {
    return apiError({
      code: "INTERNAL_ERROR",
      status: 503,
      message: "Layanan masukan sementara tidak tersedia. Silakan coba beberapa saat lagi.",
      requestId,
      timing,
    });
  }

  if (!rl.allowed) {
    return rateLimitExceededResponse(
      rl,
      "Terlalu banyak pengiriman masukan dari jaringan ini. Silakan coba lagi dalam beberapa menit.",
      requestId,
    );
  }

  const parsed = await parseJsonBody(req, feedbackSchema, {
    maxBytes: 8192,
    requestId,
  });
  if (!parsed.ok) {
    return parsed.response;
  }

  const visitorName = parsed.data.visitorName ?? "Pengunjung Anonim";
  const visitorRole = VISITOR_ROLE_LABELS[parsed.data.visitorRole];
  const comment =
    parsed.data.comment && parsed.data.comment.length > 0 ? parsed.data.comment : null;

  try {
    const [inserted] = await timing.measure("db_insert", () =>
      db
        .insert(exhibitionFeedback)
        .values({
          userId,
          visitorName,
          visitorRole,
          ratingUsability: parsed.data.ratingUsability,
          ratingUi: parsed.data.ratingUi,
          ratingBusinessValue: parsed.data.ratingBusinessValue,
          comment,
        })
        .returning({
          id: exhibitionFeedback.id,
          createdAt: exhibitionFeedback.createdAt,
        }),
    );

    if (!inserted) {
      return apiError({
        code: "INTERNAL_ERROR",
        status: 500,
        message: "Gagal menyimpan masukan. Silakan coba beberapa saat lagi.",
        requestId,
        timing,
      });
    }

    return apiSuccess(
      {
        id: inserted.id,
        createdAt: inserted.createdAt,
      },
      {
        status: 201,
        requestId,
        timing,
        headers: {
          ...rl.headers,
          "Cache-Control": "no-store",
        },
      },
    );
  } catch {
    return apiError({
      code: "INTERNAL_ERROR",
      status: 500,
      message: "Gagal menyimpan masukan. Silakan coba beberapa saat lagi.",
      requestId,
      timing,
    });
  }
}
