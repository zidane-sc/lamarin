export interface TelegramConfig {
  botToken: string;
  chatId: string;
  messageThreadId?: number;
  apiBaseUrl?: string;
}

export interface TelegramRequestOptions {
  maxAttempts?: number;
  timeoutMs?: number;
  parseMode?: "HTML";
}

export type MonitoringAlertCategory =
  | "api_5xx"
  | "server_error"
  | "gemini_limit"
  | "high_latency"
  | "client_crash"
  | "db_storage"
  | "platform_digest"
  | "scraper";

export interface MonitoringAlertEvent {
  category: MonitoringAlertCategory;
  title: string;
  fingerprint: string;
  route?: string;
  status?: number;
  code?: string;
  requestId?: string;
  durationMs?: number;
  detail?: string;
  stack?: string;
  cooldownMs?: number;
}

export interface DispatchTelegramAlertDeps {
  config?: TelegramConfig | null;
  sendMessage?: (
    config: TelegramConfig,
    text: string,
    options?: TelegramRequestOptions,
  ) => Promise<void>;
  nowMs?: number;
  allowInTest?: boolean;
}

const DEFAULT_COOLDOWN_MS: Record<MonitoringAlertCategory, number> = {
  api_5xx: 5 * 60 * 1000,
  server_error: 5 * 60 * 1000,
  client_crash: 5 * 60 * 1000,
  gemini_limit: 10 * 60 * 1000,
  high_latency: 10 * 60 * 1000,
  db_storage: 12 * 60 * 60 * 1000,
  platform_digest: 12 * 60 * 60 * 1000,
  scraper: 0,
};

const CATEGORY_HEADER: Record<MonitoringAlertCategory, { icon: string; label: string }> = {
  api_5xx: { icon: "🚨", label: "API 5XX" },
  server_error: { icon: "🚨", label: "SERVER ERROR" },
  client_crash: { icon: "🚨", label: "UI CRASH" },
  gemini_limit: { icon: "⚠️", label: "GEMINI LIMIT" },
  high_latency: { icon: "🐢", label: "HIGH LATENCY" },
  db_storage: { icon: "💾", label: "DB STORAGE" },
  platform_digest: { icon: "📊", label: "PLATFORM QUOTA" },
  scraper: { icon: "🕷️", label: "SCRAPER" },
};

const MAX_COOLDOWN_ENTRIES = 500;
const ALERT_REQUEST_TIMEOUT_MS = 3_000;
const ALERT_MAX_ATTEMPTS = 2;

const cooldownMap = new Map<string, number>();

export function resetTelegramAlertCooldownsForTests(): void {
  cooldownMap.clear();
}

export function sanitizeTelegramError(message: string, botToken: string): string {
  if (!botToken) {
    return message;
  }
  return message.split(botToken).join("[REDACTED_BOT_TOKEN]");
}

function applySensitiveRedactions(raw: string): string {
  return raw
    .replace(/AIza[0-9A-Za-z_-]{20,}/g, "[REDACTED_API_KEY]")
    .replace(/\bAQ\.[0-9A-Za-z_-]{20,}/g, "[REDACTED_API_KEY]")
    .replace(/\b\d{6,}:[A-Za-z0-9_-]{20,}\b/g, "[REDACTED_BOT_TOKEN]")
    .replace(/Bearer\s+[^\s"']+/gi, "Bearer [REDACTED]")
    .replace(/x-goog-api-key[:=\s]+[^\s,;"']+/gi, "x-goog-api-key: [REDACTED]")
    .replace(/postgres(?:ql)?:\/\/[^\s"']+/gi, "[REDACTED_DB_URL]")
    .replace(/key=[^&\s"']+/gi, "key=[REDACTED]")
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[REDACTED_EMAIL]");
}

/**
 * Strips credentials, API keys, DB connection URLs, tokens, and email addresses
 * from diagnostic strings before forwarding them to Telegram notifications.
 */
export function redactMonitoringSensitiveText(raw: string, maxLength = 400): string {
  const cleaned = applySensitiveRedactions(raw).replace(/\s+/g, " ").trim();

  if (cleaned.length <= maxLength) {
    return cleaned;
  }
  return `${cleaned.slice(0, Math.max(0, maxLength - 3))}...`;
}

/**
 * Extracts a compact, redacted error summary + top stack frames for server-side alerting.
 * Never returns raw secrets, DB URLs, or email addresses.
 */
export function formatCompactSafeStack(
  err: unknown,
  options: { skipFrames?: number; maxFrames?: number; maxLength?: number } = {},
): string | null {
  if (err === null || err === undefined) {
    return null;
  }

  const skipFrames = Math.max(0, options.skipFrames ?? 0);
  const maxFrames = Math.max(1, Math.min(10, options.maxFrames ?? 5));
  const maxLength = Math.max(120, options.maxLength ?? 900);

  let header = "";
  let rawStack = "";

  if (err instanceof Error) {
    const safeName = redactMonitoringSensitiveText(err.name || "Error", 60);
    const safeMsg = redactMonitoringSensitiveText(err.message || "", 240);
    header = safeMsg ? `${safeName}: ${safeMsg}` : safeName;
    rawStack = typeof err.stack === "string" ? err.stack : "";
  } else if (typeof err === "string") {
    header = redactMonitoringSensitiveText(err, 260);
  } else if (typeof err === "object") {
    const record = err as { name?: unknown; message?: unknown; stack?: unknown; code?: unknown };
    const name = typeof record.name === "string" ? record.name : "Error";
    const msg = typeof record.message === "string" ? record.message : "";
    const code = typeof record.code === "string" ? ` [${record.code}]` : "";
    header = redactMonitoringSensitiveText(`${name}${code}${msg ? `: ${msg}` : ""}`, 260);
    rawStack = typeof record.stack === "string" ? record.stack : "";
  } else {
    header = redactMonitoringSensitiveText(String(err), 260);
  }

  const frameLines = rawStack
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.startsWith("at "))
    .slice(skipFrames, skipFrames + maxFrames)
    .map((line) => redactMonitoringSensitiveText(line, 180));

  const combined = frameLines.length > 0 ? `${header}\n${frameLines.join("\n")}` : header;
  if (!combined) {
    return null;
  }
  if (combined.length <= maxLength) {
    return combined;
  }
  return `${combined.slice(0, maxLength - 3)}...`;
}

function parsePositiveIntThreadId(raw: string | undefined): number | undefined {
  const trimmed = raw?.trim() ?? "";
  if (!trimmed) {
    return undefined;
  }
  const parsed = Number(trimmed);
  if (!Number.isInteger(parsed) || parsed <= 0) {
    return undefined;
  }
  return parsed;
}

/**
 * Resolves Telegram alert bot configuration using a single-bot-friendly fallback chain:
 * - Bot token: `TELEGRAM_ALERT_BOT_TOKEN` -> `TELEGRAM_BACKUP_BOT_TOKEN`
 * - Chat ID: `TELEGRAM_ALERT_CHAT_ID` -> `TELEGRAM_BACKUP_CHAT_ID`
 * - Topic thread ID: `TELEGRAM_ALERT_THREAD_ID` (never inherits `TELEGRAM_BACKUP_THREAD_ID`
 *   so alert messages do not mix into the DB Backup forum topic when separate topics are used).
 */
export function resolveTelegramAlertConfig(
  env: Record<string, string | undefined> = process.env,
): TelegramConfig | null {
  const botToken =
    env.TELEGRAM_ALERT_BOT_TOKEN?.trim() || env.TELEGRAM_BACKUP_BOT_TOKEN?.trim() || "";
  const chatId = env.TELEGRAM_ALERT_CHAT_ID?.trim() || env.TELEGRAM_BACKUP_CHAT_ID?.trim() || "";

  if (!botToken || !chatId) {
    return null;
  }

  const messageThreadId = parsePositiveIntThreadId(env.TELEGRAM_ALERT_THREAD_ID);
  return {
    botToken,
    chatId,
    ...(messageThreadId !== undefined ? { messageThreadId } : {}),
  };
}

function getAlertEnvironmentLabel(): string {
  const explicitEnv = process.env.ALERT_ENV?.trim();
  if (explicitEnv) {
    return explicitEnv;
  }
  const vercelEnv = process.env.VERCEL_ENV?.trim();
  if (vercelEnv) {
    return vercelEnv;
  }
  if (process.env.GITHUB_ACTIONS === "true") {
    return "production (github-actions)";
  }
  const nodeEnv = process.env.NODE_ENV?.trim();
  return nodeEnv || "development";
}

function shouldSuppressForCooldown(key: string, cooldownMs: number, nowMs: number): boolean {
  const expiresAt = cooldownMap.get(key);
  if (expiresAt !== undefined && expiresAt > nowMs) {
    return true;
  }

  if (cooldownMap.size >= MAX_COOLDOWN_ENTRIES) {
    for (const [entryKey, entryExpiresAt] of cooldownMap.entries()) {
      if (entryExpiresAt <= nowMs) {
        cooldownMap.delete(entryKey);
      }
    }
    if (cooldownMap.size >= MAX_COOLDOWN_ENTRIES) {
      const oldestKey = cooldownMap.keys().next().value;
      if (oldestKey !== undefined) {
        cooldownMap.delete(oldestKey);
      }
    }
  }

  cooldownMap.set(key, nowMs + cooldownMs);
  return false;
}

function escapeTelegramHtml(raw: string): string {
  return raw.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function formatWibTimestamp(date: Date = new Date()): string {
  try {
    const parts = new Intl.DateTimeFormat("id-ID", {
      timeZone: "Asia/Jakarta",
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: false,
    }).formatToParts(date);
    const get = (type: Intl.DateTimeFormatPartTypes) =>
      parts.find((p) => p.type === type)?.value ?? "";
    const formatted = `${get("day")} ${get("month")} ${get("year")}, ${get("hour")}:${get("minute")}:${get("second")} WIB`;
    if (formatted.trim().length > 10) {
      return formatted;
    }
  } catch {
    // Fallback to ISO string if ICU data is unavailable.
  }
  return date.toISOString();
}

export function formatTelegramAlertMessage(event: MonitoringAlertEvent): string {
  const { icon, label } = CATEGORY_HEADER[event.category];
  const envLabel = getAlertEnvironmentLabel();
  const safeTitle = escapeTelegramHtml(redactMonitoringSensitiveText(event.title, 140));

  const lines: string[] = [
    `${icon} <b>LamarIn · ${label}</b>`,
    `<b>${safeTitle}</b>`,
    "",
    `<b>Env:</b> <code>${escapeTelegramHtml(envLabel)}</code>`,
  ];

  if (event.route) {
    lines.push(
      `<b>Route:</b> <code>${escapeTelegramHtml(redactMonitoringSensitiveText(event.route, 180))}</code>`,
    );
  }

  const statusParts: string[] = [];
  if (typeof event.status === "number") {
    statusParts.push(`<code>HTTP ${event.status}</code>`);
  }
  if (event.code) {
    statusParts.push(`<code>${escapeTelegramHtml(event.code)}</code>`);
  }
  if (typeof event.durationMs === "number" && Number.isFinite(event.durationMs)) {
    statusParts.push(`<code>${Math.round(event.durationMs)} ms</code>`);
  }
  if (statusParts.length > 0) {
    lines.push(`<b>Info:</b> ${statusParts.join(" · ")}`);
  }

  if (event.requestId) {
    lines.push(
      `<b>Req ID:</b> <code>${escapeTelegramHtml(redactMonitoringSensitiveText(event.requestId, 64))}</code>`,
    );
  }

  if (event.detail) {
    const safeDetail = redactMonitoringSensitiveText(event.detail, 500);
    if (safeDetail) {
      lines.push("", `<b>Detail:</b>\n${escapeTelegramHtml(safeDetail)}`);
    }
  }

  if (event.stack) {
    const redactedLines = event.stack
      .split(/\r?\n/)
      .map((line) => redactMonitoringSensitiveText(line, 200))
      .filter(Boolean)
      .slice(0, 6);
    if (redactedLines.length > 0) {
      lines.push("", `<b>Stack:</b>\n<pre>${escapeTelegramHtml(redactedLines.join("\n"))}</pre>`);
    }
  }

  lines.push("", `🕒 <code>${escapeTelegramHtml(formatWibTimestamp())}</code>`);
  return lines.join("\n");
}

export async function fetchTelegramWithRetry(
  url: string,
  init: RequestInit,
  botToken: string,
  options: TelegramRequestOptions = {},
): Promise<void> {
  const maxAttempts =
    typeof options.maxAttempts === "number" && options.maxAttempts >= 1
      ? Math.trunc(options.maxAttempts)
      : 3;
  const timeoutMs =
    typeof options.timeoutMs === "number" && options.timeoutMs > 0
      ? Math.trunc(options.timeoutMs)
      : undefined;

  let lastError: Error | null = null;

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    let retryable = true;
    let retryAfterSec = attempt * 3;

    try {
      const requestInit: RequestInit =
        timeoutMs !== undefined && !init.signal
          ? { ...init, signal: AbortSignal.timeout(timeoutMs) }
          : init;
      const response = await fetch(url, requestInit);
      const bodyText = await response.text();
      if (response.ok) {
        return;
      }

      try {
        const parsed = JSON.parse(bodyText) as {
          description?: string;
          parameters?: { retry_after?: number };
        };
        if (typeof parsed.parameters?.retry_after === "number") {
          retryAfterSec = Math.min(30, Math.max(1, parsed.parameters.retry_after));
        }
      } catch {
        // Non-JSON response body
      }

      const safeBody = sanitizeTelegramError(bodyText.slice(0, 400), botToken);
      lastError = new Error(`Telegram API HTTP ${response.status}: ${safeBody}`);
      retryable = response.status === 429 || response.status >= 500;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      lastError = new Error(sanitizeTelegramError(message, botToken));
      retryable = true;
    }

    if (!retryable) {
      throw lastError;
    }

    if (attempt < maxAttempts) {
      await new Promise((res) => setTimeout(res, retryAfterSec * 1000));
    }
  }

  throw lastError ?? new Error("Telegram API request failed");
}

export async function sendTelegramMessage(
  config: TelegramConfig,
  text: string,
  options: TelegramRequestOptions = {},
): Promise<void> {
  const baseUrl = (config.apiBaseUrl ?? "https://api.telegram.org").replace(/\/+$/, "");
  const endpoint = `${baseUrl}/bot${config.botToken}/sendMessage`;

  await fetchTelegramWithRetry(
    endpoint,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chat_id: config.chatId,
        ...(config.messageThreadId !== undefined
          ? { message_thread_id: config.messageThreadId }
          : {}),
        ...(options.parseMode ? { parse_mode: options.parseMode } : {}),
        text: options.parseMode ? text : text.slice(0, 4000),
        disable_web_page_preview: true,
      }),
    },
    config.botToken,
    options,
  );
}

export async function sendTelegramMonitoringAlert(
  event: MonitoringAlertEvent,
  deps: DispatchTelegramAlertDeps = {},
): Promise<boolean> {
  const isTestEnv = Boolean(process.env.VITEST) || process.env.NODE_ENV === "test";
  if (isTestEnv && !deps.allowInTest) {
    return false;
  }

  const config = deps.config !== undefined ? deps.config : resolveTelegramAlertConfig();
  if (!config) {
    return false;
  }

  const nowMs = deps.nowMs ?? Date.now();
  const cooldownMs = event.cooldownMs ?? DEFAULT_COOLDOWN_MS[event.category];
  const cooldownKey = `${event.category}:${event.fingerprint.slice(0, 160)}`;

  if (cooldownMs > 0 && shouldSuppressForCooldown(cooldownKey, cooldownMs, nowMs)) {
    return false;
  }

  const messageText = formatTelegramAlertMessage(event);
  const sender = deps.sendMessage ?? sendTelegramMessage;

  try {
    await sender(config, messageText, {
      maxAttempts: ALERT_MAX_ATTEMPTS,
      timeoutMs: ALERT_REQUEST_TIMEOUT_MS,
      parseMode: "HTML",
    });
    return true;
  } catch {
    return false;
  }
}
