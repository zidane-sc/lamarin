"use client";

export const CREDITS_UPDATED_EVENT = "lamarin:credits-updated";
export const AI_SEARCH_SKIP_CONFIRM_STORAGE_KEY = "lamarin_skip_ai_search_confirm_v1";
export const PENDING_REFERRAL_STORAGE_KEY = "lamarin_pending_referral_code_v1";

export function dispatchCreditsUpdated(balance: number): void {
  if (typeof window === "undefined" || !Number.isFinite(balance)) {
    return;
  }
  window.dispatchEvent(
    new CustomEvent<{ balance: number }>(CREDITS_UPDATED_EVENT, {
      detail: { balance: Math.max(0, Math.trunc(balance)) },
    }),
  );
}

export function getAiSearchConfirmSkipped(): boolean {
  if (typeof window === "undefined") {
    return false;
  }
  try {
    return window.sessionStorage.getItem(AI_SEARCH_SKIP_CONFIRM_STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

export function setAiSearchConfirmSkipped(skip: boolean): void {
  if (typeof window === "undefined") {
    return;
  }
  try {
    if (skip) {
      window.sessionStorage.setItem(AI_SEARCH_SKIP_CONFIRM_STORAGE_KEY, "1");
    } else {
      window.sessionStorage.removeItem(AI_SEARCH_SKIP_CONFIRM_STORAGE_KEY);
    }
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

export const REFERRAL_CODE_REGEX = /^LMR-[A-Z0-9]{6,10}$/;

export function normalizeReferralCode(code: string): string {
  return code.trim().toUpperCase();
}

export function isValidReferralCode(code: string): boolean {
  return REFERRAL_CODE_REGEX.test(normalizeReferralCode(code));
}

export function savePendingReferralCode(code: string): void {
  if (typeof window === "undefined") {
    return;
  }
  const clean = normalizeReferralCode(code);
  if (!REFERRAL_CODE_REGEX.test(clean)) {
    return;
  }
  try {
    window.localStorage.setItem(PENDING_REFERRAL_STORAGE_KEY, clean);
  } catch {
    // Ignore storage errors
  }
}

export function readPendingReferralCode(): string | null {
  if (typeof window === "undefined") {
    return null;
  }
  try {
    const raw = window.localStorage.getItem(PENDING_REFERRAL_STORAGE_KEY);
    if (!raw) {
      return null;
    }
    const clean = normalizeReferralCode(raw);
    return REFERRAL_CODE_REGEX.test(clean) ? clean : null;
  } catch {
    return null;
  }
}

export function clearPendingReferralCode(): void {
  if (typeof window === "undefined") {
    return;
  }
  try {
    window.localStorage.removeItem(PENDING_REFERRAL_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
}

export function syncPendingReferralCode(rawCode: string): "saved" | "cleared" {
  const clean = normalizeReferralCode(rawCode);
  if (REFERRAL_CODE_REGEX.test(clean)) {
    savePendingReferralCode(clean);
    return "saved";
  }
  clearPendingReferralCode();
  return "cleared";
}

export async function computeFileSha256Hex(file: Blob): Promise<string | null> {
  if (typeof window === "undefined" || !window.crypto?.subtle) {
    return null;
  }
  try {
    const buffer = await file.arrayBuffer();
    const digest = await window.crypto.subtle.digest("SHA-256", buffer);
    return Array.from(new Uint8Array(digest))
      .map((byte) => byte.toString(16).padStart(2, "0"))
      .join("");
  } catch {
    return null;
  }
}
