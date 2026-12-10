import type * as DbModule from "@lamarin/db";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/feedback/route";
import type * as RateLimitModule from "@/lib/rate-limit";

const {
  checkRateLimitMock,
  getAuthSessionContextMock,
  dbInsertMock,
  dbValuesMock,
  dbReturningMock,
} = vi.hoisted(() => ({
  checkRateLimitMock: vi.fn(),
  getAuthSessionContextMock: vi.fn(),
  dbInsertMock: vi.fn(),
  dbValuesMock: vi.fn(),
  dbReturningMock: vi.fn(),
}));

vi.mock("@lamarin/db", async (importOriginal) => {
  const actual = await importOriginal<typeof DbModule>();
  return {
    ...actual,
    db: {
      insert: dbInsertMock,
    },
  };
});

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

const ALLOWED_RATE_LIMIT = {
  allowed: true,
  limit: 40,
  remaining: 39,
  resetAt: new Date("2026-12-03T12:15:00.000Z"),
  retryAfterSeconds: 0,
  headers: {
    "X-RateLimit-Limit": "40",
    "X-RateLimit-Remaining": "39",
    "X-RateLimit-Reset": "1796300100",
  },
};

function buildFeedbackRequest(body: unknown, headers: Record<string, string> = {}): Request {
  return new Request("https://app.lamarin.id/api/feedback", {
    method: "POST",
    headers: {
      origin: "https://app.lamarin.id",
      "content-type": "application/json",
      "x-real-ip": "203.0.113.25",
      ...headers,
    },
    body: JSON.stringify(body),
  });
}

describe("POST /api/feedback", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://app.lamarin.id");
    vi.stubEnv("RATE_LIMIT_SALT", "test-feedback-rate-limit-salt");

    checkRateLimitMock.mockResolvedValue({ ...ALLOWED_RATE_LIMIT });
    getAuthSessionContextMock.mockResolvedValue(null);

    dbReturningMock.mockResolvedValue([
      {
        id: "7a7b3d86-2f5a-4d7c-9981-63480b9a9999",
        createdAt: new Date("2026-12-03T12:00:00.000Z"),
      },
    ]);
    dbValuesMock.mockReturnValue({
      returning: dbReturningMock,
    });
    dbInsertMock.mockReturnValue({
      values: dbValuesMock,
    });
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("rejects cross-origin requests with 403 INVALID_ORIGIN", async () => {
    const req = buildFeedbackRequest(
      {
        visitorRole: "mahasiswa",
        ratingUsability: 5,
        ratingUi: 5,
        ratingBusinessValue: 5,
      },
      { origin: "https://evil.example.com" },
    );

    const res = await POST(req);
    const json = (await res.json()) as { error: { code: string } };

    expect(res.status).toBe(403);
    expect(json.error.code).toBe("INVALID_ORIGIN");
    expect(checkRateLimitMock).not.toHaveBeenCalled();
    expect(dbInsertMock).not.toHaveBeenCalled();
  });

  it("rejects invalid ratings (0 or 6) with 400 VALIDATION_ERROR", async () => {
    const zeroRes = await POST(
      buildFeedbackRequest({
        visitorRole: "mahasiswa",
        ratingUsability: 0,
        ratingUi: 4,
        ratingBusinessValue: 5,
      }),
    );
    const zeroJson = (await zeroRes.json()) as { error: { code: string } };
    expect(zeroRes.status).toBe(400);
    expect(zeroJson.error.code).toBe("VALIDATION_ERROR");

    const sixRes = await POST(
      buildFeedbackRequest({
        visitorRole: "dosen",
        ratingUsability: 5,
        ratingUi: 6,
        ratingBusinessValue: 4,
      }),
    );
    const sixJson = (await sixRes.json()) as { error: { code: string } };
    expect(sixRes.status).toBe(400);
    expect(sixJson.error.code).toBe("VALIDATION_ERROR");
    expect(dbInsertMock).not.toHaveBeenCalled();
  });

  it("rejects extra unknown fields with 400 VALIDATION_ERROR via strict schema", async () => {
    const res = await POST(
      buildFeedbackRequest({
        visitorRole: "recruiter",
        ratingUsability: 4,
        ratingUi: 5,
        ratingBusinessValue: 5,
        extraField: "unexpected",
      }),
    );
    const json = (await res.json()) as { error: { code: string } };

    expect(res.status).toBe(400);
    expect(json.error.code).toBe("VALIDATION_ERROR");
    expect(dbInsertMock).not.toHaveBeenCalled();
  });

  it("enforces guest IP rate limit (40 / 15 min) and authenticated user rate limit (5 / 15 min)", async () => {
    checkRateLimitMock.mockResolvedValueOnce({
      allowed: false,
      limit: 40,
      remaining: 0,
      resetAt: new Date("2026-12-03T12:15:00.000Z"),
      retryAfterSeconds: 840,
      headers: {
        "X-RateLimit-Limit": "40",
        "X-RateLimit-Remaining": "0",
        "X-RateLimit-Reset": "1796300100",
        "Retry-After": "840",
      },
    });

    const res = await POST(
      buildFeedbackRequest({
        visitorRole: "umum",
        ratingUsability: 5,
        ratingUi: 5,
        ratingBusinessValue: 4,
      }),
    );
    const json = (await res.json()) as { error: { code: string } };

    expect(res.status).toBe(429);
    expect(json.error.code).toBe("RATE_LIMITED");
    expect(res.headers.get("Retry-After")).toBe("840");
    expect(res.headers.get("X-RateLimit-Limit")).toBe("40");
    expect(checkRateLimitMock).toHaveBeenCalledWith(
      expect.objectContaining({
        limit: 40,
        windowSeconds: 900,
        bucketKey: expect.stringMatching(/^api:feedback:ip:[0-9a-f]{64}$/),
      }),
    );
    expect(dbInsertMock).not.toHaveBeenCalled();

    getAuthSessionContextMock.mockResolvedValueOnce({
      userId: "user-rl-uuid",
      email: "user@kampus.ac.id",
      emailConfirmedAt: "2026-12-01T00:00:00.000Z",
      isVerified: true,
      role: "user",
      fullName: "User Kampus",
      avatarUrl: null,
    });
    checkRateLimitMock.mockResolvedValueOnce({
      allowed: false,
      limit: 5,
      remaining: 0,
      resetAt: new Date("2026-12-03T12:15:00.000Z"),
      retryAfterSeconds: 840,
      headers: {
        "X-RateLimit-Limit": "5",
        "X-RateLimit-Remaining": "0",
        "X-RateLimit-Reset": "1796300100",
        "Retry-After": "840",
      },
    });

    const authRlRes = await POST(
      buildFeedbackRequest({
        visitorRole: "mahasiswa",
        ratingUsability: 5,
        ratingUi: 5,
        ratingBusinessValue: 5,
      }),
    );
    expect(authRlRes.status).toBe(429);
    expect(checkRateLimitMock).toHaveBeenLastCalledWith(
      expect.objectContaining({
        limit: 5,
        windowSeconds: 900,
        bucketKey: "api:feedback:user:user-rl-uuid",
      }),
    );
  });

  it("accepts valid guest feedback and returns 201 with id, createdAt, and rate-limit headers", async () => {
    const res = await POST(
      buildFeedbackRequest({
        visitorRole: "fresh_grad",
        ratingUsability: 5,
        ratingUi: 4,
        ratingBusinessValue: 5,
        comment: "  Alur cek CV mudah dipahami dan tidak bertele-tele.  ",
      }),
    );
    const json = (await res.json()) as {
      data: { id: string; createdAt: string };
    };

    expect(res.status).toBe(201);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(json.data.id).toBe("7a7b3d86-2f5a-4d7c-9981-63480b9a9999");
    expect(json.data.createdAt).toBe("2026-12-03T12:00:00.000Z");
    expect(res.headers.get("X-RateLimit-Limit")).toBe("40");
    expect(res.headers.get("X-RateLimit-Remaining")).toBe("39");

    expect(dbInsertMock).toHaveBeenCalledTimes(1);
    expect(dbValuesMock).toHaveBeenCalledWith({
      userId: null,
      visitorName: "Pengunjung Anonim",
      visitorRole: "Fresh Graduate",
      ratingUsability: 5,
      ratingUi: 4,
      ratingBusinessValue: 5,
      comment: "Alur cek CV mudah dipahami dan tidak bertele-tele.",
    });
  });

  it("attaches userId when authenticated and never blocks guest feedback if auth check throws", async () => {
    getAuthSessionContextMock.mockResolvedValueOnce({
      userId: "user-123-uuid",
      email: "nadya@kampus.ac.id",
      emailConfirmedAt: "2026-12-01T00:00:00.000Z",
      isVerified: true,
      role: "user",
      fullName: "Nadya Putri",
      avatarUrl: null,
    });

    const authRes = await POST(
      buildFeedbackRequest({
        visitorName: "  Nadya Putri  ",
        visitorRole: "mahasiswa",
        ratingUsability: 5,
        ratingUi: 5,
        ratingBusinessValue: 5,
      }),
    );

    expect(authRes.status).toBe(201);
    expect(dbValuesMock).toHaveBeenLastCalledWith({
      userId: "user-123-uuid",
      visitorName: "Nadya Putri",
      visitorRole: "Mahasiswa",
      ratingUsability: 5,
      ratingUi: 5,
      ratingBusinessValue: 5,
      comment: null,
    });

    getAuthSessionContextMock.mockRejectedValueOnce(new Error("supabase transient error"));
    const guestFallbackRes = await POST(
      buildFeedbackRequest({
        visitorRole: "dosen",
        ratingUsability: 4,
        ratingUi: 4,
        ratingBusinessValue: 5,
      }),
    );

    expect(guestFallbackRes.status).toBe(201);
    expect(dbValuesMock).toHaveBeenLastCalledWith({
      userId: null,
      visitorName: "Pengunjung Anonim",
      visitorRole: "Dosen / Penguji",
      ratingUsability: 4,
      ratingUi: 4,
      ratingBusinessValue: 5,
      comment: null,
    });
  });

  it("accepts general job seeker / professional visitorRole", async () => {
    const res = await POST(
      buildFeedbackRequest({
        visitorRole: "profesional",
        ratingUsability: 5,
        ratingUi: 5,
        ratingBusinessValue: 5,
      }),
    );

    expect(res.status).toBe(201);
    expect(dbValuesMock).toHaveBeenLastCalledWith({
      userId: null,
      visitorName: "Pengunjung Anonim",
      visitorRole: "Pencari Kerja / Profesional",
      ratingUsability: 5,
      ratingUi: 5,
      ratingBusinessValue: 5,
      comment: null,
    });
  });
});
