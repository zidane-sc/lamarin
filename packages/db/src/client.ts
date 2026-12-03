import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import postgres, { type Sql } from "postgres";
import * as schema from "./schema/index";

export const STATEMENT_TIMEOUT_MS = 8000 as const;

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
  return postgres(url, {
    prepare: options.prepare,
    max: options.max,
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
