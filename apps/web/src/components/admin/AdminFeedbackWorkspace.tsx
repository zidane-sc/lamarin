"use client";

import {
  AlertCircle,
  CheckCircle2,
  Download,
  LoaderCircle,
  MessageSquareText,
  RefreshCw,
  Trash2,
} from "lucide-react";
import { useState } from "react";
import { AdminSubnav } from "@/components/admin/AdminSubnav";
import { Button, buttonVariants } from "@/components/ui/Button";
import { Chip } from "@/components/ui/Chip";
import { cn } from "@/components/ui/cn";
import { Monogram } from "@/components/ui/Monogram";
import type { AdminPaginatedFeedbackData } from "@/lib/admin/types";
import { formatRelativeAgeId } from "@/lib/catalog/format";

export interface AdminFeedbackWorkspaceProps {
  initialData: AdminPaginatedFeedbackData;
  initialNowMs: number;
  initialLoadError?: boolean;
}

function formatWibDateTime(iso: string | null): string | null {
  if (!iso) {
    return null;
  }
  const timestamp = Date.parse(iso);
  if (!Number.isFinite(timestamp)) {
    return null;
  }
  return `${new Intl.DateTimeFormat("id-ID", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Asia/Jakarta",
  }).format(new Date(timestamp))} WIB`;
}

export function AdminFeedbackWorkspace({
  initialData,
  initialNowMs,
  initialLoadError = false,
}: AdminFeedbackWorkspaceProps) {
  const [data, setData] = useState<AdminPaginatedFeedbackData>(initialData);
  const [nowMs, setNowMs] = useState(initialNowMs);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ tone: "match" | "danger"; message: string } | null>(
    initialLoadError
      ? {
          tone: "danger",
          message: "Sebagian data masukan pameran gagal dimuat. Coba muat ulang.",
        }
      : null,
  );

  async function refreshFirstPage(options: { preserveNotice?: boolean } = {}) {
    if (isRefreshing) {
      return;
    }
    setIsRefreshing(true);
    if (!options.preserveNotice) {
      setNotice(null);
    }

    try {
      const res = await fetch("/api/admin/feedback", {
        method: "GET",
        cache: "no-store",
      });
      const json = (await res.json().catch(() => null)) as {
        data?: AdminPaginatedFeedbackData;
        error?: { message?: string };
      } | null;

      if (!res.ok || !json?.data) {
        throw new Error(json?.error?.message ?? "Gagal memuat ulang daftar masukan.");
      }

      setData(json.data);
      setNowMs(Date.now());
    } catch (err) {
      setNotice({
        tone: "danger",
        message: err instanceof Error ? err.message : "Gagal memuat ulang daftar masukan.",
      });
    } finally {
      setIsRefreshing(false);
    }
  }

  async function handleLoadMore() {
    if (isLoadingMore || !data.hasNextPage || !data.nextCursor) {
      return;
    }
    setIsLoadingMore(true);
    setNotice(null);

    try {
      const res = await fetch(`/api/admin/feedback?cursor=${encodeURIComponent(data.nextCursor)}`, {
        method: "GET",
        cache: "no-store",
      });
      const json = (await res.json().catch(() => null)) as {
        data?: AdminPaginatedFeedbackData;
        error?: { message?: string };
      } | null;

      if (!res.ok || !json?.data) {
        throw new Error(json?.error?.message ?? "Gagal memuat masukan berikutnya.");
      }

      const nextData = json.data;
      setData((prev) => {
        const existingIds = new Set(prev.items.map((item) => item.id));
        const appended = nextData.items.filter((item) => !existingIds.has(item.id));
        return {
          summary: nextData.summary,
          items: [...prev.items, ...appended],
          nextCursor: nextData.nextCursor,
          hasNextPage: nextData.hasNextPage,
        };
      });
      setNowMs(Date.now());
    } catch (err) {
      setNotice({
        tone: "danger",
        message: err instanceof Error ? err.message : "Gagal memuat masukan berikutnya.",
      });
    } finally {
      setIsLoadingMore(false);
    }
  }

  async function handleDelete(feedbackId: string) {
    if (deletingId) {
      return;
    }
    setDeletingId(feedbackId);
    setNotice(null);

    try {
      const res = await fetch(`/api/admin/feedback/${encodeURIComponent(feedbackId)}`, {
        method: "DELETE",
      });
      const json = (await res.json().catch(() => null)) as {
        data?: { deletedId?: string };
        error?: { message?: string };
      } | null;

      if (!res.ok || !json?.data?.deletedId) {
        throw new Error(json?.error?.message ?? "Gagal menghapus masukan.");
      }

      setConfirmDeleteId(null);
      setNotice({
        tone: "match",
        message: "Masukan berhasil dihapus dari database dan dicatat di audit log.",
      });
      await refreshFirstPage({ preserveNotice: true });
    } catch (err) {
      setNotice({
        tone: "danger",
        message: err instanceof Error ? err.message : "Gagal menghapus masukan.",
      });
    } finally {
      setDeletingId(null);
    }
  }

  const { summary } = data;

  return (
    <div className="bg-[#F5F7FA] pb-14">
      <section className="border-b border-[#E5E7EB] bg-white">
        <div className="mx-auto w-full max-w-[1640px] px-4 py-5 sm:px-5 lg:px-6">
          <div className="flex flex-col justify-between gap-5 lg:flex-row lg:items-end">
            <div className="max-w-2xl min-w-0">
              <Chip variant="teal">Moderasi Masukan Pameran</Chip>
              <h1 className="mt-3 text-2xl font-extrabold tracking-tight text-[#111827] sm:text-3xl">
                Rekap Penilaian &amp; Moderasi Masukan Pengguna
              </h1>
              <p className="mt-2 text-sm leading-relaxed text-[#5B6779]">
                Pantau skor Usability, UI/UX, dan Business Value dari pengunjung pameran, ekspor CSV
                aman, serta hapus komentar spam bila diperlukan.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <a
                href="/api/admin/feedback?format=csv"
                download="lamarin-feedback.csv"
                className={buttonVariants({
                  variant: "primary",
                  size: "md",
                  className: "min-h-[44px]",
                })}
              >
                <Download className="h-4 w-4" aria-hidden="true" />
                <span>Unduh CSV</span>
              </a>

              <Button
                type="button"
                variant="secondary"
                size="md"
                disabled={isRefreshing}
                onClick={() => void refreshFirstPage()}
                className="min-h-[44px]"
              >
                <RefreshCw
                  className={cn("h-4 w-4", isRefreshing && "animate-spin")}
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
              className={cn(
                "mt-5 flex items-start gap-2.5 rounded-xl border px-4 py-3 text-sm font-medium",
                notice.tone === "match"
                  ? "border-[#86EFAC] bg-[#DCFCE7] text-[#15803D]"
                  : "border-[#FECDD3] bg-[#FFF1F2] text-[#BE123C]",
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
        {/* KPI Averages */}
        <section className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          <div className="bg-midnight-petrol rounded-xl p-5 text-white shadow-proof">
            <p className="text-xs font-semibold uppercase tracking-wider text-[#99F6E4]">
              Total Responden
            </p>
            <p className="tnum-strict mt-2 text-3xl font-extrabold">{summary.totalCount}</p>
            <p className="mt-1 text-xs text-[#CCFBF1]">Masukan tercatat</p>
          </div>

          <div className="rounded-xl border border-[#E5E7EB] bg-white p-5 shadow-card">
            <p className="text-xs font-semibold uppercase tracking-wider text-[#5B6779]">
              Rata-rata Usability
            </p>
            <p className="mt-2 flex items-baseline gap-1">
              <span className="tnum-strict text-3xl font-extrabold text-[#0F766E]">
                {summary.avgUsability.toFixed(1)}
              </span>
              <span className="text-sm font-medium text-[#5B6779]">/ 5</span>
            </p>
          </div>

          <div className="rounded-xl border border-[#E5E7EB] bg-white p-5 shadow-card">
            <p className="text-xs font-semibold uppercase tracking-wider text-[#5B6779]">
              Rata-rata UI/UX
            </p>
            <p className="mt-2 flex items-baseline gap-1">
              <span className="tnum-strict text-3xl font-extrabold text-[#0F766E]">
                {summary.avgUi.toFixed(1)}
              </span>
              <span className="text-sm font-medium text-[#5B6779]">/ 5</span>
            </p>
          </div>

          <div className="rounded-xl border border-[#E5E7EB] bg-white p-5 shadow-card">
            <p className="text-xs font-semibold uppercase tracking-wider text-[#5B6779]">
              Business Value
            </p>
            <p className="mt-2 flex items-baseline gap-1">
              <span className="tnum-strict text-3xl font-extrabold text-[#0F766E]">
                {summary.avgBusinessValue.toFixed(1)}
              </span>
              <span className="text-sm font-medium text-[#5B6779]">/ 5</span>
            </p>
          </div>
        </section>

        {/* Role Breakdown */}
        {summary.roleBreakdown.length > 0 ? (
          <section className="rounded-[14px] border border-[#E5E7EB] bg-white p-5 shadow-card">
            <h2 className="text-sm font-bold text-[#111827]">Sebaran Peran Pengunjung</h2>
            <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {summary.roleBreakdown.map((roleStat) => (
                <div
                  key={roleStat.role}
                  className="rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] p-4"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-sm font-bold text-[#111827]">
                      {roleStat.role}
                    </span>
                    <Chip variant="neutral">
                      <span className="tnum-strict font-bold">{roleStat.count}</span>
                    </Chip>
                  </div>
                  <div className="mt-2.5 grid grid-cols-3 gap-2 text-xs">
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
          </section>
        ) : null}

        {/* Feedback Items */}
        <section className="rounded-[14px] border border-[#E5E7EB] bg-white p-5 shadow-card">
          <div className="flex items-center gap-2 border-b border-[#E5E7EB] pb-4">
            <MessageSquareText className="h-4 w-4 text-[#0F766E]" aria-hidden="true" />
            <h2 className="text-base font-bold text-[#111827]">Daftar Masukan Masuk</h2>
          </div>

          {data.items.length === 0 ? (
            <div className="mt-4 rounded-xl border border-dashed border-[#CBD5E1] bg-[#F9FAFB] px-5 py-12 text-center text-sm text-[#5B6779]">
              Belum ada masukan pengunjung yang tercatat.
            </div>
          ) : (
            <>
              <div className="mt-4 space-y-3">
                {data.items.map((item) => {
                  const age = formatRelativeAgeId(item.createdAt, nowMs);
                  const wib = formatWibDateTime(item.createdAt);
                  const isConfirming = confirmDeleteId === item.id;
                  const isDeleting = deletingId === item.id;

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
                          {isConfirming ? (
                            <>
                              <Button
                                type="button"
                                variant="secondary"
                                size="sm"
                                disabled={isDeleting}
                                onClick={() => setConfirmDeleteId(null)}
                                className="min-h-[36px]"
                              >
                                Batal
                              </Button>
                              <Button
                                type="button"
                                variant="danger"
                                size="sm"
                                disabled={isDeleting}
                                onClick={() => void handleDelete(item.id)}
                                className="min-h-[36px]"
                              >
                                {isDeleting ? (
                                  <>
                                    <LoaderCircle
                                      className="h-3.5 w-3.5 animate-spin"
                                      aria-hidden="true"
                                    />
                                    <span>Menghapus...</span>
                                  </>
                                ) : (
                                  <span>Konfirmasi Hapus</span>
                                )}
                              </Button>
                            </>
                          ) : (
                            <button
                              type="button"
                              title="Hapus masukan"
                              aria-label={`Hapus masukan dari ${item.visitorName}`}
                              onClick={() => setConfirmDeleteId(item.id)}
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
                          <span className="tnum-strict font-bold">{item.ratingUsability}</span>
                        </Chip>
                        <Chip variant="teal">
                          <span>UI/UX</span>
                          <span className="tnum-strict font-bold">{item.ratingUi}</span>
                        </Chip>
                        <Chip variant="teal">
                          <span>Business Value</span>
                          <span className="tnum-strict font-bold">{item.ratingBusinessValue}</span>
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

              {data.hasNextPage && data.nextCursor ? (
                <div className="mt-5 flex justify-center">
                  <Button
                    type="button"
                    variant="secondary"
                    size="md"
                    disabled={isLoadingMore}
                    onClick={() => void handleLoadMore()}
                    className="min-h-[44px]"
                  >
                    {isLoadingMore ? (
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
        </section>
      </div>
    </div>
  );
}
