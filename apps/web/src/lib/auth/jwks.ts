export interface SupabaseJwk {
  kty: "RSA" | "EC" | "oct" | (string & {});
  key_ops: string[];
  alg?: string;
  kid?: string;
  [key: string]: unknown;
}

export interface SupabaseJwks {
  keys: SupabaseJwk[];
}

const JWKS_CACHE_TTL_MS = 3_600_000;
const JWKS_FETCH_TIMEOUT_MS = 2_500;

type GlobalJwksState = {
  jwks: SupabaseJwks;
  expiresAtMs: number;
  origin: string;
};

const globalForJwks = globalThis as typeof globalThis & {
  __lamarinSupabaseJwksCache?: GlobalJwksState;
  __lamarinSupabaseJwksInflight?: Promise<SupabaseJwks | undefined>;
};

export function parseSupabaseJwksPayload(raw: unknown): SupabaseJwks | undefined {
  if (!raw || typeof raw !== "object") {
    return undefined;
  }

  const candidate = raw as { keys?: unknown };
  if (!Array.isArray(candidate.keys) || candidate.keys.length === 0) {
    return undefined;
  }

  const validKeys: SupabaseJwk[] = [];
  for (const item of candidate.keys) {
    if (!item || typeof item !== "object") {
      continue;
    }
    const key = item as Record<string, unknown>;
    if (typeof key.kty !== "string" || key.kty.length === 0) {
      continue;
    }
    validKeys.push({
      ...key,
      kty: key.kty,
      key_ops: Array.isArray(key.key_ops)
        ? key.key_ops.filter((op): op is string => typeof op === "string")
        : ["verify"],
      ...(typeof key.alg === "string" ? { alg: key.alg } : {}),
      ...(typeof key.kid === "string" ? { kid: key.kid } : {}),
    });
  }

  return validKeys.length > 0 ? { keys: validKeys } : undefined;
}

function normalizeSupabaseOrigin(rawUrl: string | undefined): string | null {
  const trimmed = rawUrl?.trim();
  if (!trimmed) {
    return null;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return null;
    }
    return parsed.origin;
  } catch {
    return null;
  }
}

export async function fetchSupabaseJwksFromOrigin(
  supabaseOrigin: string,
  fetchImpl: typeof fetch = fetch,
): Promise<SupabaseJwks> {
  const response = await fetchImpl(`${supabaseOrigin}/auth/v1/.well-known/jwks.json`, {
    method: "GET",
    headers: { Accept: "application/json" },
    cache: "no-store",
    signal: AbortSignal.timeout(JWKS_FETCH_TIMEOUT_MS),
  });

  if (!response.ok) {
    throw new Error(`Supabase JWKS request failed with HTTP ${response.status}`);
  }

  const payload = (await response.json()) as unknown;
  const parsed = parseSupabaseJwksPayload(payload);
  if (!parsed) {
    throw new Error("Supabase JWKS response contained no usable public keys");
  }

  return parsed;
}

type CachedJwksRunner = (supabaseOrigin: string) => Promise<SupabaseJwks>;
let cachedJwksRunner: CachedJwksRunner | undefined;

async function getDataCachedSupabaseJwks(supabaseOrigin: string): Promise<SupabaseJwks> {
  if (!cachedJwksRunner) {
    try {
      const nextCache = await import("next/cache");
      if (typeof nextCache.unstable_cache === "function") {
        cachedJwksRunner = nextCache.unstable_cache(
          async (origin: string) => fetchSupabaseJwksFromOrigin(origin),
          ["lamarin-supabase-jwks-v1"],
          {
            tags: ["supabase-jwks"],
            revalidate: 3600,
          },
        );
      }
    } catch {
      // Partial test mocks or non-Next runtimes fall through to direct origin fetch.
    }
    if (!cachedJwksRunner) {
      cachedJwksRunner = async (origin: string) => fetchSupabaseJwksFromOrigin(origin);
    }
  }
  return cachedJwksRunner(supabaseOrigin);
}

export async function getCachedSupabaseJwks(
  supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL,
  options: { allowNetworkInTest?: boolean } = {},
): Promise<SupabaseJwks | undefined> {
  const rawInlineJwks = process.env.SUPABASE_JWKS_JSON?.trim();
  if (rawInlineJwks) {
    try {
      const parsedEnv = parseSupabaseJwksPayload(JSON.parse(rawInlineJwks));
      if (parsedEnv) {
        return parsedEnv;
      }
    } catch {
      // Ignore malformed optional override and fall back to cached origin fetch.
    }
  }

  const origin = normalizeSupabaseOrigin(supabaseUrl);
  if (!origin) {
    return undefined;
  }

  const now = Date.now();
  const mem = globalForJwks.__lamarinSupabaseJwksCache;
  if (mem && mem.origin === origin && mem.expiresAtMs > now) {
    return mem.jwks;
  }

  if (process.env.NODE_ENV === "test" && !options.allowNetworkInTest) {
    return undefined;
  }

  if (globalForJwks.__lamarinSupabaseJwksInflight) {
    return globalForJwks.__lamarinSupabaseJwksInflight;
  }

  const loadPromise = (async (): Promise<SupabaseJwks | undefined> => {
    try {
      let jwks: SupabaseJwks;
      try {
        jwks = await getDataCachedSupabaseJwks(origin);
      } catch (err) {
        if (err instanceof Error && err.message.includes("incrementalCache")) {
          jwks = await fetchSupabaseJwksFromOrigin(origin);
        } else {
          throw err;
        }
      }

      globalForJwks.__lamarinSupabaseJwksCache = {
        jwks,
        origin,
        expiresAtMs: Date.now() + JWKS_CACHE_TTL_MS,
      };
      return jwks;
    } catch {
      return undefined;
    } finally {
      globalForJwks.__lamarinSupabaseJwksInflight = undefined;
    }
  })();

  globalForJwks.__lamarinSupabaseJwksInflight = loadPromise;
  return loadPromise;
}

export function resetCachedSupabaseJwksForTests(): void {
  globalForJwks.__lamarinSupabaseJwksCache = undefined;
  globalForJwks.__lamarinSupabaseJwksInflight = undefined;
}
