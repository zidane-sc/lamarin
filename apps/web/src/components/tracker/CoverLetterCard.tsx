"use client";

import type { CoverLetterLanguage, CoverLetterTone } from "@lamarin/db";
import { AlertCircle, ArrowRight, Check, Copy, FileText, RefreshCw, Sparkles } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Button, buttonVariants } from "@/components/ui/Button";
import { Chip } from "@/components/ui/Chip";
import { cn } from "@/components/ui/cn";

export interface CoverLetterCardProps {
  jobId: string;
  initialDraft?: {
    content: string;
    language: CoverLetterLanguage;
    tone: CoverLetterTone;
  } | null;
  canGenerate: boolean;
  loginHref?: string;
  className?: string;
  embedded?: boolean;
  onDraftGenerated?: (draft: {
    content: string;
    language: CoverLetterLanguage;
    tone: CoverLetterTone;
    savedId: string | null;
  }) => void;
}

interface GeneratedCoverLetterPayload {
  content: string;
  variantIndex: number;
  totalVariants: number;
  usedSkills: string[];
  language: CoverLetterLanguage;
  tone: CoverLetterTone;
  savedId: string | null;
}

const LANGUAGE_OPTIONS: ReadonlyArray<{ value: CoverLetterLanguage; label: string }> = [
  { value: "id", label: "Indonesia" },
  { value: "en", label: "English" },
];

const TONE_OPTIONS: ReadonlyArray<{ value: CoverLetterTone; label: string }> = [
  { value: "semi-formal", label: "Semi-Formal" },
  { value: "formal", label: "Formal" },
  { value: "startup", label: "Startup Santai" },
];

function extractApiErrorMessage(payload: unknown, fallback: string): string {
  if (!payload || typeof payload !== "object" || !("error" in payload)) {
    return fallback;
  }
  const errObj = payload.error;
  if (errObj && typeof errObj === "object" && "message" in errObj) {
    if (typeof errObj.message === "string" && errObj.message.trim().length > 0) {
      return errObj.message;
    }
  }
  return fallback;
}

function parseGenerateSuccess(payload: unknown): GeneratedCoverLetterPayload | null {
  if (!payload || typeof payload !== "object" || !("data" in payload)) {
    return null;
  }
  const data = payload.data;
  if (!data || typeof data !== "object") {
    return null;
  }
  if (
    !("content" in data) ||
    typeof data.content !== "string" ||
    !("variantIndex" in data) ||
    typeof data.variantIndex !== "number" ||
    !("totalVariants" in data) ||
    typeof data.totalVariants !== "number"
  ) {
    return null;
  }

  const language: CoverLetterLanguage = "language" in data && data.language === "en" ? "en" : "id";
  const tone: CoverLetterTone =
    "tone" in data &&
    (data.tone === "formal" || data.tone === "semi-formal" || data.tone === "startup")
      ? data.tone
      : "semi-formal";
  const usedSkills: string[] =
    "usedSkills" in data && Array.isArray(data.usedSkills)
      ? data.usedSkills.filter((skill): skill is string => typeof skill === "string")
      : [];
  const savedId: string | null =
    "savedId" in data && typeof data.savedId === "string" ? data.savedId : null;

  return {
    content: data.content,
    variantIndex: data.variantIndex,
    totalVariants: Math.max(1, data.totalVariants),
    usedSkills,
    language,
    tone,
    savedId,
  };
}

async function copyTextToClipboard(text: string): Promise<boolean> {
  if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fallback below
    }
  }

  if (typeof document === "undefined") {
    return false;
  }

  try {
    const textarea = document.createElement("textarea");
    textarea.value = text;
    textarea.setAttribute("readonly", "");
    textarea.style.position = "fixed";
    textarea.style.opacity = "0";
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

export function CoverLetterCard({
  jobId,
  initialDraft = null,
  canGenerate,
  loginHref = "/login",
  className,
  embedded = false,
  onDraftGenerated,
}: CoverLetterCardProps) {
  const [language, setLanguage] = useState<CoverLetterLanguage>(initialDraft?.language ?? "id");
  const [tone, setTone] = useState<CoverLetterTone>(initialDraft?.tone ?? "semi-formal");
  const [content, setContent] = useState<string>(initialDraft?.content ?? "");
  const [variantIndex, setVariantIndex] = useState<number>(0);
  const [totalVariants, setTotalVariants] = useState<number>(3);
  const [usedSkills, setUsedSkills] = useState<string[]>([]);
  const [isGenerating, setIsGenerating] = useState<boolean>(false);
  const [copied, setCopied] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const copiedTimerRef = useRef<number | undefined>(undefined);
  const abortControllerRef = useRef<AbortController | null>(null);
  const requestSeqRef = useRef<number>(0);

  useEffect(() => {
    return () => {
      window.clearTimeout(copiedTimerRef.current);
      abortControllerRef.current?.abort();
    };
  }, []);

  async function requestCoverLetter(params: {
    nextLanguage: CoverLetterLanguage;
    nextTone: CoverLetterTone;
    nextVariantIndex: number;
  }) {
    if (!canGenerate) {
      return;
    }

    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;

    requestSeqRef.current += 1;
    const seq = requestSeqRef.current;

    setIsGenerating(true);
    setErrorMessage(null);
    setCopied(false);

    try {
      const response = await fetch("/api/cover-letters/generate", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          jobId,
          language: params.nextLanguage,
          tone: params.nextTone,
          variantIndex: params.nextVariantIndex,
        }),
        signal: controller.signal,
      });

      const payload: unknown = await response.json().catch(() => null);
      if (seq !== requestSeqRef.current) {
        return;
      }

      if (!response.ok) {
        setErrorMessage(
          extractApiErrorMessage(payload, "Gagal menyusun draf surat lamaran. Silakan coba lagi."),
        );
        return;
      }

      const parsed = parseGenerateSuccess(payload);
      if (!parsed) {
        setErrorMessage("Format respons draf surat lamaran tidak dikenali.");
        return;
      }

      setContent(parsed.content);
      setLanguage(parsed.language);
      setTone(parsed.tone);
      setVariantIndex(parsed.variantIndex);
      setTotalVariants(parsed.totalVariants);
      setUsedSkills(parsed.usedSkills);
      onDraftGenerated?.({
        content: parsed.content,
        language: parsed.language,
        tone: parsed.tone,
        savedId: parsed.savedId,
      });
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") {
        return;
      }
      if (seq !== requestSeqRef.current) {
        return;
      }
      setErrorMessage("Koneksi terputus saat menyusun draf surat lamaran. Coba ulangi.");
    } finally {
      if (seq === requestSeqRef.current) {
        setIsGenerating(false);
      }
    }
  }

  function handleLanguageSelect(nextLanguage: CoverLetterLanguage) {
    setLanguage(nextLanguage);
    if (canGenerate && content.trim().length > 0) {
      void requestCoverLetter({
        nextLanguage,
        nextTone: tone,
        nextVariantIndex: variantIndex,
      });
    }
  }

  function handleToneSelect(nextTone: CoverLetterTone) {
    setTone(nextTone);
    if (canGenerate && content.trim().length > 0) {
      void requestCoverLetter({
        nextLanguage: language,
        nextTone,
        nextVariantIndex: variantIndex,
      });
    }
  }

  function handleGenerateInitial() {
    void requestCoverLetter({
      nextLanguage: language,
      nextTone: tone,
      nextVariantIndex: 0,
    });
  }

  function handleNextVariant() {
    const nextIndex = (variantIndex + 1) % Math.max(1, totalVariants);
    void requestCoverLetter({
      nextLanguage: language,
      nextTone: tone,
      nextVariantIndex: nextIndex,
    });
  }

  async function handleCopy() {
    if (!content.trim()) {
      return;
    }
    const ok = await copyTextToClipboard(content);
    if (!ok) {
      setErrorMessage("Tidak dapat menyalin otomatis. Silakan blok dan salin teks secara manual.");
      return;
    }

    setCopied(true);
    if (copiedTimerRef.current) {
      window.clearTimeout(copiedTimerRef.current);
    }
    copiedTimerRef.current = window.setTimeout(() => {
      setCopied(false);
    }, 2500);
  }

  const hasDraft = content.trim().length > 0;

  return (
    <section
      id={embedded ? undefined : "cover-letter"}
      className={cn(
        embedded
          ? "rounded-xl border border-[#E5E7EB] bg-white p-4"
          : "scroll-mt-24 rounded-[14px] border border-[#E5E7EB] bg-white p-5 shadow-card sm:p-6",
        className,
      )}
    >
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#99F6E4] bg-[#F0FDFA] text-[#0F766E]">
            <FileText className="h-4 w-4" aria-hidden="true" />
          </span>
          <h2 className="text-base font-bold leading-snug text-[#111827]">
            Draf Surat Lamaran (Cover Letter)
          </h2>
        </div>
        <Chip variant="teal">Template Pintar · Instan</Chip>
      </div>

      {/* Controls: Language & Tone Pills */}
      <div className="mt-4 space-y-3">
        <fieldset className="border-0 p-0">
          <legend className="mb-1.5 text-[11px] font-semibold tracking-wide text-[#5B6779] uppercase">
            Bahasa Surat
          </legend>
          <div className="flex flex-wrap gap-2">
            {LANGUAGE_OPTIONS.map((option) => {
              const isSelected = language === option.value;
              return (
                <button
                  key={option.value}
                  type="button"
                  aria-pressed={isSelected}
                  disabled={isGenerating}
                  onClick={() => handleLanguageSelect(option.value)}
                  className={cn(
                    "inline-flex min-h-[44px] items-center justify-center rounded-lg border px-3.5 text-xs font-semibold transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F766E] disabled:opacity-60 sm:min-h-[38px]",
                    isSelected
                      ? "border-[#0F766E] bg-[#0F766E] text-white"
                      : "border-[#D1D5DB] bg-white text-[#334155] hover:bg-[#F9FAFB]",
                  )}
                >
                  {option.label}
                </button>
              );
            })}
          </div>
        </fieldset>

        <fieldset className="border-0 p-0">
          <legend className="mb-1.5 text-[11px] font-semibold tracking-wide text-[#5B6779] uppercase">
            Gaya Bahasa
          </legend>
          <div className="flex flex-wrap gap-2">
            {TONE_OPTIONS.map((option) => {
              const isSelected = tone === option.value;
              return (
                <button
                  key={option.value}
                  type="button"
                  aria-pressed={isSelected}
                  disabled={isGenerating}
                  onClick={() => handleToneSelect(option.value)}
                  className={cn(
                    "inline-flex min-h-[44px] items-center justify-center rounded-lg border px-3 text-xs font-semibold transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F766E] disabled:opacity-60 sm:min-h-[38px]",
                    isSelected
                      ? "border-[#99F6E4] bg-[#F0FDFA] text-[#0F766E]"
                      : "border-[#E5E7EB] bg-[#F9FAFB] text-[#334155] hover:bg-[#F1F5F9]",
                  )}
                >
                  {option.label}
                </button>
              );
            })}
          </div>
        </fieldset>
      </div>

      {/* Error Alert */}
      {errorMessage ? (
        <div
          role="alert"
          className="mt-3.5 flex items-start gap-2 rounded-lg border border-[#FECDD3] bg-[#FFF1F2] px-3 py-2.5 text-xs text-[#BE123C]"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{errorMessage}</span>
        </div>
      ) : null}

      {/* Preview Box */}
      {hasDraft ? (
        <div className="mt-4 space-y-3">
          <div className="rounded-[10px] border border-[#E5E7EB] bg-[#F9FAFB] p-4">
            <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 border-b border-[#E5E7EB] pb-2">
              <span className="text-[11px] font-semibold text-[#5B6779]">
                Variasi {variantIndex + 1} dari {totalVariants}
              </span>
              {usedSkills.length > 0 ? (
                <span className="text-[11px] font-medium text-[#0F766E]">
                  Menonjolkan {usedSkills.length} skill relevan
                </span>
              ) : null}
            </div>

            <div className="max-h-[320px] overflow-y-auto pr-1 text-[13px] leading-relaxed whitespace-pre-line text-[#111827]">
              {content}
            </div>
          </div>

          {usedSkills.length > 0 ? (
            <div className="flex flex-wrap items-center gap-1.5">
              {usedSkills.map((skill) => (
                <Chip key={skill} variant="teal">
                  {skill}
                </Chip>
              ))}
            </div>
          ) : null}

          <div className="flex flex-col gap-2.5 sm:flex-row sm:flex-wrap">
            <Button
              variant="primary"
              size="md"
              onClick={handleCopy}
              disabled={isGenerating}
              className="min-h-[44px] w-full flex-1"
            >
              {copied ? (
                <>
                  <Check className="h-4 w-4" aria-hidden="true" />
                  <span>Tersalin ✓</span>
                </>
              ) : (
                <>
                  <Copy className="h-4 w-4" aria-hidden="true" />
                  <span>Salin Surat</span>
                </>
              )}
            </Button>

            {canGenerate ? (
              <Button
                variant="secondary"
                size="md"
                onClick={handleNextVariant}
                disabled={isGenerating}
                className="min-h-[44px] w-full flex-1"
              >
                <RefreshCw
                  className={cn("h-4 w-4", isGenerating && "animate-spin")}
                  aria-hidden="true"
                />
                <span>{isGenerating ? "Menyusun..." : "Variasi Kalimat"}</span>
              </Button>
            ) : null}
          </div>
        </div>
      ) : (
        <div className="mt-4 rounded-[10px] border border-dashed border-[#CBD5E1] bg-[#F9FAFB] p-4">
          <p className="text-xs leading-relaxed text-[#5B6779]">
            {canGenerate
              ? "Susun draf surat lamaran rapi dalam Bahasa Indonesia atau English yang otomatis menyesuaikan latar belakang CV-mu dengan kebutuhan lowongan ini — tanpa memakai kuota AI."
              : "Masuk dan verifikasi email akunmu untuk menyusun draf surat lamaran instan dalam Bahasa Indonesia maupun English."}
          </p>

          {canGenerate ? (
            <Button
              variant="primary"
              size="md"
              onClick={handleGenerateInitial}
              disabled={isGenerating}
              className="mt-3.5 min-h-[44px] w-full"
            >
              <Sparkles className="h-4 w-4" aria-hidden="true" />
              <span>{isGenerating ? "Menyusun Draf..." : "Susun Draf Surat Instan"}</span>
            </Button>
          ) : (
            <Link
              href={loginHref}
              className={buttonVariants({
                variant: "secondary",
                size: "md",
                className: "mt-3.5 min-h-[44px] w-full",
              })}
            >
              <span>Masuk untuk Menyusun Surat</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          )}
        </div>
      )}
    </section>
  );
}
