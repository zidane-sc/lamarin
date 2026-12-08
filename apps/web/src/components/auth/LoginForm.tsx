"use client";

import { ArrowRight, Eye, EyeOff, LoaderCircle } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { type SyntheticEvent, useState } from "react";
import { Button } from "@/components/ui/Button";
import { createBrowserSupabaseClient } from "@/lib/supabase/browser";
import { isValidEmail } from "@/lib/validation/auth";
import { formatSupabaseAuthError, isUnconfirmedEmailError } from "./authErrors";

export interface LoginFormProps {
  email: string;
  onEmailChange: (value: string) => void;
  safeNext: string;
  isBusy: boolean;
  onSubmittingChange: (submitting: boolean) => void;
  onError: (message: string | null) => void;
}

export function LoginForm({
  email,
  onEmailChange,
  safeNext,
  isBusy,
  onSubmittingChange,
  onError,
}: LoginFormProps) {
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function handleSubmit(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isBusy || isSubmitting) {
      return;
    }

    const normalizedEmail = email.trim().toLowerCase();
    if (!isValidEmail(normalizedEmail)) {
      onError("Masukkan alamat email yang valid.");
      return;
    }
    if (!password) {
      onError("Masukkan kata sandi akunmu.");
      return;
    }

    onError(null);
    setIsSubmitting(true);
    onSubmittingChange(true);

    try {
      const supabase = createBrowserSupabaseClient();
      const { data, error } = await supabase.auth.signInWithPassword({
        email: normalizedEmail,
        password,
      });

      if (error) {
        if (isUnconfirmedEmailError(error.message, error.code)) {
          router.replace(`/verify-email?email=${encodeURIComponent(normalizedEmail)}&sent=1`);
          router.refresh();
          return;
        }
        onError(formatSupabaseAuthError(error.message, "login", error.code));
        setIsSubmitting(false);
        onSubmittingChange(false);
        return;
      }

      if (!data.user?.email_confirmed_at) {
        router.replace(`/verify-email?email=${encodeURIComponent(normalizedEmail)}&sent=1`);
        router.refresh();
        return;
      }

      window.location.assign(safeNext);
    } catch {
      onError("Terjadi gangguan jaringan saat mencoba masuk. Silakan coba lagi.");
      setIsSubmitting(false);
      onSubmittingChange(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-4">
      <div>
        <label htmlFor="auth-login-email" className="block text-sm font-medium text-[#111827]">
          Email
        </label>
        <input
          id="auth-login-email"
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
        <div className="flex items-center justify-between gap-2">
          <label htmlFor="auth-login-password" className="block text-sm font-medium text-[#111827]">
            Kata Sandi
          </label>
          <Link
            href="/forgot-password"
            className="inline-flex min-h-[44px] items-center px-1 text-xs font-semibold text-[#0F766E] hover:text-[#115E59]"
          >
            Lupa sandi?
          </Link>
        </div>
        <div className="relative">
          <input
            id="auth-login-password"
            name="password"
            type={showPassword ? "text" : "password"}
            autoComplete="current-password"
            required
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            disabled={isBusy}
            placeholder="Masukkan kata sandi"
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

      <Button
        type="submit"
        variant="primary"
        size="lg"
        disabled={isBusy}
        className="mt-2 min-h-[44px] w-full rounded-[9px]"
      >
        {isSubmitting ? (
          <>
            <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />
            <span>Sedang masuk...</span>
          </>
        ) : (
          <>
            <span>Masuk ke LamarIn</span>
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </>
        )}
      </Button>
    </form>
  );
}
