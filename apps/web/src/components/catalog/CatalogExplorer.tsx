"use client";

import type {
  CatalogFacetsDto,
  CatalogSortOption,
  CategoryCluster,
  EmploymentType,
  WorkMode,
} from "@lamarin/db";
import {
  AlertTriangle,
  Loader2,
  MapPin,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  X,
} from "lucide-react";
import { type FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/Button";
import { cn } from "@/components/ui/cn";
import { JobCardSkeleton } from "@/components/ui/Skeleton";
import {
  buildCatalogQueryString,
  CATEGORY_CLUSTERS,
  type CatalogFilterQuery,
  type CatalogJobCardItem,
  CLUSTER_META,
  countActiveCatalogFilters,
  DEFAULT_CATALOG_FILTER_QUERY,
  EMPLOYMENT_TYPE_LABELS,
  getPortalDisplayLabel,
  PORTAL_KEYS,
  SORT_LABELS,
  WORK_MODE_LABELS,
  WORK_MODES,
} from "@/lib/catalog/format";
import { CatalogEmptyState } from "./CatalogEmptyState";
import { MonogramJobCard } from "./MonogramJobCard";
import { type QuickSearchPreset, SearchCapsule } from "./SearchCapsule";

const ORDERED_EMPLOYMENT_TYPES: readonly EmploymentType[] = [
  "internship",
  "full_time",
  "contract",
  "part_time",
  "freelance",
];

interface ParsedJobsApiSuccess {
  ok: true;
  items: CatalogJobCardItem[];
  nextCursor: string | null;
  hasNextPage: boolean;
  personalized: boolean;
}

interface ParsedJobsApiError {
  ok: false;
  message: string;
}

interface JobsApiBody {
  data?: unknown;
  meta?: {
    nextCursor?: unknown;
    hasNextPage?: unknown;
    personalized?: unknown;
  };
  error?: {
    message?: unknown;
  };
}

function parseJobsApiResponse(
  payload: unknown,
  httpOk: boolean,
): ParsedJobsApiSuccess | ParsedJobsApiError {
  if (typeof payload !== "object" || payload === null || Array.isArray(payload)) {
    return { ok: false, message: "Format respons server tidak dikenali." };
  }

  const body = payload as JobsApiBody;

  if (!httpOk || body.error !== undefined) {
    const message =
      body.error && typeof body.error.message === "string"
        ? body.error.message
        : "Gagal memuat daftar lowongan. Silakan coba lagi.";
    return { ok: false, message };
  }

  if (!Array.isArray(body.data)) {
    return { ok: false, message: "Data katalog lowongan tidak tersedia." };
  }

  const meta = typeof body.meta === "object" && body.meta !== null ? body.meta : {};
  return {
    ok: true,
    items: body.data as CatalogJobCardItem[],
    nextCursor: typeof meta.nextCursor === "string" ? meta.nextCursor : null,
    hasNextPage: Boolean(meta.hasNextPage),
    personalized: Boolean(meta.personalized),
  };
}

function toggleArrayItem<T extends string>(list: readonly T[], value: T): T[] {
  return list.includes(value) ? list.filter((item) => item !== value) : [...list, value];
}

export interface CatalogExplorerProps {
  initialJobs: CatalogJobCardItem[];
  initialNextCursor: string | null;
  initialHasNextPage: boolean;
  facets: CatalogFacetsDto;
  initialQuery: CatalogFilterQuery;
  isAuthenticated: boolean;
  initialPersonalized?: boolean;
  initialLoadError?: string | null;
  initialNowMs: number;
}

export function CatalogExplorer({
  initialJobs,
  initialNextCursor,
  initialHasNextPage,
  facets,
  initialQuery,
  isAuthenticated,
  initialPersonalized = false,
  initialLoadError = null,
  initialNowMs,
}: CatalogExplorerProps) {
  const [query, setQuery] = useState<CatalogFilterQuery>(initialQuery);
  const [jobs, setJobs] = useState<CatalogJobCardItem[]>(initialJobs);
  const [nextCursor, setNextCursor] = useState<string | null>(initialNextCursor);
  const [hasNextPage, setHasNextPage] = useState<boolean>(initialHasNextPage);
  const [personalized, setPersonalized] = useState<boolean>(initialPersonalized);
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);
  const [isLoadingMore, setIsLoadingMore] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(initialLoadError);
  const [isMobileDrawerOpen, setIsMobileDrawerOpen] = useState<boolean>(false);
  const [cityInput, setCityInput] = useState<string>(initialQuery.city);
  const [nowMs, setNowMs] = useState<number>(initialNowMs);

  const abortControllerRef = useRef<AbortController | null>(null);
  const requestSeqRef = useRef<number>(0);

  useEffect(() => {
    setNowMs(Date.now());
    return () => {
      abortControllerRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    setCityInput(query.city);
  }, [query.city]);

  useEffect(() => {
    if (!isMobileDrawerOpen) {
      return;
    }

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setIsMobileDrawerOpen(false);
      }
    }

    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [isMobileDrawerOpen]);

  const activeFilterCount = useMemo(() => countActiveCatalogFilters(query), [query]);

  function syncBrowserUrl(nextQuery: CatalogFilterQuery) {
    if (typeof window === "undefined") {
      return;
    }
    const qs = buildCatalogQueryString(nextQuery, { includeCursor: false });
    const nextUrl = qs ? `${window.location.pathname}?${qs}` : window.location.pathname;
    window.history.replaceState(null, "", nextUrl);
  }

  async function runCatalogFetch(nextQuery: CatalogFilterQuery) {
    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;

    requestSeqRef.current += 1;
    const seq = requestSeqRef.current;

    const cleanQuery: CatalogFilterQuery = {
      ...nextQuery,
      cursor: null,
    };

    setQuery(cleanQuery);
    syncBrowserUrl(cleanQuery);
    setIsLoadingMore(false);
    setIsRefreshing(true);
    setErrorMessage(null);

    try {
      const qs = buildCatalogQueryString(cleanQuery, { includeCursor: false });
      const response = await fetch(`/api/jobs${qs ? `?${qs}` : ""}`, {
        method: "GET",
        signal: controller.signal,
        headers: {
          Accept: "application/json",
        },
      });

      const json: unknown = await response.json().catch(() => null);
      if (controller.signal.aborted || seq !== requestSeqRef.current) {
        return;
      }

      const parsed = parseJobsApiResponse(json, response.ok);
      if (!parsed.ok) {
        setErrorMessage(parsed.message);
        return;
      }

      setJobs(parsed.items);
      setNextCursor(parsed.nextCursor);
      setHasNextPage(parsed.hasNextPage);
      setPersonalized(parsed.personalized);
      setNowMs(Date.now());
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") {
        return;
      }
      if (seq !== requestSeqRef.current) {
        return;
      }
      setErrorMessage("Tidak dapat terhubung ke server katalog. Periksa koneksi lalu coba lagi.");
    } finally {
      if (seq === requestSeqRef.current) {
        setIsRefreshing(false);
      }
    }
  }

  async function handleLoadMore() {
    if (!hasNextPage || !nextCursor || isLoadingMore || isRefreshing) {
      return;
    }

    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;

    requestSeqRef.current += 1;
    const seq = requestSeqRef.current;

    setIsLoadingMore(true);
    setErrorMessage(null);

    try {
      const qs = buildCatalogQueryString({
        ...query,
        cursor: nextCursor,
      });

      const response = await fetch(`/api/jobs${qs ? `?${qs}` : ""}`, {
        method: "GET",
        signal: controller.signal,
        headers: {
          Accept: "application/json",
        },
      });

      const json: unknown = await response.json().catch(() => null);
      if (controller.signal.aborted || seq !== requestSeqRef.current) {
        return;
      }

      const parsed = parseJobsApiResponse(json, response.ok);
      if (!parsed.ok) {
        setErrorMessage(parsed.message);
        return;
      }

      setJobs((prev) => {
        const seen = new Set(prev.map((item) => item.id));
        const merged = [...prev];
        for (const item of parsed.items) {
          if (!seen.has(item.id)) {
            seen.add(item.id);
            merged.push(item);
          }
        }
        return merged;
      });
      setNextCursor(parsed.nextCursor);
      setHasNextPage(parsed.hasNextPage);
      setPersonalized(parsed.personalized);
      setNowMs(Date.now());
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") {
        return;
      }
      if (seq !== requestSeqRef.current) {
        return;
      }
      setErrorMessage("Gagal memuat halaman berikutnya. Silakan coba lagi.");
    } finally {
      if (seq === requestSeqRef.current) {
        setIsLoadingMore(false);
      }
    }
  }

  function handleSearchChange(q: string) {
    void runCatalogFetch({
      ...query,
      q,
    });
  }

  function handleQuickPreset(preset: QuickSearchPreset) {
    void runCatalogFetch({
      ...DEFAULT_CATALOG_FILTER_QUERY,
      q: preset.q,
      cluster: preset.cluster ?? "all",
      employmentTypes: preset.employmentTypes ?? [],
      workModes: preset.workModes ?? [],
      city: preset.city ?? "",
      sort: query.sort,
    });
  }

  function handleClusterSelect(cluster: CategoryCluster | "all") {
    if (query.cluster === cluster) {
      return;
    }
    void runCatalogFetch({
      ...query,
      cluster,
    });
  }

  function handleSortChange(sort: CatalogSortOption) {
    if (query.sort === sort) {
      return;
    }
    void runCatalogFetch({
      ...query,
      sort,
    });
  }

  function handleToggleEmploymentType(type: EmploymentType) {
    void runCatalogFetch({
      ...query,
      employmentTypes: toggleArrayItem(query.employmentTypes, type),
    });
  }

  function handleToggleWorkMode(mode: WorkMode) {
    void runCatalogFetch({
      ...query,
      workModes: toggleArrayItem(query.workModes, mode),
    });
  }

  function handleTogglePortal(portal: string) {
    void runCatalogFetch({
      ...query,
      sourcePortals: toggleArrayItem(query.sourcePortals, portal),
    });
  }

  function handleSelectCity(city: string) {
    const trimmed = city.trim();
    const nextCity = query.city.trim().toLowerCase() === trimmed.toLowerCase() ? "" : trimmed;
    void runCatalogFetch({
      ...query,
      city: nextCity,
    });
  }

  function handleCityFormSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = cityInput.trim();
    if (trimmed === query.city.trim()) {
      return;
    }
    void runCatalogFetch({
      ...query,
      city: trimmed,
    });
  }

  function handleToggleFeatured() {
    void runCatalogFetch({
      ...query,
      featuredOnly: !query.featuredOnly,
    });
  }

  function handleClearSidebarFilters() {
    void runCatalogFetch({
      ...query,
      employmentTypes: [],
      workModes: [],
      sourcePortals: [],
      city: "",
      featuredOnly: false,
    });
  }

  function handleResetAll() {
    setCityInput("");
    void runCatalogFetch({
      ...DEFAULT_CATALOG_FILTER_QUERY,
    });
  }

  const showMatchSortOption = personalized || query.sort === "match_desc";

  function renderFilterPanelContent(idPrefix: string) {
    return (
      <div className="space-y-5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <h2 className="text-sm font-bold text-[#111827]">Filter Lowongan</h2>
            {activeFilterCount > 0 ? (
              <span className="tnum-strict inline-flex h-5 min-w-[20px] items-center justify-center rounded-full bg-[#0F766E] px-1.5 text-[11px] font-bold text-white">
                {activeFilterCount}
              </span>
            ) : null}
          </div>

          {activeFilterCount > 0 ? (
            <button
              type="button"
              onClick={handleClearSidebarFilters}
              className="inline-flex min-h-[44px] cursor-pointer items-center gap-1 rounded-md px-2 text-xs font-semibold text-[#0F766E] hover:bg-[#F0FDFA] lg:min-h-[32px]"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Reset Semua</span>
            </button>
          ) : null}
        </div>

        {/* Tipe Pekerjaan */}
        <div className="border-t border-[#F1F5F9] pt-4">
          <h3 className="text-xs font-bold tracking-wide text-[#334155] uppercase">
            Tipe Pekerjaan
          </h3>
          <div className="mt-2.5 space-y-1">
            {ORDERED_EMPLOYMENT_TYPES.map((type) => {
              const checked = query.employmentTypes.includes(type);
              const count = facets.employmentTypes[type] ?? 0;
              const inputId = `${idPrefix}-type-${type}`;

              return (
                <label
                  key={type}
                  htmlFor={inputId}
                  className={cn(
                    "flex min-h-[44px] cursor-pointer items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-sm transition-colors lg:min-h-[36px]",
                    checked
                      ? "bg-[#F0FDFA] font-semibold text-[#0F766E]"
                      : "text-[#334155] hover:bg-[#F9FAFB]",
                  )}
                >
                  <span className="flex min-w-0 items-center gap-2.5">
                    <input
                      id={inputId}
                      type="checkbox"
                      checked={checked}
                      onChange={() => handleToggleEmploymentType(type)}
                      className="h-4 w-4 rounded border-[#CBD5E1] accent-[#0F766E]"
                    />
                    <span className="truncate">{EMPLOYMENT_TYPE_LABELS[type]}</span>
                  </span>
                  <span className="tnum-strict shrink-0 text-xs text-[#5B6779]">{count}</span>
                </label>
              );
            })}
          </div>
        </div>

        {/* Sistem Kerja */}
        <div className="border-t border-[#F1F5F9] pt-4">
          <h3 className="text-xs font-bold tracking-wide text-[#334155] uppercase">Sistem Kerja</h3>
          <div className="mt-2.5 flex flex-wrap gap-2">
            {WORK_MODES.map((mode) => {
              const active = query.workModes.includes(mode);
              const count = facets.workModes[mode] ?? 0;
              return (
                <button
                  key={mode}
                  type="button"
                  aria-pressed={active}
                  onClick={() => handleToggleWorkMode(mode)}
                  className={cn(
                    "inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-full border px-3 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F766E] lg:min-h-[34px]",
                    active
                      ? "border-[#0F766E] bg-[#0F766E] text-white"
                      : "border-[#E5E7EB] bg-[#F9FAFB] text-[#334155] hover:border-[#99F6E4] hover:bg-[#F0FDFA] hover:text-[#0F766E]",
                  )}
                >
                  <span>{WORK_MODE_LABELS[mode]}</span>
                  <span
                    className={cn(
                      "tnum-strict text-[11px]",
                      active ? "text-white/85" : "text-[#5B6779]",
                    )}
                  >
                    {count}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Kota */}
        <div className="border-t border-[#F1F5F9] pt-4">
          <h3 className="text-xs font-bold tracking-wide text-[#334155] uppercase">Kota</h3>

          <form onSubmit={handleCityFormSubmit} className="mt-2.5 flex items-center gap-1.5">
            <div className="relative min-w-0 flex-1">
              <MapPin
                className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-[#5B6779]"
                aria-hidden="true"
              />
              <input
                type="text"
                value={cityInput}
                onChange={(event) => setCityInput(event.target.value)}
                maxLength={80}
                aria-label="Filter nama kota"
                placeholder="Cari kota (mis. Jakarta)"
                className="h-11 min-h-[44px] w-full rounded-lg border border-[#CBD5E1] bg-[#F9FAFB] pl-8 pr-2.5 text-xs text-[#111827] placeholder:text-[#5B6779] focus:border-[#0F766E] focus:bg-white focus:outline-none lg:h-9 lg:min-h-[36px]"
              />
            </div>
            <Button
              type="submit"
              variant="secondary"
              size="sm"
              className="min-h-[44px] shrink-0 px-2.5 lg:min-h-[36px]"
            >
              Cari
            </Button>
          </form>

          {query.city.trim().length > 0 ? (
            <button
              type="button"
              onClick={() => handleSelectCity("")}
              className="mt-2 inline-flex min-h-[44px] cursor-pointer items-center gap-1 text-xs font-semibold text-[#0F766E] hover:underline lg:min-h-[28px]"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Hapus kota: {query.city.trim()}</span>
            </button>
          ) : null}

          {facets.topCities.length > 0 ? (
            <div className="mt-2.5 flex flex-wrap gap-1.5">
              {facets.topCities.slice(0, 6).map((item) => {
                const isSelected = query.city.trim().toLowerCase() === item.city.toLowerCase();
                return (
                  <button
                    key={item.city}
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => handleSelectCity(item.city)}
                    className={cn(
                      "inline-flex min-h-[44px] cursor-pointer items-center gap-1 rounded-full border px-2.5 text-xs font-medium transition-colors lg:min-h-[30px]",
                      isSelected
                        ? "border-[#0F766E] bg-[#F0FDFA] font-semibold text-[#0F766E]"
                        : "border-[#E5E7EB] bg-white text-[#334155] hover:border-[#99F6E4]",
                    )}
                  >
                    <span>{item.city}</span>
                    <span className="tnum-strict text-[11px] text-[#5B6779]">{item.count}</span>
                  </button>
                );
              })}
            </div>
          ) : null}
        </div>

        {/* Portal Sumber */}
        <div className="border-t border-[#F1F5F9] pt-4">
          <h3 className="text-xs font-bold tracking-wide text-[#334155] uppercase">
            Portal Sumber
          </h3>
          <div className="mt-2.5 flex flex-wrap gap-2">
            {PORTAL_KEYS.map((portal) => {
              const active = query.sourcePortals.includes(portal);
              const count = facets.sourcePortals[portal] ?? 0;

              return (
                <button
                  key={portal}
                  type="button"
                  aria-pressed={active}
                  onClick={() => handleTogglePortal(portal)}
                  className={cn(
                    "inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-full border px-3 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F766E] lg:min-h-[34px]",
                    active
                      ? "border-[#0F766E] bg-[#0F766E] text-white"
                      : "border-[#E5E7EB] bg-[#F9FAFB] text-[#334155] hover:border-[#99F6E4] hover:bg-[#F0FDFA] hover:text-[#0F766E]",
                  )}
                >
                  <span>{getPortalDisplayLabel(portal)}</span>
                  <span
                    className={cn(
                      "tnum-strict text-[11px]",
                      active ? "text-white/85" : "text-[#5B6779]",
                    )}
                  >
                    {count}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Unggulan Toggle */}
        <div className="border-t border-[#F1F5F9] pt-4">
          <label
            htmlFor={`${idPrefix}-featured-only`}
            className={cn(
              "flex min-h-[44px] cursor-pointer items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-sm transition-colors lg:min-h-[36px]",
              query.featuredOnly
                ? "bg-[#FFFBEB] font-semibold text-[#B45309]"
                : "text-[#334155] hover:bg-[#F9FAFB]",
            )}
          >
            <span className="flex items-center gap-2">
              <input
                id={`${idPrefix}-featured-only`}
                type="checkbox"
                checked={query.featuredOnly}
                onChange={handleToggleFeatured}
                className="h-4 w-4 rounded border-[#CBD5E1] accent-[#0F766E]"
              />
              <span>Lowongan Unggulan</span>
            </span>
            <Sparkles className="h-3.5 w-3.5 shrink-0 text-[#B45309]" aria-hidden="true" />
          </label>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Elevated Search Capsule */}
      <SearchCapsule
        value={query.q}
        onSearchChange={handleSearchChange}
        onQuickPreset={handleQuickPreset}
        isAuthenticated={isAuthenticated}
        isLoading={isRefreshing}
      />

      {/* Horizontal Cluster Tabs + Sort + Mobile Filter Trigger */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div
          role="tablist"
          aria-label="Filter bidang karier"
          className="flex min-w-0 flex-1 items-center gap-2 overflow-x-auto pb-1"
        >
          <button
            type="button"
            role="tab"
            aria-selected={query.cluster === "all"}
            onClick={() => handleClusterSelect("all")}
            className={cn(
              "inline-flex min-h-[44px] shrink-0 cursor-pointer items-center gap-1.5 rounded-full border px-3.5 text-xs font-semibold whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F766E] lg:min-h-[38px]",
              query.cluster === "all"
                ? "border-[#0F766E] bg-[#0F766E] text-white"
                : "border-[#E5E7EB] bg-white text-[#334155] hover:border-[#99F6E4] hover:text-[#0F766E]",
            )}
          >
            <span>Semua</span>
            <span
              className={cn(
                "tnum-strict rounded-full px-1.5 py-0.5 text-[11px]",
                query.cluster === "all" ? "bg-white/20 text-white" : "bg-[#EEF2F6] text-[#5B6779]",
              )}
            >
              {facets.totalActive}
            </span>
          </button>

          {CATEGORY_CLUSTERS.map((cluster) => {
            const active = query.cluster === cluster;
            const count = facets.clusters[cluster] ?? 0;

            return (
              <button
                key={cluster}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => handleClusterSelect(cluster)}
                className={cn(
                  "inline-flex min-h-[44px] shrink-0 cursor-pointer items-center gap-1.5 rounded-full border px-3.5 text-xs font-semibold whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F766E] lg:min-h-[38px]",
                  active
                    ? "border-[#0F766E] bg-[#0F766E] text-white"
                    : "border-[#E5E7EB] bg-white text-[#334155] hover:border-[#99F6E4] hover:text-[#0F766E]",
                )}
              >
                <span>{CLUSTER_META[cluster].label}</span>
                <span
                  className={cn(
                    "tnum-strict rounded-full px-1.5 py-0.5 text-[11px]",
                    active ? "bg-white/20 text-white" : "bg-[#EEF2F6] text-[#5B6779]",
                  )}
                >
                  {count}
                </span>
              </button>
            );
          })}
        </div>

        {/* Mobile Filter Trigger + Sort Dropdown */}
        <div className="flex shrink-0 items-center justify-between gap-2.5">
          <button
            type="button"
            onClick={() => setIsMobileDrawerOpen(true)}
            className="inline-flex min-h-[44px] cursor-pointer items-center gap-2 rounded-lg border border-[#D1D5DB] bg-white px-3.5 text-sm font-semibold text-[#111827] transition-colors hover:bg-[#F9FAFB] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F766E] lg:hidden"
          >
            <SlidersHorizontal className="h-4 w-4 text-[#0F766E]" aria-hidden="true" />
            <span>Filter</span>
            {activeFilterCount > 0 ? (
              <span className="tnum-strict inline-flex h-5 min-w-[20px] items-center justify-center rounded-full bg-[#0F766E] px-1.5 text-[11px] font-bold text-white">
                {activeFilterCount}
              </span>
            ) : null}
          </button>

          <div className="flex min-w-0 items-center gap-2">
            <label
              htmlFor="catalog-sort-select"
              className="hidden text-xs font-medium text-[#5B6779] sm:inline"
            >
              Urutkan:
            </label>
            <select
              id="catalog-sort-select"
              value={query.sort}
              onChange={(event) => handleSortChange(event.target.value as CatalogSortOption)}
              className="h-11 min-h-[44px] cursor-pointer rounded-lg border border-[#CBD5E1] bg-white px-3 text-xs font-semibold text-[#111827] focus:border-[#0F766E] focus:outline-none focus:ring-2 focus:ring-[#99F6E4]/60 lg:h-10 lg:min-h-[38px]"
            >
              <option value="featured_recent">{SORT_LABELS.featured_recent}</option>
              <option value="salary_desc">{SORT_LABELS.salary_desc}</option>
              {showMatchSortOption ? (
                <option value="match_desc">{SORT_LABELS.match_desc}</option>
              ) : null}
            </select>
          </div>
        </div>
      </div>

      {/* Main Catalog Workspace: Desktop Sidebar + Results Grid */}
      <div className="flex items-start gap-6">
        <aside
          aria-label="Panel filter lowongan"
          className="hidden shrink-0 rounded-[12px] border border-[#E5E7EB] bg-white p-4 shadow-card lg:block lg:w-[272px]"
        >
          {renderFilterPanelContent("desktop")}
        </aside>

        <div className="min-w-0 flex-1 space-y-4">
          {errorMessage ? (
            <div
              role="alert"
              className="flex flex-col justify-between gap-3 rounded-[12px] border border-[#FECDD3] bg-[#FFF1F2] px-4 py-3.5 text-sm text-[#BE123C] sm:flex-row sm:items-center"
            >
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span className="font-medium">{errorMessage}</span>
              </div>
              <Button
                variant="danger"
                size="sm"
                onClick={() => void runCatalogFetch(query)}
                className="min-h-[44px] shrink-0 sm:min-h-[36px]"
              >
                Coba Lagi
              </Button>
            </div>
          ) : null}

          {isRefreshing && jobs.length === 0 ? (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <JobCardSkeleton />
              <JobCardSkeleton />
              <JobCardSkeleton />
              <JobCardSkeleton />
              <JobCardSkeleton />
              <JobCardSkeleton />
            </div>
          ) : !isRefreshing && jobs.length === 0 && !errorMessage ? (
            <CatalogEmptyState
              query={query}
              onClearCity={() => handleSelectCity("")}
              onResetAll={handleResetAll}
            />
          ) : jobs.length > 0 ? (
            <>
              <div
                aria-busy={isRefreshing}
                className={cn(
                  "grid grid-cols-1 gap-4 transition-opacity duration-150 md:grid-cols-2",
                  isRefreshing ? "pointer-events-none opacity-65" : "opacity-100",
                )}
              >
                {jobs.map((job) => (
                  <MonogramJobCard key={job.id} job={job} nowMs={nowMs} />
                ))}
              </div>

              {/* Keyset Pagination Footer */}
              <div className="flex flex-col items-center justify-between gap-3 rounded-[12px] border border-[#E5E7EB] bg-white px-4 py-4 shadow-card sm:flex-row">
                <p className="text-xs font-medium text-[#5B6779]">
                  Menampilkan{" "}
                  <span className="tnum-strict font-bold text-[#111827]">{jobs.length}</span>{" "}
                  lowongan
                  {!hasNextPage ? " · Semua hasil yang cocok sudah ditampilkan" : ""}
                </p>

                {hasNextPage && nextCursor ? (
                  <Button
                    variant="secondary"
                    size="md"
                    onClick={() => void handleLoadMore()}
                    disabled={isLoadingMore || isRefreshing}
                    className="min-h-[44px] w-full sm:w-auto"
                  >
                    {isLoadingMore ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                        <span>Memuat Lowongan…</span>
                      </>
                    ) : (
                      <span>Muat Lebih Banyak</span>
                    )}
                  </Button>
                ) : null}
              </div>
            </>
          ) : null}
        </div>
      </div>

      {/* Mobile Filter Drawer */}
      {isMobileDrawerOpen ? (
        <div className="fixed inset-0 z-50 flex justify-end lg:hidden">
          <button
            type="button"
            tabIndex={-1}
            aria-label="Tutup panel filter"
            onClick={() => setIsMobileDrawerOpen(false)}
            className="fixed inset-0 bg-[#042F2E]/40 backdrop-blur-[1px]"
          />

          <div
            role="dialog"
            aria-modal="true"
            aria-label="Filter lowongan"
            className="relative z-10 flex h-full w-full max-w-[340px] flex-col bg-white shadow-proof"
          >
            <div className="flex h-16 items-center justify-between border-b border-[#E5E7EB] px-4">
              <div className="flex items-center gap-2">
                <SlidersHorizontal className="h-4 w-4 text-[#0F766E]" aria-hidden="true" />
                <span className="text-base font-bold text-[#111827]">Filter Lowongan</span>
              </div>
              <button
                type="button"
                onClick={() => setIsMobileDrawerOpen(false)}
                aria-label="Tutup panel filter"
                className="inline-flex h-11 w-11 min-h-[44px] min-w-[44px] items-center justify-center rounded-lg text-[#334155] hover:bg-[#F1F5F9]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto px-4 py-4">
              {renderFilterPanelContent("mobile")}
            </div>

            <div className="flex items-center gap-2.5 border-t border-[#E5E7EB] bg-[#F9FAFB] p-4">
              {activeFilterCount > 0 ? (
                <Button
                  variant="secondary"
                  size="lg"
                  onClick={handleClearSidebarFilters}
                  className="min-h-[44px] flex-1"
                >
                  Reset
                </Button>
              ) : null}
              <Button
                variant="primary"
                size="lg"
                onClick={() => setIsMobileDrawerOpen(false)}
                className="min-h-[44px] flex-1"
              >
                Lihat Hasil ({jobs.length})
              </Button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
