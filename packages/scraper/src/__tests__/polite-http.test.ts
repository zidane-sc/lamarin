import { describe, expect, it, vi } from "vitest";

const undiciMockState = vi.hoisted(() => ({
  lastLookup: undefined as ((...args: unknown[]) => void) | undefined,
  lastConnections: undefined as number | undefined,
  closed: false,
  fetchCalls: 0,
}));

vi.mock("undici", () => {
  class MockAgent {
    constructor(opts?: {
      connections?: number;
      connect?: { lookup?: (...args: unknown[]) => void };
    }) {
      undiciMockState.lastConnections = opts?.connections;
      undiciMockState.lastLookup = opts?.connect?.lookup;
      undiciMockState.closed = false;
    }
    async close() {
      undiciMockState.closed = true;
    }
  }
  return {
    Agent: MockAgent,
    fetch: vi.fn(async () => {
      undiciMockState.fetchCalls += 1;
      return new Response(JSON.stringify({ jobs: [{ id: 1 }] }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }),
  };
});

import {
  assertPublicHostname,
  BROWSER_USER_AGENTS,
  createPinnedLookup,
  DEFAULT_MAX_RESPONSE_BYTES,
  isPrivateOrReservedIp,
  MAX_ALLOWED_REDIRECTS,
  PORTAL_HOST_ALLOWLIST,
  pickBrowserUserAgent,
  politeFetch,
  ResponseTooLargeError,
  SCRAPER_USER_AGENT,
  SsrfBlockedError,
  sanitizeExternalJobUrl,
  sanitizeLogoUrl,
  validateScraperUrl,
} from "../polite-http";

const PUBLIC_DNS = async () => [{ address: "93.184.216.34", family: 4 }];

describe("polite-http SSRF & URL guards", () => {
  it("blocks private, loopback, link-local, CGNAT, and reserved IPs", () => {
    const blocked = [
      "127.0.0.1",
      "127.10.20.30",
      "169.254.169.254",
      "10.0.0.1",
      "172.16.0.1",
      "172.31.255.254",
      "192.168.1.1",
      "100.64.0.1",
      "0.0.0.0",
      "::1",
      "[::1]",
      "fc00::1",
      "fd12:3456:789a::1",
      "fe80::1",
      "::ffff:127.0.0.1",
      "::ffff:169.254.169.254",
      "2130706433",
      "0x7f000001",
    ];

    for (const ip of blocked) {
      expect(isPrivateOrReservedIp(ip), `Expected ${ip} to be blocked`).toBe(true);
    }

    expect(isPrivateOrReservedIp("93.184.216.34")).toBe(false);
    expect(isPrivateOrReservedIp("1.1.1.1")).toBe(false);
    expect(isPrivateOrReservedIp("2606:4700:4700::1111")).toBe(false);
  });

  it("blocks localhost, private IP literals, http://, javascript:, credentials, non-443 ports, and non-allowlisted hosts", () => {
    const allowed = PORTAL_HOST_ALLOWLIST.dealls;

    const badUrls = [
      "http://dealls.com/api/jobs",
      "javascript:alert(1)",
      "data:text/html,<script>alert(1)</script>",
      "https://localhost/jobs",
      "https://127.0.0.1/jobs",
      "https://169.254.169.254/latest/meta-data/",
      "https://10.0.0.1/internal",
      "https://192.168.1.1/admin",
      "https://[::1]/jobs",
      "https://user:pass@dealls.com/api/jobs",
      "https://dealls.com:8443/api/jobs",
      "https://evil.com/jobs",
      "https://dealls.com.evil.com/jobs",
      "https://evildealls.com/jobs",
      "https://dealls.com/api\nX-Injected: 1",
    ];

    for (const rawUrl of badUrls) {
      expect(() => validateScraperUrl(rawUrl, allowed), `Expected block for ${rawUrl}`).toThrow(
        SsrfBlockedError,
      );
    }

    const ok = validateScraperUrl("https://dealls.com/api/jobs?limit=30", allowed);
    expect(ok.hostname).toBe("dealls.com");
  });

  it("blocks DNS resolution to private or metadata IPs", async () => {
    await expect(
      assertPublicHostname("dealls.com", async () => [{ address: "127.0.0.1", family: 4 }]),
    ).rejects.toThrow(SsrfBlockedError);

    await expect(
      assertPublicHostname("dealls.com", async () => [{ address: "169.254.169.254", family: 4 }]),
    ).rejects.toThrow(SsrfBlockedError);

    await expect(
      assertPublicHostname("dealls.com", async () => [{ address: "::1", family: 6 }]),
    ).rejects.toThrow(SsrfBlockedError);

    await expect(assertPublicHostname("dealls.com", PUBLIC_DNS)).resolves.toBeUndefined();
  });

  it("blocks redirect hops to 169.254.169.254, disallowed domains, or exceeding max redirects", async () => {
    const imdsRedirectFetch = vi.fn<typeof fetch>(async () => {
      return new Response(null, {
        status: 302,
        headers: { location: "https://169.254.169.254/latest/meta-data/" },
      });
    });

    await expect(
      politeFetch("https://dealls.com/api/jobs", {
        allowedHosts: PORTAL_HOST_ALLOWLIST.dealls,
        delayMs: 0,
        fetchImpl: imdsRedirectFetch,
        dnsLookup: PUBLIC_DNS,
      }),
    ).rejects.toThrow(SsrfBlockedError);

    const externalRedirectFetch = vi.fn<typeof fetch>(async () => {
      return new Response(null, {
        status: 301,
        headers: { location: "https://attacker.example.com/payload" },
      });
    });

    await expect(
      politeFetch("https://dealls.com/api/jobs", {
        allowedHosts: PORTAL_HOST_ALLOWLIST.dealls,
        delayMs: 0,
        fetchImpl: externalRedirectFetch,
        dnsLookup: PUBLIC_DNS,
      }),
    ).rejects.toThrow(SsrfBlockedError);

    const loopRedirectFetch = vi.fn<typeof fetch>(async () => {
      return new Response(null, {
        status: 302,
        headers: { location: "https://www.dealls.com/api/jobs" },
      });
    });

    await expect(
      politeFetch("https://dealls.com/api/jobs", {
        allowedHosts: PORTAL_HOST_ALLOWLIST.dealls,
        delayMs: 0,
        maxRedirects: 3,
        fetchImpl: loopRedirectFetch,
        dnsLookup: PUBLIC_DNS,
      }),
    ).rejects.toThrow(SsrfBlockedError);
    expect(loopRedirectFetch).toHaveBeenCalledTimes(4);
  });

  it("sends realistic browser User-Agent, uses manual redirect mode, and follows valid allowlisted redirect", async () => {
    const calls: Array<{ url: string; init?: RequestInit }> = [];
    const fetchMock = vi.fn<typeof fetch>(async (input, init) => {
      const url = String(input);
      calls.push({ url, init });
      if (calls.length === 1) {
        return new Response(null, {
          status: 302,
          headers: { location: "https://www.dealls.com/api/jobs?limit=5" },
        });
      }
      return new Response(JSON.stringify({ jobs: [] }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    });

    const response = await politeFetch("https://dealls.com/api/jobs?limit=5", {
      allowedHosts: PORTAL_HOST_ALLOWLIST.dealls,
      delayMs: 0,
      fetchImpl: fetchMock,
      dnsLookup: PUBLIC_DNS,
    });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ jobs: [] });
    expect(calls).toHaveLength(2);
    expect(calls[0]?.init?.redirect).toBe("manual");
    const headers = new Headers(calls[0]?.init?.headers);
    const ua = headers.get("User-Agent") ?? "";
    expect(ua).toBe(SCRAPER_USER_AGENT);
    expect(ua).toContain("Mozilla/5.0");
    expect(ua).not.toContain("LamarInBot");
    expect(BROWSER_USER_AGENTS).toContain(pickBrowserUserAgent(() => 0.5));
  });

  it("caps redirect hops at MAX_ALLOWED_REDIRECTS (<= 5) and checks DNS on every hop", async () => {
    let hopCount = 0;
    const dnsCalls: string[] = [];
    const dnsLookup = vi.fn(async (hostname: string) => {
      dnsCalls.push(hostname);
      if (hostname === "www.dealls.com" && hopCount >= 1) {
        return [{ address: "100.64.0.5", family: 4 }];
      }
      return [{ address: "93.184.216.34", family: 4 }];
    });

    const redirectToReboundFetch = vi.fn<typeof fetch>(async () => {
      hopCount += 1;
      return new Response(null, {
        status: 302,
        headers: { location: "https://www.dealls.com/api/jobs" },
      });
    });

    await expect(
      politeFetch("https://dealls.com/api/jobs", {
        allowedHosts: PORTAL_HOST_ALLOWLIST.dealls,
        delayMs: 0,
        fetchImpl: redirectToReboundFetch,
        dnsLookup,
      }),
    ).rejects.toThrow(SsrfBlockedError);
    expect(dnsCalls).toEqual(["dealls.com", "www.dealls.com"]);

    const infiniteLoopFetch = vi.fn<typeof fetch>(async () => {
      return new Response(null, {
        status: 302,
        headers: { location: "https://www.dealls.com/api/jobs" },
      });
    });

    await expect(
      politeFetch("https://dealls.com/api/jobs", {
        allowedHosts: PORTAL_HOST_ALLOWLIST.dealls,
        delayMs: 0,
        maxRedirects: 20,
        fetchImpl: infiniteLoopFetch,
        dnsLookup: PUBLIC_DNS,
      }),
    ).rejects.toThrow(SsrfBlockedError);
    expect(infiniteLoopFetch).toHaveBeenCalledTimes(MAX_ALLOWED_REDIRECTS + 1);
  });

  it("rejects responses exceeding maxResponseBytes via Content-Length or streamed body cap", async () => {
    expect(DEFAULT_MAX_RESPONSE_BYTES).toBe(5 * 1024 * 1024);

    // 1. Declared Content-Length > maxResponseBytes rejects before reading body
    let bodyRead = false;
    let headerCanceled = false;
    const oversizedHeaderStream = new ReadableStream<Uint8Array>(
      {
        pull(controller) {
          bodyRead = true;
          controller.enqueue(new Uint8Array(32));
          controller.close();
        },
        cancel() {
          headerCanceled = true;
        },
      },
      { highWaterMark: 0 },
    );
    const contentLengthFetch = vi.fn<typeof fetch>(
      async () =>
        new Response(oversizedHeaderStream, {
          status: 200,
          headers: { "content-length": "2048" },
        }),
    );

    await expect(
      politeFetch("https://dealls.com/api/jobs", {
        allowedHosts: PORTAL_HOST_ALLOWLIST.dealls,
        delayMs: 0,
        maxResponseBytes: 1024,
        fetchImpl: contentLengthFetch,
        dnsLookup: PUBLIC_DNS,
      }),
    ).rejects.toThrow(ResponseTooLargeError);
    expect(bodyRead).toBe(false);
    expect(headerCanceled).toBe(true);

    // 2. Chunked stream without Content-Length exceeding maxResponseBytes aborts & rejects
    let pulledChunks = 0;
    let canceled = false;
    const chunkedStream = new ReadableStream<Uint8Array>(
      {
        pull(controller) {
          pulledChunks += 1;
          controller.enqueue(new Uint8Array(600).fill(65));
          if (pulledChunks >= 10) {
            controller.close();
          }
        },
        cancel() {
          canceled = true;
        },
      },
      { highWaterMark: 0 },
    );
    const streamedFetch = vi.fn<typeof fetch>(
      async () => new Response(chunkedStream, { status: 200 }),
    );

    await expect(
      politeFetch("https://dealls.com/api/jobs", {
        allowedHosts: PORTAL_HOST_ALLOWLIST.dealls,
        delayMs: 0,
        maxResponseBytes: 1000,
        fetchImpl: streamedFetch,
        dnsLookup: PUBLIC_DNS,
      }),
    ).rejects.toThrow(ResponseTooLargeError);
    expect(pulledChunks).toBe(2);
    expect(canceled).toBe(true);

    // 3. Payload within maxResponseBytes returns a fresh Response preserving status & headers
    const validFetch = vi.fn<typeof fetch>(
      async () =>
        new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: {
            "content-type": "application/json",
            "x-portal": "dealls",
          },
        }),
    );
    const okRes = await politeFetch("https://dealls.com/api/jobs", {
      allowedHosts: PORTAL_HOST_ALLOWLIST.dealls,
      delayMs: 0,
      maxResponseBytes: 1024,
      fetchImpl: validFetch,
      dnsLookup: PUBLIC_DNS,
    });
    expect(okRes.status).toBe(200);
    expect(okRes.headers.get("x-portal")).toBe("dealls");
    expect(await okRes.json()).toEqual({ ok: true });
  });

  it("sanitizes external job URLs and company logo URLs strictly to https://", () => {
    expect(sanitizeExternalJobUrl("https://glints.com/id/opportunities/jobs/dev/123")).toBe(
      "https://glints.com/id/opportunities/jobs/dev/123",
    );
    expect(sanitizeExternalJobUrl("http://glints.com/job/123")).toBeNull();
    expect(sanitizeExternalJobUrl("javascript:alert(1)")).toBeNull();
    expect(sanitizeExternalJobUrl("https://127.0.0.1/job")).toBeNull();
    expect(sanitizeExternalJobUrl(`https://glints.com/${"a".repeat(1005)}`)).toBeNull();

    expect(sanitizeLogoUrl("https://cdn.kalibrr.com/logo.png")).toBe(
      "https://cdn.kalibrr.com/logo.png",
    );
    expect(sanitizeLogoUrl("http://cdn.kalibrr.com/logo.png")).toBeNull();
    expect(sanitizeLogoUrl(null)).toBeNull();
  });

  it("createPinnedLookup serves only validated IP addresses across all/single/family modes", () => {
    const lookup = createPinnedLookup([
      { address: "93.184.216.34", family: 4 },
      { address: "2606:2800:220:1:248:1893:25c8:1946", family: 6 },
    ]);

    let allResult: unknown;
    lookup("dealls.com", { all: true }, (_err, addresses) => {
      allResult = addresses;
    });
    expect(allResult).toEqual([
      { address: "93.184.216.34", family: 4 },
      { address: "2606:2800:220:1:248:1893:25c8:1946", family: 6 },
    ]);

    let singleV6: { address: unknown; family: unknown } | undefined;
    lookup("dealls.com", { family: 6 }, (_err, address, family) => {
      singleV6 = { address, family };
    });
    expect(singleV6).toEqual({
      address: "2606:2800:220:1:248:1893:25c8:1946",
      family: 6,
    });

    const v4OnlyLookup = createPinnedLookup([{ address: "93.184.216.34", family: 4 }]);
    let v6Err: NodeJS.ErrnoException | null = null;
    v4OnlyLookup("dealls.com", { family: 6 }, (err) => {
      v6Err = err;
    });
    expect(v6Err).toBeInstanceOf(SsrfBlockedError);
  });

  it("pins validated public DNS records into undici Agent when fetchImpl is not provided", async () => {
    undiciMockState.fetchCalls = 0;
    undiciMockState.lastLookup = undefined;
    undiciMockState.closed = false;

    const res = await politeFetch("https://dealls.com/api/jobs", {
      allowedHosts: PORTAL_HOST_ALLOWLIST.dealls,
      delayMs: 0,
      dnsLookup: async () => [{ address: "93.184.216.34", family: 4 }],
    });

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ jobs: [{ id: 1 }] });
    expect(undiciMockState.fetchCalls).toBe(1);
    expect(undiciMockState.lastConnections).toBe(2);
    expect(undiciMockState.closed).toBe(true);
    expect(typeof undiciMockState.lastLookup).toBe("function");

    let pinnedRecords: unknown;
    const capturedLookup = undiciMockState.lastLookup as ((...args: unknown[]) => void) | undefined;
    capturedLookup?.("dealls.com", { all: true }, (_err: unknown, addresses: unknown) => {
      pinnedRecords = addresses;
    });
    expect(pinnedRecords).toEqual([{ address: "93.184.216.34", family: 4 }]);

    await expect(
      politeFetch("https://dealls.com/api/jobs", {
        allowedHosts: PORTAL_HOST_ALLOWLIST.dealls,
        delayMs: 0,
        dnsLookup: async () => [{ address: "169.254.169.254", family: 4 }],
      }),
    ).rejects.toThrow(SsrfBlockedError);
    expect(undiciMockState.fetchCalls).toBe(1);
  });

  it("strips long trailing dot sequences linearly in URL validation", () => {
    const start = performance.now();
    expect(() =>
      validateScraperUrl(
        `https://dealls.com${".".repeat(50_000)}/api`,
        PORTAL_HOST_ALLOWLIST.dealls,
      ),
    ).not.toThrow();
    expect(performance.now() - start).toBeLessThan(50);
  });
});
