"use client";

import { AlertTriangle, ArrowLeft, Eye, EyeOff, LoaderCircle, Lock } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { type FormEvent, useState } from "react";
import { Button, buttonVariants } from "@/components/ui/Button";
import { Chip } from "@/components/ui/Chip";
import { createBrowserSupabaseClient } from "@/lib/supabase/browser";
import { MIN_PASSWORD_LENGTH } from "@/lib/validation/auth";

export interface ResetPasswordFormProps {
  hasActiveSession?: boolean;
}

export function ResetPasswordForm({ hasActiveSession = false }: ResetPasswordFormProps) {
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [needsRecoveryLink, setNeedsRecoveryLink] = useState(false);

  if (!hasActiveSession) {
    return (
      <div className="mx-auto w-full max-w-[460px] rounded-[12px] border border-[#E5E7EB] bg-white p-6 shadow-card sm:p-7">
        <div className="flex items-center gap-3">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[10px] border border-[#FECDD3] bg-[#FFF1F2] text-[#BE123C]">
            <AlertTriangle className="h-5 w-5" aria-hidden="true" />
          </span>
          <div>
            <Chip variant="rose">TAUTAN KEDALUWARSA</Chip>
            <h1 className="mt-1.5 text-[22px] font-bold leading-[1.25] tracking-[-0.02em] text-[#111827] sm:text-[24px]">
              Tautan Atur Ulang Tidak Valid
            </h1>
          </div>
        </div>

        <p className="mt-3 text-sm leading-relaxed text-[#334155]">
          Sesi pemulihan kata sandi tidak ditemukan atau tautan dari email sudah kedaluwarsa. Minta
          tautan baru agar kamu bisa membuat kata sandi baru dengan aman.
        </p>

        <div className="mt-6">
          <Link
            href="/forgot-password"
            className={buttonVariants({
              variant: "primary",
              size: "lg",
              className: "min-h-[44px] w-full rounded-[9px]",
            })}
          >
            Minta Tautan Atur Ulang Baru →
          </Link>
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

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isSubmitting) {
      return;
    }

    if (password.length < MIN_PASSWORD_LENGTH) {
      setErrorMessage(
        `Kata sandi baru minimal harus terdiri dari ${MIN_PASSWORD_LENGTH} karakter.`,
      );
      return;
    }

    if (password !== confirmPassword) {
      setErrorMessage("Konfirmasi kata sandi belum cocok. Periksa kembali.");
      return;
    }

    setErrorMessage(null);
    setNeedsRecoveryLink(false);
    setIsSubmitting(true);

    try {
      const supabase = createBrowserSupabaseClient();
      const { error } = await supabase.auth.updateUser({
        password,
      });

      if (error) {
        const lowered = error.message.toLowerCase();
        if (lowered.includes("session") || lowered.includes("authenticated")) {
          setErrorMessage(
            "Sesi atur ulang kata sandi tidak ditemukan atau tautan sudah kedaluwarsa.",
          );
          setNeedsRecoveryLink(true);
        } else if (
          lowered.includes("different from the old password") ||
          lowered.includes("same")
        ) {
          setErrorMessage("Kata sandi baru harus berbeda dari kata sandi sebelumnya.");
        } else if (lowered.includes("password")) {
          setErrorMessage(
            `Kata sandi baru harus terdiri dari minimal ${MIN_PASSWORD_LENGTH} karakter yang aman.`,
          );
        } else {
          setErrorMessage("Gagal memperbarui kata sandi. Silakan coba lagi.");
        }
        setIsSubmitting(false);
        return;
      }

      router.replace("/cv");
      router.refresh();
    } catch {
      setErrorMessage("Terjadi gangguan koneksi saat menyimpan kata sandi baru.");
      setIsSubmitting(false);
    }
  }

  return (
    <div className="mx-auto w-full max-w-[460px] rounded-[12px] border border-[#E5E7EB] bg-white p-6 shadow-card sm:p-7">
      <Chip variant="teal">KATA SANDI BARU</Chip>
      <h1 className="mt-3.5 text-[24px] font-bold leading-[1.25] tracking-[-0.02em] text-[#111827]">
        Buat Kata Sandi Baru
      </h1>
      <p className="mt-2 text-sm leading-relaxed text-[#334155]">
        Pilih kata sandi baru minimal {MIN_PASSWORD_LENGTH} karakter agar akun LamarIn kamu tetap
        aman.
      </p>

      {errorMessage ? (
        <div
          role="alert"
          className="mt-5 space-y-2 rounded-[9px] border border-[#FECDD3] bg-[#FFF1F2] p-3.5 text-sm leading-relaxed text-[#BE123C]"
        >
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{errorMessage}</span>
          </div>
          {needsRecoveryLink ? (
            <div className="pl-6">
              <Link
                href="/forgot-password"
                className="inline-flex min-h-[44px] items-center font-semibold text-[#0F766E] underline underline-offset-2 hover:text-[#115E59]"
              >
                Minta tautan atur ulang baru →
              </Link>
            </div>
          ) : null}
        </div>
      ) : null}

      <form onSubmit={handleSubmit} noValidate className="mt-5 space-y-4">
        <div>
          <label htmlFor="reset-password" className="block text-sm font-medium text-[#111827]">
            Kata Sandi Baru
          </label>
          <div className="relative mt-1.5">
            <input
              id="reset-password"
              name="password"
              type={showPassword ? "text" : "password"}
              autoComplete="new-password"
              minLength={MIN_PASSWORD_LENGTH}
              required
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              disabled={isSubmitting}
              placeholder={`Minimal ${MIN_PASSWORD_LENGTH} karakter`}
              className="min-h-[44px] w-full rounded-[9px] border border-[#CBD5E1] bg-white pl-3.5 pr-11 text-sm text-[#111827] placeholder:text-[#5B6779]/80 focus:border-[#0F766E] focus:outline-none focus:ring-2 focus:ring-[#0F766E]/15 disabled:bg-[#F9FAFB]"
            />
            <button
              type="button"
              onClick={() => setShowPassword((prev) => !prev)}
              aria-label={showPassword ? "Sembunyikan kata sandi" : "Tampilkan kata sandi"}
              className="absolute right-0 top-0 flex h-[44px] w-[44px] cursor-pointer items-center justify-center rounded-r-[9px] text-[#5B6779] hover:text-[#111827] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F766E]"
            >
              {showPassword ? (
                <EyeOff className="h-4 w-4" aria-hidden="true" />
              ) : (
                <Eye className="h-4 w-4" aria-hidden="true" />
              )}
            </button>
          </div>
        </div>

        <div>
          <label
            htmlFor="reset-confirm-password"
            className="block text-sm font-medium text-[#111827]"
          >
            Konfirmasi Kata Sandi Baru
          </label>
          <div className="relative mt-1.5">
            <input
              id="reset-confirm-password"
              name="confirmPassword"
              type={showConfirmPassword ? "text" : "password"}
              autoComplete="new-password"
              minLength={MIN_PASSWORD_LENGTH}
              required
              value={confirmPassword}
              onChange={(event) => setConfirmPassword(event.target.value)}
              disabled={isSubmitting}
              placeholder="Ulangi kata sandi baru"
              className="min-h-[44px] w-full rounded-[9px] border border-[#CBD5E1] bg-white pl-3.5 pr-11 text-sm text-[#111827] placeholder:text-[#5B6779]/80 focus:border-[#0F766E] focus:outline-none focus:ring-2 focus:ring-[#0F766E]/15 disabled:bg-[#F9FAFB]"
            />
            <button
              type="button"
              onClick={() => setShowConfirmPassword((prev) => !prev)}
              aria-label={
                showConfirmPassword
                  ? "Sembunyikan konfirmasi kata sandi"
                  : "Tampilkan konfirmasi kata sandi"
              }
              className="absolute right-0 top-0 flex h-[44px] w-[44px] cursor-pointer items-center justify-center rounded-r-[9px] text-[#5B6779] hover:text-[#111827] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F766E]"
            >
              {showConfirmPassword ? (
                <EyeOff className="h-4 w-4" aria-hidden="true" />
              ) : (
                <Eye className="h-4 w-4" aria-hidden="true" />
              )}
            </button>
          </div>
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
              <span>Menyimpan kata sandi...</span>
            </>
          ) : (
            <>
              <Lock className="h-4 w-4" aria-hidden="true" />
              <span>Simpan Kata Sandi Baru</span>
            </>
          )}
        </Button>
      </form>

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
