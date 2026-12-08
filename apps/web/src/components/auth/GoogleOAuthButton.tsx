"use client";

import { LoaderCircle } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/Button";
import { cn } from "@/components/ui/cn";
import { getGoogleClientId } from "@/lib/auth/client-config";
import { safeRedirectPath } from "@/lib/security/url";
import { createBrowserSupabaseClient } from "@/lib/supabase/browser";
import { formatSupabaseAuthError, isBannedAuthError } from "./authErrors";

const GOOGLE_GSI_SCRIPT_URL = "https://accounts.google.com/gsi/client?hl=id";
const GOOGLE_GSI_LOAD_TIMEOUT_MS = 8000;

interface GoogleCredentialResponse {
  credential?: string;
  select_by?: string;
  state?: string;
}

interface GoogleIdConfiguration {
  client_id: string;
  callback: (response: GoogleCredentialResponse) => void;
  nonce?: string;
  ux_mode?: "popup" | "redirect";
  context?: "signin" | "signup" | "use";
  use_fedcm_for_button?: boolean;
  itp_support?: boolean;
}

interface GsiButtonConfiguration {
  type?: "standard" | "icon";
  theme?: "outline" | "filled_blue" | "filled_black" | "outline_dark";
  size?: "large" | "medium" | "small";
  text?: "signin_with" | "signup_with" | "continue_with" | "signin";
  shape?: "rectangular" | "pill" | "circle" | "square";
  logo_alignment?: "left" | "center";
  width?: number | string;
  locale?: string;
}

interface GoogleAccountsIdApi {
  initialize: (config: GoogleIdConfiguration) => void;
  renderButton: (parent: HTMLElement, options: GsiButtonConfiguration) => void;
}

type GoogleIdentityWindow = Window & {
  google?: {
    accounts?: {
      id?: GoogleAccountsIdApi;
    };
  };
};

export function GoogleLogoIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" className="shrink-0">
      <path
        fill="#4285F4"
        d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.3 0 6.08-1.09 8.11-2.96l-3.88-3.05c-1.08.73-2.47 1.16-4.23 1.16-3.25 0-6.01-2.19-7-5.14H1.01v3.14C3.03 21.17 7.18 24 12 24Z"
      />
      <path
        fill="#FBBC05"
        d="M5 14.01c-.25-.73-.39-1.51-.39-2.31s.14-1.58.39-2.31V6.25H1.01A11.96 11.96 0 0 0 0 11.7c0 1.93.46 3.75 1.01 5.45L5 14.01Z"
      />
      <path
        fill="#EA4335"
        d="M12 4.75c1.8 0 3.41.62 4.68 1.83l3.51-3.51C18.07 1.19 15.3 0 12 0 7.18 0 3.03 2.83 1.01 6.25L5 9.39c.99-2.95 3.75-4.64 7-4.64Z"
      />
    </svg>
  );
}

export function formatGoogleAuthError(message: string, code?: string): string {
  if (isBannedAuthError(message, code)) {
    return formatSupabaseAuthError(message, "login", code);
  }
  const lowered = message.toLowerCase();
  if (lowered.includes("too many requests") || lowered.includes("rate limit")) {
    return "Terlalu banyak percobaan dalam waktu singkat. Tunggu sebentar lalu coba lagi.";
  }
  return "Gagal menghubungkan ke Google. Silakan coba beberapa saat lagi.";
}

export async function generateGoogleOAuthNoncePair(): Promise<{
  rawNonce: string;
  hashedNonce: string;
}> {
  if (
    typeof crypto === "undefined" ||
    typeof crypto.getRandomValues !== "function" ||
    !crypto.subtle
  ) {
    throw new Error("Web Crypto subtle digest is unavailable.");
  }

  const randomBytes = new Uint8Array(32);
  crypto.getRandomValues(randomBytes);
  const rawNonce = btoa(String.fromCharCode(...randomBytes));
  const encodedNonce = new TextEncoder().encode(rawNonce);
  const digestBuffer = await crypto.subtle.digest("SHA-256", encodedNonce);
  const hashedNonce = Array.from(new Uint8Array(digestBuffer))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");

  return { rawNonce, hashedNonce };
}

function resolveDocumentScriptNonce(fallbackNonce?: string | null): string | null {
  if (typeof document !== "undefined") {
    const existingWithNonce = document.querySelector<HTMLScriptElement>("script[nonce]");
    const domNonce = existingWithNonce?.nonce || existingWithNonce?.getAttribute("nonce");
    if (domNonce && domNonce.trim().length > 0) {
      return domNonce.trim();
    }
  }
  const cleanFallback = fallbackNonce?.trim();
  return cleanFallback && cleanFallback.length > 0 ? cleanFallback : null;
}

function loadGoogleGsiScript(cspNonce?: string | null): Promise<boolean> {
  if (typeof window === "undefined" || typeof document === "undefined") {
    return Promise.resolve(false);
  }

  const gsiWindow = window as GoogleIdentityWindow;
  if (gsiWindow.google?.accounts?.id) {
    return Promise.resolve(true);
  }

  return new Promise((resolve) => {
    let settled = false;
    const finish = (ok: boolean) => {
      if (settled) {
        return;
      }
      settled = true;
      window.clearTimeout(timeoutId);
      resolve(ok);
    };

    const timeoutId = window.setTimeout(() => {
      finish(Boolean((window as GoogleIdentityWindow).google?.accounts?.id));
    }, GOOGLE_GSI_LOAD_TIMEOUT_MS);

    const existing = document.querySelector<HTMLScriptElement>(
      `script[data-lamarin-google-gsi="1"]`,
    );
    if (existing) {
      if (existing.dataset.lamarinGsiError === "1") {
        finish(false);
        return;
      }
      if ((window as GoogleIdentityWindow).google?.accounts?.id) {
        finish(true);
        return;
      }
      existing.addEventListener(
        "load",
        () => finish(Boolean((window as GoogleIdentityWindow).google?.accounts?.id)),
        { once: true },
      );
      existing.addEventListener("error", () => finish(false), { once: true });
      return;
    }

    const script = document.createElement("script");
    const activeNonce = resolveDocumentScriptNonce(cspNonce);
    if (activeNonce) {
      script.nonce = activeNonce;
      script.setAttribute("nonce", activeNonce);
    }
    script.src = GOOGLE_GSI_SCRIPT_URL;
    script.async = true;
    script.defer = true;
    script.dataset.lamarinGoogleGsi = "1";
    script.onload = () => {
      finish(Boolean((window as GoogleIdentityWindow).google?.accounts?.id));
    };
    script.onerror = () => {
      script.dataset.lamarinGsiError = "1";
      finish(false);
    };
    document.head.appendChild(script);
  });
}

function computeGsiButtonWidth(wrapperWidth: number): number {
  if (!Number.isFinite(wrapperWidth) || wrapperWidth <= 0) {
    return 374;
  }
  return Math.min(Math.max(Math.floor(wrapperWidth), 240), 400);
}

export async function signInWithGoogleIdTokenSession(params: {
  credential: string;
  rawNonce: string;
  nextPath: string;
  navigate?: (url: string) => void;
}): Promise<{ ok: true } | { ok: false; message: string }> {
  const token = params.credential.trim();
  if (!token || !params.rawNonce) {
    return {
      ok: false,
      message: "Respons autentikasi Google tidak lengkap. Silakan coba lagi.",
    };
  }

  try {
    const supabase = createBrowserSupabaseClient();
    const { data, error } = await supabase.auth.signInWithIdToken({
      provider: "google",
      token,
      nonce: params.rawNonce,
    });

    if (error) {
      return {
        ok: false,
        message: formatGoogleAuthError(error.message, error.code),
      };
    }

    const navigate = params.navigate ?? ((url: string) => window.location.assign(url));
    if (!data.user?.email_confirmed_at) {
      const emailParam = data.user?.email ? `?email=${encodeURIComponent(data.user.email)}` : "";
      navigate(`/verify-email${emailParam}`);
      return { ok: true };
    }

    const safeNext = safeRedirectPath(params.nextPath, "/cv");
    navigate(safeNext);
    return { ok: true };
  } catch {
    return {
      ok: false,
      message:
        "Layanan autentikasi belum tersedia saat ini. Periksa koneksi internetmu atau coba lagi.",
    };
  }
}

export interface GoogleOAuthButtonProps {
  nextPath?: string;
  disabled?: boolean;
  label?: string;
  className?: string;
  cspNonce?: string | null;
  googleClientId?: string | null;
  onLoadingChange?: (loading: boolean) => void;
  onError?: (message: string) => void;
  onBeforeRedirect?: () => void;
}

export function GoogleOAuthButton({
  nextPath = "/cv",
  disabled = false,
  label = "Lanjutkan dengan Google",
  className,
  cspNonce = null,
  googleClientId = null,
  onLoadingChange,
  onError,
  onBeforeRedirect,
}: GoogleOAuthButtonProps) {
  const resolvedClientId = googleClientId?.trim() || getGoogleClientId();
  const [isLoading, setIsLoading] = useState(false);
  const [gisReady, setGisReady] = useState(false);
  const [gisUnavailable, setGisUnavailable] = useState(() => !resolvedClientId);

  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const gisContainerRef = useRef<HTMLDivElement | null>(null);
  const rawNonceRef = useRef<string | null>(null);
  const lastRenderedWidthRef = useRef<number>(0);
  const isSigningInRef = useRef(false);

  const latestPropsRef = useRef({
    nextPath,
    onBeforeRedirect,
    onLoadingChange,
    onError,
  });
  latestPropsRef.current = {
    nextPath,
    onBeforeRedirect,
    onLoadingChange,
    onError,
  };

  useEffect(() => {
    if (!resolvedClientId) {
      setGisUnavailable(true);
      setGisReady(false);
      return;
    }

    let cancelled = false;

    async function setupGoogleIdentity() {
      try {
        const [{ rawNonce, hashedNonce }, scriptLoaded] = await Promise.all([
          generateGoogleOAuthNoncePair(),
          loadGoogleGsiScript(cspNonce),
        ]);
        if (cancelled) {
          return;
        }

        const googleId = (window as GoogleIdentityWindow).google?.accounts?.id;
        const container = gisContainerRef.current;
        if (!scriptLoaded || !googleId || !container) {
          setGisUnavailable(true);
          setGisReady(false);
          return;
        }

        rawNonceRef.current = rawNonce;

        googleId.initialize({
          client_id: resolvedClientId as string,
          nonce: hashedNonce,
          ux_mode: "popup",
          context: "signin",
          use_fedcm_for_button: true,
          itp_support: true,
          callback: async (response: GoogleCredentialResponse) => {
            if (cancelled || isSigningInRef.current) {
              return;
            }
            const activeRawNonce = rawNonceRef.current;
            if (!response.credential || !activeRawNonce) {
              latestPropsRef.current.onError?.(
                "Autentikasi Google dibatalkan atau respons tidak lengkap. Silakan coba lagi.",
              );
              void setupGoogleIdentity();
              return;
            }

            isSigningInRef.current = true;
            latestPropsRef.current.onBeforeRedirect?.();
            setIsLoading(true);
            latestPropsRef.current.onLoadingChange?.(true);

            const result = await signInWithGoogleIdTokenSession({
              credential: response.credential,
              rawNonce: activeRawNonce,
              nextPath: latestPropsRef.current.nextPath,
            });

            if (cancelled) {
              return;
            }

            if (!result.ok) {
              isSigningInRef.current = false;
              setIsLoading(false);
              latestPropsRef.current.onLoadingChange?.(false);
              latestPropsRef.current.onError?.(result.message);
              void setupGoogleIdentity();
            }
          },
        });

        const width = computeGsiButtonWidth(
          wrapperRef.current?.clientWidth ?? container.parentElement?.clientWidth ?? 374,
        );
        lastRenderedWidthRef.current = width;
        container.innerHTML = "";
        googleId.renderButton(container, {
          type: "standard",
          theme: "outline",
          size: "large",
          text: "continue_with",
          shape: "rectangular",
          logo_alignment: "center",
          locale: "id",
          width,
        });

        setGisUnavailable(false);
        setGisReady(true);
      } catch {
        if (!cancelled) {
          setGisUnavailable(true);
          setGisReady(false);
        }
      }
    }

    void setupGoogleIdentity();

    return () => {
      cancelled = true;
    };
  }, [resolvedClientId, cspNonce]);

  useEffect(() => {
    if (!gisReady || gisUnavailable || typeof ResizeObserver === "undefined") {
      return;
    }

    const wrapper = wrapperRef.current;
    const container = gisContainerRef.current;
    const googleId = (window as GoogleIdentityWindow).google?.accounts?.id;
    if (!wrapper || !container || !googleId) {
      return;
    }

    const observer = new ResizeObserver((entries) => {
      const entryWidth = entries[0]?.contentRect.width ?? wrapper.clientWidth;
      const nextWidth = computeGsiButtonWidth(entryWidth);
      if (Math.abs(nextWidth - lastRenderedWidthRef.current) < 12) {
        return;
      }
      lastRenderedWidthRef.current = nextWidth;
      container.innerHTML = "";
      googleId.renderButton(container, {
        type: "standard",
        theme: "outline",
        size: "large",
        text: "continue_with",
        shape: "rectangular",
        logo_alignment: "center",
        locale: "id",
        width: nextWidth,
      });
    });

    observer.observe(wrapper);
    return () => observer.disconnect();
  }, [gisReady, gisUnavailable]);

  async function handleFallbackOAuthSignIn() {
    if (disabled || isLoading) {
      return;
    }

    onBeforeRedirect?.();
    setIsLoading(true);
    onLoadingChange?.(true);

    try {
      const supabase = createBrowserSupabaseClient();
      const safeNext = safeRedirectPath(nextPath, "/cv");
      const redirectTo = `${window.location.origin}/auth/callback?next=${encodeURIComponent(safeNext)}`;
      const { error } = await supabase.auth.signInWithOAuth({
        provider: "google",
        options: {
          redirectTo,
        },
      });

      if (error) {
        onError?.(formatGoogleAuthError(error.message, error.code));
        setIsLoading(false);
        onLoadingChange?.(false);
      }
    } catch {
      onError?.(
        "Layanan autentikasi belum tersedia saat ini. Periksa koneksi internetmu atau coba lagi.",
      );
      setIsLoading(false);
      onLoadingChange?.(false);
    }
  }

  const showFallbackButton = gisUnavailable || !gisReady || isLoading;

  return (
    <div ref={wrapperRef} className={cn("w-full", className)}>
      {resolvedClientId && !gisUnavailable ? (
        <div
          ref={gisContainerRef}
          inert={disabled || isLoading || !gisReady || undefined}
          aria-disabled={disabled || isLoading || !gisReady || undefined}
          className={cn(
            "flex min-h-[44px] w-full items-center justify-center overflow-hidden rounded-[9px]",
            (!gisReady || isLoading) && "hidden",
            disabled && "pointer-events-none opacity-60",
          )}
        />
      ) : null}

      {showFallbackButton ? (
        <Button
          type="button"
          variant="secondary"
          size="lg"
          disabled={
            disabled || isLoading || (!gisUnavailable && Boolean(resolvedClientId) && !gisReady)
          }
          onClick={gisUnavailable ? handleFallbackOAuthSignIn : undefined}
          className="min-h-[44px] w-full rounded-[9px] border-[#CBD5E1] font-semibold text-[#111827] hover:bg-[#F9FAFB]"
        >
          {isLoading ? (
            <>
              <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />
              <span>Menghubungkan akun Google...</span>
            </>
          ) : (
            <>
              <GoogleLogoIcon />
              <span>{label}</span>
            </>
          )}
        </Button>
      ) : null}
    </div>
  );
}
