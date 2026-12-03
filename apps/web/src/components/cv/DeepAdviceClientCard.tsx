"use client";

import type { DeepMatchAdvice } from "@lamarin/db";
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Database,
  HelpCircle,
  Lightbulb,
  Sparkles,
  Target,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button, buttonVariants } from "@/components/ui/Button";
import { Chip } from "@/components/ui/Chip";
import { SkeletonBox } from "@/components/ui/Skeleton";

export interface DeepAdviceClientCardProps {
  jobId: string;
  initialAdvice: DeepMatchAdvice | null;
  hasCv: boolean;
  isShareUnlocked: boolean;
  loginHref?: string;
}

interface DeepReviewApiResponse {
  data?: {
    cached?: boolean;
    advice?: DeepMatchAdvice;
  };
  error?: {
    code?: string;
    message?: string;
  };
}

export function DeepAdviceClientCard({
  jobId,
  initialAdvice,
  hasCv,
  isShareUnlocked,
  loginHref,
}: DeepAdviceClientCardProps) {
  const router = useRouter();
  const [advice, setAdvice] = useState<DeepMatchAdvice | null>(initialAdvice);
  const [isCached, setIsCached] = useState<boolean>(Boolean(initialAdvice));
  const [isGenerating, setIsGenerating] = useState(false);
  const [isLockedByServer, setIsLockedByServer] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const isUnlocked = isShareUnlocked && !isLockedByServer;

  const handleGenerate = async () => {
    if (!hasCv || isGenerating) {
      return;
    }

    setIsGenerating(true);
    setErrorMessage(null);

    try {
      const response = await fetch(`/api/matches/${encodeURIComponent(jobId)}/deep-review`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
      });

      const json = (await response.json().catch(() => null)) as DeepReviewApiResponse | null;

      if (!response.ok || !json?.data?.advice) {
        if (response.status === 403 || json?.error?.code === "SHARE_LOCKED") {
          setIsLockedByServer(true);
          setErrorMessage(
            json?.error?.message ??
              "Bagikan hasil AI CV Review ke media sosial terlebih dahulu untuk membuka Saran Taktis AI.",
          );
          return;
        }
        if (response.status === 429) {
          setErrorMessage(
            json?.error?.message ?? "Batas saran taktis AI harian tercapai. Coba lagi besok.",
          );
          return;
        }
        if (response.status === 503) {
          setErrorMessage(
            json?.error?.message ??
              "Layanan AI sedang sibuk sementara. Silakan tekan tombol lagi sebentar.",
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
                ? "Masuk dengan akun terverifikasi lalu unggah PDF CV untuk melihat alasan kecocokan, celah utama, poin CV yang perlu ditonjolkan, dan prediksi wawancara."
                : "Unggah PDF CV terlebih dahulu agar AI dapat memetakan kecocokanmu, celah skill, poin CV yang wajib ditonjolkan, dan pertanyaan wawancara untuk posisi ini."}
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
            <span>Tersimpan · Cache AI</span>
          </Chip>
        ) : null}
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
            wawancara khusus posisi ini.
          </div>

          {!isUnlocked ? (
            <div className="space-y-3 rounded-xl border border-[#99F6E4] bg-[#F0FDFA] p-4">
              <p className="text-xs leading-relaxed text-[#0F766E]">
                Bagikan kartu skor AI CV Review ke media sosial sekali saja untuk membuka Saran
                Taktis AI dan 30 rekomendasi lowongan paling cocok secara gratis.
              </p>
              <Link
                href="/cv/share"
                className={buttonVariants({
                  variant: "primary",
                  size: "md",
                  className: "min-h-[44px] w-full sm:w-auto",
                })}
              >
                <span>Bagikan ke Sosmed untuk Buka</span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            </div>
          ) : (
            <>
              {errorMessage ? (
                <div
                  role="alert"
                  className="flex items-start gap-2.5 rounded-xl border border-[#FECDD3] bg-[#FFF1F2] p-3.5 text-xs font-medium text-[#BE123C]"
                >
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{errorMessage}</span>
                </div>
              ) : null}

              <Button
                variant="primary"
                size="lg"
                onClick={handleGenerate}
                className="min-h-[44px] w-full sm:w-auto"
              >
                <Sparkles className="h-4 w-4" aria-hidden="true" />
                <span>Buat Saran Taktis AI</span>
              </Button>
            </>
          )}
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
    </section>
  );
}
