import "server-only";

import {
  acquireInFlightLock,
  type ConsumeRateLimitInput,
  type ConsumeRateLimitResult,
  consumeRateLimitBucket,
  deleteRateLimitBucket,
  hasActiveRateLimitBucket,
  releaseInFlightLock,
  setSessionBucket,
} from "@lamarin/db";
import { apiError } from "@/lib/http/response";

export type { ConsumeRateLimitInput, ConsumeRateLimitResult };
export {
  acquireInFlightLock,
  deleteRateLimitBucket,
  hasActiveRateLimitBucket,
  releaseInFlightLock,
  setSessionBucket,
};

export type CheckRateLimitResult = ConsumeRateLimitResult & {
  headers: Record<string, string>;
};

export function buildRateLimitHeaders(result: ConsumeRateLimitResult): Record<string, string> {
  const resetEpochSeconds = Math.ceil(result.resetAt.getTime() / 1000);
  const headers: Record<string, string> = {
    "X-RateLimit-Limit": String(result.limit),
    "X-RateLimit-Remaining": String(Math.max(0, result.remaining)),
    "X-RateLimit-Reset": String(resetEpochSeconds),
  };

  if (!result.allowed) {
    headers["Retry-After"] = String(Math.max(1, result.retryAfterSeconds));
  }

  return headers;
}

export async function checkRateLimit(input: ConsumeRateLimitInput): Promise<CheckRateLimitResult> {
  const result = await consumeRateLimitBucket(input);
  return {
    ...result,
    headers: buildRateLimitHeaders(result),
  };
}

export function buildUserOrIpBucket(
  prefix: string,
  userId: string | null | undefined,
  ipHash: string,
  limits: { user: number; guestIp: number },
): { bucketKey: string; limit: number } {
  if (userId) {
    return {
      bucketKey: `${prefix}:user:${userId}`,
      limit: limits.user,
    };
  }
  return {
    bucketKey: `${prefix}:ip:${ipHash}`,
    limit: limits.guestIp,
  };
}

export function rateLimitExceededResponse(
  result: ConsumeRateLimitResult,
  message: string,
  requestId?: string,
) {
  return apiError({
    code: "RATE_LIMITED",
    status: 429,
    message,
    requestId,
    headers: buildRateLimitHeaders(result),
  });
}
