import { afterEach, describe, expect, it, vi } from "vitest";
import {
  formatCompactSafeStack,
  formatTelegramAlertMessage,
  redactMonitoringSensitiveText,
  resetTelegramAlertCooldownsForTests,
  resolveTelegramAlertConfig,
  sendTelegramMonitoringAlert,
} from "../notifications/telegram";

describe("telegram monitoring alerts", () => {
  afterEach(() => {
    resetTelegramAlertCooldownsForTests();
    vi.restoreAllMocks();
  });

  it("resolves single-bot fallback config without inheriting backup topic thread ID", () => {
    expect(resolveTelegramAlertConfig({})).toBeNull();

    expect(
      resolveTelegramAlertConfig({
        TELEGRAM_BACKUP_BOT_TOKEN: "123456:backup-token",
        TELEGRAM_BACKUP_CHAT_ID: "-100999888",
        TELEGRAM_BACKUP_THREAD_ID: "11",
      }),
    ).toEqual({
      botToken: "123456:backup-token",
      chatId: "-100999888",
    });

    expect(
      resolveTelegramAlertConfig({
        TELEGRAM_BACKUP_BOT_TOKEN: "123456:backup-token",
        TELEGRAM_BACKUP_CHAT_ID: "-100999888",
        TELEGRAM_BACKUP_THREAD_ID: "11",
        TELEGRAM_ALERT_THREAD_ID: "42",
      }),
    ).toEqual({
      botToken: "123456:backup-token",
      chatId: "-100999888",
      messageThreadId: 42,
    });

    expect(
      resolveTelegramAlertConfig({
        TELEGRAM_ALERT_BOT_TOKEN: "999:alert-token",
        TELEGRAM_ALERT_CHAT_ID: "-100111222",
        TELEGRAM_BACKUP_BOT_TOKEN: "123456:backup-token",
        TELEGRAM_BACKUP_CHAT_ID: "-100999888",
        TELEGRAM_ALERT_THREAD_ID: "invalid",
      }),
    ).toEqual({
      botToken: "999:alert-token",
      chatId: "-100111222",
    });
  });

  it("redacts API keys, bot tokens, database URLs, and emails", () => {
    const raw =
      "Failed connecting postgres://user:pass@db.example.com:5432/postgres with AIzaSyAbcdefghijklmnopqrstuvwx key=secret123 Bearer jwt.token.here user@example.com 1234567:ABCDEFGHIJKLMNOPQRSTUVWX";
    const redacted = redactMonitoringSensitiveText(raw, 400);

    expect(redacted).not.toContain("pass@db.example.com");
    expect(redacted).not.toContain("AIzaSy");
    expect(redacted).not.toContain("secret123");
    expect(redacted).not.toContain("jwt.token.here");
    expect(redacted).not.toContain("user@example.com");
    expect(redacted).not.toContain("ABCDEFGHIJKLMNOPQRSTUVWX");
    expect(redacted).toContain("[REDACTED_DB_URL]");
    expect(redacted).toContain("[REDACTED_API_KEY]");
    expect(redacted).toContain("[REDACTED_EMAIL]");
    expect(redacted).toContain("[REDACTED_BOT_TOKEN]");
  });

  it("deduplicates repeated alerts inside cooldown window and sends again after expiry", async () => {
    const sendMessage = vi.fn(async () => undefined);
    const config = {
      botToken: "123456:test-token",
      chatId: "-100123456",
      messageThreadId: 77,
    };

    const event = {
      category: "gemini_limit" as const,
      title: "Gemini Key Rate Limited (429 RPM)",
      fingerprint: "429_rate:abcd1234:embed",
      status: 429,
      code: "429_rate",
      detail: "Quota exceeded for user@example.com",
      cooldownMs: 60_000,
    };

    const sentFirst = await sendTelegramMonitoringAlert(event, {
      config,
      sendMessage,
      nowMs: 1_000,
      allowInTest: true,
    });
    const sentSecond = await sendTelegramMonitoringAlert(event, {
      config,
      sendMessage,
      nowMs: 30_000,
      allowInTest: true,
    });
    const sentAfterCooldown = await sendTelegramMonitoringAlert(event, {
      config,
      sendMessage,
      nowMs: 65_000,
      allowInTest: true,
    });

    expect(sentFirst).toBe(true);
    expect(sentSecond).toBe(false);
    expect(sentAfterCooldown).toBe(true);
    expect(sendMessage).toHaveBeenCalledTimes(2);

    const formatted = formatTelegramAlertMessage(event);
    expect(formatted).toContain("<b>LamarIn · GEMINI LIMIT</b>");
    expect(formatted).toContain("<code>HTTP 429</code> · <code>429_rate</code>");
    expect(formatted).toContain("[REDACTED_EMAIL]");
    expect(formatted).toContain("WIB</code>");
  });

  it("never throws when Telegram sender fails", async () => {
    const sendMessage = vi.fn(async () => {
      throw new Error("Network down");
    });

    const ok = await sendTelegramMonitoringAlert(
      {
        category: "api_5xx",
        title: "Endpoint Error 500",
        fingerprint: "500:/api/jobs",
      },
      {
        config: { botToken: "123:abc", chatId: "-100" },
        sendMessage,
        allowInTest: true,
      },
    );

    expect(ok).toBe(false);
  });

  it("extracts compact redacted stack traces and renders them cleanly in Telegram alerts", () => {
    const err = new Error("DB fail at postgres://admin:secret@db.internal:5432/prod");
    err.stack = [
      "Error: DB fail at postgres://admin:secret@db.internal:5432/prod",
      "    at queryJobs (/app/apps/web/src/app/api/jobs/route.ts:42:11)",
      "    at POST (/app/apps/web/src/app/api/jobs/route.ts:12:5)",
    ].join("\n");

    const compact = formatCompactSafeStack(err, { maxFrames: 3 });
    expect(compact).toContain("[REDACTED_DB_URL]");
    expect(compact).toContain("at queryJobs (/app/apps/web/src/app/api/jobs/route.ts:42:11)");
    expect(compact).not.toContain("secret@db.internal");

    const msg = formatTelegramAlertMessage({
      category: "api_5xx",
      title: "Endpoint Error 500 (INTERNAL_ERROR) <script>",
      fingerprint: "500:/api/jobs",
      route: "/api/jobs",
      status: 500,
      code: "INTERNAL_ERROR",
      detail: "A & B <tag>",
      stack: compact ?? undefined,
    });
    expect(msg).toContain("&lt;script&gt;");
    expect(msg).toContain("A &amp; B &lt;tag&gt;");
    expect(msg).toContain("<b>Stack:</b>\n<pre>Error: DB fail at [REDACTED_DB_URL]");
    expect(msg).toContain("at queryJobs");
    expect(formatCompactSafeStack(null)).toBeNull();
  });

  it("formats platform_digest alerts with PLATFORM QUOTA header", () => {
    const digestMsg = formatTelegramAlertMessage({
      category: "platform_digest",
      title: "Ringkasan Kuota Platform Harian",
      fingerprint: "daily-platform-quota-digest",
      detail: "DB Supabase: 120.0/500 MB (24%) | Storage (CV+Misi): 18.5/1024 MB (2%)",
    });
    expect(digestMsg).toContain("<b>LamarIn · PLATFORM QUOTA</b>");
    expect(digestMsg).toContain("Ringkasan Kuota Platform Harian");
    expect(digestMsg).toContain("DB Supabase: 120.0/500 MB (24%)");
  });

  it("labels GitHub Actions alerts as production (github-actions) instead of development", () => {
    const prevVercelEnv = process.env.VERCEL_ENV;
    const prevGithubActions = process.env.GITHUB_ACTIONS;
    const prevAlertEnv = process.env.ALERT_ENV;

    delete process.env.VERCEL_ENV;
    delete process.env.ALERT_ENV;
    process.env.GITHUB_ACTIONS = "true";

    try {
      const msg = formatTelegramAlertMessage({
        category: "platform_digest",
        title: "Test GH Actions Env",
        fingerprint: "test-gh-env",
      });
      expect(msg).toContain("<code>production (github-actions)</code>");
    } finally {
      if (prevVercelEnv === undefined) delete process.env.VERCEL_ENV;
      else process.env.VERCEL_ENV = prevVercelEnv;
      if (prevGithubActions === undefined) delete process.env.GITHUB_ACTIONS;
      else process.env.GITHUB_ACTIONS = prevGithubActions;
      if (prevAlertEnv === undefined) delete process.env.ALERT_ENV;
      else process.env.ALERT_ENV = prevAlertEnv;
    }
  });
});
