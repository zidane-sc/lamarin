"use client";

import type {
  AdminFeedbackSummaryDto,
  JobStatus,
  PortalHealthDto,
  PortalStatusSummaryDto,
} from "@lamarin/db";
import {
  Activity,
  AlertCircle,
  AlertTriangle,
  Archive,
  CheckCircle2,
  Clock,
  Download,
  ExternalLink,
  LoaderCircle,
  MessageSquareText,
  Play,
  RefreshCw,
  RotateCcw,
  Search,
  Sparkles,
  Star,
  Trash2,
} from "lucide-react";
import Link from "next/link";
import { type SyntheticEvent, useEffect, useRef, useState } from "react";
import { AdminSubnav } from "@/components/admin/AdminSubnav";
import { Button, buttonVariants } from "@/components/ui/Button";
import { Chip, type ChipVariant } from "@/components/ui/Chip";
import { cn } from "@/components/ui/cn";
import { Monogram } from "@/components/ui/Monogram";
import {
  ADMIN_JOB_STATUS_FILTER_VALUES,
  ADMIN_PORTAL_VALUES,
  ADMIN_RUN_STATUS_FILTER_VALUES,
  ADMIN_RUN_STATUS_META,
  type AdminJobStatusFilter,
  type AdminPaginatedFeedbackData,
  type AdminPortalFilter,
  type AdminRunStatusFilter,
  type AdminScraperDashboardData,
  type SerializedAdminJobCurationItem,
} from "@/lib/admin/types";
import { CLUSTER_META, formatRelativeAgeId, getPortalDisplayLabel } from "@/lib/catalog/format";

export type AdminTabKey = "runs" | "curation" | "feedback";

const ADMIN_FEATURED_FILTER_VALUES = ["all", "true", "false"] as const;
type AdminFeaturedFilter = (typeof ADMIN_FEATURED_FILTER_VALUES)[number];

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
  initialFeedbackList: AdminPaginatedFeedbackData;
  initialNowMs: number;
  initialTab?: AdminTabKey;
  initialLoadError?: boolean;
}

const PORTAL_SELECT_OPTIONS: ReadonlyArray<{ value: AdminPortalFilter; label: string }> = [
  { value: "all", label: "Semua Portal" },
  { value: "glints", label: "Glints" },
  { value: "karirhub", label: "Karirhub Kemnaker" },
  { value: "techinasia", label: "Tech in Asia" },
  { value: "kalibrr", label: "Kalibrr" },
  { value: "dealls", label: "Dealls" },
  { value: "remotive", label: "Remotive" },
];

const RUN_STATUS_SELECT_OPTIONS: ReadonlyArray<{ value: AdminRunStatusFilter; label: string }> = [
  { value: "all", label: "Semua Status" },
  { value: "success", label: "Sukses" },
  { value: "partial", label: "Parsial" },
  { value: "running", label: "Berjalan" },
  { value: "queued", label: "Antrean" },
  { value: "failed", label: "Gagal" },
];

const JOB_STATUS_SELECT_OPTIONS: ReadonlyArray<{ value: AdminJobStatusFilter; label: string }> = [
  { value: "all", label: "Semua Status" },
  { value: "active", label: "Aktif" },
  { value: "archived", label: "Diarsipkan" },
];

const JOB_FEATURED_SELECT_OPTIONS: ReadonlyArray<{ value: AdminFeaturedFilter; label: string }> = [
  { value: "all", label: "Semua" },
  { value: "true", label: "Unggulan" },
  { value: "false", label: "Reguler" },
];

function isAbortError(error: unknown): boolean {
  return (
    (error instanceof DOMException && error.name === "AbortError") ||
    (error instanceof Error && error.name === "AbortError")
  );
}

function matchesCurationFilter(
  item: SerializedAdminJobCurationItem,
  statusFilter: AdminJobStatusFilter,
  featuredFilter: AdminFeaturedFilter,
): boolean {
  const normalizedStatusFilter = statusFilter === "expired" ? "archived" : statusFilter;
  if (normalizedStatusFilter !== "all" && item.status !== normalizedStatusFilter) {
    return false;
  }
  if (featuredFilter === "true" && !item.isFeatured) {
    return false;
  }
  if (featuredFilter === "false" && item.isFeatured) {
    return false;
  }
  return true;
}

function adjustStatusSummaryActiveCounts(
  summary: PortalStatusSummaryDto,
  sourcePortal: string,
  delta: number,
): PortalStatusSummaryDto {
  if (delta === 0) {
    return summary;
  }

  return {
    ...summary,
    totalActiveJobs: Math.max(0, summary.totalActiveJobs + delta),
    portals: summary.portals.map((portal) =>
      portal.portal === sourcePortal
        ? { ...portal, activeJobsCount: Math.max(0, portal.activeJobsCount + delta) }
        : portal,
    ),
  };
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

function extractErrorCode(payload: unknown): string | null {
  if (typeof payload === "object" && payload !== null) {
    const err = (payload as ApiErrorPayload).error;
    if (err && typeof err.code === "string") {
      return err.code;
    }
  }
  return null;
}

export function AdminScraperWorkspace({
  initialDashboard,
  initialFeedbackList,
  initialNowMs,
  initialTab = "runs",
  initialLoadError = false,
}: AdminScraperWorkspaceProps) {
  const [dashboard, setDashboard] = useState<AdminScraperDashboardData>(initialDashboard);
  const [feedbackList, setFeedbackList] = useState<AdminPaginatedFeedbackData>(initialFeedbackList);
  const [activeTab, setActiveTab] = useState<AdminTabKey>(initialTab);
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
      ? "Sebagian data dasbor belum dapat dimuat dari server. Silakan muat ulang."
      : null,
  );

  // Tab 1: Scrape runs filter & pagination state
  const [runsPortalFilter, setRunsPortalFilter] = useState<AdminPortalFilter>("all");
  const [runsStatusFilter, setRunsStatusFilter] = useState<AdminRunStatusFilter>("all");
  const [isLoadingRuns, setIsLoadingRuns] = useState(false);
  const [isLoadingMoreRuns, setIsLoadingMoreRuns] = useState(false);

  // Tab 2: Curation filter, pagination & optimistic state
  const [jobSearchInput, setJobSearchInput] = useState("");
  const [appliedJobSearch, setAppliedJobSearch] = useState("");
  const [jobsPortalFilter, setJobsPortalFilter] = useState<AdminPortalFilter>("all");
  const [jobsStatusFilter, setJobsStatusFilter] = useState<AdminJobStatusFilter>("all");
  const [jobsFeaturedFilter, setJobsFeaturedFilter] = useState<AdminFeaturedFilter>("all");
  const [isLoadingJobs, setIsLoadingJobs] = useState(false);
  const [isLoadingMoreJobs, setIsLoadingMoreJobs] = useState(false);
  const [pendingJobIds, setPendingJobIds] = useState<Record<string, boolean>>({});
  const [curationNotice, setCurationNotice] = useState<string | null>(null);
  const [curationError, setCurationError] = useState<string | null>(null);

  // Tab 3: Feedback pagination & moderation state
  const [isLoadingMoreFeedback, setIsLoadingMoreFeedback] = useState(false);
  const [feedbackError, setFeedbackError] = useState<string | null>(null);
  const [feedbackRetryMode, setFeedbackRetryMode] = useState<"refresh" | "more">("refresh");
  const [confirmDeleteFeedbackId, setConfirmDeleteFeedbackId] = useState<string | null>(null);
  const [deletingFeedbackId, setDeletingFeedbackId] = useState<string | null>(null);

  const runsAbortRef = useRef<AbortController | null>(null);
  const jobsAbortRef = useRef<AbortController | null>(null);
  const jobsFilterRef = useRef<{ status: AdminJobStatusFilter; featured: AdminFeaturedFilter }>({
    status: "all",
    featured: "all",
  });
  const curationGenerationRef = useRef(0);
  const summaryGenerationRef = useRef(0);

  useEffect(() => {
    return () => {
      runsAbortRef.current?.abort();
      jobsAbortRef.current?.abort();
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
    jobsPortal?: AdminPortalFilter;
    jobStatus?: AdminJobStatusFilter;
    isFeatured?: AdminFeaturedFilter;
    jobsCursor?: string | null;
    q?: string;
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
    if (params.jobsPortal && params.jobsPortal !== "all") {
      query.set("jobsPortal", params.jobsPortal);
    }
    if (params.jobStatus && params.jobStatus !== "all") {
      query.set("jobStatus", params.jobStatus);
    }
    if (params.isFeatured && params.isFeatured !== "all") {
      query.set("isFeatured", params.isFeatured);
    }
    if (params.jobsCursor) {
      query.set("jobsCursor", params.jobsCursor);
    }
    if (params.q && params.q.trim().length > 0) {
      query.set("q", params.q.trim());
    }

    const qs = query.toString();
    const res = await fetch(qs.length > 0 ? `/api/admin/scraper?${qs}` : "/api/admin/scraper", {
      method: "GET",
      cache: "no-store",
      signal: params.signal,
    });

    const payload: unknown = await res.json().catch(() => null);
    if (!res.ok) {
      throw new Error(extractErrorMessage(payload, "Gagal memuat data dasbor admin."));
    }

    const envelope = payload as ApiSuccessPayload<AdminScraperDashboardData>;
    if (!envelope?.data) {
      throw new Error("Format respons dasbor admin tidak lengkap.");
    }

    return envelope.data;
  }

  async function handleRefreshFeedbackFirstPage() {
    if (isLoadingMoreFeedback) {
      return;
    }
    setIsLoadingMoreFeedback(true);
    setFeedbackError(null);

    try {
      const feedbackRes = await fetch("/api/admin/feedback", { method: "GET", cache: "no-store" });
      const fbPayload: unknown = await feedbackRes.json().catch(() => null);
      if (!feedbackRes.ok) {
        throw new Error(extractErrorMessage(fbPayload, "Gagal memuat ulang masukan pameran."));
      }
      const parsedFb = fbPayload as ApiSuccessPayload<AdminPaginatedFeedbackData> | null;
      if (!parsedFb?.data) {
        throw new Error("Format respons masukan pameran tidak valid.");
      }
      setFeedbackList(parsedFb.data);
      setDashboard((prev) => ({
        ...prev,
        feedbackSummary: parsedFb.data?.summary ?? prev.feedbackSummary,
      }));
    } catch (err) {
      setFeedbackRetryMode("refresh");
      setFeedbackError(err instanceof Error ? err.message : "Gagal memuat ulang masukan pameran.");
    } finally {
      setIsLoadingMoreFeedback(false);
    }
  }

  async function handleRefreshAll() {
    if (isRefreshingAll) {
      return;
    }

    runsAbortRef.current?.abort();
    jobsAbortRef.current?.abort();
    setIsLoadingRuns(false);
    setIsLoadingMoreRuns(false);
    setIsLoadingJobs(false);
    setIsLoadingMoreJobs(false);

    setIsRefreshingAll(true);
    setDashboardError(null);
    setFeedbackError(null);

    try {
      const [dashboardResult, feedbackResult] = await Promise.allSettled([
        fetchDashboardSnapshot({
          runsPortal: runsPortalFilter,
          runStatus: runsStatusFilter,
          jobsPortal: jobsPortalFilter,
          jobStatus: jobsStatusFilter,
          isFeatured: jobsFeaturedFilter,
          q: appliedJobSearch,
        }),
        fetch("/api/admin/feedback", { method: "GET", cache: "no-store" }),
      ]);

      if (dashboardResult.status === "fulfilled") {
        curationGenerationRef.current += 1;
        summaryGenerationRef.current += 1;
        setDashboard(dashboardResult.value);
        setNowMs(Date.now());
      } else {
        setDashboardError(
          dashboardResult.reason instanceof Error
            ? dashboardResult.reason.message
            : "Gagal menyegarkan data dasbor admin.",
        );
      }

      if (feedbackResult.status === "fulfilled") {
        const feedbackRes = feedbackResult.value;
        const fbPayload: unknown = await feedbackRes.json().catch(() => null);
        if (!feedbackRes.ok) {
          setFeedbackRetryMode("refresh");
          setFeedbackError(
            extractErrorMessage(fbPayload, "Gagal memuat ulang daftar masukan pameran."),
          );
        } else {
          const parsedFb = fbPayload as ApiSuccessPayload<AdminPaginatedFeedbackData> | null;
          if (parsedFb?.data) {
            setFeedbackList(parsedFb.data);
          } else {
            setFeedbackRetryMode("refresh");
            setFeedbackError("Format respons masukan pameran tidak valid.");
          }
        }
      } else {
        setFeedbackRetryMode("refresh");
        setFeedbackError(
          feedbackResult.reason instanceof Error
            ? feedbackResult.reason.message
            : "Gagal memuat ulang daftar masukan pameran.",
        );
      }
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
          jobsPortal: jobsPortalFilter,
          jobStatus: jobsStatusFilter,
          isFeatured: jobsFeaturedFilter,
          q: appliedJobSearch,
        });
        summaryGenerationRef.current += 1;
        setDashboard((prev) => ({
          ...prev,
          statusSummary: fresh.statusSummary,
          scrapeRuns: fresh.scrapeRuns,
        }));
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
        jobsPortal: jobsPortalFilter,
        jobStatus: jobsStatusFilter,
        isFeatured: jobsFeaturedFilter,
        q: appliedJobSearch,
        signal: controller.signal,
      });
      if (controller.signal.aborted) {
        return;
      }
      summaryGenerationRef.current += 1;
      setDashboard((prev) => ({
        ...prev,
        statusSummary: fresh.statusSummary,
        scrapeRuns: fresh.scrapeRuns,
      }));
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
        jobsPortal: jobsPortalFilter,
        jobStatus: jobsStatusFilter,
        isFeatured: jobsFeaturedFilter,
        q: appliedJobSearch,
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

  async function handleJobsFilterSubmit(
    nextQ: string,
    nextPortal: AdminPortalFilter,
    nextStatus: AdminJobStatusFilter,
    nextFeatured: AdminFeaturedFilter,
  ) {
    jobsAbortRef.current?.abort();
    const controller = new AbortController();
    jobsAbortRef.current = controller;
    jobsFilterRef.current = { status: nextStatus, featured: nextFeatured };

    setAppliedJobSearch(nextQ);
    setJobsPortalFilter(nextPortal);
    setJobsStatusFilter(nextStatus);
    setJobsFeaturedFilter(nextFeatured);
    setIsLoadingMoreJobs(false);
    setIsLoadingJobs(true);
    setCurationError(null);

    try {
      const fresh = await fetchDashboardSnapshot({
        runsPortal: runsPortalFilter,
        runStatus: runsStatusFilter,
        jobsPortal: nextPortal,
        jobStatus: nextStatus,
        isFeatured: nextFeatured,
        q: nextQ,
        signal: controller.signal,
      });
      if (controller.signal.aborted) {
        return;
      }
      curationGenerationRef.current += 1;
      setDashboard((prev) => ({
        ...prev,
        curationJobs: fresh.curationJobs,
      }));
      setNowMs(Date.now());
    } catch (err) {
      if (controller.signal.aborted || isAbortError(err)) {
        return;
      }
      setCurationError(err instanceof Error ? err.message : "Gagal memuat daftar kurasi lowongan.");
    } finally {
      if (jobsAbortRef.current === controller) {
        setIsLoadingJobs(false);
      }
    }
  }

  function handleJobSearchFormSubmit(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    void handleJobsFilterSubmit(
      jobSearchInput,
      jobsPortalFilter,
      jobsStatusFilter,
      jobsFeaturedFilter,
    );
  }

  async function handleLoadMoreJobs() {
    if (
      isLoadingMoreJobs ||
      !dashboard.curationJobs.hasNextPage ||
      !dashboard.curationJobs.nextCursor
    ) {
      return;
    }

    const controller = new AbortController();
    jobsAbortRef.current = controller;
    setIsLoadingMoreJobs(true);
    setCurationError(null);

    try {
      const nextPage = await fetchDashboardSnapshot({
        runsPortal: runsPortalFilter,
        runStatus: runsStatusFilter,
        jobsPortal: jobsPortalFilter,
        jobStatus: jobsStatusFilter,
        isFeatured: jobsFeaturedFilter,
        jobsCursor: dashboard.curationJobs.nextCursor,
        q: appliedJobSearch,
        signal: controller.signal,
      });

      if (controller.signal.aborted) {
        return;
      }

      setDashboard((prev) => {
        const existingIds = new Set(prev.curationJobs.items.map((item) => item.id));
        const appended = nextPage.curationJobs.items.filter((item) => !existingIds.has(item.id));
        return {
          ...prev,
          curationJobs: {
            items: [...prev.curationJobs.items, ...appended],
            nextCursor: nextPage.curationJobs.nextCursor,
            hasNextPage: nextPage.curationJobs.hasNextPage,
          },
        };
      });
    } catch (err) {
      if (controller.signal.aborted || isAbortError(err)) {
        return;
      }
      setCurationError(
        err instanceof Error ? err.message : "Gagal memuat lowongan kurasi berikutnya.",
      );
    } finally {
      if (jobsAbortRef.current === controller) {
        setIsLoadingMoreJobs(false);
      }
    }
  }

  async function handleOptimisticJobPatch(
    job: SerializedAdminJobCurationItem,
    patch: { isFeatured?: boolean; status?: JobStatus },
  ) {
    if (pendingJobIds[job.id]) {
      return;
    }

    const previousSnapshot = { ...job };
    const previousIndex = dashboard.curationJobs.items.findIndex((item) => item.id === job.id);
    const optimisticJob: SerializedAdminJobCurationItem = {
      ...job,
      ...(typeof patch.isFeatured === "boolean" ? { isFeatured: patch.isFeatured } : {}),
      ...(patch.status !== undefined ? { status: patch.status } : {}),
    };
    const optimisticActiveDelta =
      previousSnapshot.status !== optimisticJob.status
        ? optimisticJob.status === "active"
          ? 1
          : -1
        : 0;
    const patchGeneration = curationGenerationRef.current;
    const patchSummaryGeneration = summaryGenerationRef.current;

    setCurationError(null);
    setCurationNotice(null);
    setPendingJobIds((prev) => ({ ...prev, [job.id]: true }));
    setDashboard((prev) => {
      const nextItems = prev.curationJobs.items
        .map((item) => (item.id === job.id ? optimisticJob : item))
        .filter((item) =>
          matchesCurationFilter(item, jobsFilterRef.current.status, jobsFilterRef.current.featured),
        );
      return {
        ...prev,
        statusSummary: adjustStatusSummaryActiveCounts(
          prev.statusSummary,
          previousSnapshot.sourcePortal,
          optimisticActiveDelta,
        ),
        curationJobs: {
          ...prev.curationJobs,
          items: nextItems,
        },
      };
    });

    try {
      const res = await fetch(`/api/admin/jobs/${encodeURIComponent(job.id)}`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify(patch),
      });

      const payload: unknown = await res.json().catch(() => null);
      if (!res.ok) {
        const errMsg = extractErrorMessage(
          payload,
          "Gagal memperbarui status lowongan. Perubahan dikembalikan.",
        );
        throw new Error(
          extractErrorCode(payload) === "FORBIDDEN"
            ? "Sesi admin tidak memiliki izin mengubah lowongan."
            : errMsg,
        );
      }

      const updatedEnvelope = payload as ApiSuccessPayload<SerializedAdminJobCurationItem>;
      const confirmedJob = updatedEnvelope?.data ?? optimisticJob;
      const confirmedTotalDelta =
        previousSnapshot.status !== confirmedJob.status
          ? confirmedJob.status === "active"
            ? 1
            : -1
          : 0;
      const deltaAdjustment =
        summaryGenerationRef.current === patchSummaryGeneration
          ? confirmedTotalDelta - optimisticActiveDelta
          : 0;

      setDashboard((prev) => {
        const nextStatusSummary = adjustStatusSummaryActiveCounts(
          prev.statusSummary,
          confirmedJob.sourcePortal,
          deltaAdjustment,
        );

        if (curationGenerationRef.current !== patchGeneration) {
          return {
            ...prev,
            statusSummary: nextStatusSummary,
          };
        }

        const shouldShow = matchesCurationFilter(
          confirmedJob,
          jobsFilterRef.current.status,
          jobsFilterRef.current.featured,
        );
        const exists = prev.curationJobs.items.some((item) => item.id === job.id);
        let nextItems: SerializedAdminJobCurationItem[];

        if (exists) {
          nextItems = shouldShow
            ? prev.curationJobs.items.map((item) => (item.id === job.id ? confirmedJob : item))
            : prev.curationJobs.items.filter((item) => item.id !== job.id);
        } else if (shouldShow) {
          nextItems = [...prev.curationJobs.items];
          const insertAt =
            previousIndex >= 0 && previousIndex <= nextItems.length
              ? previousIndex
              : nextItems.length;
          nextItems.splice(insertAt, 0, confirmedJob);
        } else {
          nextItems = prev.curationJobs.items;
        }

        return {
          ...prev,
          statusSummary: nextStatusSummary,
          curationJobs: {
            ...prev.curationJobs,
            items: nextItems,
          },
        };
      });

      setCurationNotice(
        `Perubahan pada "${confirmedJob.title}" disimpan dan katalog publik langsung disegarkan.`,
      );
    } catch (err) {
      setDashboard((prev) => {
        const revertedStatusSummary =
          summaryGenerationRef.current === patchSummaryGeneration
            ? adjustStatusSummaryActiveCounts(
                prev.statusSummary,
                previousSnapshot.sourcePortal,
                -optimisticActiveDelta,
              )
            : prev.statusSummary;

        if (curationGenerationRef.current !== patchGeneration) {
          return {
            ...prev,
            statusSummary: revertedStatusSummary,
          };
        }

        const shouldShow = matchesCurationFilter(
          previousSnapshot,
          jobsFilterRef.current.status,
          jobsFilterRef.current.featured,
        );
        const exists = prev.curationJobs.items.some((item) => item.id === job.id);
        let nextItems: SerializedAdminJobCurationItem[];

        if (exists) {
          nextItems = shouldShow
            ? prev.curationJobs.items.map((item) => (item.id === job.id ? previousSnapshot : item))
            : prev.curationJobs.items.filter((item) => item.id !== job.id);
        } else if (shouldShow) {
          nextItems = [...prev.curationJobs.items];
          const insertAt =
            previousIndex >= 0 && previousIndex <= nextItems.length
              ? previousIndex
              : nextItems.length;
          nextItems.splice(insertAt, 0, previousSnapshot);
        } else {
          nextItems = prev.curationJobs.items;
        }

        return {
          ...prev,
          statusSummary: revertedStatusSummary,
          curationJobs: {
            ...prev.curationJobs,
            items: nextItems,
          },
        };
      });
      setCurationError(
        err instanceof Error
          ? err.message
          : "Gagal memperbarui kurasi lowongan. Perubahan dikembalikan.",
      );
    } finally {
      setPendingJobIds((prev) => {
        const next = { ...prev };
        delete next[job.id];
        return next;
      });
    }
  }

  async function handleLoadMoreFeedback() {
    if (isLoadingMoreFeedback || !feedbackList.hasNextPage || !feedbackList.nextCursor) {
      return;
    }

    setIsLoadingMoreFeedback(true);
    setFeedbackError(null);

    try {
      const res = await fetch(
        `/api/admin/feedback?cursor=${encodeURIComponent(feedbackList.nextCursor)}`,
        {
          method: "GET",
          cache: "no-store",
        },
      );
      const payload: unknown = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(extractErrorMessage(payload, "Gagal memuat masukan berikutnya."));
      }

      const envelope = payload as ApiSuccessPayload<AdminPaginatedFeedbackData>;
      if (!envelope?.data) {
        throw new Error("Format respons masukan tidak valid.");
      }

      const nextData = envelope.data;
      setFeedbackList((prev) => {
        const existingIds = new Set(prev.items.map((item) => item.id));
        const appended = nextData.items.filter((item) => !existingIds.has(item.id));
        return {
          summary: nextData.summary,
          items: [...prev.items, ...appended],
          nextCursor: nextData.nextCursor,
          hasNextPage: nextData.hasNextPage,
        };
      });
      setDashboard((prev) => ({
        ...prev,
        feedbackSummary: nextData.summary,
      }));
    } catch (err) {
      setFeedbackRetryMode("more");
      setFeedbackError(err instanceof Error ? err.message : "Gagal memuat masukan berikutnya.");
    } finally {
      setIsLoadingMoreFeedback(false);
    }
  }

  async function handleDeleteFeedback(feedbackId: string) {
    if (deletingFeedbackId) {
      return;
    }
    setDeletingFeedbackId(feedbackId);
    setFeedbackError(null);
    try {
      const res = await fetch(`/api/admin/feedback/${encodeURIComponent(feedbackId)}`, {
        method: "DELETE",
      });
      const payload: unknown = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(extractErrorMessage(payload, "Gagal menghapus masukan."));
      }
      setConfirmDeleteFeedbackId(null);
      await handleRefreshFeedbackFirstPage();
    } catch (err) {
      setFeedbackError(err instanceof Error ? err.message : "Gagal menghapus masukan.");
    } finally {
      setDeletingFeedbackId(null);
    }
  }

  const statusSummary: PortalStatusSummaryDto = dashboard.statusSummary;
  const feedbackSummary: AdminFeedbackSummaryDto =
    feedbackList.summary ?? dashboard.feedbackSummary;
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
              <Chip variant="teal">Panel Kurasi Internal</Chip>
              <h1 className="mt-3 text-2xl font-extrabold tracking-tight text-[#111827] sm:text-3xl">
                Admin Kurasi &amp; Sinkronisasi
              </h1>
              <p className="mt-2 text-sm leading-relaxed text-[#5B6779]">
                Pantau kesehatan 6 portal lowongan, picu sinkronisasi manual, kurasi lowongan
                unggulan maupun arsip, dan unduh hasil masukan pameran.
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
            <p className="mt-1 text-xs text-[#CCFBF1]">Tersebar di 6 portal karier Indonesia</p>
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

        {/* 6-Portal Health Overview Grid */}
        <section aria-label="Kesehatan 6 portal lowongan">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-bold text-[#111827] sm:text-lg">
              Ringkasan Kesehatan 6 Portal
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

        {/* Tab Navigation */}
        <section className="rounded-[14px] border border-[#E5E7EB] bg-white shadow-card">
          <div className="border-b border-[#E5E7EB] px-4 py-3 sm:px-6">
            <div
              role="tablist"
              aria-label="Bagian administrasi LamarIn"
              className="flex flex-wrap gap-2"
            >
              <button
                type="button"
                role="tab"
                id="tab-runs"
                aria-selected={activeTab === "runs"}
                aria-controls="panel-runs"
                onClick={() => setActiveTab("runs")}
                className={cn(
                  "inline-flex min-h-[44px] cursor-pointer items-center gap-2 rounded-lg px-4 text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F766E]",
                  activeTab === "runs"
                    ? "bg-[#0F766E] text-white"
                    : "bg-[#F1F5F9] text-[#334155] hover:bg-[#E2E8F0]",
                )}
              >
                <Activity className="h-4 w-4" aria-hidden="true" />
                <span>Riwayat Sinkronisasi</span>
              </button>

              <button
                type="button"
                role="tab"
                id="tab-curation"
                aria-selected={activeTab === "curation"}
                aria-controls="panel-curation"
                onClick={() => setActiveTab("curation")}
                className={cn(
                  "inline-flex min-h-[44px] cursor-pointer items-center gap-2 rounded-lg px-4 text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F766E]",
                  activeTab === "curation"
                    ? "bg-[#0F766E] text-white"
                    : "bg-[#F1F5F9] text-[#334155] hover:bg-[#E2E8F0]",
                )}
              >
                <Sparkles className="h-4 w-4" aria-hidden="true" />
                <span>Kurasi Lowongan</span>
              </button>

              <button
                type="button"
                role="tab"
                id="tab-feedback"
                aria-selected={activeTab === "feedback"}
                aria-controls="panel-feedback"
                onClick={() => setActiveTab("feedback")}
                className={cn(
                  "inline-flex min-h-[44px] cursor-pointer items-center gap-2 rounded-lg px-4 text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F766E]",
                  activeTab === "feedback"
                    ? "bg-[#0F766E] text-white"
                    : "bg-[#F1F5F9] text-[#334155] hover:bg-[#E2E8F0]",
                )}
              >
                <MessageSquareText className="h-4 w-4" aria-hidden="true" />
                <span>Masukan Pameran</span>
                <span
                  className={cn(
                    "tnum-strict rounded-full px-2 py-0.5 text-xs font-bold",
                    activeTab === "feedback" ? "bg-white/20 text-white" : "bg-white text-[#111827]",
                  )}
                >
                  {feedbackSummary.totalCount}
                </span>
              </button>
            </div>
          </div>

          {/* TAB 1: RIWAYAT SINKRONISASI */}
          {activeTab === "runs" ? (
            <div id="panel-runs" role="tabpanel" aria-labelledby="tab-runs" className="p-4 sm:p-6">
              <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
                <div>
                  <h2 className="text-base font-bold text-[#111827]">
                    Riwayat Proses Sinkronisasi
                  </h2>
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
                <div
                  role="status"
                  aria-label="Memuat riwayat sinkronisasi"
                  className="mt-5 space-y-3"
                >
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
                              <p className="truncate text-sm font-bold text-[#111827]">
                                {portalName}
                              </p>
                              <p className="mt-0.5 text-xs text-[#5B6779]">
                                {run.triggeredBy === "manual" ? "Manual" : "Otomatis"} · {relAge}
                              </p>
                              {wibTime ? (
                                <p className="text-[11px] text-[#5B6779]">{wibTime}</p>
                              ) : null}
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
            </div>
          ) : null}

          {/* TAB 2: KURASI LOWONGAN */}
          {activeTab === "curation" ? (
            <div
              id="panel-curation"
              role="tabpanel"
              aria-labelledby="tab-curation"
              className="p-4 sm:p-6"
            >
              <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#99F6E4] bg-[#F0FDFA] px-4 py-3 text-xs text-[#115E59]">
                <span>
                  Butuh tambah lowongan manual/partner, edit deskripsi &amp; gaji lengkap, aksi
                  massal, atau re-index vektor AI?
                </span>
                <Link
                  href="/admin/jobs"
                  className={buttonVariants({
                    variant: "primary",
                    size: "sm",
                    className: "min-h-[36px]",
                  })}
                >
                  <span>Buka Kelola Loker Lengkap</span>
                  <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                </Link>
              </div>

              <form
                onSubmit={handleJobSearchFormSubmit}
                className="flex flex-col gap-3 lg:flex-row lg:items-center"
              >
                <div className="relative min-w-0 flex-1">
                  <Search
                    className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[#94A3B8]"
                    aria-hidden="true"
                  />
                  <label htmlFor="curation-search-q" className="sr-only">
                    Cari lowongan berdasarkan judul atau perusahaan
                  </label>
                  <input
                    id="curation-search-q"
                    type="search"
                    value={jobSearchInput}
                    onChange={(event) => setJobSearchInput(event.target.value)}
                    placeholder="Cari judul lowongan atau nama perusahaan..."
                    className="min-h-[44px] w-full rounded-lg border border-[#CBD5E1] bg-white pr-3 pl-10 text-sm text-[#111827] placeholder:text-[#94A3B8] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F766E]"
                  />
                </div>

                <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
                  <label htmlFor="curation-portal-filter" className="sr-only">
                    Filter portal lowongan
                  </label>
                  <select
                    id="curation-portal-filter"
                    value={jobsPortalFilter}
                    onChange={(event) => {
                      const value = event.target.value as AdminPortalFilter;
                      if (ADMIN_PORTAL_VALUES.includes(value)) {
                        void handleJobsFilterSubmit(
                          jobSearchInput,
                          value,
                          jobsStatusFilter,
                          jobsFeaturedFilter,
                        );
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

                  <label htmlFor="curation-status-filter" className="sr-only">
                    Filter status lowongan
                  </label>
                  <select
                    id="curation-status-filter"
                    value={jobsStatusFilter}
                    onChange={(event) => {
                      const value = event.target.value as AdminJobStatusFilter;
                      if (ADMIN_JOB_STATUS_FILTER_VALUES.includes(value)) {
                        void handleJobsFilterSubmit(
                          jobSearchInput,
                          jobsPortalFilter,
                          value,
                          jobsFeaturedFilter,
                        );
                      }
                    }}
                    className="min-h-[44px] w-full rounded-lg border border-[#CBD5E1] bg-white px-3 text-sm text-[#111827] sm:w-40"
                  >
                    {JOB_STATUS_SELECT_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>

                  <label htmlFor="curation-featured-filter" className="sr-only">
                    Filter sorotan unggulan lowongan
                  </label>
                  <select
                    id="curation-featured-filter"
                    value={jobsFeaturedFilter}
                    onChange={(event) => {
                      const value = event.target.value as AdminFeaturedFilter;
                      if (ADMIN_FEATURED_FILTER_VALUES.includes(value)) {
                        void handleJobsFilterSubmit(
                          jobSearchInput,
                          jobsPortalFilter,
                          jobsStatusFilter,
                          value,
                        );
                      }
                    }}
                    className="min-h-[44px] w-full rounded-lg border border-[#CBD5E1] bg-white px-3 text-sm text-[#111827] sm:w-36"
                  >
                    {JOB_FEATURED_SELECT_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>

                  <Button
                    type="submit"
                    variant="primary"
                    size="md"
                    disabled={isLoadingJobs}
                    className="min-h-[44px] w-full sm:w-auto"
                  >
                    {isLoadingJobs ? "Mencari..." : "Cari"}
                  </Button>
                </div>
              </form>

              {curationNotice ? (
                <div
                  role="status"
                  className="mt-4 flex items-center justify-between gap-3 rounded-xl border border-[#99F6E4] bg-[#F0FDFA] px-4 py-3 text-sm text-[#115E59]"
                >
                  <div className="flex items-center gap-2">
                    <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>{curationNotice}</span>
                  </div>
                </div>
              ) : null}

              {curationError ? (
                <div
                  role="alert"
                  className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#FECDD3] bg-[#FFF1F2] px-4 py-3 text-sm text-[#BE123C]"
                >
                  <div className="flex items-center gap-2">
                    <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>{curationError}</span>
                  </div>
                  <Button
                    variant="danger"
                    size="sm"
                    onClick={() =>
                      void handleJobsFilterSubmit(
                        appliedJobSearch,
                        jobsPortalFilter,
                        jobsStatusFilter,
                        jobsFeaturedFilter,
                      )
                    }
                    className="min-h-[44px] shrink-0"
                  >
                    <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Coba Lagi</span>
                  </Button>
                </div>
              ) : null}

              {isLoadingJobs ? (
                <div
                  role="status"
                  aria-label="Memuat lowongan untuk kurasi"
                  className="mt-5 space-y-3"
                >
                  <div className="h-20 animate-pulse rounded-xl bg-[#F1F5F9]" />
                  <div className="h-20 animate-pulse rounded-xl bg-[#F1F5F9]" />
                  <div className="h-20 animate-pulse rounded-xl bg-[#F1F5F9]" />
                </div>
              ) : dashboard.curationJobs.items.length === 0 ? (
                <div className="mt-5 rounded-xl border border-dashed border-[#CBD5E1] bg-[#F9FAFB] px-5 py-10 text-center text-sm text-[#5B6779]">
                  Tidak ada lowongan yang cocok dengan filter kurasi saat ini.
                </div>
              ) : (
                <>
                  <div className="mt-5 divide-y divide-[#E5E7EB] rounded-xl border border-[#E5E7EB]">
                    {dashboard.curationJobs.items.map((job) => {
                      const isPending = Boolean(pendingJobIds[job.id]);
                      const isArchived = job.status === "archived";
                      const clusterLabel =
                        CLUSTER_META[job.categoryCluster]?.label ?? job.categoryCluster;
                      const portalLabel = getPortalDisplayLabel(job.sourcePortal);
                      const seenRelative = formatRelativeAgeId(job.lastSeenAt, nowMs);

                      return (
                        <article
                          key={job.id}
                          className="flex flex-col justify-between gap-4 bg-white p-4 first:rounded-t-xl last:rounded-b-xl md:flex-row md:items-center"
                        >
                          <div className="flex min-w-0 items-start gap-3">
                            <Monogram name={job.companyName} size="sm" />
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <Link
                                  href={`/jobs/${job.id}`}
                                  className="min-w-0 truncate text-sm font-bold text-[#111827] hover:text-[#0F766E] hover:underline"
                                >
                                  {job.title}
                                </Link>
                                {job.isFeatured ? <Chip variant="amber">Unggulan</Chip> : null}
                                <Chip variant={isArchived ? "neutral" : "match"}>
                                  {isArchived ? "Diarsipkan" : "Aktif"}
                                </Chip>
                              </div>

                              <p className="mt-1 truncate text-xs font-medium text-[#334155]">
                                {job.companyName} · {portalLabel} · {clusterLabel}
                              </p>
                              <p className="mt-0.5 text-xs text-[#5B6779]">
                                Diperbarui {seenRelative}
                              </p>
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-2 md:shrink-0">
                            <Button
                              variant={job.isFeatured ? "soft" : "secondary"}
                              size="md"
                              aria-pressed={job.isFeatured}
                              disabled={isPending}
                              onClick={() =>
                                void handleOptimisticJobPatch(job, {
                                  isFeatured: !job.isFeatured,
                                })
                              }
                              className="min-h-[44px] flex-1 sm:flex-none"
                            >
                              <Star
                                className={cn(
                                  "h-4 w-4",
                                  job.isFeatured
                                    ? "fill-[#0F766E] text-[#0F766E]"
                                    : "text-[#64748B]",
                                )}
                                aria-hidden="true"
                              />
                              <span>{job.isFeatured ? "Unggulan Aktif" : "Unggulan"}</span>
                            </Button>

                            <Button
                              variant={isArchived ? "secondary" : "danger"}
                              size="md"
                              aria-pressed={isArchived}
                              disabled={isPending}
                              onClick={() =>
                                void handleOptimisticJobPatch(job, {
                                  status: isArchived ? "active" : "archived",
                                })
                              }
                              className="min-h-[44px] flex-1 sm:flex-none"
                            >
                              <Archive className="h-4 w-4" aria-hidden="true" />
                              <span>{isArchived ? "Aktifkan" : "Arsip"}</span>
                            </Button>
                          </div>
                        </article>
                      );
                    })}
                  </div>

                  {dashboard.curationJobs.hasNextPage && dashboard.curationJobs.nextCursor ? (
                    <div className="mt-5 flex justify-center">
                      <Button
                        variant="secondary"
                        size="md"
                        onClick={() => void handleLoadMoreJobs()}
                        disabled={isLoadingMoreJobs}
                        className="min-h-[44px] w-full sm:w-auto"
                      >
                        {isLoadingMoreJobs ? (
                          <>
                            <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />
                            <span>Memuat Lowongan...</span>
                          </>
                        ) : (
                          <span>Muat Lebih Banyak</span>
                        )}
                      </Button>
                    </div>
                  ) : null}
                </>
              )}
            </div>
          ) : null}

          {/* TAB 3: MASUKAN PAMERAN */}
          {activeTab === "feedback" ? (
            <div
              id="panel-feedback"
              role="tabpanel"
              aria-labelledby="tab-feedback"
              className="space-y-6 p-4 sm:p-6"
            >
              <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
                <div>
                  <h2 className="text-base font-bold text-[#111827]">
                    Ringkasan &amp; Ekspor Masukan Pameran
                  </h2>
                  <p className="mt-0.5 text-xs text-[#5B6779]">
                    Skor penilaian pengunjung pameran beserta ekspor CSV aman untuk spreadsheet.
                  </p>
                </div>

                <a
                  href="/api/admin/feedback?format=csv"
                  download="lamarin-feedback.csv"
                  className={buttonVariants({
                    variant: "primary",
                    size: "md",
                    className: "min-h-[44px] w-full sm:w-auto",
                  })}
                >
                  <Download className="h-4 w-4" aria-hidden="true" />
                  <span>Unduh CSV</span>
                </a>
              </div>

              {/* KPI Averages */}
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4">
                <div className="rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] p-4">
                  <p className="text-xs font-semibold text-[#5B6779]">Usability</p>
                  <p className="mt-1.5 flex items-baseline gap-1">
                    <span className="tnum-strict text-2xl font-extrabold text-[#0F766E]">
                      {feedbackSummary.avgUsability.toFixed(1)}
                    </span>
                    <span className="text-xs font-medium text-[#5B6779]">/ 5</span>
                  </p>
                </div>

                <div className="rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] p-4">
                  <p className="text-xs font-semibold text-[#5B6779]">UI/UX</p>
                  <p className="mt-1.5 flex items-baseline gap-1">
                    <span className="tnum-strict text-2xl font-extrabold text-[#0F766E]">
                      {feedbackSummary.avgUi.toFixed(1)}
                    </span>
                    <span className="text-xs font-medium text-[#5B6779]">/ 5</span>
                  </p>
                </div>

                <div className="rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] p-4">
                  <p className="text-xs font-semibold text-[#5B6779]">Business Value</p>
                  <p className="mt-1.5 flex items-baseline gap-1">
                    <span className="tnum-strict text-2xl font-extrabold text-[#0F766E]">
                      {feedbackSummary.avgBusinessValue.toFixed(1)}
                    </span>
                    <span className="text-xs font-medium text-[#5B6779]">/ 5</span>
                  </p>
                </div>

                <div className="rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] p-4">
                  <p className="text-xs font-semibold text-[#5B6779]">Total Responden</p>
                  <p className="mt-1.5">
                    <span className="tnum-strict text-2xl font-extrabold text-[#111827]">
                      {feedbackSummary.totalCount}
                    </span>
                  </p>
                </div>
              </div>

              {/* Role Breakdown */}
              {feedbackSummary.roleBreakdown.length > 0 ? (
                <div>
                  <h3 className="text-sm font-bold text-[#111827]">Sebaran Peran Pengunjung</h3>
                  <div className="mt-2.5 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    {feedbackSummary.roleBreakdown.map((roleStat) => (
                      <div
                        key={roleStat.role}
                        className="rounded-xl border border-[#E5E7EB] bg-white p-4"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate text-sm font-bold text-[#111827]">
                            {roleStat.role}
                          </span>
                          <Chip variant="teal">
                            <span className="tnum-strict font-bold">{roleStat.count}</span>
                            <span>responden</span>
                          </Chip>
                        </div>
                        <div className="mt-3 grid grid-cols-3 gap-2 text-xs">
                          <div>
                            <span className="block text-[#5B6779]">Usability</span>
                            <span className="tnum-strict font-bold text-[#111827]">
                              {roleStat.avgUsability.toFixed(1)}
                            </span>
                          </div>
                          <div>
                            <span className="block text-[#5B6779]">UI/UX</span>
                            <span className="tnum-strict font-bold text-[#111827]">
                              {roleStat.avgUi.toFixed(1)}
                            </span>
                          </div>
                          <div>
                            <span className="block text-[#5B6779]">Value</span>
                            <span className="tnum-strict font-bold text-[#111827]">
                              {roleStat.avgBusinessValue.toFixed(1)}
                            </span>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ) : null}

              {feedbackError ? (
                <div
                  role="alert"
                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#FECDD3] bg-[#FFF1F2] px-4 py-3 text-sm text-[#BE123C]"
                >
                  <div className="flex items-center gap-2">
                    <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>{feedbackError}</span>
                  </div>
                  <Button
                    variant="danger"
                    size="sm"
                    onClick={() =>
                      void (feedbackRetryMode === "more"
                        ? handleLoadMoreFeedback()
                        : handleRefreshFeedbackFirstPage())
                    }
                    className="min-h-[44px] shrink-0"
                  >
                    <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Coba Lagi</span>
                  </Button>
                </div>
              ) : null}

              {/* Feedback List */}
              <div>
                <h3 className="text-sm font-bold text-[#111827]">Daftar Masukan Masuk</h3>

                {feedbackList.items.length === 0 ? (
                  <div className="mt-3 rounded-xl border border-dashed border-[#CBD5E1] bg-[#F9FAFB] px-5 py-10 text-center text-sm text-[#5B6779]">
                    Belum ada masukan pengunjung pameran yang tercatat.
                  </div>
                ) : (
                  <>
                    <div className="mt-3 space-y-3">
                      {feedbackList.items.map((item) => {
                        const age = formatRelativeAgeId(item.createdAt, nowMs);
                        const wib = formatWibDateTime(item.createdAt);

                        return (
                          <article
                            key={item.id}
                            className="rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] p-4"
                          >
                            <div className="flex flex-wrap items-start justify-between gap-2">
                              <div className="flex min-w-0 items-center gap-2.5">
                                <Monogram name={item.visitorName} size="sm" />
                                <div className="min-w-0">
                                  <p className="truncate text-sm font-bold text-[#111827]">
                                    {item.visitorName}
                                  </p>
                                  <p className="text-xs text-[#5B6779]">
                                    {age}
                                    {wib ? ` · ${wib}` : ""}
                                  </p>
                                </div>
                              </div>
                              <div className="flex flex-wrap items-center gap-2">
                                <Chip variant="neutral">{item.visitorRole}</Chip>
                                {confirmDeleteFeedbackId === item.id ? (
                                  <>
                                    <Button
                                      type="button"
                                      variant="secondary"
                                      size="sm"
                                      disabled={deletingFeedbackId === item.id}
                                      onClick={() => setConfirmDeleteFeedbackId(null)}
                                      className="min-h-[34px]"
                                    >
                                      Batal
                                    </Button>
                                    <Button
                                      type="button"
                                      variant="danger"
                                      size="sm"
                                      disabled={deletingFeedbackId === item.id}
                                      onClick={() => void handleDeleteFeedback(item.id)}
                                      className="min-h-[34px]"
                                    >
                                      {deletingFeedbackId === item.id ? "Menghapus..." : "Hapus"}
                                    </Button>
                                  </>
                                ) : (
                                  <button
                                    type="button"
                                    title="Hapus masukan"
                                    aria-label={`Hapus masukan dari ${item.visitorName}`}
                                    onClick={() => setConfirmDeleteFeedbackId(item.id)}
                                    className="inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg border border-[#FECDD3] bg-[#FFF1F2] text-[#BE123C] hover:bg-[#FFE4E6]"
                                  >
                                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                                  </button>
                                )}
                              </div>
                            </div>

                            <div className="mt-3 flex flex-wrap gap-2">
                              <Chip variant="teal">
                                <span>Usability</span>
                                <span className="tnum-strict font-bold">
                                  {item.ratingUsability}
                                </span>
                              </Chip>
                              <Chip variant="teal">
                                <span>UI/UX</span>
                                <span className="tnum-strict font-bold">{item.ratingUi}</span>
                              </Chip>
                              <Chip variant="teal">
                                <span>Business Value</span>
                                <span className="tnum-strict font-bold">
                                  {item.ratingBusinessValue}
                                </span>
                              </Chip>
                            </div>

                            {item.comment ? (
                              <p className="mt-3 break-words rounded-lg border border-[#E5E7EB] bg-white px-3.5 py-2.5 text-sm leading-relaxed text-[#334155]">
                                {item.comment}
                              </p>
                            ) : null}
                          </article>
                        );
                      })}
                    </div>

                    {feedbackList.hasNextPage && feedbackList.nextCursor ? (
                      <div className="mt-5 flex justify-center">
                        <Button
                          variant="secondary"
                          size="md"
                          onClick={() => void handleLoadMoreFeedback()}
                          disabled={isLoadingMoreFeedback}
                          className="min-h-[44px] w-full sm:w-auto"
                        >
                          {isLoadingMoreFeedback ? (
                            <>
                              <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />
                              <span>Memuat Masukan...</span>
                            </>
                          ) : (
                            <span>Muat Lebih Banyak</span>
                          )}
                        </Button>
                      </div>
                    ) : null}
                  </>
                )}
              </div>
            </div>
          ) : null}
        </section>
      </div>
    </div>
  );
}
