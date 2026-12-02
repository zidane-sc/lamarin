import { requireVerifiedUser } from "@/lib/auth";
import { apiSuccess, generateRequestId } from "@/lib/http/response";

export const dynamic = "force-dynamic";

export async function GET() {
  const requestId = generateRequestId();
  const auth = await requireVerifiedUser(requestId);
  if (!auth.ok) {
    return auth.response;
  }

  return apiSuccess(null, {
    requestId,
    headers: {
      "Cache-Control": "no-store",
    },
  });
}
