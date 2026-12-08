"use client";

import { AlertTriangle, Briefcase, FileCheck, Search } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Chip } from "@/components/ui/Chip";
import { cn } from "@/components/ui/cn";
import { isGoogleOAuthEnabled } from "@/lib/auth/client-config";
import { savePendingReferralCode } from "@/lib/credits/client";
import { safeRedirectPath } from "@/lib/security/url";
import { mapInitialAuthError } from "./authErrors";
import { GoogleOAuthButton } from "./GoogleOAuthButton";
import { LoginForm } from "./LoginForm";
import { RegisterForm } from "./RegisterForm";

export interface AuthPanelProps {
  initialTab?: "login" | "register";
  nextPath?: string;
  initialError?: string | null;
  initialReferralCode?: string | null;
  cspNonce?: string | null;
}

const VALUE_HIGHLIGHTS = [
  {
    icon: FileCheck,
    title: "AI CV Review & Skor per Bagian",
    description:
      "Evaluasi kekuatan struktur CV, kelengkapan pengalaman, dan saran perbaikan kalimat yang konkret.",
  },
  {
    icon: Search,
    title: "Pencarian Bahasa Alami",
    description:
      "Tulis kriteria lowongan yang kamu cari seperti bercerita untuk menemukan peluang paling relevan.",
  },
  {
    icon: Briefcase,
    title: "Pelacak Lamaran Kerja & Draf Surat",
    description:
      "Simpan lowongan incaran, pantau status lamaran, dan susun draf surat lamaran ID/EN gratis 100%.",
  },
] as const;

export function AuthPanel({
  initialTab = "login",
  nextPath = "/cv",
  initialError = null,
  initialReferralCode = null,
  cspNonce = null,
}: AuthPanelProps) {
  const safeNext = safeRedirectPath(nextPath, "/cv");

  const [activeTab, setActiveTab] = useState<"login" | "register">(initialTab);
  const [email, setEmail] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isGoogleLoading, setIsGoogleLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(() =>
    mapInitialAuthError(initialError),
  );

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    setErrorMessage(mapInitialAuthError(initialError));
  }, [initialError]);

  useEffect(() => {
    if (initialReferralCode) {
      savePendingReferralCode(initialReferralCode);
    }
  }, [initialReferralCode]);

  function handleTabChange(nextTab: "login" | "register") {
    setActiveTab(nextTab);
    setErrorMessage(null);
  }

  const isBusy = isSubmitting || isGoogleLoading;

  return (
    <div className="mx-auto flex w-full max-w-[1060px] flex-col gap-8 lg:flex-row lg:items-start lg:justify-between lg:gap-14">
      <div className="w-full lg:w-[490px] lg:shrink-0 lg:pt-2">
        <Chip variant="teal">AKUN LAMARIN · +20 KREDIT AWAL</Chip>
        <h1 className="mt-4 text-[28px] font-bold leading-[1.2] tracking-[-0.02em] text-[#111827] sm:text-[32px]">
          Satu akun untuk analisis CV, pencarian AI, &amp; pelacak lamaran.
        </h1>
        <p className="mt-3 text-[15px] leading-relaxed text-[#334155]">
          Katalog lowongan dan Pelacak Lamaran gratis 100% selamanya. Setelah verifikasi email, kamu
          langsung memperoleh +20 kredit awal untuk mencoba fitur AI.
        </p>

        <ul className="mt-7 space-y-4">
          {VALUE_HIGHLIGHTS.map((item) => {
            const Icon = item.icon;
            return (
              <li key={item.title} className="flex items-start gap-3.5">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[10px] border border-[#99F6E4]/70 bg-[#F0FDFA] text-[#0F766E]">
                  <Icon className="h-5 w-5" aria-hidden="true" />
                </span>
                <div>
                  <h2 className="text-sm font-semibold text-[#111827]">{item.title}</h2>
                  <p className="mt-0.5 text-sm leading-relaxed text-[#334155]">
                    {item.description}
                  </p>
                </div>
              </li>
            );
          })}
        </ul>

        <div className="mt-8 rounded-[12px] border border-[#E5E7EB] bg-white p-5 shadow-card">
          <h2 className="text-sm font-semibold text-[#111827]">Jelajahi Katalog Tanpa Login</h2>
          <p className="mt-1 text-sm leading-relaxed text-[#334155]">
            Masih ingin lihat-lihat dulu? Seluruh katalog lowongan lintas jenjang dan tipe kerja
            terbuka gratis tanpa perlu membuat akun.
          </p>
          <Link
            href="/"
            className="mt-3 inline-flex min-h-[44px] items-center gap-1.5 text-sm font-semibold text-[#0F766E] transition-colors hover:text-[#115E59]"
          >
            <span>Lihat Semua Lowongan →</span>
          </Link>
        </div>
      </div>

      <div className="w-full lg:w-[440px] lg:shrink-0">
        <div className="rounded-[12px] border border-[#E5E7EB] bg-white p-6 shadow-card sm:p-7">
          <div
            role="tablist"
            aria-label="Pilih masuk atau daftar akun"
            className="grid grid-cols-2 gap-1 rounded-[10px] bg-[#F1F5F9] p-1"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "login"}
              onClick={() => handleTabChange("login")}
              disabled={isBusy}
              className={cn(
                "min-h-[44px] cursor-pointer rounded-[8px] px-3 text-sm font-semibold transition-all focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F766E]",
                activeTab === "login"
                  ? "bg-white text-[#111827] shadow-[0_1px_3px_rgba(17,24,39,0.08)]"
                  : "text-[#334155] hover:text-[#111827]",
              )}
            >
              Masuk
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "register"}
              onClick={() => handleTabChange("register")}
              disabled={isBusy}
              className={cn(
                "min-h-[44px] cursor-pointer rounded-[8px] px-3 text-sm font-semibold transition-all focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F766E]",
                activeTab === "register"
                  ? "bg-white text-[#111827] shadow-[0_1px_3px_rgba(17,24,39,0.08)]"
                  : "text-[#334155] hover:text-[#111827]",
              )}
            >
              Daftar Akun
            </button>
          </div>

          {errorMessage ? (
            <div
              role="alert"
              className="mt-5 flex items-start gap-2.5 rounded-[9px] border border-[#FECDD3] bg-[#FFF1F2] p-3.5 text-sm leading-relaxed text-[#BE123C]"
            >
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{errorMessage}</span>
            </div>
          ) : null}

          {isGoogleOAuthEnabled() ? (
            <>
              <div className="mt-5">
                <GoogleOAuthButton
                  nextPath={safeNext}
                  disabled={isSubmitting}
                  cspNonce={cspNonce}
                  onBeforeRedirect={() => setErrorMessage(null)}
                  onLoadingChange={setIsGoogleLoading}
                  onError={setErrorMessage}
                />
              </div>

              <div className="my-5 flex items-center gap-3">
                <span className="h-px flex-1 bg-[#E5E7EB]" aria-hidden="true" />
                <span className="text-xs font-medium text-[#5B6779]">atau gunakan email</span>
                <span className="h-px flex-1 bg-[#E5E7EB]" aria-hidden="true" />
              </div>
            </>
          ) : (
            <div className="mt-5" />
          )}

          {activeTab === "login" ? (
            <LoginForm
              email={email}
              onEmailChange={setEmail}
              safeNext={safeNext}
              isBusy={isBusy}
              onSubmittingChange={setIsSubmitting}
              onError={setErrorMessage}
            />
          ) : (
            <RegisterForm
              email={email}
              onEmailChange={setEmail}
              safeNext={safeNext}
              initialReferralCode={initialReferralCode}
              isBusy={isBusy}
              onSubmittingChange={setIsSubmitting}
              onError={setErrorMessage}
            />
          )}

          <p className="mt-5 border-t border-[#E5E7EB] pt-4 text-center text-xs leading-relaxed text-[#5B6779]">
            Katalog &amp; Tracker gratis 100% · Akun baru dapat +20 kredit awal untuk fitur AI ·
            Data CV bisa dihapus 1-klik.
          </p>
        </div>
      </div>
    </div>
  );
}
