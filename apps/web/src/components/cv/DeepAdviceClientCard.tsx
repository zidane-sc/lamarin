"use client";

import type { DeepMatchAdvice } from "@lamarin/db";
import { CREDIT_COSTS } from "@lamarin/db/credits";
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Coins,
  Database,
  HelpCircle,
  Lightbulb,
  Sparkles,
  Target,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { CreditConfirmDialog } from "@/components/credits/CreditConfirmDialog";
import { Button, buttonVariants } from "@/components/ui/Button";
import { Chip } from "@/components/ui/Chip";
import { SkeletonBox } from "@/components/ui/Skeleton";
import { CREDITS_UPDATED_EVENT, dispatchCreditsUpdated } from "@/lib/credits/client";

export interface DeepAdviceClientCardProps {
  jobId: string;
  initialAdvice: DeepMatchAdvice | null;
  hasCv: boolean;
  isShareUnlocked?: boolean;
  initialCreditBalance?: number | null;
  deepMatchCost?: number;
  aiDisabledMessage?: string | null;
  loginHref?: string;
}

interface DeepReviewApiResponse {
  data?: {
    cached?: boolean;
    advice?: DeepMatchAdvice;
    creditBalance?: number;
  };
  error?: {
    code?: string;
    message?: string;
    details?: {
      balance?: number;
    };
  };
}

export function DeepAdviceClientCard({
  jobId,
  initialAdvice,
  hasCv,
  initialCreditBalance = null,
  deepMatchCost = CREDIT_COSTS.DEEP_MATCH,
  aiDisabledMessage = null,
  loginHref,
}: DeepAdviceClientCardProps) {
  const router = useRouter();
  const [advice, setAdvice] = useState<DeepMatchAdvice | null>(initialAdvice);
  const [isCached, setIsCached] = useState<boolean>(Boolean(initialAdvice));
  const [isGenerating, setIsGenerating] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isInsufficientCredits, setIsInsufficientCredits] = useState(false);
  const [creditBalance, setCreditBalance] = useState<number | null>(initialCreditBalance);
  const [confirmOpen, setConfirmOpen] = useState(false);

  useEffect(() => {
    setCreditBalance(initialCreditBalance);
  }, [initialCreditBalance]);

  useEffect(() => {
    function handleCreditsUpdated(event: Event) {
      const custom = event as CustomEvent<{ balance?: number }>;
      if (typeof custom.detail?.balance === "number" && Number.isFinite(custom.detail.balance)) {
        setCreditBalance(custom.detail.balance);
      }
    }

    window.addEventListener(CREDITS_UPDATED_EVENT, handleCreditsUpdated);
    return () => window.removeEventListener(CREDITS_UPDATED_EVENT, handleCreditsUpdated);
  }, []);

  const executeGenerate = async () => {
    if (!hasCv || isGenerating) {
      return;
    }

    setConfirmOpen(false);
    setIsGenerating(true);
    setErrorMessage(null);
    setIsInsufficientCredits(false);

    try {
      const response = await fetch(`/api/matches/${encodeURIComponent(jobId)}/deep-review`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
      });

      const json = (await response.json().catch(() => null)) as DeepReviewApiResponse | null;

      if (typeof json?.data?.creditBalance === "number") {
        setCreditBalance(json.data.creditBalance);
        dispatchCreditsUpdated(json.data.creditBalance);
      } else if (typeof json?.error?.details?.balance === "number") {
        setCreditBalance(json.error.details.balance);
        dispatchCreditsUpdated(json.error.details.balance);
      }

      if (!response.ok || !json?.data?.advice) {
        if (response.status === 402 || json?.error?.code === "INSUFFICIENT_CREDITS") {
          setIsInsufficientCredits(true);
          setErrorMessage(
            json?.error?.message ??
              `Kredit kamu belum mencukupi untuk Saran Taktis AI (${deepMatchCost} kredit).`,
          );
          return;
        }
        if (response.status === 403) {
          setErrorMessage(
            json?.error?.message ??
              "Unggah file PDF CV di Studio CV terlebih dahulu untuk membuat Saran Taktis AI.",
          );
          return;
        }
        if (response.status === 429) {
          setErrorMessage(
            json?.error?.message ??
              "Terlalu banyak permintaan saran taktis dalam waktu singkat. Coba sebentar lagi.",
          );
          return;
        }
        if (response.status === 503) {
          setErrorMessage(
            json?.error?.message ??
              "Layanan AI sedang sibuk sementara. Kredit otomatis dikembalikan — silakan coba lagi sebentar.",
          );
          return;
        }
        setErrorMessage(
          json?.error?.message ?? "Belum dapat menyusun saran taktis AI saat ini. Coba lagi.",
        );
        return;
      }

      setAdvice(json.data.advice);
      setIsCached(Boolean(json.data.cached));
      if (!json.data.cached) {
        router.refresh();
      }
    } catch {
      setErrorMessage(
        "Koneksi terputus saat menghubungi layanan AI. Periksa jaringan dan coba lagi.",
      );
    } finally {
      setIsGenerating(false);
    }
  };

  if (!hasCv) {
    const targetHref = loginHref ?? "/cv";
    const isAuthRedirect = Boolean(loginHref && loginHref !== "/cv");

    return (
      <section className="rounded-2xl border border-[#E5E7EB] bg-white p-5 shadow-card sm:p-6">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#F0FDFA] text-[#0F766E]">
            <Sparkles className="h-5 w-5" aria-hidden="true" />
          </div>
          <div className="min-w-0 flex-1">
            <h3 className="text-base font-bold text-[#111827]">
              Saran Taktis AI untuk Lowongan Ini
            </h3>
            <p className="mt-1 text-sm leading-relaxed text-[#5B6779]">
              {isAuthRedirect
                ? "Masuk dengan akun terverifikasi lalu unggah file PDF CV untuk melihat alasan kecocokan, celah utama, dan prediksi wawancara."
                : "Unggah file PDF CV di Studio CV agar AI dapat memetakan kecocokan, celah skill, dan pertanyaan wawancara untuk posisi ini."}
            </p>
            <div className="mt-4">
              <Link
                href={targetHref}
                className={buttonVariants({
                  variant: "primary",
                  size: "md",
                  className: "min-h-[44px]",
                })}
              >
                <span>{isAuthRedirect ? "Masuk & Unggah CV" : "Unggah PDF CV Sekarang"}</span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            </div>
          </div>
        </div>
      </section>
    );
  }

  return (
    <section className="rounded-2xl border border-[#E5E7EB] bg-white p-5 shadow-card sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#F0FDFA] text-[#0F766E]">
            <Sparkles className="h-5 w-5" aria-hidden="true" />
          </div>
          <div>
            <h3 className="text-base font-bold text-[#111827]">Saran Taktis AI</h3>
            <p className="mt-0.5 text-xs text-[#5B6779]">
              Analisis strategis berbasis profil CV aktif dan kebutuhan lowongan ini.
            </p>
          </div>
        </div>

        {advice ? (
          <Chip variant={isCached ? "teal" : "match"}>
            <Database className="h-3 w-3" aria-hidden="true" />
            <span>Tersimpan · Gratis Dibuka Ulang</span>
          </Chip>
        ) : (
          <Chip variant="teal">
            <Coins className="h-3 w-3" aria-hidden="true" />
            <span>
              <span className="tnum-strict">{deepMatchCost}</span> Kredit
            </span>
          </Chip>
        )}
      </div>

      {isGenerating ? (
        <div
          role="status"
          aria-busy="true"
          aria-label="Menyusun saran taktis AI"
          className="mt-5 space-y-4 rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] p-4"
        >
          <div className="flex items-center gap-2 text-xs font-semibold text-[#0F766E]">
            <Sparkles className="h-4 w-4 motion-safe:animate-pulse" aria-hidden="true" />
            <span>Sedang memetakan kecocokan CV dengan kebutuhan posisi ini...</span>
          </div>
          <div className="space-y-2">
            <SkeletonBox className="h-4 w-36" />
            <SkeletonBox className="h-3.5 w-full" />
            <SkeletonBox className="h-3.5 w-5/6" />
          </div>
          <div className="space-y-2">
            <SkeletonBox className="h-4 w-32" />
            <SkeletonBox className="h-3.5 w-4/5" />
          </div>
          <div className="space-y-2">
            <SkeletonBox className="h-4 w-48" />
            <SkeletonBox className="h-3.5 w-full" />
          </div>
        </div>
      ) : null}

      {!isGenerating && !advice ? (
        <div className="mt-4 space-y-4">
          <div className="rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] p-4 text-sm leading-relaxed text-[#334155]">
            AI akan membaca pengalaman, skill, dan target kerjamu lalu merangkum kekuatan utama,
            celah yang perlu diantisipasi, poin CV yang wajib ditonjolkan, serta prediksi pertanyaan
            wawancara khusus posisi ini. Setelah dibuat sekali, hasil tersimpan permanen dan gratis
            dibuka kapan saja.
          </div>

          {aiDisabledMessage ? (
            <div
              role="status"
              className="flex items-start gap-2.5 rounded-xl border border-[#FDE68A] bg-[#FFFBEB] p-3.5 text-xs font-medium text-[#B45309]"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{aiDisabledMessage}</span>
            </div>
          ) : null}

          {errorMessage ? (
            <div
              role="alert"
              className="space-y-2.5 rounded-xl border border-[#FECDD3] bg-[#FFF1F2] p-3.5 text-xs font-medium text-[#BE123C]"
            >
              <div className="flex items-start gap-2.5">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{errorMessage}</span>
              </div>
              {isInsufficientCredits ? (
                <div className="flex flex-wrap gap-2 pt-1">
                  <Link
                    href="/credits#misi"
                    className={buttonVariants({
                      variant: "secondary",
                      size: "sm",
                      className: "min-h-[38px]",
                    })}
                  >
                    Klaim Misi Gratis
                  </Link>
                  <Link
                    href="/credits#topup"
                    className={buttonVariants({
                      variant: "primary",
                      size: "sm",
                      className: "min-h-[38px]",
                    })}
                  >
                    Top Up Kredit
                  </Link>
                </div>
              ) : null}
            </div>
          ) : null}

          <Button
            variant="primary"
            size="lg"
            disabled={Boolean(aiDisabledMessage)}
            onClick={() => setConfirmOpen(true)}
            className="min-h-[44px] w-full sm:w-auto"
          >
            <Sparkles className="h-4 w-4" aria-hidden="true" />
            <span>Buat Saran Taktis AI (-{deepMatchCost} Kredit)</span>
          </Button>
        </div>
      ) : null}

      {!isGenerating && advice ? (
        <div className="mt-5 space-y-4">
          {/* Kenapa Cocok */}
          <div className="rounded-xl border border-[#86EFAC] bg-[#DCFCE7]/45 p-4">
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-[#15803D]">
              <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
              <span>Kenapa Cocok</span>
            </div>
            <ul className="mt-2.5 space-y-1.5 text-sm leading-relaxed text-[#111827]">
              {advice.why_fit.map((item) => (
                <li key={item} className="flex items-start gap-2">
                  <span
                    aria-hidden="true"
                    className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[#15803D]"
                  />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </div>

          {/* Celah Utama */}
          <div className="rounded-xl border border-[#FDE68A] bg-[#FFFBEB] p-4">
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-[#B45309]">
              <Target className="h-4 w-4" aria-hidden="true" />
              <span>Celah Utama</span>
            </div>
            <p className="mt-2 text-sm leading-relaxed text-[#334155]">{advice.biggest_gap}</p>
          </div>

          {/* Poin CV yang Wajib Ditonjolkan */}
          <div className="rounded-xl border border-[#99F6E4] bg-[#F0FDFA] p-4">
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-[#0F766E]">
              <Lightbulb className="h-4 w-4" aria-hidden="true" />
              <span>Poin CV yang Wajib Ditonjolkan</span>
            </div>
            <ul className="mt-2.5 space-y-1.5 text-sm leading-relaxed text-[#111827]">
              {advice.cv_highlights.map((highlight) => (
                <li key={highlight} className="flex items-start gap-2">
                  <span
                    aria-hidden="true"
                    className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[#0F766E]"
                  />
                  <span>{highlight}</span>
                </li>
              ))}
            </ul>
          </div>

          {/* Prediksi Pertanyaan Wawancara */}
          <div className="rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] p-4">
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-[#334155]">
              <HelpCircle className="h-4 w-4 text-[#0F766E]" aria-hidden="true" />
              <span>Prediksi Pertanyaan Wawancara</span>
            </div>
            <ol className="mt-2.5 space-y-2 text-sm leading-relaxed text-[#111827]">
              {advice.interview_questions.map((question, idx) => (
                <li key={question} className="flex items-start gap-2.5">
                  <span className="tnum-strict mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#0F766E] text-[11px] font-bold text-white">
                    {idx + 1}
                  </span>
                  <span>{question}</span>
                </li>
              ))}
            </ol>
          </div>
        </div>
      ) : null}

      <CreditConfirmDialog
        open={confirmOpen}
        title="Buat Saran Taktis AI"
        description="Analisis strategi melamar, celah keahlian, dan prediksi pertanyaan wawancara khusus posisi ini akan dibuat untukmu dan tersimpan permanen."
        costCredits={deepMatchCost}
        currentBalance={creditBalance}
        confirmLabel={`Buat Saran (-${deepMatchCost} Kredit)`}
        isSubmitting={isGenerating}
        onConfirm={() => void executeGenerate()}
        onClose={() => setConfirmOpen(false)}
      />
    </section>
  );
}
