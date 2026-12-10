import { NextResponse } from "next/server";
import type { ZodTypeAny, z } from "zod";
import {
  formatCompactSafeStack,
  type NotifyTelegramAlertDeps,
  notifyTelegramAlert,
} from "@/lib/monitoring/telegram-alert";

export const ERROR_CODES = [
  "UNAUTHENTICATED",
  "EMAIL_NOT_VERIFIED",
  "FORBIDDEN",
  "INSUFFICIENT_CREDITS",
  "NOT_FOUND",
  "CONFLICT",
  "VALIDATION_ERROR",
  "RATE_LIMITED",
  "ANALYSIS_IN_PROGRESS",
  "SHARE_LOCKED",
  "AI_UNAVAILABLE",
  "INVALID_ORIGIN",
  "INTERNAL_ERROR",
] as const;

export type ErrorCode = (typeof ERROR_CODES)[number];

const DEFAULT_STATUS_BY_CODE: Record<ErrorCode, number> = {
  UNAUTHENTICATED: 401,
  EMAIL_NOT_VERIFIED: 403,
  FORBIDDEN: 403,
  INSUFFICIENT_CREDITS: 402,
  INVALID_ORIGIN: 403,
  SHARE_LOCKED: 403,
  NOT_FOUND: 404,
  CONFLICT: 409,
  ANALYSIS_IN_PROGRESS: 409,
  VALIDATION_ERROR: 400,
  RATE_LIMITED: 429,
  AI_UNAVAILABLE: 503,
  INTERNAL_ERROR: 500,
};

export interface ApiSuccessMeta {
  nextCursor?: string | null;
  hasNextPage?: boolean;
  remainingQuota?: number;
  [key: string]: unknown;
}

export interface ApiSuccessEnvelope<T> {
  data: T;
  meta?: ApiSuccessMeta;
}

export interface ApiErrorEnvelope {
  error: {
    code: ErrorCode;
    message: string;
    requestId: string;
    details?: Record<string, unknown>;
  };
}

export function generateRequestId(): string {
  return crypto.randomUUID();
}

interface TimingEntry {
  name: string;
  durationMs: number;
  description?: string;
}

const DEFAULT_HIGH_LATENCY_MS = 4_000;
const DEFAULT_AI_HIGH_LATENCY_MS = 12_000;
const AI_TIMING_STEP_PREFIXES = ["ai", "gemini", "cv_analyze", "deep_review", "embedding"] as const;

function resolveHighLatencyThresholdMs(timing: ServerTiming, overrideMs?: number): number {
  if (typeof overrideMs === "number" && Number.isFinite(overrideMs) && overrideMs > 0) {
    return overrideMs;
  }
  const envRaw = process.env.ALERT_HIGH_LATENCY_MS?.trim();
  const envParsed = envRaw ? Number(envRaw) : Number.NaN;
  const baseThreshold =
    Number.isFinite(envParsed) && envParsed > 0 ? envParsed : DEFAULT_HIGH_LATENCY_MS;

  if (timing.hasAiStep()) {
    return Math.max(baseThreshold * 3, DEFAULT_AI_HIGH_LATENCY_MS);
  }
  return baseThreshold;
}

function maybeAlertHighLatency(params: {
  timing?: ServerTiming;
  route?: string;
  requestId: string;
  status: number;
  latencyThresholdMs?: number;
  alertDeps?: NotifyTelegramAlertDeps;
}): void {
  const { timing, route, requestId, status, latencyThresholdMs, alertDeps } = params;
  if (!timing) {
    return;
  }

  const totalDurationMs = timing.getTotalDurationMs();
  const thresholdMs = resolveHighLatencyThresholdMs(timing, latencyThresholdMs);
  if (totalDurationMs < thresholdMs) {
    return;
  }

  const label = route || timing.getPrimaryStepName() || "api";
  notifyTelegramAlert(
    {
      category: "high_latency",
      title: `High Latency (>= ${Math.round(thresholdMs)} ms)`,
      fingerprint: `latency:${label}`,
      route: label,
      status,
      requestId,
      durationMs: totalDurationMs,
      detail: timing.getSummaryText(),
    },
    alertDeps,
  );
}

export class ServerTiming {
  private readonly entries: TimingEntry[] = [];

  record(name: string, durationMs: number, description?: string): void {
    const safeName = name.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 48) || "step";
    const safeDuration = Number.isFinite(durationMs) ? Math.max(0, durationMs) : 0;
    this.entries.push({
      name: safeName,
      durationMs: Math.round(safeDuration * 10) / 10,
      description,
    });
  }

  start(name: string, description?: string): () => void {
    const startedAt = performance.now();
    return () => {
      this.record(name, performance.now() - startedAt, description);
    };
  }

  async measure<T>(name: string, fn: () => Promise<T>, description?: string): Promise<T> {
    const stop = this.start(name, description);
    try {
      return await fn();
    } finally {
      stop();
    }
  }

  getTotalDurationMs(): number {
    return this.entries.reduce((sum, entry) => sum + entry.durationMs, 0);
  }

  hasAiStep(): boolean {
    return this.entries.some((entry) => {
      const lower = entry.name.toLowerCase();
      return AI_TIMING_STEP_PREFIXES.some((prefix) => lower.startsWith(prefix));
    });
  }

  getPrimaryStepName(): string | null {
    if (this.entries.length === 0) {
      return null;
    }
    const sorted = [...this.entries].sort((a, b) => b.durationMs - a.durationMs);
    return sorted[0]?.name ?? null;
  }

  getSummaryText(): string {
    return [...this.entries]
      .sort((a, b) => b.durationMs - a.durationMs)
      .slice(0, 5)
      .map((entry) => `${entry.name}=${Math.round(entry.durationMs)}ms`)
      .join(", ");
  }

  toHeaderValue(): string {
    return this.entries
      .map((entry) => {
        const base = `${entry.name};dur=${entry.durationMs}`;
        if (!entry.description) {
          return base;
        }
        const safeDesc = entry.description.replace(/["\\\r\n]/g, " ").trim();
        return `${base};desc="${safeDesc}"`;
      })
      .join(", ");
  }
}

export interface ApiSuccessOptions {
  status?: number;
  meta?: ApiSuccessMeta;
  requestId?: string;
  headers?: HeadersInit;
  timing?: ServerTiming;
  route?: string;
  latencyThresholdMs?: number;
  alertDeps?: NotifyTelegramAlertDeps;
}

export function apiSuccess<T>(
  data: T,
  options: ApiSuccessOptions = {},
): NextResponse<ApiSuccessEnvelope<T>> {
  const status = options.status ?? 200;
  const requestId = options.requestId ?? generateRequestId();
  const headers = new Headers(options.headers);
  headers.set("X-Request-Id", requestId);

  const timingHeader = options.timing?.toHeaderValue();
  if (timingHeader) {
    headers.set("Server-Timing", timingHeader);
  }

  maybeAlertHighLatency({
    timing: options.timing,
    route: options.route,
    requestId,
    status,
    latencyThresholdMs: options.latencyThresholdMs,
    alertDeps: options.alertDeps,
  });

  const body: ApiSuccessEnvelope<T> = options.meta ? { data, meta: options.meta } : { data };

  return NextResponse.json(body, {
    status,
    headers,
  });
}

export interface ApiErrorParams {
  code: ErrorCode;
  message: string;
  status?: number;
  requestId?: string;
  details?: Record<string, unknown>;
  headers?: HeadersInit;
  timing?: ServerTiming;
  route?: string;
  cause?: unknown;
  latencyThresholdMs?: number;
  alertDeps?: NotifyTelegramAlertDeps;
}

export function apiError(params: ApiErrorParams): NextResponse<ApiErrorEnvelope> {
  const requestId = params.requestId ?? generateRequestId();
  const status = params.status ?? DEFAULT_STATUS_BY_CODE[params.code];
  const headers = new Headers(params.headers);
  headers.set("X-Request-Id", requestId);
  headers.set("Cache-Control", "no-store");

  const timingHeader = params.timing?.toHeaderValue();
  if (timingHeader) {
    headers.set("Server-Timing", timingHeader);
  }

  if (status >= 500) {
    const label = params.route || params.timing?.getPrimaryStepName() || "api";
    const stack =
      (params.cause !== undefined
        ? formatCompactSafeStack(params.cause, { maxFrames: 5 })
        : formatCompactSafeStack(new Error("apiError call site"), {
            skipFrames: 1,
            maxFrames: 4,
          })) ?? undefined;

    if (!process.env.VITEST && process.env.NODE_ENV !== "test") {
      console.error(
        `[apiError] ${status} ${params.code} route=${label} requestId=${requestId}`,
        stack ?? params.message,
      );
    }

    notifyTelegramAlert(
      {
        category: "api_5xx",
        title: `Endpoint Error ${status} (${params.code})`,
        fingerprint: `${status}:${params.code}:${label}`,
        route: params.route ?? label,
        status,
        code: params.code,
        requestId,
        durationMs: params.timing ? params.timing.getTotalDurationMs() : undefined,
        detail: params.message,
        stack,
      },
      params.alertDeps,
    );
  }

  maybeAlertHighLatency({
    timing: params.timing,
    route: params.route,
    requestId,
    status,
    latencyThresholdMs: params.latencyThresholdMs,
    alertDeps: params.alertDeps,
  });

  const body: ApiErrorEnvelope = {
    error: {
      code: params.code,
      message: params.message,
      requestId,
      ...(params.details ? { details: params.details } : {}),
    },
  };

  return NextResponse.json(body, {
    status,
    headers,
  });
}

export type ParseJsonBodyResult<TSchema extends ZodTypeAny> =
  | { ok: true; data: z.infer<TSchema> }
  | { ok: false; response: NextResponse<ApiErrorEnvelope> };

export async function parseJsonBody<TSchema extends ZodTypeAny>(
  req: Request,
  schema: TSchema,
  optionsOrMaxBytes: number | { maxBytes?: number; requestId?: string } = {},
): Promise<ParseJsonBodyResult<TSchema>> {
  const options =
    typeof optionsOrMaxBytes === "number" ? { maxBytes: optionsOrMaxBytes } : optionsOrMaxBytes;
  const maxBytes = options.maxBytes ?? 65_536;
  const requestId = options.requestId ?? generateRequestId();

  const contentLengthHeader = req.headers.get("content-length");
  if (contentLengthHeader) {
    const declaredLength = Number(contentLengthHeader);
    if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
      return {
        ok: false,
        response: apiError({
          code: "VALIDATION_ERROR",
          status: 413,
          message: `Ukuran payload melebihi batas maksimum ${maxBytes} byte.`,
          requestId,
        }),
      };
    }
  }

  let rawBody: string;
  try {
    rawBody = await req.text();
  } catch {
    return {
      ok: false,
      response: apiError({
        code: "VALIDATION_ERROR",
        status: 400,
        message: "Gagal membaca body permintaan.",
        requestId,
      }),
    };
  }

  if (Buffer.byteLength(rawBody, "utf8") > maxBytes) {
    return {
      ok: false,
      response: apiError({
        code: "VALIDATION_ERROR",
        status: 413,
        message: `Ukuran payload melebihi batas maksimum ${maxBytes} byte.`,
        requestId,
      }),
    };
  }

  if (rawBody.trim().length === 0) {
    return {
      ok: false,
      response: apiError({
        code: "VALIDATION_ERROR",
        status: 400,
        message: "Body JSON tidak boleh kosong.",
        requestId,
      }),
    };
  }

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(rawBody);
  } catch {
    return {
      ok: false,
      response: apiError({
        code: "VALIDATION_ERROR",
        status: 400,
        message: "Format JSON tidak valid.",
        requestId,
      }),
    };
  }

  const validated = schema.safeParse(parsedJson);
  if (!validated.success) {
    const flattened = validated.error.flatten();
    return {
      ok: false,
      response: apiError({
        code: "VALIDATION_ERROR",
        status: 400,
        message: "Data permintaan tidak sesuai ketentuan.",
        requestId,
        details: {
          formErrors: flattened.formErrors,
          fieldErrors: flattened.fieldErrors,
        },
      }),
    };
  }

  return { ok: true, data: validated.data };
}
