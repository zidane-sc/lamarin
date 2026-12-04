import { createHmac } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/internal/revalidate/route";
import type * as RateLimitModule from "@/lib/rate-limit";

const { revalidateTagMock, checkRateLimitMock, acquireInFlightLockMock } = vi.hoisted(() => ({
  revalidateTagMock: vi.fn(),
  checkRateLimitMock: vi.fn(),
  acquireInFlightLockMock: vi.fn(),
}));

vi.mock("next/cache", () => ({
  revalidateTag: revalidateTagMock,
}));

vi.mock("@/lib/rate-limit", async (importOriginal) => {
  const actual = await importOriginal<typeof RateLimitModule>();
  return {
    ...actual,
    checkRateLimit: checkRateLimitMock,
    acquireInFlightLock: acquireInFlightLockMock,
  };
});

const ALLOWED_RATE_LIMIT_RESULT = {
  allowed: true,
  limit: 30,
  remaining: 29,
  resetAt: new Date("2026-12-03T12:01:00.000Z"),
  retryAfterSeconds: 0,
  headers: {
    "X-RateLimit-Limit": "30",
    "X-RateLimit-Remaining": "29",
    "X-RateLimit-Reset": "1796299260",
  },
};

describe("POST /api/internal/revalidate", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    checkRateLimitMock.mockResolvedValue({ ...ALLOWED_RATE_LIMIT_RESULT });
    acquireInFlightLockMock.mockResolvedValue("replay-token-1");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("fails closed with 503 when REVALIDATE_WEBHOOK_SECRET is missing or whitespace-only", async () => {
    vi.stubEnv("REVALIDATE_WEBHOOK_SECRET", "");
    const missingRes = await POST(
      new Request("https://app.lamarin.id/api/internal/revalidate", { method: "POST" }),
    );
    expect(missingRes.status).toBe(503);

    vi.stubEnv("REVALIDATE_WEBHOOK_SECRET", "   \t\n  ");
    const blankRes = await POST(
      new Request("https://app.lamarin.id/api/internal/revalidate", { method: "POST" }),
    );
    expect(blankRes.status).toBe(503);
    expect(checkRateLimitMock).not.toHaveBeenCalled();
  });

  it("enforces IP rate limiting of 30 requests per 60s and returns 429 when exceeded", async () => {
    vi.stubEnv("REVALIDATE_WEBHOOK_SECRET", "super-secret-webhook-key");
    vi.stubEnv("RATE_LIMIT_SALT", "test-rate-limit-salt");
    checkRateLimitMock.mockResolvedValue({
      allowed: false,
      limit: 30,
      remaining: 0,
      resetAt: new Date("2026-12-03T12:01:00.000Z"),
      retryAfterSeconds: 42,
      headers: {
        "X-RateLimit-Limit": "30",
        "X-RateLimit-Remaining": "0",
        "X-RateLimit-Reset": "1796299260",
        "Retry-After": "42",
      },
    });

    const res = await POST(
      new Request("https://app.lamarin.id/api/internal/revalidate", {
        method: "POST",
        headers: { "x-real-ip": "203.0.113.10" },
      }),
    );

    expect(res.status).toBe(429);
    expect(res.headers.get("Retry-After")).toBe("42");
    expect(checkRateLimitMock).toHaveBeenCalledWith(
      expect.objectContaining({
        limit: 30,
        windowSeconds: 60,
      }),
    );
  });

  it("fails closed with 503 if the rate limiter backend throws", async () => {
    vi.stubEnv("REVALIDATE_WEBHOOK_SECRET", "super-secret-webhook-key");
    vi.stubEnv("RATE_LIMIT_SALT", "test-rate-limit-salt");
    checkRateLimitMock.mockRejectedValue(new Error("db unavailable"));

    const res = await POST(
      new Request("https://app.lamarin.id/api/internal/revalidate", { method: "POST" }),
    );
    expect(res.status).toBe(503);
  });

  it("rejects invalid HMAC signatures with 403", async () => {
    vi.stubEnv("REVALIDATE_WEBHOOK_SECRET", "super-secret-webhook-key");
    vi.stubEnv("RATE_LIMIT_SALT", "test-rate-limit-salt");

    const nowSec = String(Math.floor(Date.now() / 1000));
    const res = await POST(
      new Request("https://app.lamarin.id/api/internal/revalidate", {
        method: "POST",
        headers: {
          "x-lamarin-timestamp": nowSec,
          "x-lamarin-signature": "deadbeef",
        },
        body: JSON.stringify({ tags: ["jobs-catalog"] }),
      }),
    );

    expect(res.status).toBe(403);
    expect(revalidateTagMock).not.toHaveBeenCalled();
  });

  it("revalidates requested tags using trimmed secret and returns rate-limit headers", async () => {
    const rawSecret = "super-secret-webhook-key";
    vi.stubEnv("REVALIDATE_WEBHOOK_SECRET", `  ${rawSecret}\n`);
    vi.stubEnv("RATE_LIMIT_SALT", "test-rate-limit-salt");

    const body = JSON.stringify({ tags: ["jobs-catalog"] });
    const nowSec = String(Math.floor(Date.now() / 1000));
    const signature = createHmac("sha256", rawSecret)
      .update(nowSec)
      .update(".")
      .update(body)
      .digest("hex");

    const res = await POST(
      new Request("https://app.lamarin.id/api/internal/revalidate", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-lamarin-timestamp": nowSec,
          "x-lamarin-signature": signature,
        },
        body,
      }),
    );

    expect(res.status).toBe(200);
    expect(res.headers.get("X-RateLimit-Limit")).toBe("30");
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(checkRateLimitMock).toHaveBeenCalledWith(
      expect.objectContaining({
        bucketKey: "api:internal:revalidate:verified",
        limit: 30,
        windowSeconds: 60,
      }),
    );
    expect(acquireInFlightLockMock).toHaveBeenCalledWith(
      expect.stringMatching(/^webhook:revalidate:replay:[0-9a-f]{64}$/),
      605,
    );
    expect(revalidateTagMock).toHaveBeenCalledTimes(1);
    expect(revalidateTagMock).toHaveBeenCalledWith("jobs-catalog", { expire: 0 });
  });

  it("isolates invalid-signature floods from the verified webhook rate-limit bucket", async () => {
    const rawSecret = "super-secret-webhook-key";
    vi.stubEnv("REVALIDATE_WEBHOOK_SECRET", rawSecret);
    vi.stubEnv("RATE_LIMIT_SALT", "test-rate-limit-salt");
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("VERCEL", "");
    vi.stubEnv("TRUST_PROXY_HEADERS", "");

    const badRes = await POST(
      new Request("https://app.lamarin.id/api/internal/revalidate", {
        method: "POST",
        headers: {
          "x-lamarin-timestamp": String(Math.floor(Date.now() / 1000)),
          "x-lamarin-signature": "deadbeef",
        },
        body: JSON.stringify({ tags: ["jobs-catalog"] }),
      }),
    );
    expect(badRes.status).toBe(403);
    expect(checkRateLimitMock).toHaveBeenLastCalledWith(
      expect.objectContaining({
        bucketKey: expect.stringMatching(/^api:internal:revalidate:invalid:ip:[0-9a-f]{64}$/),
      }),
    );

    const body = JSON.stringify({ tags: ["portal-status"] });
    const nowSec = String(Math.floor(Date.now() / 1000));
    const sig = createHmac("sha256", rawSecret)
      .update(nowSec)
      .update(".")
      .update(body)
      .digest("hex");
    const validRes = await POST(
      new Request("https://app.lamarin.id/api/internal/revalidate", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-lamarin-timestamp": nowSec,
          "x-lamarin-signature": sig,
        },
        body,
      }),
    );
    expect(validRes.status).toBe(200);
    expect(checkRateLimitMock).toHaveBeenLastCalledWith(
      expect.objectContaining({
        bucketKey: "api:internal:revalidate:verified",
      }),
    );
  });

  it("rejects replayed HMAC webhook requests with 403 and skips revalidateTag", async () => {
    const rawSecret = "super-secret-webhook-key";
    vi.stubEnv("REVALIDATE_WEBHOOK_SECRET", rawSecret);
    vi.stubEnv("RATE_LIMIT_SALT", "test-rate-limit-salt");
    acquireInFlightLockMock.mockResolvedValueOnce(null);

    const body = JSON.stringify({ tags: ["jobs-catalog"] });
    const nowSec = String(Math.floor(Date.now() / 1000));
    const signature = createHmac("sha256", rawSecret)
      .update(nowSec)
      .update(".")
      .update(body)
      .digest("hex");

    const res = await POST(
      new Request("https://app.lamarin.id/api/internal/revalidate", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-lamarin-timestamp": nowSec,
          "x-lamarin-signature": signature,
        },
        body,
      }),
    );

    expect(res.status).toBe(403);
    expect(revalidateTagMock).not.toHaveBeenCalled();
  });

  it("fails closed with 503 if replay deduplication backend throws", async () => {
    const rawSecret = "super-secret-webhook-key";
    vi.stubEnv("REVALIDATE_WEBHOOK_SECRET", rawSecret);
    vi.stubEnv("RATE_LIMIT_SALT", "test-rate-limit-salt");
    acquireInFlightLockMock.mockRejectedValueOnce(new Error("db error"));

    const body = JSON.stringify({ tags: ["portal-status"] });
    const nowSec = String(Math.floor(Date.now() / 1000));
    const signature = createHmac("sha256", rawSecret)
      .update(nowSec)
      .update(".")
      .update(body)
      .digest("hex");

    const res = await POST(
      new Request("https://app.lamarin.id/api/internal/revalidate", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-lamarin-timestamp": nowSec,
          "x-lamarin-signature": signature,
        },
        body,
      }),
    );

    expect(res.status).toBe(503);
    expect(revalidateTagMock).not.toHaveBeenCalled();
  });
});
