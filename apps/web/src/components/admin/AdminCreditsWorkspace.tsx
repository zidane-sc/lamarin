"use client";

import type {
  AdminMissionSubmissionDto,
  ListAdminCreditOrdersResult,
  ListAdminCreditTransactionsResult,
  ListAdminMissionSubmissionsResult,
  ListAdminReferralsResult,
  MissionSubmissionStatus,
} from "@lamarin/db";
import { CREDIT_PACKAGES } from "@lamarin/db/credits";
import {
  AlertCircle,
  ArrowLeftRight,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Coins,
  CreditCard,
  Download,
  Eye,
  RefreshCw,
  Search,
  Share2,
  ShieldCheck,
  Video,
  X,
  XCircle,
} from "lucide-react";
import { type SyntheticEvent, useCallback, useEffect, useRef, useState } from "react";
import { AdminSubnav } from "@/components/admin/AdminSubnav";
import { Button, buttonVariants } from "@/components/ui/Button";
import { Chip, type ChipVariant } from "@/components/ui/Chip";
import { cn } from "@/components/ui/cn";
import { CREDIT_ORDER_STATUS_META, CREDIT_TX_TYPE_LABELS } from "@/lib/admin/types";

export type AdminCreditsTab = "missions" | "orders" | "transactions" | "referrals";

export interface AdminCreditsWorkspaceProps {
  initialData: ListAdminMissionSubmissionsResult;
  initialTab?: AdminCreditsTab;
  initialLoadError?: boolean;
}

const SUBMISSION_STATUS_META: Readonly<
  Record<MissionSubmissionStatus, { label: string; variant: ChipVariant }>
> = {
  pending: { label: "Menunggu Review", variant: "amber" },
  approved: { label: "Disetujui", variant: "match" },
  rejected: { label: "Ditolak", variant: "rose" },
};

const REFERRAL_STATUS_META: Readonly<Record<string, { label: string; variant: ChipVariant }>> = {
  rewarded: { label: "Reward Cair", variant: "match" },
  pending: { label: "Menunggu", variant: "amber" },
  rejected: { label: "Ditolak", variant: "rose" },
};

function formatWibDateTime(value: Date | string | null | undefined): string {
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
  initialTab = "missions",
  initialLoadError = false,
}: AdminCreditsWorkspaceProps) {
  const [activeTab, setActiveTab] = useState<AdminCreditsTab>(initialTab);

  // Tab 1: Mission Queue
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

  // Tab 2: Full Orders
  const [ordersData, setOrdersData] = useState<ListAdminCreditOrdersResult | null>(null);
  const [ordersLoading, setOrdersLoading] = useState(false);
  const [ordersError, setOrdersError] = useState<string | null>(null);
  const [syncingOrderId, setSyncingOrderId] = useState<string | null>(null);
  const [ordersFilters, setOrdersFilters] = useState({
    q: "",
    status: "all",
    packageKey: "all",
    page: 1,
  });
  const [ordersSearchInput, setOrdersSearchInput] = useState("");

  // Tab 3: Ledger Transactions
  const [txData, setTxData] = useState<ListAdminCreditTransactionsResult | null>(null);
  const [txLoading, setTxLoading] = useState(false);
  const [txError, setTxError] = useState<string | null>(null);
  const [txFilters, setTxFilters] = useState({
    q: "",
    txType: "all",
    page: 1,
  });
  const [txSearchInput, setTxSearchInput] = useState("");

  // Tab 4: Referrals
  const [referralsData, setReferralsData] = useState<ListAdminReferralsResult | null>(null);
  const [referralsLoading, setReferralsLoading] = useState(false);
  const [referralsError, setReferralsError] = useState<string | null>(null);
  const [referralsFilters, setReferralsFilters] = useState({
    q: "",
    status: "all",
    page: 1,
  });
  const [referralsSearchInput, setReferralsSearchInput] = useState("");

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

  const fetchOrders = useCallback(async (nextFilters: typeof ordersFilters) => {
    setOrdersLoading(true);
    setOrdersError(null);
    try {
      const params = new URLSearchParams();
      if (nextFilters.q.trim()) {
        params.set("q", nextFilters.q.trim());
      }
      if (nextFilters.status !== "all") {
        params.set("status", nextFilters.status);
      }
      if (nextFilters.packageKey !== "all") {
        params.set("packageKey", nextFilters.packageKey);
      }
      params.set("page", String(nextFilters.page));
      params.set("limit", "25");

      const res = await fetch(`/api/admin/credits/orders?${params.toString()}`, {
        method: "GET",
        cache: "no-store",
      });
      const json = (await res.json().catch(() => null)) as {
        data?: ListAdminCreditOrdersResult;
        error?: { message?: string };
      } | null;

      if (!res.ok || !json?.data) {
        throw new Error(json?.error?.message ?? "Gagal memuat daftar pesanan top-up.");
      }
      setOrdersData(json.data);
      setOrdersFilters(nextFilters);
    } catch (err) {
      setOrdersError(err instanceof Error ? err.message : "Gagal memuat daftar order.");
    } finally {
      setOrdersLoading(false);
    }
  }, []);

  const fetchTransactions = useCallback(async (nextFilters: typeof txFilters) => {
    setTxLoading(true);
    setTxError(null);
    try {
      const params = new URLSearchParams();
      if (nextFilters.q.trim()) {
        params.set("q", nextFilters.q.trim());
      }
      if (nextFilters.txType !== "all") {
        params.set("txType", nextFilters.txType);
      }
      params.set("page", String(nextFilters.page));
      params.set("limit", "25");

      const res = await fetch(`/api/admin/credits/transactions?${params.toString()}`, {
        method: "GET",
        cache: "no-store",
      });
      const json = (await res.json().catch(() => null)) as {
        data?: ListAdminCreditTransactionsResult;
        error?: { message?: string };
      } | null;

      if (!res.ok || !json?.data) {
        throw new Error(json?.error?.message ?? "Gagal memuat mutasi kredit.");
      }
      setTxData(json.data);
      setTxFilters(nextFilters);
    } catch (err) {
      setTxError(err instanceof Error ? err.message : "Gagal memuat ledger kredit.");
    } finally {
      setTxLoading(false);
    }
  }, []);

  const fetchReferrals = useCallback(async (nextFilters: typeof referralsFilters) => {
    setReferralsLoading(true);
    setReferralsError(null);
    try {
      const params = new URLSearchParams();
      if (nextFilters.q.trim()) {
        params.set("q", nextFilters.q.trim());
      }
      if (nextFilters.status !== "all") {
        params.set("status", nextFilters.status);
      }
      params.set("page", String(nextFilters.page));
      params.set("limit", "25");

      const res = await fetch(`/api/admin/credits/referrals?${params.toString()}`, {
        method: "GET",
        cache: "no-store",
      });
      const json = (await res.json().catch(() => null)) as {
        data?: ListAdminReferralsResult;
        error?: { message?: string };
      } | null;

      if (!res.ok || !json?.data) {
        throw new Error(json?.error?.message ?? "Gagal memuat daftar referral.");
      }
      setReferralsData(json.data);
      setReferralsFilters(nextFilters);
    } catch (err) {
      setReferralsError(err instanceof Error ? err.message : "Gagal memuat referral.");
    } finally {
      setReferralsLoading(false);
    }
  }, []);

  const handleSelectTab = useCallback(
    (nextTab: AdminCreditsTab) => {
      setActiveTab(nextTab);
      if (typeof window !== "undefined") {
        const nextUrl =
          nextTab === "missions"
            ? window.location.pathname
            : `${window.location.pathname}?tab=${encodeURIComponent(nextTab)}`;
        window.history.replaceState(null, "", nextUrl);
      }
      if (nextTab === "orders" && !ordersData && !ordersLoading) {
        void fetchOrders(ordersFilters);
      } else if (nextTab === "transactions" && !txData && !txLoading) {
        void fetchTransactions(txFilters);
      } else if (nextTab === "referrals" && !referralsData && !referralsLoading) {
        void fetchReferrals(referralsFilters);
      }
    },
    [
      fetchOrders,
      fetchReferrals,
      fetchTransactions,
      ordersData,
      ordersFilters,
      ordersLoading,
      referralsData,
      referralsFilters,
      referralsLoading,
      txData,
      txFilters,
      txLoading,
    ],
  );

  async function handleSyncOrderStatus(orderId: string) {
    if (syncingOrderId) {
      return;
    }
    setSyncingOrderId(orderId);
    setFeedback(null);
    try {
      const res = await fetch(`/api/admin/credits/orders/${encodeURIComponent(orderId)}/sync`, {
        method: "POST",
      });
      const json = (await res.json().catch(() => null)) as {
        data?: { statusMessage?: string };
        error?: { message?: string };
      } | null;

      if (!res.ok || !json?.data) {
        throw new Error(json?.error?.message ?? "Gagal menyinkronkan status Midtrans.");
      }

      setFeedback({
        tone: "match",
        message: json.data.statusMessage ?? `Status pesanan ${orderId} diperbarui.`,
      });
      await fetchOrders(ordersFilters);
    } catch (err) {
      setFeedback({
        tone: "danger",
        message: err instanceof Error ? err.message : "Gagal menyinkronkan status pesanan.",
      });
    } finally {
      setSyncingOrderId(null);
    }
  }

  const initialTabLoadedRef = useRef(false);
  useEffect(() => {
    if (initialTabLoadedRef.current) {
      return;
    }
    initialTabLoadedRef.current = true;
    if (initialTab === "orders") {
      void fetchOrders({ q: "", status: "all", packageKey: "all", page: 1 });
    } else if (initialTab === "transactions") {
      void fetchTransactions({ q: "", txType: "all", page: 1 });
    } else if (initialTab === "referrals") {
      void fetchReferrals({ q: "", status: "all", page: 1 });
    }
  }, [fetchOrders, fetchReferrals, fetchTransactions, initialTab]);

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

  function handleRefreshActiveTab() {
    if (activeTab === "missions") {
      void refreshQueue(statusFilter);
    } else if (activeTab === "orders") {
      void fetchOrders(ordersFilters);
    } else if (activeTab === "transactions") {
      void fetchTransactions(txFilters);
    } else {
      void fetchReferrals(referralsFilters);
    }
  }

  const ordersCsvParams = new URLSearchParams();
  if (ordersFilters.q.trim()) {
    ordersCsvParams.set("q", ordersFilters.q.trim());
  }
  if (ordersFilters.status !== "all") {
    ordersCsvParams.set("status", ordersFilters.status);
  }
  if (ordersFilters.packageKey !== "all") {
    ordersCsvParams.set("packageKey", ordersFilters.packageKey);
  }
  ordersCsvParams.set("format", "csv");
  const ordersCsvHref = `/api/admin/credits/orders?${ordersCsvParams.toString()}`;

  const isAnyBusy = isRefreshing || ordersLoading || txLoading || referralsLoading;

  return (
    <div className="bg-[#F5F7FA] pb-14">
      <section className="border-b border-[#E5E7EB] bg-white">
        <div className="mx-auto w-full max-w-[1640px] px-4 py-5 sm:px-5 lg:px-6">
          <div className="flex flex-col justify-between gap-5 lg:flex-row lg:items-end">
            <div className="max-w-2xl min-w-0">
              <Chip variant="teal">Operasional Kredit, Order &amp; Referral</Chip>
              <h1 className="mt-3 text-2xl font-extrabold tracking-tight text-[#111827] sm:text-3xl">
                Review Misi, Order Midtrans, Ledger &amp; Referral
              </h1>
              <p className="mt-2 text-sm leading-relaxed text-[#5B6779]">
                Verifikasi bukti misi YouTube, telusuri seluruh transaksi pembayaran Midtrans, audit
                ledger mutasi kredit global, dan pantau klaim referral.
              </p>
            </div>

            <div className="flex shrink-0 items-center gap-2.5">
              <Button
                type="button"
                variant="secondary"
                size="md"
                disabled={isAnyBusy}
                onClick={handleRefreshActiveTab}
                className="min-h-[44px]"
              >
                <RefreshCw
                  className={cn("h-4 w-4", isAnyBusy ? "animate-spin" : "")}
                  aria-hidden="true"
                />
                <span>{isAnyBusy ? "Menyegarkan..." : "Segarkan Data"}</span>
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

        {/* Main Tabbed Container */}
        <section className="rounded-2xl border border-[#E5E7EB] bg-white shadow-card">
          <div className="border-b border-[#E5E7EB] px-4 py-3 sm:px-6">
            <div
              role="tablist"
              aria-label="Sub-modul kredit admin"
              className="flex flex-wrap gap-2"
            >
              {(
                [
                  {
                    key: "missions",
                    label: "Antrean Bukti Misi",
                    icon: Video,
                    badge: data.summary.pendingCount,
                  },
                  { key: "orders", label: "Order Top-Up Midtrans", icon: CreditCard },
                  { key: "transactions", label: "Ledger Mutasi Kredit", icon: ArrowLeftRight },
                  { key: "referrals", label: "Program Referral", icon: Share2 },
                ] as const
              ).map((tab) => {
                const Icon = tab.icon;
                const active = activeTab === tab.key;
                return (
                  <button
                    key={tab.key}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => handleSelectTab(tab.key)}
                    className={cn(
                      "inline-flex min-h-[42px] cursor-pointer items-center gap-2 rounded-lg px-3.5 text-xs font-semibold transition-colors sm:text-sm",
                      active
                        ? "bg-[#0F766E] text-white"
                        : "bg-[#F1F5F9] text-[#334155] hover:bg-[#E2E8F0]",
                    )}
                  >
                    <Icon className="h-4 w-4" aria-hidden="true" />
                    <span>{tab.label}</span>
                    {"badge" in tab && typeof tab.badge === "number" && tab.badge > 0 ? (
                      <span
                        className={cn(
                          "tnum-strict rounded-full px-2 py-0.5 text-[11px] font-bold",
                          active ? "bg-white/20 text-white" : "bg-[#FFFBEB] text-[#B45309]",
                        )}
                      >
                        {tab.badge}
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </div>
          </div>

          {/* TAB 1: MISSIONS */}
          {activeTab === "missions" ? (
            <div className="space-y-6 p-5 sm:p-6">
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
                <div className="rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] p-8 text-center">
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
                <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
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

              {/* Quick Preview Recent Top-Ups */}
              {data.recentOrders.length > 0 ? (
                <div className="border-t border-[#E5E7EB] pt-5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-bold text-[#111827]">
                        Ringkasan Pesanan Top-Up Terbaru
                      </h3>
                      <p className="text-xs text-[#5B6779]">
                        Buka tab Order Top-Up Midtrans untuk filter lengkap &amp; ekspor CSV.
                      </p>
                    </div>
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      onClick={() => handleSelectTab("orders")}
                      className="min-h-[36px]"
                    >
                      Lihat Semua Order
                    </Button>
                  </div>
                </div>
              ) : null}
            </div>
          ) : null}

          {/* TAB 2: ORDERS */}
          {activeTab === "orders" ? (
            <div className="space-y-5 p-5 sm:p-6">
              <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
                <div>
                  <h2 className="text-base font-bold text-[#111827]">
                    Semua Pesanan Top-Up Kredit (Midtrans)
                  </h2>
                  <p className="mt-0.5 text-xs text-[#5B6779]">
                    Pantau status settlement pembayaran, filter per paket, dan unduh laporan CSV.
                  </p>
                </div>

                <a
                  href={ordersCsvHref}
                  download="lamarin-credit-orders.csv"
                  className={buttonVariants({
                    variant: "primary",
                    size: "sm",
                    className: "min-h-[40px]",
                  })}
                >
                  <Download className="h-4 w-4" aria-hidden="true" />
                  <span>Ekspor CSV Order</span>
                </a>
              </div>

              {ordersData ? (
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <div className="rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] p-3">
                    <span className="text-[11px] font-medium text-[#5B6779]">Total Pesanan</span>
                    <p className="tnum-strict mt-1 text-lg font-extrabold text-[#111827]">
                      {ordersData.summary.totalOrders}
                    </p>
                  </div>
                  <div className="rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] p-3">
                    <span className="text-[11px] font-medium text-[#5B6779]">Lunas</span>
                    <p className="tnum-strict mt-1 text-lg font-extrabold text-[#15803D]">
                      {ordersData.summary.paidOrders}
                    </p>
                  </div>
                  <div className="rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] p-3">
                    <span className="text-[11px] font-medium text-[#5B6779]">Menunggu</span>
                    <p className="tnum-strict mt-1 text-lg font-extrabold text-[#B45309]">
                      {ordersData.summary.pendingOrders}
                    </p>
                  </div>
                  <div className="rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] p-3">
                    <span className="text-[11px] font-medium text-[#5B6779]">Total Revenue</span>
                    <p className="mt-1 text-lg font-extrabold text-[#15803D]">
                      {formatRupiah(ordersData.summary.totalRevenueIdr)}
                    </p>
                  </div>
                </div>
              ) : null}

              <form
                onSubmit={(e: SyntheticEvent<HTMLFormElement>) => {
                  e.preventDefault();
                  void fetchOrders({ ...ordersFilters, q: ordersSearchInput.trim(), page: 1 });
                }}
                className="flex flex-col gap-2.5 lg:flex-row"
              >
                <div className="relative min-w-0 flex-1">
                  <Search
                    className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[#94A3B8]"
                    aria-hidden="true"
                  />
                  <input
                    type="search"
                    aria-label="Cari order ID, email, atau nama pengguna"
                    value={ordersSearchInput}
                    onChange={(e) => setOrdersSearchInput(e.target.value)}
                    placeholder="Cari Order ID, email, atau nama pengguna..."
                    className="min-h-[42px] w-full rounded-lg border border-[#CBD5E1] bg-white pr-3 pl-10 text-sm text-[#111827]"
                  />
                </div>
                <div className="flex flex-wrap gap-2">
                  <select
                    aria-label="Filter status order"
                    value={ordersFilters.status}
                    onChange={(e) =>
                      void fetchOrders({ ...ordersFilters, status: e.target.value, page: 1 })
                    }
                    className="min-h-[42px] rounded-lg border border-[#CBD5E1] bg-white px-3 text-xs font-medium text-[#111827]"
                  >
                    <option value="all">Semua Status</option>
                    {Object.entries(CREDIT_ORDER_STATUS_META).map(([key, meta]) => (
                      <option key={key} value={key}>
                        {meta.label}
                      </option>
                    ))}
                  </select>

                  <select
                    aria-label="Filter paket kredit"
                    value={ordersFilters.packageKey}
                    onChange={(e) =>
                      void fetchOrders({ ...ordersFilters, packageKey: e.target.value, page: 1 })
                    }
                    className="min-h-[42px] rounded-lg border border-[#CBD5E1] bg-white px-3 text-xs font-medium text-[#111827]"
                  >
                    <option value="all">Semua Paket</option>
                    {Object.values(CREDIT_PACKAGES).map((pkg) => (
                      <option key={pkg.key} value={pkg.key}>
                        {pkg.name} ({pkg.credits} cr)
                      </option>
                    ))}
                  </select>

                  <Button type="submit" variant="primary" size="sm" className="min-h-[42px]">
                    Cari
                  </Button>
                </div>
              </form>

              {ordersError ? (
                <div
                  role="alert"
                  className="rounded-xl border border-[#FECDD3] bg-[#FFF1F2] p-4 text-xs text-[#BE123C]"
                >
                  {ordersError}
                </div>
              ) : null}

              {ordersLoading ? (
                <div className="space-y-2.5">
                  <div className="h-14 animate-pulse rounded-xl bg-[#F1F5F9]" />
                  <div className="h-14 animate-pulse rounded-xl bg-[#F1F5F9]" />
                  <div className="h-14 animate-pulse rounded-xl bg-[#F1F5F9]" />
                </div>
              ) : !ordersData || ordersData.items.length === 0 ? (
                <div className="rounded-xl border border-dashed border-[#CBD5E1] bg-[#F9FAFB] p-8 text-center text-xs text-[#5B6779]">
                  Tidak ada order top-up yang cocok dengan filter saat ini.
                </div>
              ) : (
                <>
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[780px] border-collapse text-left text-xs">
                      <thead>
                        <tr className="border-b border-[#E5E7EB] text-[11px] font-bold uppercase tracking-wide text-[#5B6779]">
                          <th className="py-2.5 pr-4">Order ID</th>
                          <th className="py-2.5 pr-4">Pengguna</th>
                          <th className="py-2.5 pr-4">Paket</th>
                          <th className="py-2.5 pr-4">Nominal</th>
                          <th className="py-2.5 pr-4">Kanal</th>
                          <th className="py-2.5 pr-4">Status</th>
                          <th className="py-2.5 pr-4">Waktu</th>
                          <th className="py-2.5 text-right">Aksi</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#F1F5F9]">
                        {ordersData.items.map((order) => {
                          const meta = CREDIT_ORDER_STATUS_META[order.status] ?? {
                            label: order.status,
                            variant: "neutral" as const,
                          };
                          const canSync = order.status === "created" || order.status === "pending";
                          const isSyncing = syncingOrderId === order.orderId;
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
                                <span className="font-semibold text-[#111827]">
                                  {order.packageName}
                                </span>{" "}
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
                              <td className="py-3 pr-4 text-[#5B6779]">
                                {formatWibDateTime(order.paidAt ?? order.createdAt)}
                              </td>
                              <td className="py-3 text-right">
                                {canSync ? (
                                  <Button
                                    type="button"
                                    variant="secondary"
                                    size="sm"
                                    disabled={syncingOrderId !== null}
                                    onClick={() => void handleSyncOrderStatus(order.orderId)}
                                    className="min-h-[34px]"
                                  >
                                    <RefreshCw
                                      className={cn("h-3.5 w-3.5", isSyncing && "animate-spin")}
                                      aria-hidden="true"
                                    />
                                    <span>{isSyncing ? "Sync..." : "Sync Midtrans"}</span>
                                  </Button>
                                ) : (
                                  <span className="text-[11px] text-[#94A3B8]">—</span>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>

                  {ordersData.totalPages > 1 ? (
                    <div className="flex items-center justify-between border-t border-[#E5E7EB] pt-3 text-xs text-[#5B6779]">
                      <span>
                        Halaman{" "}
                        <span className="tnum-strict font-bold text-[#111827]">
                          {ordersData.page}
                        </span>{" "}
                        /{" "}
                        <span className="tnum-strict font-bold text-[#111827]">
                          {ordersData.totalPages}
                        </span>{" "}
                        (<span className="tnum-strict">{ordersData.totalCount}</span> order)
                      </span>
                      <div className="flex gap-2">
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          disabled={ordersData.page <= 1}
                          onClick={() =>
                            void fetchOrders({ ...ordersFilters, page: ordersData.page - 1 })
                          }
                          className="min-h-[36px]"
                        >
                          <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                          <span>Sebelumnya</span>
                        </Button>
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          disabled={ordersData.page >= ordersData.totalPages}
                          onClick={() =>
                            void fetchOrders({ ...ordersFilters, page: ordersData.page + 1 })
                          }
                          className="min-h-[36px]"
                        >
                          <span>Berikutnya</span>
                          <ChevronRight className="h-4 w-4" aria-hidden="true" />
                        </Button>
                      </div>
                    </div>
                  ) : null}
                </>
              )}
            </div>
          ) : null}

          {/* TAB 3: TRANSACTIONS LEDGER */}
          {activeTab === "transactions" ? (
            <div className="space-y-5 p-5 sm:p-6">
              <div>
                <h2 className="text-base font-bold text-[#111827]">Ledger Mutasi Kredit Global</h2>
                <p className="mt-0.5 text-xs text-[#5B6779]">
                  Jejak setiap perubahan saldo kredit: bonus verifikasi, misi, check-in, referral,
                  top-up, pemakaian AI, dan penyesuaian admin.
                </p>
              </div>

              <form
                onSubmit={(e: SyntheticEvent<HTMLFormElement>) => {
                  e.preventDefault();
                  void fetchTransactions({ ...txFilters, q: txSearchInput.trim(), page: 1 });
                }}
                className="flex flex-col gap-2.5 lg:flex-row"
              >
                <div className="relative min-w-0 flex-1">
                  <Search
                    className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[#94A3B8]"
                    aria-hidden="true"
                  />
                  <input
                    type="search"
                    aria-label="Cari email, nama, atau keterangan mutasi"
                    value={txSearchInput}
                    onChange={(e) => setTxSearchInput(e.target.value)}
                    placeholder="Cari email pengguna, nama, atau keterangan transaksi..."
                    className="min-h-[42px] w-full rounded-lg border border-[#CBD5E1] bg-white pr-3 pl-10 text-sm text-[#111827]"
                  />
                </div>
                <div className="flex flex-wrap gap-2">
                  <select
                    aria-label="Filter tipe transaksi kredit"
                    value={txFilters.txType}
                    onChange={(e) =>
                      void fetchTransactions({ ...txFilters, txType: e.target.value, page: 1 })
                    }
                    className="min-h-[42px] rounded-lg border border-[#CBD5E1] bg-white px-3 text-xs font-medium text-[#111827]"
                  >
                    <option value="all">Semua Tipe Mutasi</option>
                    {Object.entries(CREDIT_TX_TYPE_LABELS).map(([key, label]) => (
                      <option key={key} value={key}>
                        {label}
                      </option>
                    ))}
                  </select>
                  <Button type="submit" variant="primary" size="sm" className="min-h-[42px]">
                    Cari
                  </Button>
                </div>
              </form>

              {txError ? (
                <div
                  role="alert"
                  className="rounded-xl border border-[#FECDD3] bg-[#FFF1F2] p-4 text-xs text-[#BE123C]"
                >
                  {txError}
                </div>
              ) : null}

              {txLoading ? (
                <div className="space-y-2.5">
                  <div className="h-14 animate-pulse rounded-xl bg-[#F1F5F9]" />
                  <div className="h-14 animate-pulse rounded-xl bg-[#F1F5F9]" />
                  <div className="h-14 animate-pulse rounded-xl bg-[#F1F5F9]" />
                </div>
              ) : !txData || txData.items.length === 0 ? (
                <div className="rounded-xl border border-dashed border-[#CBD5E1] bg-[#F9FAFB] p-8 text-center text-xs text-[#5B6779]">
                  Belum ada mutasi kredit yang cocok dengan filter.
                </div>
              ) : (
                <>
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[760px] border-collapse text-left text-xs">
                      <thead>
                        <tr className="border-b border-[#E5E7EB] text-[11px] font-bold uppercase tracking-wide text-[#5B6779]">
                          <th className="py-2.5 pr-4">Waktu</th>
                          <th className="py-2.5 pr-4">Pengguna</th>
                          <th className="py-2.5 pr-4">Tipe</th>
                          <th className="py-2.5 pr-4">Keterangan</th>
                          <th className="py-2.5 pr-4 text-right">Perubahan</th>
                          <th className="py-2.5 text-right">Saldo Akhir</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#F1F5F9]">
                        {txData.items.map((tx) => (
                          <tr key={tx.id} className="text-[#334155]">
                            <td className="py-3 pr-4 whitespace-nowrap text-[#5B6779]">
                              {formatWibDateTime(tx.createdAt)}
                            </td>
                            <td className="py-3 pr-4">
                              <div className="font-semibold text-[#111827]">
                                {tx.userFullName?.trim() || "Pengguna"}
                              </div>
                              <div className="text-[11px] text-[#5B6779]">{tx.userEmail}</div>
                            </td>
                            <td className="py-3 pr-4">
                              <Chip variant={tx.amount >= 0 ? "teal" : "neutral"}>
                                {CREDIT_TX_TYPE_LABELS[tx.txType] ?? tx.txType}
                              </Chip>
                            </td>
                            <td className="max-w-xs py-3 pr-4 text-[#334155]">{tx.description}</td>
                            <td className="py-3 pr-4 text-right">
                              <span
                                className={cn(
                                  "tnum-strict font-extrabold",
                                  tx.amount >= 0 ? "text-[#15803D]" : "text-[#BE123C]",
                                )}
                              >
                                {tx.amount >= 0 ? `+${tx.amount}` : tx.amount}
                              </span>
                            </td>
                            <td className="tnum-strict py-3 text-right font-bold text-[#111827]">
                              {tx.balanceAfter}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  {txData.totalPages > 1 ? (
                    <div className="flex items-center justify-between border-t border-[#E5E7EB] pt-3 text-xs text-[#5B6779]">
                      <span>
                        Halaman{" "}
                        <span className="tnum-strict font-bold text-[#111827]">{txData.page}</span>{" "}
                        /{" "}
                        <span className="tnum-strict font-bold text-[#111827]">
                          {txData.totalPages}
                        </span>
                      </span>
                      <div className="flex gap-2">
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          disabled={txData.page <= 1}
                          onClick={() =>
                            void fetchTransactions({ ...txFilters, page: txData.page - 1 })
                          }
                          className="min-h-[36px]"
                        >
                          Sebelumnya
                        </Button>
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          disabled={txData.page >= txData.totalPages}
                          onClick={() =>
                            void fetchTransactions({ ...txFilters, page: txData.page + 1 })
                          }
                          className="min-h-[36px]"
                        >
                          Berikutnya
                        </Button>
                      </div>
                    </div>
                  ) : null}
                </>
              )}
            </div>
          ) : null}

          {/* TAB 4: REFERRALS */}
          {activeTab === "referrals" ? (
            <div className="space-y-5 p-5 sm:p-6">
              <div>
                <h2 className="text-base font-bold text-[#111827]">
                  Audit Klaim Kode Referral Pengguna
                </h2>
                <p className="mt-0.5 text-xs text-[#5B6779]">
                  Pantau undangan antar-pengguna, status pencairan reward, dan deteksi kanonik email
                  ganda.
                </p>
              </div>

              {referralsData ? (
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <div className="rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] p-3">
                    <span className="text-[11px] font-medium text-[#5B6779]">Total Referral</span>
                    <p className="tnum-strict mt-1 text-lg font-extrabold text-[#111827]">
                      {referralsData.summary.total}
                    </p>
                  </div>
                  <div className="rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] p-3">
                    <span className="text-[11px] font-medium text-[#5B6779]">Reward Cair</span>
                    <p className="tnum-strict mt-1 text-lg font-extrabold text-[#15803D]">
                      {referralsData.summary.rewarded}
                    </p>
                  </div>
                  <div className="rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] p-3">
                    <span className="text-[11px] font-medium text-[#5B6779]">Menunggu</span>
                    <p className="tnum-strict mt-1 text-lg font-extrabold text-[#B45309]">
                      {referralsData.summary.pending}
                    </p>
                  </div>
                  <div className="rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] p-3">
                    <span className="text-[11px] font-medium text-[#5B6779]">Ditolak</span>
                    <p className="tnum-strict mt-1 text-lg font-extrabold text-[#BE123C]">
                      {referralsData.summary.rejected}
                    </p>
                  </div>
                </div>
              ) : null}

              <form
                onSubmit={(e: SyntheticEvent<HTMLFormElement>) => {
                  e.preventDefault();
                  void fetchReferrals({
                    ...referralsFilters,
                    q: referralsSearchInput.trim(),
                    page: 1,
                  });
                }}
                className="flex flex-col gap-2.5 lg:flex-row"
              >
                <div className="relative min-w-0 flex-1">
                  <Search
                    className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[#94A3B8]"
                    aria-hidden="true"
                  />
                  <input
                    type="search"
                    aria-label="Cari kode referral atau email pengundang"
                    value={referralsSearchInput}
                    onChange={(e) => setReferralsSearchInput(e.target.value)}
                    placeholder="Cari kode referral, email pengundang, atau email terundang..."
                    className="min-h-[42px] w-full rounded-lg border border-[#CBD5E1] bg-white pr-3 pl-10 text-sm text-[#111827]"
                  />
                </div>
                <div className="flex flex-wrap gap-2">
                  <select
                    aria-label="Filter status referral"
                    value={referralsFilters.status}
                    onChange={(e) =>
                      void fetchReferrals({ ...referralsFilters, status: e.target.value, page: 1 })
                    }
                    className="min-h-[42px] rounded-lg border border-[#CBD5E1] bg-white px-3 text-xs font-medium text-[#111827]"
                  >
                    <option value="all">Semua Status</option>
                    <option value="rewarded">Reward Cair</option>
                    <option value="pending">Menunggu</option>
                    <option value="rejected">Ditolak</option>
                  </select>
                  <Button type="submit" variant="primary" size="sm" className="min-h-[42px]">
                    Cari
                  </Button>
                </div>
              </form>

              {referralsError ? (
                <div
                  role="alert"
                  className="rounded-xl border border-[#FECDD3] bg-[#FFF1F2] p-4 text-xs text-[#BE123C]"
                >
                  {referralsError}
                </div>
              ) : null}

              {referralsLoading ? (
                <div className="space-y-2.5">
                  <div className="h-14 animate-pulse rounded-xl bg-[#F1F5F9]" />
                  <div className="h-14 animate-pulse rounded-xl bg-[#F1F5F9]" />
                </div>
              ) : !referralsData || referralsData.items.length === 0 ? (
                <div className="rounded-xl border border-dashed border-[#CBD5E1] bg-[#F9FAFB] p-8 text-center text-xs text-[#5B6779]">
                  Belum ada catatan referral yang cocok dengan filter.
                </div>
              ) : (
                <>
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[760px] border-collapse text-left text-xs">
                      <thead>
                        <tr className="border-b border-[#E5E7EB] text-[11px] font-bold uppercase tracking-wide text-[#5B6779]">
                          <th className="py-2.5 pr-4">Kode</th>
                          <th className="py-2.5 pr-4">Pengundang (Inviter)</th>
                          <th className="py-2.5 pr-4">Terundang (Invitee)</th>
                          <th className="py-2.5 pr-4">Reward Kredit</th>
                          <th className="py-2.5 pr-4">Status</th>
                          <th className="py-2.5">Waktu</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#F1F5F9]">
                        {referralsData.items.map((refItem) => {
                          const meta = REFERRAL_STATUS_META[refItem.status] ?? {
                            label: refItem.status,
                            variant: "neutral" as const,
                          };
                          return (
                            <tr key={refItem.id} className="text-[#334155]">
                              <td className="py-3 pr-4 font-mono text-[11px] font-bold text-[#0F766E]">
                                {refItem.referralCodeUsed}
                              </td>
                              <td className="py-3 pr-4">
                                <div className="font-semibold text-[#111827]">
                                  {refItem.inviterFullName?.trim() || "Pengguna"}
                                </div>
                                <div className="text-[11px] text-[#5B6779]">
                                  {refItem.inviterEmail}
                                </div>
                              </td>
                              <td className="py-3 pr-4">
                                <div className="font-semibold text-[#111827]">
                                  {refItem.inviteeFullName?.trim() || "Pengguna"}
                                </div>
                                <div className="text-[11px] text-[#5B6779]">
                                  {refItem.inviteeEmail}
                                </div>
                              </td>
                              <td className="py-3 pr-4">
                                <span className="font-semibold text-[#15803D]">
                                  +<span className="tnum-strict">{refItem.inviterCredits}</span>
                                </span>{" "}
                                / +<span className="tnum-strict">{refItem.inviteeCredits}</span> cr
                              </td>
                              <td className="py-3 pr-4">
                                <Chip variant={meta.variant}>{meta.label}</Chip>
                              </td>
                              <td className="py-3 text-[#5B6779]">
                                {formatWibDateTime(refItem.rewardedAt ?? refItem.createdAt)}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>

                  {referralsData.totalPages > 1 ? (
                    <div className="flex items-center justify-between border-t border-[#E5E7EB] pt-3 text-xs text-[#5B6779]">
                      <span>
                        Halaman{" "}
                        <span className="tnum-strict font-bold text-[#111827]">
                          {referralsData.page}
                        </span>{" "}
                        /{" "}
                        <span className="tnum-strict font-bold text-[#111827]">
                          {referralsData.totalPages}
                        </span>
                      </span>
                      <div className="flex gap-2">
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          disabled={referralsData.page <= 1}
                          onClick={() =>
                            void fetchReferrals({
                              ...referralsFilters,
                              page: referralsData.page - 1,
                            })
                          }
                          className="min-h-[36px]"
                        >
                          Sebelumnya
                        </Button>
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          disabled={referralsData.page >= referralsData.totalPages}
                          onClick={() =>
                            void fetchReferrals({
                              ...referralsFilters,
                              page: referralsData.page + 1,
                            })
                          }
                          className="min-h-[36px]"
                        >
                          Berikutnya
                        </Button>
                      </div>
                    </div>
                  ) : null}
                </>
              )}
            </div>
          ) : null}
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
