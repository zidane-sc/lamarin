import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  apiError,
  apiSuccess,
  generateRequestId,
  parseJsonBody,
  ServerTiming,
} from "@/lib/http/response";
import { isValidEmail } from "@/lib/validation/auth";

describe("apiSuccess and apiError", () => {
  it("wraps success payload with X-Request-Id, optional meta, and Server-Timing", async () => {
    const timing = new ServerTiming();
    timing.record("db_query", 12.34, "Fetch jobs");

    const response = apiSuccess(
      { items: ["a", "b"] },
      {
        status: 201,
        requestId: "req-success-1",
        meta: { nextCursor: "cursor-2", hasNextPage: true },
        timing,
        headers: { "X-Custom": "lamarin" },
      },
    );

    expect(response.status).toBe(201);
    expect(response.headers.get("X-Request-Id")).toBe("req-success-1");
    expect(response.headers.get("X-Custom")).toBe("lamarin");
    expect(response.headers.get("Server-Timing")).toBe('db_query;dur=12.3;desc="Fetch jobs"');

    const body = await response.json();
    expect(body).toEqual({
      data: { items: ["a", "b"] },
      meta: { nextCursor: "cursor-2", hasNextPage: true },
    });
  });

  it("builds error envelope with default status, no-store Cache-Control, and details", async () => {
    const response = apiError({
      code: "EMAIL_NOT_VERIFIED",
      message: "Verifikasi email terlebih dahulu.",
      requestId: "req-err-1",
      details: { emailSent: false },
    });

    expect(response.status).toBe(403);
    expect(response.headers.get("X-Request-Id")).toBe("req-err-1");
    expect(response.headers.get("Cache-Control")).toBe("no-store");

    const body = await response.json();
    expect(body).toEqual({
      error: {
        code: "EMAIL_NOT_VERIFIED",
        message: "Verifikasi email terlebih dahulu.",
        requestId: "req-err-1",
        details: { emailSent: false },
      },
    });
  });
});

describe("ServerTiming", () => {
  it("sanitizes metric names and descriptions and measures async operations", async () => {
    const timing = new ServerTiming();
    const value = await timing.measure("pg query!", async () => "ok", 'desc "quoted"\nline');
    expect(value).toBe("ok");

    const header = timing.toHeaderValue();
    expect(header).toMatch(/^pg_query_;dur=\d+(\.\d+)?;desc="desc {2}quoted {2}line"$/);
  });
});

describe("parseJsonBody", () => {
  const strictSchema = z
    .object({
      email: z.string().email(),
    })
    .strict();

  it("parses valid JSON matching strict schema", async () => {
    const req = new Request("https://lamarin.id/api/test", {
      method: "POST",
      body: JSON.stringify({ email: "budi@kampus.ac.id" }),
      headers: { "Content-Type": "application/json" },
    });

    const parsed = await parseJsonBody(req, strictSchema, { requestId: "req-ok" });
    expect(parsed).toEqual({
      ok: true,
      data: { email: "budi@kampus.ac.id" },
    });
  });

  it("returns 400 VALIDATION_ERROR on unknown strict keys", async () => {
    const req = new Request("https://lamarin.id/api/test", {
      method: "POST",
      body: JSON.stringify({ email: "budi@kampus.ac.id", role: "admin" }),
    });

    const parsed = await parseJsonBody(req, strictSchema, { requestId: "req-strict" });
    expect(parsed.ok).toBe(false);
    if (!parsed.ok) {
      expect(parsed.response.status).toBe(400);
      const body = await parsed.response.json();
      expect(body.error.code).toBe("VALIDATION_ERROR");
      expect(body.error.requestId).toBe("req-strict");
    }
  });

  it("returns 400 VALIDATION_ERROR on invalid JSON and empty body", async () => {
    const invalidJsonReq = new Request("https://lamarin.id/api/test", {
      method: "POST",
      body: "{bad json",
    });

    const parsedInvalid = await parseJsonBody(invalidJsonReq, strictSchema);
    expect(parsedInvalid.ok).toBe(false);
    if (!parsedInvalid.ok) {
      expect(parsedInvalid.response.status).toBe(400);
      const body = await parsedInvalid.response.json();
      expect(body.error.code).toBe("VALIDATION_ERROR");
    }

    const emptyReq = new Request("https://lamarin.id/api/test", {
      method: "POST",
      body: "   ",
    });
    const parsedEmpty = await parseJsonBody(emptyReq, strictSchema);
    expect(parsedEmpty.ok).toBe(false);
    if (!parsedEmpty.ok) {
      expect(parsedEmpty.response.status).toBe(400);
    }
  });

  it("returns 413 VALIDATION_ERROR when body or content-length exceeds maxBytes", async () => {
    const largeBody = JSON.stringify({ email: `${"a".repeat(200)}@example.com` });
    const reqByBodySize = new Request("https://lamarin.id/api/test", {
      method: "POST",
      body: largeBody,
    });

    const parsedByBody = await parseJsonBody(reqByBodySize, strictSchema, { maxBytes: 64 });
    expect(parsedByBody.ok).toBe(false);
    if (!parsedByBody.ok) {
      expect(parsedByBody.response.status).toBe(413);
      const body = await parsedByBody.response.json();
      expect(body.error.code).toBe("VALIDATION_ERROR");
    }

    const reqByHeader = new Request("https://lamarin.id/api/test", {
      method: "POST",
      headers: { "content-length": "512" },
      body: JSON.stringify({ email: "a@b.co" }),
    });
    const parsedByHeader = await parseJsonBody(reqByHeader, strictSchema, 128);
    expect(parsedByHeader.ok).toBe(false);
    if (!parsedByHeader.ok) {
      expect(parsedByHeader.response.status).toBe(413);
    }
  });

  it("supports isValidEmail refinement and generates unique UUID request IDs", async () => {
    const emailSchema = z
      .object({
        email: z
          .string()
          .trim()
          .max(254)
          .refine(isValidEmail, { message: "Format email tidak valid." }),
      })
      .strict();

    const validReq = new Request("https://lamarin.id/api/auth/resend-verification", {
      method: "POST",
      body: JSON.stringify({ email: "  budi@kampus.ac.id  " }),
    });
    const validParsed = await parseJsonBody(validReq, emailSchema);
    expect(validParsed).toEqual({
      ok: true,
      data: { email: "budi@kampus.ac.id" },
    });

    const invalidReq = new Request("https://lamarin.id/api/auth/resend-verification", {
      method: "POST",
      body: JSON.stringify({ email: "budi@127.0.0.1" }),
    });
    const invalidParsed = await parseJsonBody(invalidReq, emailSchema);
    expect(invalidParsed.ok).toBe(false);
    if (!invalidParsed.ok) {
      expect(invalidParsed.response.status).toBe(400);
    }

    const idA = generateRequestId();
    const idB = generateRequestId();
    expect(idA).not.toBe(idB);
    expect(idA).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
  });
});
