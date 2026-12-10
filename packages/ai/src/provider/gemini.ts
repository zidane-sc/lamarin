import { createHash } from "node:crypto";
import { type ContentListUnion, type ContentUnion, GoogleGenAI } from "@google/genai";
import { EMBEDDING_DIMENSIONS, type GeminiKeyEventType, recordGeminiKeyEvent } from "@lamarin/db";
import type { z } from "zod";
import { InvalidEmbeddingVectorError, normalizeEmbeddingVector } from "../embedding/normalize";
import {
  collectErrorNodes,
  extractHttpStatus,
  isDailyQuotaExhaustedError,
  isRetryableGeminiError,
  sanitizeErrorMessage,
  type TokenPacer,
  withRetry,
} from "./retry";

export { sanitizeErrorMessage };

export type EmbeddingTaskType = "RETRIEVAL_DOCUMENT" | "RETRIEVAL_QUERY";

export const GEMINI_EMBEDDING_MODEL = "gemini-embedding-001" as const;
export const GEMINI_FLASH_MODEL = "gemini-3.5-flash-lite" as const;

const DEFAULT_EMBED_BATCH_SIZE = 32;
const MAX_EMBED_BATCH_SIZE = 50;
const DEFAULT_EMBED_TIMEOUT_MS = 20_000;
const DEFAULT_GENERATE_TIMEOUT_MS = 25_000;
const DEFAULT_MAX_KEY_FAILOVERS = 3;
const INVALID_KEY_COOLDOWN_MS = 5 * 60 * 1000;
const DAILY_QUOTA_KEY_COOLDOWN_MS = 15 * 60 * 1000;

const TIMEOUT_OR_ABORT_CODES: Record<string, true> = {
  ABORT_ERR: true,
  ABORTED: true,
  DEADLINE_EXCEEDED: true,
  ERR_ABORTED: true,
  ESOCKETTIMEDOUT: true,
  ETIMEDOUT: true,
  UND_ERR_BODY_TIMEOUT: true,
  UND_ERR_CONNECT_TIMEOUT: true,
  UND_ERR_HEADERS_TIMEOUT: true,
};

let keyPoolCursor = 0;
const invalidKeyCooldownUntil = new Map<string, number>();

function filterActiveGeminiKeys(keys: readonly string[], now = Date.now()): string[] {
  const active: string[] = [];
  for (const key of keys) {
    const bucket = createHash("sha256").update(key).digest("hex");
    const until = invalidKeyCooldownUntil.get(bucket);
    if (until === undefined) {
      active.push(key);
    } else if (now >= until) {
      invalidKeyCooldownUntil.delete(bucket);
      active.push(key);
    }
  }
  return active.length > 0 ? active : [...keys];
}

export function resetGeminiKeyCooldownsForTests(): void {
  invalidKeyCooldownUntil.clear();
  keyPoolCursor = 0;
}

export interface GeminiKeyEventPayload {
  keySha8: string;
  eventType: GeminiKeyEventType;
  model: string;
  operation: string;
  httpStatus: number | null;
  errorMessage?: string | null;
}

export type GeminiKeyEventReporter = (event: GeminiKeyEventPayload) => void | Promise<void>;

const KEY_TELEMETRY_TIMEOUT_MS = 1_500;
let customKeyEventReporter: GeminiKeyEventReporter | null | undefined;

export function setGeminiKeyEventReporter(reporter: GeminiKeyEventReporter | null): void {
  customKeyEventReporter = reporter;
}

export function resetGeminiKeyEventReporterForTests(): void {
  customKeyEventReporter = undefined;
}

function resolveActiveKeyEventReporter(): GeminiKeyEventReporter | null {
  if (customKeyEventReporter !== undefined) {
    return customKeyEventReporter;
  }
  if (process.env.VITEST || process.env.NODE_ENV === "test") {
    return null;
  }
  const hasDb =
    (typeof process.env.DATABASE_URL === "string" && process.env.DATABASE_URL.trim().length > 0) ||
    (typeof process.env.DIRECT_URL === "string" && process.env.DIRECT_URL.trim().length > 0);
  if (!hasDb) {
    return null;
  }
  return (event) => recordGeminiKeyEvent(event);
}

export function getGeminiKeyPoolFingerprints(apiKey?: string): string[] {
  try {
    return resolveGeminiApiKeys(apiKey).map((key) =>
      createHash("sha256").update(key).digest("hex").slice(0, 8),
    );
  } catch {
    return [];
  }
}

export function getGeminiFlashModel(): string {
  const configured = process.env.GEMINI_FLASH_MODEL?.trim();
  return configured && configured.length > 0 ? configured : GEMINI_FLASH_MODEL;
}

export function resolveGeminiApiKeys(apiKey?: string): string[] {
  const rawSource =
    apiKey !== undefined
      ? apiKey
      : [process.env.GEMINI_API_KEY, process.env.GEMINI_API_KEYS]
          .filter((value): value is string => typeof value === "string" && value.trim().length > 0)
          .join(",");

  const seen = new Set<string>();
  const keys: string[] = [];
  for (const part of rawSource.split(/[,\r\n]+/)) {
    const trimmed = part.trim();
    if (trimmed.length === 0 || seen.has(trimmed)) {
      continue;
    }
    seen.add(trimmed);
    keys.push(trimmed);
  }

  if (keys.length === 0) {
    throw new Error(
      "Missing GEMINI_API_KEY: pass an explicit apiKey or set process.env.GEMINI_API_KEY.",
    );
  }

  return keys;
}

export interface GeminiEmbedContentParams {
  model: string;
  contents: string[];
  config?: {
    outputDimensionality?: number;
    taskType?: string;
    httpOptions?: {
      timeout?: number;
    };
  };
}

export interface GeminiEmbedContentResponse {
  embeddings?: Array<{
    values?: number[];
  }>;
}

export interface GeminiGenerateContentConfig {
  responseMimeType?: string;
  systemInstruction?: ContentUnion;
  temperature?: number;
  maxOutputTokens?: number;
  httpOptions?: {
    timeout?: number;
  };
}

export interface GeminiGenerateContentParams {
  model: string;
  contents: ContentListUnion;
  config?: GeminiGenerateContentConfig;
}

export interface GeminiGenerateContentResponse {
  text?: string;
}

export interface GeminiClientLike {
  models: {
    embedContent(params: GeminiEmbedContentParams): Promise<GeminiEmbedContentResponse>;
    generateContent(params: GeminiGenerateContentParams): Promise<GeminiGenerateContentResponse>;
  };
}

export interface EmbedTextsOptions {
  taskType: EmbeddingTaskType;
  apiKey?: string;
  batchSize?: number;
  timeoutMs?: number;
  client?: GeminiClientLike;
  createClient?: (apiKey: string) => GeminiClientLike;
  maxRetries?: number;
  maxKeyFailovers?: number;
  pacer?: TokenPacer;
}

export interface EmbedSingleTextOptions {
  taskType: EmbeddingTaskType;
  apiKey?: string;
  timeoutMs?: number;
  client?: GeminiClientLike;
  createClient?: (apiKey: string) => GeminiClientLike;
  maxRetries?: number;
  maxKeyFailovers?: number;
  pacer?: TokenPacer;
}

export interface GenerateStructuredJsonOptions<T> {
  contents: unknown;
  schema: z.ZodType<T>;
  systemInstruction?: string;
  model?: string;
  temperature?: number;
  maxOutputTokens?: number;
  timeoutMs?: number;
  apiKey?: string;
  client?: GeminiClientLike;
  createClient?: (apiKey: string) => GeminiClientLike;
  maxRetries?: number;
  maxKeyFailovers?: number;
}

export interface GeminiExecutionTelemetryContext {
  model?: string;
  operation?: string;
}

export interface GeminiExecutionOptions {
  client?: GeminiClientLike;
  apiKey?: string;
  createClient?: (apiKey: string) => GeminiClientLike;
  maxRetries?: number;
  maxKeyFailovers?: number;
  telemetryContext?: GeminiExecutionTelemetryContext;
}

export function isTimeoutOrAbortError(err: unknown): boolean {
  if (!err) {
    return false;
  }
  if (err instanceof Error && (err.name === "TimeoutError" || err.name === "AbortError")) {
    return true;
  }
  for (const node of collectErrorNodes(err)) {
    if (
      typeof node.name === "string" &&
      (node.name === "TimeoutError" || node.name === "AbortError")
    ) {
      return true;
    }
    for (const candidate of [node.code, node.rpcStatus, node.status]) {
      if (
        typeof candidate === "string" &&
        TIMEOUT_OR_ABORT_CODES[candidate.trim().toUpperCase()] === true
      ) {
        return true;
      }
    }
  }
  return false;
}

export function isAuthKeyError(err: unknown): boolean {
  if (!err) {
    return false;
  }
  const status = extractHttpStatus(err);
  if (status === 401 || status === 403) {
    return true;
  }
  for (const node of collectErrorNodes(err)) {
    for (const value of [node.code, node.status, node.statusText, node.rpcStatus]) {
      if (typeof value === "string") {
        const upper = value.trim().toUpperCase();
        if (
          upper === "PERMISSION_DENIED" ||
          upper === "UNAUTHENTICATED" ||
          upper === "API_KEY_INVALID"
        ) {
          return true;
        }
      }
    }
  }
  const message = err instanceof Error ? err.message : String(err ?? "");
  return /\b(401|403|PERMISSION_DENIED|UNAUTHENTICATED|API_KEY_INVALID|API key not valid)\b/i.test(
    message,
  );
}

function isKeyFailoverError(err: unknown): boolean {
  if (isTimeoutOrAbortError(err)) {
    return false;
  }
  if (isAuthKeyError(err)) {
    return true;
  }
  if (isRetryableGeminiError(err)) {
    return true;
  }
  if (extractHttpStatus(err) === 429) {
    return true;
  }
  const message = err instanceof Error ? err.message : String(err ?? "");
  return /\b(?:quota|RESOURCE_EXHAUSTED)\b/i.test(message);
}

function sanitizeThrownError(err: unknown): unknown {
  if (err instanceof Error) {
    const sanitized = sanitizeErrorMessage(err);
    if (sanitized !== err.message) {
      try {
        err.message = sanitized;
      } catch {
        const wrapped = new Error(sanitized);
        wrapped.name = err.name;
        return wrapped;
      }
    }
    return err;
  }
  return err;
}

export function createGeminiClient(apiKey?: string): GoogleGenAI {
  const keys = filterActiveGeminiKeys(resolveGeminiApiKeys(apiKey));
  const firstKey = keys[0];
  if (keys.length <= 1 || !firstKey) {
    return new GoogleGenAI({ apiKey: firstKey });
  }
  const index = keyPoolCursor % keys.length;
  keyPoolCursor = (keyPoolCursor + 1) % keys.length;
  return new GoogleGenAI({ apiKey: keys[index] });
}

function recordKeyCooldownIfNeeded(key: string, err: unknown): void {
  if (isAuthKeyError(err)) {
    invalidKeyCooldownUntil.set(
      createHash("sha256").update(key).digest("hex"),
      Date.now() + INVALID_KEY_COOLDOWN_MS,
    );
  } else if (isDailyQuotaExhaustedError(err)) {
    invalidKeyCooldownUntil.set(
      createHash("sha256").update(key).digest("hex"),
      Date.now() + DAILY_QUOTA_KEY_COOLDOWN_MS,
    );
  }
}

function classifyGeminiKeyFailure(err: unknown): {
  eventType: GeminiKeyEventType;
  httpStatus: number | null;
  errorMessage: string | null;
} {
  const httpStatus = extractHttpStatus(err);
  const cleanedMessage = sanitizeErrorMessage(err).replace(/\s+/g, " ").trim().slice(0, 400);
  const errorMessage = cleanedMessage.length > 0 ? cleanedMessage : null;
  if (isAuthKeyError(err)) {
    return { eventType: "auth_error", httpStatus, errorMessage };
  }
  if (isDailyQuotaExhaustedError(err)) {
    return { eventType: "429_daily", httpStatus, errorMessage };
  }
  const message = err instanceof Error ? err.message : String(err ?? "");
  if (
    httpStatus === 429 ||
    /\b(?:429|RESOURCE_EXHAUSTED|rate\s*limit|too many requests)\b/i.test(message)
  ) {
    return { eventType: "429_rate", httpStatus, errorMessage };
  }
  return { eventType: "error", httpStatus, errorMessage };
}

function queueKeyTelemetryEvent(
  pending: Promise<void>[],
  reporter: GeminiKeyEventReporter | null,
  key: string,
  eventType: GeminiKeyEventType,
  httpStatus: number | null,
  telemetryContext?: GeminiExecutionTelemetryContext,
  errorMessage?: string | null,
): void {
  if (!reporter) {
    return;
  }
  const keySha8 = createHash("sha256").update(key).digest("hex").slice(0, 8);
  const model = telemetryContext?.model?.trim() || "unknown";
  const operation = telemetryContext?.operation?.trim() || "unknown";
  const payload: GeminiKeyEventPayload = {
    keySha8,
    eventType,
    model,
    operation,
    httpStatus,
    ...(eventType !== "ok" && errorMessage ? { errorMessage } : {}),
  };

  const promise = Promise.resolve()
    .then(() => reporter(payload))
    .catch(() => undefined);

  pending.push(promise);
}

async function flushKeyTelemetry(pending: readonly Promise<void>[]): Promise<void> {
  if (pending.length === 0) {
    return;
  }
  let timer: NodeJS.Timeout | undefined;
  try {
    // Promise.withResolvers is unavailable: package tsconfig lib predates es2024.
    await Promise.race([
      Promise.allSettled(pending),
      new Promise<void>((resolve) => {
        timer = setTimeout(resolve, KEY_TELEMETRY_TIMEOUT_MS);
        timer.unref?.();
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

export async function executeWithGeminiClient<T>(
  options: GeminiExecutionOptions,
  operation: (client: GeminiClientLike) => Promise<T>,
): Promise<T> {
  const explicitClient = options.client;
  if (explicitClient) {
    try {
      return await withRetry(() => operation(explicitClient), { maxRetries: options.maxRetries });
    } catch (err) {
      throw sanitizeThrownError(err);
    }
  }

  const allKeys = resolveGeminiApiKeys(options.apiKey);
  const candidateKeys = filterActiveGeminiKeys(allKeys);
  const clientFactory = options.createClient ?? ((key: string) => new GoogleGenAI({ apiKey: key }));
  const reporter = resolveActiveKeyEventReporter();
  const pendingTelemetry: Promise<void>[] = [];

  if (candidateKeys.length === 1) {
    const onlyKey = candidateKeys[0];
    if (!onlyKey) {
      throw new Error(
        "Missing GEMINI_API_KEY: pass an explicit apiKey or set process.env.GEMINI_API_KEY.",
      );
    }
    const singleClient = clientFactory(onlyKey);
    try {
      const result = await withRetry(() => operation(singleClient), {
        maxRetries: options.maxRetries,
      });
      queueKeyTelemetryEvent(
        pendingTelemetry,
        reporter,
        onlyKey,
        "ok",
        200,
        options.telemetryContext,
      );
      await flushKeyTelemetry(pendingTelemetry);
      return result;
    } catch (err) {
      recordKeyCooldownIfNeeded(onlyKey, err);
      const failure = classifyGeminiKeyFailure(err);
      queueKeyTelemetryEvent(
        pendingTelemetry,
        reporter,
        onlyKey,
        failure.eventType,
        failure.httpStatus,
        options.telemetryContext,
        failure.errorMessage,
      );
      await flushKeyTelemetry(pendingTelemetry);
      throw sanitizeThrownError(err);
    }
  }

  const rawMaxFailovers = options.maxKeyFailovers ?? DEFAULT_MAX_KEY_FAILOVERS;
  const maxKeysToTry = Number.isFinite(rawMaxFailovers)
    ? Math.max(1, Math.min(candidateKeys.length, Math.trunc(rawMaxFailovers)))
    : Math.min(candidateKeys.length, DEFAULT_MAX_KEY_FAILOVERS);

  const startIdx = keyPoolCursor % candidateKeys.length;
  keyPoolCursor = (keyPoolCursor + 1) % candidateKeys.length;

  let lastError: unknown;
  for (let offset = 0; offset < maxKeysToTry; offset += 1) {
    const key = candidateKeys[(startIdx + offset) % candidateKeys.length];
    if (!key) {
      continue;
    }
    const isLastAttemptedKey = offset === maxKeysToTry - 1;
    const client = clientFactory(key);
    try {
      const result = await withRetry(() => operation(client), {
        maxRetries: isLastAttemptedKey ? options.maxRetries : 0,
      });
      queueKeyTelemetryEvent(pendingTelemetry, reporter, key, "ok", 200, options.telemetryContext);
      await flushKeyTelemetry(pendingTelemetry);
      return result;
    } catch (err) {
      recordKeyCooldownIfNeeded(key, err);
      const failure = classifyGeminiKeyFailure(err);
      queueKeyTelemetryEvent(
        pendingTelemetry,
        reporter,
        key,
        failure.eventType,
        failure.httpStatus,
        options.telemetryContext,
        failure.errorMessage,
      );
      lastError = err;
      if (!isLastAttemptedKey && isKeyFailoverError(err)) {
        continue;
      }
      await flushKeyTelemetry(pendingTelemetry);
      throw sanitizeThrownError(err);
    }
  }

  await flushKeyTelemetry(pendingTelemetry);
  throw sanitizeThrownError(lastError);
}

function stripJsonCodeFence(rawText: string): string {
  const trimmed = rawText.trim();
  const fencedMatch = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  if (fencedMatch?.[1] !== undefined) {
    return fencedMatch[1].trim();
  }
  return trimmed;
}

function assertValidGenerateContents(contents: unknown): ContentListUnion {
  if (contents === null || contents === undefined) {
    throw new Error("generateStructuredJson requires non-empty contents.");
  }
  if (typeof contents === "string") {
    if (contents.trim().length === 0) {
      throw new Error("generateStructuredJson requires non-empty string contents.");
    }
    return contents;
  }
  if (Array.isArray(contents)) {
    if (contents.length === 0) {
      throw new Error("generateStructuredJson requires non-empty contents array.");
    }
    return contents as ContentListUnion;
  }
  if (typeof contents === "object") {
    return contents as ContentListUnion;
  }
  throw new Error("generateStructuredJson received unsupported contents type.");
}

export async function embedTexts(
  texts: readonly string[],
  options: EmbedTextsOptions,
): Promise<number[][]> {
  if (texts.length === 0) {
    return [];
  }

  const trimmedTexts = texts.map((text) => text.trim());
  const nonEmptyTexts = trimmedTexts.filter((text) => text.length > 0);

  if (nonEmptyTexts.length === 0) {
    return [];
  }

  if (nonEmptyTexts.length !== texts.length) {
    throw new InvalidEmbeddingVectorError(
      "embedTexts cannot process mixed non-empty and empty text entries without breaking batch alignment",
    );
  }

  const cleanedTexts = nonEmptyTexts;

  const rawBatchSize = options.batchSize ?? DEFAULT_EMBED_BATCH_SIZE;
  const batchSize = Number.isFinite(rawBatchSize)
    ? Math.max(1, Math.min(MAX_EMBED_BATCH_SIZE, Math.trunc(rawBatchSize)))
    : DEFAULT_EMBED_BATCH_SIZE;
  const timeoutMs = options.timeoutMs ?? DEFAULT_EMBED_TIMEOUT_MS;
  const results: number[][] = [];

  for (let offset = 0; offset < cleanedTexts.length; offset += batchSize) {
    const chunk = cleanedTexts.slice(offset, offset + batchSize);
    const runChunk = () =>
      executeWithGeminiClient(
        {
          client: options.client,
          apiKey: options.apiKey,
          createClient: options.createClient,
          maxRetries: options.maxRetries,
          maxKeyFailovers: options.maxKeyFailovers,
          telemetryContext: {
            model: GEMINI_EMBEDDING_MODEL,
            operation: "embed",
          },
        },
        (client) =>
          client.models.embedContent({
            model: GEMINI_EMBEDDING_MODEL,
            contents: chunk,
            config: {
              outputDimensionality: EMBEDDING_DIMENSIONS,
              taskType: options.taskType,
              httpOptions: {
                timeout: timeoutMs,
              },
            },
          }),
      );

    const response = options.pacer ? await options.pacer.schedule(runChunk) : await runChunk();
    const embeddings = response.embeddings;

    if (!Array.isArray(embeddings) || embeddings.length !== chunk.length) {
      throw new InvalidEmbeddingVectorError(
        `Expected ${chunk.length} embeddings from Gemini API, got ${embeddings?.length ?? 0}`,
      );
    }

    for (const item of embeddings) {
      results.push(normalizeEmbeddingVector(item.values ?? [], EMBEDDING_DIMENSIONS));
    }
  }

  return results;
}

export async function embedSingleText(
  text: string,
  options: EmbedSingleTextOptions,
): Promise<number[]> {
  const vectors = await embedTexts([text], {
    taskType: options.taskType,
    apiKey: options.apiKey,
    timeoutMs: options.timeoutMs,
    client: options.client,
    createClient: options.createClient,
    maxRetries: options.maxRetries,
    maxKeyFailovers: options.maxKeyFailovers,
    pacer: options.pacer,
    batchSize: 1,
  });

  const first = vectors[0];
  if (!first) {
    throw new Error("Cannot generate embedding for empty or whitespace-only text.");
  }

  return first;
}

export async function generateStructuredJson<T>(
  options: GenerateStructuredJsonOptions<T>,
): Promise<T> {
  const validatedContents = assertValidGenerateContents(options.contents);
  const model = options.model ?? getGeminiFlashModel();
  const timeoutMs = options.timeoutMs ?? DEFAULT_GENERATE_TIMEOUT_MS;

  const config: GeminiGenerateContentConfig = {
    responseMimeType: "application/json",
    httpOptions: {
      timeout: timeoutMs,
    },
  };

  if (options.systemInstruction !== undefined) {
    config.systemInstruction = options.systemInstruction;
  }
  if (options.temperature !== undefined) {
    config.temperature = options.temperature;
  }
  if (options.maxOutputTokens !== undefined) {
    config.maxOutputTokens = options.maxOutputTokens;
  }

  let response: GeminiGenerateContentResponse;
  try {
    response = await executeWithGeminiClient(
      {
        client: options.client,
        apiKey: options.apiKey,
        createClient: options.createClient,
        maxRetries: options.maxRetries,
        maxKeyFailovers: options.maxKeyFailovers,
        telemetryContext: {
          model,
          operation: "generate",
        },
      },
      (client) =>
        client.models.generateContent({
          model,
          contents: validatedContents,
          config,
        }),
    );
  } catch (err) {
    if (err instanceof Error) {
      throw sanitizeThrownError(err);
    }
    throw new Error(sanitizeErrorMessage(err));
  }

  const rawText = response.text;
  if (typeof rawText !== "string" || rawText.trim().length === 0) {
    throw new Error("Gemini returned an empty response when JSON output was expected.");
  }

  const stripped = stripJsonCodeFence(rawText);
  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(stripped);
  } catch (err) {
    throw new Error(`Gemini returned malformed JSON: ${sanitizeErrorMessage(err)}`);
  }

  return options.schema.parse(parsedJson);
}
