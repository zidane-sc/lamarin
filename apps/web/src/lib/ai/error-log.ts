import * as AiPackage from "@lamarin/ai";
import type { AiUsageMetadata } from "@lamarin/db";

export interface AiSafeErrorDetails {
  errorMessage: string;
  errorName: string | null;
  httpStatus: number | null;
  errorCode: string | null;
  causeMessage: string | null;
}

function fallbackExtractSafeErrorDetails(err: unknown): AiSafeErrorDetails {
  const raw =
    err instanceof Error
      ? err.message || err.name
      : typeof err === "string"
        ? err
        : String(err ?? "Unknown error");
  const errorMessage = raw
    .replace(/AIza[0-9A-Za-z_-]{20,}/g, "[REDACTED_API_KEY]")
    .replace(/\bAQ\.[0-9A-Za-z_-]{20,}/g, "[REDACTED_API_KEY]")
    .replace(/Bearer\s+[^\s"']+/gi, "Bearer [REDACTED]")
    .replace(/postgres(?:ql)?:\/\/[^\s"']+/gi, "[REDACTED_DB_URL]")
    .replace(/key=[^&\s"']+/gi, "key=[REDACTED]")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 400);

  return {
    errorMessage: errorMessage || "Unknown error",
    errorName: err instanceof Error && err.name ? err.name.slice(0, 80) : null,
    httpStatus: null,
    errorCode: null,
    causeMessage: null,
  };
}

export function getSafeAiErrorDetails(err: unknown): AiSafeErrorDetails {
  if (typeof AiPackage.extractSafeErrorDetails === "function") {
    return AiPackage.extractSafeErrorDetails(err);
  }
  return fallbackExtractSafeErrorDetails(err);
}

/**
 * Builds sanitized, bounded error metadata for `ai_usage_logs.metadata_json`
 * so production AI failures can be traced without exposing credentials or PII.
 */
export function buildAiErrorMetadata(err: unknown, extra: AiUsageMetadata = {}): AiUsageMetadata {
  const details = getSafeAiErrorDetails(err);
  return {
    ...extra,
    errorMessage: details.errorMessage,
    ...(details.errorName ? { errorName: details.errorName } : {}),
    ...(details.httpStatus !== null ? { httpStatus: details.httpStatus } : {}),
    ...(details.errorCode ? { errorCode: details.errorCode } : {}),
    ...(details.causeMessage ? { causeMessage: details.causeMessage } : {}),
  };
}
