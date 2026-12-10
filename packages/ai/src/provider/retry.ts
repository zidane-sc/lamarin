export interface RetryOptions {
  maxRetries?: number;
  baseDelayMs?: number;
  maxDelayMs?: number;
  maxHintDelayMs?: number;
  sleepFn?: (ms: number) => Promise<void>;
  shouldRetry?: (err: unknown, attempt: number) => boolean;
}

export interface TokenPacer {
  acquire(): Promise<void>;
  schedule<T>(fn: () => Promise<T>): Promise<T>;
}

interface ErrorDetailShape {
  retryDelay?: unknown;
}

interface HeadersLike {
  get?: (name: string) => string | null;
  [key: string]: unknown;
}

export interface ErrorNodeShape {
  name?: unknown;
  message?: unknown;
  status?: unknown;
  statusCode?: unknown;
  httpStatus?: unknown;
  code?: unknown;
  statusText?: unknown;
  rpcStatus?: unknown;
  retryAfterMs?: unknown;
  retryDelayMs?: unknown;
  retryAfter?: unknown;
  retryDelay?: unknown;
  headers?: unknown;
  details?: unknown;
  cause?: unknown;
  error?: unknown;
  response?: unknown;
  body?: unknown;
  data?: unknown;
}

const RETRYABLE_HTTP_STATUSES: Record<number, true> = {
  408: true,
  429: true,
  500: true,
  502: true,
  503: true,
  504: true,
};

const NON_RETRYABLE_HTTP_STATUSES: Record<number, true> = {
  400: true,
  401: true,
  403: true,
  404: true,
  405: true,
  409: true,
  410: true,
  422: true,
};

const RETRYABLE_CODES: Record<string, true> = {
  ABORTED: true,
  DEADLINE_EXCEEDED: true,
  EAI_AGAIN: true,
  ECONNREFUSED: true,
  ECONNRESET: true,
  EHOSTUNREACH: true,
  ENETUNREACH: true,
  ENOTFOUND: true,
  EPIPE: true,
  ESOCKETTIMEDOUT: true,
  ETIMEDOUT: true,
  INTERNAL: true,
  RESOURCE_EXHAUSTED: true,
  UNAVAILABLE: true,
  UND_ERR_BODY_TIMEOUT: true,
  UND_ERR_CONNECT_TIMEOUT: true,
  UND_ERR_HEADERS_TIMEOUT: true,
  UND_ERR_SOCKET: true,
};

const NON_RETRYABLE_CODES: Record<string, true> = {
  INVALID_ARGUMENT: true,
  NOT_FOUND: true,
  PERMISSION_DENIED: true,
  UNAUTHENTICATED: true,
};

const NON_RETRYABLE_MESSAGE_PATTERN =
  /\b(INVALID_ARGUMENT|PERMISSION_DENIED|UNAUTHENTICATED|NOT_FOUND|API_KEY_INVALID|API key not valid|InvalidEmbeddingVectorError|ZodError)\b/i;

const RETRYABLE_MESSAGE_PATTERN =
  /\b(429|500|502|503|504|RESOURCE_EXHAUSTED|UNAVAILABLE|DEADLINE_EXCEEDED|ECONNRESET|ETIMEDOUT|ESOCKETTIMEDOUT|ECONNREFUSED|socket hang up|fetch failed|network(?:\s+error)?|rate\s*limit|too many requests|timed?\s*out)\b/i;

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

export function sanitizeErrorMessage(err: unknown): string {
  let raw: string;
  if (typeof err === "string") {
    raw = err;
  } else if (err instanceof Error) {
    raw = err.message || err.name || "Unknown error";
  } else if (
    err &&
    typeof err === "object" &&
    "message" in err &&
    typeof err.message === "string"
  ) {
    raw = err.message;
  } else if (err === null || err === undefined) {
    raw = "Unknown error";
  } else {
    raw = String(err);
  }

  return raw
    .replace(/AIza[0-9A-Za-z_-]{20,}/g, "[REDACTED_API_KEY]")
    .replace(/\bAQ\.[0-9A-Za-z_-]{20,}/g, "[REDACTED_API_KEY]")
    .replace(/Bearer\s+[^\s"']+/gi, "Bearer [REDACTED]")
    .replace(/x-goog-api-key[:=\s]+[^\s,;"']+/gi, "x-goog-api-key: [REDACTED]")
    .replace(/postgres(?:ql)?:\/\/[^\s"']+/gi, "[REDACTED_DB_URL]")
    .replace(/key=[^&\s"']+/gi, "key=[REDACTED]");
}

export function collectErrorNodes(err: unknown): ErrorNodeShape[] {
  const nodes: ErrorNodeShape[] = [];
  const visited = new Set<unknown>();
  const queue: unknown[] = [err];

  while (queue.length > 0 && nodes.length < 12) {
    const current = queue.shift();
    if (typeof current !== "object" || current === null || visited.has(current)) {
      continue;
    }
    visited.add(current);
    const node = current as ErrorNodeShape;
    nodes.push(node);

    for (const nested of [node.cause, node.error, node.response, node.body, node.data]) {
      if (typeof nested === "object" && nested !== null && !visited.has(nested)) {
        queue.push(nested);
      }
    }
  }

  return nodes;
}

export function extractHttpStatus(err: unknown): number | null {
  for (const node of collectErrorNodes(err)) {
    for (const value of [node.status, node.statusCode, node.httpStatus, node.code]) {
      if (typeof value === "number" && Number.isInteger(value) && value >= 100 && value <= 599) {
        return value;
      }
    }
  }

  if (err instanceof Error && err.message) {
    const statusMatch = err.message.match(/\b(?:status|code)["']?\s*[:=]\s*(4\d{2}|5\d{2})\b/i);
    if (statusMatch?.[1]) {
      return Number.parseInt(statusMatch[1], 10);
    }
  }

  return null;
}

export interface SafeErrorDetails {
  errorMessage: string;
  errorName: string | null;
  httpStatus: number | null;
  errorCode: string | null;
  causeMessage: string | null;
}

function collapseAndTruncate(text: string, maxLen: number): string {
  return text.replace(/\s+/g, " ").trim().slice(0, maxLen);
}

/**
 * Extracts sanitized, bounded error details suitable for operational logs without leaking secrets.
 */
export function extractSafeErrorDetails(err: unknown): SafeErrorDetails {
  const errorMessage = collapseAndTruncate(sanitizeErrorMessage(err), 400) || "Unknown error";
  const errorName =
    err instanceof Error && typeof err.name === "string" && err.name.trim().length > 0
      ? err.name.trim().slice(0, 80)
      : null;
  const httpStatus = extractHttpStatus(err);

  let errorCode: string | null = null;
  for (const node of collectErrorNodes(err)) {
    for (const candidate of [node.code, node.rpcStatus, node.status]) {
      if (typeof candidate === "string") {
        const trimmed = candidate.trim();
        if (trimmed.length > 0 && !/^\d+$/.test(trimmed)) {
          errorCode = trimmed.slice(0, 64);
          break;
        }
      }
    }
    if (errorCode) {
      break;
    }
  }

  let causeMessage: string | null = null;
  if (err instanceof Error && err.cause !== undefined) {
    const rawCause = collapseAndTruncate(sanitizeErrorMessage(err.cause), 300);
    if (rawCause.length > 0 && rawCause !== errorMessage) {
      causeMessage = rawCause;
    }
  }

  return {
    errorMessage,
    errorName,
    httpStatus,
    errorCode,
    causeMessage,
  };
}

function parseDurationStringToMs(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) {
    return null;
  }

  const msMatch = trimmed.match(/^(\d+(?:\.\d+)?)\s*ms$/i);
  if (msMatch?.[1]) {
    const value = Number.parseFloat(msMatch[1]);
    return Number.isFinite(value) && value >= 0 ? Math.round(value) : null;
  }

  const secMatch = trimmed.match(/^(\d+(?:\.\d+)?)\s*s$/i);
  if (secMatch?.[1]) {
    const value = Number.parseFloat(secMatch[1]);
    return Number.isFinite(value) && value >= 0 ? Math.round(value * 1000) : null;
  }

  if (/^\d+(?:\.\d+)?$/.test(trimmed)) {
    const seconds = Number.parseFloat(trimmed);
    return Number.isFinite(seconds) && seconds >= 0 ? Math.round(seconds * 1000) : null;
  }

  const parsedDate = Date.parse(trimmed);
  if (!Number.isNaN(parsedDate)) {
    return Math.max(0, parsedDate - Date.now());
  }

  return null;
}

function readHeaderValue(headers: unknown, headerName: string): string | null {
  if (typeof headers !== "object" || headers === null) {
    return null;
  }

  const candidate = headers as HeadersLike;
  if (typeof candidate.get === "function") {
    const result = candidate.get(headerName);
    return typeof result === "string" ? result : null;
  }

  const lowerTarget = headerName.toLowerCase();
  for (const [key, value] of Object.entries(candidate)) {
    if (key.toLowerCase() === lowerTarget && typeof value === "string") {
      return value;
    }
  }

  return null;
}

export function extractRetryDelayMs(err: unknown): number | null {
  for (const node of collectErrorNodes(err)) {
    if (
      typeof node.retryAfterMs === "number" &&
      Number.isFinite(node.retryAfterMs) &&
      node.retryAfterMs >= 0
    ) {
      return Math.round(node.retryAfterMs);
    }

    if (
      typeof node.retryDelayMs === "number" &&
      Number.isFinite(node.retryDelayMs) &&
      node.retryDelayMs >= 0
    ) {
      return Math.round(node.retryDelayMs);
    }

    if (typeof node.retryAfter === "number" && Number.isFinite(node.retryAfter)) {
      return Math.max(0, Math.round(node.retryAfter * 1000));
    }

    if (typeof node.retryAfter === "string") {
      const parsed = parseDurationStringToMs(node.retryAfter);
      if (parsed !== null) {
        return parsed;
      }
    }

    if (typeof node.retryDelay === "string") {
      const parsed = parseDurationStringToMs(node.retryDelay);
      if (parsed !== null) {
        return parsed;
      }
    }

    const headerValue = readHeaderValue(node.headers, "retry-after");
    if (headerValue) {
      const parsed = parseDurationStringToMs(headerValue);
      if (parsed !== null) {
        return parsed;
      }
    }

    if (Array.isArray(node.details)) {
      for (const detail of node.details) {
        if (typeof detail === "object" && detail !== null && "retryDelay" in detail) {
          const detailShape = detail as ErrorDetailShape;
          if (typeof detailShape.retryDelay === "string") {
            const parsed = parseDurationStringToMs(detailShape.retryDelay);
            if (parsed !== null) {
              return parsed;
            }
          }
        }
      }
    }
  }

  if (err instanceof Error && err.message) {
    const rpcMatch = err.message.match(/["']?retryDelay["']?\s*:\s*["'](\d+(?:\.\d+)?m?s)["']/i);
    if (rpcMatch?.[1]) {
      const parsed = parseDurationStringToMs(rpcMatch[1]);
      if (parsed !== null) {
        return parsed;
      }
    }

    const phraseMatch = err.message.match(
      /(?:retry\s+(?:in|after)|retry-after)\s*:?\s*(\d+(?:\.\d+)?\s*(?:ms|s))/i,
    );
    if (phraseMatch?.[1]) {
      const parsed = parseDurationStringToMs(phraseMatch[1]);
      if (parsed !== null) {
        return parsed;
      }
    }
  }

  return null;
}

const DAILY_QUOTA_MESSAGE_PATTERN =
  /\b(?:per\s+day|requests\s+per\s+day|free_tier_requests|retry\s+in\s+\d+\s*h)\b/i;

export function isDailyQuotaExhaustedError(err: unknown): boolean {
  if (!err) {
    return false;
  }
  const hintMs = extractRetryDelayMs(err);
  if (hintMs !== null && hintMs > 120_000) {
    return true;
  }
  for (const node of collectErrorNodes(err)) {
    if (typeof node.message === "string" && DAILY_QUOTA_MESSAGE_PATTERN.test(node.message)) {
      return true;
    }
  }
  return err instanceof Error && DAILY_QUOTA_MESSAGE_PATTERN.test(err.message);
}

export function isRetryableGeminiError(err: unknown): boolean {
  if (!err) {
    return false;
  }

  if (
    err instanceof Error &&
    (err.name === "InvalidEmbeddingVectorError" || err.name === "ZodError")
  ) {
    return false;
  }

  if (isDailyQuotaExhaustedError(err)) {
    return false;
  }

  const status = extractHttpStatus(err);
  if (status !== null) {
    if (RETRYABLE_HTTP_STATUSES[status]) {
      return true;
    }
    if (NON_RETRYABLE_HTTP_STATUSES[status] || (status >= 400 && status < 500)) {
      return false;
    }
  }

  for (const node of collectErrorNodes(err)) {
    for (const value of [node.code, node.status, node.statusText, node.rpcStatus]) {
      if (typeof value === "string") {
        const normalized = value.trim().toUpperCase();
        if (RETRYABLE_CODES[normalized]) {
          return true;
        }
        if (NON_RETRYABLE_CODES[normalized]) {
          return false;
        }
      }
    }
  }

  if (err instanceof Error) {
    if (err.name === "TimeoutError" || err.name === "AbortError") {
      return true;
    }

    if (NON_RETRYABLE_MESSAGE_PATTERN.test(err.message)) {
      return false;
    }

    if (RETRYABLE_MESSAGE_PATTERN.test(err.message)) {
      return true;
    }
  }

  return false;
}

export async function withRetry<T>(fn: () => Promise<T>, options: RetryOptions = {}): Promise<T> {
  const maxRetries = Math.max(0, Math.floor(options.maxRetries ?? 3));
  const baseDelayMs = Math.max(0, options.baseDelayMs ?? 500);
  const maxDelayMs = Math.max(baseDelayMs, options.maxDelayMs ?? 10_000);
  const maxHintDelayMs = Math.max(
    maxDelayMs,
    options.maxHintDelayMs ?? (options.maxDelayMs !== undefined ? maxDelayMs : 65_000),
  );
  const sleep = options.sleepFn ?? defaultSleep;
  const shouldRetry = options.shouldRetry ?? isRetryableGeminiError;

  let attempt = 0;
  while (true) {
    try {
      return await fn();
    } catch (err) {
      if (attempt >= maxRetries || !shouldRetry(err, attempt)) {
        throw err;
      }

      const exponentialMs = Math.min(maxDelayMs, baseDelayMs * 2 ** attempt);
      const jitteredMs = Math.round(exponentialMs * (0.5 + Math.random() * 0.5));
      const hintMs = extractRetryDelayMs(err);
      const bufferedHintMs = hintMs !== null && hintMs >= 5_000 ? hintMs + 1_000 : hintMs;
      const delayMs =
        bufferedHintMs !== null
          ? Math.min(maxHintDelayMs, Math.max(jitteredMs, bufferedHintMs))
          : Math.min(maxDelayMs, jitteredMs);

      attempt += 1;
      if (delayMs > 0) {
        await sleep(delayMs);
      }
    }
  }
}

export function createTokenPacer(
  minIntervalMs: number,
  sleepFn: (ms: number) => Promise<void> = defaultSleep,
): TokenPacer {
  const intervalMs = Number.isFinite(minIntervalMs) ? Math.max(0, minIntervalMs) : 0;
  let nextAllowedAt = 0;
  let queue: Promise<void> = Promise.resolve();

  const acquire = (): Promise<void> => {
    if (intervalMs <= 0) {
      return Promise.resolve();
    }

    const slot = queue.then(async () => {
      const waitMs = nextAllowedAt - Date.now();
      if (waitMs > 0) {
        await sleepFn(waitMs);
      }
      nextAllowedAt = Date.now() + intervalMs;
    });

    queue = slot.catch(() => undefined);
    return slot;
  };

  const schedule = async <T>(fn: () => Promise<T>): Promise<T> => {
    await acquire();
    return fn();
  };

  return {
    acquire,
    schedule,
  };
}
