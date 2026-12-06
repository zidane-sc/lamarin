import "server-only";

import { randomBytes, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { getRateLimitSalt, hashValueWithSalt } from "@/lib/security";
import { safeRedirectPath } from "@/lib/security/url";
import { createServerSupabaseClient, hasSupabasePublicEnv } from "@/lib/supabase/server";

export const ALLOWED_OTP_TYPES = ["signup", "recovery", "email", "email_change"] as const;
export type AllowedOtpType = (typeof ALLOWED_OTP_TYPES)[number];

export const OTP_PENDING_COOKIE_NAME = "lamarin_otp_pending" as const;
export const RECOVERY_PROOF_COOKIE_NAME = "lamarin_pw_recovery" as const;

export const OTP_PENDING_TTL_SECONDS = 300 as const;
export const RECOVERY_PROOF_TTL_SECONDS = 900 as const;

export interface PendingOtpPayload {
  tokenHash: string;
  type: AllowedOtpType;
  next: string;
  csrf: string;
  exp: number;
}

export function isAllowedOtpType(rawType: string | null | undefined): rawType is AllowedOtpType {
  return (ALLOWED_OTP_TYPES as readonly string[]).includes(rawType ?? "");
}

export function isSecureCookieContext(appOrigin?: string | null): boolean {
  return (
    process.env.NODE_ENV === "production" ||
    Boolean(process.env.VERCEL) ||
    Boolean(appOrigin?.startsWith("https://"))
  );
}

export function buildAuthCookieOptions(secure: boolean, maxAgeSeconds: number) {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure,
    path: "/",
    maxAge: maxAgeSeconds,
  };
}

export function verifySecretTokenConstantTime(expected: string, actual: string): boolean {
  if (!expected || !actual) {
    return false;
  }
  const expectedBuf = Buffer.from(expected, "utf8");
  const actualBuf = Buffer.from(actual, "utf8");
  if (expectedBuf.length !== actualBuf.length) {
    return false;
  }
  return timingSafeEqual(expectedBuf, actualBuf);
}

export function createPendingOtpCookieValue(input: {
  tokenHash: string;
  type: AllowedOtpType;
  next: string | null;
  nowSec?: number;
}): { cookieValue: string; payload: PendingOtpPayload } {
  const nowSec = input.nowSec ?? Math.floor(Date.now() / 1000);
  const defaultNext = input.type === "email_change" ? "/profile" : "/cv";
  const pinnedNext =
    input.type === "recovery" ? "/reset-password" : safeRedirectPath(input.next, defaultNext);
  const payload: PendingOtpPayload = {
    tokenHash: input.tokenHash,
    type: input.type,
    next: pinnedNext,
    csrf: randomBytes(24).toString("base64url"),
    exp: nowSec + OTP_PENDING_TTL_SECONDS,
  };

  const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const sig = hashValueWithSalt(`otp-pending:v1:${encoded}`, getRateLimitSalt());
  return {
    cookieValue: `${encoded}.${sig}`,
    payload,
  };
}

export function parsePendingOtpCookieValue(
  rawCookie: string | undefined,
  nowSec = Math.floor(Date.now() / 1000),
): PendingOtpPayload | null {
  if (!rawCookie) {
    return null;
  }

  const dotIndex = rawCookie.lastIndexOf(".");
  if (dotIndex <= 0 || dotIndex >= rawCookie.length - 1) {
    return null;
  }

  const encoded = rawCookie.slice(0, dotIndex);
  const providedSig = rawCookie.slice(dotIndex + 1);

  let expectedSig: string;
  try {
    expectedSig = hashValueWithSalt(`otp-pending:v1:${encoded}`, getRateLimitSalt());
  } catch {
    return null;
  }

  if (!verifySecretTokenConstantTime(expectedSig, providedSig)) {
    return null;
  }

  try {
    const parsed = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8")) as Partial<
      Record<keyof PendingOtpPayload, unknown>
    >;

    if (
      typeof parsed.tokenHash !== "string" ||
      parsed.tokenHash.trim().length === 0 ||
      !isAllowedOtpType(typeof parsed.type === "string" ? parsed.type : null) ||
      typeof parsed.next !== "string" ||
      typeof parsed.csrf !== "string" ||
      parsed.csrf.length < 16 ||
      typeof parsed.exp !== "number" ||
      !Number.isSafeInteger(parsed.exp) ||
      parsed.exp <= nowSec
    ) {
      return null;
    }

    const otpType = parsed.type as AllowedOtpType;
    const defaultNext = otpType === "email_change" ? "/profile" : "/cv";
    return {
      tokenHash: parsed.tokenHash.trim(),
      type: otpType,
      next: otpType === "recovery" ? "/reset-password" : safeRedirectPath(parsed.next, defaultNext),
      csrf: parsed.csrf,
      exp: parsed.exp,
    };
  } catch {
    return null;
  }
}

export function createRecoveryProofCookieValue(
  userId: string,
  nowSec = Math.floor(Date.now() / 1000),
): string {
  const normalizedUserId = userId.trim();
  const exp = nowSec + RECOVERY_PROOF_TTL_SECONDS;
  const body = `${normalizedUserId}.${exp}`;
  const sig = hashValueWithSalt(`pw-recovery:v1:${body}`, getRateLimitSalt());
  return `${body}.${sig}`;
}

export function verifyRecoveryProofCookieValue(
  rawCookie: string | undefined,
  expectedUserId: string,
  nowSec = Math.floor(Date.now() / 1000),
): boolean {
  if (!rawCookie || !expectedUserId.trim()) {
    return false;
  }

  const parts = rawCookie.split(".");
  if (parts.length !== 3) {
    return false;
  }

  const [cookieUserId, expRaw, providedSig] = parts;
  if (!cookieUserId || !expRaw || !providedSig || !/^\d+$/.test(expRaw)) {
    return false;
  }

  const exp = Number(expRaw);
  if (!Number.isSafeInteger(exp) || exp <= nowSec) {
    return false;
  }

  if (!verifySecretTokenConstantTime(expectedUserId.trim(), cookieUserId)) {
    return false;
  }

  let expectedSig: string;
  try {
    expectedSig = hashValueWithSalt(`pw-recovery:v1:${cookieUserId}.${expRaw}`, getRateLimitSalt());
  } catch {
    return false;
  }

  return verifySecretTokenConstantTime(expectedSig, providedSig);
}

export async function hasValidRecoverySession(userId: string): Promise<boolean> {
  const normalizedUserId = userId.trim();
  if (!normalizedUserId) {
    return false;
  }

  try {
    const cookieStore = await cookies();
    const rawProof = cookieStore.get(RECOVERY_PROOF_COOKIE_NAME)?.value;
    if (verifyRecoveryProofCookieValue(rawProof, normalizedUserId)) {
      return true;
    }
  } catch {
    // Fall through to Supabase AMR inspection if cookies() is unavailable.
  }

  if (!hasSupabasePublicEnv()) {
    return false;
  }

  try {
    const supabase = await createServerSupabaseClient();
    const mfaClient = supabase.auth.mfa;
    if (!mfaClient || typeof mfaClient.getAuthenticatorAssuranceLevel !== "function") {
      return false;
    }
    const { data, error } = await mfaClient.getAuthenticatorAssuranceLevel();
    if (error || !data?.currentAuthenticationMethods) {
      return false;
    }
    return data.currentAuthenticationMethods.some((entry) =>
      typeof entry === "string" ? entry === "recovery" : entry?.method === "recovery",
    );
  } catch {
    return false;
  }
}
