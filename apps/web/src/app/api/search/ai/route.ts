import {
  type EmbedSearchQueryResult,
  embedSearchQueryWithCache,
  parseNaturalLanguageQuery,
} from "@lamarin/ai";
import {
  type ActiveUnlockedCvRef,
  AI_SEARCH_HOURLY_LIMIT,
  type AiQuotaStatus,
  checkDbHealth,
  DEFAULT_AI_SEARCH_LIMIT,
  getActiveCvRefForUser,
  getAiUsageQuotaStatus,
  type HybridSearchResult,
  hybridSearchJobs,
  MAX_AI_SEARCH_LIMIT,
  recordAiUsageLog,
} from "@lamarin/db";
import { requireVerifiedUser } from "@/lib/auth";
import {
  apiError,
  apiSuccess,
  generateRequestId,
  parseJsonBody,
  ServerTiming,
} from "@/lib/http/response";
import {
  acquireInFlightLock,
  checkRateLimit,
  rateLimitExceededResponse,
  releaseInFlightLock,
} from "@/lib/rate-limit";
import { aiSearchRequestSchema, mergeNlFiltersWithOverrides } from "@/lib/search/ai-search";
import { postgresQueryEmbeddingCache } from "@/lib/search/shared-cache";
import { assertSameOrigin, buildOriginErrorResponse } from "@/lib/security";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const BURST_RATE_LIMIT = 6;
const BURST_WINDOW_SECONDS = 60;
const IN_FLIGHT_LOCK_TTL_SECONDS = 30;
const HOURLY_QUOTA_WINDOW_SECONDS = 3600;
const ITERATIVE_SCAN_CACHE_TTL_MS = 5 * 60 * 1000;
const DEGRADED_NOTICE_ID =
  "Pencarian semantik sedang dalam mode cadangan — hasil tetap diurutkan berdasarkan keahlian & kata kunci relevan.";

let cachedIterativeScanSupport: { supported: boolean; expiresAt: number } | null = null;

function buildHourlyQuotaHeaders(
  quota: AiQuotaStatus,
  options: { remainingOverride?: number; includeRetryAfter?: boolean } = {},
): Record<string, string> {
  const parsedResetMs = Date.parse(quota.resetAt);
  const nowMs = Date.now();
  const effectiveResetMs = Number.isFinite(parsedResetMs)
    ? parsedResetMs
    : nowMs + HOURLY_QUOTA_WINDOW_SECONDS * 1000;
  const resetEpochSeconds = Math.ceil(effectiveResetMs / 1000);
  const remaining = Math.max(0, options.remainingOverride ?? quota.remaining);

  const headers: Record<string, string> = {
    "X-RateLimit-Limit": String(quota.limit),
    "X-RateLimit-Remaining": String(remaining),
    "X-RateLimit-Reset": String(resetEpochSeconds),
  };

  if (options.includeRetryAfter) {
    const retryAfterSeconds = Math.max(1, Math.ceil((effectiveResetMs - nowMs) / 1000));
    headers["Retry-After"] = String(retryAfterSeconds);
  }

  return headers;
}

async function resolveIterativeScanSupport(): Promise<boolean> {
  const bypassCache = process.env.NODE_ENV === "test" || Boolean(process.env.VITEST);
  const now = Date.now();

  if (!bypassCache && cachedIterativeScanSupport && cachedIterativeScanSupport.expiresAt > now) {
    return cachedIterativeScanSupport.supported;
  }

  try {
    const health = await checkDbHealth();
    if (!health.ok) {
      return false;
    }

    if (!bypassCache) {
      cachedIterativeScanSupport = {
        supported: health.supportsIterativeScan,
        expiresAt: now + ITERATIVE_SCAN_CACHE_TTL_MS,
      };
    }

    return health.supportsIterativeScan;
  } catch {
    return false;
  }
}

export async function GET() {
  const requestId = generateRequestId();
  const timing = new ServerTiming();

  const auth = await timing.measure("auth", () => requireVerifiedUser(requestId));
  if (!auth.ok) {
    return auth.response;
  }

  try {
    const quota = await timing.measure("quota", () =>
      getAiUsageQuotaStatus({
        userId: auth.user.userId,
        actionType: "nl_search",
        limit: AI_SEARCH_HOURLY_LIMIT,
        windowSeconds: HOURLY_QUOTA_WINDOW_SECONDS,
      }),
    );

    return apiSuccess(
      { quota },
      {
        requestId,
        timing,
        headers: {
          "Cache-Control": "private, no-store",
        },
      },
    );
  } catch {
    return apiError({
      code: "INTERNAL_ERROR",
      status: 500,
      message: "Gagal memuat status kuota pencarian AI.",
      requestId,
      timing,
    });
  }
}

export async function POST(req: Request) {
  const requestId = generateRequestId();
  const timing = new ServerTiming();
  const startedAt = performance.now();

  // Step 1: Same-origin CSRF check
  const originCheck = assertSameOrigin(req);
  if (!originCheck.ok) {
    return buildOriginErrorResponse(originCheck.reason, requestId);
  }

  // Step 2: Verified user auth check
  const auth = await timing.measure("auth", () => requireVerifiedUser(requestId));
  if (!auth.ok) {
    return auth.response;
  }

  // Step 3: Strict JSON body validation (max 16 KiB)
  const parsedBody = await parseJsonBody(req, aiSearchRequestSchema, {
    maxBytes: 16_384,
    requestId,
  });
  if (!parsedBody.ok) {
    return parsedBody.response;
  }

  const body = parsedBody.data;
  const userId = auth.user.userId;
  const offset = body.offset ?? 0;
  const remainingBudget = Math.max(1, MAX_AI_SEARCH_LIMIT - offset);
  const limit = Math.min(body.limit ?? DEFAULT_AI_SEARCH_LIMIT, remainingBudget);
  const lockKey = `lock:ai-search:${userId}`;
  let lockToken: string | null = null;

  try {
    // Step 4: Burst rate limit (6 req / 60s per user)
    const rl = await timing.measure("ratelimit", () =>
      checkRateLimit({
        bucketKey: `api:search:ai:burst:${userId}`,
        limit: BURST_RATE_LIMIT,
        windowSeconds: BURST_WINDOW_SECONDS,
      }),
    );

    if (!rl.allowed) {
      return rateLimitExceededResponse(
        rl,
        "Terlalu banyak pencarian dalam 1 menit. Tunggu sebentar sebelum mencoba lagi.",
        requestId,
      );
    }

    // Step 5: Acquire per-user in-flight lock to prevent hourly quota TOCTOU race
    lockToken = await timing.measure("lock", () =>
      acquireInFlightLock(lockKey, IN_FLIGHT_LOCK_TTL_SECONDS),
    );

    if (!lockToken) {
      return apiError({
        code: "ANALYSIS_IN_PROGRESS",
        status: 409,
        message: "Pencarian AI sebelumnya masih diproses. Tunggu sebentar lalu coba lagi.",
        requestId,
        timing,
      });
    }

    // Step 6: Hourly quota check (30 uncached searches / hour)
    const quota = await timing.measure("quota", () =>
      getAiUsageQuotaStatus({
        userId,
        actionType: "nl_search",
        limit: AI_SEARCH_HOURLY_LIMIT,
        windowSeconds: HOURLY_QUOTA_WINDOW_SECONDS,
      }),
    );

    // Step 7: Deterministic NL query parsing (0 Flash LLM calls) + override merge
    const parsed = parseNaturalLanguageQuery(body.query);
    const {
      filters: effectiveFilters,
      detectedChips: effectiveChips,
      roleTerms: effectiveRoleTerms,
    } = mergeNlFiltersWithOverrides(parsed, body.overrides);

    const cacheQuery = parsed.normalizedQuery || body.query;
    const isQuotaExhausted = quota.remaining <= 0;

    let embedRes: EmbedSearchQueryResult;
    let activeCvRef: ActiveUnlockedCvRef | null;
    let supportsIterativeScan: boolean;

    if (isQuotaExhausted) {
      // Allow pagination ("Muat Lebih Banyak") and chip adjustments on queries already in L1/L2 cache
      // without invoking Gemini or charging quota; reject uncached queries with 429.
      embedRes = await timing.measure("embed", async () => {
        try {
          return await embedSearchQueryWithCache({
            query: cacheQuery,
            sharedCache: postgresQueryEmbeddingCache,
            cacheOnly: true,
          });
        } catch {
          return {
            embedding: null,
            cacheHit: false,
            usedVectorSearch: false,
            degradedReason: "cache_miss",
          };
        }
      });

      if (!embedRes.cacheHit) {
        return apiError({
          code: "RATE_LIMITED",
          status: 429,
          message: `Kuota pencarian AI jam ini (${quota.limit}/${quota.limit}) sudah penuh. Coba lagi nanti atau gunakan Cari Katalog gratis.`,
          requestId,
          timing,
          headers: buildHourlyQuotaHeaders(quota, {
            remainingOverride: 0,
            includeRetryAfter: true,
          }),
        });
      }

      [activeCvRef, supportsIterativeScan] = await Promise.all([
        timing.measure("cvref", () => getActiveCvRefForUser(userId).catch(() => null)),
        timing.measure("db_cap", () => resolveIterativeScanSupport()),
      ]);
    } else {
      // Steps 8 & 9: Query embedding with L1+L2 cache + active unlocked CV + iterative_scan capability in parallel
      [embedRes, activeCvRef, supportsIterativeScan] = await Promise.all([
        timing.measure("embed", async () => {
          try {
            return await embedSearchQueryWithCache({
              query: cacheQuery,
              sharedCache: postgresQueryEmbeddingCache,
            });
          } catch {
            return {
              embedding: null,
              cacheHit: false,
              usedVectorSearch: false,
              degradedReason: "embedding_unavailable",
            };
          }
        }),
        timing.measure("cvref", () => getActiveCvRefForUser(userId).catch(() => null)),
        timing.measure("db_cap", () => resolveIterativeScanSupport()),
      ]);
    }

    const activeUnlockedCvId = activeCvRef?.id ?? null;
    const quotaCharged = embedRes.usedVectorSearch && !embedRes.cacheHit;

    // Step 10: Hybrid search in PostgreSQL (pgvector + trigram/FTS + progressive relaxation)
    let searchResult: HybridSearchResult;
    try {
      searchResult = await timing.measure("db_hybrid", () =>
        hybridSearchJobs({
          query: body.query,
          normalizedQuery: parsed.normalizedQuery,
          roleTerms: effectiveRoleTerms,
          filters: effectiveFilters,
          queryEmbedding: embedRes.embedding,
          limit,
          ...(offset > 0 ? { offset } : {}),
          activeUnlockedCvId,
          activeCvUserId: activeUnlockedCvId ? userId : null,
          supportsIterativeScan,
        }),
      );
    } catch (searchError) {
      if (quotaCharged) {
        const failureLatencyMs = Math.max(0, Math.round(performance.now() - startedAt));
        await recordAiUsageLog({
          userId,
          actionType: "nl_search",
          status: "success",
          latencyMs: failureLatencyMs,
          metadataJson: {
            usedVectorSearch: true,
            cacheHit: false,
            postEmbedError: true,
          },
        }).catch(() => undefined);
      }
      throw searchError;
    }

    // Step 11: Usage logging + quota computation (only uncached vector embedding calls consume hourly quota)
    const latencyMs = Math.max(0, Math.round(performance.now() - startedAt));

    if (quotaCharged) {
      await timing.measure("log", () =>
        recordAiUsageLog({
          userId,
          actionType: "nl_search",
          status: "success",
          latencyMs,
          metadataJson: {
            usedVectorSearch: searchResult.usedVectorSearch,
            cacheHit: false,
            relaxed: searchResult.relaxed,
            resultCount: searchResult.items.length,
          },
        }),
      );
    } else if (!embedRes.usedVectorSearch) {
      await timing.measure("log", () =>
        recordAiUsageLog({
          userId,
          actionType: "nl_search",
          status: "fallback",
          latencyMs,
          metadataJson: {
            usedVectorSearch: searchResult.usedVectorSearch,
            cacheHit: embedRes.cacheHit,
            relaxed: searchResult.relaxed,
            resultCount: searchResult.items.length,
            degradedReason: embedRes.degradedReason ?? null,
          },
        }).catch(() => undefined),
      );
    }

    const updatedQuota: AiQuotaStatus = quotaCharged
      ? {
          used: quota.used + 1,
          limit: quota.limit,
          remaining: Math.max(0, quota.remaining - 1),
          resetAt: quota.resetAt,
        }
      : {
          used: quota.used,
          limit: quota.limit,
          remaining: quota.remaining,
          resetAt: quota.resetAt,
        };

    const degradedMode = !embedRes.usedVectorSearch;
    const degradedNotice = degradedMode ? DEGRADED_NOTICE_ID : null;
    const totalAvailable = Math.min(searchResult.totalCandidates, MAX_AI_SEARCH_LIMIT);
    const hasMore = offset + searchResult.items.length < totalAvailable;

    return apiSuccess(
      {
        query: body.query,
        detectedFilters: effectiveFilters,
        detectedChips: effectiveChips,
        items: searchResult.items,
        totalAvailable,
        hasMore,
        offset,
        limit,
        relaxed: searchResult.relaxed,
        relaxedFilters: searchResult.relaxedFilters,
        relaxationMessage: searchResult.relaxationMessage,
        usedVectorSearch: searchResult.usedVectorSearch,
        degradedMode,
        degradedNotice,
        quota: updatedQuota,
      },
      {
        requestId,
        timing,
        headers: {
          "Cache-Control": "private, no-store",
          ...buildHourlyQuotaHeaders(updatedQuota),
        },
      },
    );
  } catch {
    return apiError({
      code: "INTERNAL_ERROR",
      status: 500,
      message: "Gagal menjalankan pencarian pintar saat ini. Silakan coba lagi.",
      requestId,
      timing,
    });
  } finally {
    if (lockToken) {
      await releaseInFlightLock(lockKey, lockToken).catch(() => undefined);
    }
  }
}
