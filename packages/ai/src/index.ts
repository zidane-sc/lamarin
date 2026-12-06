export {
  DEFAULT_EMBEDDING_MODEL,
  EMBEDDING_DIMENSIONS,
} from "@lamarin/db";
export {
  type GenerateSmartCoverLetterInput,
  generateSmartCoverLetter,
  type SmartCoverLetterCandidateInput,
  type SmartCoverLetterJobInput,
  type SmartCoverLetterResult,
  TOTAL_COVER_LETTER_VARIANTS,
} from "./cover-letter/template-engine";
export {
  type AnalyzeCvResult,
  type AnalyzeCvWithGeminiInput,
  analyzeCvWithGemini,
  buildCvAnalysisPrompts,
  buildHeuristicCvAnalysis,
  type CvAnalysisPromptInput,
  deriveReadinessLabel,
  extractPdfTextViaGeminiOcr,
  type GeminiCvAnalysisPayload,
  MAX_CV_ANALYSIS_CHARS,
} from "./cv/cv-analyzer";
export {
  computeBufferSha256,
  DEFAULT_MAX_PDF_TEXT_CHARS,
  type ExtractedPdfTextResult,
  type ExtractPdfTextOptions,
  extractTextFromPdfBuffer,
  InvalidPdfError,
  MAX_CV_PDF_BYTES,
  MAX_CV_PDF_PAGES,
  MIN_EXTRACTED_PDF_CHARS,
  MIN_READABLE_PDF_CHARS,
  PdfOcrUnavailableError,
  sanitizeExtractedCvText,
  UnreadablePdfError,
  validatePdfMagicBytes,
} from "./cv/pdf-extract";
export {
  CV_PRESETS,
  type CvPresetDefinition,
  type CvPresetKey,
  getCvPresetByKey,
} from "./cv/presets";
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
  buildDeepMatchAdvicePrompts,
  buildFallbackDeepMatchAdvice,
  type DeepMatchAdviceJobInput,
  type DeepMatchAdviceMatchInput,
  type DeepMatchPromptInput,
  type GenerateDeepMatchAdviceInput,
  generateDeepMatchAdvice,
} from "./matching/deep-advice";
export {
  type ComputedJobMatch,
  type ComputeJobMatchInput,
  calibrateVectorSimilarity,
  computeJobMatchScore,
  deriveMatchLabel,
  type JobMatchLabel,
  normalizeSkillToken,
} from "./matching/scorer";
export {
  createGeminiClient,
  type EmbeddingTaskType,
  type EmbedSingleTextOptions,
  type EmbedTextsOptions,
  embedSingleText,
  embedTexts,
  executeWithGeminiClient,
  GEMINI_EMBEDDING_MODEL,
  GEMINI_FLASH_MODEL,
  type GeminiClientLike,
  type GeminiEmbedContentParams,
  type GeminiEmbedContentResponse,
  type GeminiExecutionOptions,
  type GeminiExecutionTelemetryContext,
  type GeminiGenerateContentConfig,
  type GeminiGenerateContentParams,
  type GeminiGenerateContentResponse,
  type GeminiKeyEventPayload,
  type GeminiKeyEventReporter,
  type GenerateStructuredJsonOptions,
  generateStructuredJson,
  getGeminiFlashModel,
  getGeminiKeyPoolFingerprints,
  isAuthKeyError,
  isTimeoutOrAbortError,
  resetGeminiKeyCooldownsForTests,
  resetGeminiKeyEventReporterForTests,
  resolveGeminiApiKeys,
  setGeminiKeyEventReporter,
} from "./provider/gemini";
export {
  createTokenPacer,
  extractRetryDelayMs,
  isRetryableGeminiError,
  type RetryOptions,
  sanitizeErrorMessage,
  type TokenPacer,
  withRetry,
} from "./provider/retry";
export {
  computeQueryEmbeddingCacheHash,
  defaultQueryEmbeddingCache,
  type EmbedSearchQueryInput,
  type EmbedSearchQueryResult,
  embedSearchQueryWithCache,
  normalizeQueryCacheKey,
  QueryEmbeddingCache,
  type QueryEmbeddingCacheOptions,
  type SharedQueryEmbeddingCache,
} from "./search/embedding-cache";
export {
  type DetectedFilterChip,
  type DetectedFilterChipKey,
  type ParsedNlFilters,
  parseNaturalLanguageQuery,
} from "./search/nl-parser";
