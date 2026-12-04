import { getActiveCvProfileForUser } from "@lamarin/db";
import { requireVerifiedUser } from "@/lib/auth";
import { apiError, apiSuccess, generateRequestId, ServerTiming } from "@/lib/http/response";

export const dynamic = "force-dynamic";

export async function GET() {
  const requestId = generateRequestId();
  const timing = new ServerTiming();

  const auth = await requireVerifiedUser(requestId);
  if (!auth.ok) {
    return auth.response;
  }

  try {
    const cv = await timing.measure("db.cv.active", () =>
      getActiveCvProfileForUser(auth.user.userId),
    );

    return apiSuccess(cv, {
      requestId,
      timing,
      headers: {
        "Cache-Control": "no-store",
      },
    });
  } catch {
    return apiError({
      code: "INTERNAL_ERROR",
      status: 500,
      message: "Gagal memuat profil CV aktif. Silakan coba lagi.",
      requestId,
      timing,
    });
  }
}
