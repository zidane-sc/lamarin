import { readFileSync } from "node:fs";
import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import postgres, { type Sql } from "postgres";
import * as schema from "./schema/index";

export const STATEMENT_TIMEOUT_MS = 8000 as const;

export interface PgSslTlsOptions {
  ca: string;
  rejectUnauthorized: true;
}

export type PgSslOption = "require" | "prefer" | "allow" | "verify-full" | PgSslTlsOptions | false;

const PG_SSL_MODE_MAP: Readonly<Record<string, PgSslOption>> = {
  disable: false,
  allow: "allow",
  prefer: "prefer",
  require: "require",
  "verify-ca": "verify-full",
  "verify-full": "verify-full",
};

function resolvePgSslCaPem(): string | null {
  const inlineRaw = process.env.PG_SSL_CA_CERT?.trim();
  if (inlineRaw) {
    const unescaped = inlineRaw.replace(/\\n/g, "\n");
    if (unescaped.includes("-----BEGIN ")) {
      return unescaped;
    }
    const decoded = Buffer.from(inlineRaw, "base64").toString("utf8");
    if (decoded.includes("-----BEGIN ")) {
      return decoded;
    }
    throw new Error(
      "Invalid PG_SSL_CA_CERT: expected PEM or base64-encoded PEM CA certificate bundle",
    );
  }

  const rootCertPath = process.env.PGSSLROOTCERT?.trim();
  if (rootCertPath && rootCertPath.toLowerCase() !== "system") {
    const filePem = readFileSync(rootCertPath, "utf8");
    if (!filePem.includes("-----BEGIN ")) {
      throw new Error("Invalid PGSSLROOTCERT: file does not contain a valid PEM certificate");
    }
    return filePem;
  }

  return null;
}

function isLoopbackPgHost(hostname: string): boolean {
  const normalized = hostname.trim().toLowerCase().replace(/\.+$/, "");
  return (
    normalized.length === 0 ||
    normalized === "localhost" ||
    normalized.endsWith(".localhost") ||
    normalized === "127.0.0.1" ||
    normalized === "::1" ||
    normalized === "[::1]"
  );
}

/**
 * Resolves explicit TLS settings for `postgres` clients.
 * `postgres@3.4.10` defaults `ssl` to `false` (plaintext TCP) when `?sslmode=` is absent,
 * and sets `rejectUnauthorized: false` for `"require"`/`"prefer"`/`"allow"`.
 * - When `PG_SSL_CA_CERT` (PEM or base64 PEM) or a file-path `PGSSLROOTCERT` is configured,
 *   enforces full CA + hostname verification (`{ ca, rejectUnauthorized: true }`) for remote
 *   hosts (and explicit TLS connections) unless TLS is explicitly disabled in the URL.
 * - Otherwise preserves explicit URL parameters (`sslmode`, `ssl`, `sslrootcert=system`).
 * - Honors `PGSSLMODE` env var when no URL TLS parameter is set.
 * - Defaults remote/non-loopback hosts to `"require"` (compatible with Supabase's private CA
 *   out of the box) while allowing local loopback dev/test plaintext.
 */
export function resolvePgSslOption(url: string): PgSslOption | undefined {
  const caPem = resolvePgSslCaPem();

  let parsed: URL | null = null;
  try {
    parsed = new URL(url);
  } catch {
    return caPem ? { ca: caPem, rejectUnauthorized: true } : "require";
  }

  const urlSslMode = parsed.searchParams.get("sslmode")?.trim().toLowerCase() ?? "";
  const urlSsl = parsed.searchParams.get("ssl")?.trim().toLowerCase() ?? "";
  const urlSslRootCert = parsed.searchParams.get("sslrootcert")?.trim().toLowerCase() ?? "";

  const isExplicitlyDisabled =
    urlSslMode === "disable" || urlSsl === "false" || urlSsl === "disable";
  const hasExplicitUrlSsl = Boolean(urlSslMode) || Boolean(urlSsl) || urlSslRootCert === "system";

  const socketHost = parsed.searchParams.get("host")?.trim() ?? "";
  const isLocalOrSocket =
    isLoopbackPgHost(parsed.hostname) ||
    (parsed.searchParams.has("host") && socketHost.startsWith("/"));

  if (caPem && !isExplicitlyDisabled && (!isLocalOrSocket || hasExplicitUrlSsl)) {
    return {
      ca: caPem,
      rejectUnauthorized: true,
    };
  }

  if (hasExplicitUrlSsl) {
    return undefined;
  }

  const envSslMode = process.env.PGSSLMODE?.trim().toLowerCase();
  if (envSslMode && Object.hasOwn(PG_SSL_MODE_MAP, envSslMode)) {
    return PG_SSL_MODE_MAP[envSslMode];
  }

  // Unix domain sockets or loopback hosts stay configurable without forced TLS for local dev/CI.
  if (isLocalOrSocket) {
    return undefined;
  }

  return "require";
}

export type DbSchema = typeof schema;
export type Database = PostgresJsDatabase<DbSchema>;

export interface DbHealthResult {
  ok: boolean;
  pgvectorVersion: string | null;
  supportsIterativeScan: boolean;
  latencyMs: number;
  error?: string;
}

type DbClientCache = {
  poolerSql?: Sql;
  poolerTxSql?: Sql;
  poolerDb?: Database;
  directSql?: Sql;
  directTxSql?: Sql;
  directDb?: Database;
  txMutexTail?: Promise<void>;
};

const globalForDb = globalThis as typeof globalThis & {
  __lamarinDbCache?: DbClientCache;
};

function getCache(): DbClientCache {
  if (!globalForDb.__lamarinDbCache) {
    globalForDb.__lamarinDbCache = {};
  }
  return globalForDb.__lamarinDbCache;
}

interface CreatePgClientOptions {
  max: number;
  prepare: boolean;
  maxPipeline?: number;
  statementTimeoutMs?: number;
}

function createPgClient(url: string, options: CreatePgClientOptions): Sql {
  const ssl = resolvePgSslOption(url);
  return postgres(url, {
    prepare: options.prepare,
    max: options.max,
    ...(ssl !== undefined ? { ssl } : {}),
    ...(options.maxPipeline !== undefined ? { max_pipeline: options.maxPipeline } : {}),
    idle_timeout: 20,
    connect_timeout: 10,
    onnotice: () => {},
    ...(options.statementTimeoutMs !== undefined
      ? {
          connection: {
            statement_timeout: options.statementTimeoutMs,
          },
        }
      : {}),
  });
}

async function runWithTxMutex<T>(fn: () => Promise<T>): Promise<T> {
  const cache = getCache();
  const previous = cache.txMutexTail ?? Promise.resolve();
  const run = previous.then(
    () => fn(),
    () => fn(),
  );
  cache.txMutexTail = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

function attachSafePoolerBegin(
  sqlClient: Sql,
  url: string,
  cacheKey: "poolerTxSql" | "directTxSql",
): void {
  // postgres@3.4.10 skips `onexecute` inside `sql.begin()` whenever `max_pipeline: 0` is set
  // (`sent.length < max_pipeline` short-circuits `0 < 0`), throwing `UNSAFE_TRANSACTION` when `max > 1`.
  // Delegate `begin()` lazily to a dedicated `max: 1` pooler connection serialized by an in-process
  // mutex so neither regular queries (`max_pipeline: 0`) nor concurrent transactions ever pipeline
  // `Parse+Describe+Flush` behind `Sync` on PgBouncer/Supavisor `:6543`.
  const getOrCreateTxSql = (): Sql => {
    const cache = getCache();
    let txSql = cache[cacheKey];
    if (!txSql) {
      txSql = createPgClient(url, {
        max: 1,
        prepare: false,
      });
      if (txSql.options) {
        drizzle({ client: txSql, schema });
      }
      cache[cacheKey] = txSql;
    }
    return txSql;
  };

  Object.defineProperty(sqlClient, "begin", {
    configurable: true,
    writable: true,
    value: (...args: unknown[]) =>
      runWithTxMutex(() => {
        const txSql = getOrCreateTxSql();
        return (txSql.begin as (...beginArgs: unknown[]) => Promise<unknown>)(...args);
      }),
  });
}

export function getPgClient(mode: "pooler" | "direct" = "pooler"): Sql {
  const cache = getCache();
  if (mode === "direct") {
    if (!cache.directSql) {
      const url = process.env.DIRECT_URL ?? process.env.DATABASE_URL;
      if (!url) {
        throw new Error("Missing DIRECT_URL or DATABASE_URL environment variable");
      }
      const isPooler = url.includes("pgbouncer=true") || url.includes(":6543");
      cache.directSql = createPgClient(url, {
        max: 5,
        prepare: !isPooler,
        // PgBouncer/Supavisor transaction mode deadlocks when extended-query Parse+Describe+Flush
        // is pipelined behind another query's Sync on the same TCP connection.
        maxPipeline: isPooler ? 0 : undefined,
        statementTimeoutMs: isPooler ? undefined : STATEMENT_TIMEOUT_MS,
      });
      if (isPooler) {
        attachSafePoolerBegin(cache.directSql, url, "directTxSql");
      }
    }
    return cache.directSql;
  }

  if (!cache.poolerSql) {
    const url = process.env.DATABASE_URL;
    if (!url) {
      throw new Error("Missing DATABASE_URL environment variable");
    }
    const isProdOrServerless = process.env.NODE_ENV === "production" || Boolean(process.env.VERCEL);
    cache.poolerSql = createPgClient(url, {
      max: isProdOrServerless ? 3 : 5,
      prepare: false,
      maxPipeline: 0,
    });
    attachSafePoolerBegin(cache.poolerSql, url, "poolerTxSql");
  }
  return cache.poolerSql;
}

export function getDb(): Database {
  const cache = getCache();
  if (!cache.poolerDb) {
    cache.poolerDb = drizzle({ client: getPgClient("pooler"), schema });
  }
  return cache.poolerDb;
}

export function getDirectDb(): Database {
  const cache = getCache();
  if (!cache.directDb) {
    cache.directDb = drizzle({ client: getPgClient("direct"), schema });
  }
  return cache.directDb;
}

function createLazyDbProxy(getter: () => Database): Database {
  return new Proxy({} as Database, {
    get(_target, prop) {
      const instance = getter();
      const value = Reflect.get(instance, prop, instance);
      if (typeof value === "function") {
        return value.bind(instance);
      }
      return value;
    },
    has(_target, prop) {
      return prop in getter();
    },
  });
}

export const db: Database = createLazyDbProxy(getDb);
export const directDb: Database = createLazyDbProxy(getDirectDb);

export function isPgvectorIterativeScanSupported(version: string | null): boolean {
  if (!version) {
    return false;
  }
  const match = /^(\d+)\.(\d+)(?:\.(\d+))?/.exec(version.trim());
  if (!match) {
    return false;
  }
  const major = Number(match[1]);
  const minor = Number(match[2]);
  const patch = Number(match[3] ?? "0");
  if (!Number.isFinite(major) || !Number.isFinite(minor) || !Number.isFinite(patch)) {
    return false;
  }
  if (major > 0) {
    return true;
  }
  if (minor > 8) {
    return true;
  }
  return minor === 8 && patch >= 0;
}

export async function checkDbHealth(): Promise<DbHealthResult> {
  const start = performance.now();
  try {
    const client = getPgClient("pooler");
    await client`SELECT 1 AS alive`;
    const rows = await client<{ extversion: string }[]>`
      SELECT extversion
      FROM pg_extension
      WHERE extname = 'vector'
      LIMIT 1
    `;
    const pgvectorVersion = rows[0]?.extversion ?? null;
    const latencyMs = Math.max(0, Math.round(performance.now() - start));

    return {
      ok: true,
      pgvectorVersion,
      supportsIterativeScan: isPgvectorIterativeScanSupported(pgvectorVersion),
      latencyMs,
    };
  } catch (error) {
    const latencyMs = Math.max(0, Math.round(performance.now() - start));
    return {
      ok: false,
      pgvectorVersion: null,
      supportsIterativeScan: false,
      latencyMs,
      error: error instanceof Error ? error.message : "Database health check failed",
    };
  }
}

export async function getDatabaseSizeBytes(): Promise<number | null> {
  try {
    const client = getPgClient("pooler");
    const rows = await client<{ sizeBytes: string | number }[]>`
      SELECT pg_database_size(current_database())::bigint AS "sizeBytes"
    `;
    const parsed = Number(rows[0]?.sizeBytes);
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
  } catch {
    return null;
  }
}

export async function closeDbClients(): Promise<void> {
  const cache = getCache();
  const tasks: Promise<void>[] = [];
  if (cache.poolerSql) {
    tasks.push(cache.poolerSql.end({ timeout: 5 }));
    cache.poolerSql = undefined;
    cache.poolerDb = undefined;
  }
  if (cache.poolerTxSql) {
    tasks.push(cache.poolerTxSql.end({ timeout: 5 }));
    cache.poolerTxSql = undefined;
  }
  if (cache.directSql) {
    tasks.push(cache.directSql.end({ timeout: 5 }));
    cache.directSql = undefined;
    cache.directDb = undefined;
  }
  if (cache.directTxSql) {
    tasks.push(cache.directTxSql.end({ timeout: 5 }));
    cache.directTxSql = undefined;
  }
  await Promise.all(tasks);
}
