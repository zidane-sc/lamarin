"use client";

import type { DetectedFilterChip } from "@lamarin/ai";
import type {
  AiQuotaStatus,
  CategoryCluster,
  EmploymentType,
  RelaxedFilterKey,
  WorkMode,
} from "@lamarin/db";
import { CREDIT_COSTS } from "@lamarin/db/credits";
import { ArrowRight, Coins, RotateCcw, Search, Sparkles, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { type SyntheticEvent, useEffect, useRef, useState } from "react";
import { buildAiLoginHref, buildVerifyEmailHref } from "@/components/search/AiSearchResultsPanel";
import { AI_SAMPLE_PROMPTS } from "@/components/search/useAiJobSearch";
import { Button, buttonVariants } from "@/components/ui/Button";
import { Chip } from "@/components/ui/Chip";
import { cn } from "@/components/ui/cn";

export type JobsSearchTab = "catalog" | "ai";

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
    label: "Software Engineer Jakarta",
    q: "Software",
    cluster: "software-it",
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
    label: "Finance & Akuntansi",
    q: "Finance",
    cluster: "finance-admin",
  },
] as const;

const AI_PREVIEW_CHIPS = ["Full-time", "Software & IT", "Golang", "Remote"] as const;

export interface SearchCapsuleProps {
  activeTab: JobsSearchTab;
  onTabChange: (tab: JobsSearchTab) => void;
  catalogValue: string;
  onCatalogSearchChange: (q: string) => void;
  onQuickPreset?: (preset: QuickSearchPreset) => void;
  isCatalogLoading?: boolean;
  hideQuickPresets?: boolean;
  aiValue: string;
  onAiValueChange: (q: string) => void;
  onAiSubmit: () => void;
  onAiClear?: () => void;
  onAiSamplePromptClick?: (promptText: string) => void;
  onAiRemoveChip?: (chip: DetectedFilterChip) => void;
  onAiReset?: () => void;
  detectedChips?: readonly DetectedFilterChip[];
  relaxedFilters?: readonly RelaxedFilterKey[];
  aiQuota?: AiQuotaStatus | null;
  creditBalance?: number | null;
  nlSearchCost?: number;
  aiDisabledMessage?: string | null;
  isAiLoading?: boolean;
  aiValidationError?: string | null;
  hasAiError?: boolean;
  isAuthenticated: boolean;
  isVerifiedUser: boolean;
  userEmail?: string | null;
  className?: string;
}

export function SearchCapsule({
  activeTab,
  onTabChange,
  catalogValue,
  onCatalogSearchChange,
  onQuickPreset,
  isCatalogLoading = false,
  hideQuickPresets = false,
  aiValue,
  onAiValueChange,
  onAiSubmit,
  onAiClear,
  onAiSamplePromptClick,
  onAiRemoveChip,
  onAiReset,
  detectedChips = [],
  relaxedFilters = [],
  aiQuota = null,
  creditBalance = null,
  nlSearchCost = CREDIT_COSTS.NL_SEARCH,
  aiDisabledMessage = null,
  isAiLoading = false,
  aiValidationError = null,
  hasAiError = false,
  isAuthenticated,
  isVerifiedUser,
  userEmail = null,
  className,
}: SearchCapsuleProps) {
  const router = useRouter();
  const [catalogInputValue, setCatalogInputValue] = useState(catalogValue);
  const debounceTimerRef = useRef<number | undefined>(undefined);
  const latestCommittedCatalogRef = useRef(catalogValue);

  useEffect(() => {
    if (catalogValue !== latestCommittedCatalogRef.current) {
      latestCommittedCatalogRef.current = catalogValue;
      setCatalogInputValue(catalogValue);
    }
  }, [catalogValue]);

  useEffect(() => {
    return () => {
      window.clearTimeout(debounceTimerRef.current);
    };
  }, []);

  function clearPendingDebounce() {
    window.clearTimeout(debounceTimerRef.current);
    debounceTimerRef.current = undefined;
  }

  const isAiTab = activeTab === "ai";
  const currentInputValue = isAiTab ? aiValue : catalogInputValue;
  const loginHref = buildAiLoginHref(aiValue);
  const verifyEmailHref = buildVerifyEmailHref(userEmail);

  function handleInputChange(nextValue: string) {
    if (isAiTab) {
      onAiValueChange(nextValue);
      return;
    }

    setCatalogInputValue(nextValue);
    clearPendingDebounce();

    debounceTimerRef.current = window.setTimeout(() => {
      const catalogQuery = nextValue.trim().slice(0, 120);
      if (catalogQuery !== latestCommittedCatalogRef.current.trim()) {
        latestCommittedCatalogRef.current = catalogQuery;
        onCatalogSearchChange(catalogQuery);
      }
    }, 300);
  }

  function handleClear() {
    if (isAiTab) {
      if (onAiClear) {
        onAiClear();
      } else {
        onAiValueChange("");
      }
      return;
    }

    clearPendingDebounce();
    setCatalogInputValue("");
    if (latestCommittedCatalogRef.current.trim() !== "") {
      latestCommittedCatalogRef.current = "";
      onCatalogSearchChange("");
    }
  }

  function handleSubmit(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    clearPendingDebounce();

    if (isAiTab) {
      if (!isAuthenticated) {
        router.push(loginHref);
        return;
      }
      if (!isVerifiedUser) {
        router.push(verifyEmailHref);
        return;
      }
      onAiSubmit();
      return;
    }

    const catalogQuery = catalogInputValue.trim().slice(0, 120);
    latestCommittedCatalogRef.current = catalogQuery;
    onCatalogSearchChange(catalogQuery);
  }

  function handleQuickPillClick(preset: QuickSearchPreset) {
    clearPendingDebounce();
    onTabChange("catalog");
    if (onQuickPreset) {
      latestCommittedCatalogRef.current = preset.q;
      setCatalogInputValue(preset.q);
      onQuickPreset(preset);
      return;
    }
    latestCommittedCatalogRef.current = preset.q;
    setCatalogInputValue(preset.q);
    onCatalogSearchChange(preset.q);
  }

  function handleTabClick(nextTab: JobsSearchTab) {
    clearPendingDebounce();
    onTabChange(nextTab);
  }

  return (
    <div className={cn("space-y-2.5", className)}>
      <div className="rounded-[14px] border border-[#99F6E4] bg-white p-3.5 shadow-[0_8px_24px_rgba(15,118,110,0.09)]">
        {/* Dual-mode tabs inside #F1F5F9 control well */}
        <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
          <div
            role="tablist"
            aria-label="Mode pencarian lowongan"
            className="inline-flex max-w-full flex-wrap items-center gap-1 rounded-[10px] bg-[#F1F5F9] p-1"
          >
            <button
              type="button"
              role="tab"
              aria-selected={!isAiTab}
              onClick={() => handleTabClick("catalog")}
              className={cn(
                "inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-lg px-3.5 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F766E] sm:min-h-[36px]",
                !isAiTab
                  ? "bg-white text-[#0F766E] shadow-xs"
                  : "text-[#334155] hover:bg-white/70 hover:text-[#0F766E]",
              )}
            >
              <span>Cari Katalog · Gratis</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={isAiTab}
              onClick={() => handleTabClick("ai")}
              className={cn(
                "inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-lg px-3.5 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F766E] sm:min-h-[36px]",
                isAiTab
                  ? "bg-white text-[#0F766E] shadow-xs"
                  : "text-[#334155] hover:bg-white/70 hover:text-[#0F766E]",
              )}
            >
              <Sparkles className="h-3.5 w-3.5 text-[#0F766E]" aria-hidden="true" />
              <span>Pencarian Pintar AI</span>
            </button>
          </div>

          {!isAiTab ? (
            isCatalogLoading ? (
              <span className="text-xs font-medium text-[#0F766E]">Memperbarui hasil…</span>
            ) : null
          ) : isVerifiedUser ? (
            <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-[#5B6779]">
              {aiDisabledMessage ? (
                <span className="inline-flex items-center gap-1 rounded-full border border-[#FDE68A] bg-[#FFFBEB] px-2.5 py-0.5 font-semibold text-[#B45309]">
                  Pemeliharaan Sementara
                </span>
              ) : null}
              <span className="inline-flex items-center gap-1 rounded-full border border-[#99F6E4] bg-[#F0FDFA] px-2.5 py-0.5 font-semibold text-[#0F766E]">
                <Coins className="h-3 w-3" aria-hidden="true" />
                <span>
                  <span className="tnum-strict">{nlSearchCost}</span> Kredit / kueri baru
                </span>
              </span>
              {typeof creditBalance === "number" ? (
                <span>
                  Saldo:{" "}
                  <Link
                    href="/credits"
                    prefetch={false}
                    className={cn(
                      "font-bold hover:underline",
                      creditBalance < nlSearchCost ? "text-[#BE123C]" : "text-[#0F766E]",
                    )}
                  >
                    <span className="tnum-strict">{creditBalance}</span> kredit
                  </Link>
                </span>
              ) : aiQuota ? (
                <span>
                  Sisa:{" "}
                  <span className="tnum-strict font-semibold text-[#0F766E]">
                    {aiQuota.remaining}
                  </span>
                </span>
              ) : null}
            </div>
          ) : isAuthenticated ? (
            <span className="text-xs font-semibold text-[#B45309]">Perlu verifikasi email</span>
          ) : (
            <span className="text-xs font-medium text-[#5B6779]">
              +{20} kredit gratis setelah daftar &amp; verifikasi
            </span>
          )}
        </div>

        {/* Search input & submit row */}
        <form onSubmit={handleSubmit} className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
          <div className="relative flex min-w-0 flex-1 items-center">
            {isAiTab ? (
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
              name={isAiTab ? "ai_query" : "q"}
              value={currentInputValue}
              onChange={(event) => handleInputChange(event.target.value)}
              maxLength={isAiTab ? 300 : 120}
              aria-label={
                isAiTab
                  ? "Ceritakan lowongan yang kamu cari dengan bahasa sehari-hari"
                  : "Cari posisi, perusahaan, atau keahlian"
              }
              placeholder={
                isAiTab
                  ? "backend engineer golang yang bisa remote di Jakarta"
                  : "Cari posisi atau skill..."
              }
              className="h-11 min-h-[44px] w-full rounded-[10px] border border-[#CBD5E1] bg-[#F9FAFB] pl-10 pr-11 text-sm text-[#111827] placeholder:text-[#5B6779] transition-colors focus:border-[#0F766E] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#99F6E4]/60"
            />
            {currentInputValue.length > 0 ? (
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

          {isAiTab && !isAuthenticated ? (
            <Link
              href={loginHref}
              prefetch={false}
              className={buttonVariants({
                variant: "primary",
                size: "lg",
                className: "min-h-[44px] w-full shrink-0 sm:w-auto",
              })}
            >
              <Sparkles className="h-4 w-4" aria-hidden="true" />
              <span>Masuk &amp; Cari Pakai AI →</span>
            </Link>
          ) : isAiTab && !isVerifiedUser ? (
            <Link
              href={verifyEmailHref}
              prefetch={false}
              className={buttonVariants({
                variant: "primary",
                size: "lg",
                className: "min-h-[44px] w-full shrink-0 sm:w-auto",
              })}
            >
              <Sparkles className="h-4 w-4" aria-hidden="true" />
              <span>Verifikasi Email &amp; Cari →</span>
            </Link>
          ) : (
            <Button
              type="submit"
              variant="primary"
              size="lg"
              disabled={isAiTab && (isAiLoading || Boolean(aiDisabledMessage))}
              className="min-h-[44px] w-full shrink-0 sm:w-auto"
            >
              <span>Temukan Loker</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Button>
          )}
        </form>

        {isAiTab && aiDisabledMessage ? (
          <p
            role="status"
            className="mt-2.5 rounded-lg border border-[#FDE68A] bg-[#FFFBEB] px-3 py-2 text-xs font-medium text-[#B45309]"
          >
            {aiDisabledMessage}
          </p>
        ) : null}

        {isAiTab && aiValidationError ? (
          <p role="alert" className="mt-2 text-xs font-medium text-[#BE123C]">
            {aiValidationError}
          </p>
        ) : null}

        {/* Verified AI Search: Detected Filter Chips Bar */}
        {isAiTab && isVerifiedUser && detectedChips.length > 0 && !hasAiError ? (
          <div className="mt-3.5 flex flex-wrap items-center gap-2 border-t border-[#F1F5F9] pt-3.5">
            <span className="text-xs font-semibold text-[#334155]">Filter terdeteksi:</span>

            {detectedChips.map((chip) => {
              const isRelaxedChip =
                chip.key !== "skill" && relaxedFilters.includes(chip.key as RelaxedFilterKey);

              return (
                <span
                  key={`${chip.key}:${chip.value}`}
                  title={
                    isRelaxedChip
                      ? "Filter ini dilonggarkan otomatis agar hasil relevan tetap muncul"
                      : undefined
                  }
                  className={cn(
                    "inline-flex items-center gap-1 rounded-full border py-0 pl-3 pr-0.5 text-xs font-semibold sm:py-0.5 sm:pr-1.5",
                    isRelaxedChip
                      ? "border-dashed border-[#F59E0B] bg-[#FFFBEB] text-[#B45309]"
                      : "border-[#99F6E4] bg-[#F0FDFA] text-[#0F766E]",
                  )}
                >
                  <span className={isRelaxedChip ? "line-through decoration-[#B45309]/70" : ""}>
                    {chip.label}
                  </span>
                  {isRelaxedChip ? (
                    <span className="text-[10px] font-medium opacity-90">(dilonggarkan)</span>
                  ) : null}
                  <button
                    type="button"
                    disabled={isAiLoading}
                    onClick={() => onAiRemoveChip?.(chip)}
                    aria-label={`Hapus filter ${chip.label}`}
                    className={cn(
                      "inline-flex min-h-[44px] min-w-[44px] cursor-pointer items-center justify-center rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 disabled:cursor-not-allowed disabled:opacity-50 sm:h-5 sm:w-5 sm:min-h-0 sm:min-w-0",
                      isRelaxedChip
                        ? "text-[#B45309] hover:bg-[#FEF3C7] hover:text-[#92400E] focus-visible:outline-[#B45309]"
                        : "text-[#0F766E] hover:bg-[#CCFBF1] hover:text-[#115E59] focus-visible:outline-[#0F766E]",
                    )}
                  >
                    <X className="h-3.5 w-3.5 sm:h-3 sm:w-3" aria-hidden="true" />
                  </button>
                </span>
              );
            })}

            {onAiReset ? (
              <button
                type="button"
                disabled={isAiLoading}
                onClick={onAiReset}
                className="inline-flex min-h-[44px] cursor-pointer items-center gap-1 rounded-full px-3 text-xs font-semibold text-[#5B6779] transition-colors hover:bg-[#F1F5F9] hover:text-[#111827] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F766E] disabled:cursor-not-allowed disabled:opacity-50 sm:min-h-[32px] sm:px-2.5"
              >
                <RotateCcw className="h-3 w-3" aria-hidden="true" />
                <span>Atur ulang</span>
              </button>
            ) : null}
          </div>
        ) : null}

        {/* Verified AI Search: Quick Sample Prompts */}
        {isAiTab && isVerifiedUser ? (
          <div className="mt-3.5 flex flex-wrap items-center gap-2 border-t border-[#F1F5F9] pt-3.5">
            <span className="text-xs font-medium text-[#5B6779]">Contoh pencarian:</span>
            {AI_SAMPLE_PROMPTS.map((promptText) => (
              <button
                key={promptText}
                type="button"
                disabled={isAiLoading}
                onClick={() => onAiSamplePromptClick?.(promptText)}
                className="inline-flex min-h-[44px] cursor-pointer items-center rounded-full border border-[#E5E7EB] bg-[#F9FAFB] px-3 text-xs font-medium text-[#334155] transition-colors hover:border-[#99F6E4] hover:bg-[#F0FDFA] hover:text-[#0F766E] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F766E] disabled:cursor-not-allowed disabled:opacity-50 sm:min-h-[32px]"
              >
                {promptText}
              </button>
            ))}
          </div>
        ) : null}

        {/* Guest / Unverified AI Search Preview Info Strip */}
        {isAiTab && !isVerifiedUser ? (
          <div className="mt-3 flex flex-col gap-2 rounded-xl border border-[#99F6E4] bg-[#F0FDFA] p-3 text-xs sm:flex-row sm:items-center sm:justify-between">
            <div className="space-y-1.5">
              <p className="font-semibold text-[#0F766E]">
                Pratinjau deteksi otomatis dari kalimat:{" "}
                <span className="font-normal text-[#115E59]">
                  &ldquo;backend engineer golang remote&rdquo;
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
              onClick={() => handleTabClick("catalog")}
              className="inline-flex min-h-[44px] shrink-0 cursor-pointer items-center justify-center rounded-lg border border-[#99F6E4] bg-white px-3 text-xs font-semibold text-[#0F766E] hover:bg-[#CCFBF1]/40 sm:min-h-[36px]"
            >
              Kembali ke Filter Gratis
            </button>
          </div>
        ) : null}
      </div>

      {/* Quick search pills (Catalog mode) */}
      {!isAiTab && !hideQuickPresets ? (
        <div className="flex flex-nowrap items-center gap-1.5 overflow-x-auto pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden md:flex-wrap md:gap-2 md:overflow-visible md:pb-0">
          <span className="shrink-0 text-xs font-medium text-[#5B6779]">Populer:</span>
          {QUICK_SEARCH_PRESETS.map((preset) => (
            <button
              key={preset.label}
              type="button"
              onClick={() => handleQuickPillClick(preset)}
              className="inline-flex min-h-[44px] shrink-0 cursor-pointer items-center whitespace-nowrap rounded-full border border-[#E5E7EB] bg-white px-3.5 text-xs font-medium text-[#334155] transition-colors hover:border-[#99F6E4] hover:bg-[#F0FDFA] hover:text-[#0F766E] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F766E] sm:min-h-[34px] sm:px-3"
            >
              {preset.label}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
