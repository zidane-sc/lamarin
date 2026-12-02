import { type ContentListUnion, type ContentUnion, GoogleGenAI } from "@google/genai";
import { EMBEDDING_DIMENSIONS } from "@lamarin/db";
import type { z } from "zod";
import { InvalidEmbeddingVectorError, normalizeEmbeddingVector } from "../embedding/normalize";
import { type TokenPacer, withRetry } from "./retry";

export type EmbeddingTaskType = "RETRIEVAL_DOCUMENT" | "RETRIEVAL_QUERY";

export const GEMINI_EMBEDDING_MODEL = "gemini-embedding-001" as const;
export const GEMINI_FLASH_MODEL = "gemini-2.5-flash" as const;

const DEFAULT_EMBED_BATCH_SIZE = 32;
const MAX_EMBED_BATCH_SIZE = 50;
const DEFAULT_EMBED_TIMEOUT_MS = 20_000;
const DEFAULT_GENERATE_TIMEOUT_MS = 25_000;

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
  maxRetries?: number;
  pacer?: TokenPacer;
}

export interface EmbedSingleTextOptions {
  taskType: EmbeddingTaskType;
  apiKey?: string;
  timeoutMs?: number;
  client?: GeminiClientLike;
  maxRetries?: number;
  pacer?: TokenPacer;
}

export interface GenerateStructuredJsonOptions<T> {
  contents: unknown;
  schema: z.ZodType<T, z.ZodTypeDef, unknown>;
  systemInstruction?: string;
  model?: string;
  temperature?: number;
  maxOutputTokens?: number;
  timeoutMs?: number;
  apiKey?: string;
  client?: GeminiClientLike;
  maxRetries?: number;
}

export function createGeminiClient(apiKey?: string): GoogleGenAI {
  const resolvedKey = (apiKey ?? process.env.GEMINI_API_KEY)?.trim();
  if (!resolvedKey) {
    throw new Error(
      "Missing GEMINI_API_KEY: pass an explicit apiKey or set process.env.GEMINI_API_KEY.",
    );
  }
  return new GoogleGenAI({ apiKey: resolvedKey });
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

  const client = options.client ?? createGeminiClient(options.apiKey);
  const rawBatchSize = options.batchSize ?? DEFAULT_EMBED_BATCH_SIZE;
  const batchSize = Number.isFinite(rawBatchSize)
    ? Math.max(1, Math.min(MAX_EMBED_BATCH_SIZE, Math.trunc(rawBatchSize)))
    : DEFAULT_EMBED_BATCH_SIZE;
  const timeoutMs = options.timeoutMs ?? DEFAULT_EMBED_TIMEOUT_MS;
  const results: number[][] = [];

  for (let offset = 0; offset < cleanedTexts.length; offset += batchSize) {
    const chunk = cleanedTexts.slice(offset, offset + batchSize);
    const runChunk = () =>
      withRetry(
        () =>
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
        { maxRetries: options.maxRetries },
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
  const client = options.client ?? createGeminiClient(options.apiKey);
  const model = options.model ?? GEMINI_FLASH_MODEL;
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

  const response = await withRetry(
    () =>
      client.models.generateContent({
        model,
        contents: validatedContents,
        config,
      }),
    { maxRetries: options.maxRetries },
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
