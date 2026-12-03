"use client";

import type { CategoryCluster, EmploymentType, WorkMode } from "@lamarin/db";
import { ArrowRight, Search, Sparkles, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/Button";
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
    if (latestCommittedRef.current.trim() !== "") {
      latestCommittedRef.current = "";
      onSearchChange("");
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    clearPendingDebounce();
    const catalogQuery = inputValue.trim().slice(0, 120);
    latestCommittedRef.current = catalogQuery;
    onSearchChange(catalogQuery);
  }

  function handleQuickPillClick(preset: QuickSearchPreset) {
    clearPendingDebounce();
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
    const trimmed = inputValue.trim().slice(0, 300);
    const targetPath =
      trimmed.length > 0 ? `/ai-search?q=${encodeURIComponent(trimmed)}` : "/ai-search";
    router.push(isAuthenticated ? targetPath : `/login?next=${encodeURIComponent(targetPath)}`);
  }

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
              aria-selected="true"
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg bg-white px-3.5 text-xs font-semibold text-[#0F766E] shadow-xs sm:min-h-[36px]"
            >
              <span>Cari Katalog · Gratis</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected="false"
              onClick={handleAiSearchModeClick}
              className="inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-lg px-3.5 text-xs font-semibold text-[#334155] transition-colors hover:bg-white/70 hover:text-[#0F766E] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F766E] sm:min-h-[36px]"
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
            <Search
              className="pointer-events-none absolute left-3.5 h-4 w-4 text-[#5B6779]"
              aria-hidden="true"
            />
            <input
              type="search"
              name="q"
              value={inputValue}
              onChange={(event) => handleInputChange(event.target.value)}
              maxLength={300}
              aria-label="Cari posisi, perusahaan, atau keahlian"
              placeholder="Cari posisi, skill (mis. React, SQL), atau perusahaan..."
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

          <Button
            type="submit"
            variant="primary"
            size="lg"
            className="min-h-[44px] w-full shrink-0 sm:w-auto"
          >
            <span>Temukan Loker</span>
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Button>
        </form>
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
