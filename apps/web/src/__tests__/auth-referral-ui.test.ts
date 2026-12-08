import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { useRouterMock } = vi.hoisted(() => ({
  useRouterMock: vi.fn(() => ({
    push: vi.fn(),
    replace: vi.fn(),
    refresh: vi.fn(),
  })),
}));

vi.mock("next/navigation", () => ({
  useRouter: useRouterMock,
}));

vi.mock("@/lib/supabase/browser", () => ({
  createBrowserSupabaseClient: () => ({
    auth: {
      signInWithPassword: vi.fn(),
      signUp: vi.fn(),
      signInWithOAuth: vi.fn(),
      signInWithIdToken: vi.fn(),
    },
  }),
}));

import { AuthPanel } from "@/components/auth/AuthPanel";
import { RegisterForm } from "@/components/auth/RegisterForm";
import {
  clearPendingReferralCode,
  isValidReferralCode,
  normalizeReferralCode,
  PENDING_REFERRAL_STORAGE_KEY,
  readPendingReferralCode,
  savePendingReferralCode,
  syncPendingReferralCode,
} from "@/lib/credits/client";

function createStorageMock() {
  const store = new Map<string, string>();
  return {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      store.set(key, String(value));
    },
    removeItem: (key: string) => {
      store.delete(key);
    },
    clear: () => {
      store.clear();
    },
  };
}

describe("Auth referral code persistence & AuthPanel/RegisterForm UI", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("NEXT_PUBLIC_GOOGLE_LOGIN_ENABLED", "true");
    vi.stubEnv("NEXT_PUBLIC_GOOGLE_CLIENT_ID", "12345-test.apps.googleusercontent.com");
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("normalizes, validates, and syncs pending referral codes to localStorage", () => {
    const localStorageMock = createStorageMock();
    vi.stubGlobal("window", { localStorage: localStorageMock });

    expect(normalizeReferralCode("  lmr-ab12cd  ")).toBe("LMR-AB12CD");
    expect(isValidReferralCode("lmr-ab12cd")).toBe(true);
    expect(isValidReferralCode("LMR-12")).toBe(false);
    expect(isValidReferralCode("SALAH")).toBe(false);

    expect(syncPendingReferralCode(" lmr-xy98zt ")).toBe("saved");
    expect(localStorageMock.getItem(PENDING_REFERRAL_STORAGE_KEY)).toBe("LMR-XY98ZT");
    expect(readPendingReferralCode()).toBe("LMR-XY98ZT");

    // Partial/invalid edit clears stale pending code so unintended codes aren't applied
    expect(syncPendingReferralCode("LMR-XY")).toBe("cleared");
    expect(readPendingReferralCode()).toBeNull();

    savePendingReferralCode("LMR-VALID1");
    expect(readPendingReferralCode()).toBe("LMR-VALID1");

    expect(syncPendingReferralCode("")).toBe("cleared");
    expect(readPendingReferralCode()).toBeNull();

    savePendingReferralCode("LMR-VALID2");
    clearPendingReferralCode();
    expect(readPendingReferralCode()).toBeNull();
  });

  it("renders collapsed 'Punya kode referral?' toggle on login & register tabs when no code is present", () => {
    const loginHtml = renderToStaticMarkup(
      createElement(AuthPanel, {
        initialTab: "login",
        nextPath: "/cv",
      }),
    );

    expect(loginHtml).toContain("Lanjutkan dengan Google");
    expect(loginHtml).toContain("Punya kode referral?");
    expect(loginHtml).not.toContain('id="auth-google-referral"');

    const registerHtml = renderToStaticMarkup(
      createElement(AuthPanel, {
        initialTab: "register",
        nextPath: "/cv",
      }),
    );

    expect(registerHtml).toContain("Punya kode referral?");
    expect(registerHtml).toContain('id="auth-register-referral"');
    expect(registerHtml).not.toContain('id="auth-google-referral"');
  });

  it("renders active referral badge under Google button when valid initialReferralCode is supplied", () => {
    const loginHtml = renderToStaticMarkup(
      createElement(AuthPanel, {
        initialTab: "login",
        initialReferralCode: "lmr-ab12cd",
        nextPath: "/cv",
      }),
    );

    expect(loginHtml).toContain("Kode referral");
    expect(loginHtml).toContain("LMR-AB12CD");
    expect(loginHtml).toContain("aktif");
    expect(loginHtml).toContain("Ubah");

    const registerHtml = renderToStaticMarkup(
      createElement(AuthPanel, {
        initialTab: "register",
        initialReferralCode: "lmr-ab12cd",
        nextPath: "/cv",
      }),
    );

    expect(registerHtml).toContain("LMR-AB12CD");
    expect(registerHtml).toContain('id="auth-register-referral"');
    expect(registerHtml).toContain("siap ditautkan otomatis via Google maupun email");
    expect(registerHtml).not.toContain('id="auth-google-referral"');
  });

  it("opens top referral input and hides duplicate register input when initialReferralCode is invalid", () => {
    const registerHtml = renderToStaticMarkup(
      createElement(AuthPanel, {
        initialTab: "register",
        initialReferralCode: "SALAH",
        nextPath: "/cv",
      }),
    );

    expect(registerHtml).toContain('id="auth-google-referral"');
    expect(registerHtml).toContain('value="SALAH"');
    expect(registerHtml).toContain("Gunakan format LMR-AB12CD");
    expect(registerHtml).not.toContain('id="auth-register-referral"');
  });

  it("supports standalone RegisterForm SSR rendering with initialReferralCode", () => {
    const html = renderToStaticMarkup(
      createElement(RegisterForm, {
        email: "",
        onEmailChange: vi.fn(),
        safeNext: "/cv",
        initialReferralCode: "LMR-TEST99",
        isBusy: false,
        onSubmittingChange: vi.fn(),
        onError: vi.fn(),
      }),
    );

    expect(html).toContain('id="auth-register-referral"');
    expect(html).toContain('value="LMR-TEST99"');
    expect(html).toContain("siap ditautkan otomatis via Google maupun email");
  });
});
