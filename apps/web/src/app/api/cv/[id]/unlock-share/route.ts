import { claimAutoMissionForUser, isValidUuid, unlockCvShareForUser } from "@lamarin/db";
import { z } from "zod";
import { requireVerifiedUser } from "@/lib/auth";
import {
  apiError,
  apiSuccess,
  generateRequestId,
  parseJsonBody,
  ServerTiming,
} from "@/lib/http/response";
import { assertSameOrigin, buildOriginErrorResponse } from "@/lib/security";

export const dynamic = "force-dynamic";

const unlockShareSchema = z
  .object({
    channel: z.enum(["png_download", "linkedin", "x", "copy_text"]),
  })
  .strict();

type RouteContext = {
  params: Promise<{ id: string }>;
};

export async function POST(req: Request, context: RouteContext) {
  const requestId = generateRequestId();
  const timing = new ServerTiming();

  const originCheck = assertSameOrigin(req);
  if (!originCheck.ok) {
    return buildOriginErrorResponse(originCheck.reason, requestId);
  }

  const auth = await requireVerifiedUser(requestId);
  if (!auth.ok) {
    return auth.response;
  }

  const { id } = await context.params;
  if (!isValidUuid(id)) {
    return apiError({
      code: "VALIDATION_ERROR",
      status: 400,
      message: "ID CV tidak valid.",
      requestId,
      timing,
    });
  }

  const bodyResult = await parseJsonBody(req, unlockShareSchema, { requestId });
  if (!bodyResult.ok) {
    return bodyResult.response;
  }

  try {
    const unlocked = await timing.measure("db.cv.unlockShare", () =>
      unlockCvShareForUser({
        userId: auth.user.userId,
        cvId: id,
        channel: bodyResult.data.channel,
      }),
    );

    if (!unlocked) {
      return apiError({
        code: "NOT_FOUND",
        status: 404,
        message: "Profil CV tidak ditemukan.",
        requestId,
        timing,
      });
    }

    const shareMission =
      typeof claimAutoMissionForUser === "function"
        ? await claimAutoMissionForUser({
            userId: auth.user.userId,
            missionKey: "share_cv_score",
            assumeVerified: true,
          }).catch(() => null)
        : null;

    const shareMissionBonus =
      shareMission?.ok && !shareMission.alreadyClaimed ? shareMission.creditsAwarded : 0;

    return apiSuccess(
      {
        ...unlocked,
        shareMissionBonus,
        ...(shareMission?.ok ? { creditBalance: shareMission.balance } : {}),
      },
      {
        requestId,
        timing,
        headers: {
          "Cache-Control": "no-store",
        },
      },
    );
  } catch {
    return apiError({
      code: "INTERNAL_ERROR",
      status: 500,
      message: "Gagal membuka hasil evaluasi CV. Silakan coba lagi.",
      requestId,
      timing,
    });
  }
}
