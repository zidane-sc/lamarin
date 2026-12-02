import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const mockState = vi.hoisted(() => ({
  returningMock: vi.fn<() => Promise<Array<{ lockToken: string | null }>>>(),
  valuesArgs: [] as Array<Record<string, unknown>>,
  conflictArgs: [] as Array<Record<string, unknown>>,
  deleteWhereMock: vi.fn<() => Promise<unknown[]>>(),
  pgQueryStrings: [] as string[],
  pgCount: 0,
}));

vi.mock("../client", () => {
  const db = {
    insert: vi.fn(() => ({
      values: vi.fn((vals: Record<string, unknown>) => {
        mockState.valuesArgs.push(vals);
        return {
          onConflictDoUpdate: vi.fn((cfg: Record<string, unknown>) => {
            mockState.conflictArgs.push(cfg);
            return {
              returning: mockState.returningMock,
            };
          }),
        };
      }),
    })),
    delete: vi.fn(() => ({
      where: mockState.deleteWhereMock,
    })),
  };

  const pgClient = Object.assign(async (strings: TemplateStringsArray) => {
    mockState.pgQueryStrings.push(strings.join(" ").replace(/\s+/g, " ").trim());
    return Object.assign([], { count: mockState.pgCount });
  }, {});

  return {
    db,
    getPgClient: vi.fn(() => pgClient),
  };
});

import { db, getPgClient } from "../client";
import {
  acquireInFlightLock,
  cleanupExpiredRateLimits,
  consumeRateLimitBucket,
  releaseInFlightLock,
} from "../repositories/rate-limit";

describe("rate-limit repository", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockState.valuesArgs = [];
    mockState.conflictArgs = [];
    mockState.pgQueryStrings = [];
    mockState.pgCount = 0;
    mockState.returningMock.mockResolvedValue([]);
    mockState.deleteWhereMock.mockResolvedValue([]);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe("input validation", () => {
    it("consumeRateLimitBucket rejects empty bucketKey and NaN / 0 / negative / non-integer limits or windows", async () => {
      const invalidCases = [
        { bucketKey: "", limit: 5, windowSeconds: 60 },
        { bucketKey: "   ", limit: 5, windowSeconds: 60 },
        { bucketKey: "rl:test", limit: Number.NaN, windowSeconds: 60 },
        { bucketKey: "rl:test", limit: 0, windowSeconds: 60 },
        { bucketKey: "rl:test", limit: -1, windowSeconds: 60 },
        { bucketKey: "rl:test", limit: 1.5, windowSeconds: 60 },
        { bucketKey: "rl:test", limit: Number.POSITIVE_INFINITY, windowSeconds: 60 },
        { bucketKey: "rl:test", limit: 5, windowSeconds: Number.NaN },
        { bucketKey: "rl:test", limit: 5, windowSeconds: 0 },
        { bucketKey: "rl:test", limit: 5, windowSeconds: -30 },
        { bucketKey: "rl:test", limit: 5, windowSeconds: 12.25 },
        { bucketKey: "rl:test", limit: 5, windowSeconds: Number.NEGATIVE_INFINITY },
      ];

      for (const invalid of invalidCases) {
        await expect(consumeRateLimitBucket(invalid)).rejects.toThrow(
          "Invalid rate limit bucket parameters",
        );
      }
      expect(db.insert).not.toHaveBeenCalled();
    });

    it("acquireInFlightLock rejects empty bucketKey and NaN / 0 / negative / non-integer ttlSeconds", async () => {
      const invalidCases: Array<[string, number]> = [
        ["", 30],
        ["   ", 30],
        ["lock:cv:1", Number.NaN],
        ["lock:cv:1", 0],
        ["lock:cv:1", -10],
        ["lock:cv:1", 0.5],
        ["lock:cv:1", Number.POSITIVE_INFINITY],
      ];

      for (const [bucketKey, ttlSeconds] of invalidCases) {
        await expect(acquireInFlightLock(bucketKey, ttlSeconds)).rejects.toThrow(
          "Invalid in-flight lock parameters",
        );
      }
      expect(db.insert).not.toHaveBeenCalled();
    });
  });

  describe("in-flight lock ownership token", () => {
    it("generates a UUID lockToken, persists it, and returns it when acquired", async () => {
      mockState.returningMock.mockImplementationOnce(async () => {
        const insertedToken = mockState.valuesArgs[0]?.lockToken;
        return [{ lockToken: typeof insertedToken === "string" ? insertedToken : null }];
      });

      const token = await acquireInFlightLock("lock:cv-analyze:user-1", 45);

      expect(token).toMatch(UUID_REGEX);
      expect(mockState.valuesArgs[0]?.lockToken).toBe(token);
      const conflictSet = mockState.conflictArgs[0]?.set as Record<string, unknown> | undefined;
      expect(conflictSet?.lockToken).toBe(token);
    });

    it("returns null when lock is already held by another request", async () => {
      mockState.returningMock.mockResolvedValueOnce([]);

      const token = await acquireInFlightLock("lock:cv-analyze:user-1", 45);

      expect(token).toBeNull();
    });

    it("releaseInFlightLock deletes only when bucketKey and lockToken are non-empty", async () => {
      await releaseInFlightLock("", "550e8400-e29b-41d4-a716-446655440000");
      await releaseInFlightLock("lock:cv-analyze:user-1", "");
      await releaseInFlightLock("lock:cv-analyze:user-1", "   ");
      expect(db.delete).not.toHaveBeenCalled();

      await releaseInFlightLock("lock:cv-analyze:user-1", "550e8400-e29b-41d4-a716-446655440000");
      expect(db.delete).toHaveBeenCalledTimes(1);
      expect(mockState.deleteWhereMock).toHaveBeenCalledTimes(1);
    });
  });

  describe("cleanupExpiredRateLimits", () => {
    it("executes direct DELETE via getPgClient() and returns deleted row count without RETURNING", async () => {
      mockState.pgCount = 7;

      const deletedCount = await cleanupExpiredRateLimits();

      expect(getPgClient).toHaveBeenCalledTimes(1);
      expect(deletedCount).toBe(7);
      expect(mockState.pgQueryStrings[0]).toBe(
        "DELETE FROM public.rate_limit_buckets WHERE expires_at <= now()",
      );
      expect(mockState.pgQueryStrings[0]).not.toMatch(/RETURNING/i);
    });
  });
});
