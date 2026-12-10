import { z } from "zod";
import { apiSuccess, generateRequestId, parseJsonBody, ServerTiming } from "@/lib/http/response";
import { notifyTelegramAlert } from "@/lib/monitoring/telegram-alert";
import { checkRateLimit, rateLimitExceededResponse } from "@/lib/rate-limit";
import { assertSameOrigin, buildOriginErrorResponse, clientIpHash } from "@/lib/security";

export const dynamic = "force-dynamic";

const MAX_CLIENT_ERROR_BYTES = 4_096;
const CLIENT_ERROR_RATE_LIMIT = 10;
const CLIENT_ERROR_WINDOW_SECONDS = 300;

const clientErrorSchema = z
  .object({
    boundary: z.enum(["route", "global"]),
    pathname: z.string().trim().min(1).max(200),
    digest: z.string().trim().max(120).optional().nullable(),
    message: z.string().trim().min(1).max(250),
  })
  .strict();

const fallbackIpCooldown = new Map<string, number>();

function checkFallbackMemoryCooldown(ipHash: string): boolean {
  const now = Date.now();
  const expiresAt = fallbackIpCooldown.get(ipHash);
  if (expiresAt !== undefined && expiresAt > now) {
    return false;
  }
  if (fallbackIpCooldown.size > 500) {
    fallbackIpCooldown.clear();
  }
  fallbackIpCooldown.set(ipHash, now + 60_000);
  return true;
}

export async function POST(req: Request) {
  const requestId = generateRequestId();
  const timing = new ServerTiming();

  const originCheck = assertSameOrigin(req);
  if (!originCheck.ok) {
    return buildOriginErrorResponse(originCheck.reason, requestId);
  }

  let ipHash = "unknown";
  try {
    ipHash = clientIpHash(req);
  } catch {
    ipHash = "unknown";
  }

  try {
    const rl = await timing.measure("ratelimit", () =>
      checkRateLimit({
        bucketKey: `api:monitoring:client-error:ip:${ipHash}`,
        limit: CLIENT_ERROR_RATE_LIMIT,
        windowSeconds: CLIENT_ERROR_WINDOW_SECONDS,
      }),
    );

    if (!rl.allowed) {
      return rateLimitExceededResponse(
        rl,
        "Terlalu banyak laporan error dari perangkat ini.",
        requestId,
      );
    }
  } catch {
    // Allow reporting even during a DB outage, guarded by an in-memory per-IP fallback cooldown.
    if (!checkFallbackMemoryCooldown(ipHash)) {
      return apiSuccess({ recorded: false, throttled: true }, { status: 202, requestId, timing });
    }
  }

  const parsed = await parseJsonBody(req, clientErrorSchema, {
    maxBytes: MAX_CLIENT_ERROR_BYTES,
    requestId,
  });
  if (!parsed.ok) {
    return parsed.response;
  }

  const { boundary, pathname, digest, message } = parsed.data;
  const cleanPathname = pathname.split("?")[0]?.slice(0, 160) || "/";

  notifyTelegramAlert({
    category: "client_crash",
    title: boundary === "global" ? "Global Layout Crash" : "Route Error Boundary",
    fingerprint: `${boundary}:${cleanPathname}:${digest ?? message.slice(0, 60)}`,
    route: cleanPathname,
    requestId,
    detail: `${digest ? `digest=${digest} | ` : ""}${message}`,
  });

  return apiSuccess(
    { recorded: true },
    {
      status: 202,
      requestId,
      timing,
      headers: {
        "Cache-Control": "no-store",
      },
    },
  );
}
