"use client";

import type { PortalHealthDto, PortalStatusSummaryDto } from "@lamarin/db";
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Clock,
  ExternalLink,
  LoaderCircle,
  Play,
  RefreshCw,
  RotateCcw,
} from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { AdminSubnav } from "@/components/admin/AdminSubnav";
import { Button } from "@/components/ui/Button";
import { Chip, type ChipVariant } from "@/components/ui/Chip";
import { cn } from "@/components/ui/cn";
import { Monogram } from "@/components/ui/Monogram";
import {
  ADMIN_PORTAL_VALUES,
  ADMIN_RUN_STATUS_FILTER_VALUES,
  ADMIN_RUN_STATUS_META,
  type AdminPortalFilter,
  type AdminRunStatusFilter,
  type AdminScraperDashboardData,
} from "@/lib/admin/types";
import { formatRelativeAgeId, getPortalDisplayLabel } from "@/lib/catalog/format";

const MANUAL_SYNC_COOLDOWN_SECONDS = 300;

interface ApiErrorPayload {
  error?: {
    code?: string;
    message?: string;
  };
}

interface ApiSuccessPayload<T> {
  data?: T;
}

interface TriggerNoticeState {
  tone: "success" | "warning" | "error";
  message: string;
}

export interface AdminScraperWorkspaceProps {
  initialDashboard: AdminScraperDashboardData;
  initialNowMs: number;
  initialLoadError?: boolean;
}

const PORTAL_SELECT_OPTIONS: ReadonlyArray<{ value: AdminPortalFilter; label: string }> = [
  { value: "all", label: "Semua Portal" },
  { value: "glints", label: "Glints" },
  { value: "karirhub", label: "Karirhub Kemnaker" },
  { value: "techinasia", label: "Tech in Asia" },
  { value: "kalibrr", label: "Kalibrr" },
  { value: "dealls", label: "Dealls" },
  { value: "foundit", label: "Foundit" },
  { value: "pintarnya", label: "Pintarnya" },
  { value: "kitalulus", label: "KitaLulus" },
];

const RUN_STATUS_SELECT_OPTIONS: ReadonlyArray<{ value: AdminRunStatusFilter; label: string }> = [
  { value: "all", label: "Semua Status" },
  { value: "success", label: "Sukses" },
  { value: "partial", label: "Parsial" },
  { value: "running", label: "Berjalan" },
  { value: "queued", label: "Antrean" },
  { value: "failed", label: "Gagal" },
];

function isAbortError(error: unknown): boolean {
  return (
    (error instanceof DOMException && error.name === "AbortError") ||
    (error instanceof Error && error.name === "AbortError")
  );
}

function getPortalHealthBadge(portal: PortalHealthDto): { label: string; variant: ChipVariant } {
  if (!portal.latestRun) {
    if (portal.activeJobsCount > 0) {
      return { label: "Aktif", variant: "match" };
    }
    return { label: "Menunggu Sinkron", variant: "neutral" };
  }
  return ADMIN_RUN_STATUS_META[portal.latestRun.status];
}

function formatWibDateTime(iso: string | null): string | null {
  if (!iso) {
    return null;
  }
  const timestamp = Date.parse(iso);
  if (!Number.isFinite(timestamp)) {
    return null;
  }
  try {
    const formatted = new Intl.DateTimeFormat("id-ID", {
      day: "numeric",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      timeZone: "Asia/Jakarta",
    }).format(new Date(timestamp));
    return `${formatted} WIB`;
  } catch {
    return null;
  }
}

function formatCooldownText(seconds: number): string {
  const safe = Math.max(0, Math.ceil(seconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  if (mins > 0 && secs > 0) {
    return `${mins} mnt ${secs} dtk`;
  }
  if (mins > 0) {
    return `${mins} menit`;
  }
  return `${secs} detik`;
}

function extractErrorMessage(payload: unknown, fallback: string): string {
  if (typeof payload === "object" && payload !== null) {
    const err = (payload as ApiErrorPayload).error;
    if (err && typeof err.message === "string" && err.message.trim().length > 0) {
      return err.message;
    }
  }
  return fallback;
}

export function AdminScraperWorkspace({
  initialDashboard,
  initialNowMs,
  initialLoadError = false,
}: AdminScraperWorkspaceProps) {
  const [dashboard, setDashboard] = useState<AdminScraperDashboardData>(initialDashboard);
  const [nowMs, setNowMs] = useState<number>(initialNowMs);

  // Trigger manual sync state
  const [triggerPortal, setTriggerPortal] = useState<AdminPortalFilter>("all");
  const [isTriggering, setIsTriggering] = useState(false);
  const [cooldownSecondsLeft, setCooldownSecondsLeft] = useState(0);
  const [triggerNotice, setTriggerNotice] = useState<TriggerNoticeState | null>(null);

  // Global refresh state
  const [isRefreshingAll, setIsRefreshingAll] = useState(false);
  const [dashboardError, setDashboardError] = useState<string | null>(
    initialLoadError
      ? "Sebagian data dasbor scraper belum dapat dimuat dari server. Silakan muat ulang."
      : null,
  );

  // Scrape runs filter & pagination state
  const [runsPortalFilter, setRunsPortalFilter] = useState<AdminPortalFilter>("all");
  const [runsStatusFilter, setRunsStatusFilter] = useState<AdminRunStatusFilter>("all");
  const [isLoadingRuns, setIsLoadingRuns] = useState(false);
  const [isLoadingMoreRuns, setIsLoadingMoreRuns] = useState(false);

  const runsAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    return () => {
      runsAbortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    if (cooldownSecondsLeft <= 0) {
      return;
    }
    const timer = setInterval(() => {
      setCooldownSecondsLeft((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [cooldownSecondsLeft]);

  async function fetchDashboardSnapshot(params: {
    runsPortal?: AdminPortalFilter;
    runStatus?: AdminRunStatusFilter;
    runsCursor?: string | null;
    signal?: AbortSignal;
  }): Promise<AdminScraperDashboardData> {
    const query = new URLSearchParams();
    if (params.runsPortal && params.runsPortal !== "all") {
      query.set("runsPortal", params.runsPortal);
    }
    if (params.runStatus && params.runStatus !== "all") {
      query.set("runStatus", params.runStatus);
    }
    if (params.runsCursor) {
      query.set("runsCursor", params.runsCursor);
    }

    const qs = query.toString();
    const res = await fetch(qs.length > 0 ? `/api/admin/scraper?${qs}` : "/api/admin/scraper", {
      method: "GET",
      cache: "no-store",
      signal: params.signal,
    });

    const payload: unknown = await res.json().catch(() => null);
    if (!res.ok) {
      throw new Error(extractErrorMessage(payload, "Gagal memuat data dasbor scraper."));
    }

    const envelope = payload as ApiSuccessPayload<AdminScraperDashboardData>;
    if (!envelope?.data) {
      throw new Error("Format respons dasbor scraper tidak lengkap.");
    }

    return envelope.data;
  }

  async function handleRefreshAll() {
    if (isRefreshingAll) {
      return;
    }

    runsAbortRef.current?.abort();
    setIsLoadingRuns(false);
    setIsLoadingMoreRuns(false);

    setIsRefreshingAll(true);
    setDashboardError(null);

    try {
      const fresh = await fetchDashboardSnapshot({
        runsPortal: runsPortalFilter,
        runStatus: runsStatusFilter,
      });
      setDashboard(fresh);
      setNowMs(Date.now());
    } catch (err) {
      setDashboardError(
        err instanceof Error ? err.message : "Gagal menyegarkan data dasbor scraper.",
      );
    } finally {
      setIsRefreshingAll(false);
    }
  }

  async function handleTriggerSync() {
    if (isTriggering || cooldownSecondsLeft > 0) {
      return;
    }

    setIsTriggering(true);
    setTriggerNotice(null);

    try {
      const res = await fetch("/api/admin/scraper/trigger", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ portal: triggerPortal }),
      });

      const payload: unknown = await res.json().catch(() => null);

      if (res.status === 429) {
        const retryAfterHeader = Number(
          res.headers.get("Retry-After") ?? String(MANUAL_SYNC_COOLDOWN_SECONDS),
        );
        const seconds =
          Number.isFinite(retryAfterHeader) && retryAfterHeader > 0
            ? Math.ceil(retryAfterHeader)
            : MANUAL_SYNC_COOLDOWN_SECONDS;
        setCooldownSecondsLeft(seconds);
        setTriggerNotice({
          tone: "warning",
          message: extractErrorMessage(
            payload,
            "Sinkronisasi manual baru saja dipicu. Tunggu 5 menit sebelum memicu ulang.",
          ),
        });
        return;
      }

      if (!res.ok) {
        setTriggerNotice({
          tone: "error",
          message: extractErrorMessage(
            payload,
            "Gagal memicu sinkronisasi manual. Periksa konfigurasi server.",
          ),
        });
        return;
      }

      const targetLabel =
        triggerPortal === "all" ? "semua portal" : getPortalDisplayLabel(triggerPortal);
      setCooldownSecondsLeft(MANUAL_SYNC_COOLDOWN_SECONDS);
      setTriggerNotice({
        tone: "success",
        message: `Permintaan sinkronisasi untuk ${targetLabel} berhasil dikirim. Pembaruan berjalan di latar belakang dan segera tercatat pada riwayat.`,
      });

      try {
        const fresh = await fetchDashboardSnapshot({
          runsPortal: runsPortalFilter,
          runStatus: runsStatusFilter,
        });
        setDashboard(fresh);
        setNowMs(Date.now());
      } catch {
        // Best-effort refresh: dispatch succeeded and notice is already displayed
      }
    } catch {
      setTriggerNotice({
        tone: "error",
        message: "Koneksi ke server terputus saat memicu sinkronisasi.",
      });
    } finally {
      setIsTriggering(false);
    }
  }

  async function handleRunsFilterChange(
    nextPortal: AdminPortalFilter,
    nextStatus: AdminRunStatusFilter,
  ) {
    runsAbortRef.current?.abort();
    const controller = new AbortController();
    runsAbortRef.current = controller;

    setRunsPortalFilter(nextPortal);
    setRunsStatusFilter(nextStatus);
    setIsLoadingMoreRuns(false);
    setIsLoadingRuns(true);
    setDashboardError(null);

    try {
      const fresh = await fetchDashboardSnapshot({
        runsPortal: nextPortal,
        runStatus: nextStatus,
        signal: controller.signal,
      });
      if (controller.signal.aborted) {
        return;
      }
      setDashboard(fresh);
      setNowMs(Date.now());
    } catch (err) {
      if (controller.signal.aborted || isAbortError(err)) {
        return;
      }
      setDashboardError(
        err instanceof Error ? err.message : "Gagal memfilter riwayat sinkronisasi.",
      );
    } finally {
      if (runsAbortRef.current === controller) {
        setIsLoadingRuns(false);
      }
    }
  }

  async function handleLoadMoreRuns() {
    if (
      isLoadingMoreRuns ||
      !dashboard.scrapeRuns.hasNextPage ||
      !dashboard.scrapeRuns.nextCursor
    ) {
      return;
    }

    const controller = new AbortController();
    runsAbortRef.current = controller;
    setIsLoadingMoreRuns(true);
    setDashboardError(null);

    try {
      const nextPage = await fetchDashboardSnapshot({
        runsPortal: runsPortalFilter,
        runStatus: runsStatusFilter,
        runsCursor: dashboard.scrapeRuns.nextCursor,
        signal: controller.signal,
      });

      if (controller.signal.aborted) {
        return;
      }

      setDashboard((prev) => {
        const existingIds = new Set(prev.scrapeRuns.items.map((item) => item.id));
        const appended = nextPage.scrapeRuns.items.filter((item) => !existingIds.has(item.id));
        return {
          ...prev,
          scrapeRuns: {
            items: [...prev.scrapeRuns.items, ...appended],
            nextCursor: nextPage.scrapeRuns.nextCursor,
            hasNextPage: nextPage.scrapeRuns.hasNextPage,
          },
        };
      });
    } catch (err) {
      if (controller.signal.aborted || isAbortError(err)) {
        return;
      }
      setDashboardError(
        err instanceof Error ? err.message : "Gagal memuat halaman riwayat berikutnya.",
      );
    } finally {
      if (runsAbortRef.current === controller) {
        setIsLoadingMoreRuns(false);
      }
    }
  }

  const statusSummary: PortalStatusSummaryDto = dashboard.statusSummary;
  const lastGlobalSyncRelative = statusSummary.lastGlobalSyncAt
    ? formatRelativeAgeId(statusSummary.lastGlobalSyncAt, nowMs)
    : "Belum ada catatan";
  const lastGlobalSyncWib = formatWibDateTime(statusSummary.lastGlobalSyncAt);

  return (
    <div className="bg-[#F5F7FA] pb-14">
      {/* Header */}
      <section className="border-b border-[#E5E7EB] bg-white">
        <div className="mx-auto w-full max-w-[1640px] px-4 py-5 sm:px-5 lg:px-6">
          <div className="flex flex-col justify-between gap-5 lg:flex-row lg:items-end">
            <div className="max-w-2xl min-w-0">
              <Chip variant="teal">Monitor Scraper Portal</Chip>
              <h1 className="mt-3 text-2xl font-extrabold tracking-tight text-[#111827] sm:text-3xl">
                Status &amp; Sinkronisasi Scraper
              </h1>
              <p className="mt-2 text-sm leading-relaxed text-[#5B6779]">
                Pantau kesehatan 8 portal lowongan, picu sinkronisasi manual, dan tinjau riwayat
                eksekusi scraper secara real-time.
              </p>
            </div>

            <div className="flex flex-col gap-2.5 sm:flex-row sm:flex-wrap sm:items-center">
              <div className="min-w-0 sm:w-48">
                <label htmlFor="admin-trigger-portal" className="sr-only">
                  Pilih portal untuk sinkronisasi manual
                </label>
                <select
                  id="admin-trigger-portal"
                  value={triggerPortal}
                  onChange={(event) => {
                    const value = event.target.value as AdminPortalFilter;
                    if (ADMIN_PORTAL_VALUES.includes(value)) {
                      setTriggerPortal(value);
                    }
                  }}
                  disabled={isTriggering}
                  className="min-h-[44px] w-full rounded-lg border border-[#CBD5E1] bg-white px-3 text-sm font-medium text-[#111827] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F766E] disabled:opacity-60"
                >
                  {PORTAL_SELECT_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              <Button
                variant="primary"
                size="md"
                onClick={() => void handleTriggerSync()}
                disabled={isTriggering || cooldownSecondsLeft > 0}
                className="min-h-[44px] w-full sm:w-auto"
              >
                {isTriggering ? (
                  <>
                    <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />
                    <span>Mengirim...</span>
                  </>
                ) : cooldownSecondsLeft > 0 ? (
                  <>
                    <Clock className="h-4 w-4" aria-hidden="true" />
                    <span>Jeda {formatCooldownText(cooldownSecondsLeft)}</span>
                  </>
                ) : (
                  <>
                    <Play className="h-4 w-4" aria-hidden="true" />
                    <span>Jalankan Sinkronisasi</span>
                  </>
                )}
              </Button>

              <Button
                variant="secondary"
                size="md"
                onClick={() => void handleRefreshAll()}
                disabled={isRefreshingAll}
                className="min-h-[44px] w-full sm:w-auto"
              >
                <RefreshCw
                  className={cn("h-4 w-4", isRefreshingAll && "animate-spin")}
                  aria-hidden="true"
                />
                <span>{isRefreshingAll ? "Memuat..." : "Muat Ulang"}</span>
              </Button>
            </div>
          </div>

          <AdminSubnav />

          {triggerNotice ? (
            <div
              role="status"
              aria-live="polite"
              className={cn(
                "mt-5 flex items-start gap-2.5 rounded-xl border px-4 py-3 text-sm",
                triggerNotice.tone === "success" && "border-[#99F6E4] bg-[#F0FDFA] text-[#115E59]",
                triggerNotice.tone === "warning" && "border-[#FDE68A] bg-[#FFFBEB] text-[#B45309]",
                triggerNotice.tone === "error" && "border-[#FECDD3] bg-[#FFF1F2] text-[#BE123C]",
              )}
            >
              {triggerNotice.tone === "success" ? (
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              ) : triggerNotice.tone === "warning" ? (
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              ) : (
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              )}
              <div className="min-w-0 flex-1">
                <p className="font-medium">{triggerNotice.message}</p>
                {cooldownSecondsLeft > 0 && triggerNotice.tone !== "error" ? (
                  <p className="mt-1 text-xs opacity-90">
                    Pemicu berikutnya tersedia dalam {formatCooldownText(cooldownSecondsLeft)}.
                  </p>
                ) : null}
              </div>
            </div>
          ) : null}

          {dashboardError ? (
            <div
              role="alert"
              className="mt-4 flex items-center justify-between gap-3 rounded-xl border border-[#FECDD3] bg-[#FFF1F2] px-4 py-3 text-sm text-[#BE123C]"
            >
              <div className="flex items-center gap-2">
                <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{dashboardError}</span>
              </div>
              <Button
                variant="danger"
                size="sm"
                onClick={() => void handleRefreshAll()}
                className="min-h-[44px] shrink-0"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Coba Lagi</span>
              </Button>
            </div>
          ) : null}
        </div>
      </section>

      {/* Main Content */}
      <div className="mx-auto w-full max-w-[1640px] space-y-6 px-4 pt-5 sm:px-5 lg:px-6">
        {/* Executive summary strip */}
        <section
          aria-label="Ringkasan katalog dan sinkronisasi"
          className="grid gap-4 sm:grid-cols-3"
        >
          <div className="bg-midnight-petrol rounded-[14px] p-5 text-white shadow-proof">
            <p className="text-xs font-semibold uppercase tracking-wider text-[#99F6E4]">
              Lowongan Aktif
            </p>
            <p className="tnum-strict mt-2 text-3xl font-extrabold tracking-tight">
              {statusSummary.totalActiveJobs}
            </p>
            <p className="mt-1 text-xs text-[#CCFBF1]">Tersebar di 8 portal karier Indonesia</p>
          </div>

          <div className="rounded-[14px] border border-[#E5E7EB] bg-white p-5 shadow-card">
            <p className="text-xs font-semibold uppercase tracking-wider text-[#5B6779]">
              Siap Pencarian Pintar
            </p>
            <p className="tnum-strict mt-2 text-3xl font-extrabold tracking-tight text-[#111827]">
              {statusSummary.totalVectorReadyJobs}
            </p>
            <p className="mt-1 text-xs text-[#5B6779]">
              Lowongan yang telah terindeks untuk pencocokan AI
            </p>
          </div>

          <div className="rounded-[14px] border border-[#E5E7EB] bg-white p-5 shadow-card">
            <p className="text-xs font-semibold uppercase tracking-wider text-[#5B6779]">
              Sinkronisasi Terakhir
            </p>
            <p className="mt-2 text-xl font-extrabold tracking-tight text-[#111827]">
              {lastGlobalSyncRelative}
            </p>
            <p className="mt-1 text-xs text-[#5B6779]">
              {lastGlobalSyncWib ?? "Menunggu jadwal pembaruan berikutnya"}
            </p>
          </div>
        </section>

        {/* 8-Portal Health Overview Grid */}
        <section aria-label="Kesehatan 8 portal lowongan">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-bold text-[#111827] sm:text-lg">
              Ringkasan Kesehatan 8 Portal
            </h2>
            <Link
              href="/status"
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg px-2 text-xs font-semibold text-[#0F766E] hover:underline"
            >
              <span>Lihat halaman status publik</span>
              <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {statusSummary.portals.map((portal) => {
              const badge = getPortalHealthBadge(portal);
              const syncRef =
                portal.latestRun?.finishedAt ?? portal.latestRun?.startedAt ?? portal.lastJobSeenAt;
              const syncRel = syncRef ? formatRelativeAgeId(syncRef, nowMs) : "Belum ada catatan";
              const syncWib = formatWibDateTime(syncRef);

              return (
                <article
                  key={portal.portal}
                  className="rounded-[12px] border border-[#E5E7EB] bg-white p-5 shadow-card"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-3">
                      <Monogram name={portal.displayName} size="sm" />
                      <div className="min-w-0">
                        <h3 className="truncate text-sm font-bold text-[#111827]">
                          {portal.displayName}
                        </h3>
                        <p className="mt-0.5 text-xs text-[#5B6779]">{portal.portal}</p>
                      </div>
                    </div>
                    <Chip variant={badge.variant} className="shrink-0">
                      {badge.label}
                    </Chip>
                  </div>

                  <div className="mt-4 grid grid-cols-3 gap-2">
                    <div className="rounded-lg border border-[#F1F5F9] bg-[#F9FAFB] px-2.5 py-2">
                      <span className="block text-[11px] font-medium text-[#5B6779]">Aktif</span>
                      <span className="tnum-strict mt-0.5 block text-sm font-extrabold text-[#111827]">
                        {portal.activeJobsCount}
                      </span>
                    </div>
                    <div className="rounded-lg border border-[#F1F5F9] bg-[#F9FAFB] px-2.5 py-2">
                      <span className="block text-[11px] font-medium text-[#5B6779]">
                        Ditemukan
                      </span>
                      <span className="tnum-strict mt-0.5 block text-sm font-extrabold text-[#334155]">
                        {portal.latestRun?.jobsFound ?? 0}
                      </span>
                    </div>
                    <div className="rounded-lg border border-[#F1F5F9] bg-[#F9FAFB] px-2.5 py-2">
                      <span className="block text-[11px] font-medium text-[#5B6779]">Baru</span>
                      <span className="tnum-strict mt-0.5 block text-sm font-extrabold text-[#0F766E]">
                        {portal.latestRun?.jobsInserted ?? 0}
                      </span>
                    </div>
                  </div>

                  <div className="mt-3.5 flex items-center gap-1.5 text-xs text-[#5B6779]">
                    <Clock className="h-3.5 w-3.5 shrink-0 text-[#94A3B8]" aria-hidden="true" />
                    <span className="truncate">
                      Sinkron: {syncRel}
                      {syncWib ? ` (${syncWib})` : ""}
                    </span>
                  </div>

                  {(portal.latestRun?.status === "failed" ||
                    portal.latestRun?.status === "partial") &&
                  portal.latestRun.errorSummary ? (
                    <p
                      className={cn(
                        "mt-2 line-clamp-2 rounded-lg border px-2.5 py-1.5 text-xs",
                        portal.latestRun.status === "failed"
                          ? "border-[#FECDD3] bg-[#FFF1F2] text-[#BE123C]"
                          : "border-[#FDE68A] bg-[#FFFBEB] text-[#B45309]",
                      )}
                    >
                      {portal.latestRun.errorSummary}
                    </p>
                  ) : null}
                </article>
              );
            })}
          </div>
        </section>

        {/* Scrape Runs History */}
        <section
          aria-label="Riwayat proses sinkronisasi"
          className="rounded-[14px] border border-[#E5E7EB] bg-white p-4 shadow-card sm:p-6"
        >
          <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
            <div>
              <h2 className="text-base font-bold text-[#111827]">Riwayat Proses Sinkronisasi</h2>
              <p className="mt-0.5 text-xs text-[#5B6779]">
                Catatan eksekusi terjadwal dan pemicu manual dari seluruh portal.
              </p>
            </div>

            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <div>
                <label htmlFor="runs-portal-filter" className="sr-only">
                  Filter portal riwayat
                </label>
                <select
                  id="runs-portal-filter"
                  value={runsPortalFilter}
                  onChange={(event) => {
                    const value = event.target.value as AdminPortalFilter;
                    if (ADMIN_PORTAL_VALUES.includes(value)) {
                      void handleRunsFilterChange(value, runsStatusFilter);
                    }
                  }}
                  className="min-h-[44px] w-full rounded-lg border border-[#CBD5E1] bg-white px-3 text-sm text-[#111827] sm:w-44"
                >
                  {PORTAL_SELECT_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="runs-status-filter" className="sr-only">
                  Filter status riwayat
                </label>
                <select
                  id="runs-status-filter"
                  value={runsStatusFilter}
                  onChange={(event) => {
                    const value = event.target.value as AdminRunStatusFilter;
                    if (ADMIN_RUN_STATUS_FILTER_VALUES.includes(value)) {
                      void handleRunsFilterChange(runsPortalFilter, value);
                    }
                  }}
                  className="min-h-[44px] w-full rounded-lg border border-[#CBD5E1] bg-white px-3 text-sm text-[#111827] sm:w-40"
                >
                  {RUN_STATUS_SELECT_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          {isLoadingRuns ? (
            <div role="status" aria-label="Memuat riwayat sinkronisasi" className="mt-5 space-y-3">
              <div className="h-14 animate-pulse rounded-xl bg-[#F1F5F9]" />
              <div className="h-14 animate-pulse rounded-xl bg-[#F1F5F9]" />
              <div className="h-14 animate-pulse rounded-xl bg-[#F1F5F9]" />
            </div>
          ) : dashboard.scrapeRuns.items.length === 0 ? (
            <div className="mt-5 rounded-xl border border-dashed border-[#CBD5E1] bg-[#F9FAFB] px-5 py-10 text-center text-sm text-[#5B6779]">
              Belum ada catatan riwayat sinkronisasi yang sesuai dengan filter.
            </div>
          ) : (
            <>
              {/* Mobile cards (<md) */}
              <div className="mt-5 space-y-3 md:hidden">
                {dashboard.scrapeRuns.items.map((run) => {
                  const statusMeta = ADMIN_RUN_STATUS_META[run.status];
                  const portalName =
                    run.sourcePortal === "all"
                      ? "Semua Portal"
                      : getPortalDisplayLabel(run.sourcePortal);
                  const timeRef = run.finishedAt ?? run.startedAt;
                  const relAge = formatRelativeAgeId(timeRef, nowMs);
                  const wibTime = formatWibDateTime(timeRef);

                  return (
                    <article
                      key={run.id}
                      className="rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] p-4"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="truncate text-sm font-bold text-[#111827]">{portalName}</p>
                          <p className="mt-0.5 text-xs text-[#5B6779]">
                            {run.triggeredBy === "manual" ? "Manual" : "Otomatis"} · {relAge}
                          </p>
                          {wibTime ? <p className="text-[11px] text-[#5B6779]">{wibTime}</p> : null}
                        </div>
                        <Chip variant={statusMeta.variant} className="shrink-0">
                          {statusMeta.label}
                        </Chip>
                      </div>

                      <div className="mt-3 grid grid-cols-3 gap-2 text-xs">
                        <div className="rounded-lg border border-[#E5E7EB] bg-white px-2.5 py-2">
                          <span className="block text-[11px] text-[#5B6779]">Ditemukan</span>
                          <span className="tnum-strict font-bold text-[#111827]">
                            {run.jobsFound}
                          </span>
                        </div>
                        <div className="rounded-lg border border-[#E5E7EB] bg-white px-2.5 py-2">
                          <span className="block text-[11px] text-[#5B6779]">Baru</span>
                          <span className="tnum-strict font-bold text-[#0F766E]">
                            {run.jobsInserted}
                          </span>
                        </div>
                        <div className="rounded-lg border border-[#E5E7EB] bg-white px-2.5 py-2">
                          <span className="block text-[11px] text-[#5B6779]">Diperbarui</span>
                          <span className="tnum-strict font-bold text-[#334155]">
                            {run.jobsUpdated}
                          </span>
                        </div>
                      </div>

                      {run.errorSummary ? (
                        <p
                          className={cn(
                            "mt-2.5 break-words rounded-lg border px-2.5 py-1.5 text-xs",
                            run.status === "failed"
                              ? "border-[#FECDD3] bg-[#FFF1F2] text-[#BE123C]"
                              : "border-[#FDE68A] bg-[#FFFBEB] text-[#B45309]",
                          )}
                        >
                          {run.errorSummary}
                        </p>
                      ) : null}
                    </article>
                  );
                })}
              </div>

              {/* Desktop table (>=md) */}
              <div className="mt-5 hidden overflow-x-auto md:block">
                <table className="w-full border-collapse text-left text-sm">
                  <thead>
                    <tr className="border-b border-[#E5E7EB] text-xs font-semibold text-[#5B6779]">
                      <th className="py-3 pr-4">Portal</th>
                      <th className="px-3 py-3">Pemicu</th>
                      <th className="px-3 py-3">Status</th>
                      <th className="px-3 py-3 text-right">Ditemukan</th>
                      <th className="px-3 py-3 text-right">Baru</th>
                      <th className="px-3 py-3 text-right">Diperbarui</th>
                      <th className="py-3 pl-3 text-right">Waktu</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F1F5F9]">
                    {dashboard.scrapeRuns.items.map((run) => {
                      const statusMeta = ADMIN_RUN_STATUS_META[run.status];
                      const portalName =
                        run.sourcePortal === "all"
                          ? "Semua Portal"
                          : getPortalDisplayLabel(run.sourcePortal);
                      const timeRef = run.finishedAt ?? run.startedAt;
                      const relAge = formatRelativeAgeId(timeRef, nowMs);
                      const wibTime = formatWibDateTime(timeRef);

                      return (
                        <tr key={run.id} className="hover:bg-[#F9FAFB]">
                          <td className="py-3 pr-4">
                            <span className="font-semibold text-[#111827]">{portalName}</span>
                            {run.errorSummary ? (
                              <p
                                title={run.errorSummary}
                                className={cn(
                                  "mt-1 max-w-xs break-words text-xs",
                                  run.status === "failed" ? "text-[#BE123C]" : "text-[#B45309]",
                                )}
                              >
                                {run.errorSummary}
                              </p>
                            ) : null}
                          </td>
                          <td className="px-3 py-3 text-xs text-[#334155]">
                            {run.triggeredBy === "manual" ? "Manual" : "Otomatis"}
                          </td>
                          <td className="px-3 py-3">
                            <Chip variant={statusMeta.variant}>{statusMeta.label}</Chip>
                          </td>
                          <td className="tnum-strict px-3 py-3 text-right font-semibold text-[#111827]">
                            {run.jobsFound}
                          </td>
                          <td className="tnum-strict px-3 py-3 text-right font-semibold text-[#0F766E]">
                            {run.jobsInserted}
                          </td>
                          <td className="tnum-strict px-3 py-3 text-right font-semibold text-[#334155]">
                            {run.jobsUpdated}
                          </td>
                          <td className="py-3 pl-3 text-right text-xs text-[#5B6779]">
                            <span className="block font-medium text-[#334155]">{relAge}</span>
                            {wibTime ? <span className="block">{wibTime}</span> : null}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {dashboard.scrapeRuns.hasNextPage && dashboard.scrapeRuns.nextCursor ? (
                <div className="mt-5 flex justify-center">
                  <Button
                    variant="secondary"
                    size="md"
                    onClick={() => void handleLoadMoreRuns()}
                    disabled={isLoadingMoreRuns}
                    className="min-h-[44px] w-full sm:w-auto"
                  >
                    {isLoadingMoreRuns ? (
                      <>
                        <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />
                        <span>Memuat Riwayat...</span>
                      </>
                    ) : (
                      <span>Muat Lebih Banyak</span>
                    )}
                  </Button>
                </div>
              ) : null}
            </>
          )}
        </section>
      </div>
    </div>
  );
}
