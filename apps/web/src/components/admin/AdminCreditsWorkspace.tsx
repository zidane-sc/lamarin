"use client";

import type {
  AdminMissionSubmissionDto,
  ListAdminMissionSubmissionsResult,
  MissionSubmissionStatus,
} from "@lamarin/db";
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Coins,
  CreditCard,
  Eye,
  RefreshCw,
  ShieldCheck,
  Video,
  X,
  XCircle,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { AdminSubnav } from "@/components/admin/AdminSubnav";
import { Button } from "@/components/ui/Button";
import { Chip, type ChipVariant } from "@/components/ui/Chip";
import { cn } from "@/components/ui/cn";

export interface AdminCreditsWorkspaceProps {
  initialData: ListAdminMissionSubmissionsResult;
  initialLoadError?: boolean;
}

const SUBMISSION_STATUS_META: Readonly<
  Record<MissionSubmissionStatus, { label: string; variant: ChipVariant }>
> = {
  pending: { label: "Menunggu Review", variant: "amber" },
  approved: { label: "Disetujui", variant: "match" },
  rejected: { label: "Ditolak", variant: "rose" },
};

const ORDER_STATUS_META: Readonly<Record<string, { label: string; variant: ChipVariant }>> = {
  created: { label: "Dibuat", variant: "neutral" },
  pending: { label: "Menunggu Bayar", variant: "amber" },
  paid: { label: "Lunas", variant: "match" },
  failed: { label: "Gagal", variant: "rose" },
  expired: { label: "Kedaluwarsa", variant: "neutral" },
  canceled: { label: "Dibatalkan", variant: "neutral" },
  refunded: { label: "Refund", variant: "rose" },
};

function formatWibDateTime(value: Date | string | null): string {
  if (!value) {
    return "—";
  }
  const timestamp = value instanceof Date ? value.getTime() : Date.parse(String(value));
  if (!Number.isFinite(timestamp)) {
    return "—";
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

function formatRupiah(amount: number): string {
  return `Rp ${new Intl.NumberFormat("id-ID").format(Math.round(amount))}`;
}

function formatBytesKb(bytes: number): string {
  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  }
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export function AdminCreditsWorkspace({
  initialData,
  initialLoadError = false,
}: AdminCreditsWorkspaceProps) {
  const [data, setData] = useState<ListAdminMissionSubmissionsResult>(initialData);
  const [statusFilter, setStatusFilter] = useState<MissionSubmissionStatus | "all">("pending");
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [actionSubmissionId, setActionSubmissionId] = useState<string | null>(null);
  const [rejectingId, setRejectingId] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState("");
  const [previewSubmission, setPreviewSubmission] = useState<AdminMissionSubmissionDto | null>(
    null,
  );
  const [feedback, setFeedback] = useState<{ tone: "match" | "danger"; message: string } | null>(
    initialLoadError
      ? {
          tone: "danger",
          message: "Sebagian data verifikasi misi & top-up gagal dimuat. Coba segarkan ulang.",
        }
      : null,
  );
  const activeFilterRef = useRef<MissionSubmissionStatus | "all">("pending");
  const refreshSeqRef = useRef(0);
  const refreshAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    return () => {
      refreshAbortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    if (!previewSubmission) {
      return;
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setPreviewSubmission(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [previewSubmission]);

  async function refreshQueue(
    nextFilter: MissionSubmissionStatus | "all" = activeFilterRef.current,
    options: { preserveFeedback?: boolean } = {},
  ) {
    refreshAbortRef.current?.abort();
    const controller = new AbortController();
    refreshAbortRef.current = controller;
    const seq = ++refreshSeqRef.current;

    setIsRefreshing(true);
    if (!options.preserveFeedback) {
      setFeedback(null);
    }
    try {
      const res = await fetch(
        `/api/admin/credits/missions?status=${encodeURIComponent(nextFilter)}&limit=50`,
        { method: "GET", cache: "no-store", signal: controller.signal },
      );
      const json = (await res.json().catch(() => null)) as {
        data?: ListAdminMissionSubmissionsResult;
        error?: { message?: string };
      } | null;

      if (!res.ok || !json?.data) {
        throw new Error(json?.error?.message ?? "Gagal memuat antrean verifikasi.");
      }
      if (seq === refreshSeqRef.current) {
        setData(json.data);
      }
    } catch (err) {
      if (err instanceof Error && err.name === "AbortError") {
        return;
      }
      if (seq === refreshSeqRef.current) {
        setFeedback({
          tone: "danger",
          message: err instanceof Error ? err.message : "Gagal memuat antrean verifikasi.",
        });
      }
    } finally {
      if (seq === refreshSeqRef.current) {
        setIsRefreshing(false);
      }
    }
  }

  async function handleFilterChange(nextFilter: MissionSubmissionStatus | "all") {
    activeFilterRef.current = nextFilter;
    setStatusFilter(nextFilter);
    await refreshQueue(nextFilter);
  }

  async function handleReviewDecision(
    submissionId: string,
    decision: "approve" | "reject",
    reason?: string,
  ) {
    if (actionSubmissionId) {
      return;
    }

    if (decision === "reject" && (!reason || reason.trim().length < 4)) {
      setFeedback({
        tone: "danger",
        message: "Masukkan alasan penolakan minimal 4 karakter agar pengguna tahu perbaikannya.",
      });
      return;
    }

    setActionSubmissionId(submissionId);
    setFeedback(null);

    try {
      const res = await fetch(
        `/api/admin/credits/missions/${encodeURIComponent(submissionId)}/review`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            decision,
            ...(decision === "reject" ? { rejectionReason: reason?.trim() } : {}),
          }),
        },
      );
      const json = (await res.json().catch(() => null)) as {
        data?: { submission?: AdminMissionSubmissionDto; walletBalance?: number };
        error?: { message?: string };
      } | null;

      if (!res.ok || !json?.data?.submission) {
        throw new Error(json?.error?.message ?? "Gagal menyimpan keputusan verifikasi.");
      }

      setRejectingId(null);
      setRejectReason("");
      setFeedback({
        tone: "match",
        message:
          decision === "approve"
            ? `Bukti disetujui! +15 kredit telah dikirim ke akun ${json.data.submission.userEmail}.`
            : `Bukti untuk ${json.data.submission.userEmail} ditolak dengan alasan yang dikirim ke pengguna.`,
      });
      await refreshQueue(activeFilterRef.current, { preserveFeedback: true });
    } catch (err) {
      setFeedback({
        tone: "danger",
        message: err instanceof Error ? err.message : "Gagal memproses keputusan.",
      });
    } finally {
      setActionSubmissionId(null);
    }
  }

  return (
    <div className="bg-[#F5F7FA] pb-14">
      <section className="border-b border-[#E5E7EB] bg-white">
        <div className="mx-auto w-full max-w-[1640px] px-4 py-5 sm:px-5 lg:px-6">
          <div className="flex flex-col justify-between gap-5 lg:flex-row lg:items-end">
            <div className="max-w-2xl min-w-0">
              <Chip variant="teal">Verifikasi Misi &amp; Transaksi Kredit</Chip>
              <h1 className="mt-3 text-2xl font-extrabold tracking-tight text-[#111827] sm:text-3xl">
                Review Bukti Misi YouTube &amp; Top-Up Kredit
              </h1>
              <p className="mt-2 text-sm leading-relaxed text-[#5B6779]">
                Periksa tangkapan layar komentar &amp; like video YouTube LamarIn sebelum menyetujui
                pencairan +15 kredit, serta pantau transaksi top-up Midtrans.
              </p>
            </div>

            <div className="flex shrink-0 items-center gap-2.5">
              <Button
                type="button"
                variant="secondary"
                size="md"
                disabled={isRefreshing}
                onClick={() => void refreshQueue(statusFilter)}
                className="min-h-[44px]"
              >
                <RefreshCw
                  className={cn("h-4 w-4", isRefreshing ? "animate-spin" : "")}
                  aria-hidden="true"
                />
                <span>{isRefreshing ? "Menyegarkan..." : "Segarkan Antrean"}</span>
              </Button>
            </div>
          </div>

          <AdminSubnav />
        </div>
      </section>

      <div className="mx-auto mt-6 w-full max-w-[1640px] space-y-6 px-4 sm:px-5 lg:px-6">
        {feedback ? (
          <div
            role={feedback.tone === "danger" ? "alert" : "status"}
            className={cn(
              "flex items-start gap-2.5 rounded-xl border p-4 text-sm font-medium",
              feedback.tone === "match"
                ? "border-[#86EFAC] bg-[#DCFCE7] text-[#15803D]"
                : "border-[#FECDD3] bg-[#FFF1F2] text-[#BE123C]",
            )}
          >
            {feedback.tone === "match" ? (
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            ) : (
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            )}
            <span>{feedback.message}</span>
          </div>
        ) : null}

        {/* Summary KPI Strip */}
        <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-xl border border-[#E5E7EB] bg-white p-4 shadow-card">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[#5B6779]">Antrean Menunggu</span>
              <Clock className="h-4 w-4 text-[#B45309]" aria-hidden="true" />
            </div>
            <p className="tnum-strict mt-2 text-2xl font-extrabold text-[#111827]">
              {data.summary.pendingCount}
            </p>
            <p className="mt-0.5 text-xs text-[#5B6779]">
              <span className="tnum-strict">{data.summary.approvedCount}</span> disetujui ·{" "}
              <span className="tnum-strict">{data.summary.rejectedCount}</span> ditolak
            </p>
          </div>

          <div className="rounded-xl border border-[#E5E7EB] bg-white p-4 shadow-card">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[#5B6779]">Pesanan Top-Up Lunas</span>
              <CreditCard className="h-4 w-4 text-[#0F766E]" aria-hidden="true" />
            </div>
            <p className="tnum-strict mt-2 text-2xl font-extrabold text-[#111827]">
              {data.summary.totalOrdersPaidCount}
            </p>
            <p className="mt-0.5 text-xs text-[#5B6779]">Transaksi settled Midtrans</p>
          </div>

          <div className="rounded-xl border border-[#E5E7EB] bg-white p-4 shadow-card">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[#5B6779]">Pendapatan Top-Up</span>
              <ShieldCheck className="h-4 w-4 text-[#15803D]" aria-hidden="true" />
            </div>
            <p className="mt-2 text-2xl font-extrabold text-[#15803D]">
              {formatRupiah(data.summary.totalTopupRevenueIdr)}
            </p>
            <p className="mt-0.5 text-xs text-[#5B6779]">Bruto sebelum biaya channel</p>
          </div>

          <div className="rounded-xl border border-[#E5E7EB] bg-white p-4 shadow-card">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[#5B6779]">Kredit Top-Up Terbit</span>
              <Coins className="h-4 w-4 text-[#0F766E]" aria-hidden="true" />
            </div>
            <p className="tnum-strict mt-2 text-2xl font-extrabold text-[#111827]">
              {data.summary.totalTopupCreditsIssued}
            </p>
            <p className="mt-0.5 text-xs text-[#5B6779]">Total kredit dibeli pengguna</p>
          </div>
        </section>

        {/* YouTube Screenshot Verification Queue */}
        <section className="rounded-2xl border border-[#E5E7EB] bg-white p-5 shadow-card sm:p-6">
          <div className="flex flex-col justify-between gap-4 border-b border-[#E5E7EB] pb-4 sm:flex-row sm:items-center">
            <div className="flex items-center gap-2.5">
              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#FFF1F2] text-[#BE123C]">
                <Video className="h-5 w-5" aria-hidden="true" />
              </span>
              <div>
                <h2 className="text-base font-bold text-[#111827]">
                  Antrean Bukti Screenshot YouTube
                </h2>
                <p className="text-xs text-[#5B6779]">
                  Verifikasi visual agar komentar &amp; like video perkenalan benar-benar valid.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  { key: "pending", label: "Menunggu" },
                  { key: "approved", label: "Disetujui" },
                  { key: "rejected", label: "Ditolak" },
                  { key: "all", label: "Semua" },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => void handleFilterChange(tab.key)}
                  className={cn(
                    "inline-flex min-h-[44px] cursor-pointer items-center rounded-lg border px-3 text-xs font-semibold transition-colors sm:min-h-[36px]",
                    statusFilter === tab.key
                      ? "border-[#0F766E] bg-[#0F766E] text-white"
                      : "border-[#E5E7EB] bg-[#F8FAFC] text-[#334155] hover:bg-[#F1F5F9]",
                  )}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          {data.items.length === 0 ? (
            <div className="mt-5 rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] p-8 text-center">
              <p className="text-sm font-bold text-[#111827]">
                Tidak ada pengajuan pada filter &ldquo;
                {statusFilter === "pending"
                  ? "Menunggu"
                  : statusFilter === "approved"
                    ? "Disetujui"
                    : statusFilter === "rejected"
                      ? "Ditolak"
                      : "Semua"}
                &rdquo;
              </p>
              <p className="mt-1 text-xs text-[#5B6779]">
                Bukti screenshot baru dari pengguna akan langsung muncul di antrean ini.
              </p>
            </div>
          ) : (
            <div className="mt-5 grid grid-cols-1 gap-4 lg:grid-cols-2">
              {data.items.map((sub) => {
                const statusMeta = SUBMISSION_STATUS_META[sub.status];
                const proofUrl = `/api/admin/credits/missions/${encodeURIComponent(sub.id)}/proof`;
                const isRejectFormOpen = rejectingId === sub.id;
                const isBusy = actionSubmissionId === sub.id;

                return (
                  <article
                    key={sub.id}
                    className="flex flex-col justify-between rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] p-4"
                  >
                    <div className="flex flex-col gap-4 sm:flex-row">
                      <button
                        type="button"
                        onClick={() => setPreviewSubmission(sub)}
                        aria-label={`Perbesar screenshot dari ${sub.userEmail}`}
                        className="group relative h-40 w-full shrink-0 cursor-pointer overflow-hidden rounded-lg border border-[#CBD5E1] bg-white sm:h-32 sm:w-44"
                      >
                        {/* biome-ignore lint/performance/noImgElement: admin-authenticated binary proof stream */}
                        <img
                          src={proofUrl}
                          alt={`Bukti screenshot ${sub.userEmail}`}
                          className="h-full w-full object-cover transition-transform group-hover:scale-105"
                          loading="lazy"
                        />
                        <span className="absolute right-2 bottom-2 inline-flex items-center gap-1 rounded-md bg-black/70 px-2 py-0.5 text-[10px] font-semibold text-white">
                          <Eye className="h-3 w-3" aria-hidden="true" />
                          <span>Perbesar</span>
                        </span>
                      </button>

                      <div className="min-w-0 flex-1 space-y-1.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <Chip variant={statusMeta.variant}>{statusMeta.label}</Chip>
                          <span className="text-[11px] text-[#5B6779]">
                            {formatWibDateTime(sub.createdAt)}
                          </span>
                        </div>

                        <p className="truncate text-sm font-bold text-[#111827]">
                          {sub.userFullName?.trim() || "Pengguna LamarIn"}
                        </p>
                        <p className="truncate text-xs text-[#5B6779]">{sub.userEmail}</p>

                        <p className="text-[11px] text-[#5B6779]">
                          {sub.proofMimeType} · {formatBytesKb(sub.proofSizeBytes)} · SHA{" "}
                          <code className="rounded bg-white px-1 py-0.5 text-[10px]">
                            {sub.proofSha256.slice(0, 12)}
                          </code>
                        </p>

                        {sub.userNote ? (
                          <div className="rounded-lg border border-[#E5E7EB] bg-white px-2.5 py-1.5 text-xs text-[#334155]">
                            <span className="font-semibold text-[#111827]">Catatan: </span>
                            {sub.userNote}
                          </div>
                        ) : null}

                        {sub.status === "rejected" && sub.rejectionReason ? (
                          <p className="text-xs font-medium text-[#BE123C]">
                            Alasan tolak: {sub.rejectionReason}
                          </p>
                        ) : null}
                      </div>
                    </div>

                    {sub.status === "pending" ? (
                      <div className="mt-4 border-t border-[#E5E7EB] pt-3">
                        {isRejectFormOpen ? (
                          <div className="space-y-2.5">
                            <label
                              htmlFor={`reject-reason-${sub.id}`}
                              className="block text-xs font-semibold text-[#111827]"
                            >
                              Alasan Penolakan (tampil ke pengguna)
                            </label>
                            <input
                              id={`reject-reason-${sub.id}`}
                              type="text"
                              maxLength={300}
                              value={rejectReason}
                              onChange={(e) => setRejectReason(e.target.value)}
                              placeholder="Contoh: Komentar & tombol Like belum terlihat jelas di screenshot"
                              className="h-10 w-full rounded-lg border border-[#CBD5E1] bg-white px-3 text-xs text-[#111827] focus:border-[#0F766E] focus:outline-none"
                            />
                            <div className="flex flex-wrap gap-2">
                              <Button
                                type="button"
                                variant="danger"
                                size="sm"
                                disabled={isBusy}
                                onClick={() =>
                                  void handleReviewDecision(sub.id, "reject", rejectReason)
                                }
                                className="min-h-[44px] bg-[#BE123C] text-white hover:bg-[#9F1239] sm:min-h-[36px]"
                              >
                                <span>{isBusy ? "Menolak..." : "Konfirmasi Tolak"}</span>
                              </Button>
                              <Button
                                type="button"
                                variant="secondary"
                                size="sm"
                                disabled={isBusy}
                                onClick={() => {
                                  setRejectingId(null);
                                  setRejectReason("");
                                }}
                                className="min-h-[44px] sm:min-h-[36px]"
                              >
                                <span>Batal</span>
                              </Button>
                            </div>
                          </div>
                        ) : (
                          <div className="flex flex-wrap items-center gap-2">
                            <Button
                              type="button"
                              variant="primary"
                              size="sm"
                              disabled={isBusy}
                              onClick={() => void handleReviewDecision(sub.id, "approve")}
                              className="min-h-[44px] flex-1 sm:min-h-[36px]"
                            >
                              <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                              <span>{isBusy ? "Menyetujui..." : "Setujui (+15 Kredit)"}</span>
                            </Button>
                            <Button
                              type="button"
                              variant="danger"
                              size="sm"
                              disabled={isBusy}
                              onClick={() => {
                                setRejectingId(sub.id);
                                setRejectReason("");
                              }}
                              className="min-h-[44px] sm:min-h-[36px]"
                            >
                              <XCircle className="h-4 w-4" aria-hidden="true" />
                              <span>Tolak</span>
                            </Button>
                          </div>
                        )}
                      </div>
                    ) : null}
                  </article>
                );
              })}
            </div>
          )}
        </section>

        {/* Recent Top-Up Orders Table */}
        <section className="rounded-2xl border border-[#E5E7EB] bg-white p-5 shadow-card sm:p-6">
          <h2 className="text-base font-bold text-[#111827]">
            Riwayat Transaksi Top-Up Terbaru (Midtrans)
          </h2>
          <p className="mt-1 text-xs text-[#5B6779]">
            20 pesanan top-up terbaru lintas pengguna beserta status settlement gateway.
          </p>

          {data.recentOrders.length === 0 ? (
            <div className="mt-4 rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] p-6 text-center text-xs text-[#5B6779]">
              Belum ada pesanan top-up kredit yang dibuat.
            </div>
          ) : (
            <div className="mt-4 overflow-x-auto">
              <table className="w-full min-w-[720px] border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-[#E5E7EB] text-[11px] font-bold uppercase tracking-wide text-[#5B6779]">
                    <th className="py-2.5 pr-4">Order ID</th>
                    <th className="py-2.5 pr-4">Pengguna</th>
                    <th className="py-2.5 pr-4">Paket</th>
                    <th className="py-2.5 pr-4">Nominal</th>
                    <th className="py-2.5 pr-4">Kanal</th>
                    <th className="py-2.5 pr-4">Status</th>
                    <th className="py-2.5">Waktu</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F1F5F9]">
                  {data.recentOrders.map((order) => {
                    const meta = ORDER_STATUS_META[order.status] ?? {
                      label: order.status,
                      variant: "neutral" as const,
                    };
                    return (
                      <tr key={order.id} className="text-[#334155]">
                        <td className="py-3 pr-4 font-mono text-[11px] font-semibold text-[#111827]">
                          {order.orderId}
                        </td>
                        <td className="py-3 pr-4">
                          <div className="font-semibold text-[#111827]">
                            {order.userFullName?.trim() || "Pengguna"}
                          </div>
                          <div className="text-[11px] text-[#5B6779]">{order.userEmail}</div>
                        </td>
                        <td className="py-3 pr-4">
                          <span className="font-semibold text-[#111827]">{order.packageName}</span>{" "}
                          <span className="text-[#0F766E]">
                            (+<span className="tnum-strict">{order.creditsAmount}</span> cr)
                          </span>
                        </td>
                        <td className="py-3 pr-4 font-semibold text-[#111827]">
                          {formatRupiah(order.grossAmountIdr)}
                        </td>
                        <td className="py-3 pr-4 uppercase">{order.paymentType ?? "—"}</td>
                        <td className="py-3 pr-4">
                          <Chip variant={meta.variant}>{meta.label}</Chip>
                        </td>
                        <td className="py-3 text-[#5B6779]">
                          {formatWibDateTime(order.paidAt ?? order.createdAt)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>

      {/* Screenshot Zoom Lightbox */}
      {previewSubmission ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Pratinjau screenshot bukti misi"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
        >
          <div className="relative max-h-[90vh] w-full max-w-3xl overflow-hidden rounded-2xl bg-white shadow-proof">
            <div className="flex items-center justify-between border-b border-[#E5E7EB] px-4 py-3">
              <div className="min-w-0">
                <p className="truncate text-sm font-bold text-[#111827]">
                  Bukti Screenshot · {previewSubmission.userEmail}
                </p>
                <p className="text-xs text-[#5B6779]">
                  {formatWibDateTime(previewSubmission.createdAt)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPreviewSubmission(null)}
                aria-label="Tutup pratinjau screenshot"
                className="inline-flex h-10 w-10 cursor-pointer items-center justify-center rounded-lg text-[#334155] hover:bg-[#F1F5F9]"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>
            <div className="flex max-h-[75vh] items-center justify-center overflow-auto bg-[#0F172A] p-4">
              {/* biome-ignore lint/performance/noImgElement: admin-authenticated binary proof stream */}
              <img
                src={`/api/admin/credits/missions/${encodeURIComponent(previewSubmission.id)}/proof`}
                alt={`Screenshot penuh dari ${previewSubmission.userEmail}`}
                className="max-h-[68vh] w-auto rounded-lg object-contain"
              />
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
