"use client";

import type { CategoryCluster, EmploymentType, WorkMode } from "@lamarin/db";
import { ArrowRight, Search, Sparkles, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { type SyntheticEvent, useEffect, useRef, useState } from "react";
import { Button, buttonVariants } from "@/components/ui/Button";
import { Chip } from "@/components/ui/Chip";
import { cn } from "@/components/ui/cn";

export interface QuickSearchPreset {
  label: string;
  q: string;
  cluster?: CategoryCluster | "all";
  employmentTypes?: EmploymentType[];
  workModes?: WorkMode[];
  city?: string;
}

const QUICK_SEARCH_PRESETS: readonly QuickSearchPreset[] = [
  {
    label: "Magang Software Jakarta",
    q: "Software",
    cluster: "software-it",
    employmentTypes: ["internship"],
    city: "Jakarta",
  },
  {
    label: "Remote Data Analyst",
    q: "Data Analyst",
    cluster: "data-analytics",
    workModes: ["remote"],
  },
  {
    label: "UI/UX Designer",
    q: "Designer",
    cluster: "uiux-design",
  },
  {
    label: "Fresh Grad Finance",
    q: "Finance",
    cluster: "finance-admin",
  },
] as const;

const AI_PREVIEW_CHIPS = ["Magang / Intern", "Software & IT", "Golang", "Remote"] as const;

export interface SearchCapsuleProps {
  value: string;
  onSearchChange: (q: string) => void;
  onQuickPreset?: (preset: QuickSearchPreset) => void;
  isAuthenticated: boolean;
  isLoading?: boolean;
  className?: string;
}

export function SearchCapsule({
  value,
  onSearchChange,
  onQuickPreset,
  isAuthenticated,
  isLoading = false,
  className,
}: SearchCapsuleProps) {
  const router = useRouter();
  const [inputValue, setInputValue] = useState(value);
  const [capsuleMode, setCapsuleMode] = useState<"catalog" | "ai_preview">("catalog");
  const debounceTimerRef = useRef<number | undefined>(undefined);
  const latestCommittedRef = useRef(value);

  useEffect(() => {
    if (value !== latestCommittedRef.current) {
      latestCommittedRef.current = value;
      setInputValue(value);
    }
  }, [value]);

  useEffect(() => {
    return () => {
      window.clearTimeout(debounceTimerRef.current);
    };
  }, []);

  function clearPendingDebounce() {
    window.clearTimeout(debounceTimerRef.current);
    debounceTimerRef.current = undefined;
  }

  function handleInputChange(nextValue: string) {
    setInputValue(nextValue);
    if (capsuleMode === "ai_preview") {
      return;
    }
    clearPendingDebounce();

    debounceTimerRef.current = window.setTimeout(() => {
      const catalogQuery = nextValue.trim().slice(0, 120);
      if (catalogQuery !== latestCommittedRef.current.trim()) {
        latestCommittedRef.current = catalogQuery;
        onSearchChange(catalogQuery);
      }
    }, 300);
  }

  function handleClear() {
    clearPendingDebounce();
    setInputValue("");
    if (capsuleMode === "catalog" && latestCommittedRef.current.trim() !== "") {
      latestCommittedRef.current = "";
      onSearchChange("");
    }
  }

  function buildAiTargetHref(): string {
    const trimmed = inputValue.trim().slice(0, 300);
    const targetPath =
      trimmed.length > 0 ? `/ai-search?q=${encodeURIComponent(trimmed)}` : "/ai-search";
    return isAuthenticated ? targetPath : `/login?next=${encodeURIComponent(targetPath)}`;
  }

  function handleSubmit(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    clearPendingDebounce();

    if (capsuleMode === "ai_preview") {
      router.push(buildAiTargetHref());
      return;
    }

    const catalogQuery = inputValue.trim().slice(0, 120);
    latestCommittedRef.current = catalogQuery;
    onSearchChange(catalogQuery);
  }

  function handleQuickPillClick(preset: QuickSearchPreset) {
    clearPendingDebounce();
    setCapsuleMode("catalog");
    if (onQuickPreset) {
      latestCommittedRef.current = preset.q;
      setInputValue(preset.q);
      onQuickPreset(preset);
      return;
    }
    latestCommittedRef.current = preset.q;
    setInputValue(preset.q);
    onSearchChange(preset.q);
  }

  function handleAiSearchModeClick() {
    if (isAuthenticated) {
      router.push(buildAiTargetHref());
      return;
    }
    clearPendingDebounce();
    setCapsuleMode("ai_preview");
  }

  const isAiPreview = capsuleMode === "ai_preview" && !isAuthenticated;

  return (
    <div className={cn("space-y-3", className)}>
      <div className="rounded-[14px] border border-[#99F6E4] bg-white p-4 shadow-[0_8px_24px_rgba(15,118,110,0.09)]">
        {/* Dual-mode tabs inside #F1F5F9 control well */}
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div
            role="tablist"
            aria-label="Mode pencarian lowongan"
            className="inline-flex max-w-full flex-wrap items-center gap-1 rounded-[10px] bg-[#F1F5F9] p-1"
          >
            <button
              type="button"
              role="tab"
              aria-selected={!isAiPreview}
              onClick={() => setCapsuleMode("catalog")}
              className={cn(
                "inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-lg px-3.5 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F766E] sm:min-h-[36px]",
                !isAiPreview
                  ? "bg-white text-[#0F766E] shadow-xs"
                  : "text-[#334155] hover:bg-white/70 hover:text-[#0F766E]",
              )}
            >
              <span>Cari Katalog · Gratis</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={isAiPreview}
              onClick={handleAiSearchModeClick}
              className={cn(
                "inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-lg px-3.5 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F766E] sm:min-h-[36px]",
                isAiPreview
                  ? "bg-white text-[#0F766E] shadow-xs"
                  : "text-[#334155] hover:bg-white/70 hover:text-[#0F766E]",
              )}
            >
              <Sparkles className="h-3.5 w-3.5 text-[#0F766E]" aria-hidden="true" />
              <span>Pencarian Pintar AI</span>
            </button>
          </div>

          {isLoading ? (
            <span className="text-xs font-medium text-[#0F766E]">Memperbarui hasil…</span>
          ) : null}
        </div>

        {/* Search input & submit row */}
        <form onSubmit={handleSubmit} className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
          <div className="relative flex min-w-0 flex-1 items-center">
            {isAiPreview ? (
              <Sparkles
                className="pointer-events-none absolute left-3.5 h-4 w-4 text-[#0F766E]"
                aria-hidden="true"
              />
            ) : (
              <Search
                className="pointer-events-none absolute left-3.5 h-4 w-4 text-[#5B6779]"
                aria-hidden="true"
              />
            )}
            <input
              type="search"
              name="q"
              value={inputValue}
              onChange={(event) => handleInputChange(event.target.value)}
              maxLength={300}
              aria-label={
                isAiPreview
                  ? "Tulis kriteria lowongan dengan kalimat alami"
                  : "Cari posisi, perusahaan, atau keahlian"
              }
              placeholder={
                isAiPreview ? 'Contoh: "magang backend remote"' : "Cari posisi atau skill..."
              }
              className="h-11 min-h-[44px] w-full rounded-[10px] border border-[#CBD5E1] bg-[#F9FAFB] pl-10 pr-11 text-sm text-[#111827] placeholder:text-[#5B6779] transition-colors focus:border-[#0F766E] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#99F6E4]/60"
            />
            {inputValue.length > 0 ? (
              <button
                type="button"
                onClick={handleClear}
                aria-label="Hapus kata kunci pencarian"
                className="absolute right-0.5 inline-flex h-10 w-10 min-h-[44px] min-w-[44px] cursor-pointer items-center justify-center rounded-lg text-[#5B6779] transition-colors hover:text-[#111827] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F766E]"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            ) : null}
          </div>

          {isAiPreview ? (
            <Link
              href={buildAiTargetHref()}
              className={buttonVariants({
                variant: "primary",
                size: "lg",
                className: "min-h-[44px] w-full shrink-0 sm:w-auto",
              })}
            >
              <Sparkles className="h-4 w-4" aria-hidden="true" />
              <span>Masuk &amp; Cari Pakai AI →</span>
            </Link>
          ) : (
            <Button
              type="submit"
              variant="primary"
              size="lg"
              className="min-h-[44px] w-full shrink-0 sm:w-auto"
            >
              <span>Temukan Loker</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Button>
          )}
        </form>

        {/* Guest AI Search Preview Info Strip */}
        {isAiPreview ? (
          <div className="mt-3 flex flex-col gap-2 rounded-xl border border-[#99F6E4] bg-[#F0FDFA] p-3 text-xs sm:flex-row sm:items-center sm:justify-between">
            <div className="space-y-1.5">
              <p className="font-semibold text-[#0F766E]">
                Pratinjau deteksi otomatis dari kalimat:{" "}
                <span className="font-normal text-[#115E59]">
                  &ldquo;magang backend golang remote&rdquo;
                </span>
              </p>
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] font-medium text-[#115E59]">Filter terdeteksi:</span>
                {AI_PREVIEW_CHIPS.map((chip) => (
                  <Chip key={chip} variant="teal" className="bg-white py-0 text-[11px]">
                    {chip}
                  </Chip>
                ))}
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                setCapsuleMode("catalog");
              }}
              className="inline-flex min-h-[44px] shrink-0 cursor-pointer items-center justify-center rounded-lg border border-[#99F6E4] bg-white px-3 text-xs font-semibold text-[#0F766E] hover:bg-[#CCFBF1]/40 sm:min-h-[36px]"
            >
              Kembali ke Filter Gratis
            </button>
          </div>
        ) : null}
      </div>

      {/* Quick search pills */}
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs font-medium text-[#5B6779]">Populer:</span>
        {QUICK_SEARCH_PRESETS.map((preset) => (
          <button
            key={preset.label}
            type="button"
            onClick={() => handleQuickPillClick(preset)}
            className="inline-flex min-h-[44px] cursor-pointer items-center rounded-full border border-[#E5E7EB] bg-white px-3.5 text-xs font-medium text-[#334155] transition-colors hover:border-[#99F6E4] hover:bg-[#F0FDFA] hover:text-[#0F766E] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F766E] sm:min-h-[34px] sm:px-3"
          >
            {preset.label}
          </button>
        ))}
      </div>
    </div>
  );
}
