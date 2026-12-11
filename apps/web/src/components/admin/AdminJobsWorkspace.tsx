"use client";

import type { AdminJobsManageSummaryDto } from "@lamarin/db";
import {
  AlertCircle,
  Archive,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Cpu,
  Download,
  Eye,
  LoaderCircle,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Sparkles,
  Star,
  Trash2,
} from "lucide-react";
import { type SyntheticEvent, useEffect, useRef, useState } from "react";
import { AdminJobDetailDrawer } from "@/components/admin/AdminJobDetailDrawer";
import { AdminJobFormModal } from "@/components/admin/AdminJobFormModal";
import { AdminSubnav } from "@/components/admin/AdminSubnav";
import { Button, buttonVariants } from "@/components/ui/Button";
import { Chip } from "@/components/ui/Chip";
import { cn } from "@/components/ui/cn";
import { Monogram } from "@/components/ui/Monogram";
import {
  ADMIN_JOB_PORTAL_VALUES,
  type SerializedAdminJobFullDetail,
  type SerializedAdminJobManageItem,
} from "@/lib/admin/types";
import {
  CATEGORY_CLUSTERS,
  CLUSTER_META,
  EMPLOYMENT_TYPE_LABELS,
  EMPLOYMENT_TYPES,
  EXPERIENCE_LEVEL_SHORT_LABELS,
  EXPERIENCE_LEVELS,
  formatCatalogSalaryDisplay,
  formatRelativeAgeId,
  getPortalDisplayLabel,
  WORK_MODE_LABELS,
  WORK_MODES,
} from "@/lib/catalog/format";

export interface AdminJobsInitialData {
  summary: AdminJobsManageSummaryDto;
  items: SerializedAdminJobManageItem[];
  totalCount: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export interface AdminJobsFilterState {
  q: string;
  portal: string;
  cluster: string;
  workMode: string;
  employmentType: string;
  experienceLevel: string;
  status: string;
  isFeatured: string;
  vectorStatus: string;
  sort: string;
  page: number;
}

export interface AdminJobsWorkspaceProps {
  initialData: AdminJobsInitialData;
  initialNowMs: number;
  initialFilters?: Partial<AdminJobsFilterState>;
  initialLoadError?: boolean;
}

type JobsFilterState = AdminJobsFilterState;

const DEFAULT_FILTERS: JobsFilterState = {
  q: "",
  portal: "all",
  cluster: "all",
  workMode: "all",
  employmentType: "all",
  experienceLevel: "all",
  status: "all",
  isFeatured: "all",
  vectorStatus: "all",
  sort: "last_seen_desc",
  page: 1,
};

function buildJobsQueryString(filters: JobsFilterState, includePagination: boolean): string {
  const params = new URLSearchParams();
  const trimmedQ = filters.q.trim();
  if (trimmedQ.length > 0) {
    params.set("q", trimmedQ);
  }
  if (filters.portal !== "all") {
    params.set("portal", filters.portal);
  }
  if (filters.cluster !== "all") {
    params.set("cluster", filters.cluster);
  }
  if (filters.workMode !== "all") {
    params.set("workMode", filters.workMode);
  }
  if (filters.employmentType !== "all") {
    params.set("employmentType", filters.employmentType);
  }
  if (filters.experienceLevel !== "all") {
    params.set("experienceLevel", filters.experienceLevel);
  }
  if (filters.status !== "all") {
    params.set("status", filters.status);
  }
  if (filters.isFeatured !== "all") {
    params.set("isFeatured", filters.isFeatured);
  }
  if (filters.vectorStatus !== "all") {
    params.set("vectorStatus", filters.vectorStatus);
  }
  if (filters.sort !== "last_seen_desc") {
    params.set("sort", filters.sort);
  }
  if (includePagination) {
    params.set("page", String(filters.page));
    params.set("limit", "25");
  }
  return params.toString();
}

export function AdminJobsWorkspace({
  initialData,
  initialNowMs,
  initialFilters,
  initialLoadError = false,
}: AdminJobsWorkspaceProps) {
  const [data, setData] = useState<AdminJobsInitialData>(initialData);
  const [filters, setFilters] = useState<JobsFilterState>(() => ({
    ...DEFAULT_FILTERS,
    ...initialFilters,
  }));
  const [searchInput, setSearchInput] = useState(() => initialFilters?.q ?? "");
  const [nowMs, setNowMs] = useState(initialNowMs);
  const [isLoading, setIsLoading] = useState(false);
  const [isReembeddingBatch, setIsReembeddingBatch] = useState(false);
  const [pendingRowIds, setPendingRowIds] = useState<Record<string, boolean>>({});
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [bulkActionBusy, setBulkActionBusy] = useState(false);
  const [confirmBulkDelete, setConfirmBulkDelete] = useState(false);
  const [confirmRowDeleteId, setConfirmRowDeleteId] = useState<string | null>(null);

  const [inspectJobId, setInspectJobId] = useState<string | null>(null);
  const [modalState, setModalState] = useState<{
    mode: "create" | "edit";
    initialJob?: SerializedAdminJobFullDetail | null;
  } | null>(null);
  const [loadingEditId, setLoadingEditId] = useState<string | null>(null);

  const [notice, setNotice] = useState<{
    tone: "match" | "amber" | "danger";
    message: string;
  } | null>(
    initialLoadError
      ? {
          tone: "danger",
          message: "Sebagian data katalog lowongan gagal dimuat. Coba muat ulang.",
        }
      : null,
  );

  const abortRef = useRef<AbortController | null>(null);
  const reqSeqRef = useRef(0);
  const filtersRef = useRef<JobsFilterState>({
    ...DEFAULT_FILTERS,
    ...initialFilters,
  });

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  async function fetchJobs(
    nextFilters: JobsFilterState,
    options: { preserveNotice?: boolean; refreshSummary?: boolean } = {},
  ) {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const seq = ++reqSeqRef.current;

    filtersRef.current = nextFilters;
    setFilters(nextFilters);
    if (typeof window !== "undefined") {
      const urlParams = new URLSearchParams(buildJobsQueryString(nextFilters, false));
      if (nextFilters.page > 1) {
        urlParams.set("page", String(nextFilters.page));
      }
      const urlQs = urlParams.toString();
      const nextUrl = urlQs ? `${window.location.pathname}?${urlQs}` : window.location.pathname;
      window.history.replaceState(null, "", nextUrl);
    }

    setIsLoading(true);
    setConfirmBulkDelete(false);
    setConfirmRowDeleteId(null);
    if (!options.preserveNotice) {
      setNotice(null);
    }

    try {
      const qs = buildJobsQueryString(nextFilters, true);
      const summaryParam = options.refreshSummary === false ? "&includeSummary=0" : "";
      const res = await fetch(`/api/admin/jobs?${qs}${summaryParam}`, {
        method: "GET",
        cache: "no-store",
        signal: controller.signal,
      });
      const json = (await res.json().catch(() => null)) as {
        data?: Omit<AdminJobsInitialData, "summary"> & {
          summary?: AdminJobsInitialData["summary"];
        };
        error?: { message?: string };
      } | null;

      if (!res.ok || !json?.data) {
        throw new Error(json?.error?.message ?? "Gagal memuat daftar lowongan admin.");
      }

      if (seq === reqSeqRef.current) {
        const nextPayload = json.data;
        setData((prev) => ({
          ...nextPayload,
          summary: nextPayload.summary ?? prev.summary,
        }));
        setSelectedIds(new Set());
        setNowMs(Date.now());
      }
    } catch (err) {
      if (err instanceof Error && err.name === "AbortError") {
        return;
      }
      if (seq === reqSeqRef.current) {
        setNotice({
          tone: "danger",
          message: err instanceof Error ? err.message : "Gagal memuat daftar lowongan.",
        });
      }
    } finally {
      if (seq === reqSeqRef.current) {
        setIsLoading(false);
      }
    }
  }

  function handleSearchSubmit(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    void fetchJobs(
      { ...filtersRef.current, q: searchInput.trim(), page: 1 },
      { refreshSummary: false },
    );
  }

  function handleFilterChange(patch: Partial<JobsFilterState>) {
    const nextFilters = { ...filtersRef.current, ...patch, page: 1 };
    void fetchJobs(nextFilters, { refreshSummary: false });
  }

  function handleResetFilters() {
    setSearchInput("");
    void fetchJobs(DEFAULT_FILTERS, { refreshSummary: false });
  }

  function toggleRowSelection(jobId: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(jobId)) {
        next.delete(jobId);
      } else {
        next.add(jobId);
      }
      return next;
    });
  }

  function toggleSelectAllPage() {
    const pageIds = data.items.map((item) => item.id);
    const allSelected = pageIds.length > 0 && pageIds.every((id) => selectedIds.has(id));
    setSelectedIds(allSelected ? new Set() : new Set(pageIds));
  }

  async function handleQuickRowPatch(
    job: SerializedAdminJobManageItem,
    patch: { isFeatured?: boolean; status?: "active" | "archived" },
  ) {
    if (pendingRowIds[job.id]) {
      return;
    }
    setPendingRowIds((prev) => ({ ...prev, [job.id]: true }));
    setNotice(null);

    try {
      const res = await fetch(`/api/admin/jobs/${encodeURIComponent(job.id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch),
      });
      const json = (await res.json().catch(() => null)) as {
        data?: { isFeatured?: boolean; status?: SerializedAdminJobManageItem["status"] };
        error?: { message?: string };
      } | null;

      if (!res.ok || !json?.data) {
        throw new Error(json?.error?.message ?? "Gagal memperbarui status lowongan.");
      }

      setNotice({
        tone: "match",
        message:
          patch.isFeatured !== undefined
            ? json.data.isFeatured
              ? `"${job.title}" ditandai sebagai Unggulan.`
              : `Label Unggulan dicabut dari "${job.title}".`
            : json.data.status === "active"
              ? `"${job.title}" diaktifkan kembali.`
              : `"${job.title}" dipindahkan ke arsip.`,
      });

      await fetchJobs(filtersRef.current, { preserveNotice: true });
    } catch (err) {
      setNotice({
        tone: "danger",
        message: err instanceof Error ? err.message : "Gagal memperbarui lowongan.",
      });
    } finally {
      setPendingRowIds((prev) => {
        const next = { ...prev };
        delete next[job.id];
        return next;
      });
    }
  }

  async function handleDeleteSingleRow(job: SerializedAdminJobManageItem) {
    if (pendingRowIds[job.id]) {
      return;
    }
    setPendingRowIds((prev) => ({ ...prev, [job.id]: true }));
    setNotice(null);

    try {
      const res = await fetch(`/api/admin/jobs/${encodeURIComponent(job.id)}`, {
        method: "DELETE",
      });
      const json = (await res.json().catch(() => null)) as {
        data?: { deletedId?: string };
        error?: { message?: string };
      } | null;

      if (!res.ok || !json?.data?.deletedId) {
        throw new Error(json?.error?.message ?? "Gagal menghapus lowongan.");
      }

      setConfirmRowDeleteId(null);
      setNotice({
        tone: "match",
        message: `Lowongan "${job.title}" dihapus permanen dari katalog.`,
      });
      await fetchJobs(filtersRef.current, { preserveNotice: true });
    } catch (err) {
      setNotice({
        tone: "danger",
        message: err instanceof Error ? err.message : "Gagal menghapus lowongan.",
      });
    } finally {
      setPendingRowIds((prev) => {
        const next = { ...prev };
        delete next[job.id];
        return next;
      });
    }
  }

  async function handleBulkAction(
    action: "archive" | "activate" | "feature" | "unfeature" | "delete",
  ) {
    if (bulkActionBusy || selectedIds.size === 0) {
      return;
    }

    if (action === "delete" && !confirmBulkDelete) {
      setConfirmBulkDelete(true);
      return;
    }

    setBulkActionBusy(true);
    setNotice(null);

    try {
      const res = await fetch("/api/admin/jobs/bulk", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          jobIds: Array.from(selectedIds),
          action,
        }),
      });
      const json = (await res.json().catch(() => null)) as {
        data?: { affectedCount?: number };
        error?: { message?: string };
      } | null;

      if (!res.ok || !json?.data) {
        throw new Error(json?.error?.message ?? "Gagal menjalankan aksi massal.");
      }

      const count = json.data.affectedCount ?? selectedIds.size;
      const actionLabel =
        action === "delete"
          ? `menghapus permanen ${count} lowongan`
          : action === "archive"
            ? `mengarsipkan ${count} lowongan`
            : action === "activate"
              ? `mengaktifkan ${count} lowongan`
              : action === "feature"
                ? `menandai ${count} lowongan sebagai Unggulan`
                : `mencabut label Unggulan dari ${count} lowongan`;

      setNotice({
        tone: "match",
        message: `Berhasil ${actionLabel}.`,
      });
      setConfirmBulkDelete(false);
      await fetchJobs(filtersRef.current, { preserveNotice: true });
    } catch (err) {
      setNotice({
        tone: "danger",
        message: err instanceof Error ? err.message : "Gagal menjalankan aksi massal.",
      });
    } finally {
      setBulkActionBusy(false);
    }
  }

  async function handleOpenEditFromRow(jobId: string) {
    if (loadingEditId) {
      return;
    }
    setLoadingEditId(jobId);
    setNotice(null);
    try {
      const res = await fetch(`/api/admin/jobs/${encodeURIComponent(jobId)}`, {
        method: "GET",
        cache: "no-store",
      });
      const json = (await res.json().catch(() => null)) as {
        data?: SerializedAdminJobFullDetail;
        error?: { message?: string };
      } | null;
      if (!res.ok || !json?.data) {
        throw new Error(json?.error?.message ?? "Gagal memuat detail lowongan untuk diedit.");
      }
      setModalState({ mode: "edit", initialJob: json.data });
    } catch (err) {
      setNotice({
        tone: "danger",
        message: err instanceof Error ? err.message : "Gagal membuka formulir edit.",
      });
    } finally {
      setLoadingEditId(null);
    }
  }

  async function handleReembedMissingBatch() {
    if (isReembeddingBatch) {
      return;
    }
    setIsReembeddingBatch(true);
    setNotice(null);

    try {
      const res = await fetch("/api/admin/jobs/reembed-missing", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ limit: 15 }),
      });
      const json = (await res.json().catch(() => null)) as {
        data?: { processedCount?: number; indexedCount?: number; message?: string };
        error?: { message?: string };
      } | null;

      if (!res.ok || !json?.data) {
        throw new Error(json?.error?.message ?? "Gagal menjalankan batch indeks vektor.");
      }

      setNotice({
        tone: (json.data.indexedCount ?? 0) > 0 ? "match" : "amber",
        message:
          json.data.message ??
          `${json.data.indexedCount ?? 0} lowongan berhasil diindeks vektornya.`,
      });
      await fetchJobs(filtersRef.current, { preserveNotice: true });
    } catch (err) {
      setNotice({
        tone: "danger",
        message: err instanceof Error ? err.message : "Gagal mengindeks vektor lowongan.",
      });
    } finally {
      setIsReembeddingBatch(false);
    }
  }

  const csvQs = buildJobsQueryString(filters, false);
  const csvHref = csvQs ? `/api/admin/jobs?${csvQs}&format=csv` : "/api/admin/jobs?format=csv";
  const allPageSelected =
    data.items.length > 0 && data.items.every((item) => selectedIds.has(item.id));
  const missingVectorCount = Math.max(0, data.summary.activeJobs - data.summary.vectorReadyJobs);

  return (
    <div className="bg-[#F5F7FA] pb-14">
      {/* Header */}
      <section className="border-b border-[#E5E7EB] bg-white">
        <div className="mx-auto w-full max-w-[1640px] px-4 py-5 sm:px-5 lg:px-6">
          <div className="flex flex-col justify-between gap-5 lg:flex-row lg:items-end">
            <div className="max-w-2xl min-w-0">
              <Chip variant="teal">Kelola Katalog Lowongan</Chip>
              <h1 className="mt-3 text-2xl font-extrabold tracking-tight text-[#111827] sm:text-3xl">
                Manajemen Lowongan Lengkap (CRUD &amp; Vektor AI)
              </h1>
              <p className="mt-2 text-sm leading-relaxed text-[#5B6779]">
                Tambah lowongan kurasi atau partner secara manual, edit detail &amp; gaji, lakukan
                aksi massal, kelola vektor embedding AI, serta ekspor CSV terfilter.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <Button
                type="button"
                variant="primary"
                size="md"
                onClick={() => setModalState({ mode: "create" })}
                className="min-h-[44px]"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                <span>Tambah Lowongan</span>
              </Button>

              <Button
                type="button"
                variant="soft"
                size="md"
                disabled={isReembeddingBatch || missingVectorCount === 0}
                onClick={() => void handleReembedMissingBatch()}
                className="min-h-[44px]"
              >
                {isReembeddingBatch ? (
                  <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : (
                  <Sparkles className="h-4 w-4" aria-hidden="true" />
                )}
                <span>
                  Indeks Vektor Kosong{" "}
                  {missingVectorCount > 0 ? (
                    <>
                      (<span className="tnum-strict">{missingVectorCount}</span>)
                    </>
                  ) : null}
                </span>
              </Button>

              <a
                href={csvHref}
                download="lamarin-jobs.csv"
                className={buttonVariants({
                  variant: "secondary",
                  size: "md",
                  className: "min-h-[44px]",
                })}
              >
                <Download className="h-4 w-4" aria-hidden="true" />
                <span>Ekspor CSV</span>
              </a>

              <Button
                type="button"
                variant="secondary"
                size="md"
                disabled={isLoading}
                onClick={() => void fetchJobs(filters)}
                className="min-h-[44px]"
              >
                <RefreshCw
                  className={cn("h-4 w-4", isLoading && "animate-spin")}
                  aria-hidden="true"
                />
                <span>Segarkan</span>
              </Button>
            </div>
          </div>

          <AdminSubnav />

          {notice ? (
            <div
              role={notice.tone === "danger" ? "alert" : "status"}
              aria-live="polite"
              className={cn(
                "mt-5 flex items-start gap-2.5 rounded-xl border px-4 py-3 text-sm font-medium",
                notice.tone === "match" && "border-[#86EFAC] bg-[#DCFCE7] text-[#15803D]",
                notice.tone === "amber" && "border-[#FDE68A] bg-[#FFFBEB] text-[#B45309]",
                notice.tone === "danger" && "border-[#FECDD3] bg-[#FFF1F2] text-[#BE123C]",
              )}
            >
              {notice.tone === "match" ? (
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              ) : (
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              )}
              <span>{notice.message}</span>
            </div>
          ) : null}
        </div>
      </section>

      <div className="mx-auto mt-6 w-full max-w-[1640px] space-y-6 px-4 sm:px-5 lg:px-6">
        {/* KPI Strip */}
        <section
          aria-label="Ringkasan statistik lowongan"
          className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6"
        >
          <div className="bg-midnight-petrol rounded-xl p-4 text-white shadow-proof">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-[#99F6E4]">
              Total Katalog
            </p>
            <p className="tnum-strict mt-1.5 text-2xl font-extrabold">{data.summary.totalJobs}</p>
            <p className="mt-0.5 text-[11px] text-[#CCFBF1]">Semua status &amp; sumber</p>
          </div>

          <div className="rounded-xl border border-[#E5E7EB] bg-white p-4 shadow-card">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-[#5B6779]">
              Aktif Tayang
            </p>
            <p className="tnum-strict mt-1.5 text-2xl font-extrabold text-[#15803D]">
              {data.summary.activeJobs}
            </p>
            <p className="mt-0.5 text-[11px] text-[#5B6779]">Tampil di pencarian publik</p>
          </div>

          <div className="rounded-xl border border-[#E5E7EB] bg-white p-4 shadow-card">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-[#5B6779]">
              Diarsipkan
            </p>
            <p className="tnum-strict mt-1.5 text-2xl font-extrabold text-[#334155]">
              {data.summary.archivedJobs}
            </p>
            <p className="mt-0.5 text-[11px] text-[#5B6779]">Disembunyikan dari publik</p>
          </div>

          <div className="rounded-xl border border-[#E5E7EB] bg-white p-4 shadow-card">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-[#5B6779]">
              Unggulan
            </p>
            <p className="tnum-strict mt-1.5 text-2xl font-extrabold text-[#B45309]">
              {data.summary.featuredJobs}
            </p>
            <p className="mt-0.5 text-[11px] text-[#5B6779]">Diprioritaskan di beranda</p>
          </div>

          <div className="rounded-xl border border-[#E5E7EB] bg-white p-4 shadow-card">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-[#5B6779]">
              Vektor AI Siap
            </p>
            <p className="tnum-strict mt-1.5 text-2xl font-extrabold text-[#0F766E]">
              {data.summary.vectorReadyJobs}
            </p>
            <p className="mt-0.5 text-[11px] text-[#5B6779]">
              <span className="tnum-strict">{missingVectorCount}</span> aktif belum terindeks
            </p>
          </div>

          <div className="rounded-xl border border-[#E5E7EB] bg-white p-4 shadow-card">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-[#5B6779]">
              Kurasi Manual / Partner
            </p>
            <p className="tnum-strict mt-1.5 text-2xl font-extrabold text-[#111827]">
              {data.summary.manualJobs}
            </p>
            <p className="mt-0.5 text-[11px] text-[#5B6779]">Input langsung admin</p>
          </div>
        </section>

        {/* Filter Toolbar */}
        <section className="rounded-[14px] border border-[#E5E7EB] bg-white p-4 shadow-card sm:p-5">
          <form onSubmit={handleSearchSubmit} className="flex flex-col gap-3 lg:flex-row">
            <div className="relative min-w-0 flex-1">
              <Search
                className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[#94A3B8]"
                aria-hidden="true"
              />
              <label htmlFor="admin-jobs-q" className="sr-only">
                Cari lowongan berdasarkan posisi, perusahaan, atau kota
              </label>
              <input
                id="admin-jobs-q"
                name="q"
                type="search"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Cari posisi, perusahaan, atau kota..."
                className="min-h-[44px] w-full rounded-lg border border-[#CBD5E1] bg-white pr-3 pl-10 text-sm text-[#111827] placeholder:text-[#94A3B8] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F766E]"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button type="submit" variant="primary" size="md" className="min-h-[44px]">
                Cari
              </Button>
              <Button
                type="button"
                variant="secondary"
                size="md"
                onClick={handleResetFilters}
                className="min-h-[44px]"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Reset</span>
              </Button>
            </div>
          </form>

          <div className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-5 xl:grid-cols-9">
            <select
              id="admin-jobs-portal"
              name="portal"
              aria-label="Filter portal sumber"
              value={filters.portal}
              onChange={(e) => handleFilterChange({ portal: e.target.value })}
              className="min-h-[40px] rounded-lg border border-[#CBD5E1] bg-white px-2.5 text-xs font-medium text-[#111827]"
            >
              <option value="all">Semua Sumber</option>
              {ADMIN_JOB_PORTAL_VALUES.filter((p) => p !== "all").map((p) => (
                <option key={p} value={p}>
                  {getPortalDisplayLabel(p)}
                </option>
              ))}
            </select>

            <select
              id="admin-jobs-cluster"
              name="cluster"
              aria-label="Filter klaster bidang"
              value={filters.cluster}
              onChange={(e) => handleFilterChange({ cluster: e.target.value })}
              className="min-h-[40px] rounded-lg border border-[#CBD5E1] bg-white px-2.5 text-xs font-medium text-[#111827]"
            >
              <option value="all">Semua Klaster</option>
              {CATEGORY_CLUSTERS.map((c) => (
                <option key={c} value={c}>
                  {CLUSTER_META[c].label}
                </option>
              ))}
            </select>

            <select
              id="admin-jobs-work-mode"
              name="workMode"
              aria-label="Filter mode kerja"
              value={filters.workMode}
              onChange={(e) => handleFilterChange({ workMode: e.target.value })}
              className="min-h-[40px] rounded-lg border border-[#CBD5E1] bg-white px-2.5 text-xs font-medium text-[#111827]"
            >
              <option value="all">Semua Mode</option>
              {WORK_MODES.map((m) => (
                <option key={m} value={m}>
                  {WORK_MODE_LABELS[m]}
                </option>
              ))}
            </select>

            <select
              id="admin-jobs-employment-type"
              name="employmentType"
              aria-label="Filter tipe kerja"
              value={filters.employmentType}
              onChange={(e) => handleFilterChange({ employmentType: e.target.value })}
              className="min-h-[40px] rounded-lg border border-[#CBD5E1] bg-white px-2.5 text-xs font-medium text-[#111827]"
            >
              <option value="all">Semua Tipe</option>
              {EMPLOYMENT_TYPES.map((t) => (
                <option key={t} value={t}>
                  {EMPLOYMENT_TYPE_LABELS[t]}
                </option>
              ))}
            </select>

            <select
              id="admin-jobs-experience-level"
              name="experienceLevel"
              aria-label="Filter level pengalaman"
              value={filters.experienceLevel}
              onChange={(e) => handleFilterChange({ experienceLevel: e.target.value })}
              className="min-h-[40px] rounded-lg border border-[#CBD5E1] bg-white px-2.5 text-xs font-medium text-[#111827]"
            >
              <option value="all">Semua Level</option>
              {EXPERIENCE_LEVELS.map((l) => (
                <option key={l} value={l}>
                  {EXPERIENCE_LEVEL_SHORT_LABELS[l] ?? l}
                </option>
              ))}
            </select>

            <select
              id="admin-jobs-status"
              name="status"
              aria-label="Filter status tayang"
              value={filters.status}
              onChange={(e) => handleFilterChange({ status: e.target.value })}
              className="min-h-[40px] rounded-lg border border-[#CBD5E1] bg-white px-2.5 text-xs font-medium text-[#111827]"
            >
              <option value="all">Semua Status</option>
              <option value="active">Aktif</option>
              <option value="archived">Diarsipkan</option>
            </select>

            <select
              id="admin-jobs-featured"
              name="isFeatured"
              aria-label="Filter status unggulan"
              value={filters.isFeatured}
              onChange={(e) => handleFilterChange({ isFeatured: e.target.value })}
              className="min-h-[40px] rounded-lg border border-[#CBD5E1] bg-white px-2.5 text-xs font-medium text-[#111827]"
            >
              <option value="all">Semua Sorotan</option>
              <option value="true">Unggulan</option>
              <option value="false">Reguler</option>
            </select>

            <select
              id="admin-jobs-vector-status"
              name="vectorStatus"
              aria-label="Filter status vektor AI"
              value={filters.vectorStatus}
              onChange={(e) => handleFilterChange({ vectorStatus: e.target.value })}
              className="min-h-[40px] rounded-lg border border-[#CBD5E1] bg-white px-2.5 text-xs font-medium text-[#111827]"
            >
              <option value="all">Semua Vektor</option>
              <option value="ready">Vektor Siap</option>
              <option value="missing">Belum Ada Vektor</option>
            </select>

            <select
              id="admin-jobs-sort"
              name="sort"
              aria-label="Urutkan daftar lowongan"
              value={filters.sort}
              onChange={(e) => handleFilterChange({ sort: e.target.value })}
              className="min-h-[40px] rounded-lg border border-[#CBD5E1] bg-white px-2.5 text-xs font-medium text-[#111827]"
            >
              <option value="last_seen_desc">Terakhir Terpantau</option>
              <option value="created_desc">Terbaru Ditambahkan</option>
              <option value="title_asc">Judul Posisi (A–Z)</option>
              <option value="company_asc">Perusahaan (A–Z)</option>
            </select>
          </div>
        </section>

        {/* Bulk Action Bar */}
        {selectedIds.size > 0 ? (
          <section
            aria-label="Bar aksi massal lowongan"
            className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#99F6E4] bg-[#F0FDFA] px-4 py-3 shadow-card"
          >
            <div className="flex items-center gap-2 text-sm font-bold text-[#115E59]">
              <span className="tnum-strict rounded-full bg-[#0F766E] px-2.5 py-0.5 text-xs text-white">
                {selectedIds.size}
              </span>
              <span>lowongan dipilih</span>
            </div>

            {confirmBulkDelete ? (
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-semibold text-[#BE123C]">
                  Hapus permanen semua item terpilih?
                </span>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={bulkActionBusy}
                  onClick={() => setConfirmBulkDelete(false)}
                  className="min-h-[38px]"
                >
                  Batal
                </Button>
                <Button
                  type="button"
                  variant="danger"
                  size="sm"
                  disabled={bulkActionBusy}
                  onClick={() => void handleBulkAction("delete")}
                  className="min-h-[38px]"
                >
                  {bulkActionBusy ? (
                    <LoaderCircle className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  ) : null}
                  <span>Konfirmasi Hapus</span>
                </Button>
              </div>
            ) : (
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={bulkActionBusy}
                  onClick={() => void handleBulkAction("activate")}
                  className="min-h-[38px]"
                >
                  Aktifkan
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={bulkActionBusy}
                  onClick={() => void handleBulkAction("archive")}
                  className="min-h-[38px]"
                >
                  Arsipkan
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={bulkActionBusy}
                  onClick={() => void handleBulkAction("feature")}
                  className="min-h-[38px]"
                >
                  Tandai Unggulan
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={bulkActionBusy}
                  onClick={() => void handleBulkAction("unfeature")}
                  className="min-h-[38px]"
                >
                  Cabut Unggulan
                </Button>
                <Button
                  type="button"
                  variant="danger"
                  size="sm"
                  disabled={bulkActionBusy}
                  onClick={() => void handleBulkAction("delete")}
                  className="min-h-[38px]"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Hapus</span>
                </Button>
              </div>
            )}
          </section>
        ) : null}

        {/* Jobs Table & Mobile List */}
        <section className="rounded-[14px] border border-[#E5E7EB] bg-white shadow-card">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E5E7EB] px-4 py-3 sm:px-5">
            <div className="flex items-center gap-3">
              <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-semibold text-[#334155]">
                <input
                  type="checkbox"
                  checked={allPageSelected}
                  onChange={toggleSelectAllPage}
                  className="h-4 w-4 accent-[#0F766E]"
                />
                <span>Pilih halaman ini</span>
              </label>
              <span className="text-xs text-[#5B6779]">
                Menampilkan{" "}
                <span className="tnum-strict font-bold text-[#111827]">{data.items.length}</span>{" "}
                dari <span className="tnum-strict font-bold text-[#111827]">{data.totalCount}</span>{" "}
                lowongan
              </span>
            </div>

            <div className="text-xs text-[#5B6779]">
              Halaman <span className="tnum-strict font-bold text-[#111827]">{data.page}</span> /{" "}
              <span className="tnum-strict font-bold text-[#111827]">{data.totalPages}</span>
            </div>
          </div>

          {isLoading ? (
            <div className="space-y-3 p-5">
              <div className="h-16 animate-pulse rounded-xl bg-[#F1F5F9]" />
              <div className="h-16 animate-pulse rounded-xl bg-[#F1F5F9]" />
              <div className="h-16 animate-pulse rounded-xl bg-[#F1F5F9]" />
              <div className="h-16 animate-pulse rounded-xl bg-[#F1F5F9]" />
            </div>
          ) : data.items.length === 0 ? (
            <div className="px-5 py-12 text-center">
              <p className="text-sm font-semibold text-[#334155]">
                Tidak ada lowongan yang cocok dengan filter saat ini.
              </p>
              <p className="mt-1 text-xs text-[#5B6779]">
                Coba ubah kata kunci, reset filter, atau tambah lowongan manual baru.
              </p>
            </div>
          ) : (
            <>
              {/* Desktop Table */}
              <div className="hidden overflow-x-auto lg:block">
                <table className="w-full min-w-[1040px] border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-[#E5E7EB] bg-[#F8FAFC] text-[11px] font-bold uppercase tracking-wide text-[#5B6779]">
                      <th className="w-10 px-4 py-3">
                        <span className="sr-only">Pilih</span>
                      </th>
                      <th className="py-3 pr-4">Posisi &amp; Perusahaan</th>
                      <th className="py-3 pr-4">Sumber &amp; Klaster</th>
                      <th className="py-3 pr-4">Kompensasi</th>
                      <th className="py-3 pr-4">Status &amp; Vektor</th>
                      <th className="py-3 pr-4">Engagement</th>
                      <th className="py-3 pr-5 text-right">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F1F5F9]">
                    {data.items.map((job) => {
                      const isChecked = selectedIds.has(job.id);
                      const isPending = Boolean(pendingRowIds[job.id]);
                      const isArchived = job.status === "archived";
                      const salaryDisplay = formatCatalogSalaryDisplay({
                        salaryMin: job.salaryMin,
                        salaryMax: job.salaryMax,
                        salaryCurrency: job.salaryCurrency,
                        sourcePortal: job.sourcePortal,
                      });
                      const age = formatRelativeAgeId(job.lastSeenAt, nowMs);

                      return (
                        <tr
                          key={job.id}
                          className={cn(
                            "transition-colors hover:bg-[#F9FAFB]",
                            isChecked && "bg-[#F0FDFA]/60",
                          )}
                        >
                          <td className="px-4 py-3.5 align-top">
                            <input
                              type="checkbox"
                              aria-label={`Pilih ${job.title}`}
                              checked={isChecked}
                              onChange={() => toggleRowSelection(job.id)}
                              className="mt-1 h-4 w-4 accent-[#0F766E]"
                            />
                          </td>

                          <td className="max-w-[320px] py-3.5 pr-4 align-top">
                            <div className="flex items-start gap-2.5">
                              <Monogram name={job.companyName} size="sm" />
                              <div className="min-w-0">
                                <button
                                  type="button"
                                  onClick={() => setInspectJobId(job.id)}
                                  className="cursor-pointer text-left text-sm font-bold text-[#111827] hover:text-[#0F766E] hover:underline"
                                >
                                  {job.title}
                                </button>
                                <p className="truncate font-medium text-[#334155]">
                                  {job.companyName}
                                </p>
                                <p className="mt-0.5 truncate text-[11px] text-[#5B6779]">
                                  {job.city || job.locationRaw || "Fleksibel"} ·{" "}
                                  {WORK_MODE_LABELS[job.workMode]} · {age}
                                </p>
                              </div>
                            </div>
                          </td>

                          <td className="py-3.5 pr-4 align-top">
                            <div className="flex flex-wrap gap-1">
                              <Chip variant="neutral">
                                {getPortalDisplayLabel(job.sourcePortal)}
                              </Chip>
                              <Chip variant="teal">
                                {CLUSTER_META[job.categoryCluster]?.label ?? job.categoryCluster}
                              </Chip>
                            </div>
                            <p className="mt-1 text-[11px] text-[#5B6779]">
                              {EMPLOYMENT_TYPE_LABELS[job.employmentType]} ·{" "}
                              {EXPERIENCE_LEVEL_SHORT_LABELS[job.experienceLevel] ??
                                job.experienceLevel}
                            </p>
                          </td>

                          <td className="py-3.5 pr-4 align-top">
                            <span
                              className={cn(
                                "font-semibold",
                                salaryDisplay.hasExplicitSalary
                                  ? "text-[#111827]"
                                  : "text-[#5B6779]",
                              )}
                            >
                              {salaryDisplay.text}
                            </span>
                          </td>

                          <td className="py-3.5 pr-4 align-top">
                            <div className="flex flex-wrap gap-1">
                              <Chip variant={isArchived ? "neutral" : "match"}>
                                {isArchived ? "Diarsipkan" : "Aktif"}
                              </Chip>
                              {job.isFeatured ? <Chip variant="amber">Unggulan</Chip> : null}
                              <Chip variant={job.hasEmbedding ? "teal" : "rose"}>
                                <Cpu className="h-3 w-3" aria-hidden="true" />
                                <span>{job.hasEmbedding ? "Siap AI" : "Belum Vektor"}</span>
                              </Chip>
                            </div>
                          </td>

                          <td className="py-3.5 pr-4 align-top text-[#334155]">
                            <div>
                              <span className="tnum-strict font-bold text-[#111827]">
                                {job.savedCount}
                              </span>{" "}
                              tracker
                            </div>
                            <div className="text-[11px] text-[#5B6779]">
                              <span className="tnum-strict font-semibold">{job.matchCount}</span>{" "}
                              review AI
                            </div>
                          </td>

                          <td className="py-3.5 pr-5 align-top text-right">
                            {confirmRowDeleteId === job.id ? (
                              <div className="inline-flex items-center gap-1.5">
                                <Button
                                  type="button"
                                  variant="secondary"
                                  size="sm"
                                  disabled={isPending}
                                  onClick={() => setConfirmRowDeleteId(null)}
                                  className="min-h-[34px]"
                                >
                                  Batal
                                </Button>
                                <Button
                                  type="button"
                                  variant="danger"
                                  size="sm"
                                  disabled={isPending}
                                  onClick={() => void handleDeleteSingleRow(job)}
                                  className="min-h-[34px]"
                                >
                                  Hapus
                                </Button>
                              </div>
                            ) : (
                              <div className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  title="Inspeksi Detail"
                                  aria-label={`Inspeksi ${job.title}`}
                                  onClick={() => setInspectJobId(job.id)}
                                  className="inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg border border-[#E5E7EB] bg-white text-[#334155] hover:bg-[#F1F5F9]"
                                >
                                  <Eye className="h-4 w-4" aria-hidden="true" />
                                </button>

                                <button
                                  type="button"
                                  title="Edit Lengkap"
                                  aria-label={`Edit ${job.title}`}
                                  disabled={loadingEditId === job.id}
                                  onClick={() => void handleOpenEditFromRow(job.id)}
                                  className="inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg border border-[#E5E7EB] bg-white text-[#334155] hover:bg-[#F1F5F9] disabled:opacity-50"
                                >
                                  {loadingEditId === job.id ? (
                                    <LoaderCircle
                                      className="h-4 w-4 animate-spin"
                                      aria-hidden="true"
                                    />
                                  ) : (
                                    <Pencil className="h-4 w-4" aria-hidden="true" />
                                  )}
                                </button>

                                <button
                                  type="button"
                                  title={job.isFeatured ? "Cabut Unggulan" : "Tandai Unggulan"}
                                  aria-label={`Ubah status unggulan ${job.title}`}
                                  disabled={isPending}
                                  onClick={() =>
                                    void handleQuickRowPatch(job, { isFeatured: !job.isFeatured })
                                  }
                                  className={cn(
                                    "inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg border transition-colors",
                                    job.isFeatured
                                      ? "border-[#99F6E4] bg-[#F0FDFA] text-[#0F766E]"
                                      : "border-[#E5E7EB] bg-white text-[#64748B] hover:bg-[#F1F5F9]",
                                  )}
                                >
                                  <Star
                                    className={cn(
                                      "h-4 w-4",
                                      job.isFeatured && "fill-[#0F766E] text-[#0F766E]",
                                    )}
                                    aria-hidden="true"
                                  />
                                </button>

                                <button
                                  type="button"
                                  title={isArchived ? "Aktifkan Kembali" : "Arsipkan"}
                                  aria-label={`${isArchived ? "Aktifkan" : "Arsipkan"} ${job.title}`}
                                  disabled={isPending}
                                  onClick={() =>
                                    void handleQuickRowPatch(job, {
                                      status: isArchived ? "active" : "archived",
                                    })
                                  }
                                  className="inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg border border-[#E5E7EB] bg-white text-[#334155] hover:bg-[#F1F5F9]"
                                >
                                  <Archive className="h-4 w-4" aria-hidden="true" />
                                </button>

                                <button
                                  type="button"
                                  title="Hapus Permanen"
                                  aria-label={`Hapus ${job.title}`}
                                  disabled={isPending}
                                  onClick={() => setConfirmRowDeleteId(job.id)}
                                  className="inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg border border-[#FECDD3] bg-[#FFF1F2] text-[#BE123C] hover:bg-[#FFE4E6]"
                                >
                                  <Trash2 className="h-4 w-4" aria-hidden="true" />
                                </button>
                              </div>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Mobile / Tablet Card List */}
              <div className="divide-y divide-[#E5E7EB] lg:hidden">
                {data.items.map((job) => {
                  const isChecked = selectedIds.has(job.id);
                  const isPending = Boolean(pendingRowIds[job.id]);
                  const isArchived = job.status === "archived";
                  const salaryDisplay = formatCatalogSalaryDisplay({
                    salaryMin: job.salaryMin,
                    salaryMax: job.salaryMax,
                    salaryCurrency: job.salaryCurrency,
                    sourcePortal: job.sourcePortal,
                  });

                  return (
                    <article key={job.id} className="space-y-3 p-4">
                      <div className="flex items-start gap-3">
                        <input
                          type="checkbox"
                          aria-label={`Pilih ${job.title}`}
                          checked={isChecked}
                          onChange={() => toggleRowSelection(job.id)}
                          className="mt-1.5 h-4 w-4 shrink-0 accent-[#0F766E]"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <Chip variant={isArchived ? "neutral" : "match"}>
                              {isArchived ? "Diarsipkan" : "Aktif"}
                            </Chip>
                            {job.isFeatured ? <Chip variant="amber">Unggulan</Chip> : null}
                            <Chip variant={job.hasEmbedding ? "teal" : "rose"}>
                              {job.hasEmbedding ? "Siap AI" : "Belum Vektor"}
                            </Chip>
                          </div>

                          <button
                            type="button"
                            onClick={() => setInspectJobId(job.id)}
                            className="mt-1.5 block text-left text-sm font-bold text-[#111827] hover:text-[#0F766E] hover:underline"
                          >
                            {job.title}
                          </button>
                          <p className="text-xs font-medium text-[#334155]">
                            {job.companyName} · {getPortalDisplayLabel(job.sourcePortal)}
                          </p>
                          <p className="mt-0.5 text-xs text-[#5B6779]">
                            {salaryDisplay.text} ·{" "}
                            <span className="tnum-strict">{job.savedCount}</span> tracker
                          </p>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          onClick={() => setInspectJobId(job.id)}
                          className="min-h-[40px]"
                        >
                          Detail
                        </Button>
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          disabled={loadingEditId === job.id}
                          onClick={() => void handleOpenEditFromRow(job.id)}
                          className="min-h-[40px]"
                        >
                          Edit
                        </Button>
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          disabled={isPending}
                          onClick={() =>
                            void handleQuickRowPatch(job, {
                              status: isArchived ? "active" : "archived",
                            })
                          }
                          className="min-h-[40px]"
                        >
                          {isArchived ? "Aktifkan" : "Arsip"}
                        </Button>
                      </div>
                    </article>
                  );
                })}
              </div>

              {/* Pagination */}
              {data.totalPages > 1 ? (
                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#E5E7EB] px-4 py-3.5 sm:px-5">
                  <p className="text-xs text-[#5B6779]">
                    Halaman{" "}
                    <span className="tnum-strict font-bold text-[#111827]">{data.page}</span> dari{" "}
                    <span className="tnum-strict font-bold text-[#111827]">{data.totalPages}</span>
                  </p>
                  <div className="flex items-center gap-2">
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      disabled={data.page <= 1 || isLoading}
                      onClick={() =>
                        void fetchJobs(
                          { ...filtersRef.current, page: data.page - 1 },
                          { refreshSummary: false },
                        )
                      }
                      className="min-h-[40px]"
                    >
                      <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                      <span>Sebelumnya</span>
                    </Button>
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      disabled={data.page >= data.totalPages || isLoading}
                      onClick={() =>
                        void fetchJobs(
                          { ...filtersRef.current, page: data.page + 1 },
                          { refreshSummary: false },
                        )
                      }
                      className="min-h-[40px]"
                    >
                      <span>Berikutnya</span>
                      <ChevronRight className="h-4 w-4" aria-hidden="true" />
                    </Button>
                  </div>
                </div>
              ) : null}
            </>
          )}
        </section>
      </div>

      {/* Inspect Drawer */}
      {inspectJobId ? (
        <AdminJobDetailDrawer
          jobId={inspectJobId}
          onClose={() => setInspectJobId(null)}
          onRequestEdit={(detail) => {
            setInspectJobId(null);
            setModalState({ mode: "edit", initialJob: detail });
          }}
          onJobPatched={(updated) => {
            setData((prev) => ({
              ...prev,
              items: prev.items.map((item) =>
                item.id === updated.id ? { ...item, ...updated } : item,
              ),
            }));
          }}
          onJobDeleted={() => {
            setInspectJobId(null);
            setNotice({
              tone: "match",
              message: "Lowongan berhasil dihapus permanen.",
            });
            void fetchJobs(filtersRef.current, { preserveNotice: true });
          }}
        />
      ) : null}

      {/* Create / Edit Modal */}
      {modalState ? (
        <AdminJobFormModal
          mode={modalState.mode}
          initialJob={modalState.initialJob}
          onClose={() => setModalState(null)}
          onSuccess={(result) => {
            setModalState(null);
            const verb = result.mode === "create" ? "ditambahkan" : "diperbarui";
            setNotice({
              tone: result.embeddingWarning ? "amber" : "match",
              message: result.embeddingWarning
                ? `Lowongan "${result.job.title}" berhasil ${verb}. Catatan vektor AI: ${result.embeddingWarning}`
                : `Lowongan "${result.job.title}" berhasil ${verb}.`,
            });
            void fetchJobs(
              result.mode === "create" ? { ...filtersRef.current, page: 1 } : filtersRef.current,
              {
                preserveNotice: true,
              },
            );
          }}
        />
      ) : null}
    </div>
  );
}
