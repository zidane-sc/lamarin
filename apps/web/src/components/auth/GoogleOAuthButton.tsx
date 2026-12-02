"use client";

import { LoaderCircle } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { cn } from "@/components/ui/cn";
import { safeRedirectPath } from "@/lib/security/url";
import { createBrowserSupabaseClient } from "@/lib/supabase/browser";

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

function formatOAuthError(message: string): string {
  const lowered = message.toLowerCase();
  if (lowered.includes("too many requests") || lowered.includes("rate limit")) {
    return "Terlalu banyak percobaan dalam waktu singkat. Tunggu sebentar lalu coba lagi.";
  }
  return "Gagal menghubungkan ke Google. Silakan coba beberapa saat lagi.";
}

export interface GoogleOAuthButtonProps {
  nextPath?: string;
  disabled?: boolean;
  label?: string;
  className?: string;
  onLoadingChange?: (loading: boolean) => void;
  onError?: (message: string) => void;
  onBeforeRedirect?: () => void;
}

export function GoogleOAuthButton({
  nextPath = "/cv",
  disabled = false,
  label = "Lanjutkan dengan Google",
  className,
  onLoadingChange,
  onError,
  onBeforeRedirect,
}: GoogleOAuthButtonProps) {
  const [isLoading, setIsLoading] = useState(false);

  async function handleGoogleSignIn() {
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
        onError?.(formatOAuthError(error.message));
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

  return (
    <Button
      type="button"
      variant="secondary"
      size="lg"
      disabled={disabled || isLoading}
      onClick={handleGoogleSignIn}
      className={cn(
        "min-h-[44px] w-full rounded-[9px] border-[#CBD5E1] font-semibold text-[#111827] hover:bg-[#F9FAFB]",
        className,
      )}
    >
      {isLoading ? (
        <>
          <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />
          <span>Mengalihkan ke Google...</span>
        </>
      ) : (
        <>
          <GoogleLogoIcon />
          <span>{label}</span>
        </>
      )}
    </Button>
  );
}
