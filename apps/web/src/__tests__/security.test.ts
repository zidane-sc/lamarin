import { createHmac } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  assertSameOrigin,
  buildOriginErrorResponse,
  clientIpHash,
  getRateLimitSalt,
  getTrustedAppOrigin,
  hashValueWithSalt,
  hasSupabaseAuthCookie,
  hmacHashValue,
  safeExternalUrl,
  verifyHmacSignature,
} from "@/lib/security";

describe("safeExternalUrl", () => {
  it("allows valid public https and http URLs", () => {
    expect(safeExternalUrl("https://lamarin.id/lowongan?id=123")).toBe(
      "https://lamarin.id/lowongan?id=123",
    );
    expect(safeExternalUrl("  http://example.com/jobs  ")).toBe("http://example.com/jobs");
    expect(safeExternalUrl("https://93.184.216.34/jobs")).toBe("https://93.184.216.34/jobs");
    expect(safeExternalUrl("https://172.32.0.1/jobs")).toBe("https://172.32.0.1/jobs");
    expect(safeExternalUrl("https://[2606:2800:220:1:248:1893:25c8:1946]/jobs")).toBe(
      "https://[2606:2800:220:1:248:1893:25c8:1946]/jobs",
    );
  });

  it("rejects localhost, internal hostnames, and single-label hosts", () => {
    expect(safeExternalUrl("http://localhost:3000/jobs")).toBeNull();
    expect(safeExternalUrl("https://localhost./jobs")).toBeNull();
    expect(safeExternalUrl("https://sub.localhost/jobs")).toBeNull();
    expect(safeExternalUrl("http://printer.local/admin")).toBeNull();
    expect(safeExternalUrl("http://metadata.google.internal/computeMetadata/v1/")).toBeNull();
    expect(safeExternalUrl("http://service.localdomain/health")).toBeNull();
    expect(safeExternalUrl("http://metadata/latest/meta-data/")).toBeNull();
  });

  it("rejects private, loopback, link-local, metadata, and obfuscated IPv4 addresses", () => {
    expect(safeExternalUrl("http://127.0.0.1/admin")).toBeNull();
    expect(safeExternalUrl("http://127.10.20.30:8080/")).toBeNull();
    expect(safeExternalUrl("http://10.0.0.1/")).toBeNull();
    expect(safeExternalUrl("http://172.16.0.1/")).toBeNull();
    expect(safeExternalUrl("http://172.31.255.254/")).toBeNull();
    expect(safeExternalUrl("http://192.168.1.1/")).toBeNull();
    expect(safeExternalUrl("http://169.254.169.254/latest/meta-data/")).toBeNull();
    expect(safeExternalUrl("http://0.0.0.0/")).toBeNull();
    expect(safeExternalUrl("http://100.64.0.1/")).toBeNull();
    expect(safeExternalUrl("http://224.0.0.1/")).toBeNull();
    expect(safeExternalUrl("http://255.255.255.255/")).toBeNull();
    expect(safeExternalUrl("http://0177.0.0.1/")).toBeNull();
    expect(safeExternalUrl("http://2130706433/")).toBeNull();
    expect(safeExternalUrl("http://0x7f000001/")).toBeNull();
  });

  it("rejects loopback, private, link-local, and IPv4-mapped private IPv6 addresses", () => {
    expect(safeExternalUrl("http://[::]/")).toBeNull();
    expect(safeExternalUrl("http://[::1]:3000/")).toBeNull();
    expect(safeExternalUrl("http://[fc00::1]/")).toBeNull();
    expect(safeExternalUrl("http://[fd12:3456:789a::1]/")).toBeNull();
    expect(safeExternalUrl("http://[fe80::1]/")).toBeNull();
    expect(safeExternalUrl("http://[ff02::1]/")).toBeNull();
    expect(safeExternalUrl("http://[::ffff:127.0.0.1]/")).toBeNull();
    expect(safeExternalUrl("http://[::ffff:169.254.169.254]/latest/meta-data/")).toBeNull();
    expect(safeExternalUrl("http://[::ffff:10.0.0.1]/")).toBeNull();
    expect(safeExternalUrl("http://[::ffff:172.16.0.1]/")).toBeNull();
    expect(safeExternalUrl("http://[::ffff:192.168.1.1]/")).toBeNull();
    expect(safeExternalUrl("http://[::127.0.0.1]/")).toBeNull();
  });

  it("rejects dangerous protocols", () => {
    expect(safeExternalUrl("javascript:alert(1)")).toBeNull();
    expect(safeExternalUrl("DATA:text/html,<script>alert(1)</script>")).toBeNull();
    expect(safeExternalUrl("vbscript:msgbox('xss')")).toBeNull();
    expect(safeExternalUrl("ftp://example.com/cv.pdf")).toBeNull();
  });

  it("rejects embedded credentials and control characters", () => {
    expect(safeExternalUrl("https://user:secret@example.com/apply")).toBeNull();
    expect(safeExternalUrl("https://admin@example.com/apply")).toBeNull();
    expect(safeExternalUrl(`https://example.com/jobs${String.fromCharCode(0x0a)}evil`)).toBeNull();
    expect(safeExternalUrl(`https://example.com/${String.fromCharCode(0x1f)}test`)).toBeNull();
  });

  it("rejects empty, nullish, and malformed URLs", () => {
    expect(safeExternalUrl(null)).toBeNull();
    expect(safeExternalUrl(undefined)).toBeNull();
    expect(safeExternalUrl("")).toBeNull();
    expect(safeExternalUrl("/relative/path")).toBeNull();
  });
});

describe("getTrustedAppOrigin", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("prefers valid NEXT_PUBLIC_APP_URL in any environment", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://app.lamarin.id/path?ignore=1");
    const req = new Request("http://127.0.0.1:3000/auth/confirm", {
      headers: {
        host: "evil.example.com",
        "x-forwarded-proto": "http",
      },
    });

    expect(getTrustedAppOrigin(req)).toBe("https://app.lamarin.id");
  });

  it("fails closed (returns null) in production when NEXT_PUBLIC_APP_URL is missing or invalid", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "");

    const req = new Request("https://lamarin.id/api/auth/resend-verification", {
      headers: {
        host: "lamarin.id",
        "x-forwarded-proto": "https",
      },
    });
    expect(getTrustedAppOrigin(req)).toBeNull();

    vi.stubEnv("NEXT_PUBLIC_APP_URL", "not-a-valid-url");
    expect(getTrustedAppOrigin(req)).toBeNull();
  });

  it("falls back to x-forwarded-proto + sanitized Host (including :443 and :80) or req.url in non-production", () => {
    vi.stubEnv("NODE_ENV", "test");
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "");

    const httpsDefaultPortReq = new Request("http://127.0.0.1:3000/auth/confirm", {
      headers: {
        host: "lamarin.id:443",
        "x-forwarded-proto": "https",
      },
    });
    expect(getTrustedAppOrigin(httpsDefaultPortReq)).toBe("https://lamarin.id");

    const httpDefaultPortReq = new Request("http://127.0.0.1:3000/auth/confirm", {
      headers: {
        host: "lamarin.id:80",
        "x-forwarded-proto": "http",
      },
    });
    expect(getTrustedAppOrigin(httpDefaultPortReq)).toBe("http://lamarin.id");

    const customPortReq = new Request("http://127.0.0.1:3000/auth/confirm", {
      headers: {
        host: "localhost:3000",
      },
    });
    expect(getTrustedAppOrigin(customPortReq)).toBe("http://localhost:3000");

    const invalidHostFallbackReq = new Request("https://lamarin.id/auth/confirm", {
      headers: {
        host: "evil.com/path?x=1",
      },
    });
    expect(getTrustedAppOrigin(invalidHostFallbackReq)).toBe("https://lamarin.id");
  });
});

describe("assertSameOrigin", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("passes when Origin matches request URL origin and Host (including standard ports)", () => {
    const req = new Request("https://lamarin.id/api/auth/resend-verification", {
      method: "POST",
      headers: {
        origin: "https://lamarin.id",
        host: "lamarin.id:443",
      },
    });

    expect(assertSameOrigin(req)).toEqual({ ok: true });
  });

  it("passes when Origin matches NEXT_PUBLIC_APP_URL", () => {
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://app.lamarin.id");
    const req = new Request("http://127.0.0.1:3000/api/auth/resend-verification", {
      method: "POST",
      headers: {
        origin: "https://app.lamarin.id",
      },
    });

    expect(assertSameOrigin(req)).toEqual({ ok: true });
  });

  it("passes when Origin is absent but Referer matches allowed origin", () => {
    const req = new Request("https://lamarin.id/api/auth/resend-verification", {
      method: "POST",
      headers: {
        referer: "https://lamarin.id/verify-email?email=budi@kampus.ac.id",
        host: "lamarin.id",
      },
    });

    expect(assertSameOrigin(req)).toEqual({ ok: true });
  });

  it("allows localhost and 127.0.0.1 matching Host in non-production", () => {
    vi.stubEnv("NODE_ENV", "test");
    const req = new Request("https://localhost:3000/api/test", {
      method: "POST",
      headers: {
        origin: "http://localhost:3000",
        host: "localhost:3000",
      },
    });

    expect(assertSameOrigin(req)).toEqual({ ok: true });
  });

  it("rejects mismatched Origin", () => {
    const req = new Request("https://lamarin.id/api/auth/resend-verification", {
      method: "POST",
      headers: {
        origin: "https://evil.example.com",
        host: "lamarin.id",
      },
    });

    const result = assertSameOrigin(req);
    expect(result.ok).toBe(false);
  });

  it("rejects spoofed Host + matching Origin in production when NEXT_PUBLIC_APP_URL is configured", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://app.lamarin.id");
    const req = new Request("https://evil.example.com/api/auth/resend-verification", {
      method: "POST",
      headers: {
        origin: "https://evil.example.com",
        host: "evil.example.com",
      },
    });

    const result = assertSameOrigin(req);
    expect(result.ok).toBe(false);
  });

  it("fails closed in production when NEXT_PUBLIC_APP_URL is missing", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "");
    const req = new Request("https://lamarin.id/api/auth/resend-verification", {
      method: "POST",
      headers: {
        origin: "https://lamarin.id",
        host: "lamarin.id",
      },
    });

    const result = assertSameOrigin(req);
    expect(result.ok).toBe(false);
  });

  it("rejects missing Origin and Referer headers and literal null Origin", () => {
    const missingHeadersReq = new Request("https://lamarin.id/api/test", {
      method: "POST",
    });
    expect(assertSameOrigin(missingHeadersReq).ok).toBe(false);

    const nullOriginReq = new Request("https://lamarin.id/api/test", {
      method: "POST",
      headers: {
        origin: "null",
      },
    });
    expect(assertSameOrigin(nullOriginReq).ok).toBe(false);
  });

  it("builds a 403 INVALID_ORIGIN error response", async () => {
    const response = buildOriginErrorResponse("Mismatch", "req-origin-1");
    expect(response.status).toBe(403);
    expect(response.headers.get("X-Request-Id")).toBe("req-origin-1");
    const body = await response.json();
    expect(body.error.code).toBe("INVALID_ORIGIN");
    expect(body.error.details).toEqual({ reason: "Mismatch" });
  });
});

describe("getRateLimitSalt, hashValueWithSalt, and clientIpHash", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("hashes values deterministically with HMAC-SHA256", () => {
    const first = hashValueWithSalt("10.0.0.1", "salt-a");
    const second = hmacHashValue("10.0.0.1", "salt-a");
    const differentSalt = hashValueWithSalt("10.0.0.1", "salt-b");
    const expectedHmac = createHmac("sha256", "salt-a").update("10.0.0.1").digest("hex");

    expect(first).toMatch(/^[0-9a-f]{64}$/);
    expect(first).toBe(expectedHmac);
    expect(first).toBe(second);
    expect(first).not.toBe(differentSalt);
  });

  it("prefers x-vercel-forwarded-for, cf-connecting-ip, x-real-ip, then first valid x-forwarded-for entry", () => {
    vi.stubEnv("RATE_LIMIT_SALT", "test-salt");

    const withVercelIp = new Request("https://lamarin.id/api/test", {
      headers: {
        "x-vercel-forwarded-for": "198.51.100.99",
        "cf-connecting-ip": "198.51.100.88",
        "x-real-ip": "203.0.113.10",
        "x-forwarded-for": "198.51.100.1, 198.51.100.2",
      },
    });
    expect(clientIpHash(withVercelIp)).toBe(hashValueWithSalt("198.51.100.99", "test-salt"));

    const withCfIp = new Request("https://lamarin.id/api/test", {
      headers: {
        "cf-connecting-ip": "2001:db8::1",
        "x-real-ip": "203.0.113.10",
      },
    });
    expect(clientIpHash(withCfIp)).toBe(hashValueWithSalt("2001:db8::1", "test-salt"));

    const withRealIp = new Request("https://lamarin.id/api/test", {
      headers: {
        "x-real-ip": "203.0.113.10",
        "x-forwarded-for": "198.51.100.1, 198.51.100.2",
      },
    });
    expect(clientIpHash(withRealIp)).toBe(hashValueWithSalt("203.0.113.10", "test-salt"));

    const withForwardedOnly = new Request("https://lamarin.id/api/test", {
      headers: {
        "x-forwarded-for": "198.51.100.42, 10.0.0.1",
      },
    });
    expect(clientIpHash(withForwardedOnly)).toBe(hashValueWithSalt("198.51.100.42", "test-salt"));

    const withInvalidIp = new Request("https://lamarin.id/api/test", {
      headers: {
        "x-vercel-forwarded-for": "not-an-ip",
        "x-real-ip": "127.0.0.1:8080",
        "x-forwarded-for": "garbage",
      },
    });
    expect(clientIpHash(withInvalidIp)).toBe(hashValueWithSalt("unknown", "test-salt"));

    const withoutIp = new Request("https://lamarin.id/api/test");
    expect(clientIpHash(withoutIp)).toBe(hashValueWithSalt("unknown", "test-salt"));
  });

  it("uses dev fallback salt in non-production and throws in production when RATE_LIMIT_SALT is missing", () => {
    vi.stubEnv("RATE_LIMIT_SALT", "");
    vi.stubEnv("NODE_ENV", "development");
    expect(getRateLimitSalt()).toBe("lamarin-dev-salt");

    const req = new Request("https://lamarin.id/api/test", {
      headers: { "x-real-ip": "127.0.0.1" },
    });
    expect(clientIpHash(req)).toBe(hashValueWithSalt("127.0.0.1", "lamarin-dev-salt"));

    vi.stubEnv("NODE_ENV", "production");
    expect(() => getRateLimitSalt()).toThrow(/RATE_LIMIT_SALT/);
    expect(() => clientIpHash(req)).toThrow(/RATE_LIMIT_SALT/);
  });

  it("ignores spoofed proxy headers in non-Vercel production and restricts to Vercel headers on Vercel", () => {
    vi.stubEnv("RATE_LIMIT_SALT", "prod-salt");
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("VERCEL", "");
    vi.stubEnv("TRUST_PROXY_HEADERS", "");

    const spoofedReq = new Request("https://lamarin.id/api/test", {
      headers: {
        "x-vercel-forwarded-for": "198.51.100.99",
        "cf-connecting-ip": "198.51.100.88",
        "x-real-ip": "203.0.113.10",
        "x-forwarded-for": "198.51.100.1",
      },
    });
    expect(clientIpHash(spoofedReq)).toBe(hashValueWithSalt("unknown", "prod-salt"));

    vi.stubEnv("VERCEL", "1");
    expect(clientIpHash(spoofedReq)).toBe(hashValueWithSalt("198.51.100.99", "prod-salt"));

    const spoofedCfOnlyOnVercel = new Request("https://lamarin.id/api/test", {
      headers: {
        "cf-connecting-ip": "198.51.100.88",
        "x-forwarded-for": "198.51.100.1",
      },
    });
    expect(clientIpHash(spoofedCfOnlyOnVercel)).toBe(hashValueWithSalt("unknown", "prod-salt"));

    vi.stubEnv("VERCEL", "");
    vi.stubEnv("TRUST_PROXY_HEADERS", "true");
    expect(clientIpHash(spoofedCfOnlyOnVercel)).toBe(
      hashValueWithSalt("198.51.100.88", "prod-salt"),
    );

    // Non-Vercel TRUST_PROXY_HEADERS must NEVER trust spoofed x-vercel-forwarded-for or leftmost x-forwarded-for
    const nonVercelSpoofedReq = new Request("https://lamarin.id/api/test", {
      headers: {
        "x-vercel-forwarded-for": "198.51.100.99",
        "x-forwarded-for": "198.51.100.1, 203.0.113.55",
      },
    });
    expect(clientIpHash(nonVercelSpoofedReq)).toBe(hashValueWithSalt("203.0.113.55", "prod-salt"));

    // Explicit TRUSTED_PROXY_IP_HEADER restricts extraction to that single allowlisted header
    vi.stubEnv("TRUSTED_PROXY_IP_HEADER", "x-real-ip");
    const explicitHeaderReq = new Request("https://lamarin.id/api/test", {
      headers: {
        "x-vercel-forwarded-for": "198.51.100.99",
        "cf-connecting-ip": "198.51.100.88",
        "x-real-ip": "203.0.113.77",
      },
    });
    expect(clientIpHash(explicitHeaderReq)).toBe(hashValueWithSalt("203.0.113.77", "prod-salt"));

    // Explicit TRUSTED_PROXY_IP_HEADER=x-forwarded-for with TRUSTED_PROXY_HOPS=2 reads 2nd valid hop from right
    vi.stubEnv("TRUSTED_PROXY_IP_HEADER", "x-forwarded-for");
    vi.stubEnv("TRUSTED_PROXY_HOPS", "2");
    const multiHopReq = new Request("https://lamarin.id/api/test", {
      headers: {
        "x-forwarded-for": "198.51.100.1, 203.0.113.44, 10.0.0.5",
      },
    });
    expect(clientIpHash(multiHopReq)).toBe(hashValueWithSalt("203.0.113.44", "prod-salt"));

    // Unrecognized TRUSTED_PROXY_IP_HEADER fails closed to "unknown"
    vi.stubEnv("TRUSTED_PROXY_IP_HEADER", "x-spoofed-header");
    expect(clientIpHash(explicitHeaderReq)).toBe(hashValueWithSalt("unknown", "prod-salt"));
  });

  it("detects Supabase auth cookies cleanly via hasSupabaseAuthCookie", () => {
    expect(hasSupabaseAuthCookie(new Request("https://lamarin.id/api/jobs"))).toBe(false);
    expect(
      hasSupabaseAuthCookie(
        new Request("https://lamarin.id/api/jobs", {
          headers: { cookie: "theme=light; other=1" },
        }),
      ),
    ).toBe(false);
    expect(
      hasSupabaseAuthCookie(
        new Request("https://lamarin.id/api/jobs", {
          headers: { cookie: "theme=light; sb-proj-auth-token=abc123" },
        }),
      ),
    ).toBe(true);
  });

  it("blocks documentation/benchmark IPv4 & special IPv6 ranges and handles trailing dots linearly in safeExternalUrl", () => {
    expect(safeExternalUrl("https://192.0.2.1/job")).toBeNull();
    expect(safeExternalUrl("https://198.18.0.1/job")).toBeNull();
    expect(safeExternalUrl("https://198.51.100.1/job")).toBeNull();
    expect(safeExternalUrl("https://203.0.113.1/job")).toBeNull();
    expect(safeExternalUrl("https://[2001:db8::1]/job")).toBeNull();
    expect(safeExternalUrl("https://[fec0::1]/job")).toBeNull();
    expect(safeExternalUrl("https://[100::1]/job")).toBeNull();
    expect(safeExternalUrl("https://[2001::1]/job")).toBeNull();

    const start = performance.now();
    safeExternalUrl(`https://example.com${".".repeat(50_000)}/jobs`);
    expect(performance.now() - start).toBeLessThan(250);
  });
});

describe("verifyHmacSignature", () => {
  it("accepts a valid HMAC-SHA256 signature within timestamp skew", () => {
    const secret = "super-secret-webhook-key";
    const payload = JSON.stringify({ runId: "run_123", status: "succeeded" });
    const timestamp = String(Math.floor(Date.now() / 1000));
    const sig = createHmac("sha256", secret)
      .update(timestamp)
      .update(".")
      .update(payload)
      .digest("hex");

    expect(verifyHmacSignature(payload, sig, timestamp, secret)).toBe(true);
    expect(verifyHmacSignature(payload, `sha256=${sig}`, timestamp, secret)).toBe(true);
  });

  it("rejects tampered payloads and mismatched secrets", () => {
    const secret = "super-secret-webhook-key";
    const payload = JSON.stringify({ runId: "run_123", status: "succeeded" });
    const timestamp = String(Math.floor(Date.now() / 1000));
    const sig = createHmac("sha256", secret)
      .update(timestamp)
      .update(".")
      .update(payload)
      .digest("hex");

    expect(
      verifyHmacSignature(
        JSON.stringify({ runId: "run_123", status: "failed" }),
        sig,
        timestamp,
        secret,
      ),
    ).toBe(false);
    expect(verifyHmacSignature(payload, sig, timestamp, "wrong-secret")).toBe(false);
    expect(verifyHmacSignature(payload, "not-hex", timestamp, secret)).toBe(false);
  });

  it("rejects expired, future-skewed, invalid timestamps, and non-finite or non-positive maxSkewSeconds", () => {
    const secret = "super-secret-webhook-key";
    const payload = "{}";
    const nowTimestamp = String(Math.floor(Date.now() / 1000));
    const nowSig = createHmac("sha256", secret)
      .update(nowTimestamp)
      .update(".")
      .update(payload)
      .digest("hex");

    expect(verifyHmacSignature(payload, nowSig, nowTimestamp, secret, Number.NaN)).toBe(false);
    expect(
      verifyHmacSignature(payload, nowSig, nowTimestamp, secret, Number.POSITIVE_INFINITY),
    ).toBe(false);
    expect(verifyHmacSignature(payload, nowSig, nowTimestamp, secret, 0)).toBe(false);
    expect(verifyHmacSignature(payload, nowSig, nowTimestamp, secret, -300)).toBe(false);

    const expiredTimestamp = String(Math.floor(Date.now() / 1000) - 600);
    const expiredSig = createHmac("sha256", secret)
      .update(expiredTimestamp)
      .update(".")
      .update(payload)
      .digest("hex");

    expect(verifyHmacSignature(payload, expiredSig, expiredTimestamp, secret, 300)).toBe(false);

    const futureTimestamp = String(Math.floor(Date.now() / 1000) + 600);
    const futureSig = createHmac("sha256", secret)
      .update(futureTimestamp)
      .update(".")
      .update(payload)
      .digest("hex");

    expect(verifyHmacSignature(payload, futureSig, futureTimestamp, secret, 300)).toBe(false);
    expect(verifyHmacSignature(payload, expiredSig, "not-a-timestamp", secret, 300)).toBe(false);
  });
});
