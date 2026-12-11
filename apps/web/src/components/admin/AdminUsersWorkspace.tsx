"use client";

import type { AdminUserListItemDto, AdminUsersSummaryDto } from "@lamarin/db";
import {
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  Coins,
  Download,
  Eye,
  FileText,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldCheck,
  Users,
} from "lucide-react";
import { type SyntheticEvent, useEffect, useRef, useState } from "react";
import { AdminSubnav } from "@/components/admin/AdminSubnav";
import { AdminUserDetailDrawer } from "@/components/admin/AdminUserDetailDrawer";
import { Button, buttonVariants } from "@/components/ui/Button";
import { Chip } from "@/components/ui/Chip";
import { cn } from "@/components/ui/cn";
import { Monogram } from "@/components/ui/Monogram";
import { formatRelativeAgeId, WORK_MODE_LABELS } from "@/lib/catalog/format";

export type SerializedAdminUserListItem = Omit<
  AdminUserListItemDto,
  "emailVerifiedAt" | "createdAt" | "updatedAt"
> & {
  emailVerifiedAt: Date | string | null;
  createdAt: Date | string;
  updatedAt: Date | string;
};

export interface AdminUsersInitialData {
  summary: AdminUsersSummaryDto;
  items: SerializedAdminUserListItem[];
  totalCount: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export interface AdminUsersFilterState {
  q: string;
  verified: string;
  role: string;
  hasCv: string;
  sort: string;
  page: number;
}

export interface AdminUsersWorkspaceProps {
  initialData: AdminUsersInitialData;
  currentAdminUserId: string;
  initialNowMs: number;
  initialFilters?: Partial<AdminUsersFilterState>;
  initialLoadError?: boolean;
}

type UsersFilterState = AdminUsersFilterState;

const DEFAULT_USERS_FILTERS: UsersFilterState = {
  q: "",
  verified: "all",
  role: "all",
  hasCv: "all",
  sort: "newest",
  page: 1,
};

function buildUsersQueryString(filters: UsersFilterState, includePagination: boolean): string {
  const params = new URLSearchParams();
  const trimmedQ = filters.q.trim();
  if (trimmedQ.length > 0) {
    params.set("q", trimmedQ);
  }
  if (filters.verified !== "all") {
    params.set("verified", filters.verified);
  }
  if (filters.role !== "all") {
    params.set("role", filters.role);
  }
  if (filters.hasCv !== "all") {
    params.set("hasCv", filters.hasCv);
  }
  if (filters.sort !== "newest") {
    params.set("sort", filters.sort);
  }
  if (includePagination) {
    params.set("page", String(filters.page));
    params.set("limit", "25");
  }
  return params.toString();
}

function formatRupiah(amount: number): string {
  return `Rp ${new Intl.NumberFormat("id-ID").format(Math.round(amount))}`;
}

export function AdminUsersWorkspace({
  initialData,
  currentAdminUserId,
  initialNowMs,
  initialFilters,
  initialLoadError = false,
}: AdminUsersWorkspaceProps) {
  const [data, setData] = useState<AdminUsersInitialData>(initialData);
  const [filters, setFilters] = useState<UsersFilterState>(() => ({
    ...DEFAULT_USERS_FILTERS,
    ...initialFilters,
  }));
  const [searchInput, setSearchInput] = useState(() => initialFilters?.q ?? "");
  const [nowMs, setNowMs] = useState(initialNowMs);
  const [isLoading, setIsLoading] = useState(false);
  const [inspectUserId, setInspectUserId] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(
    initialLoadError ? "Sebagian data pengguna gagal dimuat. Coba muat ulang." : null,
  );

  const abortRef = useRef<AbortController | null>(null);
  const seqRef = useRef(0);
  const filtersRef = useRef<UsersFilterState>({
    ...DEFAULT_USERS_FILTERS,
    ...initialFilters,
  });

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  async function fetchUsers(nextFilters: UsersFilterState) {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const seq = ++seqRef.current;

    filtersRef.current = nextFilters;
    setFilters(nextFilters);
    if (typeof window !== "undefined") {
      const urlParams = new URLSearchParams(buildUsersQueryString(nextFilters, false));
      if (nextFilters.page > 1) {
        urlParams.set("page", String(nextFilters.page));
      }
      const urlQs = urlParams.toString();
      const nextUrl = urlQs ? `${window.location.pathname}?${urlQs}` : window.location.pathname;
      window.history.replaceState(null, "", nextUrl);
    }

    setIsLoading(true);
    setErrorMessage(null);

    try {
      const qs = buildUsersQueryString(nextFilters, true);
      const res = await fetch(`/api/admin/users?${qs}`, {
        method: "GET",
        cache: "no-store",
        signal: controller.signal,
      });
      const json = (await res.json().catch(() => null)) as {
        data?: AdminUsersInitialData;
        error?: { message?: string };
      } | null;

      if (!res.ok || !json?.data) {
        throw new Error(json?.error?.message ?? "Gagal memuat daftar pengguna.");
      }

      if (seq === seqRef.current) {
        setData(json.data);
        setNowMs(Date.now());
      }
    } catch (err) {
      if (err instanceof Error && err.name === "AbortError") {
        return;
      }
      if (seq === seqRef.current) {
        setErrorMessage(err instanceof Error ? err.message : "Gagal memuat daftar pengguna.");
      }
    } finally {
      if (seq === seqRef.current) {
        setIsLoading(false);
      }
    }
  }

  function handleSearchSubmit(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    void fetchUsers({ ...filtersRef.current, q: searchInput.trim(), page: 1 });
  }

  function handleFilterChange(patch: Partial<UsersFilterState>) {
    void fetchUsers({ ...filtersRef.current, ...patch, page: 1 });
  }

  function handleReset() {
    setSearchInput("");
    void fetchUsers(DEFAULT_USERS_FILTERS);
  }

  const csvQs = buildUsersQueryString(filters, false);
  const csvHref = csvQs ? `/api/admin/users?${csvQs}&format=csv` : "/api/admin/users?format=csv";

  return (
    <div className="bg-[#F5F7FA] pb-14">
      {/* Header */}
      <section className="border-b border-[#E5E7EB] bg-white">
        <div className="mx-auto w-full max-w-[1640px] px-4 py-5 sm:px-5 lg:px-6">
          <div className="flex flex-col justify-between gap-5 lg:flex-row lg:items-end">
            <div className="max-w-2xl min-w-0">
              <Chip variant="teal">Direktori Pengguna &amp; Saldo</Chip>
              <h1 className="mt-3 text-2xl font-extrabold tracking-tight text-[#111827] sm:text-3xl">
                Manajemen Pengguna, Kredit &amp; Moderasi Akun
              </h1>
              <p className="mt-2 text-sm leading-relaxed text-[#5B6779]">
                Inspeksi profil 360° pengguna, CV, tracker lamaran, mutasi kredit, sesuaikan saldo
                secara manual, ubah peran, atau moderasi sesi akun Supabase.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <a
                href={csvHref}
                download="lamarin-users.csv"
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
                onClick={() => void fetchUsers(filters)}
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

          {errorMessage ? (
            <div
              role="alert"
              className="mt-5 flex items-center justify-between gap-3 rounded-xl border border-[#FECDD3] bg-[#FFF1F2] px-4 py-3 text-sm text-[#BE123C]"
            >
              <div className="flex items-center gap-2">
                <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{errorMessage}</span>
              </div>
              <Button
                type="button"
                variant="danger"
                size="sm"
                onClick={() => void fetchUsers(filters)}
                className="min-h-[38px]"
              >
                Coba Lagi
              </Button>
            </div>
          ) : null}
        </div>
      </section>

      <div className="mx-auto mt-6 w-full max-w-[1640px] space-y-6 px-4 sm:px-5 lg:px-6">
        {/* Summary KPI Strip */}
        <section
          aria-label="Ringkasan statistik pengguna"
          className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6"
        >
          <div className="bg-midnight-petrol rounded-xl p-4 text-white shadow-proof">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-[#99F6E4]">
                Total Pengguna
              </span>
              <Users className="h-4 w-4 text-[#99F6E4]" aria-hidden="true" />
            </div>
            <p className="tnum-strict mt-1.5 text-2xl font-extrabold">{data.summary.totalUsers}</p>
            <p className="mt-0.5 text-[11px] text-[#CCFBF1]">Semua akun terdaftar</p>
          </div>

          <div className="rounded-xl border border-[#E5E7EB] bg-white p-4 shadow-card">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[#5B6779]">
              Terverifikasi
            </span>
            <p className="tnum-strict mt-1.5 text-2xl font-extrabold text-[#15803D]">
              {data.summary.verifiedUsers}
            </p>
            <p className="mt-0.5 text-[11px] text-[#5B6779]">Email telah dikonfirmasi</p>
          </div>

          <div className="rounded-xl border border-[#E5E7EB] bg-white p-4 shadow-card">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[#5B6779]">
              Belum Verifikasi
            </span>
            <p className="tnum-strict mt-1.5 text-2xl font-extrabold text-[#B45309]">
              {data.summary.unverifiedUsers}
            </p>
            <p className="mt-0.5 text-[11px] text-[#5B6779]">Menunggu verifikasi</p>
          </div>

          <div className="rounded-xl border border-[#E5E7EB] bg-white p-4 shadow-card">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-[#5B6779]">
                Sudah Upload CV
              </span>
              <FileText className="h-4 w-4 text-[#0F766E]" aria-hidden="true" />
            </div>
            <p className="tnum-strict mt-1.5 text-2xl font-extrabold text-[#111827]">
              {data.summary.usersWithCv}
            </p>
            <p className="mt-0.5 text-[11px] text-[#5B6779]">Pernah AI CV Review</p>
          </div>

          <div className="rounded-xl border border-[#E5E7EB] bg-white p-4 shadow-card">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-[#5B6779]">
                Kredit Beredar
              </span>
              <Coins className="h-4 w-4 text-[#0F766E]" aria-hidden="true" />
            </div>
            <p className="tnum-strict mt-1.5 text-2xl font-extrabold text-[#0F766E]">
              {data.summary.totalCirculatingCredits}
            </p>
            <p className="mt-0.5 text-[11px] text-[#5B6779]">Total saldo dompet aktif</p>
          </div>

          <div className="rounded-xl border border-[#E5E7EB] bg-white p-4 shadow-card">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-[#5B6779]">
                Akun Admin
              </span>
              <ShieldCheck className="h-4 w-4 text-[#0F766E]" aria-hidden="true" />
            </div>
            <p className="tnum-strict mt-1.5 text-2xl font-extrabold text-[#111827]">
              {data.summary.adminUsers}
            </p>
            <p className="mt-0.5 text-[11px] text-[#5B6779]">Pengelola platform</p>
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
              <label htmlFor="admin-users-q" className="sr-only">
                Cari pengguna berdasarkan nama, email, atau kode referral
              </label>
              <input
                id="admin-users-q"
                name="q"
                type="search"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Cari email, nama lengkap, atau kode referral..."
                className="min-h-[44px] w-full rounded-lg border border-[#CBD5E1] bg-white pr-3 pl-10 text-sm text-[#111827] placeholder:text-[#94A3B8] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F766E]"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                id="admin-users-verified"
                name="verified"
                aria-label="Filter status verifikasi email"
                value={filters.verified}
                onChange={(e) => handleFilterChange({ verified: e.target.value })}
                className="min-h-[44px] rounded-lg border border-[#CBD5E1] bg-white px-3 text-xs font-medium text-[#111827]"
              >
                <option value="all">Semua Verifikasi</option>
                <option value="verified">Terverifikasi</option>
                <option value="unverified">Belum Verifikasi</option>
              </select>

              <select
                id="admin-users-role"
                name="role"
                aria-label="Filter peran pengguna"
                value={filters.role}
                onChange={(e) => handleFilterChange({ role: e.target.value })}
                className="min-h-[44px] rounded-lg border border-[#CBD5E1] bg-white px-3 text-xs font-medium text-[#111827]"
              >
                <option value="all">Semua Peran</option>
                <option value="user">User</option>
                <option value="admin">Admin</option>
              </select>

              <select
                id="admin-users-has-cv"
                name="hasCv"
                aria-label="Filter kepemilikan CV"
                value={filters.hasCv}
                onChange={(e) => handleFilterChange({ hasCv: e.target.value })}
                className="min-h-[44px] rounded-lg border border-[#CBD5E1] bg-white px-3 text-xs font-medium text-[#111827]"
              >
                <option value="all">Semua Status CV</option>
                <option value="yes">Sudah Upload CV</option>
                <option value="no">Belum Upload CV</option>
              </select>

              <select
                id="admin-users-sort"
                name="sort"
                aria-label="Urutkan pengguna"
                value={filters.sort}
                onChange={(e) => handleFilterChange({ sort: e.target.value })}
                className="min-h-[44px] rounded-lg border border-[#CBD5E1] bg-white px-3 text-xs font-medium text-[#111827]"
              >
                <option value="newest">Terbaru Daftar</option>
                <option value="credits_desc">Saldo Kredit Tertinggi</option>
                <option value="spent_desc">Belanja Top-Up Tertinggi</option>
                <option value="apps_desc">Lamaran Terbanyak</option>
              </select>

              <Button type="submit" variant="primary" size="md" className="min-h-[44px]">
                Cari
              </Button>
              <Button
                type="button"
                variant="secondary"
                size="md"
                onClick={handleReset}
                className="min-h-[44px]"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Reset</span>
              </Button>
            </div>
          </form>
        </section>

        {/* Users Table */}
        <section className="rounded-[14px] border border-[#E5E7EB] bg-white shadow-card">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E5E7EB] px-4 py-3 sm:px-5">
            <span className="text-xs text-[#5B6779]">
              Menampilkan{" "}
              <span className="tnum-strict font-bold text-[#111827]">{data.items.length}</span> dari{" "}
              <span className="tnum-strict font-bold text-[#111827]">{data.totalCount}</span>{" "}
              pengguna
            </span>
            <span className="text-xs text-[#5B6779]">
              Halaman <span className="tnum-strict font-bold text-[#111827]">{data.page}</span> /{" "}
              <span className="tnum-strict font-bold text-[#111827]">{data.totalPages}</span>
            </span>
          </div>

          {isLoading ? (
            <div className="space-y-3 p-5">
              <div className="h-16 animate-pulse rounded-xl bg-[#F1F5F9]" />
              <div className="h-16 animate-pulse rounded-xl bg-[#F1F5F9]" />
              <div className="h-16 animate-pulse rounded-xl bg-[#F1F5F9]" />
            </div>
          ) : data.items.length === 0 ? (
            <div className="px-5 py-12 text-center text-sm text-[#5B6779]">
              Tidak ada pengguna yang cocok dengan filter pencarian saat ini.
            </div>
          ) : (
            <>
              <div className="hidden overflow-x-auto lg:block">
                <table className="w-full min-w-[980px] border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-[#E5E7EB] bg-[#F8FAFC] text-[11px] font-bold uppercase tracking-wide text-[#5B6779]">
                      <th className="py-3 pr-4 pl-5">Pengguna</th>
                      <th className="py-3 pr-4">Status &amp; Preferensi</th>
                      <th className="py-3 pr-4">Kredit &amp; Referral</th>
                      <th className="py-3 pr-4">CV &amp; Aktivitas</th>
                      <th className="py-3 pr-4">Top-Up</th>
                      <th className="py-3 pr-5 text-right">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F1F5F9]">
                    {data.items.map((user) => {
                      const displayName = user.fullName?.trim() || "Tanpa Nama";
                      const age = formatRelativeAgeId(user.createdAt, nowMs);

                      return (
                        <tr key={user.id} className="transition-colors hover:bg-[#F9FAFB]">
                          <td className="py-3.5 pr-4 pl-5 align-top">
                            <div className="flex items-start gap-2.5">
                              <Monogram name={user.fullName || user.email} size="sm" />
                              <div className="min-w-0">
                                <button
                                  type="button"
                                  onClick={() => setInspectUserId(user.id)}
                                  className="cursor-pointer text-left text-sm font-bold text-[#111827] hover:text-[#0F766E] hover:underline"
                                >
                                  {displayName}
                                </button>
                                <p className="truncate font-medium text-[#334155]">{user.email}</p>
                                <p className="mt-0.5 text-[11px] text-[#5B6779]">Bergabung {age}</p>
                              </div>
                            </div>
                          </td>

                          <td className="py-3.5 pr-4 align-top">
                            <div className="flex flex-wrap gap-1">
                              <Chip variant={user.role === "admin" ? "teal" : "neutral"}>
                                {user.role === "admin" ? "Admin" : "User"}
                              </Chip>
                              <Chip variant={user.emailVerifiedAt ? "match" : "amber"}>
                                {user.emailVerifiedAt ? "Terverifikasi" : "Belum Verifikasi"}
                              </Chip>
                            </div>
                            <p className="mt-1 text-[11px] text-[#5B6779]">
                              {user.preferredCity || "Kota bebas"} ·{" "}
                              {user.preferredWorkMode
                                ? WORK_MODE_LABELS[user.preferredWorkMode]
                                : "Mode bebas"}
                            </p>
                          </td>

                          <td className="py-3.5 pr-4 align-top">
                            <p className="font-bold text-[#0F766E]">
                              <span className="tnum-strict text-sm">{user.creditBalance}</span>{" "}
                              kredit
                            </p>
                            <p className="mt-0.5 text-[11px] text-[#5B6779]">
                              +<span className="tnum-strict">{user.lifetimeEarned}</span> / -
                              <span className="tnum-strict">{user.lifetimeSpent}</span>
                            </p>
                            {user.referralCode ? (
                              <p className="mt-0.5 font-mono text-[11px] text-[#334155]">
                                {user.referralCode}
                              </p>
                            ) : null}
                          </td>

                          <td className="py-3.5 pr-4 align-top text-[#334155]">
                            <div>
                              <span className="tnum-strict font-bold text-[#111827]">
                                {user.cvCount}
                              </span>{" "}
                              CV
                              {user.activeCvScore !== null ? (
                                <span className="ml-1 font-bold text-[#15803D]">
                                  (Skor <span className="tnum-strict">{user.activeCvScore}</span>)
                                </span>
                              ) : null}
                            </div>
                            <p className="mt-0.5 text-[11px] text-[#5B6779]">
                              <span className="tnum-strict">{user.savedAppsCount}</span> tracker ·{" "}
                              <span className="tnum-strict">{user.coverLettersCount}</span> surat ·{" "}
                              <span className="tnum-strict">{user.aiCalls30d}</span> AI (30h)
                            </p>
                          </td>

                          <td className="py-3.5 pr-4 align-top">
                            <p className="font-semibold text-[#111827]">
                              {formatRupiah(user.totalSpentIdr)}
                            </p>
                            <p className="mt-0.5 text-[11px] text-[#5B6779]">
                              <span className="tnum-strict">{user.paidOrdersCount}</span> order
                              lunas
                            </p>
                          </td>

                          <td className="py-3.5 pr-5 align-top text-right">
                            <Button
                              type="button"
                              variant="soft"
                              size="sm"
                              onClick={() => setInspectUserId(user.id)}
                              className="min-h-[38px]"
                            >
                              <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>Inspeksi 360°</span>
                            </Button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Mobile Cards */}
              <div className="divide-y divide-[#E5E7EB] lg:hidden">
                {data.items.map((user) => {
                  const displayName = user.fullName?.trim() || "Tanpa Nama";
                  return (
                    <article key={user.id} className="space-y-2.5 p-4">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex flex-wrap gap-1.5">
                            <Chip variant={user.role === "admin" ? "teal" : "neutral"}>
                              {user.role === "admin" ? "Admin" : "User"}
                            </Chip>
                            <Chip variant={user.emailVerifiedAt ? "match" : "amber"}>
                              {user.emailVerifiedAt ? "Terverifikasi" : "Belum Verifikasi"}
                            </Chip>
                          </div>
                          <p className="mt-1.5 truncate text-sm font-bold text-[#111827]">
                            {displayName}
                          </p>
                          <p className="truncate text-xs text-[#334155]">{user.email}</p>
                        </div>

                        <div className="shrink-0 text-right">
                          <p className="tnum-strict text-base font-extrabold text-[#0F766E]">
                            {user.creditBalance}
                          </p>
                          <p className="text-[11px] text-[#5B6779]">kredit</p>
                        </div>
                      </div>

                      <div className="flex items-center justify-between gap-2 text-xs text-[#5B6779]">
                        <span>
                          <span className="tnum-strict">{user.cvCount}</span> CV ·{" "}
                          <span className="tnum-strict">{user.savedAppsCount}</span> tracker ·{" "}
                          {formatRupiah(user.totalSpentIdr)}
                        </span>
                        <Button
                          type="button"
                          variant="soft"
                          size="sm"
                          onClick={() => setInspectUserId(user.id)}
                          className="min-h-[38px]"
                        >
                          Inspeksi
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
                        void fetchUsers({ ...filtersRef.current, page: data.page - 1 })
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
                        void fetchUsers({ ...filtersRef.current, page: data.page + 1 })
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

      {inspectUserId ? (
        <AdminUserDetailDrawer
          userId={inspectUserId}
          currentAdminUserId={currentAdminUserId}
          onClose={() => setInspectUserId(null)}
          onUserUpdated={() => void fetchUsers(filters)}
        />
      ) : null}
    </div>
  );
}
