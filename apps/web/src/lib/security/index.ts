import "server-only";

import { createHmac, timingSafeEqual } from "node:crypto";
import { isIP } from "node:net";
import { apiError } from "@/lib/http/response";

export { safeExternalUrl, safeRedirectPath } from "./url";

export type SameOriginResult = { ok: true } | { ok: false; reason: string };

interface SanitizedHost {
  hostname: string;
  port: string;
  host: string;
}

function sanitizeHostHeader(rawHost: string | null): SanitizedHost | null {
  if (!rawHost) {
    return null;
  }
  const trimmed = rawHost.trim();
  if (
    !trimmed ||
    trimmed.includes("/") ||
    trimmed.includes("\\") ||
    trimmed.includes("@") ||
    trimmed.includes("?") ||
    trimmed.includes("#") ||
    trimmed.includes(",")
  ) {
    return null;
  }
  for (let i = 0; i < trimmed.length; i += 1) {
    const code = trimmed.charCodeAt(i);
    if (code <= 0x20 || code === 0x7f) {
      return null;
    }
  }

  const hostPattern = trimmed.startsWith("[")
    ? /^(\[[^\]]+\])(?::(\d+))?$/
    : /^([^:]+)(?::(\d+))?$/;
  const match = hostPattern.exec(trimmed);
  if (!match) {
    return null;
  }

  const rawHostname = match[1];
  const rawPort = match[2] ?? "";
  if (!rawHostname) {
    return null;
  }

  if (rawPort) {
    if (rawPort.length > 1 && rawPort.startsWith("0")) {
      return null;
    }
    const portNum = Number(rawPort);
    if (!Number.isInteger(portNum) || portNum < 1 || portNum > 65535) {
      return null;
    }
  }

  try {
    const parsed = new URL(`https://${trimmed}`);
    if (
      parsed.pathname !== "/" ||
      parsed.search ||
      parsed.hash ||
      parsed.username ||
      parsed.password
    ) {
      return null;
    }
    if (parsed.hostname !== rawHostname.toLowerCase()) {
      return null;
    }
    if (rawPort === "443") {
      if (parsed.port !== "") {
        return null;
      }
    } else if (parsed.port !== rawPort) {
      return null;
    }

    return {
      hostname: parsed.hostname,
      port: rawPort,
      host: rawPort ? `${parsed.hostname}:${rawPort}` : parsed.hostname,
    };
  } catch {
    return null;
  }
}

export function getTrustedAppOrigin(req: Request): string | null {
  const appUrlEnv = process.env.NEXT_PUBLIC_APP_URL?.trim();
  if (appUrlEnv) {
    try {
      const appUrl = new URL(appUrlEnv);
      if (
        (appUrl.protocol === "http:" || appUrl.protocol === "https:") &&
        !appUrl.username &&
        !appUrl.password
      ) {
        return appUrl.origin;
      }
    } catch {
      // Ignore malformed NEXT_PUBLIC_APP_URL and apply environment policy below.
    }
  }

  if (process.env.NODE_ENV === "production") {
    return null;
  }

  const rawProtoHeader = req.headers.get("x-forwarded-proto")?.split(",")[0]?.trim().toLowerCase();
  let protocol: "http:" | "https:" | null =
    rawProtoHeader === "https" ? "https:" : rawProtoHeader === "http" ? "http:" : null;

  let reqOrigin: string | null = null;
  try {
    const reqUrl = new URL(req.url);
    if (reqUrl.protocol === "http:" || reqUrl.protocol === "https:") {
      reqOrigin = reqUrl.origin;
      if (!protocol) {
        protocol = reqUrl.protocol;
      }
    }
  } catch {
    // Ignore unparseable req.url.
  }

  const parsedHost = sanitizeHostHeader(req.headers.get("host"));
  if (parsedHost) {
    const effectiveProtocol = protocol ?? "http:";
    try {
      return new URL(`${effectiveProtocol}//${parsedHost.host}`).origin;
    } catch {
      return null;
    }
  }

  return reqOrigin;
}

export function assertSameOrigin(req: Request): SameOriginResult {
  const rawOrigin = req.headers.get("origin");
  const rawReferer = req.headers.get("referer");

  let candidateUrl: URL | null = null;
  if (rawOrigin !== null) {
    const trimmedOrigin = rawOrigin.trim();
    if (!trimmedOrigin || trimmedOrigin.toLowerCase() === "null") {
      return { ok: false, reason: "Header Origin tidak valid." };
    }
    try {
      const parsed = new URL(trimmedOrigin);
      if (
        (parsed.protocol !== "http:" && parsed.protocol !== "https:") ||
        parsed.username ||
        parsed.password
      ) {
        return { ok: false, reason: "Protokol Origin tidak diizinkan." };
      }
      candidateUrl = parsed;
    } catch {
      return { ok: false, reason: "Format header Origin tidak valid." };
    }
  } else if (rawReferer !== null) {
    const trimmedReferer = rawReferer.trim();
    if (!trimmedReferer) {
      return { ok: false, reason: "Header Referer kosong." };
    }
    try {
      const parsed = new URL(trimmedReferer);
      if (
        (parsed.protocol !== "http:" && parsed.protocol !== "https:") ||
        parsed.username ||
        parsed.password
      ) {
        return { ok: false, reason: "Protokol Referer tidak diizinkan." };
      }
      candidateUrl = parsed;
    } catch {
      return { ok: false, reason: "Format header Referer tidak valid." };
    }
  } else {
    return { ok: false, reason: "Header Origin atau Referer tidak ditemukan." };
  }

  const trustedOrigin = getTrustedAppOrigin(req);
  if (!trustedOrigin) {
    return { ok: false, reason: "Origin aplikasi tidak terkonfigurasi." };
  }

  const allowedOrigins = new Set<string>([trustedOrigin]);
  const isProduction = process.env.NODE_ENV === "production";

  if (!isProduction) {
    try {
      const trustedUrl = new URL(trustedOrigin);
      if (trustedUrl.hostname === "localhost" || trustedUrl.hostname === "127.0.0.1") {
        allowedOrigins.add(new URL(`http://${trustedUrl.host}`).origin);
        allowedOrigins.add(new URL(`https://${trustedUrl.host}`).origin);
      }
    } catch {
      // Ignore unparseable trustedOrigin.
    }

    try {
      const reqUrl = new URL(req.url);
      if (
        (reqUrl.protocol === "http:" || reqUrl.protocol === "https:") &&
        (reqUrl.hostname === "localhost" || reqUrl.hostname === "127.0.0.1")
      ) {
        allowedOrigins.add(new URL(`http://${reqUrl.host}`).origin);
        allowedOrigins.add(new URL(`https://${reqUrl.host}`).origin);
      }
    } catch {
      // Ignore unparseable req.url.
    }

    const parsedHost = sanitizeHostHeader(req.headers.get("host"));
    if (
      parsedHost &&
      (parsedHost.hostname === "localhost" || parsedHost.hostname === "127.0.0.1")
    ) {
      allowedOrigins.add(new URL(`http://${parsedHost.host}`).origin);
      allowedOrigins.add(new URL(`https://${parsedHost.host}`).origin);
    }
  }

  if (allowedOrigins.has(candidateUrl.origin)) {
    return { ok: true };
  }

  return { ok: false, reason: "Origin permintaan tidak cocok dengan host aplikasi." };
}

export function getRateLimitSalt(): string {
  const envSalt = process.env.RATE_LIMIT_SALT?.trim();
  if (envSalt && envSalt.length > 0) {
    return envSalt;
  }
  if (process.env.NODE_ENV === "production") {
    throw new Error("RATE_LIMIT_SALT environment variable is required in production.");
  }
  return "lamarin-dev-salt";
}

export function hashValueWithSalt(value: string, salt: string): string {
  return createHmac("sha256", salt).update(value).digest("hex");
}

export const hmacHashValue = hashValueWithSalt;

const ALLOWED_TRUSTED_IP_HEADERS: Readonly<Record<string, true>> = {
  "cf-connecting-ip": true,
  "true-client-ip": true,
  "fly-client-ip": true,
  "fastly-client-ip": true,
  "x-real-ip": true,
  "x-forwarded-for": true,
};

function extractRightmostValidIp(rawHeader: string | null, hopsFromRight = 1): string | undefined {
  if (!rawHeader) {
    return undefined;
  }
  const validIps = rawHeader
    .split(",")
    .map((part) => part.trim())
    .filter((part) => part.length > 0 && isIP(part) !== 0);

  if (validIps.length === 0) {
    return undefined;
  }

  const normalizedHops = Number.isInteger(hopsFromRight) && hopsFromRight >= 1 ? hopsFromRight : 1;
  const targetIndex = Math.max(0, validIps.length - normalizedHops);
  return validIps[targetIndex];
}

function parseTrustedProxyHops(): number {
  const raw = process.env.TRUSTED_PROXY_HOPS?.trim();
  if (!raw || !/^\d+$/.test(raw)) {
    return 1;
  }
  const parsed = Number(raw);
  return Number.isSafeInteger(parsed) && parsed >= 1 && parsed <= 16 ? parsed : 1;
}

export function hasSupabaseAuthCookie(req: Request): boolean {
  const cookieHeader = req.headers.get("cookie");
  if (!cookieHeader) {
    return false;
  }

  for (const part of cookieHeader.split(";")) {
    const eqIndex = part.indexOf("=");
    const name = (eqIndex === -1 ? part : part.slice(0, eqIndex)).trim();
    if (name.startsWith("sb-")) {
      return true;
    }
  }

  return false;
}

function extractClientIp(req: Request): string {
  const isVercel = process.env.VERCEL === "1" || process.env.VERCEL === "true";
  const trustProxyHeaders =
    process.env.TRUST_PROXY_HEADERS === "1" || process.env.TRUST_PROXY_HEADERS === "true";
  const isProduction = process.env.NODE_ENV === "production";

  let candidates: Array<string | undefined>;

  if (isVercel) {
    // On Vercel Edge, x-vercel-forwarded-for and x-real-ip are set authoritatively by the edge proxy.
    candidates = [
      req.headers.get("x-vercel-forwarded-for")?.split(",")[0]?.trim(),
      req.headers.get("x-real-ip")?.trim(),
    ];
  } else if (isProduction) {
    if (!trustProxyHeaders) {
      // In non-Vercel production without explicit trusted proxy configuration, never trust client-spoofable forwarded headers.
      return "unknown";
    }

    const configuredHeader = process.env.TRUSTED_PROXY_IP_HEADER?.trim().toLowerCase();
    if (configuredHeader) {
      if (!Object.hasOwn(ALLOWED_TRUSTED_IP_HEADERS, configuredHeader)) {
        return "unknown";
      }
      if (configuredHeader === "x-forwarded-for") {
        candidates = [
          extractRightmostValidIp(req.headers.get("x-forwarded-for"), parseTrustedProxyHops()),
        ];
      } else {
        candidates = [req.headers.get(configuredHeader)?.trim()];
      }
    } else {
      // Non-Vercel TRUST_PROXY_HEADERS mode: never trust x-vercel-forwarded-for or leftmost x-forwarded-for.
      candidates = [
        req.headers.get("cf-connecting-ip")?.trim(),
        req.headers.get("x-real-ip")?.trim(),
        extractRightmostValidIp(req.headers.get("x-forwarded-for"), parseTrustedProxyHops()),
      ];
    }
  } else {
    candidates = [
      req.headers.get("x-vercel-forwarded-for")?.split(",")[0]?.trim(),
      req.headers.get("cf-connecting-ip")?.split(",")[0]?.trim(),
      req.headers.get("x-real-ip")?.trim(),
      req.headers.get("x-forwarded-for")?.split(",")[0]?.trim(),
    ];
  }

  for (const candidate of candidates) {
    if (candidate && isIP(candidate) !== 0) {
      return candidate;
    }
  }

  return "unknown";
}

export function clientIpHash(req: Request): string {
  const ip = extractClientIp(req);
  return hashValueWithSalt(ip, getRateLimitSalt());
}

export function verifyHmacSignature(
  payload: string,
  signatureHex: string,
  timestampHeader: string,
  secret: string,
  maxSkewSeconds = 300,
): boolean {
  if (
    !secret ||
    !signatureHex ||
    !timestampHeader ||
    !Number.isFinite(maxSkewSeconds) ||
    maxSkewSeconds <= 0
  ) {
    return false;
  }

  const normalizedTs = timestampHeader.trim();
  if (!/^\d+$/.test(normalizedTs)) {
    return false;
  }

  const timestampSec = Number(normalizedTs);
  if (!Number.isSafeInteger(timestampSec) || timestampSec <= 0) {
    return false;
  }

  const nowSec = Math.floor(Date.now() / 1000);
  if (Math.abs(nowSec - timestampSec) > maxSkewSeconds) {
    return false;
  }

  const normalizedSig = signatureHex
    .trim()
    .replace(/^sha256=/i, "")
    .toLowerCase();
  if (
    normalizedSig.length === 0 ||
    normalizedSig.length % 2 !== 0 ||
    !/^[0-9a-f]+$/.test(normalizedSig)
  ) {
    return false;
  }

  const expectedDigest = createHmac("sha256", secret)
    .update(normalizedTs)
    .update(".")
    .update(payload)
    .digest();
  const actualDigest = Buffer.from(normalizedSig, "hex");

  if (expectedDigest.length !== actualDigest.length) {
    return false;
  }

  return timingSafeEqual(expectedDigest, actualDigest);
}

export function buildOriginErrorResponse(reason: string, requestId?: string) {
  return apiError({
    code: "INVALID_ORIGIN",
    message: "Permintaan berasal dari domain yang tidak diizinkan.",
    requestId,
    details: { reason },
  });
}
