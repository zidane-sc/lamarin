import { getDb, getPgClient } from "../client";
import { sendTelegramMonitoringAlert } from "../notifications/telegram";
import {
  type AiActionType,
  type AiUsageStatus,
  DEFAULT_EMBEDDING_MODEL,
  EMBEDDING_DIMENSIONS,
  type GeminiKeyEventType,
  geminiKeyEvents,
} from "../schema/index";
import { formatPgVectorLiteral } from "./ai-search";

export const DEFAULT_QUERY_CACHE_TTL_SECONDS = 7 * 24 * 60 * 60;
export const MAX_QUERY_CACHE_ENTRIES = 50_000 as const;
export const DEFAULT_KEY_EVENTS_RETENTION_DAYS = 30 as const;

const SHA8_REGEX = /^[0-9a-f]{8}$/i;
const VALID_KEY_EVENT_TYPES: Readonly<Record<GeminiKeyEventType, true>> = {
  ok: true,
  "429_daily": true,
  "429_rate": true,
  auth_error: true,
  error: true,
};
const CANONICAL_AI_ACTIONS: readonly AiActionType[] = [
  "nl_search",
  "cv_review",
  "cv_builder",
  "deep_match",
];

export interface GetCachedQueryEmbeddingInput {
  cacheKey: string;
  embeddingModel?: string;
}

export interface UpsertCachedQueryEmbeddingInput {
  cacheKey: string;
  embedding: readonly number[];
  embeddingModel?: string;
  ttlSeconds?: number;
}

export interface CleanupQueryEmbeddingCacheResult {
  expiredDeleted: number;
  lruEvicted: number;
}

export interface RecordGeminiKeyEventInput {
  keySha8: string;
  eventType: GeminiKeyEventType;
  model: string;
  operation?: string;
  httpStatus?: number | null;
  errorMessage?: string | null;
}

export interface ActionUsageWindowStatsDto {
  actionType: AiActionType;
  total24h: number;
  success24h: number;
  fallback24h: number;
  rateLimited24h: number;
  error24h: number;
  fallbackOrErrorRate24h: number;
  p50LatencyMs24h: number | null;
  p95LatencyMs24h: number | null;
  total7d: number;
  success7d: number;
  fallback7d: number;
  rateLimited7d: number;
  error7d: number;
  fallbackOrErrorRate7d: number;
  p50LatencyMs7d: number | null;
  p95LatencyMs7d: number | null;
}

export interface UsageReasonCountDto {
  reason: string;
  status: AiUsageStatus;
  count7d: number;
}

export interface QueryCacheStatsDto {
  activeEntries: number;
  expiredEntries: number;
  totalHits: number;
  activeLast24h: number;
  uncachedNlSearch24h: number;
  uncachedNlSearch7d: number;
  l2SharePercent: number;
}

export type KeyHealthStatus = "healthy" | "daily_quota" | "rate_limited" | "auth_issue" | "idle";

export interface GeminiKeyPoolStatusDto {
  poolPosition: number | null;
  keySha8: string;
  inCurrentPool: boolean;
  ok24h: number;
  daily429_24h: number;
  rate429_24h: number;
  authError24h: number;
  error24h: number;
  ok7d: number;
  daily429_7d: number;
  rate429_7d: number;
  authError7d: number;
  error7d: number;
  lastEventType: GeminiKeyEventType | null;
  lastEventAt: string | null;
  lastOkAt: string | null;
  last429At: string | null;
  lastModel: string | null;
  status: KeyHealthStatus;
}

export interface RecentGeminiKeyEventDto {
  id: string;
  keySha8: string;
  eventType: GeminiKeyEventType;
  model: string;
  operation: string;
  httpStatus: number | null;
  errorMessage: string | null;
  createdAt: string;
}

export interface VectorIndexCoverageDto {
  activeJobs: number;
  vectorReadyJobs: number;
  embeddingModel: string;
}

export interface AdminAiUsageSummaryDto {
  generatedAt: string;
  poolSize: number;
  vectorIndex: VectorIndexCoverageDto;
  queryCache: QueryCacheStatsDto;
  actions: ActionUsageWindowStatsDto[];
  topFailureReasons7d: UsageReasonCountDto[];
  keyPool: GeminiKeyPoolStatusDto[];
  recentKeyIssues: RecentGeminiKeyEventDto[];
}

export interface GetAdminAiUsageSummaryInput {
  poolKeySha8s?: readonly string[];
  recentEventsLimit?: number;
}

interface RawActionStatsRow {
  actionType: string;
  total24h: number | string;
  success24h: number | string;
  fallback24h: number | string;
  rateLimited24h: number | string;
  error24h: number | string;
  p50Latency24h: number | string | null;
  p95Latency24h: number | string | null;
  total7d: number | string;
  success7d: number | string;
  fallback7d: number | string;
  rateLimited7d: number | string;
  error7d: number | string;
  p50Latency7d: number | string | null;
  p95Latency7d: number | string | null;
}

interface RawReasonRow {
  reason: string;
  status: string;
  count7d: number | string;
}

interface RawCacheStatsRow {
  activeEntries: number | string;
  expiredEntries: number | string;
  totalHits: number | string;
  activeLast24h: number | string;
}

interface RawVectorCoverageRow {
  activeJobs: number | string;
  vectorReadyJobs: number | string;
}

interface RawKeyAggregateRow {
  keySha8: string;
  ok24h: number | string;
  daily429_24h: number | string;
  rate429_24h: number | string;
  authError24h: number | string;
  error24h: number | string;
  ok7d: number | string;
  daily429_7d: number | string;
  rate429_7d: number | string;
  authError7d: number | string;
  error7d: number | string;
  lastEventType: string | null;
  lastEventAt: Date | string | null;
  lastOkAt: Date | string | null;
  last429At: Date | string | null;
  lastModel: string | null;
}

interface RawRecentKeyEventRow {
  id: string;
  keySha8: string;
  eventType: string;
  model: string;
  operation: string;
  httpStatus: number | string | null;
  errorMessage?: string | null;
  createdAt: Date | string;
}

function toSafeInt(value: unknown): number {
  const num = Number(value);
  if (!Number.isFinite(num)) {
    return 0;
  }
  return Math.max(0, Math.trunc(num));
}

function toNullableRoundedMs(value: unknown): number | null {
  if (value === null || value === undefined) {
    return null;
  }
  const num = Number(value);
  if (!Number.isFinite(num)) {
    return null;
  }
  return Math.max(0, Math.round(num));
}

function toRoundPercent(numerator: number, denominator: number): number {
  if (denominator <= 0 || numerator <= 0) {
    return 0;
  }
  return Math.round((numerator / denominator) * 1000) / 10;
}

function toIsoOrNull(value: Date | string | null | undefined): string | null {
  if (!value) {
    return null;
  }
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value.toISOString();
  }
  const parsed = Date.parse(String(value));
  return Number.isNaN(parsed) ? null : new Date(parsed).toISOString();
}

const MAX_KEY_ERROR_MESSAGE_CHARS = 400 as const;

function sanitizeKeyErrorMessage(raw: string | null | undefined): string | null {
  if (typeof raw !== "string") {
    return null;
  }
  const collapsed = raw
    .replace(/AIza[0-9A-Za-z_-]{20,}/g, "[REDACTED_API_KEY]")
    .replace(/\bAQ\.[0-9A-Za-z_-]{20,}/g, "[REDACTED_API_KEY]")
    .replace(/Bearer\s+[^\s"']+/gi, "Bearer [REDACTED]")
    .replace(/x-goog-api-key[:=\s]+[^\s,;"']+/gi, "x-goog-api-key: [REDACTED]")
    .replace(/postgres(?:ql)?:\/\/[^\s"']+/gi, "[REDACTED_DB_URL]")
    .replace(/key=[^&\s"']+/gi, "key=[REDACTED]")
    .replace(/\s+/g, " ")
    .trim();
  if (collapsed.length === 0) {
    return null;
  }
  return collapsed.slice(0, MAX_KEY_ERROR_MESSAGE_CHARS);
}

function isUndefinedColumnError(error: unknown): boolean {
  const visited = new Set<unknown>();
  let current: unknown = error;
  while (current && typeof current === "object" && !visited.has(current)) {
    visited.add(current);
    const record = current as { code?: unknown; cause?: unknown };
    if (record.code === "42703") {
      return true;
    }
    current = record.cause;
  }
  return false;
}

function normalizeEmbeddingModel(embeddingModel?: string): string {
  if (typeof embeddingModel !== "string") {
    return DEFAULT_EMBEDDING_MODEL;
  }
  const trimmed = embeddingModel.trim().toLowerCase();
  return trimmed.length > 0 ? trimmed : DEFAULT_EMBEDDING_MODEL;
}

export function parsePgVectorText(raw: unknown): number[] | null {
  if (typeof raw !== "string") {
    return null;
  }
  const trimmed = raw.trim();
  if (!trimmed.startsWith("[") || !trimmed.endsWith("]")) {
    return null;
  }
  const inner = trimmed.slice(1, -1).trim();
  if (inner.length === 0) {
    return null;
  }
  const parts = inner.split(",");
  if (parts.length !== EMBEDDING_DIMENSIONS) {
    return null;
  }
  const values: number[] = [];
  for (const part of parts) {
    const num = Number(part);
    if (!Number.isFinite(num)) {
      return null;
    }
    values.push(num);
  }
  return values;
}

export async function getCachedQueryEmbedding(
  input: GetCachedQueryEmbeddingInput,
): Promise<number[] | null> {
  const cacheKey = input.cacheKey.trim().toLowerCase();
  if (cacheKey.length === 0 || cacheKey.length > 128) {
    return null;
  }
  const embeddingModel = normalizeEmbeddingModel(input.embeddingModel);

  const client = getPgClient();
  const rows = await client<{ embeddingText: string }[]>`
    UPDATE public.query_embedding_cache
    SET
      hit_count = hit_count + 1,
      last_hit_at = now()
    WHERE cache_key = ${cacheKey}
      AND embedding_model = ${embeddingModel}
      AND expires_at > now()
    RETURNING embedding::text AS "embeddingText"
  `;

  return parsePgVectorText(rows[0]?.embeddingText);
}

export async function upsertCachedQueryEmbedding(
  input: UpsertCachedQueryEmbeddingInput,
): Promise<void> {
  const cacheKey = input.cacheKey.trim().toLowerCase();
  if (cacheKey.length === 0 || cacheKey.length > 128) {
    throw new Error("Invalid query embedding cache key");
  }
  const embeddingModel = normalizeEmbeddingModel(input.embeddingModel);
  const vectorLiteral = formatPgVectorLiteral(input.embedding);
  const rawTtl = input.ttlSeconds ?? DEFAULT_QUERY_CACHE_TTL_SECONDS;
  const ttlSeconds = Number.isFinite(rawTtl)
    ? Math.max(60, Math.trunc(rawTtl))
    : DEFAULT_QUERY_CACHE_TTL_SECONDS;

  const client = getPgClient();
  await client`
    INSERT INTO public.query_embedding_cache (
      cache_key,
      embedding,
      embedding_model,
      hit_count,
      last_hit_at,
      created_at,
      expires_at
    )
    VALUES (
      ${cacheKey},
      ${vectorLiteral}::vector,
      ${embeddingModel},
      0,
      now(),
      now(),
      now() + make_interval(secs => ${ttlSeconds})
    )
    ON CONFLICT (cache_key) DO UPDATE
    SET
      embedding = EXCLUDED.embedding,
      embedding_model = EXCLUDED.embedding_model,
      hit_count = CASE
        WHEN public.query_embedding_cache.expires_at <= now() THEN 0
        ELSE public.query_embedding_cache.hit_count
      END,
      last_hit_at = now(),
      expires_at = EXCLUDED.expires_at
  `;
}

export async function cleanupQueryEmbeddingCache(
  options: { maxEntries?: number } = {},
): Promise<CleanupQueryEmbeddingCacheResult> {
  const rawMax = options.maxEntries ?? MAX_QUERY_CACHE_ENTRIES;
  const maxEntries = Number.isFinite(rawMax)
    ? Math.max(0, Math.trunc(rawMax))
    : MAX_QUERY_CACHE_ENTRIES;

  const client = getPgClient();
  const expiredRes = await client`
    DELETE FROM public.query_embedding_cache
    WHERE expires_at <= now()
  `;

  const lruRes = await client`
    DELETE FROM public.query_embedding_cache
    WHERE cache_key IN (
      SELECT cache_key
      FROM public.query_embedding_cache
      ORDER BY last_hit_at DESC, created_at DESC
      OFFSET ${maxEntries}
    )
  `;

  return {
    expiredDeleted: expiredRes.count ?? 0,
    lruEvicted: lruRes.count ?? 0,
  };
}

export async function recordGeminiKeyEvent(input: RecordGeminiKeyEventInput): Promise<void> {
  const keySha8 = input.keySha8.trim().toLowerCase();
  if (!SHA8_REGEX.test(keySha8)) {
    throw new Error("Invalid keySha8 fingerprint for Gemini key event");
  }
  if (!Object.hasOwn(VALID_KEY_EVENT_TYPES, input.eventType)) {
    throw new Error("Invalid Gemini key event type");
  }
  const model = input.model.trim().slice(0, 120);
  if (model.length === 0) {
    throw new Error("Model name is required for Gemini key event");
  }
  const operation = (input.operation ?? "unknown").trim().slice(0, 64) || "unknown";
  const httpStatus =
    typeof input.httpStatus === "number" &&
    Number.isInteger(input.httpStatus) &&
    input.httpStatus >= 100 &&
    input.httpStatus <= 599
      ? input.httpStatus
      : null;
  const errorMessage =
    input.eventType === "ok" ? null : sanitizeKeyErrorMessage(input.errorMessage);

  if (
    input.eventType === "429_daily" ||
    input.eventType === "429_rate" ||
    input.eventType === "auth_error"
  ) {
    const title =
      input.eventType === "429_daily"
        ? "Gemini Key Daily Quota Exhausted (429)"
        : input.eventType === "429_rate"
          ? "Gemini Key Rate Limited (429 RPM)"
          : "Gemini Key Auth Error";
    void sendTelegramMonitoringAlert({
      category: "gemini_limit",
      title,
      fingerprint: `${input.eventType}:${keySha8}:${operation}`,
      status: httpStatus ?? undefined,
      code: input.eventType,
      detail: `Key sha8=${keySha8} | Model=${model} | Op=${operation}${errorMessage ? ` | ${errorMessage}` : ""}`,
    });
  }

  const baseValues = {
    keySha8,
    eventType: input.eventType,
    model,
    operation,
    httpStatus,
  };

  if (errorMessage === null) {
    await getDb().insert(geminiKeyEvents).values(baseValues);
    return;
  }

  try {
    await getDb()
      .insert(geminiKeyEvents)
      .values({
        ...baseValues,
        errorMessage,
      });
  } catch (err) {
    if (!isUndefinedColumnError(err)) {
      throw err;
    }
    await getDb().insert(geminiKeyEvents).values(baseValues);
  }
}

export async function cleanupOldGeminiKeyEvents(
  retentionDays: number = DEFAULT_KEY_EVENTS_RETENTION_DAYS,
): Promise<number> {
  const safeDays = Number.isFinite(retentionDays)
    ? Math.max(1, Math.trunc(retentionDays))
    : DEFAULT_KEY_EVENTS_RETENTION_DAYS;
  const client = getPgClient();
  const res = await client`
    DELETE FROM public.gemini_key_events
    WHERE created_at < now() - make_interval(days => ${safeDays})
  `;
  return res.count ?? 0;
}

function deriveKeyHealthStatus(row: {
  lastEventType: GeminiKeyEventType | null;
  lastEventAt: string | null;
  lastOkAt: string | null;
  last429At: string | null;
  ok24h: number;
  daily429_24h: number;
  rate429_24h: number;
  authError24h: number;
  nowMs: number;
}): KeyHealthStatus {
  if (!row.lastEventType) {
    return "idle";
  }

  const lastOkMs = row.lastOkAt ? Date.parse(row.lastOkAt) : Number.NaN;
  const last429Ms = row.last429At ? Date.parse(row.last429At) : Number.NaN;

  if (row.lastEventType === "auth_error") {
    return "auth_issue";
  }
  if (row.lastEventType === "429_daily") {
    return "daily_quota";
  }
  if (
    row.daily429_24h > 0 &&
    Number.isFinite(last429Ms) &&
    (!Number.isFinite(lastOkMs) || last429Ms > lastOkMs)
  ) {
    return "daily_quota";
  }
  if (row.lastEventType === "429_rate") {
    return "rate_limited";
  }
  if (
    row.rate429_24h > 0 &&
    Number.isFinite(last429Ms) &&
    row.nowMs - last429Ms <= 15 * 60 * 1000 &&
    (!Number.isFinite(lastOkMs) || last429Ms > lastOkMs)
  ) {
    return "rate_limited";
  }
  if (row.authError24h > 0 && (!Number.isFinite(lastOkMs) || row.ok24h === 0)) {
    return "auth_issue";
  }
  return "healthy";
}

function normalizePoolFingerprints(raw: readonly string[] | undefined): string[] {
  if (!raw || raw.length === 0) {
    return [];
  }
  const seen = new Set<string>();
  const normalized: string[] = [];
  for (const item of raw) {
    const clean = item.trim().toLowerCase();
    if (SHA8_REGEX.test(clean) && !seen.has(clean)) {
      seen.add(clean);
      normalized.push(clean);
    }
  }
  return normalized;
}

export async function getAdminAiUsageSummary(
  input: GetAdminAiUsageSummaryInput = {},
): Promise<AdminAiUsageSummaryDto> {
  const poolFingerprints = normalizePoolFingerprints(input.poolKeySha8s);
  const rawRecentLimit = input.recentEventsLimit ?? 20;
  const recentLimit = Number.isFinite(rawRecentLimit)
    ? Math.max(1, Math.min(50, Math.trunc(rawRecentLimit)))
    : 20;

  const client = getPgClient();

  const [actionRows, reasonRows, cacheRows, vectorRows, keyAggRows, recentIssueRows] =
    await Promise.all([
      client<RawActionStatsRow[]>`
        SELECT
          action_type AS "actionType",
          COUNT(*) FILTER (WHERE created_at >= now() - interval '24 hours')::int AS "total24h",
          COUNT(*) FILTER (WHERE created_at >= now() - interval '24 hours' AND status = 'success')::int AS "success24h",
          COUNT(*) FILTER (WHERE created_at >= now() - interval '24 hours' AND status = 'fallback')::int AS "fallback24h",
          COUNT(*) FILTER (WHERE created_at >= now() - interval '24 hours' AND status = 'rate_limited')::int AS "rateLimited24h",
          COUNT(*) FILTER (WHERE created_at >= now() - interval '24 hours' AND status = 'error')::int AS "error24h",
          percentile_cont(0.50) WITHIN GROUP (ORDER BY latency_ms)
            FILTER (WHERE created_at >= now() - interval '24 hours' AND latency_ms IS NOT NULL) AS "p50Latency24h",
          percentile_cont(0.95) WITHIN GROUP (ORDER BY latency_ms)
            FILTER (WHERE created_at >= now() - interval '24 hours' AND latency_ms IS NOT NULL) AS "p95Latency24h",
          COUNT(*)::int AS "total7d",
          COUNT(*) FILTER (WHERE status = 'success')::int AS "success7d",
          COUNT(*) FILTER (WHERE status = 'fallback')::int AS "fallback7d",
          COUNT(*) FILTER (WHERE status = 'rate_limited')::int AS "rateLimited7d",
          COUNT(*) FILTER (WHERE status = 'error')::int AS "error7d",
          percentile_cont(0.50) WITHIN GROUP (ORDER BY latency_ms)
            FILTER (WHERE latency_ms IS NOT NULL) AS "p50Latency7d",
          percentile_cont(0.95) WITHIN GROUP (ORDER BY latency_ms)
            FILTER (WHERE latency_ms IS NOT NULL) AS "p95Latency7d"
        FROM public.ai_usage_logs
        WHERE created_at >= now() - interval '7 days'
        GROUP BY action_type
      `,
      client<RawReasonRow[]>`
        SELECT
          COALESCE(
            NULLIF(TRIM(metadata_json->>'degradedReason'), ''),
            NULLIF(TRIM(metadata_json->>'reason'), ''),
            status
          ) AS "reason",
          status AS "status",
          COUNT(*)::int AS "count7d"
        FROM public.ai_usage_logs
        WHERE created_at >= now() - interval '7 days'
          AND status IN ('fallback', 'error')
        GROUP BY 1, 2
        ORDER BY "count7d" DESC
        LIMIT 10
      `,
      client<RawCacheStatsRow[]>`
        SELECT
          COUNT(*) FILTER (WHERE expires_at > now())::int AS "activeEntries",
          COUNT(*) FILTER (WHERE expires_at <= now())::int AS "expiredEntries",
          COALESCE(SUM(hit_count) FILTER (WHERE expires_at > now()), 0)::int AS "totalHits",
          COUNT(*) FILTER (
            WHERE expires_at > now()
              AND last_hit_at >= now() - interval '24 hours'
              AND hit_count > 0
          )::int AS "activeLast24h"
        FROM public.query_embedding_cache
      `,
      client<RawVectorCoverageRow[]>`
        SELECT
          COUNT(*) FILTER (WHERE status = 'active')::int AS "activeJobs",
          COUNT(*) FILTER (
            WHERE status = 'active'
              AND embedding IS NOT NULL
              AND embedding_model = ${DEFAULT_EMBEDDING_MODEL}
          )::int AS "vectorReadyJobs"
        FROM public.jobs
      `,
      client<RawKeyAggregateRow[]>`
        SELECT
          key_sha8 AS "keySha8",
          COUNT(*) FILTER (WHERE created_at >= now() - interval '24 hours' AND event_type = 'ok')::int AS "ok24h",
          COUNT(*) FILTER (WHERE created_at >= now() - interval '24 hours' AND event_type = '429_daily')::int AS "daily429_24h",
          COUNT(*) FILTER (WHERE created_at >= now() - interval '24 hours' AND event_type = '429_rate')::int AS "rate429_24h",
          COUNT(*) FILTER (WHERE created_at >= now() - interval '24 hours' AND event_type = 'auth_error')::int AS "authError24h",
          COUNT(*) FILTER (WHERE created_at >= now() - interval '24 hours' AND event_type = 'error')::int AS "error24h",
          COUNT(*) FILTER (WHERE event_type = 'ok')::int AS "ok7d",
          COUNT(*) FILTER (WHERE event_type = '429_daily')::int AS "daily429_7d",
          COUNT(*) FILTER (WHERE event_type = '429_rate')::int AS "rate429_7d",
          COUNT(*) FILTER (WHERE event_type = 'auth_error')::int AS "authError7d",
          COUNT(*) FILTER (WHERE event_type = 'error')::int AS "error7d",
          (ARRAY_AGG(event_type ORDER BY created_at DESC))[1] AS "lastEventType",
          MAX(created_at) AS "lastEventAt",
          MAX(created_at) FILTER (WHERE event_type = 'ok') AS "lastOkAt",
          MAX(created_at) FILTER (WHERE event_type IN ('429_daily', '429_rate')) AS "last429At",
          (ARRAY_AGG(model ORDER BY created_at DESC))[1] AS "lastModel"
        FROM public.gemini_key_events
        WHERE created_at >= now() - interval '7 days'
        GROUP BY key_sha8
      `,
      client<RawRecentKeyEventRow[]>`
        SELECT
          id::text AS "id",
          key_sha8 AS "keySha8",
          event_type AS "eventType",
          model AS "model",
          operation AS "operation",
          http_status AS "httpStatus",
          error_message AS "errorMessage",
          created_at AS "createdAt"
        FROM public.gemini_key_events
        WHERE event_type <> 'ok'
          AND created_at >= now() - interval '7 days'
        ORDER BY created_at DESC
        LIMIT ${recentLimit}
      `.catch((err) => {
        if (!isUndefinedColumnError(err)) {
          throw err;
        }
        return client<RawRecentKeyEventRow[]>`
          SELECT
            id::text AS "id",
            key_sha8 AS "keySha8",
            event_type AS "eventType",
            model AS "model",
            operation AS "operation",
            http_status AS "httpStatus",
            NULL::text AS "errorMessage",
            created_at AS "createdAt"
          FROM public.gemini_key_events
          WHERE event_type <> 'ok'
            AND created_at >= now() - interval '7 days'
          ORDER BY created_at DESC
          LIMIT ${recentLimit}
        `;
      }),
    ]);

  const nowMs = Date.now();
  const actionMap = new Map<string, RawActionStatsRow>();
  for (const row of actionRows) {
    actionMap.set(row.actionType, row);
  }

  const actions: ActionUsageWindowStatsDto[] = CANONICAL_AI_ACTIONS.map((actionType) => {
    const raw = actionMap.get(actionType);
    const total24h = toSafeInt(raw?.total24h);
    const success24h = toSafeInt(raw?.success24h);
    const fallback24h = toSafeInt(raw?.fallback24h);
    const rateLimited24h = toSafeInt(raw?.rateLimited24h);
    const error24h = toSafeInt(raw?.error24h);

    const total7d = toSafeInt(raw?.total7d);
    const success7d = toSafeInt(raw?.success7d);
    const fallback7d = toSafeInt(raw?.fallback7d);
    const rateLimited7d = toSafeInt(raw?.rateLimited7d);
    const error7d = toSafeInt(raw?.error7d);

    return {
      actionType,
      total24h,
      success24h,
      fallback24h,
      rateLimited24h,
      error24h,
      fallbackOrErrorRate24h: toRoundPercent(fallback24h + error24h, total24h),
      p50LatencyMs24h: toNullableRoundedMs(raw?.p50Latency24h),
      p95LatencyMs24h: toNullableRoundedMs(raw?.p95Latency24h),
      total7d,
      success7d,
      fallback7d,
      rateLimited7d,
      error7d,
      fallbackOrErrorRate7d: toRoundPercent(fallback7d + error7d, total7d),
      p50LatencyMs7d: toNullableRoundedMs(raw?.p50Latency7d),
      p95LatencyMs7d: toNullableRoundedMs(raw?.p95Latency7d),
    };
  });

  const nlSearchStats = actions.find((item) => item.actionType === "nl_search");
  const cacheRow = cacheRows[0];
  const totalCacheHits = toSafeInt(cacheRow?.totalHits);
  const uncachedNlSearch24h = nlSearchStats?.success24h ?? 0;
  const uncachedNlSearch7d = nlSearchStats?.success7d ?? 0;

  const queryCache: QueryCacheStatsDto = {
    activeEntries: toSafeInt(cacheRow?.activeEntries),
    expiredEntries: toSafeInt(cacheRow?.expiredEntries),
    totalHits: totalCacheHits,
    activeLast24h: toSafeInt(cacheRow?.activeLast24h),
    uncachedNlSearch24h,
    uncachedNlSearch7d,
    l2SharePercent: toRoundPercent(totalCacheHits, totalCacheHits + uncachedNlSearch7d),
  };

  const vectorRow = vectorRows[0];
  const vectorIndex: VectorIndexCoverageDto = {
    activeJobs: toSafeInt(vectorRow?.activeJobs),
    vectorReadyJobs: toSafeInt(vectorRow?.vectorReadyJobs),
    embeddingModel: DEFAULT_EMBEDDING_MODEL,
  };

  const topFailureReasons7d: UsageReasonCountDto[] = reasonRows.map((row) => ({
    reason: row.reason,
    status: (row.status === "error" ? "error" : "fallback") as AiUsageStatus,
    count7d: toSafeInt(row.count7d),
  }));

  const keyAggMap = new Map<string, RawKeyAggregateRow>();
  for (const row of keyAggRows) {
    keyAggMap.set(row.keySha8.toLowerCase(), row);
  }

  const orderedFingerprints: Array<{ sha8: string; poolPosition: number | null }> =
    poolFingerprints.map((sha8, idx) => ({
      sha8,
      poolPosition: idx + 1,
    }));
  const poolSet = new Set(poolFingerprints);
  for (const sha8 of keyAggMap.keys()) {
    if (!poolSet.has(sha8)) {
      orderedFingerprints.push({ sha8, poolPosition: null });
    }
  }

  const keyPool: GeminiKeyPoolStatusDto[] = orderedFingerprints.map(({ sha8, poolPosition }) => {
    const agg = keyAggMap.get(sha8);
    const ok24h = toSafeInt(agg?.ok24h);
    const daily429_24h = toSafeInt(agg?.daily429_24h);
    const rate429_24h = toSafeInt(agg?.rate429_24h);
    const authError24h = toSafeInt(agg?.authError24h);
    const error24h = toSafeInt(agg?.error24h);

    const lastEventType =
      agg?.lastEventType && Object.hasOwn(VALID_KEY_EVENT_TYPES, agg.lastEventType)
        ? (agg.lastEventType as GeminiKeyEventType)
        : null;
    const lastEventAt = toIsoOrNull(agg?.lastEventAt);
    const lastOkAt = toIsoOrNull(agg?.lastOkAt);
    const last429At = toIsoOrNull(agg?.last429At);

    return {
      poolPosition,
      keySha8: sha8,
      inCurrentPool: poolSet.has(sha8),
      ok24h,
      daily429_24h,
      rate429_24h,
      authError24h,
      error24h,
      ok7d: toSafeInt(agg?.ok7d),
      daily429_7d: toSafeInt(agg?.daily429_7d),
      rate429_7d: toSafeInt(agg?.rate429_7d),
      authError7d: toSafeInt(agg?.authError7d),
      error7d: toSafeInt(agg?.error7d),
      lastEventType,
      lastEventAt,
      lastOkAt,
      last429At,
      lastModel: agg?.lastModel ?? null,
      status: deriveKeyHealthStatus({
        lastEventType,
        lastEventAt,
        lastOkAt,
        last429At,
        ok24h,
        daily429_24h,
        rate429_24h,
        authError24h,
        nowMs,
      }),
    };
  });

  const recentKeyIssues: RecentGeminiKeyEventDto[] = recentIssueRows.map((row) => ({
    id: row.id,
    keySha8: row.keySha8.toLowerCase(),
    eventType: (Object.hasOwn(VALID_KEY_EVENT_TYPES, row.eventType)
      ? row.eventType
      : "error") as GeminiKeyEventType,
    model: row.model,
    operation: row.operation,
    httpStatus:
      row.httpStatus === null || row.httpStatus === undefined ? null : toSafeInt(row.httpStatus),
    errorMessage:
      typeof row.errorMessage === "string" && row.errorMessage.trim().length > 0
        ? row.errorMessage.trim()
        : null,
    createdAt: toIsoOrNull(row.createdAt) ?? new Date(0).toISOString(),
  }));

  return {
    generatedAt: new Date(nowMs).toISOString(),
    poolSize: poolFingerprints.length,
    vectorIndex,
    queryCache,
    actions,
    topFailureReasons7d,
    keyPool,
    recentKeyIssues,
  };
}
