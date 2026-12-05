"use client";

import type { DetectedFilterChip } from "@lamarin/ai";
import type { AiQuotaStatus, HybridSearchFilters } from "@lamarin/db";
import {
  AlertTriangle,
  ArrowRight,
  Compass,
  Info,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Sparkles,
  X,
} from "lucide-react";
import Link from "next/link";
import { type SyntheticEvent, useCallback, useEffect, useRef, useState } from "react";
import { MonogramJobCard } from "@/components/catalog/MonogramJobCard";
import { AiSearchCardSkeleton } from "@/components/search/AiSearchSkeletons";
import { Button, buttonVariants } from "@/components/ui/Button";
import { Chip } from "@/components/ui/Chip";
import { cn } from "@/components/ui/cn";
import {
  type AiSearchOverrides,
  type AiSearchResponseData,
  buildClearAllFiltersOverrides,
  buildOverridesAfterChipRemoval,
} from "@/lib/search/ai-search";

const SAMPLE_PROMPTS = [
  "Magang backend Golang remote",
  "Data analyst fresh graduate Jakarta",
  "UI/UX designer Figma hybrid",
  "Digital marketing SEO WFH",
] as const;

const TRANSPARENCY_STEPS = [
  {
    step: "01",
    title: "Tulis Keinginanmu",
    description:
      "Ketik posisi, keahlian, lokasi, atau cara kerja yang kamu incar dengan kalimat sehari-hari.",
    icon: Sparkles,
  },
  {
    step: "02",
    title: "Deteksi Filter Otomatis",
    description:
      "Sistem membaca peran, bidang karier, mode kerja, kota, dan skill menjadi chip filter yang bisa kamu lepas kapan saja.",
    icon: SlidersHorizontal,
  },
  {
    step: "03",
    title: "Urutan Paling Relevan",
    description:
      "Lowongan disusun berdasarkan kedekatan makna pencarian, kesesuaian keahlian, dan kelengkapan informasi.",
    icon: Compass,
  },
] as const;

interface SearchErrorState {
  message: string;
  isRateOrQuotaLimit: boolean;
  isAuthError: boolean;
}

interface ParsedSearchApiSuccess {
  ok: true;
  data: AiSearchResponseData;
}

interface ParsedSearchApiError {
  ok: false;
  code: string | null;
  message: string;
}

interface RawSearchApiEnvelope {
  data?: unknown;
  error?: {
    code?: unknown;
    message?: unknown;
  };
}

function parseSearchApiEnvelope(
  payload: unknown,
  httpOk: boolean,
): ParsedSearchApiSuccess | ParsedSearchApiError {
  if (typeof payload !== "object" || payload === null || Array.isArray(payload)) {
    return {
      ok: false,
      code: null,
      message: "Format respons pencarian tidak dikenali.",
    };
  }

  const envelope = payload as RawSearchApiEnvelope;

  if (!httpOk || envelope.error !== undefined) {
    const code =
      envelope.error && typeof envelope.error.code === "string" ? envelope.error.code : null;
    const message =
      envelope.error && typeof envelope.error.message === "string"
        ? envelope.error.message
        : "Gagal menjalankan pencarian pintar saat ini. Silakan coba lagi.";
    return { ok: false, code, message };
  }

  if (typeof envelope.data !== "object" || envelope.data === null || Array.isArray(envelope.data)) {
    return {
      ok: false,
      code: null,
      message: "Data hasil pencarian tidak tersedia.",
    };
  }

  return {
    ok: true,
    data: envelope.data as AiSearchResponseData,
  };
}

function isAbortError(error: unknown): boolean {
  return (
    (error instanceof DOMException && error.name === "AbortError") ||
    (error instanceof Error && error.name === "AbortError")
  );
}

export interface AiSearchWorkspaceProps {
  initialQuota: AiQuotaStatus;
  initialQuery?: string;
  initialNowMs?: number;
}

export function AiSearchWorkspace({
  initialQuota,
  initialQuery = "",
  initialNowMs,
}: AiSearchWorkspaceProps) {
  const trimmedInitialQuery = initialQuery.trim();

  const [queryInput, setQueryInput] = useState<string>(initialQuery);
  const [quota, setQuota] = useState<AiQuotaStatus>(initialQuota);
  const [searchResult, setSearchResult] = useState<AiSearchResponseData | null>(null);
  const [activeQuery, setActiveQuery] = useState<string>(trimmedInitialQuery);
  const [activeOverrides, setActiveOverrides] = useState<AiSearchOverrides | undefined>(undefined);
  const [hasSearched, setHasSearched] = useState<boolean>(false);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [validationError, setValidationError] = useState<string | null>(
    trimmedInitialQuery.length > 0 && trimmedInitialQuery.length < 3
      ? "Tambahkan kata kunci minimal 3 karakter sebelum mencari."
      : null,
  );
  const [errorState, setErrorState] = useState<SearchErrorState | null>(() =>
    trimmedInitialQuery.length >= 3 && initialQuota.remaining <= 0
      ? {
          message: `Kuota pencarian AI jam ini (${initialQuota.limit}/${initialQuota.limit}) sudah penuh. Coba lagi nanti atau gunakan Cari Katalog gratis.`,
          isRateOrQuotaLimit: true,
          isAuthError: false,
        }
      : null,
  );

  const activeControllerRef = useRef<AbortController | null>(null);
  const initialQuotaRef = useRef<AiQuotaStatus>(initialQuota);
  const activeQueryRef = useRef<string>(trimmedInitialQuery);
  const activeOverridesRef = useRef<AiSearchOverrides | undefined>(undefined);

  activeQueryRef.current = activeQuery;
  activeOverridesRef.current = activeOverrides;

  const executeSearch = useCallback(
    async (
      rawQuery: string,
      overrides?: AiSearchOverrides,
      options: { controller?: AbortController } = {},
    ) => {
      const cleanQuery = rawQuery.trim();
      if (cleanQuery.length < 3) {
        setValidationError("Masukkan minimal 3 karakter pencarian.");
        return;
      }
      if (cleanQuery.length > 300) {
        setValidationError("Pencarian maksimal 300 karakter.");
        return;
      }

      if (activeControllerRef.current && activeControllerRef.current !== options.controller) {
        activeControllerRef.current.abort();
      }

      const controller = options.controller ?? new AbortController();
      activeControllerRef.current = controller;

      setValidationError(null);
      setErrorState(null);
      setIsLoading(true);
      setActiveQuery(cleanQuery);
      setActiveOverrides(overrides);
      if (overrides === undefined || cleanQuery !== activeQueryRef.current) {
        setSearchResult(null);
      }

      try {
        const requestPayload: {
          query: string;
          overrides?: AiSearchOverrides;
        } = {
          query: cleanQuery,
          ...(overrides !== undefined ? { overrides } : {}),
        };

        const response = await fetch("/api/search/ai", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify(requestPayload),
          signal: controller.signal,
        });

        let rawPayload: unknown = null;
        try {
          rawPayload = await response.json();
        } catch {
          rawPayload = null;
        }

        if (controller.signal.aborted) {
          return;
        }

        const parsed = parseSearchApiEnvelope(rawPayload, response.ok);

        if (!parsed.ok) {
          const remainingHeader = response.headers.get("X-RateLimit-Remaining");
          const limitHeader = response.headers.get("X-RateLimit-Limit");
          const parsedLimitHeader = limitHeader !== null ? Number(limitHeader) : null;
          const isHourlyQuotaError =
            response.status === 429 &&
            remainingHeader === "0" &&
            (parsedLimitHeader === null || parsedLimitHeader === initialQuotaRef.current.limit);

          if (isHourlyQuotaError) {
            setQuota((prev: AiQuotaStatus) => ({
              ...prev,
              used: prev.limit,
              remaining: 0,
            }));
          }

          setSearchResult(null);
          setHasSearched(true);
          setErrorState({
            message: parsed.message,
            isRateOrQuotaLimit: response.status === 429 || parsed.code === "RATE_LIMITED",
            isAuthError:
              response.status === 401 ||
              response.status === 403 ||
              parsed.code === "UNAUTHENTICATED" ||
              parsed.code === "EMAIL_NOT_VERIFIED",
          });
          return;
        }

        setSearchResult(parsed.data);
        setQuota(parsed.data.quota);
        setHasSearched(true);
        setErrorState(null);
      } catch (error) {
        if (controller.signal.aborted || isAbortError(error)) {
          return;
        }
        setSearchResult(null);
        setHasSearched(true);
        setErrorState({
          message: "Koneksi terputus saat mencari lowongan. Silakan coba lagi.",
          isRateOrQuotaLimit: false,
          isAuthError: false,
        });
      } finally {
        if (activeControllerRef.current === controller) {
          activeControllerRef.current = null;
          setIsLoading(false);
        }
      }
    },
    [],
  );

  useEffect(() => {
    const cleanInitial = initialQuery.trim();
    if (cleanInitial.length < 3 || initialQuotaRef.current.remaining <= 0) {
      return;
    }

    const controller = new AbortController();
    void executeSearch(cleanInitial, undefined, { controller });

    return () => {
      controller.abort();
    };
  }, [executeSearch, initialQuery]);

  useEffect(() => {
    return () => {
      activeControllerRef.current?.abort();
    };
  }, []);

  function handleSubmit(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isLoading) {
      return;
    }
    const trimmed = queryInput.trim();
    const sameAsCurrentQuery = trimmed === activeQueryRef.current;
    const nextOverrides = sameAsCurrentQuery ? activeOverridesRef.current : undefined;
    void executeSearch(trimmed, nextOverrides);
  }

  function handleSamplePromptClick(promptText: string) {
    if (isLoading) {
      return;
    }
    setQueryInput(promptText);
    setValidationError(null);
    void executeSearch(promptText, undefined);
  }

  function handleRemoveChip(chip: DetectedFilterChip) {
    if (isLoading || errorState || !searchResult) {
      return;
    }

    const nextOverrides = buildOverridesAfterChipRemoval(
      searchResult.detectedFilters,
      activeOverridesRef.current,
      chip,
    );

    void executeSearch(searchResult.query, nextOverrides);
  }

  function handleClearDetectedFilters() {
    const targetQuery = searchResult?.query || activeQueryRef.current || queryInput.trim();
    if (targetQuery.length < 3) {
      return;
    }
    void executeSearch(targetQuery, buildClearAllFiltersOverrides());
  }

  function handleResetWorkspace() {
    activeControllerRef.current?.abort();
    activeControllerRef.current = null;
    setIsLoading(false);
    setQueryInput("");
    setActiveQuery("");
    setActiveOverrides(undefined);
    setSearchResult(null);
    setHasSearched(false);
    setValidationError(null);
    setErrorState(null);
  }

  const detectedChips: DetectedFilterChip[] = searchResult?.detectedChips ?? [];
  const items = searchResult?.items ?? [];
  const currentFilters: HybridSearchFilters | null = searchResult?.detectedFilters ?? null;

  return (
    <div className="min-h-[calc(100vh-144px)] bg-[#F5F7FA]">
      {/* Header Band */}
      <section className="border-b border-[#E5E7EB] bg-white">
        <div className="mx-auto flex max-w-[1200px] flex-col justify-between gap-4 px-4 py-8 sm:flex-row sm:items-end sm:px-6 lg:px-[52px]">
          <div className="max-w-2xl">
            <Chip variant="teal">
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              <span>PENCARIAN PINTAR AI</span>
            </Chip>
            <h1 className="mt-3 text-2xl font-extrabold leading-[1.2] tracking-tight text-[#111827] sm:text-3xl">
              Ceritakan lowongan yang kamu cari dengan bahasa sehari-hari.
            </h1>
            <p className="mt-2 text-sm leading-relaxed text-[#5B6779] sm:text-[15px]">
              Tulis posisi, keahlian, sistem kerja, kota, atau ekspektasi gaji dalam satu kalimat
              alami. Sistem otomatis mendeteksi filter dan mengurutkan lowongan paling relevan
              untukmu.
            </p>
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-2.5">
            <Link
              href="/cv"
              className={buttonVariants({
                variant: "soft",
                size: "sm",
                className: "min-h-[44px] sm:min-h-[38px]",
              })}
            >
              <span>Atur CV Utama</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          </div>
        </div>
      </section>

      {/* Main Workspace */}
      <section className="mx-auto max-w-[1200px] space-y-6 px-4 py-8 sm:px-6 lg:px-[52px]">
        {/* Dual-mode Search Capsule */}
        <div className="rounded-[12px] border border-[#E5E7EB] bg-white p-4 shadow-capsule sm:p-5">
          {/* Top row: Mode switcher + Quota indicator */}
          <div className="mb-3.5 flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
            <div
              role="tablist"
              aria-label="Mode pencarian lowongan"
              className="inline-flex max-w-full flex-wrap items-center gap-1 rounded-[10px] bg-[#F1F5F9] p-1"
            >
              <Link
                href="/jobs"
                role="tab"
                aria-selected="false"
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg px-3.5 text-xs font-semibold text-[#334155] transition-colors hover:bg-white/80 hover:text-[#0F766E] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F766E] sm:min-h-[36px]"
              >
                <span>Cari Katalog · Gratis</span>
              </Link>
              <button
                type="button"
                role="tab"
                aria-selected="true"
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg bg-[#0F766E] px-3.5 text-xs font-semibold text-white shadow-xs sm:min-h-[36px]"
              >
                <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Pencarian Pintar AI</span>
              </button>
            </div>

            <p className="text-xs font-medium text-[#5B6779]">
              Sisa kuota:{" "}
              <span
                className={cn(
                  "tnum-strict font-semibold",
                  quota.remaining <= 0 ? "text-[#BE123C]" : "text-[#0F766E]",
                )}
              >
                {quota.remaining}
              </span>
              /<span className="tnum-strict font-medium text-[#334155]">{quota.limit}</span>{" "}
              pencarian per jam
            </p>
          </div>

          {/* Search Input Form */}
          <form
            onSubmit={handleSubmit}
            className="flex flex-col gap-2.5 sm:flex-row sm:items-center"
          >
            <div className="relative flex min-w-0 flex-1 items-center">
              <Search
                className="pointer-events-none absolute left-3.5 h-4 w-4 text-[#5B6779]"
                aria-hidden="true"
              />
              <input
                type="search"
                name="ai_query"
                value={queryInput}
                onChange={(event) => {
                  setQueryInput(event.target.value);
                  if (validationError) {
                    setValidationError(null);
                  }
                }}
                maxLength={300}
                aria-label="Ceritakan lowongan yang kamu cari"
                placeholder="magang backend golang yang bisa remote di Jakarta"
                className="h-11 min-h-[44px] w-full rounded-[10px] border border-[#CBD5E1] bg-[#F9FAFB] pl-10 pr-11 text-sm text-[#111827] placeholder:text-[#5B6779] transition-colors focus:border-[#0F766E] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#99F6E4]/60"
              />
              {queryInput.length > 0 ? (
                <button
                  type="button"
                  onClick={() => {
                    setQueryInput("");
                    setValidationError(null);
                  }}
                  aria-label="Hapus teks pencarian"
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
              disabled={isLoading}
              className="min-h-[44px] w-full shrink-0 sm:w-auto"
            >
              <span>Temukan Loker</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Button>
          </form>

          {validationError ? (
            <p role="alert" className="mt-2 text-xs font-medium text-[#BE123C]">
              {validationError}
            </p>
          ) : null}

          {/* Detected Filter Chips Bar */}
          {detectedChips.length > 0 && !errorState ? (
            <div className="mt-3.5 flex flex-wrap items-center gap-2 border-t border-[#F1F5F9] pt-3.5">
              <span className="text-xs font-semibold text-[#334155]">Filter terdeteksi:</span>

              {detectedChips.map((chip) => (
                <span
                  key={`${chip.key}:${chip.value}`}
                  className="inline-flex items-center gap-1 rounded-full border border-[#99F6E4] bg-[#F0FDFA] py-0 pl-3 pr-0.5 text-xs font-semibold text-[#0F766E] sm:py-0.5 sm:pr-1.5"
                >
                  <span>{chip.label}</span>
                  <button
                    type="button"
                    disabled={isLoading}
                    onClick={() => handleRemoveChip(chip)}
                    aria-label={`Hapus filter ${chip.label}`}
                    className="inline-flex min-h-[44px] min-w-[44px] cursor-pointer items-center justify-center rounded-full text-[#0F766E] transition-colors hover:bg-[#CCFBF1] hover:text-[#115E59] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#0F766E] disabled:cursor-not-allowed disabled:opacity-50 sm:h-5 sm:w-5 sm:min-h-0 sm:min-w-0"
                  >
                    <X className="h-3.5 w-3.5 sm:h-3 sm:w-3" aria-hidden="true" />
                  </button>
                </span>
              ))}

              <button
                type="button"
                disabled={isLoading}
                onClick={handleResetWorkspace}
                className="inline-flex min-h-[44px] cursor-pointer items-center gap-1 rounded-full px-3 text-xs font-semibold text-[#5B6779] transition-colors hover:bg-[#F1F5F9] hover:text-[#111827] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F766E] disabled:cursor-not-allowed disabled:opacity-50 sm:min-h-[32px] sm:px-2.5"
              >
                <RotateCcw className="h-3 w-3" aria-hidden="true" />
                <span>Atur ulang</span>
              </button>
            </div>
          ) : null}

          {/* Quick Sample Prompts */}
          <div className="mt-3.5 flex flex-wrap items-center gap-2 border-t border-[#F1F5F9] pt-3.5">
            <span className="text-xs font-medium text-[#5B6779]">Contoh pencarian:</span>
            {SAMPLE_PROMPTS.map((promptText) => (
              <button
                key={promptText}
                type="button"
                disabled={isLoading}
                onClick={() => handleSamplePromptClick(promptText)}
                className="inline-flex min-h-[44px] cursor-pointer items-center rounded-full border border-[#E5E7EB] bg-[#F9FAFB] px-3 text-xs font-medium text-[#334155] transition-colors hover:border-[#99F6E4] hover:bg-[#F0FDFA] hover:text-[#0F766E] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F766E] disabled:cursor-not-allowed disabled:opacity-50 sm:min-h-[32px]"
              >
                {promptText}
              </button>
            ))}
          </div>
        </div>

        {/* Status Banners */}
        {!errorState && quota.remaining <= 0 ? (
          <div
            role="status"
            className="flex flex-col justify-between gap-3 rounded-[12px] border border-[#FDE68A] bg-[#FFFBEB] px-4 py-3.5 text-[#B45309] sm:flex-row sm:items-center"
          >
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <div className="space-y-0.5 text-sm">
                <p className="font-semibold">
                  Kuota pencarian AI jam ini ({quota.limit}/{quota.limit}) sudah penuh. Coba lagi
                  nanti atau gunakan Cari Katalog gratis.
                </p>
                <p className="text-xs opacity-90">
                  Katalog lowongan reguler tetap bebas dipakai kapan saja tanpa batas kuota.
                </p>
              </div>
            </div>

            <Link
              href="/jobs"
              className={buttonVariants({
                variant: "primary",
                size: "sm",
                className: "min-h-[44px] shrink-0 sm:min-h-[36px]",
              })}
            >
              <span>Cari Katalog Gratis</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
          </div>
        ) : null}

        {errorState ? (
          <div
            role="alert"
            className={cn(
              "flex flex-col justify-between gap-3 rounded-[12px] border px-4 py-3.5 sm:flex-row sm:items-center",
              errorState.isRateOrQuotaLimit
                ? "border-[#FDE68A] bg-[#FFFBEB] text-[#B45309]"
                : "border-[#FECDD3] bg-[#FFF1F2] text-[#BE123C]",
            )}
          >
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <div className="space-y-0.5 text-sm">
                <p className="font-semibold">{errorState.message}</p>
                {errorState.isRateOrQuotaLimit ? (
                  <p className="text-xs opacity-90">
                    Katalog lowongan reguler tetap bebas dipakai kapan saja tanpa batas kuota.
                  </p>
                ) : null}
              </div>
            </div>

            <div className="flex shrink-0 flex-wrap items-center gap-2">
              {errorState.isAuthError ? (
                <Link
                  href="/login?next=/ai-search"
                  className={buttonVariants({
                    variant: "primary",
                    size: "sm",
                    className: "min-h-[44px] sm:min-h-[36px]",
                  })}
                >
                  Masuk Ulang
                </Link>
              ) : null}

              {!errorState.isRateOrQuotaLimit &&
              !errorState.isAuthError &&
              activeQuery.length >= 3 ? (
                <Button
                  variant="danger"
                  size="sm"
                  onClick={() => void executeSearch(activeQuery, activeOverrides)}
                  className="min-h-[44px] sm:min-h-[36px]"
                >
                  Coba Lagi
                </Button>
              ) : null}

              <Link
                href="/jobs"
                className={buttonVariants({
                  variant: errorState.isRateOrQuotaLimit ? "primary" : "secondary",
                  size: "sm",
                  className: "min-h-[44px] sm:min-h-[36px]",
                })}
              >
                <span>Cari Katalog Gratis</span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
            </div>
          </div>
        ) : null}

        {!isLoading && !errorState && searchResult?.relaxed && searchResult.relaxationMessage ? (
          <div
            role="status"
            className="flex flex-wrap items-center gap-2.5 rounded-[12px] border border-[#FDE68A] bg-[#FFFBEB] px-4 py-3 text-sm text-[#B45309]"
          >
            <Chip variant="amber" className="font-bold">
              LONGGAR
            </Chip>
            <span className="font-medium">{searchResult.relaxationMessage}</span>
          </div>
        ) : null}

        {!isLoading && !errorState && searchResult?.degradedMode && searchResult.degradedNotice ? (
          <div
            role="status"
            className="flex flex-wrap items-center gap-2.5 rounded-[12px] border border-[#E5E7EB] bg-white px-4 py-3 text-sm text-[#334155] shadow-card"
          >
            <Chip variant="amber" className="gap-1 font-bold">
              <Info className="h-3 w-3" aria-hidden="true" />
              <span>MODE CADANGAN</span>
            </Chip>
            <span>{searchResult.degradedNotice}</span>
          </div>
        ) : null}

        {/* Results / Loading / Empty States */}
        {isLoading ? (
          <div role="status" aria-live="polite" className="space-y-4">
            <div className="flex items-center gap-2 text-sm font-medium text-[#0F766E]">
              <Sparkles className="h-4 w-4 animate-pulse" aria-hidden="true" />
              <span>Mendeteksi filter &amp; mencocokkan lowongan paling relevan...</span>
            </div>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <AiSearchCardSkeleton />
              <AiSearchCardSkeleton />
              <AiSearchCardSkeleton />
              <AiSearchCardSkeleton />
              <AiSearchCardSkeleton />
              <AiSearchCardSkeleton />
            </div>
          </div>
        ) : !hasSearched && !errorState ? (
          /* Initial Empty State + 3-step transparency strip */
          <div className="space-y-6">
            <div className="rounded-[12px] border border-[#E5E7EB] bg-white p-6 shadow-card sm:p-8">
              <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
                <div className="max-w-xl">
                  <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[#0F766E]">
                    <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Cara Kerja Pencarian Pintar</span>
                  </span>
                  <h2 className="mt-1.5 text-lg font-bold tracking-tight text-[#111827] sm:text-xl">
                    Mulai dengan satu kalimat pencarian alami
                  </h2>
                  <p className="mt-1 text-sm leading-relaxed text-[#5B6779]">
                    Pilih salah satu contoh di bawah atau ketik kebutuhan kariermu sendiri di kolom
                    pencarian atas.
                  </p>
                </div>

                <Link
                  href="/jobs"
                  className={buttonVariants({
                    variant: "secondary",
                    size: "md",
                    className: "min-h-[44px] shrink-0",
                  })}
                >
                  <span>Lihat Semua Katalog</span>
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Link>
              </div>

              <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-3">
                {TRANSPARENCY_STEPS.map((item) => {
                  const Icon = item.icon;
                  return (
                    <div
                      key={item.step}
                      className="rounded-[10px] border border-[#E5E7EB] bg-[#F9FAFB] p-4"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#99F6E4] bg-[#F0FDFA] text-[#0F766E]">
                          <Icon className="h-4 w-4" aria-hidden="true" />
                        </span>
                        <span className="tnum-strict text-xs font-bold text-[#94A3B8]">
                          {item.step}
                        </span>
                      </div>
                      <h3 className="mt-3 text-sm font-bold text-[#111827]">{item.title}</h3>
                      <p className="mt-1 text-xs leading-relaxed text-[#5B6779]">
                        {item.description}
                      </p>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        ) : hasSearched && !errorState && items.length === 0 ? (
          /* Empty Results State */
          <div className="rounded-[14px] border border-[#E5E7EB] bg-white px-5 py-10 text-center shadow-card sm:px-8 sm:py-12">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl border border-[#99F6E4] bg-[#F0FDFA] text-[#0F766E]">
              <Search className="h-6 w-6" aria-hidden="true" />
            </div>

            <h2 className="mt-4 text-lg font-bold tracking-tight text-[#111827]">
              Belum ada lowongan yang pas untuk pencarian ini
            </h2>
            <p className="mx-auto mt-1.5 max-w-md text-sm leading-relaxed text-[#5B6779]">
              Coba hapus sebagian filter yang terdeteksi, ubah kata kunci lebih umum, atau telusuri
              seluruh katalog lowongan aktif secara gratis.
            </p>

            <div className="mt-6 flex flex-col items-center justify-center gap-2.5 sm:flex-row sm:flex-wrap">
              {detectedChips.length > 0 ? (
                <Button
                  variant="primary"
                  size="lg"
                  onClick={handleClearDetectedFilters}
                  className="min-h-[44px] w-full sm:w-auto"
                >
                  <SlidersHorizontal className="h-4 w-4" aria-hidden="true" />
                  <span>Lepas Filter Terdeteksi</span>
                </Button>
              ) : null}

              <Button
                variant={detectedChips.length > 0 ? "secondary" : "primary"}
                size="lg"
                onClick={handleResetWorkspace}
                className="min-h-[44px] w-full sm:w-auto"
              >
                <RotateCcw className="h-4 w-4" aria-hidden="true" />
                <span>Atur Ulang Pencarian</span>
              </Button>

              <Link
                href="/jobs"
                className={buttonVariants({
                  variant: "soft",
                  size: "lg",
                  className: "min-h-[44px] w-full sm:w-auto",
                })}
              >
                <span>Jelajahi Katalog Gratis</span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            </div>
          </div>
        ) : !errorState && items.length > 0 ? (
          /* Results Grid */
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm font-medium text-[#334155]">
                Menampilkan{" "}
                <span className="tnum-strict font-bold text-[#111827]">{items.length}</span>{" "}
                lowongan paling relevan untuk{" "}
                <span className="font-semibold text-[#111827]">
                  &ldquo;{searchResult?.query}&rdquo;
                </span>
              </p>

              {currentFilters && detectedChips.length === 0 ? (
                <span className="text-xs text-[#5B6779]">
                  Pencarian bebas tanpa batas filter khusus
                </span>
              ) : null}
            </div>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {items.map((item) => {
                const roundedRelevance = Math.max(
                  0,
                  Math.min(100, Math.round(item.relevanceScore)),
                );
                const highlightTerms = item.matchedTerms.slice(0, 3);

                return (
                  <div
                    key={item.id}
                    className="flex h-full flex-col overflow-hidden rounded-[12px] border border-[#E5E7EB] bg-white shadow-card transition hover:border-[#99F6E4] hover:shadow-[0_4px_14px_rgba(15,118,110,0.08)]"
                  >
                    <div className="flex items-center justify-between gap-2.5 border-b border-[#F1F5F9] bg-[#F8FAFC] px-4 py-2.5">
                      <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-[#99F6E4] bg-[#F0FDFA] px-2.5 py-0.5 text-xs font-semibold text-[#0F766E]">
                        <span>Relevansi</span>
                        <span className="tnum-strict font-extrabold">{roundedRelevance}%</span>
                      </span>

                      {highlightTerms.length > 0 ? (
                        <p
                          title={item.matchedTerms.join(", ")}
                          className="min-w-0 truncate text-xs text-[#5B6779]"
                        >
                          Cocok:{" "}
                          <span className="font-semibold text-[#334155]">
                            {highlightTerms.join(" · ")}
                          </span>
                        </p>
                      ) : null}
                    </div>

                    <MonogramJobCard
                      job={item}
                      nowMs={initialNowMs}
                      className="flex-1 rounded-none border-0 shadow-none hover:shadow-none"
                    />
                  </div>
                );
              })}
            </div>
          </div>
        ) : null}
      </section>
    </div>
  );
}
