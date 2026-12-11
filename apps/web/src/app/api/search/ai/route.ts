import { createHash } from "node:crypto";
import {
  type EmbedSearchQueryResult,
  embedSearchQueryWithCache,
  parseNaturalLanguageQuery,
} from "@lamarin/ai";
import {
  checkDbHealth,
  DEFAULT_AI_SEARCH_LIMIT,
  getActiveCvRefForUser,
  getCreditBalanceForUser,
  type HybridSearchResult,
  hybridSearchJobs,
  MAX_AI_SEARCH_LIMIT,
  PAID_SEARCH_SESSION_TTL_SECONDS,
  recordAiUsageLog,
  refundCreditsForAiAction,
  reserveCreditsForAiAction,
} from "@lamarin/db";
import { buildAiErrorMetadata, getSafeAiErrorDetails } from "@/lib/ai/error-log";
import { resolveAiFeatureConfig } from "@/lib/ai/runtime-config";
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
  hasActiveRateLimitBucket,
  rateLimitExceededResponse,
  releaseInFlightLock,
  setSessionBucket,
} from "@/lib/rate-limit";
import { aiSearchRequestSchema, mergeNlFiltersWithOverrides } from "@/lib/search/ai-search";
import { postgresQueryEmbeddingCache } from "@/lib/search/shared-cache";
import { assertSameOrigin, buildOriginErrorResponse } from "@/lib/security";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const BURST_RATE_LIMIT = 6;
const BURST_WINDOW_SECONDS = 60;
const IN_FLIGHT_LOCK_TTL_SECONDS = 30;
const ITERATIVE_SCAN_CACHE_TTL_MS = 5 * 60 * 1000;
const DEGRADED_NOTICE_BASE =
  "Pencarian semantik sedang dalam mode cadangan — hasil tetap diurutkan berdasarkan keahlian & kata kunci relevan.";

function buildDegradedRefundNotice(credits: number): string {
  return `Pencarian semantik sedang dalam mode cadangan — ${credits} kredit dikembalikan otomatis dan hasil tetap diurutkan berdasarkan keahlian & kata kunci relevan.`;
}

let cachedIterativeScanSupport: { supported: boolean; expiresAt: number } | null = null;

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
    const [creditBalance, runtimeConfig] = await Promise.all([
      timing.measure("db.credits.balance", () =>
        getCreditBalanceForUser(auth.user.userId, { assumeVerified: true }),
      ),
      timing.measure("ai.config", () => resolveAiFeatureConfig("nl_search")),
    ]);

    return apiSuccess(
      {
        creditBalance,
        costPerQuery: runtimeConfig.creditCost,
        isEnabled: runtimeConfig.isEnabled,
        maintenanceMessage: runtimeConfig.maintenanceMessage,
      },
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
      message: "Gagal memuat saldo kredit pencarian AI.",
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

  // Step 2: Verified user auth + AI feature config + pgvector iterative_scan capability in parallel
  const [auth, runtimeConfig, supportsIterativeScan] = await Promise.all([
    timing.measure("auth", () => requireVerifiedUser(requestId)),
    timing.measure("ai.config", () => resolveAiFeatureConfig("nl_search")),
    timing.measure("db_cap", () => resolveIterativeScanSupport()),
  ]);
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

  if (!runtimeConfig.isEnabled) {
    return apiError({
      code: "AI_UNAVAILABLE",
      status: 503,
      message:
        runtimeConfig.maintenanceMessage ??
        "Layanan Pencarian Pintar AI sedang dalam pemeliharaan sementara. Gunakan filter katalog atau coba lagi sebentar lagi.",
      requestId,
      timing,
    });
  }
  const nlSearchCost = runtimeConfig.creditCost;
  const effectiveBurstLimit = runtimeConfig.burstLimitPerMin || BURST_RATE_LIMIT;

  // Step 4: Burst rate limit + active CV ref + continuation session check in parallel
  const querySessionHash = createHash("sha256")
    .update(body.query.trim().toLowerCase(), "utf8")
    .digest("hex")
    .slice(0, 24);
  const sessionBucketKey = `paid:ai-search:${userId}:${querySessionHash}`;
  const isContinuationRequest = offset > 0 || body.overrides !== undefined;

  const [burstRate, activeCvRef, isFreeSessionAction] = await Promise.all([
    timing.measure("ratelimit", () =>
      checkRateLimit({
        bucketKey: `api:search:ai:burst:${userId}`,
        limit: effectiveBurstLimit,
        windowSeconds: BURST_WINDOW_SECONDS,
      }),
    ),
    timing.measure("cvref", () => getActiveCvRefForUser(userId).catch(() => null)),
    isContinuationRequest
      ? timing
          .measure("session_check", () => hasActiveRateLimitBucket(sessionBucketKey))
          .catch(() => false)
      : Promise.resolve(false),
  ]);

  if (!burstRate.allowed) {
    return rateLimitExceededResponse(
      burstRate,
      "Terlalu banyak pencarian AI dalam satu menit. Tunggu sebentar lalu coba lagi.",
      requestId,
    );
  }

  // Step 5: Per-user in-flight lock
  const lockBucketKey = `lock:ai-search:${userId}`;
  const lockToken = await timing.measure("lock", () =>
    acquireInFlightLock(lockBucketKey, IN_FLIGHT_LOCK_TTL_SECONDS),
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

  let reservedCredits = false;
  let reservedBalance = 0;
  let refundedInfo: { refunded: true; creditBalance: number } | null = null;
  const spendIdempotencyKey = `ai:nl_search:${userId}:${requestId}`;

  const refundReservedSearch = async (reason: string): Promise<number> => {
    if (!reservedCredits) {
      return reservedBalance;
    }
    try {
      const refunded = await refundCreditsForAiAction({
        userId,
        amount: nlSearchCost,
        actionType: "nl_search",
        originalIdempotencyKey: spendIdempotencyKey,
        description: `Refund otomatis Pencarian Pintar AI (${reason})`,
        referenceId: querySessionHash,
        metadataJson: { query: body.query, reason },
      });
      reservedCredits = false;
      reservedBalance = refunded.balance;
      refundedInfo = { refunded: true, creditBalance: refunded.balance };
      return refunded.balance;
    } catch {
      return reservedBalance;
    }
  };

  try {
    // Step 6: Deterministic NL parser (0 LLM calls)
    const parsed = parseNaturalLanguageQuery(body.query);
    const {
      filters: effectiveFilters,
      detectedChips,
      roleTerms: effectiveRoleTerms,
    } = mergeNlFiltersWithOverrides(parsed, body.overrides);

    const cacheQuery = parsed.normalizedQuery || body.query;
    let creditsReservationResult:
      | { ok: true; balance: number }
      | { ok: false; balance: number; required: number }
      | null = null;

    if (!isFreeSessionAction && nlSearchCost > 0) {
      const reservation = await timing.measure("db.credits.reserve", () =>
        reserveCreditsForAiAction({
          userId,
          amount: nlSearchCost,
          actionType: "nl_search",
          description: `Pencarian Pintar AI · "${body.query.slice(0, 60)}"`,
          idempotencyKey: spendIdempotencyKey,
          referenceId: querySessionHash,
          metadataJson: { query: body.query, offset },
          assumeVerified: true,
        }),
      );

      if (!reservation.ok) {
        creditsReservationResult = {
          ok: false,
          balance: reservation.balance,
          required: reservation.required,
        };
      } else {
        reservedCredits = true;
        reservedBalance = reservation.balance;
        creditsReservationResult = { ok: true, balance: reservation.balance };
      }
    } else {
      reservedBalance = await getCreditBalanceForUser(userId, { assumeVerified: true }).catch(
        () => 0,
      );
    }

    if (creditsReservationResult && !creditsReservationResult.ok) {
      return apiError({
        code: "INSUFFICIENT_CREDITS",
        status: 402,
        message: `Kredit kamu (${creditsReservationResult.balance} kredit) belum cukup untuk Pencarian Pintar AI (${creditsReservationResult.required} kredit).`,
        requestId,
        timing,
        details: {
          required: creditsReservationResult.required,
          balance: creditsReservationResult.balance,
        },
      });
    }

    // Step 7: Query embedding with L1+L2 cache (only after credit check passes)
    const embedRes: EmbedSearchQueryResult = await timing.measure("embed", async () => {
      try {
        return await embedSearchQueryWithCache({
          query: cacheQuery,
          sharedCache: postgresQueryEmbeddingCache,
        });
      } catch (err) {
        const details = getSafeAiErrorDetails(err);
        return {
          embedding: null,
          cacheHit: false,
          usedVectorSearch: false,
          degradedReason: "embedding_unavailable",
          errorMessage: details.errorMessage,
          httpStatus: details.httpStatus,
          errorCode: details.errorCode,
        };
      }
    });

    const activeUnlockedCvId = activeCvRef?.id ?? null;

    // Step 8: Hybrid search in PostgreSQL (pgvector + trigram/FTS + progressive relaxation)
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
      if (reservedCredits) {
        await refundReservedSearch("gagal_query_db");
      }
      if (embedRes.usedVectorSearch && !embedRes.cacheHit) {
        const failureLatencyMs = Math.max(0, Math.round(performance.now() - startedAt));
        await recordAiUsageLog({
          userId,
          actionType: "nl_search",
          status: "error",
          latencyMs: failureLatencyMs,
          metadataJson: buildAiErrorMetadata(searchError, {
            usedVectorSearch: true,
            cacheHit: false,
            postEmbedError: true,
            reason: "hybrid_search_failed",
          }),
        }).catch(() => undefined);
      }
      throw searchError;
    }

    let creditsCharged = reservedCredits ? nlSearchCost : 0;
    let creditsRefunded = 0;

    const postSearchTasks: Promise<unknown>[] = [];
    // If we reserved credits for AI semantic search, but Gemini embedding failed completely, auto-refund!
    if (reservedCredits && !embedRes.usedVectorSearch) {
      postSearchTasks.push(
        refundReservedSearch(embedRes.degradedReason ?? "embedding_unavailable"),
      );
      creditsCharged = 0;
      creditsRefunded = nlSearchCost;
    } else if (!isFreeSessionAction && embedRes.usedVectorSearch) {
      // Unlock 2h free pagination & filter-chip adjustments for this paid query
      postSearchTasks.push(
        setSessionBucket(sessionBucketKey, PAID_SEARCH_SESSION_TTL_SECONDS).catch(() => undefined),
      );
    }

    const latencyMs = Math.max(0, Math.round(performance.now() - startedAt));
    if (embedRes.usedVectorSearch && !embedRes.cacheHit) {
      postSearchTasks.push(
        timing.measure("log", () =>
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
              creditsCharged,
            },
          }).catch(() => undefined),
        ),
      );
    } else if (!embedRes.usedVectorSearch) {
      postSearchTasks.push(
        timing.measure("log", () =>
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
              degradedReason: embedRes.degradedReason ?? "vector_unavailable",
              creditsRefunded,
              ...(embedRes.errorMessage ? { errorMessage: embedRes.errorMessage } : {}),
              ...(embedRes.httpStatus !== null && embedRes.httpStatus !== undefined
                ? { httpStatus: embedRes.httpStatus }
                : {}),
              ...(embedRes.errorCode ? { errorCode: embedRes.errorCode } : {}),
            },
          }).catch(() => undefined),
        ),
      );
    }

    if (postSearchTasks.length > 0) {
      await Promise.all(postSearchTasks);
    }

    const totalAvailable = Math.min(
      MAX_AI_SEARCH_LIMIT,
      Math.max(offset + searchResult.items.length, searchResult.totalCandidates),
    );
    const hasMore =
      searchResult.items.length > 0 &&
      offset + searchResult.items.length < totalAvailable &&
      offset + searchResult.items.length < MAX_AI_SEARCH_LIMIT;

    return apiSuccess(
      {
        query: body.query,
        detectedFilters: effectiveFilters,
        detectedChips,
        items: searchResult.items,
        totalAvailable,
        hasMore,
        offset,
        limit,
        relaxed: searchResult.relaxed,
        relaxedFilters: searchResult.relaxedFilters,
        relaxationMessage: searchResult.relaxationMessage,
        usedVectorSearch: searchResult.usedVectorSearch,
        degradedMode: !searchResult.usedVectorSearch,
        degradedNotice: searchResult.usedVectorSearch
          ? null
          : creditsRefunded > 0
            ? buildDegradedRefundNotice(creditsRefunded)
            : DEGRADED_NOTICE_BASE,
        creditsCharged,
        creditsRefunded,
        creditBalance: reservedBalance,
        isFreeSessionAction,
      },
      {
        requestId,
        timing,
        headers: {
          ...burstRate.headers,
          "Cache-Control": "private, no-store",
        },
      },
    );
  } catch (err) {
    if (reservedCredits) {
      await refundReservedSearch("error_tak_terduga");
    }
    if (refundedInfo) {
      return apiError({
        code: "INTERNAL_ERROR",
        status: 500,
        message: `Gagal menjalankan Pencarian Pintar AI. ${nlSearchCost} kredit telah dikembalikan otomatis.`,
        requestId,
        timing,
        route: "/api/search/ai",
        cause: err,
        details: refundedInfo,
      });
    }
    return apiError({
      code: "INTERNAL_ERROR",
      status: 500,
      message: "Gagal menjalankan Pencarian Pintar AI. Silakan coba lagi.",
      requestId,
      timing,
      route: "/api/search/ai",
      cause: err,
    });
  } finally {
    await releaseInFlightLock(lockBucketKey, lockToken).catch(() => undefined);
  }
}
