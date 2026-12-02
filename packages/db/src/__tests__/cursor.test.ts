import { describe, expect, it } from "vitest";
import {
  decodeCursor,
  decodeCursorOrThrow,
  encodeCursor,
  InvalidCursorError,
  jobsKeysetCursorSchema,
  scrapeRunsCursorSchema,
  trackerCursorSchema,
} from "../pagination/cursor";

const SAMPLE_UUID = "550e8400-e29b-41d4-a716-446655440000";
const SAMPLE_ISO = "2026-12-03T02:00:00.000Z";

describe("cursor pagination helpers", () => {
  it("encodes and decodes jobsKeysetCursorSchema (featured_recent)", () => {
    const payload = {
      sort: "featured_recent" as const,
      isFeatured: true,
      lastSeenAt: SAMPLE_ISO,
      id: SAMPLE_UUID,
    };
    const token = encodeCursor(payload, jobsKeysetCursorSchema);
    expect(token).toMatch(/^[A-Za-z0-9_-]+$/);

    const decoded = decodeCursor(token, jobsKeysetCursorSchema);
    expect(decoded).toEqual(payload);
  });

  it("encodes and decodes jobsKeysetCursorSchema (salary_desc and match_desc)", () => {
    const salaryCursor = {
      sort: "salary_desc" as const,
      salaryRank: 8_500_000,
      lastSeenAt: SAMPLE_ISO,
      id: SAMPLE_UUID,
    };
    expect(
      decodeCursor(encodeCursor(salaryCursor, jobsKeysetCursorSchema), jobsKeysetCursorSchema),
    ).toEqual(salaryCursor);

    const matchCursor = {
      sort: "match_desc" as const,
      overallScore: 91,
      id: SAMPLE_UUID,
    };
    expect(
      decodeCursor(encodeCursor(matchCursor, jobsKeysetCursorSchema), jobsKeysetCursorSchema),
    ).toEqual(matchCursor);
  });

  it("encodes and decodes scrapeRunsCursorSchema and trackerCursorSchema", () => {
    const scrapePayload = { startedAt: SAMPLE_ISO, id: SAMPLE_UUID };
    const scrapeToken = encodeCursor(scrapePayload, scrapeRunsCursorSchema);
    expect(decodeCursor(scrapeToken, scrapeRunsCursorSchema)).toEqual(scrapePayload);

    const trackerPayload = { updatedAt: SAMPLE_ISO, id: SAMPLE_UUID };
    const trackerToken = encodeCursor(trackerPayload, trackerCursorSchema);
    expect(decodeCursor(trackerToken, trackerCursorSchema)).toEqual(trackerPayload);
  });

  it("rejects tampered, malformed, oversized, and non-canonical cursors", () => {
    const validToken = encodeCursor(
      {
        sort: "featured_recent",
        isFeatured: false,
        lastSeenAt: SAMPLE_ISO,
        id: SAMPLE_UUID,
      },
      jobsKeysetCursorSchema,
    );

    expect(decodeCursor("", jobsKeysetCursorSchema)).toBeNull();
    expect(decodeCursor("   ", jobsKeysetCursorSchema)).toBeNull();
    expect(decodeCursor("not-valid-base64!", jobsKeysetCursorSchema)).toBeNull();
    expect(decodeCursor(`${validToken}=`, jobsKeysetCursorSchema)).toBeNull();
    expect(decodeCursor("a".repeat(513), jobsKeysetCursorSchema)).toBeNull();

    // Flip first character to break JSON/schema payload
    const flipped = `${validToken.startsWith("A") ? "B" : "A"}${validToken.slice(1)}`;
    expect(decodeCursor(flipped, jobsKeysetCursorSchema)).toBeNull();

    // Extra unexpected key rejected by .strict()
    const withExtraKey = Buffer.from(
      JSON.stringify({
        startedAt: SAMPLE_ISO,
        id: SAMPLE_UUID,
        extra: "injected",
      }),
      "utf8",
    ).toString("base64url");
    expect(decodeCursor(withExtraKey, scrapeRunsCursorSchema)).toBeNull();

    // Wrong schema shape rejected
    expect(decodeCursor(validToken, trackerCursorSchema)).toBeNull();

    // Invalid UUID or out-of-range score rejected
    const invalidUuid = Buffer.from(
      JSON.stringify({ sort: "match_desc", overallScore: 101, id: "bad-uuid" }),
      "utf8",
    ).toString("base64url");
    expect(decodeCursor(invalidUuid, jobsKeysetCursorSchema)).toBeNull();
  });

  it("throws InvalidCursorError from decodeCursorOrThrow on invalid input", () => {
    expect(() => decodeCursorOrThrow("tampered!!", trackerCursorSchema)).toThrow(
      InvalidCursorError,
    );
  });
});
