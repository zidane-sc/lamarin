"use client";

import type { DetectedFilterChip } from "@lamarin/ai";
import type { AiQuotaStatus } from "@lamarin/db";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  AI_SEARCH_INITIAL_LIMIT,
  AI_SEARCH_LOAD_MORE_STEP,
  AI_SEARCH_MAX_RESULTS,
  type AiSearchOverrides,
  type AiSearchResponseData,
  buildClearAllFiltersOverrides,
  buildOverridesAfterChipRemoval,
} from "@/lib/search/ai-search";

export const AI_SAMPLE_PROMPTS = [
  "Magang backend Golang remote",
  "Data analyst fresh graduate Jakarta",
  "UI/UX designer Figma hybrid",
  "Digital marketing SEO WFH",
] as const;

const DEFAULT_QUOTA_LIMIT = 30;

export interface AiSearchErrorState {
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

export interface UseAiJobSearchOptions {
  isVerifiedUser: boolean;
  initialQuery?: string;
  initialQuota?: AiQuotaStatus | null;
  autoSearchOnMount?: boolean;
  onQueryCommitted?: (query: string) => void;
  onReset?: () => void;
}

export function useAiJobSearch({
  isVerifiedUser,
  initialQuery = "",
  initialQuota = null,
  autoSearchOnMount = false,
  onQueryCommitted,
  onReset,
}: UseAiJobSearchOptions) {
  const trimmedInitialQuery = initialQuery.trim();

  const [queryInput, setQueryInput] = useState<string>(initialQuery);
  const [quota, setQuota] = useState<AiQuotaStatus | null>(initialQuota);
  const [searchResult, setSearchResult] = useState<AiSearchResponseData | null>(null);
  const [activeQuery, setActiveQuery] = useState<string>(trimmedInitialQuery);
  const [activeOverrides, setActiveOverrides] = useState<AiSearchOverrides | undefined>(undefined);
  const [hasSearched, setHasSearched] = useState<boolean>(false);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [isLoadingMore, setIsLoadingMore] = useState<boolean>(false);
  const [loadMoreError, setLoadMoreError] = useState<string | null>(null);
  const [validationError, setValidationError] = useState<string | null>(
    autoSearchOnMount && trimmedInitialQuery.length > 0 && trimmedInitialQuery.length < 3
      ? "Tambahkan kata kunci minimal 3 karakter sebelum mencari."
      : null,
  );
  const [errorState, setErrorState] = useState<AiSearchErrorState | null>(() =>
    autoSearchOnMount &&
    isVerifiedUser &&
    trimmedInitialQuery.length >= 3 &&
    initialQuota &&
    initialQuota.remaining <= 0
      ? {
          message: `Kuota pencarian AI jam ini (${initialQuota.limit}/${initialQuota.limit}) sudah penuh. Coba lagi nanti atau gunakan Cari Katalog gratis.`,
          isRateOrQuotaLimit: true,
          isAuthError: false,
        }
      : null,
  );

  const activeControllerRef = useRef<AbortController | null>(null);
  const quotaLimitRef = useRef<number>(initialQuota?.limit ?? DEFAULT_QUOTA_LIMIT);
  const activeQueryRef = useRef<string>(trimmedInitialQuery);
  const activeOverridesRef = useRef<AiSearchOverrides | undefined>(undefined);
  const searchResultRef = useRef<AiSearchResponseData | null>(null);
  const didAutoSearchRef = useRef<boolean>(false);
  const onQueryCommittedRef = useRef(onQueryCommitted);
  const onResetRef = useRef(onReset);

  quotaLimitRef.current = quota?.limit ?? initialQuota?.limit ?? DEFAULT_QUOTA_LIMIT;
  activeQueryRef.current = activeQuery;
  activeOverridesRef.current = activeOverrides;
  searchResultRef.current = searchResult;
  onQueryCommittedRef.current = onQueryCommitted;
  onResetRef.current = onReset;

  const executeSearch = useCallback(
    async (
      rawQuery: string,
      overrides?: AiSearchOverrides,
      options: { controller?: AbortController } = {},
    ) => {
      if (!isVerifiedUser) {
        return;
      }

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
      setLoadMoreError(null);
      setIsLoadingMore(false);
      setIsLoading(true);
      setActiveQuery(cleanQuery);
      setActiveOverrides(overrides);
      if (overrides === undefined || cleanQuery !== activeQueryRef.current) {
        setSearchResult(null);
      }
      onQueryCommittedRef.current?.(cleanQuery);

      try {
        const requestPayload: {
          query: string;
          overrides?: AiSearchOverrides;
          limit: number;
        } = {
          query: cleanQuery,
          ...(overrides !== undefined ? { overrides } : {}),
          limit: AI_SEARCH_INITIAL_LIMIT,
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
          const knownLimit = quotaLimitRef.current;
          const isHourlyQuotaError =
            response.status === 429 &&
            remainingHeader === "0" &&
            (parsedLimitHeader === null || parsedLimitHeader === knownLimit);

          if (isHourlyQuotaError) {
            setQuota((prev) =>
              prev
                ? { ...prev, used: prev.limit, remaining: 0 }
                : {
                    used: knownLimit,
                    limit: knownLimit,
                    remaining: 0,
                    resetAt: new Date(Date.now() + 3600 * 1000).toISOString(),
                  },
            );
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
    [isVerifiedUser],
  );

  const loadMore = useCallback(async () => {
    const currentResult = searchResultRef.current;
    if (!isVerifiedUser || isLoading || isLoadingMore || !currentResult) {
      return;
    }

    const currentCount = currentResult.items.length;
    const totalAvailable = currentResult.totalAvailable ?? currentCount;
    const canLoadMore =
      Boolean(currentResult.hasMore) &&
      currentCount < AI_SEARCH_MAX_RESULTS &&
      currentCount < totalAvailable;

    if (!canLoadMore) {
      return;
    }

    if (activeControllerRef.current) {
      activeControllerRef.current.abort();
    }

    const controller = new AbortController();
    activeControllerRef.current = controller;

    setIsLoadingMore(true);
    setLoadMoreError(null);

    const nextLimit = Math.min(AI_SEARCH_LOAD_MORE_STEP, AI_SEARCH_MAX_RESULTS - currentCount);

    try {
      const requestPayload: {
        query: string;
        overrides?: AiSearchOverrides;
        limit: number;
        offset: number;
      } = {
        query: currentResult.query,
        ...(activeOverridesRef.current !== undefined
          ? { overrides: activeOverridesRef.current }
          : {}),
        limit: nextLimit,
        offset: currentCount,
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
        const knownLimit = quotaLimitRef.current;
        const isHourlyQuotaError =
          response.status === 429 &&
          remainingHeader === "0" &&
          (parsedLimitHeader === null || parsedLimitHeader === knownLimit);

        if (isHourlyQuotaError) {
          setQuota((prev) =>
            prev
              ? { ...prev, used: prev.limit, remaining: 0 }
              : {
                  used: knownLimit,
                  limit: knownLimit,
                  remaining: 0,
                  resetAt: new Date(Date.now() + 3600 * 1000).toISOString(),
                },
          );
        }

        setLoadMoreError(parsed.message);
        return;
      }

      setQuota(parsed.data.quota);
      setLoadMoreError(null);
      setSearchResult((prev) => {
        if (!prev || prev.query !== parsed.data.query) {
          return parsed.data;
        }
        const seen = new Set(prev.items.map((item) => item.id));
        const merged = [...prev.items];
        for (const item of parsed.data.items) {
          if (!seen.has(item.id)) {
            seen.add(item.id);
            merged.push(item);
          }
        }
        const nextTotal =
          parsed.data.items.length === 0
            ? merged.length
            : Math.min(
                AI_SEARCH_MAX_RESULTS,
                Math.max(merged.length, parsed.data.totalAvailable ?? merged.length),
              );
        const nextHasMore =
          parsed.data.items.length > 0 &&
          Boolean(parsed.data.hasMore) &&
          merged.length < AI_SEARCH_MAX_RESULTS &&
          merged.length < nextTotal;

        return {
          ...prev,
          items: merged,
          totalAvailable: nextTotal,
          hasMore: nextHasMore,
          quota: parsed.data.quota,
        };
      });
    } catch (error) {
      if (controller.signal.aborted || isAbortError(error)) {
        return;
      }
      setLoadMoreError("Koneksi terputus saat memuat lowongan tambahan. Silakan coba lagi.");
    } finally {
      if (activeControllerRef.current === controller) {
        activeControllerRef.current = null;
        setIsLoadingMore(false);
      }
    }
  }, [isLoading, isLoadingMore, isVerifiedUser]);

  useEffect(() => {
    if (!autoSearchOnMount || !isVerifiedUser || didAutoSearchRef.current) {
      return;
    }

    const cleanInitial = initialQuery.trim();
    if (cleanInitial.length < 3) {
      return;
    }
    if (initialQuota && initialQuota.remaining <= 0) {
      return;
    }

    didAutoSearchRef.current = true;
    const controller = new AbortController();
    void executeSearch(cleanInitial, undefined, { controller });

    return () => {
      controller.abort();
    };
  }, [autoSearchOnMount, executeSearch, initialQuery, initialQuota, isVerifiedUser]);

  useEffect(() => {
    return () => {
      activeControllerRef.current?.abort();
    };
  }, []);

  const refreshQuotaIfNeeded = useCallback(async () => {
    if (!isVerifiedUser || quota !== null) {
      return;
    }

    try {
      const response = await fetch("/api/search/ai", {
        method: "GET",
        headers: {
          Accept: "application/json",
        },
      });
      if (!response.ok) {
        return;
      }
      const payload = (await response.json().catch(() => null)) as {
        data?: { quota?: AiQuotaStatus };
      } | null;
      if (payload?.data?.quota) {
        setQuota(payload.data.quota);
      }
    } catch {
      // Non-fatal: quota will still update on first search response.
    }
  }, [isVerifiedUser, quota]);

  function handleQueryInputChange(nextValue: string) {
    setQueryInput(nextValue);
    if (validationError) {
      setValidationError(null);
    }
  }

  function handleClearQueryInput() {
    setQueryInput("");
    setValidationError(null);
  }

  function submitSearch() {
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

  function handleRetry() {
    if (activeQuery.length < 3) {
      return;
    }
    void executeSearch(activeQuery, activeOverrides);
  }

  function handleResetWorkspace() {
    activeControllerRef.current?.abort();
    activeControllerRef.current = null;
    setIsLoading(false);
    setIsLoadingMore(false);
    setLoadMoreError(null);
    setQueryInput("");
    setActiveQuery("");
    setActiveOverrides(undefined);
    setSearchResult(null);
    setHasSearched(false);
    setValidationError(null);
    setErrorState(null);
    onResetRef.current?.();
  }

  const items = searchResult?.items ?? [];
  const totalAvailable = searchResult
    ? Math.min(
        AI_SEARCH_MAX_RESULTS,
        Math.max(items.length, searchResult.totalAvailable ?? items.length),
      )
    : 0;
  const hasMore =
    Boolean(searchResult?.hasMore) &&
    items.length < AI_SEARCH_MAX_RESULTS &&
    items.length < totalAvailable;

  return {
    queryInput,
    setQueryInput,
    quota,
    searchResult,
    activeQuery,
    hasSearched,
    isLoading,
    isLoadingMore,
    loadMoreError,
    hasMore,
    totalAvailable,
    validationError,
    errorState,
    detectedChips: searchResult?.detectedChips ?? [],
    items,
    currentFilters: searchResult?.detectedFilters ?? null,
    handleQueryInputChange,
    handleClearQueryInput,
    submitSearch,
    handleSamplePromptClick,
    handleRemoveChip,
    handleClearDetectedFilters,
    handleRetry,
    handleResetWorkspace,
    loadMore,
    refreshQuotaIfNeeded,
  };
}
