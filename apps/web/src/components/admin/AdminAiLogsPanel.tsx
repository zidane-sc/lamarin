"use client";

import type { AdminAiUsageLogItemDto, AiActionType, AiUsageStatus } from "@lamarin/db";
import { AlertCircle, LoaderCircle, Search } from "lucide-react";
import { type SyntheticEvent, useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/Button";
import { Chip, type ChipVariant } from "@/components/ui/Chip";

interface SerializedAiLogItem extends Omit<AdminAiUsageLogItemDto, "createdAt"> {
  createdAt: string;
}

interface AiLogsListResponse {
  items: SerializedAiLogItem[];
  totalCount: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

const ACTION_BADGES: Readonly<Record<AiActionType, { label: string; variant: ChipVariant }>> = {
  cv_review: { label: "AI CV Review", variant: "teal" },
  cv_builder: { label: "AI CV Builder", variant: "teal" },
  deep_match: { label: "AI Deep Review", variant: "match" },
  nl_search: { label: "AI Search", variant: "neutral" },
};

const STATUS_BADGES: Readonly<Record<AiUsageStatus, { label: string; variant: ChipVariant }>> = {
  success: { label: "Sukses", variant: "match" },
  fallback: { label: "Fallback", variant: "amber" },
  rate_limited: { label: "Rate Limited", variant: "amber" },
  error: { label: "Error", variant: "rose" },
};

function formatWibDateTime(iso: string): string {
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) {
    return "—";
  }
  return `${new Intl.DateTimeFormat("id-ID", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    timeZone: "Asia/Jakarta",
  }).format(new Date(ts))} WIB`;
}

export function AdminAiLogsPanel() {
  const [searchInput, setSearchInput] = useState("");
  const [filters, setFilters] = useState({
    q: "",
    actionType: "all",
    status: "all",
    page: 1,
  });
  const [data, setData] = useState<AiLogsListResponse | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const loadLogs = useCallback(async (nextFilters: typeof filters, signal?: AbortSignal) => {
    setIsLoading(true);
    setErrorMessage(null);
    try {
      const params = new URLSearchParams();
      if (nextFilters.q.trim()) {
        params.set("q", nextFilters.q.trim());
      }
      if (nextFilters.actionType !== "all") {
        params.set("actionType", nextFilters.actionType);
      }
      if (nextFilters.status !== "all") {
        params.set("status", nextFilters.status);
      }
      params.set("page", String(nextFilters.page));
      params.set("limit", "30");

      const res = await fetch(`/api/admin/ai-usage/logs?${params.toString()}`, {
        method: "GET",
        cache: "no-store",
        signal,
      });
      const json = (await res.json().catch(() => null)) as {
        data?: AiLogsListResponse;
        error?: { message?: string };
      } | null;

      if (!res.ok || !json?.data) {
        throw new Error(json?.error?.message ?? "Gagal memuat log eksekusi AI.");
      }
      if (!signal?.aborted) {
        setData(json.data);
      }
    } catch (err) {
      if (err instanceof Error && err.name === "AbortError") {
        return;
      }
      if (!signal?.aborted) {
        setErrorMessage(err instanceof Error ? err.message : "Gagal memuat log AI.");
      }
    } finally {
      if (!signal?.aborted) {
        setIsLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void loadLogs(filters, controller.signal);
    return () => controller.abort();
  }, [filters, loadLogs]);

  function handleSearchSubmit(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    setFilters((prev) => ({ ...prev, q: searchInput.trim(), page: 1 }));
  }

  return (
    <section className="rounded-[14px] border border-[#E5E7EB] bg-white p-5 shadow-card sm:p-6">
      <div>
        <h2 className="text-base font-bold text-[#111827]">Log Eksekusi AI per Request</h2>
        <p className="mt-0.5 text-xs text-[#5B6779]">
          Telusuri setiap panggilan AI CV Review, Deep Review, dan AI Search beserta latensi dan
          metadata error/degraded.
        </p>
      </div>

      <form onSubmit={handleSearchSubmit} className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="relative lg:col-span-2">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#5B6779]"
            aria-hidden="true"
          />
          <input
            type="search"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Cari email user, alasan error, pesan error, atau operation..."
            aria-label="Cari log eksekusi AI"
            className="min-h-[42px] w-full rounded-lg border border-[#CBD5E1] bg-white pl-9 pr-3 text-sm text-[#111827]"
          />
        </div>

        <select
          aria-label="Filter fitur AI"
          value={filters.actionType}
          onChange={(e) => setFilters((prev) => ({ ...prev, actionType: e.target.value, page: 1 }))}
          className="min-h-[42px] rounded-lg border border-[#CBD5E1] bg-white px-3 text-sm text-[#111827]"
        >
          <option value="all">Semua Fitur AI</option>
          <option value="cv_review">AI CV Review</option>
          <option value="cv_builder">AI CV Builder</option>
          <option value="deep_match">AI Deep Review</option>
          <option value="nl_search">AI Search</option>
        </select>

        <div className="flex gap-2">
          <select
            aria-label="Filter status log AI"
            value={filters.status}
            onChange={(e) => setFilters((prev) => ({ ...prev, status: e.target.value, page: 1 }))}
            className="min-h-[42px] flex-1 rounded-lg border border-[#CBD5E1] bg-white px-3 text-sm text-[#111827]"
          >
            <option value="all">Semua Status</option>
            <option value="success">Sukses</option>
            <option value="fallback">Fallback</option>
            <option value="rate_limited">Rate Limited</option>
            <option value="error">Error</option>
          </select>
          <Button type="submit" variant="primary" size="sm" className="min-h-[42px]">
            Cari
          </Button>
        </div>
      </form>

      {errorMessage ? (
        <div
          role="alert"
          className="mt-4 flex items-center gap-2 rounded-xl border border-[#FECDD3] bg-[#FFF1F2] px-4 py-3 text-xs font-semibold text-[#BE123C]"
        >
          <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{errorMessage}</span>
        </div>
      ) : null}

      <div className="mt-4 overflow-x-auto">
        {isLoading ? (
          <div className="flex items-center gap-2 py-8 text-sm text-[#5B6779]">
            <LoaderCircle className="h-4 w-4 animate-spin text-[#0F766E]" aria-hidden="true" />
            <span>Memuat log eksekusi AI...</span>
          </div>
        ) : !data || data.items.length === 0 ? (
          <div className="rounded-xl border border-[#E5E7EB] bg-[#F8FAFC] p-6 text-center text-sm text-[#5B6779]">
            Belum ada log eksekusi AI yang sesuai filter.
          </div>
        ) : (
          <table className="w-full min-w-[780px] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-[#E5E7EB] text-xs font-semibold uppercase tracking-wider text-[#5B6779]">
                <th className="py-2.5 pr-3">Waktu</th>
                <th className="px-3 py-2.5">Pengguna</th>
                <th className="px-3 py-2.5">Fitur</th>
                <th className="px-3 py-2.5">Status</th>
                <th className="px-3 py-2.5 text-right">Latensi</th>
                <th className="pl-3 py-2.5">Metadata</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F1F5F9]">
              {data.items.map((item) => {
                const actionMeta = ACTION_BADGES[item.actionType];
                const statusMeta = STATUS_BADGES[item.status];
                const rawErrorMsg =
                  typeof item.metadataJson.errorMessage === "string"
                    ? item.metadataJson.errorMessage
                    : null;
                const rawCauseMsg =
                  typeof item.metadataJson.causeMessage === "string"
                    ? item.metadataJson.causeMessage
                    : null;
                const rawHttpStatus =
                  typeof item.metadataJson.httpStatus === "number"
                    ? item.metadataJson.httpStatus
                    : null;
                return (
                  <tr key={item.id} className="align-top hover:bg-[#F9FAFB]">
                    <td className="py-2.5 pr-3 text-xs text-[#5B6779]">
                      {formatWibDateTime(item.createdAt)}
                    </td>
                    <td className="px-3 py-2.5 text-xs">
                      <p className="font-semibold text-[#111827]">{item.userEmail}</p>
                      {item.userFullName ? (
                        <p className="text-[11px] text-[#5B6779]">{item.userFullName}</p>
                      ) : null}
                    </td>
                    <td className="px-3 py-2.5">
                      <Chip variant={actionMeta.variant}>{actionMeta.label}</Chip>
                    </td>
                    <td className="px-3 py-2.5">
                      <Chip variant={statusMeta.variant}>{statusMeta.label}</Chip>
                    </td>
                    <td className="tnum-strict px-3 py-2.5 text-right text-xs font-semibold text-[#111827]">
                      {item.latencyMs !== null ? `${item.latencyMs} ms` : "—"}
                    </td>
                    <td className="pl-3 py-2.5">
                      {rawErrorMsg ? (
                        <p className="mb-1.5 max-w-[360px] break-words rounded border border-[#FECDD3] bg-[#FFF1F2] px-2 py-1 text-[11px] font-medium text-[#BE123C]">
                          {rawHttpStatus !== null ? `HTTP ${rawHttpStatus} · ` : ""}
                          {rawErrorMsg}
                          {rawCauseMsg ? ` (${rawCauseMsg})` : ""}
                        </p>
                      ) : null}
                      <code className="block max-w-[360px] break-all rounded bg-[#F8FAFC] px-2 py-1 font-mono text-[11px] text-[#334155]">
                        {JSON.stringify(item.metadataJson)}
                      </code>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      {data && data.totalPages > 1 ? (
        <div className="mt-4 flex items-center justify-between border-t border-[#E5E7EB] pt-3 text-xs text-[#5B6779]">
          <span>
            Halaman <strong className="tnum-strict">{data.page}</strong> dari{" "}
            <strong className="tnum-strict">{data.totalPages}</strong> (
            <span className="tnum-strict">{data.totalCount}</span> log)
          </span>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={data.page <= 1 || isLoading}
              onClick={() => setFilters((prev) => ({ ...prev, page: Math.max(1, prev.page - 1) }))}
            >
              Sebelumnya
            </Button>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={data.page >= data.totalPages || isLoading}
              onClick={() =>
                setFilters((prev) => ({ ...prev, page: Math.min(data.totalPages, prev.page + 1) }))
              }
            >
              Berikutnya
            </Button>
          </div>
        </div>
      ) : null}
    </section>
  );
}
