import type { SharedQueryEmbeddingCache } from "@lamarin/ai";
import { getCachedQueryEmbedding, upsertCachedQueryEmbedding } from "@lamarin/db";

export const postgresQueryEmbeddingCache: SharedQueryEmbeddingCache = {
  async get(cacheKey, embeddingModel) {
    try {
      return await getCachedQueryEmbedding({
        cacheKey,
        embeddingModel,
      });
    } catch {
      return null;
    }
  },

  async set(cacheKey, vector, embeddingModel) {
    try {
      await upsertCachedQueryEmbedding({
        cacheKey,
        embedding: vector,
        embeddingModel,
      });
    } catch {
      // Best-effort shared cache population: never fail interactive search.
    }
  },
};
