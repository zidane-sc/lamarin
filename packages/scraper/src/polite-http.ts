import { lookup as dnsLookup } from "node:dns/promises";
import type { IncomingHttpHeaders, IncomingMessage } from "node:http";
import https from "node:https";
import { isIP, type LookupFunction } from "node:net";
import { Readable } from "node:stream";
import { setTimeout as delay } from "node:timers/promises";
import { createBrotliDecompress, createGunzip, createInflate } from "node:zlib";
import { trimTrailingChar } from "./adapters/shared";
import type { DnsAddressRecord, DnsLookupFn, Logger, PortalKey } from "./types";

export const SCRAPER_USER_AGENT = "LamarInBot/1.0 (+https://lamarin.id; student-career-aggregator)";

export const DEFAULT_SCRAPER_TIMEOUT_MS = 12_000;
export const DEFAULT_MAX_REDIRECTS = 3;
export const MAX_ALLOWED_REDIRECTS = 5;
export const DEFAULT_MAX_RESPONSE_BYTES = 5 * 1024 * 1024;
export const DEFAULT_POLITE_DELAY_RANGE_MS: readonly [number, number] = [1000, 2000];
export const MAX_EXTERNAL_URL_LENGTH = 1000;

export const PORTAL_HOST_ALLOWLIST: Readonly<Record<PortalKey, readonly string[]>> = {
  glints: ["glints.com", "www.glints.com"],
  karirhub: ["api.kemnaker.go.id", "karirhub.kemnaker.go.id"],
  techinasia: ["www.techinasia.com", "techinasia.com"],
  kalibrr: ["www.kalibrr.com", "kalibrr.com"],
  dealls: ["api.sejutacita.id", "dealls.com", "www.dealls.com"],
  remotive: ["remotive.com", "www.remotive.com"],
};

const BANNED_HOSTNAMES: Readonly<Record<string, true>> = {
  localhost: true,
  local: true,
  internal: true,
  localdomain: true,
};

export class SsrfBlockedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SsrfBlockedError";
  }
}

export class ResponseTooLargeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ResponseTooLargeError";
  }
}

export function hasControlCharacters(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) {
      return true;
    }
  }
  return false;
}

function parseIpv4Octets(hostname: string): readonly [number, number, number, number] | null {
  const parts = hostname.split(".");
  if (parts.length !== 4) {
    return null;
  }

  const [p0, p1, p2, p3] = parts;
  if (!p0 || !p1 || !p2 || !p3) {
    return null;
  }

  const decimalOctetRegex = /^(?:0|[1-9]\d{0,2})$/;
  if (
    !decimalOctetRegex.test(p0) ||
    !decimalOctetRegex.test(p1) ||
    !decimalOctetRegex.test(p2) ||
    !decimalOctetRegex.test(p3)
  ) {
    return null;
  }

  const o0 = Number(p0);
  const o1 = Number(p1);
  const o2 = Number(p2);
  const o3 = Number(p3);
  if (o0 > 255 || o1 > 255 || o2 > 255 || o3 > 255) {
    return null;
  }

  return [o0, o1, o2, o3] as const;
}

function isBlockedIpv4(octets: readonly [number, number, number, number]): boolean {
  const [o0, o1, o2] = octets;
  if (o0 === 0) return true; // 0.0.0.0/8 unspecified
  if (o0 === 10) return true; // 10.0.0.0/8 RFC1918
  if (o0 === 100 && o1 >= 64 && o1 <= 127) return true; // 100.64.0.0/10 CGNAT
  if (o0 === 127) return true; // 127.0.0.0/8 loopback
  if (o0 === 169 && o1 === 254) return true; // 169.254.0.0/16 link-local / IMDS
  if (o0 === 172 && o1 >= 16 && o1 <= 31) return true; // 172.16.0.0/12 RFC1918
  if (o0 === 192 && o1 === 0 && o2 === 0) return true; // 192.0.0.0/24 IETF protocol
  if (o0 === 192 && o1 === 0 && o2 === 2) return true; // 192.0.2.0/24 TEST-NET-1
  if (o0 === 192 && o1 === 168) return true; // 192.168.0.0/16 RFC1918
  if (o0 === 198 && (o1 === 18 || o1 === 19)) return true; // 198.18.0.0/15 benchmarking
  if (o0 === 198 && o1 === 51 && o2 === 100) return true; // 198.51.100.0/24 TEST-NET-2
  if (o0 === 203 && o1 === 0 && o2 === 113) return true; // 203.0.113.0/24 TEST-NET-3
  if (o0 >= 224) return true; // 224.0.0.0/4 multicast & 240.0.0.0/4 reserved
  return false;
}

function parseHexGroups(parts: readonly string[]): number[] | null {
  const words: number[] = [];
  for (const part of parts) {
    if (!/^[0-9a-f]{1,4}$/.test(part)) {
      return null;
    }
    words.push(Number.parseInt(part, 16));
  }
  return words;
}

function parseIpv6Words(rawIp: string): number[] | null {
  const stripped = rawIp.startsWith("[") && rawIp.endsWith("]") ? rawIp.slice(1, -1) : rawIp;
  const inner = stripped.toLowerCase();
  if (!inner?.includes(":")) {
    return null;
  }

  // Strip optional zone index only for inspection — link-local with zone ID is checked separately.
  const zoneIndex = inner.indexOf("%");
  const cleanInner = zoneIndex !== -1 ? inner.slice(0, zoneIndex) : inner;

  let ipv6Part = cleanInner;
  let embeddedIpv4Words: [number, number] | null = null;

  const lastColon = cleanInner.lastIndexOf(":");
  if (lastColon !== -1) {
    const tail = cleanInner.slice(lastColon + 1);
    if (tail.includes(".")) {
      const ipv4 = parseIpv4Octets(tail);
      if (!ipv4) {
        return null;
      }
      embeddedIpv4Words = [(ipv4[0] << 8) | ipv4[1], (ipv4[2] << 8) | ipv4[3]];
      ipv6Part = cleanInner.slice(0, lastColon);
      if (ipv6Part.endsWith(":")) {
        ipv6Part = `${ipv6Part}:`;
      }
    }
  }

  const doubleColonIndex = ipv6Part.indexOf("::");
  if (doubleColonIndex !== -1 && ipv6Part.indexOf("::", doubleColonIndex + 2) !== -1) {
    return null;
  }

  const targetWords = embeddedIpv4Words ? 6 : 8;
  let words: number[] = [];

  if (doubleColonIndex !== -1) {
    const leftRaw = ipv6Part.slice(0, doubleColonIndex);
    const rightRaw = ipv6Part.slice(doubleColonIndex + 2);
    const leftParts = leftRaw ? leftRaw.split(":") : [];
    const rightParts = rightRaw ? rightRaw.split(":") : [];
    const missing = targetWords - (leftParts.length + rightParts.length);
    if (missing < 1) {
      return null;
    }
    const parsedLeft = parseHexGroups(leftParts);
    const parsedRight = parseHexGroups(rightParts);
    if (!parsedLeft || !parsedRight) {
      return null;
    }
    words = [...parsedLeft, ...new Array<number>(missing).fill(0), ...parsedRight];
  } else {
    const parts = ipv6Part ? ipv6Part.split(":") : [];
    if (parts.length !== targetWords) {
      return null;
    }
    const parsed = parseHexGroups(parts);
    if (!parsed) {
      return null;
    }
    words = parsed;
  }

  if (embeddedIpv4Words) {
    words.push(embeddedIpv4Words[0], embeddedIpv4Words[1]);
  }

  return words.length === 8 ? words : null;
}

function isBlockedIpv6(words: readonly number[]): boolean {
  const [w0 = 0, w1 = 0, w2 = 0, w3 = 0, w4 = 0, w5 = 0, w6 = 0, w7 = 0] = words;

  // ::/128 unspecified & ::1/128 loopback
  if (w0 === 0 && w1 === 0 && w2 === 0 && w3 === 0 && w4 === 0 && w5 === 0 && w6 === 0) {
    if (w7 === 0 || w7 === 1) {
      return true;
    }
  }

  // fc00::/7 Unique Local Addresses (fc00:: - fdff::)
  if ((w0 & 0xfe00) === 0xfc00) {
    return true;
  }

  // fe80::/10 Link-local & fec0::/10 Deprecated site-local
  if ((w0 & 0xffc0) === 0xfe80 || (w0 & 0xffc0) === 0xfec0) {
    return true;
  }

  // ff00::/8 Multicast
  if ((w0 & 0xff00) === 0xff00) {
    return true;
  }

  // 100::/64 Discard prefix
  if (w0 === 0x0100 && w1 === 0 && w2 === 0 && w3 === 0) {
    return true;
  }

  // 2001:db8::/32 Documentation
  if (w0 === 0x2001 && w1 === 0x0db8) {
    return true;
  }

  // ::ffff:0:0/96 IPv4-mapped & ::/96 IPv4-compatible
  if (w0 === 0 && w1 === 0 && w2 === 0 && w3 === 0 && w4 === 0 && (w5 === 0xffff || w5 === 0)) {
    return isBlockedIpv4([(w6 >> 8) & 0xff, w6 & 0xff, (w7 >> 8) & 0xff, w7 & 0xff]);
  }

  // 64:ff9b::/96 NAT64 & 64:ff9b:1::/48 NAT64 local-use
  if (w0 === 0x0064 && w1 === 0xff9b) {
    if (w2 === 0x0001) {
      return true;
    }
    if (w2 === 0 && w3 === 0 && w4 === 0 && w5 === 0) {
      return isBlockedIpv4([(w6 >> 8) & 0xff, w6 & 0xff, (w7 >> 8) & 0xff, w7 & 0xff]);
    }
  }

  // 2002::/16 6to4 embedded IPv4
  if (w0 === 0x2002) {
    return isBlockedIpv4([(w1 >> 8) & 0xff, w1 & 0xff, (w2 >> 8) & 0xff, w2 & 0xff]);
  }

  return false;
}

export function isPrivateOrReservedIp(ip: string): boolean {
  const trimmed = ip.trim().toLowerCase();
  if (!trimmed) {
    return true;
  }

  const ipv4 = parseIpv4Octets(trimmed);
  if (ipv4) {
    return isBlockedIpv4(ipv4);
  }

  if (trimmed.includes(":")) {
    if (trimmed.includes("%")) {
      return true;
    }
    const words = parseIpv6Words(trimmed);
    if (!words) {
      return true;
    }
    return isBlockedIpv6(words);
  }

  // Integer / hex / octal shorthand IP literals (e.g. 2130706433, 0x7f000001)
  if (/^\d+$/.test(trimmed) || /^0x[0-9a-f]+$/i.test(trimmed)) {
    return true;
  }

  return false;
}

function isDisallowedHostnameBase(rawHostname: string): boolean {
  const lower = rawHostname.trim().toLowerCase();
  if (!lower) {
    return true;
  }

  if (lower.startsWith("[") || lower.includes(":")) {
    return true;
  }

  const normalized = trimTrailingChar(lower, ".");
  if (!normalized?.includes(".")) {
    return true;
  }

  if (
    Object.hasOwn(BANNED_HOSTNAMES, normalized) ||
    normalized.endsWith(".localhost") ||
    normalized.endsWith(".local") ||
    normalized.endsWith(".internal") ||
    normalized.endsWith(".localdomain")
  ) {
    return true;
  }

  if (isIP(normalized) !== 0 || parseIpv4Octets(normalized) !== null) {
    return true;
  }

  if (/^\d+$/.test(normalized) || /^0x[0-9a-f]+$/i.test(normalized)) {
    return true;
  }

  return false;
}

function isHostnameInAllowlist(hostname: string, allowedHosts: readonly string[]): boolean {
  const normalizedHost = trimTrailingChar(hostname.toLowerCase(), ".");
  for (const rawAllowed of allowedHosts) {
    const allowed = trimTrailingChar(rawAllowed.trim().toLowerCase(), ".");
    if (!allowed) {
      continue;
    }
    if (allowed.startsWith("*.")) {
      const suffix = allowed.slice(1); // ".example.com"
      if (
        suffix.length > 3 &&
        normalizedHost.endsWith(suffix) &&
        normalizedHost.length > suffix.length
      ) {
        return true;
      }
      continue;
    }
    if (normalizedHost === allowed) {
      return true;
    }
  }
  return false;
}

export function validateScraperUrl(rawUrl: string, allowedHosts: readonly string[]): URL {
  if (typeof rawUrl !== "string") {
    throw new SsrfBlockedError("Scraper URL must be a string");
  }

  const trimmed = rawUrl.trim();
  if (!trimmed || hasControlCharacters(trimmed)) {
    throw new SsrfBlockedError("Scraper URL is empty or contains control characters");
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new SsrfBlockedError(`Invalid scraper URL: ${trimmed}`);
  }

  if (parsed.protocol !== "https:") {
    throw new SsrfBlockedError(`Only https: URLs are permitted, received ${parsed.protocol}`);
  }

  if (parsed.username || parsed.password) {
    throw new SsrfBlockedError("Embedded credentials in scraper URL are not permitted");
  }

  if (parsed.port !== "" && parsed.port !== "443") {
    throw new SsrfBlockedError(`Non-standard HTTPS port is not permitted: ${parsed.port}`);
  }

  const normalizedHost = trimTrailingChar(parsed.hostname.toLowerCase(), ".");
  if (isDisallowedHostnameBase(normalizedHost)) {
    throw new SsrfBlockedError(`Disallowed private, local, or IP hostname: ${normalizedHost}`);
  }

  if (!isHostnameInAllowlist(normalizedHost, allowedHosts)) {
    throw new SsrfBlockedError(`Hostname is not in portal allowlist: ${normalizedHost}`);
  }

  return parsed;
}

const defaultDnsLookup: DnsLookupFn = async (hostname, options) => {
  const results = await dnsLookup(hostname, options);
  return results.map((entry) => ({ address: entry.address, family: entry.family }));
};

export async function resolvePublicHostnameRecords(
  hostname: string,
  lookupFn: DnsLookupFn = defaultDnsLookup,
): Promise<DnsAddressRecord[]> {
  const normalizedHost = trimTrailingChar(hostname.trim().toLowerCase(), ".");
  if (isDisallowedHostnameBase(normalizedHost)) {
    throw new SsrfBlockedError(`Disallowed hostname before DNS lookup: ${normalizedHost}`);
  }

  const records = await lookupFn(normalizedHost, { all: true });
  if (!records || records.length === 0) {
    throw new SsrfBlockedError(`DNS lookup returned no addresses for ${normalizedHost}`);
  }

  const validated: DnsAddressRecord[] = [];
  for (const record of records) {
    if (!record.address || isPrivateOrReservedIp(record.address)) {
      throw new SsrfBlockedError(
        `DNS resolved ${normalizedHost} to blocked IP address: ${record.address}`,
      );
    }
    validated.push({ address: record.address, family: record.family });
  }

  return validated;
}

export async function assertPublicHostname(
  hostname: string,
  lookupFn: DnsLookupFn = defaultDnsLookup,
): Promise<void> {
  await resolvePublicHostnameRecords(hostname, lookupFn);
}

export function createPinnedLookup(records: readonly DnsAddressRecord[]): LookupFunction {
  if (records.length === 0) {
    throw new SsrfBlockedError("Cannot create pinned DNS lookup without validated addresses");
  }

  return (_hostname, lookupOptions, callback) => {
    const requestedFamily =
      lookupOptions.family === 4 || lookupOptions.family === "IPv4"
        ? 4
        : lookupOptions.family === 6 || lookupOptions.family === "IPv6"
          ? 6
          : undefined;

    const candidates =
      requestedFamily !== undefined
        ? records.filter((record) => record.family === requestedFamily)
        : records;

    if (candidates.length === 0) {
      const err = new SsrfBlockedError(
        `No validated public IPv${requestedFamily} address available for pinned lookup`,
      ) as NodeJS.ErrnoException;
      err.code = "ENOTFOUND";
      callback(err, "");
      return;
    }

    if (lookupOptions.all) {
      callback(
        null,
        candidates.map((record) => ({
          address: record.address,
          family: record.family,
        })),
      );
      return;
    }

    const first = candidates[0];
    if (!first) {
      const err = new SsrfBlockedError(
        "No validated public IP address available",
      ) as NodeJS.ErrnoException;
      err.code = "ENOTFOUND";
      callback(err, "");
      return;
    }
    callback(null, first.address, first.family);
  };
}

export function redactScraperErrorMessage(err: unknown): string {
  const raw =
    err instanceof Error
      ? err.message
      : typeof err === "string"
        ? err
        : err === null || err === undefined
          ? "Unknown error"
          : String(err);

  return raw
    .replace(/postgres(?:ql)?:\/\/[^\s"']+/gi, "[redacted-db-url]")
    .replace(/\bBearer\s+[^\s"']+/gi, "Bearer [redacted]")
    .replace(/\bAIza[0-9A-Za-z_-]{20,}/g, "[redacted-api-key]")
    .replace(/\bAQ\.[0-9A-Za-z_-]{20,}/g, "[redacted-api-key]")
    .replace(/([?&]|\b)(key=)[^&\s"']+/gi, "$1$2[redacted]")
    .replace(
      /x-goog-api-key(?:\s*[:=]\s*["']?[^\s"',}]+["']?|[^\s]*)/gi,
      "x-goog-api-key=[redacted]",
    )
    .replace(
      /\b(apikey|authorization)\s*[:=]\s*["']?(?:Bearer\s+)?[^\s"',}]+["']?/gi,
      "$1=[redacted]",
    )
    .replace(
      /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g,
      "[redacted-jwt]",
    );
}

export interface PoliteFetchOptions {
  allowedHosts: readonly string[];
  timeoutMs?: number;
  maxRedirects?: number;
  maxResponseBytes?: number;
  delayMs?: number | readonly [number, number];
  method?: "GET" | "HEAD";
  headers?: Record<string, string>;
  fetchImpl?: typeof fetch;
  dnsLookup?: DnsLookupFn;
  logger?: Logger;
}

function resolveDelayMs(delay: number | readonly [number, number] | undefined): number {
  if (delay === undefined) {
    const [minMs, maxMs] = DEFAULT_POLITE_DELAY_RANGE_MS;
    return minMs + Math.floor(Math.random() * (maxMs - minMs + 1));
  }
  if (typeof delay === "number") {
    return Math.max(0, Math.floor(delay));
  }
  const [rawMin, rawMax] = delay;
  const minMs = Math.max(0, Math.floor(Math.min(rawMin, rawMax)));
  const maxMs = Math.max(minMs, Math.floor(Math.max(rawMin, rawMax)));
  if (maxMs === minMs) {
    return minMs;
  }
  return minMs + Math.floor(Math.random() * (maxMs - minMs + 1));
}

async function sleep(ms: number): Promise<void> {
  if (ms > 0) {
    await delay(ms);
  }
}

const REDIRECT_STATUS_CODES = new Set([301, 302, 303, 307, 308]);
const NULL_BODY_STATUS_CODES = new Set([101, 204, 205, 304]);

function checkDeclaredContentLength(headers: Headers, maxResponseBytes: number): number | null {
  const raw = headers.get("content-length");
  if (!raw) {
    return null;
  }
  for (const part of raw.split(",")) {
    const trimmed = part.trim();
    if (/^\d+$/.test(trimmed)) {
      const declared = Number(trimmed);
      if (Number.isFinite(declared) && declared > maxResponseBytes) {
        return declared;
      }
    }
  }
  return null;
}

function toWebHeaders(rawHeaders: IncomingHttpHeaders): Headers {
  const headers = new Headers();
  for (const [key, value] of Object.entries(rawHeaders)) {
    if (value === undefined) {
      continue;
    }
    if (Array.isArray(value)) {
      for (const item of value) {
        headers.append(key, item);
      }
    } else {
      headers.set(key, value);
    }
  }
  return headers;
}

async function pinnedHttpsFetch(
  url: URL,
  validatedRecords: readonly DnsAddressRecord[],
  opts: {
    method: "GET" | "HEAD";
    headers: Record<string, string>;
    timeoutMs: number;
    maxResponseBytes: number;
  },
): Promise<Response> {
  const pinnedLookup = createPinnedLookup(validatedRecords);
  const signal = AbortSignal.timeout(opts.timeoutMs);
  const normalizedRequestHeaders = new Headers({
    "Accept-Encoding": "gzip, deflate, br",
  });
  for (const [key, value] of Object.entries(opts.headers)) {
    normalizedRequestHeaders.set(key, value);
  }

  return new Promise<Response>((resolve, reject) => {
    let settled = false;
    const fail = (err: unknown) => {
      if (!settled) {
        settled = true;
        reject(err);
      }
    };

    const req = https.request(
      {
        protocol: "https:",
        hostname: url.hostname,
        port: url.port ? Number(url.port) : 443,
        path: `${url.pathname}${url.search}`,
        method: opts.method,
        headers: Object.fromEntries(normalizedRequestHeaders.entries()),
        agent: false,
        servername: url.hostname,
        lookup: pinnedLookup,
        signal,
      },
      (res: IncomingMessage) => {
        const status = res.statusCode ?? 500;
        const statusText = res.statusMessage ?? "";
        const responseHeaders = toWebHeaders(res.headers);

        if (
          opts.method === "HEAD" ||
          NULL_BODY_STATUS_CODES.has(status) ||
          REDIRECT_STATUS_CODES.has(status)
        ) {
          res.destroy();
          settled = true;
          resolve(new Response(null, { status, statusText, headers: responseHeaders }));
          return;
        }

        const declaredTooLarge = checkDeclaredContentLength(responseHeaders, opts.maxResponseBytes);
        if (declaredTooLarge !== null) {
          res.destroy();
          fail(
            new ResponseTooLargeError(
              `Response Content-Length (${declaredTooLarge} bytes) exceeds maxResponseBytes (${opts.maxResponseBytes} bytes)`,
            ),
          );
          return;
        }

        const contentEncoding = (responseHeaders.get("content-encoding") ?? "")
          .trim()
          .toLowerCase();
        const decompressor =
          contentEncoding === "gzip" || contentEncoding === "x-gzip"
            ? createGunzip()
            : contentEncoding === "deflate"
              ? createInflate()
              : contentEncoding === "br"
                ? createBrotliDecompress()
                : null;

        let bodyStream: ReadableStream<Uint8Array>;
        if (decompressor) {
          res.on("error", (err) => decompressor.destroy(err));
          decompressor.on("close", () => {
            if (!res.destroyed) {
              res.destroy();
            }
          });
          responseHeaders.delete("content-encoding");
          responseHeaders.delete("content-length");
          bodyStream = Readable.toWeb(res.pipe(decompressor)) as ReadableStream<Uint8Array>;
        } else {
          bodyStream = Readable.toWeb(res) as ReadableStream<Uint8Array>;
        }

        settled = true;
        resolve(
          new Response(bodyStream, {
            status,
            statusText,
            headers: responseHeaders,
          }),
        );
      },
    );

    req.on("error", fail);
    req.end();
  });
}

async function readCappedResponse(
  response: Response,
  maxResponseBytes: number,
  method: "GET" | "HEAD",
): Promise<Response> {
  const declaredTooLarge = checkDeclaredContentLength(response.headers, maxResponseBytes);
  if (declaredTooLarge !== null) {
    await response.body?.cancel().catch(() => undefined);
    throw new ResponseTooLargeError(
      `Response Content-Length (${declaredTooLarge} bytes) exceeds maxResponseBytes (${maxResponseBytes} bytes)`,
    );
  }

  const headers = new Headers(response.headers);
  if (method === "HEAD" || NULL_BODY_STATUS_CODES.has(response.status) || !response.body) {
    await response.body?.cancel().catch(() => undefined);
    return new Response(null, {
      status: response.status,
      statusText: response.statusText,
      headers,
    });
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) {
        break;
      }
      if (!value || value.byteLength === 0) {
        continue;
      }
      totalBytes += value.byteLength;
      if (totalBytes > maxResponseBytes) {
        await reader
          .cancel(`Response exceeded maxResponseBytes (${maxResponseBytes} bytes)`)
          .catch(() => undefined);
        throw new ResponseTooLargeError(
          `Response body exceeded maxResponseBytes (${maxResponseBytes} bytes, received >= ${totalBytes} bytes)`,
        );
      }
      chunks.push(value);
    }
  } catch (error) {
    if (!(error instanceof ResponseTooLargeError)) {
      await reader.cancel().catch(() => undefined);
    }
    throw error;
  } finally {
    reader.releaseLock();
  }

  const buffer = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    buffer.set(chunk, offset);
    offset += chunk.byteLength;
  }

  return new Response(buffer, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

export async function politeFetch(rawUrl: string, options: PoliteFetchOptions): Promise<Response> {
  const timeoutMs = options.timeoutMs ?? DEFAULT_SCRAPER_TIMEOUT_MS;
  const requestedRedirects = options.maxRedirects ?? DEFAULT_MAX_REDIRECTS;
  const maxRedirects = Number.isFinite(requestedRedirects)
    ? Math.max(0, Math.min(Math.floor(requestedRedirects), MAX_ALLOWED_REDIRECTS))
    : DEFAULT_MAX_REDIRECTS;
  const rawMaxBytes = options.maxResponseBytes ?? DEFAULT_MAX_RESPONSE_BYTES;
  const maxResponseBytes =
    Number.isFinite(rawMaxBytes) && rawMaxBytes > 0
      ? Math.floor(rawMaxBytes)
      : DEFAULT_MAX_RESPONSE_BYTES;
  const method = options.method ?? "GET";
  const lookupFn = options.dnsLookup ?? defaultDnsLookup;

  const delayMs = resolveDelayMs(options.delayMs);
  if (delayMs > 0) {
    await sleep(delayMs);
  }

  let currentUrl = rawUrl;
  for (let hop = 0; hop <= maxRedirects; hop += 1) {
    const validatedUrl = validateScraperUrl(currentUrl, options.allowedHosts);
    const validatedRecords = await resolvePublicHostnameRecords(validatedUrl.hostname, lookupFn);

    const requestHeaders: Record<string, string> = {
      "User-Agent": SCRAPER_USER_AGENT,
      Accept: "application/json, text/html;q=0.9, */*;q=0.8",
      "Accept-Language": "id-ID,id;q=0.9,en-US;q=0.8,en;q=0.7",
      ...options.headers,
    };

    const response = options.fetchImpl
      ? await options.fetchImpl(validatedUrl.toString(), {
          method,
          redirect: "manual",
          signal: AbortSignal.timeout(timeoutMs),
          headers: requestHeaders,
        })
      : await pinnedHttpsFetch(validatedUrl, validatedRecords, {
          method,
          headers: requestHeaders,
          timeoutMs,
          maxResponseBytes,
        });

    if (REDIRECT_STATUS_CODES.has(response.status)) {
      await response.body?.cancel().catch(() => undefined);
      if (hop >= maxRedirects) {
        throw new SsrfBlockedError(
          `Exceeded maximum redirect hops (${maxRedirects}) starting from ${rawUrl}`,
        );
      }

      const locationHeader = response.headers.get("location");
      if (!locationHeader?.trim()) {
        throw new SsrfBlockedError(
          `Redirect response (${response.status}) missing Location header`,
        );
      }

      let nextUrl: string;
      try {
        nextUrl = new URL(locationHeader.trim(), validatedUrl).toString();
      } catch {
        throw new SsrfBlockedError(`Malformed redirect Location header: ${locationHeader}`);
      }

      options.logger?.info("Following validated scraper redirect", {
        from: validatedUrl.toString(),
        to: nextUrl,
        hop: hop + 1,
      });
      currentUrl = nextUrl;
      continue;
    }

    return readCappedResponse(response, maxResponseBytes, method);
  }

  throw new SsrfBlockedError(`Exceeded maximum redirect hops (${maxRedirects})`);
}

function sanitizeHttpsPublicUrl(rawUrl: string | null | undefined): string | null {
  if (!rawUrl || typeof rawUrl !== "string") {
    return null;
  }

  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > MAX_EXTERNAL_URL_LENGTH || hasControlCharacters(trimmed)) {
    return null;
  }

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "https:") {
      return null;
    }
    if (parsed.username || parsed.password) {
      return null;
    }
    if (parsed.port !== "" && parsed.port !== "443") {
      return null;
    }
    const normalizedHost = trimTrailingChar(parsed.hostname.toLowerCase(), ".");
    if (isDisallowedHostnameBase(normalizedHost)) {
      return null;
    }
    const serialized = parsed.toString();
    return serialized.length <= MAX_EXTERNAL_URL_LENGTH ? serialized : null;
  } catch {
    return null;
  }
}

export function sanitizeExternalJobUrl(rawUrl: string): string | null {
  return sanitizeHttpsPublicUrl(rawUrl);
}

export function sanitizeLogoUrl(rawUrl: string | null | undefined): string | null {
  return sanitizeHttpsPublicUrl(rawUrl);
}
