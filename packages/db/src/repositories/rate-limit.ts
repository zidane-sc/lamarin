import { and, eq, sql } from "drizzle-orm";
import { db, getPgClient } from "../client";
import { rateLimitBuckets } from "../schema/index";

export interface ConsumeRateLimitInput {
  bucketKey: string;
  limit: number;
  windowSeconds: number;
}

export interface ConsumeRateLimitResult {
  allowed: boolean;
  hits: number;
  limit: number;
  remaining: number;
  resetAt: Date;
  retryAfterSeconds: number;
}

export async function consumeRateLimitBucket(
  input: ConsumeRateLimitInput,
): Promise<ConsumeRateLimitResult> {
  const { bucketKey, limit, windowSeconds } = input;
  if (
    !bucketKey ||
    bucketKey.trim().length === 0 ||
    !Number.isInteger(limit) ||
    limit < 1 ||
    !Number.isInteger(windowSeconds) ||
    windowSeconds < 1
  ) {
    throw new Error("Invalid rate limit bucket parameters");
  }

  const rows = await db
    .insert(rateLimitBuckets)
    .values({
      bucketKey,
      hits: 1,
      expiresAt: sql`now() + make_interval(secs => ${windowSeconds})`,
    })
    .onConflictDoUpdate({
      target: rateLimitBuckets.bucketKey,
      set: {
        hits: sql<number>`CASE WHEN ${rateLimitBuckets.expiresAt} <= now() THEN 1 ELSE ${rateLimitBuckets.hits} + 1 END`,
        expiresAt: sql<Date>`CASE WHEN ${rateLimitBuckets.expiresAt} <= now() THEN EXCLUDED.expires_at ELSE ${rateLimitBuckets.expiresAt} END`,
      },
    })
    .returning({
      hits: rateLimitBuckets.hits,
      expiresAt: rateLimitBuckets.expiresAt,
      ttlSeconds: sql<number>`GREATEST(0, CEIL(EXTRACT(EPOCH FROM (${rateLimitBuckets.expiresAt} - now()))))::int`,
    });

  const row = rows[0];
  if (!row) {
    throw new Error("Failed to upsert rate limit bucket");
  }

  const allowed = row.hits <= limit;
  const remaining = Math.max(0, limit - row.hits);
  const retryAfterSeconds = allowed ? 0 : Math.max(1, row.ttlSeconds);

  return {
    allowed,
    hits: row.hits,
    limit,
    remaining,
    resetAt: row.expiresAt,
    retryAfterSeconds,
  };
}

export async function acquireInFlightLock(
  bucketKey: string,
  ttlSeconds: number,
): Promise<string | null> {
  if (
    !bucketKey ||
    bucketKey.trim().length === 0 ||
    !Number.isInteger(ttlSeconds) ||
    ttlSeconds < 1
  ) {
    throw new Error("Invalid in-flight lock parameters");
  }

  const lockToken = crypto.randomUUID();

  const rows = await db
    .insert(rateLimitBuckets)
    .values({
      bucketKey,
      hits: 1,
      expiresAt: sql`now() + make_interval(secs => ${ttlSeconds})`,
      lockToken,
    })
    .onConflictDoUpdate({
      target: rateLimitBuckets.bucketKey,
      set: {
        hits: 1,
        expiresAt: sql`EXCLUDED.expires_at`,
        lockToken,
      },
      setWhere: sql`${rateLimitBuckets.expiresAt} <= now()`,
    })
    .returning({
      lockToken: rateLimitBuckets.lockToken,
    });

  return rows[0]?.lockToken ?? null;
}

export async function releaseInFlightLock(bucketKey: string, lockToken: string): Promise<void> {
  if (!bucketKey || bucketKey.trim().length === 0 || !lockToken || lockToken.trim().length === 0) {
    return;
  }

  await db
    .delete(rateLimitBuckets)
    .where(
      and(eq(rateLimitBuckets.bucketKey, bucketKey), eq(rateLimitBuckets.lockToken, lockToken)),
    );
}

export async function hasActiveRateLimitBucket(bucketKey: string): Promise<boolean> {
  if (!bucketKey || bucketKey.trim().length === 0) {
    return false;
  }

  const rows = await db
    .select({ bucketKey: rateLimitBuckets.bucketKey })
    .from(rateLimitBuckets)
    .where(
      and(
        eq(rateLimitBuckets.bucketKey, bucketKey.trim()),
        sql`${rateLimitBuckets.expiresAt} > now()`,
      ),
    )
    .limit(1);

  return Boolean(rows[0]);
}

export async function setSessionBucket(bucketKey: string, ttlSeconds: number): Promise<void> {
  if (
    !bucketKey ||
    bucketKey.trim().length === 0 ||
    !Number.isInteger(ttlSeconds) ||
    ttlSeconds < 1
  ) {
    throw new Error("Invalid session bucket parameters");
  }

  await db
    .insert(rateLimitBuckets)
    .values({
      bucketKey: bucketKey.trim(),
      hits: 1,
      expiresAt: sql`now() + make_interval(secs => ${ttlSeconds})`,
    })
    .onConflictDoUpdate({
      target: rateLimitBuckets.bucketKey,
      set: {
        hits: 1,
        expiresAt: sql`now() + make_interval(secs => ${ttlSeconds})`,
      },
    });
}

export async function deleteRateLimitBucket(bucketKey: string): Promise<void> {
  if (!bucketKey || bucketKey.trim().length === 0) {
    return;
  }

  await db.delete(rateLimitBuckets).where(eq(rateLimitBuckets.bucketKey, bucketKey.trim()));
}

export async function cleanupExpiredRateLimits(): Promise<number> {
  const client = getPgClient();
  const result = await client`
    DELETE FROM public.rate_limit_buckets
    WHERE expires_at <= now()
  `;

  return result.count ?? 0;
}
