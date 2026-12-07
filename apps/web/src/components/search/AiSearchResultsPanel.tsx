"use client";

import type { DetectedFilterChip } from "@lamarin/ai";
import type { AiQuotaStatus, HybridSearchFilters } from "@lamarin/db";
import {
  AlertTriangle,
  ArrowRight,
  Compass,
  Info,
  Loader2,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Sparkles,
} from "lucide-react";
import Link from "next/link";
import type { SavedBookmarkRef } from "@/components/catalog/JobBookmarkButton";
import { MonogramJobCard } from "@/components/catalog/MonogramJobCard";
import { AiSearchCardSkeleton } from "@/components/search/AiSearchSkeletons";
import type { AiSearchErrorState } from "@/components/search/useAiJobSearch";
import { Button, buttonVariants } from "@/components/ui/Button";
import { Chip } from "@/components/ui/Chip";
import { cn } from "@/components/ui/cn";
import { AI_SEARCH_MAX_RESULTS, type AiSearchResponseData } from "@/lib/search/ai-search";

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

export interface AiSearchResultsPanelProps {
  isAuthenticated: boolean;
  isVerifiedUser: boolean;
  userEmail?: string | null;
  aiQueryInput: string;
  activeQuery: string;
  quota: AiQuotaStatus | null;
  searchResult: AiSearchResponseData | null;
  detectedChips: readonly DetectedFilterChip[];
  hasSearched: boolean;
  isLoading: boolean;
  isLoadingMore?: boolean;
  loadMoreError?: string | null;
  hasMore?: boolean;
  totalAvailable?: number;
  errorState: AiSearchErrorState | null;
  savedJobMap: Record<string, SavedBookmarkRef>;
  preferredSalaryMin?: number | null;
  nowMs: number;
  onSavedChange: (jobId: string, next: SavedBookmarkRef | null) => void;
  onRetry: () => void;
  onLoadMore?: () => void;
  onClearDetectedFilters: () => void;
  onReset: () => void;
  onSwitchToCatalog: () => void;
}

export function buildAiLoginHref(rawQuery: string): string {
  const trimmed = rawQuery.trim().slice(0, 300);
  const nextPath =
    trimmed.length > 0 ? `/jobs?tab=ai&q=${encodeURIComponent(trimmed)}` : "/jobs?tab=ai";
  return `/login?next=${encodeURIComponent(nextPath)}`;
}

export function buildVerifyEmailHref(email?: string | null): string {
  const clean = email?.trim();
  return clean && clean.length > 0
    ? `/verify-email?email=${encodeURIComponent(clean)}`
    : "/verify-email";
}

export function AiSearchResultsPanel({
  isAuthenticated,
  isVerifiedUser,
  userEmail = null,
  aiQueryInput,
  activeQuery,
  quota,
  searchResult,
  detectedChips,
  hasSearched,
  isLoading,
  isLoadingMore = false,
  loadMoreError = null,
  hasMore,
  totalAvailable,
  errorState,
  savedJobMap,
  preferredSalaryMin = null,
  nowMs,
  onSavedChange,
  onRetry,
  onLoadMore,
  onClearDetectedFilters,
  onReset,
  onSwitchToCatalog,
}: AiSearchResultsPanelProps) {
  const loginHref = buildAiLoginHref(aiQueryInput);
  const verifyEmailHref = buildVerifyEmailHref(userEmail);

  if (!isVerifiedUser) {
    return (
      <div className="space-y-6">
        <div className="rounded-[12px] border border-[#E5E7EB] bg-white p-6 shadow-card sm:p-8">
          <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
            <div className="max-w-xl">
              <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[#0F766E]">
                <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Cara Kerja Pencarian Pintar</span>
              </span>
              <h2 className="mt-1.5 text-lg font-bold tracking-tight text-[#111827] sm:text-xl">
                {!isAuthenticated
                  ? "Masuk gratis untuk mencari loker dengan bahasa alami"
                  : "Verifikasi email untuk mengaktifkan Pencarian Pintar AI"}
              </h2>
              <p className="mt-1 text-sm leading-relaxed text-[#5B6779]">
                {!isAuthenticated
                  ? "Dengan satu akun gratis, kamu bisa menulis kebutuhan kariermu seperti mengobrol dan langsung mendapat daftar lowongan paling relevan."
                  : "Satu langkah lagi — konfirmasi alamat emailmu agar kuota Pencarian Pintar AI (30 pencarian/jam) langsung aktif."}
              </p>
            </div>

            <div className="flex flex-col gap-2.5 sm:shrink-0 sm:flex-row sm:items-center">
              <Link
                href={!isAuthenticated ? loginHref : verifyEmailHref}
                className={buttonVariants({
                  variant: "primary",
                  size: "md",
                  className: "min-h-[44px]",
                })}
              >
                <Sparkles className="h-4 w-4" aria-hidden="true" />
                <span>
                  {!isAuthenticated
                    ? "Masuk Gratis & Mulai Mencari →"
                    : "Verifikasi Email & Aktifkan →"}
                </span>
              </Link>

              <Button
                type="button"
                variant="secondary"
                size="md"
                onClick={onSwitchToCatalog}
                className="min-h-[44px]"
              >
                <span>Kembali ke Katalog Gratis</span>
              </Button>
            </div>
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
                  <p className="mt-1 text-xs leading-relaxed text-[#5B6779]">{item.description}</p>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    );
  }

  const items = searchResult?.items ?? [];
  const currentFilters: HybridSearchFilters | null = searchResult?.detectedFilters ?? null;
  const resolvedTotalAvailable = Math.min(
    AI_SEARCH_MAX_RESULTS,
    Math.max(items.length, totalAvailable ?? searchResult?.totalAvailable ?? items.length),
  );
  const canLoadMore =
    Boolean(hasMore ?? searchResult?.hasMore) && items.length < resolvedTotalAvailable;
  const isNarrowExactResult =
    !canLoadMore &&
    items.length > 0 &&
    items.length < 12 &&
    !searchResult?.relaxed &&
    detectedChips.length > 0;

  return (
    <div className="space-y-5">
      {/* Status Banners */}
      {!errorState && quota && quota.remaining <= 0 ? (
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

          <Button
            type="button"
            variant="primary"
            size="sm"
            onClick={onSwitchToCatalog}
            className="min-h-[44px] shrink-0 sm:min-h-[36px]"
          >
            <span>Cari Katalog Gratis</span>
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Button>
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
                href={loginHref}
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
                type="button"
                variant="danger"
                size="sm"
                onClick={onRetry}
                className="min-h-[44px] sm:min-h-[36px]"
              >
                Coba Lagi
              </Button>
            ) : null}

            <Button
              type="button"
              variant={errorState.isRateOrQuotaLimit ? "primary" : "secondary"}
              size="sm"
              onClick={onSwitchToCatalog}
              className="min-h-[44px] sm:min-h-[36px]"
            >
              <span>Cari Katalog Gratis</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Button>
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

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
            <AiSearchCardSkeleton />
            <AiSearchCardSkeleton />
            <AiSearchCardSkeleton />
            <AiSearchCardSkeleton />
            <AiSearchCardSkeleton />
            <AiSearchCardSkeleton />
          </div>
        </div>
      ) : !hasSearched && !errorState ? (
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
                  Pilih salah satu contoh di atas atau ketik kebutuhan kariermu sendiri di kolom
                  pencarian.
                </p>
              </div>

              <Button
                type="button"
                variant="secondary"
                size="md"
                onClick={onSwitchToCatalog}
                className="min-h-[44px] shrink-0"
              >
                <span>Lihat Semua Katalog</span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Button>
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
                type="button"
                variant="primary"
                size="lg"
                onClick={onClearDetectedFilters}
                className="min-h-[44px] w-full sm:w-auto"
              >
                <SlidersHorizontal className="h-4 w-4" aria-hidden="true" />
                <span>Lepas Filter Terdeteksi</span>
              </Button>
            ) : null}

            <Button
              type="button"
              variant={detectedChips.length > 0 ? "secondary" : "primary"}
              size="lg"
              onClick={onReset}
              className="min-h-[44px] w-full sm:w-auto"
            >
              <RotateCcw className="h-4 w-4" aria-hidden="true" />
              <span>Atur Ulang Pencarian</span>
            </Button>

            <Button
              type="button"
              variant="soft"
              size="lg"
              onClick={onSwitchToCatalog}
              className="min-h-[44px] w-full sm:w-auto"
            >
              <span>Jelajahi Katalog Gratis</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Button>
          </div>
        </div>
      ) : !errorState && items.length > 0 ? (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm font-medium text-[#334155]">
              {resolvedTotalAvailable > items.length ? (
                <>
                  Menampilkan{" "}
                  <span className="tnum-strict font-bold text-[#111827]">{items.length}</span> dari{" "}
                  <span className="tnum-strict font-bold text-[#111827]">
                    {resolvedTotalAvailable}
                  </span>{" "}
                  lowongan paling relevan untuk{" "}
                  <span className="font-semibold text-[#111827]">
                    &ldquo;{searchResult?.query}&rdquo;
                  </span>
                </>
              ) : (
                <>
                  Menampilkan{" "}
                  <span className="tnum-strict font-bold text-[#111827]">{items.length}</span>{" "}
                  lowongan paling relevan untuk{" "}
                  <span className="font-semibold text-[#111827]">
                    &ldquo;{searchResult?.query}&rdquo;
                  </span>
                </>
              )}
            </p>

            {currentFilters && detectedChips.length === 0 ? (
              <span className="text-xs text-[#5B6779]">
                Pencarian bebas tanpa batas filter khusus
              </span>
            ) : null}
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
            {items.map((item) => {
              const roundedRelevance = Math.max(0, Math.min(100, Math.round(item.relevanceScore)));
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
                    nowMs={nowMs}
                    savedApplication={savedJobMap[item.id] ?? null}
                    canBookmark={isVerifiedUser}
                    bookmarkLoginHref={
                      !isAuthenticated ? `/login?next=/jobs/${item.id}` : "/verify-email"
                    }
                    preferredSalaryMin={currentFilters?.salaryMin ?? preferredSalaryMin ?? null}
                    onSavedChange={onSavedChange}
                    className="flex-1 rounded-none border-0 shadow-none hover:shadow-none"
                  />
                </div>
              );
            })}
          </div>

          {canLoadMore ? (
            <div className="flex flex-col gap-3 rounded-[12px] border border-[#E5E7EB] bg-white px-4 py-4 shadow-card sm:flex-row sm:items-center sm:justify-between">
              <div className="space-y-1">
                <p className="text-xs font-medium text-[#5B6779]">
                  Menampilkan{" "}
                  <span className="tnum-strict font-bold text-[#111827]">{items.length}</span> dari{" "}
                  <span className="tnum-strict font-bold text-[#111827]">
                    {resolvedTotalAvailable}
                  </span>{" "}
                  lowongan teratas
                </p>
                {loadMoreError ? (
                  <p role="alert" className="text-xs font-medium text-[#BE123C]">
                    {loadMoreError}
                  </p>
                ) : null}
              </div>

              <Button
                type="button"
                variant="secondary"
                size="md"
                onClick={onLoadMore}
                disabled={isLoadingMore || !onLoadMore}
                className="min-h-[44px] w-full shrink-0 sm:w-auto"
              >
                {isLoadingMore ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    <span>Memuat Lowongan…</span>
                  </>
                ) : (
                  <span>{loadMoreError ? "Coba Muat Lagi" : "Muat Lebih Banyak"}</span>
                )}
              </Button>
            </div>
          ) : isNarrowExactResult ? (
            <div className="flex flex-col gap-3 rounded-[12px] border border-[#E5E7EB] bg-white px-4 py-4 shadow-card lg:flex-row lg:items-center lg:justify-between">
              <div className="space-y-0.5">
                <p className="text-sm font-semibold text-[#111827]">
                  Hanya ada <span className="tnum-strict font-bold">{items.length}</span> kecocokan
                  persis untuk seluruh filter aktif
                </p>
                <p className="text-xs leading-relaxed text-[#5B6779]">
                  Lepas salah satu chip filter di atas (atau lepas semua filter sekaligus) untuk
                  menampilkan lebih banyak lowongan relevan, atau jelajahi katalog reguler.
                </p>
              </div>

              <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center lg:shrink-0">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={onClearDetectedFilters}
                  className="min-h-[44px] w-full sm:min-h-[38px] sm:w-auto"
                >
                  <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Lepas Filter Terdeteksi</span>
                </Button>

                <Button
                  type="button"
                  variant="soft"
                  size="sm"
                  onClick={onSwitchToCatalog}
                  className="min-h-[44px] w-full sm:min-h-[38px] sm:w-auto"
                >
                  <span>Jelajahi Katalog Gratis</span>
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </Button>
              </div>
            </div>
          ) : items.length < 12 ? (
            <div className="flex flex-col gap-3 rounded-[12px] border border-[#E5E7EB] bg-white px-4 py-4 shadow-card lg:flex-row lg:items-center lg:justify-between">
              <div className="space-y-0.5">
                <p className="text-sm font-semibold text-[#111827]">
                  Menampilkan <span className="tnum-strict font-bold">{items.length}</span> lowongan
                  paling relevan yang tersedia saat ini
                </p>
                <p className="text-xs leading-relaxed text-[#5B6779]">
                  Coba kata kunci yang lebih umum atau telusuri seluruh lowongan aktif di katalog
                  gratis.
                </p>
              </div>

              <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center lg:shrink-0">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={onReset}
                  className="min-h-[44px] w-full sm:min-h-[38px] sm:w-auto"
                >
                  <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Atur Ulang Pencarian</span>
                </Button>

                <Button
                  type="button"
                  variant="soft"
                  size="sm"
                  onClick={onSwitchToCatalog}
                  className="min-h-[44px] w-full sm:min-h-[38px] sm:w-auto"
                >
                  <span>Jelajahi Katalog Gratis</span>
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </Button>
              </div>
            </div>
          ) : (
            <div className="flex flex-col items-center justify-between gap-3 rounded-[12px] border border-[#E5E7EB] bg-white px-4 py-4 shadow-card sm:flex-row">
              <p className="text-xs font-medium text-[#5B6779]">
                Menampilkan{" "}
                <span className="tnum-strict font-bold text-[#111827]">{items.length}</span>{" "}
                lowongan · Semua hasil teratas yang paling relevan sudah ditampilkan
              </p>

              <Button
                type="button"
                variant="soft"
                size="sm"
                onClick={onSwitchToCatalog}
                className="min-h-[44px] w-full shrink-0 sm:min-h-[36px] sm:w-auto"
              >
                <span>Jelajahi Katalog Gratis</span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Button>
            </div>
          )}
        </div>
      ) : null}
    </div>
  );
}
