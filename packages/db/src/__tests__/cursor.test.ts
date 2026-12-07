import { describe, expect, it } from "vitest";
import {
  adminFeedbackCursorSchema,
  adminJobsCursorSchema,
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
const SAMPLE_MICROSECOND_ISO = "2026-12-03T02:00:00.123456Z";
const SAMPLE_OFFSET_MICROSECOND_ISO = "2026-12-03T09:00:00.987654+07:00";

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

  it("round-trips 6-digit microsecond UTC and offset timestamps losslessly", () => {
    const featuredPayload = {
      sort: "featured_recent" as const,
      isFeatured: false,
      lastSeenAt: SAMPLE_MICROSECOND_ISO,
      id: SAMPLE_UUID,
    };
    const featuredDecoded = decodeCursor(
      encodeCursor(featuredPayload, jobsKeysetCursorSchema),
      jobsKeysetCursorSchema,
    );
    expect(featuredDecoded).toEqual(featuredPayload);
    if (featuredDecoded?.sort === "featured_recent") {
      expect(featuredDecoded.lastSeenAt).toBe(SAMPLE_MICROSECOND_ISO);
    }

    const salaryPayload = {
      sort: "salary_desc" as const,
      salaryRank: 7_500_000,
      lastSeenAt: SAMPLE_OFFSET_MICROSECOND_ISO,
      id: SAMPLE_UUID,
    };
    const salaryDecoded = decodeCursor(
      encodeCursor(salaryPayload, jobsKeysetCursorSchema),
      jobsKeysetCursorSchema,
    );
    expect(salaryDecoded).toEqual(salaryPayload);

    const scrapePayload = { startedAt: SAMPLE_MICROSECOND_ISO, id: SAMPLE_UUID };
    expect(
      decodeCursor(encodeCursor(scrapePayload, scrapeRunsCursorSchema), scrapeRunsCursorSchema),
    ).toEqual(scrapePayload);

    const trackerPayload = { updatedAt: SAMPLE_MICROSECOND_ISO, id: SAMPLE_UUID };
    expect(
      decodeCursor(encodeCursor(trackerPayload, trackerCursorSchema), trackerCursorSchema),
    ).toEqual(trackerPayload);

    const adminJobsPayload = { lastSeenAt: SAMPLE_MICROSECOND_ISO, id: SAMPLE_UUID };
    expect(
      decodeCursor(encodeCursor(adminJobsPayload, adminJobsCursorSchema), adminJobsCursorSchema),
    ).toEqual(adminJobsPayload);

    const adminFeedbackPayload = { createdAt: SAMPLE_MICROSECOND_ISO, id: SAMPLE_UUID };
    expect(
      decodeCursor(
        encodeCursor(adminFeedbackPayload, adminFeedbackCursorSchema),
        adminFeedbackCursorSchema,
      ),
    ).toEqual(adminFeedbackPayload);
  });

  it("rejects non-ISO dates and timestamps missing timezone offsets", () => {
    const nonIsoToken = Buffer.from(
      JSON.stringify({
        sort: "featured_recent",
        isFeatured: false,
        lastSeenAt: "December 3, 2026",
        id: SAMPLE_UUID,
      }),
      "utf8",
    ).toString("base64url");
    expect(decodeCursor(nonIsoToken, jobsKeysetCursorSchema)).toBeNull();

    const missingOffsetToken = Buffer.from(
      JSON.stringify({
        sort: "featured_recent",
        isFeatured: false,
        lastSeenAt: "2026-12-03T02:00:00.123456",
        id: SAMPLE_UUID,
      }),
      "utf8",
    ).toString("base64url");
    expect(decodeCursor(missingOffsetToken, jobsKeysetCursorSchema)).toBeNull();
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

  it("encodes and decodes all expanded catalog sort cursor schemas within 512 chars", () => {
    const sortCursors = [
      {
        sort: "newest" as const,
        effectivePostedAt: SAMPLE_MICROSECOND_ISO,
        lastSeenAt: SAMPLE_MICROSECOND_ISO,
        id: SAMPLE_UUID,
      },
      {
        sort: "oldest" as const,
        effectivePostedAt: SAMPLE_MICROSECOND_ISO,
        lastSeenAt: SAMPLE_MICROSECOND_ISO,
        id: SAMPLE_UUID,
      },
      {
        sort: "salary_asc" as const,
        hasSalaryTier: 0,
        salaryRank: 4_500_000,
        lastSeenAt: SAMPLE_ISO,
        id: SAMPLE_UUID,
      },
      {
        sort: "salary_disclosed_recent" as const,
        hasSalaryTier: 0,
        isFeatured: true,
        lastSeenAt: SAMPLE_ISO,
        id: SAMPLE_UUID,
      },
      {
        sort: "info_richest" as const,
        completenessScore: 8,
        isFeatured: true,
        lastSeenAt: SAMPLE_ISO,
        id: SAMPLE_UUID,
      },
      {
        sort: "skills_most" as const,
        skillsCount: 7,
        isFeatured: true,
        lastSeenAt: SAMPLE_ISO,
        id: SAMPLE_UUID,
      },
      {
        sort: "title_asc" as const,
        titleKey: "backend engineer golang senior",
        lastSeenAt: SAMPLE_ISO,
        id: SAMPLE_UUID,
      },
      {
        sort: "company_asc" as const,
        companyKey: "pt teknologi nusantara digital",
        lastSeenAt: SAMPLE_ISO,
        id: SAMPLE_UUID,
      },
      {
        sort: "city_asc" as const,
        hasCityTier: 0,
        cityKey: "jakarta selatan",
        lastSeenAt: SAMPLE_ISO,
        id: SAMPLE_UUID,
      },
    ];

    for (const payload of sortCursors) {
      const token = encodeCursor(payload, jobsKeysetCursorSchema);
      expect(token.length).toBeLessThanOrEqual(512);
      expect(decodeCursor(token, jobsKeysetCursorSchema)).toEqual(payload);
    }

    for (const unsupportedSort of [
      "entry_first",
      "senior_first",
      "fulltime_first",
      "remote_first",
      "onsite_first",
    ]) {
      const forgedToken = Buffer.from(
        JSON.stringify({
          sort: unsupportedSort,
          isFeatured: true,
          lastSeenAt: SAMPLE_ISO,
          id: SAMPLE_UUID,
        }),
        "utf8",
      ).toString("base64url");
      expect(decodeCursor(forgedToken, jobsKeysetCursorSchema)).toBeNull();
    }

    // Even max-length 60-char 4-byte emoji key stays <= 512 base64url chars
    const emojiKey = "🚀".repeat(30);
    const maxUtf8Payload = {
      sort: "company_asc" as const,
      companyKey: emojiKey,
      lastSeenAt: SAMPLE_MICROSECOND_ISO,
      id: SAMPLE_UUID,
    };
    const emojiToken = encodeCursor(maxUtf8Payload, jobsKeysetCursorSchema);
    expect(emojiToken.length).toBeLessThanOrEqual(512);
    expect(decodeCursor(emojiToken, jobsKeysetCursorSchema)).toEqual(maxUtf8Payload);
  });

  it("throws InvalidCursorError from decodeCursorOrThrow on invalid input", () => {
    expect(() => decodeCursorOrThrow("tampered!!", trackerCursorSchema)).toThrow(
      InvalidCursorError,
    );
  });
});
