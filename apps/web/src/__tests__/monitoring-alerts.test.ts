import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { checkRateLimitMock, notifyTelegramAlertMock } = vi.hoisted(() => ({
  checkRateLimitMock: vi.fn(),
  notifyTelegramAlertMock: vi.fn(),
}));

vi.mock("@/lib/rate-limit", () => ({
  checkRateLimit: checkRateLimitMock,
  rateLimitExceededResponse: (
    result: { limit: number; remaining: number; retryAfterSeconds: number },
    message: string,
    requestId?: string,
  ) =>
    Response.json(
      {
        error: {
          code: "RATE_LIMITED",
          message,
          requestId: requestId ?? "req-rl",
        },
      },
      {
        status: 429,
        headers: {
          "Retry-After": String(result.retryAfterSeconds),
        },
      },
    ),
}));

vi.mock("@/lib/monitoring/telegram-alert", async () => {
  const actual = await vi.importActual<typeof import("@/lib/monitoring/telegram-alert")>(
    "@/lib/monitoring/telegram-alert",
  );
  return {
    ...actual,
    notifyTelegramAlert: notifyTelegramAlertMock,
  };
});

import { POST as postClientError } from "@/app/api/monitoring/client-error/route";
import { apiError, apiSuccess, ServerTiming } from "@/lib/http/response";
import { resetTelegramAlertCooldownsForTests } from "@/lib/monitoring/telegram-alert";

describe("monitoring alerts", () => {
  beforeEach(() => {
    vi.stubEnv("NODE_ENV", "test");
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://lamarin.id");
    checkRateLimitMock.mockReset();
    notifyTelegramAlertMock.mockReset();
    resetTelegramAlertCooldownsForTests();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("dispatches api_5xx alert from apiError for 5xx statuses with redacted cause stack and without leaking stack in HTTP JSON", async () => {
    const causeErr = new Error("Failed on postgres://user:pass@db.example.com:5432/postgres");
    const res = apiError({
      code: "INTERNAL_ERROR",
      status: 503,
      message: "Koneksi basis data tidak tersedia.",
      requestId: "req-503",
      route: "/api/health",
      cause: causeErr,
    });

    expect(res.status).toBe(503);
    const body = await res.json();
    expect(body.error.code).toBe("INTERNAL_ERROR");
    expect(JSON.stringify(body)).not.toContain("pass@db.example.com");
    expect(JSON.stringify(body)).not.toContain("stack");
    expect(notifyTelegramAlertMock).toHaveBeenCalledTimes(1);
    expect(notifyTelegramAlertMock.mock.calls[0]?.[0]).toMatchObject({
      category: "api_5xx",
      status: 503,
      code: "INTERNAL_ERROR",
      route: "/api/health",
      requestId: "req-503",
    });
    const alertStack = notifyTelegramAlertMock.mock.calls[0]?.[0]?.stack ?? "";
    expect(alertStack).toContain("[REDACTED_DB_URL]");
    expect(alertStack).not.toContain("pass@db.example.com");

    const resWithoutCause = apiError({
      code: "INTERNAL_ERROR",
      status: 500,
      message: "Error internal.",
      requestId: "req-500-nocause",
      route: "/api/test",
    });
    expect(resWithoutCause.status).toBe(500);
    const fallbackStack = notifyTelegramAlertMock.mock.calls[1]?.[0]?.stack ?? "";
    expect(fallbackStack).toContain("monitoring-alerts.test.ts");
  });

  it("does not dispatch api_5xx alert for 4xx responses", () => {
    const res = apiError({
      code: "VALIDATION_ERROR",
      status: 400,
      message: "Invalid input",
      requestId: "req-400",
    });

    expect(res.status).toBe(400);
    expect(notifyTelegramAlertMock).not.toHaveBeenCalled();
  });

  it("dispatches high_latency alert based on regular (4000ms) vs AI (12000ms) thresholds", () => {
    const fastTiming = new ServerTiming();
    fastTiming.record("db_query", 250);
    apiSuccess({ ok: true }, { timing: fastTiming, route: "/api/jobs" });
    expect(notifyTelegramAlertMock).not.toHaveBeenCalled();

    const aiNormalTiming = new ServerTiming();
    aiNormalTiming.record("ai_cv_review", 6_500);
    apiSuccess({ ok: true }, { timing: aiNormalTiming, route: "/api/cv/analyze" });
    expect(notifyTelegramAlertMock).not.toHaveBeenCalled();

    const slowRegularTiming = new ServerTiming();
    slowRegularTiming.record("db_jobs", 4_300);
    apiSuccess(
      { ok: true },
      { timing: slowRegularTiming, route: "/api/jobs", requestId: "req-slow" },
    );
    expect(notifyTelegramAlertMock).toHaveBeenCalledTimes(1);
    expect(notifyTelegramAlertMock.mock.calls[0]?.[0]).toMatchObject({
      category: "high_latency",
      route: "/api/jobs",
      requestId: "req-slow",
    });

    const slowAiTiming = new ServerTiming();
    slowAiTiming.record("ai_deep_review", 12_500);
    apiSuccess({ ok: true }, { timing: slowAiTiming, route: "/api/matches/1/deep-review" });
    expect(notifyTelegramAlertMock).toHaveBeenCalledTimes(2);
  });

  it("accepts valid same-origin client error report and enforces origin + rate limit", async () => {
    checkRateLimitMock.mockResolvedValue({
      allowed: true,
      limit: 10,
      remaining: 9,
      retryAfterSeconds: 0,
      resetAt: new Date(Date.now() + 300_000),
      headers: {},
    });

    const badOriginRes = await postClientError(
      new Request("https://lamarin.id/api/monitoring/client-error", {
        method: "POST",
        headers: {
          origin: "https://evil.example.com",
          "content-type": "application/json",
        },
        body: JSON.stringify({
          boundary: "route",
          pathname: "/jobs",
          message: "Boom",
        }),
      }),
    );
    expect(badOriginRes.status).toBe(403);

    const validRes = await postClientError(
      new Request("https://lamarin.id/api/monitoring/client-error", {
        method: "POST",
        headers: {
          origin: "https://lamarin.id",
          "content-type": "application/json",
        },
        body: JSON.stringify({
          boundary: "global",
          pathname: "/cv?tab=overview",
          digest: "NEXT_DIGEST_123",
          message: "Cannot read properties of undefined",
        }),
      }),
    );

    expect(validRes.status).toBe(202);
    expect(notifyTelegramAlertMock).toHaveBeenCalledWith(
      expect.objectContaining({
        category: "client_crash",
        route: "/cv",
      }),
    );

    checkRateLimitMock.mockResolvedValue({
      allowed: false,
      limit: 10,
      remaining: 0,
      retryAfterSeconds: 120,
      resetAt: new Date(Date.now() + 120_000),
      headers: {},
    });

    const rateLimitedRes = await postClientError(
      new Request("https://lamarin.id/api/monitoring/client-error", {
        method: "POST",
        headers: {
          origin: "https://lamarin.id",
          "content-type": "application/json",
        },
        body: JSON.stringify({
          boundary: "route",
          pathname: "/jobs",
          message: "Repeated crash",
        }),
      }),
    );
    expect(rateLimitedRes.status).toBe(429);
  });
});
