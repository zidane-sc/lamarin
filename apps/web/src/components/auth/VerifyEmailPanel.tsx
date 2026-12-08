"use client";

import { AlertTriangle, CircleCheck, LoaderCircle, MailCheck } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { Chip } from "@/components/ui/Chip";
import { isGoogleOAuthEnabled } from "@/lib/auth/client-config";
import { createBrowserSupabaseClient } from "@/lib/supabase/browser";
import { isValidEmail } from "@/lib/validation/auth";
import { GoogleOAuthButton } from "./GoogleOAuthButton";
import { useCooldown } from "./useCooldown";

export interface VerifyEmailPanelProps {
  email: string;
  sent?: boolean;
  cspNonce?: string | null;
}

interface ResendApiResponse {
  data?: {
    sent?: boolean;
  };
  error?: {
    code?: string;
    message?: string;
  };
}

const VERIFICATION_STEPS = [
  "1. Buka inbox atau folder Spam / Promosi",
  "2. Klik tombol Konfirmasi Alamat Email (berlaku 60 menit)",
  "3. Kamu akan otomatis masuk ke AI CV Review",
] as const;

export function VerifyEmailPanel({ email, sent = false, cspNonce = null }: VerifyEmailPanelProps) {
  const router = useRouter();
  const initialEmail = email.trim().toLowerCase();
  const [targetEmail, setTargetEmail] = useState(initialEmail);
  const { cooldown, startCooldown } = useCooldown(sent ? 60 : 0);
  const [isResending, setIsResending] = useState(false);
  const [isGoogleLoading, setIsGoogleLoading] = useState(false);
  const [isNavigatingOut, setIsNavigatingOut] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);

  const isBusy = isResending || isGoogleLoading || isNavigatingOut;

  async function handleResendVerification() {
    if (isBusy || cooldown > 0) {
      return;
    }

    const normalizedEmail = targetEmail.trim().toLowerCase();
    if (!isValidEmail(normalizedEmail)) {
      setFeedback({
        type: "error",
        message: "Masukkan alamat email yang valid untuk mengirim ulang tautan verifikasi.",
      });
      return;
    }

    setFeedback(null);
    setIsResending(true);

    try {
      const response = await fetch("/api/auth/resend-verification", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ email: normalizedEmail }),
      });

      let payload: ResendApiResponse | null = null;
      try {
        payload = (await response.json()) as ResendApiResponse;
      } catch {
        payload = null;
      }

      if (response.status === 429) {
        const retryHeader = response.headers.get("Retry-After");
        const parsedRetry = retryHeader ? Number.parseInt(retryHeader, 10) : Number.NaN;
        const retrySeconds =
          Number.isFinite(parsedRetry) && parsedRetry > 0 ? Math.min(parsedRetry, 3600) : 60;
        startCooldown(retrySeconds);
        setFeedback({
          type: "error",
          message:
            payload?.error?.message ??
            "Permintaan terlalu cepat. Tunggu sebentar sebelum mengirim ulang email verifikasi.",
        });
        setIsResending(false);
        return;
      }

      if (!response.ok || payload?.error || payload?.data?.sent !== true) {
        setFeedback({
          type: "error",
          message:
            payload?.error?.message ??
            "Gagal mengirim ulang email verifikasi. Coba beberapa saat lagi.",
        });
        setIsResending(false);
        return;
      }

      startCooldown(60);
      setFeedback({
        type: "success",
        message: `Email verifikasi baru telah dikirim ke ${normalizedEmail}. Cek inbox atau folder Spam/Promosi.`,
      });
      setIsResending(false);
    } catch {
      setFeedback({
        type: "error",
        message: "Terjadi gangguan jaringan saat mengirim ulang email verifikasi.",
      });
      setIsResending(false);
    }
  }

  async function handleSignOutAndNavigate(destination: "/login" | "/login?tab=register") {
    if (isBusy) {
      return;
    }
    setFeedback(null);
    setIsNavigatingOut(true);

    try {
      const supabase = createBrowserSupabaseClient();
      await supabase.auth.signOut();
    } catch {
      // Proceed to destination even if client session cookie is already absent
    } finally {
      setIsNavigatingOut(false);
      router.push(destination);
      router.refresh();
    }
  }

  return (
    <div className="mx-auto w-full max-w-[540px] rounded-[12px] border border-[#E5E7EB] bg-white p-6 shadow-card sm:p-8">
      <div className="flex items-center gap-3">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[10px] border border-[#FDE68A] bg-[#FFFBEB] text-[#B45309]">
          <MailCheck className="h-5 w-5" aria-hidden="true" />
        </span>
        <div>
          <Chip variant="amber">Belum Terverifikasi</Chip>
          <h1 className="mt-1.5 text-[22px] font-bold leading-[1.25] tracking-[-0.02em] text-[#111827] sm:text-[24px]">
            Verifikasi Email untuk Melanjutkan
          </h1>
        </div>
      </div>

      <p className="mt-3 text-sm leading-relaxed text-[#334155]">
        Kami menjaga keamanan fitur AI CV Review, pencarian bahasa alami, dan pelacak lamaran agar
        hanya diakses akun email yang terkonfirmasi.
      </p>

      <div className="mt-5 rounded-[10px] border border-[#E5E7EB] bg-[#F9FAFB] p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-semibold uppercase tracking-wide text-[#5B6779]">
            Alamat Email
          </span>
          <Chip variant="amber">Belum Terverifikasi</Chip>
        </div>

        {initialEmail ? (
          <p className="mt-2 break-all text-sm font-semibold text-[#111827]">{initialEmail}</p>
        ) : (
          <div className="mt-2.5">
            <label htmlFor="verify-email-input" className="sr-only">
              Alamat Email Terdaftar
            </label>
            <input
              id="verify-email-input"
              type="email"
              value={targetEmail}
              onChange={(event) => setTargetEmail(event.target.value)}
              disabled={isBusy}
              placeholder="Masukkan email yang kamu daftarkan"
              className="min-h-[44px] w-full rounded-[9px] border border-[#CBD5E1] bg-white px-3.5 text-sm text-[#111827] placeholder:text-[#5B6779]/80 focus:border-[#0F766E] focus:outline-none focus:ring-2 focus:ring-[#0F766E]/15 disabled:bg-[#F9FAFB]"
            />
          </div>
        )}
      </div>

      <ol className="mt-5 space-y-2.5">
        {VERIFICATION_STEPS.map((step) => (
          <li
            key={step}
            className="rounded-[9px] border border-[#E5E7EB] bg-white px-4 py-3 text-sm font-medium text-[#334155]"
          >
            {step}
          </li>
        ))}
      </ol>

      {feedback ? (
        <div
          role={feedback.type === "error" ? "alert" : "status"}
          className={
            feedback.type === "success"
              ? "mt-5 flex items-start gap-2.5 rounded-[9px] border border-[#99F6E4] bg-[#F0FDFA] p-3.5 text-sm leading-relaxed text-[#0F766E]"
              : "mt-5 flex items-start gap-2.5 rounded-[9px] border border-[#FECDD3] bg-[#FFF1F2] p-3.5 text-sm leading-relaxed text-[#BE123C]"
          }
        >
          {feedback.type === "success" ? (
            <CircleCheck className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          ) : (
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          )}
          <span>{feedback.message}</span>
        </div>
      ) : null}

      <div className="mt-6 space-y-3">
        <Button
          type="button"
          variant="primary"
          size="lg"
          disabled={isBusy || cooldown > 0}
          onClick={handleResendVerification}
          className="min-h-[44px] w-full rounded-[9px]"
        >
          {isResending ? (
            <>
              <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />
              <span>Mengirim ulang email...</span>
            </>
          ) : cooldown > 0 ? (
            <span>
              Kirim Ulang dalam <span className="tnum-strict">{cooldown}</span> dtk
            </span>
          ) : (
            <span>Kirim Ulang Email Verifikasi →</span>
          )}
        </Button>

        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          <Button
            type="button"
            variant="secondary"
            size="lg"
            disabled={isBusy}
            onClick={() => handleSignOutAndNavigate("/login?tab=register")}
            className="min-h-[44px] w-full rounded-[9px]"
          >
            Ganti Email
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="lg"
            disabled={isBusy}
            onClick={() => handleSignOutAndNavigate("/login")}
            className="min-h-[44px] w-full rounded-[9px] border border-[#E5E7EB]"
          >
            Halaman Masuk
          </Button>
        </div>
      </div>

      {isGoogleOAuthEnabled() ? (
        <div className="mt-6 border-t border-[#E5E7EB] pt-5">
          <p className="text-sm font-semibold text-[#111827]">Butuh masuk lebih cepat?</p>
          <p className="mt-1 text-xs leading-relaxed text-[#5B6779]">
            Masuk dengan akun Google otomatis memverifikasi email tanpa perlu menunggu inbox.
          </p>
          <GoogleOAuthButton
            nextPath="/cv"
            disabled={isResending || isNavigatingOut}
            cspNonce={cspNonce}
            className="mt-3"
            onBeforeRedirect={() => setFeedback(null)}
            onLoadingChange={setIsGoogleLoading}
            onError={(message) => setFeedback({ type: "error", message })}
          />
        </div>
      ) : null}
    </div>
  );
}
