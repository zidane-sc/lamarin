import { createHash } from "node:crypto";
import { DEFAULT_EMBEDDING_MODEL } from "@lamarin/db";
import { embedSingleText } from "../provider/gemini";
import { extractSafeErrorDetails } from "../provider/retry";

const DEFAULT_CACHE_TTL_MS = 15 * 60 * 1000;
const DEFAULT_CACHE_MAX_ENTRIES = 500;
const INTERACTIVE_EMBED_TIMEOUT_MS = 5_000;
const INTERACTIVE_EMBED_MAX_RETRIES = 1;

interface CacheEntry {
  vec: number[];
  expiresAt: number;
}

export interface QueryEmbeddingCacheOptions {
  ttlMs?: number;
  maxEntries?: number;
  nowFn?: () => number;
}

export interface SharedQueryEmbeddingCache {
  get(cacheKey: string, embeddingModel: string): Promise<number[] | null>;
  set(cacheKey: string, vector: number[], embeddingModel: string): Promise<void>;
}

export interface EmbedSearchQueryResult {
  embedding: number[] | null;
  cacheHit: boolean;
  usedVectorSearch: boolean;
  degradedReason: string | null;
  errorMessage?: string | null;
  httpStatus?: number | null;
  errorCode?: string | null;
}

export interface EmbedSearchQueryInput {
  query: string;
  embeddingModel?: string;
  cache?: QueryEmbeddingCache;
  sharedCache?: SharedQueryEmbeddingCache;
  embedFn?: (text: string) => Promise<number[]>;
  cacheOnly?: boolean;
}

/**
 * Normalizes raw search text: lowercases, strips punctuation noise while keeping
 * tech tokens (such as Next.js, .NET, C#, CI/CD, UI/UX), and collapses whitespace.
 */
export function normalizeSearchQueryText(query: string): string {
  if (typeof query !== "string") {
    return "";
  }

  return query
    .trim()
    .toLowerCase()
    .replace(/[?!,;:"'()[\]{}<>|\\*~`–—]+/g, " ")
    .replace(/(?:^|\s)&+(?:\s|$)/g, " ")
    .replace(/(?<![a-z0-9])[./-]+(?![a-z0-9#])|(?<=[a-z0-9])\.(?![a-z0-9])/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function resolveEmbeddingModelKey(embeddingModel?: string): string {
  if (typeof embeddingModel !== "string") {
    return DEFAULT_EMBEDDING_MODEL;
  }
  const trimmed = embeddingModel.trim().toLowerCase();
  return trimmed.length > 0 ? trimmed : DEFAULT_EMBEDDING_MODEL;
}

/**
 * Normalizes a search query + embedding model into a deterministic cache key
 * so cached query embeddings never cross embedding model boundaries.
 */
export function normalizeQueryCacheKey(
  query: string,
  embeddingModel: string = DEFAULT_EMBEDDING_MODEL,
): string {
  const normalizedText = normalizeSearchQueryText(query);
  if (!normalizedText) {
    return "";
  }
  return `${resolveEmbeddingModelKey(embeddingModel)}::${normalizedText}`;
}

export class QueryEmbeddingCache {
  private readonly ttlMs: number;
  private readonly maxEntries: number;
  private readonly nowFn: () => number;
  private readonly entries = new Map<string, CacheEntry>();

  constructor(options?: QueryEmbeddingCacheOptions) {
    const rawTtl = options?.ttlMs;
    this.ttlMs =
      typeof rawTtl === "number" && Number.isFinite(rawTtl)
        ? Math.max(0, rawTtl)
        : DEFAULT_CACHE_TTL_MS;

    const rawMax = options?.maxEntries;
    this.maxEntries =
      typeof rawMax === "number" && Number.isFinite(rawMax)
        ? Math.max(0, Math.trunc(rawMax))
        : DEFAULT_CACHE_MAX_ENTRIES;

    this.nowFn = options?.nowFn ?? (() => Date.now());
  }

  get(key: string, embeddingModel: string = DEFAULT_EMBEDDING_MODEL): number[] | null {
    const normalizedKey = normalizeQueryCacheKey(key, embeddingModel);
    if (!normalizedKey) {
      return null;
    }

    const entry = this.entries.get(normalizedKey);
    if (!entry) {
      return null;
    }

    if (this.nowFn() >= entry.expiresAt) {
      this.entries.delete(normalizedKey);
      return null;
    }

    // Refresh insertion order so recently accessed entries stay warm (LRU)
    this.entries.delete(normalizedKey);
    this.entries.set(normalizedKey, entry);

    return [...entry.vec];
  }

  set(key: string, vec: number[], embeddingModel: string = DEFAULT_EMBEDDING_MODEL): void {
    const normalizedKey = normalizeQueryCacheKey(key, embeddingModel);
    if (!normalizedKey || this.maxEntries === 0 || this.ttlMs === 0) {
      return;
    }
    if (!Array.isArray(vec) || vec.length === 0) {
      return;
    }

    if (this.entries.has(normalizedKey)) {
      this.entries.delete(normalizedKey);
    } else if (this.entries.size >= this.maxEntries) {
      this.pruneExpired();
      while (this.entries.size >= this.maxEntries) {
        const oldestKey = this.entries.keys().next().value;
        if (oldestKey === undefined) {
          break;
        }
        this.entries.delete(oldestKey);
      }
    }

    this.entries.set(normalizedKey, {
      vec: [...vec],
      expiresAt: this.nowFn() + this.ttlMs,
    });
  }

  clear(): void {
    this.entries.clear();
  }

  size(): number {
    this.pruneExpired();
    return this.entries.size;
  }

  private pruneExpired(): void {
    const now = this.nowFn();
    for (const [key, entry] of this.entries) {
      if (now >= entry.expiresAt) {
        this.entries.delete(key);
      }
    }
  }
}

export const defaultQueryEmbeddingCache = new QueryEmbeddingCache();

const inFlightQueryEmbeddings = new WeakMap<
  QueryEmbeddingCache,
  Map<string, Promise<EmbedSearchQueryResult>>
>();

function extractSafeErrorMessage(err: unknown): string {
  if (err instanceof Error) {
    return err.message;
  }
  if (typeof err === "string") {
    return err;
  }
  return "";
}

function extractErrorCodeOrStatus(err: unknown): { status: number | null; code: string | null } {
  if (typeof err !== "object" || err === null) {
    return { status: null, code: null };
  }
  const record = err as Record<string, unknown>;
  const status = typeof record.status === "number" ? record.status : null;
  const code = typeof record.code === "string" ? record.code.toUpperCase() : null;
  return { status, code };
}

function classifyDegradedReason(err: unknown): string {
  const message = extractSafeErrorMessage(err);
  const { status, code } = extractErrorCodeOrStatus(err);

  if (
    status === 401 ||
    status === 403 ||
    /GEMINI_API_KEY|API_KEY_INVALID|API key not valid|UNAUTHENTICATED|PERMISSION_DENIED/i.test(
      message,
    )
  ) {
    return "Pencarian semantik belum dikonfigurasi, menampilkan hasil berbasis kata kunci.";
  }

  if (
    status === 429 ||
    /\b(?:429|RESOURCE_EXHAUSTED|rate\s*limit|too many requests)\b/i.test(message)
  ) {
    return "Layanan pencarian semantik sedang sibuk, menampilkan hasil berbasis kata kunci.";
  }

  if (
    code === "ETIMEDOUT" ||
    code === "ESOCKETTIMEDOUT" ||
    /\b(?:timeout|timed?\s*out|DEADLINE_EXCEEDED|AbortError)\b/i.test(message)
  ) {
    return "Waktu pemrosesan pencarian semantik habis, menampilkan hasil berbasis kata kunci.";
  }

  if (
    code === "ECONNRESET" ||
    code === "ECONNREFUSED" ||
    /\b(?:ECONNRESET|ECONNREFUSED|fetch failed|network(?:\s+error)?)\b/i.test(message)
  ) {
    return "Koneksi layanan pencarian semantik terganggu, menampilkan hasil berbasis kata kunci.";
  }

  if (/InvalidEmbeddingVectorError|embedding/i.test(message)) {
    return "Vektor pencarian tidak valid, menampilkan hasil berbasis kata kunci.";
  }

  return "Pencarian semantik sementara tidak tersedia, menampilkan hasil berbasis kata kunci.";
}

function isValidFiniteVector(values: unknown): values is number[] {
  if (!Array.isArray(values) || values.length === 0) {
    return false;
  }
  for (const item of values) {
    if (typeof item !== "number" || !Number.isFinite(item)) {
      return false;
    }
  }
  return true;
}

/**
 * Computes a deterministic SHA-256 cache key for cross-instance shared L2 storage.
 * Raw search query text is never persisted to shared storage.
 */
export function computeQueryEmbeddingCacheHash(
  query: string,
  embeddingModel: string = DEFAULT_EMBEDDING_MODEL,
): string {
  const normalizedKey = normalizeQueryCacheKey(query, embeddingModel);
  if (!normalizedKey) {
    return "";
  }
  return createHash("sha256").update(normalizedKey).digest("hex");
}

export async function embedSearchQueryWithCache(
  input: EmbedSearchQueryInput,
): Promise<EmbedSearchQueryResult> {
  const activeCache = input.cache ?? defaultQueryEmbeddingCache;
  const embeddingModel = resolveEmbeddingModelKey(input.embeddingModel);
  const cacheKey = normalizeQueryCacheKey(input.query, embeddingModel);

  if (!cacheKey) {
    return {
      embedding: null,
      cacheHit: false,
      usedVectorSearch: false,
      degradedReason: "Kueri pencarian kosong.",
    };
  }

  const cachedVector = activeCache.get(input.query, embeddingModel);
  if (cachedVector) {
    return {
      embedding: cachedVector,
      cacheHit: true,
      usedVectorSearch: true,
      degradedReason: null,
    };
  }

  // Single-flight: identical concurrent queries share one L2/Gemini call instead of
  // each burning embedding quota. Joiners did not call the API, so they report
  // cacheHit (and are therefore not charged against the user's AI quota).
  let inFlightForCache = inFlightQueryEmbeddings.get(activeCache);
  if (!inFlightForCache) {
    inFlightForCache = new Map();
    inFlightQueryEmbeddings.set(activeCache, inFlightForCache);
  }
  const pending = inFlightForCache.get(cacheKey);
  if (pending) {
    const shared = await pending;
    return shared.embedding
      ? { ...shared, embedding: [...shared.embedding], cacheHit: true }
      : shared;
  }

  const trimmedQuery = input.query.trim();
  const sharedCache = input.sharedCache;
  const cacheHash = sharedCache ? computeQueryEmbeddingCacheHash(input.query, embeddingModel) : "";

  if (input.cacheOnly) {
    if (sharedCache && cacheHash) {
      try {
        const l2Vector = await sharedCache.get(cacheHash, embeddingModel);
        if (isValidFiniteVector(l2Vector)) {
          activeCache.set(input.query, l2Vector, embeddingModel);
          return {
            embedding: [...l2Vector],
            cacheHit: true,
            usedVectorSearch: true,
            degradedReason: null,
          };
        }
      } catch {
        // Best-effort L2 lookup: cache outage treated as miss under cacheOnly mode.
      }
    }

    return {
      embedding: null,
      cacheHit: false,
      usedVectorSearch: false,
      degradedReason: "cache_miss",
    };
  }

  const compute = async (): Promise<EmbedSearchQueryResult> => {
    if (sharedCache && cacheHash) {
      try {
        const l2Vector = await sharedCache.get(cacheHash, embeddingModel);
        if (isValidFiniteVector(l2Vector)) {
          activeCache.set(input.query, l2Vector, embeddingModel);
          return {
            embedding: [...l2Vector],
            cacheHit: true,
            usedVectorSearch: true,
            degradedReason: null,
          };
        }
      } catch {
        // Best-effort L2 lookup: treat cache outage as miss and fall through to Gemini.
      }
    }

    try {
      const vector = input.embedFn
        ? await input.embedFn(trimmedQuery)
        : await embedSingleText(trimmedQuery, {
            taskType: "RETRIEVAL_QUERY",
            timeoutMs: INTERACTIVE_EMBED_TIMEOUT_MS,
            maxRetries: INTERACTIVE_EMBED_MAX_RETRIES,
          });

      if (!isValidFiniteVector(vector)) {
        return {
          embedding: null,
          cacheHit: false,
          usedVectorSearch: false,
          degradedReason: "Vektor pencarian tidak valid, menampilkan hasil berbasis kata kunci.",
        };
      }

      activeCache.set(input.query, vector, embeddingModel);

      if (sharedCache && cacheHash) {
        try {
          await sharedCache.set(cacheHash, [...vector], embeddingModel);
        } catch {
          // Best-effort L2 populate: search still succeeds if shared cache write fails.
        }
      }

      return {
        embedding: [...vector],
        cacheHit: false,
        usedVectorSearch: true,
        degradedReason: null,
      };
    } catch (err) {
      const details = extractSafeErrorDetails(err);
      return {
        embedding: null,
        cacheHit: false,
        usedVectorSearch: false,
        degradedReason: classifyDegradedReason(err),
        errorMessage: details.errorMessage,
        httpStatus: details.httpStatus,
        errorCode: details.errorCode,
      };
    }
  };

  const promise = compute();
  inFlightForCache.set(cacheKey, promise);
  try {
    return await promise;
  } finally {
    inFlightForCache.delete(cacheKey);
  }
}
