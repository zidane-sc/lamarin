import { embedSearchQueryWithCache, parseNaturalLanguageQuery } from "@lamarin/ai";
import { checkDbHealth, hybridSearchJobs } from "@lamarin/db";
import { z } from "zod";
import { requireAdmin } from "@/lib/auth";
import {
  apiError,
  apiSuccess,
  generateRequestId,
  parseJsonBody,
  ServerTiming,
} from "@/lib/http/response";
import {
  type CheckRateLimitResult,
  checkRateLimit,
  rateLimitExceededResponse,
} from "@/lib/rate-limit";
import { mergeNlFiltersWithOverrides } from "@/lib/search/ai-search";
import { postgresQueryEmbeddingCache } from "@/lib/search/shared-cache";
import { assertSameOrigin, buildOriginErrorResponse } from "@/lib/security";

export const dynamic = "force-dynamic";

const PLAYGROUND_RATE_LIMIT = 40 as const;
const PLAYGROUND_WINDOW_SECONDS = 60 as const;

const playgroundSchema = z
  .object({
    query: z.string().trim().min(3, "Masukkan minimal 3 karakter.").max(300),
    useLiveEmbedding: z.boolean().optional(),
    limit: z.number().int().min(1).max(15).optional(),
  })
  .strict();

export async function POST(req: Request) {
  const requestId = generateRequestId();
  const timing = new ServerTiming();

  const originCheck = assertSameOrigin(req);
  if (!originCheck.ok) {
    return buildOriginErrorResponse(originCheck.reason, requestId);
  }

  const auth = await timing.measure("auth", () => requireAdmin(requestId));
  if (!auth.ok) {
    return auth.response;
  }

  let rl: CheckRateLimitResult;
  try {
    rl = await timing.measure("ratelimit", () =>
      checkRateLimit({
        bucketKey: ["api", "admin", "ai-usage", "search-playground", "post", auth.user.userId].join(
          ":",
        ),
        limit: PLAYGROUND_RATE_LIMIT,
        windowSeconds: PLAYGROUND_WINDOW_SECONDS,
      }),
    );
  } catch {
    return apiError({
      code: "INTERNAL_ERROR",
      status: 503,
      message: "Layanan pembatas permintaan admin sementara tidak tersedia.",
      requestId,
      timing,
    });
  }

  if (!rl.allowed) {
    return rateLimitExceededResponse(rl, "Terlalu banyak percobaan di playground AI.", requestId);
  }

  const parsedBody = await parseJsonBody(req, playgroundSchema, {
    maxBytes: 8_192,
    requestId,
  });
  if (!parsedBody.ok) {
    return parsedBody.response;
  }

  const { query, useLiveEmbedding = false, limit = 6 } = parsedBody.data;

  try {
    const parsed = parseNaturalLanguageQuery(query);
    const { filters, detectedChips, roleTerms } = mergeNlFiltersWithOverrides(parsed, undefined);

    let queryEmbedding: number[] | null = null;
    let cacheHit = false;
    let embeddingUsed = false;
    let degradedReason: string | null = null;

    if (useLiveEmbedding) {
      const embedRes = await timing.measure("ai.playground.embed", async () => {
        try {
          return await embedSearchQueryWithCache({
            query: parsed.normalizedQuery || query,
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
      });
      queryEmbedding = embedRes.embedding;
      cacheHit = embedRes.cacheHit;
      embeddingUsed = embedRes.usedVectorSearch;
      degradedReason = embedRes.degradedReason ?? null;
    }

    const dbHealth = await checkDbHealth().catch(() => null);
    const supportsIterativeScan = Boolean(dbHealth?.ok && dbHealth.supportsIterativeScan);

    const searchResult = await timing.measure("db.playground.search", () =>
      hybridSearchJobs({
        query,
        normalizedQuery: parsed.normalizedQuery,
        roleTerms,
        filters,
        queryEmbedding,
        limit,
        supportsIterativeScan,
      }),
    );

    return apiSuccess(
      {
        query,
        parsed: {
          normalizedQuery: parsed.normalizedQuery,
          roleTerms,
          skills: parsed.skills,
          cluster: parsed.cluster,
          workMode: parsed.workMode,
          employmentType: parsed.employmentType,
          experienceLevel: parsed.experienceLevel,
          city: parsed.city,
          salaryMin: parsed.salaryMin,
        },
        detectedChips,
        embeddingRequested: useLiveEmbedding,
        embeddingUsed,
        cacheHit,
        degradedReason,
        usedVectorSearch: searchResult.usedVectorSearch,
        relaxed: searchResult.relaxed,
        relaxedFilters: searchResult.relaxedFilters,
        relaxationMessage: searchResult.relaxationMessage,
        totalCandidates: searchResult.totalCandidates,
        items: searchResult.items.map((item) => ({
          id: item.id,
          title: item.title,
          companyName: item.companyName,
          sourcePortal: item.sourcePortal,
          city: item.city,
          workMode: item.workMode,
          employmentType: item.employmentType,
          categoryCluster: item.categoryCluster,
          relevanceScore: item.relevanceScore,
          vectorSimilarity: item.vectorSimilarity,
          keywordScore: item.keywordScore,
          matchedTerms: item.matchedTerms,
          requiredSkills: item.requiredSkills,
        })),
      },
      {
        requestId,
        timing,
        headers: {
          ...rl.headers,
          "Cache-Control": "private, no-store",
        },
      },
    );
  } catch {
    return apiError({
      code: "INTERNAL_ERROR",
      status: 500,
      message: "Gagal menjalankan pengujian AI Search Playground.",
      requestId,
      timing,
    });
  }
}
