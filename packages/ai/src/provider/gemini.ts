import { type ContentListUnion, type ContentUnion, GoogleGenAI } from "@google/genai";
import { EMBEDDING_DIMENSIONS } from "@lamarin/db";
import type { z } from "zod";
import { InvalidEmbeddingVectorError, normalizeEmbeddingVector } from "../embedding/normalize";
import { isRetryableGeminiError, type TokenPacer, withRetry } from "./retry";

export type EmbeddingTaskType = "RETRIEVAL_DOCUMENT" | "RETRIEVAL_QUERY";

export const GEMINI_EMBEDDING_MODEL = "gemini-embedding-001" as const;
export const GEMINI_FLASH_MODEL = "gemini-3.5-flash-lite" as const;

const DEFAULT_EMBED_BATCH_SIZE = 32;
const MAX_EMBED_BATCH_SIZE = 50;
const DEFAULT_EMBED_TIMEOUT_MS = 20_000;
const DEFAULT_GENERATE_TIMEOUT_MS = 25_000;

let keyPoolCursor = 0;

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
  pacer?: TokenPacer;
}

export interface EmbedSingleTextOptions {
  taskType: EmbeddingTaskType;
  apiKey?: string;
  timeoutMs?: number;
  client?: GeminiClientLike;
  createClient?: (apiKey: string) => GeminiClientLike;
  maxRetries?: number;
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
}

export interface GeminiExecutionOptions {
  client?: GeminiClientLike;
  apiKey?: string;
  createClient?: (apiKey: string) => GeminiClientLike;
  maxRetries?: number;
}

function isKeyFailoverError(err: unknown): boolean {
  if (isRetryableGeminiError(err)) {
    return true;
  }
  if (err && typeof err === "object") {
    const status =
      ("status" in err ? err.status : undefined) ??
      ("statusCode" in err ? err.statusCode : undefined);
    if (status === 401 || status === 403) {
      return true;
    }
  }
  const message = err instanceof Error ? err.message : String(err ?? "");
  return /\b(401|403|PERMISSION_DENIED|UNAUTHENTICATED|API_KEY_INVALID|API key not valid|quota)\b/i.test(
    message,
  );
}

export function createGeminiClient(apiKey?: string): GoogleGenAI {
  const keys = resolveGeminiApiKeys(apiKey);
  const firstKey = keys[0];
  if (keys.length <= 1 || !firstKey) {
    return new GoogleGenAI({ apiKey: firstKey });
  }
  const index = keyPoolCursor % keys.length;
  keyPoolCursor = (keyPoolCursor + 1) % keys.length;
  return new GoogleGenAI({ apiKey: keys[index] });
}

export async function executeWithGeminiClient<T>(
  options: GeminiExecutionOptions,
  operation: (client: GeminiClientLike) => Promise<T>,
): Promise<T> {
  const explicitClient = options.client;
  if (explicitClient) {
    return withRetry(() => operation(explicitClient), { maxRetries: options.maxRetries });
  }

  const keys = resolveGeminiApiKeys(options.apiKey);
  const clientFactory = options.createClient ?? ((key: string) => new GoogleGenAI({ apiKey: key }));

  if (keys.length === 1) {
    const onlyKey = keys[0];
    if (!onlyKey) {
      throw new Error(
        "Missing GEMINI_API_KEY: pass an explicit apiKey or set process.env.GEMINI_API_KEY.",
      );
    }
    const singleClient = clientFactory(onlyKey);
    return withRetry(() => operation(singleClient), { maxRetries: options.maxRetries });
  }

  const startIdx = keyPoolCursor % keys.length;
  keyPoolCursor = (keyPoolCursor + 1) % keys.length;

  let lastError: unknown;
  for (let offset = 0; offset < keys.length; offset += 1) {
    const key = keys[(startIdx + offset) % keys.length];
    if (!key) {
      continue;
    }
    const isLastKey = offset === keys.length - 1;
    const client = clientFactory(key);
    try {
      return await withRetry(() => operation(client), {
        maxRetries: isLastKey ? options.maxRetries : 0,
      });
    } catch (err) {
      lastError = err;
      if (!isLastKey && isKeyFailoverError(err)) {
        continue;
      }
      throw err;
    }
  }

  throw lastError;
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

  const response = await executeWithGeminiClient(
    {
      client: options.client,
      apiKey: options.apiKey,
      createClient: options.createClient,
      maxRetries: options.maxRetries,
    },
    (client) =>
      client.models.generateContent({
        model,
        contents: validatedContents,
        config,
      }),
  );

  const rawText = response.text;
  if (typeof rawText !== "string" || rawText.trim().length === 0) {
    throw new Error("Gemini returned an empty response when JSON output was expected.");
  }

  const stripped = stripJsonCodeFence(rawText);
  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(stripped);
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    throw new Error(`Gemini returned malformed JSON: ${detail}`);
  }

  return options.schema.parse(parsedJson);
}
