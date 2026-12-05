"use client";

import { AlertTriangle, ArrowLeft, Info, LoaderCircle, MailCheck } from "lucide-react";
import Link from "next/link";
import { type SyntheticEvent, useState } from "react";
import { Button } from "@/components/ui/Button";
import { Chip } from "@/components/ui/Chip";
import { createBrowserSupabaseClient } from "@/lib/supabase/browser";
import { isValidEmail } from "@/lib/validation/auth";
import { useCooldown } from "./useCooldown";

export function ForgotPasswordForm() {
  const [email, setEmail] = useState("");
  const [sentEmail, setSentEmail] = useState<string | null>(null);
  const { cooldown, startCooldown } = useCooldown(0);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  async function requestPasswordReset(targetEmail: string) {
    setErrorMessage(null);
    setIsSubmitting(true);

    try {
      const supabase = createBrowserSupabaseClient();
      const redirectTo = `${window.location.origin}/auth/confirm?type=recovery&next=/reset-password`;
      const { error } = await supabase.auth.resetPasswordForEmail(targetEmail, {
        redirectTo,
      });

      if (error) {
        const lowered = error.message.toLowerCase();
        if (lowered.includes("rate limit") || lowered.includes("too many requests")) {
          setErrorMessage("Terlalu banyak permintaan. Tunggu sebentar sebelum mencoba kembali.");
          if (cooldown <= 0) {
            startCooldown(60);
          }
        } else {
          setErrorMessage("Gagal mengirim tautan atur ulang. Pastikan alamat emailmu benar.");
        }
        setIsSubmitting(false);
        return;
      }

      setSentEmail(targetEmail);
      startCooldown(60);
      setIsSubmitting(false);
    } catch {
      setErrorMessage("Terjadi gangguan koneksi saat mengirim email. Silakan coba lagi.");
      setIsSubmitting(false);
    }
  }

  async function handleSubmit(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isSubmitting) {
      return;
    }

    const normalizedEmail = email.trim().toLowerCase();
    if (!isValidEmail(normalizedEmail)) {
      setErrorMessage("Masukkan alamat email yang valid.");
      return;
    }

    await requestPasswordReset(normalizedEmail);
  }

  async function handleResend() {
    if (!sentEmail || isSubmitting || cooldown > 0) {
      return;
    }
    await requestPasswordReset(sentEmail);
  }

  return (
    <div className="mx-auto w-full max-w-[460px] rounded-[12px] border border-[#E5E7EB] bg-white p-6 shadow-card sm:p-7">
      <Chip variant="teal">ATUR ULANG SANDI</Chip>
      <h1 className="mt-3.5 text-[24px] font-bold leading-[1.25] tracking-[-0.02em] text-[#111827]">
        Lupa Kata Sandi?
      </h1>
      <p className="mt-2 text-sm leading-relaxed text-[#334155]">
        Masukkan email akun LamarIn kamu. Kami akan mengirimkan tautan aman untuk membuat kata sandi
        baru.
      </p>

      {errorMessage ? (
        <div
          role="alert"
          className="mt-5 flex items-start gap-2.5 rounded-[9px] border border-[#FECDD3] bg-[#FFF1F2] p-3.5 text-sm leading-relaxed text-[#BE123C]"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{errorMessage}</span>
        </div>
      ) : null}

      {sentEmail ? (
        <div className="mt-5 space-y-4">
          <div className="rounded-[10px] border border-[#99F6E4] bg-[#F0FDFA] p-4">
            <div className="flex items-start gap-3">
              <MailCheck className="mt-0.5 h-5 w-5 shrink-0 text-[#0F766E]" aria-hidden="true" />
              <div className="space-y-1.5 text-sm leading-relaxed text-[#134E4A]">
                <p className="font-semibold text-[#111827]">Tautan atur ulang sudah dikirim</p>
                <p>
                  Periksa inbox atau folder Spam/Promosi pada email{" "}
                  <span className="break-all font-semibold text-[#111827]">{sentEmail}</span>.
                </p>
                <p className="text-xs text-[#0F766E]">
                  Tautan berlaku selama 60 menit sejak dikirim.
                </p>
              </div>
            </div>
          </div>

          <Button
            type="button"
            variant="secondary"
            size="lg"
            disabled={isSubmitting || cooldown > 0}
            onClick={handleResend}
            className="min-h-[44px] w-full rounded-[9px]"
          >
            {isSubmitting ? (
              <>
                <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />
                <span>Mengirim ulang...</span>
              </>
            ) : cooldown > 0 ? (
              <span>
                Kirim ulang dalam <span className="tnum-strict">{cooldown}</span> dtk
              </span>
            ) : (
              <span>Kirim Ulang Tautan</span>
            )}
          </Button>

          <button
            type="button"
            onClick={() => {
              setSentEmail(null);
              setErrorMessage(null);
            }}
            className="min-h-[44px] w-full cursor-pointer rounded-[9px] text-center text-sm font-medium text-[#334155] hover:bg-[#F9FAFB] hover:text-[#111827]"
          >
            Gunakan alamat email lain
          </button>
        </div>
      ) : (
        <form onSubmit={handleSubmit} noValidate className="mt-5 space-y-4">
          <div>
            <label htmlFor="forgot-email" className="block text-sm font-medium text-[#111827]">
              Email Terdaftar
            </label>
            <input
              id="forgot-email"
              name="email"
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              disabled={isSubmitting}
              placeholder="nama@kampus.ac.id"
              className="mt-1.5 min-h-[44px] w-full rounded-[9px] border border-[#CBD5E1] bg-white px-3.5 text-sm text-[#111827] placeholder:text-[#5B6779]/80 focus:border-[#0F766E] focus:outline-none focus:ring-2 focus:ring-[#0F766E]/15 disabled:bg-[#F9FAFB]"
            />
          </div>

          <div className="flex items-start gap-2.5 rounded-[9px] border border-[#E5E7EB] bg-[#F9FAFB] p-3.5 text-xs leading-relaxed text-[#334155]">
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#0F766E]" aria-hidden="true" />
            <span>Tautan atur ulang kata sandi berlaku selama 60 menit setelah dikirim.</span>
          </div>

          <Button
            type="submit"
            variant="primary"
            size="lg"
            disabled={isSubmitting}
            className="min-h-[44px] w-full rounded-[9px]"
          >
            {isSubmitting ? (
              <>
                <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />
                <span>Mengirim tautan...</span>
              </>
            ) : (
              <span>Kirim Tautan Atur Ulang</span>
            )}
          </Button>
        </form>
      )}

      <div className="mt-5 rounded-[9px] border border-[#FDE68A] bg-[#FFFBEB] p-3.5 text-xs leading-relaxed text-[#B45309]">
        <span className="font-semibold">Masuk pakai Google?</span> Jika akunmu dibuat lewat tombol
        Google, kamu tidak memerlukan kata sandi. Langsung pilih Lanjutkan dengan Google di halaman
        masuk.
      </div>

      <div className="mt-5 border-t border-[#E5E7EB] pt-4">
        <Link
          href="/login"
          className="inline-flex min-h-[44px] items-center gap-2 text-sm font-semibold text-[#0F766E] transition-colors hover:text-[#115E59]"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          <span>Kembali ke Halaman Masuk</span>
        </Link>
      </div>
    </div>
  );
}
