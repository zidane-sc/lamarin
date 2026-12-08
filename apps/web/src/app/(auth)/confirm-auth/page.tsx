import { AlertTriangle, ArrowLeft, ShieldCheck } from "lucide-react";
import type { Metadata } from "next";
import { cookies } from "next/headers";
import Link from "next/link";
import { buttonVariants } from "@/components/ui/Button";
import { Chip } from "@/components/ui/Chip";
import { getAuthSessionContext } from "@/lib/auth";
import { OTP_PENDING_COOKIE_NAME, parsePendingOtpCookieValue } from "@/lib/auth/tokens";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Konfirmasi Tautan Autentikasi | LamarIn",
  description: "Konfirmasi tautan verifikasi atau pemulihan kata sandi akun LamarIn kamu.",
  robots: { index: false, follow: false },
};

export default async function ConfirmAuthPage() {
  const cookieStore = await cookies();
  const pending = parsePendingOtpCookieValue(cookieStore.get(OTP_PENDING_COOKIE_NAME)?.value);
  const activeSession = await getAuthSessionContext();

  if (!pending) {
    return (
      <section className="min-h-[calc(100vh-144px)] bg-[#F5F7FA] px-4 py-10 sm:px-5 lg:px-6">
        <div className="mx-auto w-full max-w-[460px] rounded-[12px] border border-[#E5E7EB] bg-white p-6 shadow-card sm:p-7">
          <div className="flex items-center gap-3">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[10px] border border-[#FECDD3] bg-[#FFF1F2] text-[#BE123C]">
              <AlertTriangle className="h-5 w-5" aria-hidden="true" />
            </span>
            <div>
              <Chip variant="rose">TAUTAN KEDALUWARSA</Chip>
              <h1 className="mt-1.5 text-[22px] font-bold leading-[1.25] tracking-[-0.02em] text-[#111827] sm:text-[24px]">
                Konfirmasi Tidak Valid
              </h1>
            </div>
          </div>

          <p className="mt-3 text-sm leading-relaxed text-[#334155]">
            Sesi konfirmasi tautan email sudah kedaluwarsa atau telah digunakan. Silakan buka ulang
            tautan terbaru dari emailmu atau minta tautan baru.
          </p>

          <div className="mt-6 flex flex-col gap-3">
            <Link
              href="/login"
              className={buttonVariants({
                variant: "primary",
                size: "lg",
                className: "min-h-[44px] w-full rounded-[9px]",
              })}
            >
              Ke Halaman Masuk →
            </Link>
            <Link
              href="/forgot-password"
              className="inline-flex min-h-[44px] items-center justify-center gap-2 text-sm font-semibold text-[#0F766E] transition-colors hover:text-[#115E59]"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              <span>Minta Tautan Atur Ulang Kata Sandi</span>
            </Link>
          </div>
        </div>
      </section>
    );
  }

  const isRecovery = pending.type === "recovery";
  const heading = isRecovery ? "Konfirmasi Atur Ulang Kata Sandi" : "Konfirmasi Verifikasi Email";
  const description = isRecovery
    ? "Klik tombol di bawah untuk mengaktifkan sesi pemulihan dan membuat kata sandi baru untuk akun LamarIn kamu."
    : "Klik tombol di bawah untuk menyelesaikan verifikasi email dan masuk ke akun LamarIn kamu.";
  const submitLabel = isRecovery ? "Lanjutkan Atur Ulang Kata Sandi" : "Lanjutkan Verifikasi Email";

  return (
    <section className="min-h-[calc(100vh-144px)] bg-[#F5F7FA] px-4 py-10 sm:px-5 lg:px-6">
      <div className="mx-auto w-full max-w-[460px] rounded-[12px] border border-[#E5E7EB] bg-white p-6 shadow-card sm:p-7">
        <div className="flex items-center gap-3">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[10px] border border-[#CCFBF1] bg-[#F0FDFA] text-[#0F766E]">
            <ShieldCheck className="h-5 w-5" aria-hidden="true" />
          </span>
          <div>
            <Chip variant="teal">{isRecovery ? "PEMULIHAN AKUN" : "VERIFIKASI EMAIL"}</Chip>
            <h1 className="mt-1.5 text-[22px] font-bold leading-[1.25] tracking-[-0.02em] text-[#111827] sm:text-[24px]">
              {heading}
            </h1>
          </div>
        </div>

        <p className="mt-3 text-sm leading-relaxed text-[#334155]">{description}</p>

        {activeSession ? (
          <div
            role="alert"
            className="mt-4 flex items-start gap-2.5 rounded-[10px] border border-[#FDE68A] bg-[#FFFBEB] p-3.5 text-xs leading-relaxed text-[#92400E]"
          >
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#D97706]" aria-hidden="true" />
            <div>
              <p className="font-semibold text-[#78350F]">Sesi akun aktif terdeteksi</p>
              <p className="mt-0.5">
                Kamu sedang masuk sebagai{" "}
                <span className="font-semibold">{activeSession.email}</span>. Hanya lanjutkan jika
                tautan ini berasal dari emailmu sendiri — melanjutkan akan mengganti sesi aktif saat
                ini.
              </p>
            </div>
          </div>
        ) : null}

        <form method="POST" action="/auth/confirm" className="mt-6 space-y-3">
          <input type="hidden" name="csrf" value={pending.csrf} />
          <button
            type="submit"
            name="intent"
            value="confirm"
            className={buttonVariants({
              variant: "primary",
              size: "lg",
              className: "min-h-[44px] w-full cursor-pointer rounded-[9px]",
            })}
          >
            {submitLabel}
          </button>
          <button
            type="submit"
            name="intent"
            value="cancel"
            className={buttonVariants({
              variant: "secondary",
              size: "lg",
              className: "min-h-[44px] w-full cursor-pointer rounded-[9px]",
            })}
          >
            Batal & Kembali
          </button>
        </form>
      </div>
    </section>
  );
}
