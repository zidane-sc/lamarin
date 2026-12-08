"use client";

import { ArrowRight, CheckCircle2, Eye, EyeOff, Info, LoaderCircle } from "lucide-react";
import { useRouter } from "next/navigation";
import { type SyntheticEvent, useEffect, useState } from "react";
import { Button } from "@/components/ui/Button";
import {
  isValidReferralCode,
  normalizeReferralCode,
  readPendingReferralCode,
  savePendingReferralCode,
  syncPendingReferralCode,
} from "@/lib/credits/client";
import { createBrowserSupabaseClient } from "@/lib/supabase/browser";
import { isValidEmail, MIN_PASSWORD_LENGTH } from "@/lib/validation/auth";
import { formatSupabaseAuthError } from "./authErrors";

export interface RegisterFormProps {
  email: string;
  onEmailChange: (value: string) => void;
  safeNext: string;
  initialReferralCode?: string | null;
  referralCode?: string;
  onReferralCodeChange?: (value: string) => void;
  hideReferralField?: boolean;
  isBusy: boolean;
  onSubmittingChange: (submitting: boolean) => void;
  onError: (message: string | null) => void;
}

export function RegisterForm({
  email,
  onEmailChange,
  safeNext,
  initialReferralCode = null,
  referralCode,
  onReferralCodeChange,
  hideReferralField = false,
  isBusy,
  onSubmittingChange,
  onError,
}: RegisterFormProps) {
  const router = useRouter();
  const [fullName, setFullName] = useState("");
  const [internalReferralCode, setInternalReferralCode] = useState(() =>
    initialReferralCode ? normalizeReferralCode(initialReferralCode) : "",
  );
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const isControlledReferral = typeof referralCode === "string" && Boolean(onReferralCodeChange);
  const activeReferralCode = isControlledReferral ? referralCode : internalReferralCode;
  const normalizedReferral = normalizeReferralCode(activeReferralCode);
  const hasValidReferral = isValidReferralCode(activeReferralCode);

  useEffect(() => {
    if (isControlledReferral) {
      return;
    }
    if (initialReferralCode) {
      const normalized = normalizeReferralCode(initialReferralCode);
      setInternalReferralCode(normalized);
      syncPendingReferralCode(normalized);
      return;
    }
    const stored = readPendingReferralCode();
    if (stored) {
      setInternalReferralCode((prev) => (prev.trim().length > 0 ? prev : stored));
    }
  }, [initialReferralCode, isControlledReferral]);

  function handleReferralInputChange(rawValue: string) {
    const upper = rawValue.toUpperCase();
    if (isControlledReferral && onReferralCodeChange) {
      onReferralCodeChange(upper);
      return;
    }
    setInternalReferralCode(upper);
    syncPendingReferralCode(upper);
  }

  async function handleSubmit(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isBusy || isSubmitting) {
      return;
    }

    const normalizedEmail = email.trim().toLowerCase();
    const trimmedName = fullName.trim();
    const cleanedReferral = normalizeReferralCode(activeReferralCode);

    if (!isValidEmail(normalizedEmail)) {
      onError("Masukkan alamat email aktif yang valid.");
      return;
    }
    if (cleanedReferral.length > 0 && !isValidReferralCode(cleanedReferral)) {
      onError("Format kode referral tidak valid. Gunakan format LMR-XXXXXX.");
      return;
    }
    if (password.length < MIN_PASSWORD_LENGTH) {
      onError(`Kata sandi minimal harus terdiri dari ${MIN_PASSWORD_LENGTH} karakter.`);
      return;
    }
    if (password !== confirmPassword) {
      onError("Konfirmasi kata sandi belum cocok. Periksa kembali.");
      return;
    }

    onError(null);
    setIsSubmitting(true);
    onSubmittingChange(true);

    if (cleanedReferral.length > 0) {
      savePendingReferralCode(cleanedReferral);
    }

    try {
      const supabase = createBrowserSupabaseClient();
      const { data, error } = await supabase.auth.signUp({
        email: normalizedEmail,
        password,
        options: {
          data: trimmedName ? { full_name: trimmedName } : undefined,
          emailRedirectTo: `${window.location.origin}/auth/confirm?next=/cv`,
        },
      });

      if (error) {
        onError(formatSupabaseAuthError(error.message, "register"));
        setIsSubmitting(false);
        onSubmittingChange(false);
        return;
      }

      if (!data.session || !data.user?.email_confirmed_at) {
        router.replace(`/verify-email?email=${encodeURIComponent(normalizedEmail)}&sent=1`);
        router.refresh();
        return;
      }

      window.location.assign(safeNext);
    } catch {
      onError("Terjadi gangguan jaringan saat mendaftar. Silakan coba lagi.");
      setIsSubmitting(false);
      onSubmittingChange(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-4">
      <div>
        <label
          htmlFor="auth-register-fullname"
          className="block text-sm font-medium text-[#111827]"
        >
          Nama Lengkap <span className="font-normal text-[#5B6779]">(opsional)</span>
        </label>
        <input
          id="auth-register-fullname"
          name="fullName"
          type="text"
          autoComplete="name"
          value={fullName}
          onChange={(event) => setFullName(event.target.value)}
          disabled={isBusy}
          placeholder="Contoh: Nadia Kusuma"
          className="mt-1.5 min-h-[44px] w-full rounded-[9px] border border-[#CBD5E1] bg-white px-3.5 text-sm text-[#111827] placeholder:text-[#5B6779]/80 focus:border-[#0F766E] focus:outline-none focus:ring-2 focus:ring-[#0F766E]/15 disabled:bg-[#F9FAFB]"
        />
      </div>

      <div>
        <label htmlFor="auth-register-email" className="block text-sm font-medium text-[#111827]">
          Email Aktif
        </label>
        <input
          id="auth-register-email"
          name="email"
          type="email"
          autoComplete="email"
          required
          value={email}
          onChange={(event) => onEmailChange(event.target.value)}
          disabled={isBusy}
          placeholder="nama@email.com"
          className="mt-1.5 min-h-[44px] w-full rounded-[9px] border border-[#CBD5E1] bg-white px-3.5 text-sm text-[#111827] placeholder:text-[#5B6779]/80 focus:border-[#0F766E] focus:outline-none focus:ring-2 focus:ring-[#0F766E]/15 disabled:bg-[#F9FAFB]"
        />
      </div>

      <div>
        <label
          htmlFor="auth-register-password"
          className="block text-sm font-medium text-[#111827]"
        >
          Kata Sandi
        </label>
        <div className="relative mt-1.5">
          <input
            id="auth-register-password"
            name="password"
            type={showPassword ? "text" : "password"}
            autoComplete="new-password"
            minLength={MIN_PASSWORD_LENGTH}
            required
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            disabled={isBusy}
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
          htmlFor="auth-register-confirm-password"
          className="block text-sm font-medium text-[#111827]"
        >
          Konfirmasi Kata Sandi
        </label>
        <div className="relative mt-1.5">
          <input
            id="auth-register-confirm-password"
            name="confirmPassword"
            type={showConfirmPassword ? "text" : "password"}
            autoComplete="new-password"
            minLength={MIN_PASSWORD_LENGTH}
            required
            value={confirmPassword}
            onChange={(event) => setConfirmPassword(event.target.value)}
            disabled={isBusy}
            placeholder="Ulangi kata sandi"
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

      {!hideReferralField ? (
        <div>
          <label
            htmlFor="auth-register-referral"
            className="block text-sm font-medium text-[#111827]"
          >
            Kode Referral{" "}
            <span className="font-normal text-[#5B6779]">
              (opsional · +5 kredit tambahan setelah review CV pertama)
            </span>
          </label>
          <input
            id="auth-register-referral"
            name="referralCode"
            type="text"
            maxLength={20}
            value={activeReferralCode}
            onChange={(event) => handleReferralInputChange(event.target.value)}
            disabled={isBusy}
            placeholder="Contoh: LMR-AB12CD"
            className="mt-1.5 min-h-[44px] w-full rounded-[9px] border border-[#CBD5E1] bg-white px-3.5 text-sm uppercase text-[#111827] placeholder:normal-case placeholder:text-[#5B6779]/80 focus:border-[#0F766E] focus:outline-none focus:ring-2 focus:ring-[#0F766E]/15 disabled:bg-[#F9FAFB]"
          />
          {hasValidReferral ? (
            <p className="mt-1.5 flex items-center gap-1.5 text-xs font-medium text-[#0F766E]">
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>
                Kode <strong>{normalizedReferral}</strong> siap ditautkan otomatis via Google maupun
                email.
              </span>
            </p>
          ) : normalizedReferral.length > 0 ? (
            <p className="mt-1.5 text-xs text-[#B45309]">
              Format kode harus seperti LMR-AB12CD (6–10 huruf/angka setelah LMR-).
            </p>
          ) : null}
        </div>
      ) : null}

      <div className="flex items-start gap-2.5 rounded-[9px] border border-[#99F6E4] bg-[#F0FDFA] p-3.5 text-xs leading-relaxed text-[#134E4A]">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#0F766E]" aria-hidden="true" />
        <span>
          Setelah email terkonfirmasi, kamu langsung memperoleh{" "}
          <strong className="font-semibold">+20 kredit awal</strong> untuk mencoba AI CV Review
          &amp; Pencarian Pintar. Katalog &amp; pelacak lamaran tetap gratis 100%.
        </span>
      </div>

      <Button
        type="submit"
        variant="primary"
        size="lg"
        disabled={isBusy}
        className="min-h-[44px] w-full rounded-[9px]"
      >
        {isSubmitting ? (
          <>
            <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />
            <span>Membuat akun...</span>
          </>
        ) : (
          <>
            <span>Buat Akun &amp; Dapatkan +20 Kredit</span>
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </>
        )}
      </Button>
    </form>
  );
}
