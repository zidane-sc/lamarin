export {
  DEFAULT_EMBEDDING_MODEL,
  EMBEDDING_DIMENSIONS,
} from "@lamarin/db";
export {
  buildCvEmbeddingText,
  buildJobEmbeddingText,
  CANONICAL_EMBEDDING_MAX_CHARS,
  type JobEmbeddingInput,
} from "./embedding/canonical-text";
export {
  cosineSimilarity,
  InvalidEmbeddingVectorError,
  MIN_L2_NORM,
  normalizeEmbeddingVector,
  vectorL2Norm,
} from "./embedding/normalize";
export {
  createGeminiClient,
  type EmbeddingTaskType,
  type EmbedSingleTextOptions,
  type EmbedTextsOptions,
  embedSingleText,
  embedTexts,
  GEMINI_EMBEDDING_MODEL,
  GEMINI_FLASH_MODEL,
  type GeminiClientLike,
  type GeminiEmbedContentParams,
  type GeminiEmbedContentResponse,
  type GeminiGenerateContentConfig,
  type GeminiGenerateContentParams,
  type GeminiGenerateContentResponse,
  type GenerateStructuredJsonOptions,
  generateStructuredJson,
} from "./provider/gemini";
export {
  createTokenPacer,
  extractRetryDelayMs,
  isRetryableGeminiError,
  type RetryOptions,
  type TokenPacer,
  withRetry,
} from "./provider/retry";
