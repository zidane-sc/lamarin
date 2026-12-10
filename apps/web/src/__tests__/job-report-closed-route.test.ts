import type * as DbModule from "@lamarin/db";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as reportClosedJob } from "@/app/api/jobs/[id]/report-closed/route";
import type * as RateLimitModule from "@/lib/rate-limit";

const {
  revalidateTagMock,
  checkRateLimitMock,
  getAuthSessionContextMock,
  submitJobClosureReportMock,
} = vi.hoisted(() => ({
  revalidateTagMock: vi.fn(),
  checkRateLimitMock: vi.fn(),
  getAuthSessionContextMock: vi.fn(),
  submitJobClosureReportMock: vi.fn(),
}));

vi.mock("next/cache", () => ({
  revalidateTag: revalidateTagMock,
}));

vi.mock("@/lib/auth", () => ({
  getAuthSessionContext: getAuthSessionContextMock,
}));

vi.mock("@/lib/rate-limit", async (importOriginal) => {
  const actual = await importOriginal<typeof RateLimitModule>();
  return {
    ...actual,
    checkRateLimit: checkRateLimitMock,
  };
});

vi.mock("@lamarin/db", async (importOriginal) => {
  const actual = await importOriginal<typeof DbModule>();
  return {
    ...actual,
    submitJobClosureReport: submitJobClosureReportMock,
  };
});

const SAMPLE_JOB_ID = "11111111-1111-4111-8111-111111111111";

function makeRequest(body: unknown, origin = "https://lamarin.id"): Request {
  return new Request(`https://lamarin.id/api/jobs/${SAMPLE_JOB_ID}/report-closed`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      origin,
      host: "lamarin.id",
      "x-forwarded-for": "203.0.113.10",
    },
    body: JSON.stringify(body),
  });
}

describe("POST /api/jobs/[id]/report-closed", () => {
  const originalIpSalt = process.env.RATE_LIMIT_IP_SALT;

  beforeEach(() => {
    process.env.RATE_LIMIT_IP_SALT = "test-salt-for-report-closed-route";
    vi.clearAllMocks();
    checkRateLimitMock.mockResolvedValue({
      allowed: true,
      remaining: 9,
      limit: 10,
      resetAt: new Date(Date.now() + 900_000),
      retryAfterSeconds: 0,
      headers: {},
    });
    getAuthSessionContextMock.mockResolvedValue(null);
  });

  afterEach(() => {
    if (originalIpSalt === undefined) {
      delete process.env.RATE_LIMIT_IP_SALT;
    } else {
      process.env.RATE_LIMIT_IP_SALT = originalIpSalt;
    }
  });

  it("rejects cross-origin requests with 403", async () => {
    const res = await reportClosedJob(
      makeRequest({ reason: "closed_on_portal" }, "https://evil.com"),
      {
        params: Promise.resolve({ id: SAMPLE_JOB_ID }),
      },
    );
    expect(res.status).toBe(403);
  });

  it("rejects invalid job UUID with 400", async () => {
    const res = await reportClosedJob(makeRequest({ reason: "closed_on_portal" }), {
      params: Promise.resolve({ id: "bad-id" }),
    });
    expect(res.status).toBe(400);
    expect(submitJobClosureReportMock).not.toHaveBeenCalled();
  });

  it("returns 429 when IP rate limit is exceeded", async () => {
    checkRateLimitMock.mockResolvedValue({
      allowed: false,
      remaining: 0,
      limit: 10,
      resetAt: new Date(Date.now() + 300_000),
      retryAfterSeconds: 300,
      headers: {},
    });

    const res = await reportClosedJob(makeRequest({ reason: "closed_on_portal" }), {
      params: Promise.resolve({ id: SAMPLE_JOB_ID }),
    });
    expect(res.status).toBe(429);
  });

  it("returns 404 when job does not exist", async () => {
    submitJobClosureReportMock.mockResolvedValue({
      jobFound: false,
      jobStatus: null,
      alreadyReported: false,
      reportCount: 0,
      autoArchived: false,
    });

    const res = await reportClosedJob(makeRequest({ reason: "closed_on_portal" }), {
      params: Promise.resolve({ id: SAMPLE_JOB_ID }),
    });
    expect(res.status).toBe(404);
  });

  it("records report for guest and revalidates catalog cache when threshold auto-archives job", async () => {
    submitJobClosureReportMock.mockResolvedValue({
      jobFound: true,
      jobStatus: "archived",
      alreadyReported: false,
      reportCount: 3,
      autoArchived: true,
    });

    const res = await reportClosedJob(
      makeRequest({ reason: "broken_link", note: "404 on portal" }),
      {
        params: Promise.resolve({ id: SAMPLE_JOB_ID }),
      },
    );
    expect(res.status).toBe(201);
    const json = (await res.json()) as {
      data: { autoArchived: boolean; reportCount: number; jobStatus: string };
    };
    expect(json.data).toEqual({
      reported: true,
      alreadyReported: false,
      reportCount: 3,
      autoArchived: true,
      jobStatus: "archived",
    });
    expect(revalidateTagMock).toHaveBeenCalledWith("jobs-catalog", { expire: 0 });
    expect(revalidateTagMock).toHaveBeenCalledWith("portal-status", { expire: 0 });
  });

  it("uses authenticated user fingerprint and returns 200 on duplicate report without revalidating", async () => {
    getAuthSessionContextMock.mockResolvedValue({
      userId: "22222222-2222-4222-8222-222222222222",
      isVerified: true,
    });
    submitJobClosureReportMock.mockResolvedValue({
      jobFound: true,
      jobStatus: "active",
      alreadyReported: true,
      reportCount: 1,
      autoArchived: false,
    });

    const res = await reportClosedJob(makeRequest({ reason: "closed_on_portal" }), {
      params: Promise.resolve({ id: SAMPLE_JOB_ID }),
    });
    expect(res.status).toBe(200);
    expect(submitJobClosureReportMock).toHaveBeenCalledWith(
      expect.objectContaining({
        reporterUserId: "22222222-2222-4222-8222-222222222222",
        reporterFingerprint: "user:22222222-2222-4222-8222-222222222222",
      }),
    );
    expect(revalidateTagMock).not.toHaveBeenCalled();
  });
});
