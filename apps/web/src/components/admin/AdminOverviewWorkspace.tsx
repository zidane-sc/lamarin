"use client";

import type { AdminAnalyticsDashboardDto, AnalyticsRangeDays } from "@lamarin/db";
import {
  Activity,
  AlertCircle,
  AlertTriangle,
  ArrowUpRight,
  BriefcaseBusiness,
  Check,
  CheckCircle2,
  Coins,
  Cpu,
  CreditCard,
  Database,
  FileText,
  Layers,
  MapPin,
  MessageSquareText,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  TrendingUp,
  Users,
} from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { AdminSubnav } from "@/components/admin/AdminSubnav";
import { Button } from "@/components/ui/Button";
import { Chip, type ChipVariant } from "@/components/ui/Chip";
import { cn } from "@/components/ui/cn";
import { CREDIT_ORDER_STATUS_META, CREDIT_TX_TYPE_LABELS } from "@/lib/admin/types";
import {
  CLUSTER_META,
  EMPLOYMENT_TYPE_LABELS,
  EXPERIENCE_LEVEL_LABELS,
  getPortalDisplayLabel,
  WORK_MODE_LABELS,
} from "@/lib/catalog/format";

export interface AdminOverviewWorkspaceProps {
  initialAnalytics: AdminAnalyticsDashboardDto;
  initialLoadError?: boolean;
}

type TrendMetricView = "engagement" | "growth" | "revenue";

const PACKAGE_DISPLAY_NAMES: Readonly<Record<string, string>> = {
  mini: "Paket Mini",
  starter: "Paket Starter",
  pejuang: "Paket Pejuang Kerja",
  allout: "Paket All-Out Karier",
};

const TRACKER_STATUS_LABELS: Readonly<
  Record<string, { label: string; barColor: string; variant: ChipVariant }>
> = {
  saved: { label: "Disimpan", barColor: "#64748B", variant: "neutral" },
  applied: { label: "Sudah Melamar", barColor: "#0F766E", variant: "teal" },
  interview: { label: "Wawancara", barColor: "#F59E0B", variant: "amber" },
  offer: { label: "Penawaran", barColor: "#15803D", variant: "match" },
  rejected: { label: "Ditolak", barColor: "#BE123C", variant: "rose" },
};

const MISSION_KEY_LABELS: Readonly<Record<string, string>> = {
  signup_verified: "Bonus Daftar & Verifikasi",
  complete_profile: "Lengkapi Preferensi Profil",
  share_cv_score: "Bagikan Skor CV",
  youtube_engagement: "Misi YouTube LamarIn",
  daily_checkin: "Check-In Harian",
};

function formatRupiah(amount: number): string {
  return `Rp ${new Intl.NumberFormat("id-ID").format(Math.round(amount))}`;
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
    return `${new Intl.DateTimeFormat("id-ID", {
      day: "numeric",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      timeZone: "Asia/Jakarta",
    }).format(new Date(timestamp))} WIB`;
  } catch {
    return null;
  }
}

function formatShortDateId(dateIso: string): string {
  const ts = Date.parse(`${dateIso}T00:00:00Z`);
  if (!Number.isFinite(ts)) {
    return dateIso;
  }
  return new Intl.DateTimeFormat("id-ID", {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  }).format(new Date(ts));
}

const SUPABASE_FREE_DB_MB = 500;
const SUPABASE_FREE_STORAGE_MB = 1024;
const BREVO_FREE_DAILY_SIGNUP_PROXY = 300;

function computePercent(part: number, total: number): number {
  if (total <= 0) {
    return 0;
  }
  return Math.round((part / total) * 1000) / 10;
}

function bytesToMb(bytes: number): number {
  return Math.round((bytes / (1024 * 1024)) * 10) / 10;
}

function getQuotaStatusTone(pct: number): {
  variant: ChipVariant;
  barColor: string;
  label: string;
} {
  if (pct >= 92) {
    return { variant: "rose", barColor: "#BE123C", label: "Kritis" };
  }
  if (pct >= 80) {
    return { variant: "amber", barColor: "#F59E0B", label: "Waspada" };
  }
  return { variant: "match", barColor: "#15803D", label: "Aman" };
}

function QuotaProgressCard({
  title,
  pct,
  valueText,
  subtext,
  unavailable,
}: {
  title: string;
  pct: number;
  valueText: string;
  subtext?: string;
  unavailable?: boolean;
}) {
  const tone = getQuotaStatusTone(pct);
  const barWidth = unavailable ? 0 : Math.min(100, Math.max(pct > 0 ? 2 : 0, pct));

  return (
    <div className="rounded-lg border border-[#E5E7EB] bg-white p-3">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold text-[#111827]">{title}</span>
        <Chip variant={unavailable ? "neutral" : tone.variant}>
          <span>{unavailable ? "N/A" : tone.label}</span>
          {!unavailable ? (
            <span className="tnum-strict font-bold">{Math.min(100, Math.round(pct))}%</span>
          ) : null}
        </Chip>
      </div>
      <p className="mt-1.5 text-xs font-bold text-[#334155]">{valueText}</p>
      <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[#E5E7EB]">
        <div
          className="h-full rounded-full transition-all"
          style={{
            width: `${barWidth}%`,
            backgroundColor: tone.barColor,
          }}
        />
      </div>
      {subtext ? <p className="mt-1.5 text-[11px] text-[#5B6779]">{subtext}</p> : null}
    </div>
  );
}

const ADMIN_ACKED_ALERTS_STORAGE_KEY = "lamarin-admin-acked-alerts-v1";

function buildAlertAckKey(alert: { id: string; title: string }): string {
  return `${alert.id}::${alert.title}`;
}

export function AdminOverviewWorkspace({
  initialAnalytics,
  initialLoadError = false,
}: AdminOverviewWorkspaceProps) {
  const [analytics, setAnalytics] = useState<AdminAnalyticsDashboardDto>(initialAnalytics);
  const [rangeDays, setRangeDays] = useState<AnalyticsRangeDays>(initialAnalytics.rangeDays);
  const [trendView, setTrendView] = useState<TrendMetricView>("engagement");
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [ackedAlertKeys, setAckedAlertKeys] = useState<string[]>([]);
  const [errorMessage, setErrorMessage] = useState<string | null>(
    initialLoadError
      ? "Sebagian data analitik gagal dimuat saat inisialisasi. Coba muat ulang."
      : null,
  );

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(ADMIN_ACKED_ALERTS_STORAGE_KEY);
      if (!raw) return;
      const parsed: unknown = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        setAckedAlertKeys(parsed.filter((item): item is string => typeof item === "string"));
      }
    } catch {
      // Ignore malformed localStorage entries
    }
  }, []);

  function acknowledgeAlert(alert: { id: string; title: string }) {
    const key = buildAlertAckKey(alert);
    setAckedAlertKeys((prev) => {
      if (prev.includes(key)) {
        return prev;
      }
      const next = [...prev.slice(-49), key];
      try {
        window.localStorage.setItem(ADMIN_ACKED_ALERTS_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // Ignore storage quota errors
      }
      return next;
    });
  }

  function resetAcknowledgedAlerts() {
    setAckedAlertKeys([]);
    try {
      window.localStorage.removeItem(ADMIN_ACKED_ALERTS_STORAGE_KEY);
    } catch {
      // Ignore storage errors
    }
  }

  async function fetchAnalytics(days: AnalyticsRangeDays, fresh = false) {
    if (isRefreshing) {
      return;
    }
    setIsRefreshing(true);
    setErrorMessage(null);
    try {
      const qs = fresh ? `days=${days}&fresh=1` : `days=${days}`;
      const res = await fetch(`/api/admin/analytics?${qs}`, {
        method: "GET",
        cache: "no-store",
      });
      const json = (await res.json().catch(() => null)) as {
        data?: { analytics?: AdminAnalyticsDashboardDto };
        error?: { message?: string };
      } | null;
      if (!res.ok || !json?.data?.analytics) {
        throw new Error(json?.error?.message ?? "Gagal memuat analitik admin.");
      }
      setAnalytics(json.data.analytics);
      setRangeDays(days);
      setHoveredIdx(null);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : "Gagal memuat analitik admin.");
    } finally {
      setIsRefreshing(false);
    }
  }

  const { users, jobs, productFunnel, creditsAndRevenue, systemAndFeedback, dailySeries } =
    analytics;

  const missingVectorJobs = Math.max(0, jobs.active - jobs.vectorReady);
  const generatedWib = formatWibDateTime(analytics.generatedAt);
  const dbSizeMb =
    systemAndFeedback.dbSizeBytes !== null ? bytesToMb(systemAndFeedback.dbSizeBytes) : null;
  const dbQuotaPct = dbSizeMb !== null ? computePercent(dbSizeMb, SUPABASE_FREE_DB_MB) : 0;
  const storageSizeMb = bytesToMb(systemAndFeedback.storageTrackedBytes);
  const cvStorageMb = bytesToMb(systemAndFeedback.cvStorageBytes);
  const missionStorageMb = bytesToMb(systemAndFeedback.missionProofStorageBytes);
  const storageQuotaPct = computePercent(storageSizeMb, SUPABASE_FREE_STORAGE_MB);
  const brevoProxyPct = computePercent(users.new24h, BREVO_FREE_DAILY_SIGNUP_PROXY);
  const geminiIssues24h = systemAndFeedback.gemini429_24h + systemAndFeedback.geminiAuthErrors24h;

  // Operational alerts requiring attention
  const alerts: Array<{
    id: string;
    tone: "amber" | "rose" | "teal";
    title: string;
    detail: string;
    href: string;
    cta: string;
  }> = [];

  if (creditsAndRevenue.pendingMissionSubmissions > 0) {
    alerts.push({
      id: "pending-missions",
      tone: "amber",
      title: `${creditsAndRevenue.pendingMissionSubmissions} Bukti Misi Menunggu Review`,
      detail: "Pengguna menunggu verifikasi screenshot misi YouTube (+15 kredit).",
      href: "/admin/credits",
      cta: "Review Misi",
    });
  }
  if (systemAndFeedback.recentScrapeRuns24hFailed > 0) {
    alerts.push({
      id: "failed-scrapes",
      tone: "rose",
      title: `${systemAndFeedback.recentScrapeRuns24hFailed} Sinkronisasi Scraper Gagal (24j)`,
      detail: "Cek log eksekusi portal untuk memastikan suplai lowongan tetap segar.",
      href: "/admin/scraper",
      cta: "Lihat Scraper",
    });
  }
  if (missingVectorJobs > 0) {
    alerts.push({
      id: "missing-vectors",
      tone: "amber",
      title: `${missingVectorJobs} Lowongan Aktif Belum Memiliki Vektor`,
      detail: "Lowongan belum terindeks embedding tidak muncul maksimal pada AI Search.",
      href: "/admin/jobs?vectorStatus=missing",
      cta: "Kelola & Index",
    });
  }
  if (jobs.stale14d > 0) {
    alerts.push({
      id: "stale-jobs",
      tone: "teal",
      title: `${jobs.stale14d} Lowongan Aktif > 14 Hari Tidak Ter-refresh`,
      detail: "Tinjau lowongan lama atau arsipkan posisi yang sudah tutup.",
      href: "/admin/jobs?status=active",
      cta: "Tinjau Lowongan",
    });
  }
  if (dbSizeMb !== null && dbQuotaPct >= 80) {
    alerts.push({
      id: "db-quota-warning",
      tone: dbQuotaPct >= 92 ? "rose" : "amber",
      title: `Database Supabase ${Math.round(dbQuotaPct)}% (${dbSizeMb.toFixed(1)} MB / ${SUPABASE_FREE_DB_MB} MB)`,
      detail:
        "Ukuran database mendekati batas 500 MB Free Tier. Jalankan arsip/pembersihan atau rencanakan upgrade.",
      href: "/admin/jobs?status=active",
      cta: "Tinjau Data",
    });
  }
  if (storageQuotaPct >= 80) {
    alerts.push({
      id: "storage-quota-warning",
      tone: storageQuotaPct >= 92 ? "rose" : "amber",
      title: `Storage Supabase ${Math.round(storageQuotaPct)}% (${storageSizeMb.toFixed(1)} MB / ${SUPABASE_FREE_STORAGE_MB} MB)`,
      detail: "Total file CV dan bukti misi mendekati batas 1 GB Free Tier.",
      href: "/admin/credits",
      cta: "Cek Bukti Misi",
    });
  }
  if (geminiIssues24h > 0) {
    alerts.push({
      id: "gemini-limit-warning",
      tone: systemAndFeedback.geminiAuthErrors24h > 0 ? "rose" : "amber",
      title: `${geminiIssues24h} Gangguan Kuota / Auth Gemini (24j)`,
      detail: "Periksa rotasi API key atau error 429 pada pusat kontrol AI.",
      href: "/admin/ai-usage",
      cta: "Cek Key Gemini",
    });
  }
  if (brevoProxyPct >= 80) {
    alerts.push({
      id: "brevo-proxy-warning",
      tone: "amber",
      title: `Pendaftaran 24j (${users.new24h}/${BREVO_FREE_DAILY_SIGNUP_PROXY}) Mendekati Batas Brevo`,
      detail: "Pantau kuota SMTP harian Brevo agar email verifikasi tetap lancar terkirim.",
      href: "/admin/users",
      cta: "Lihat Pengguna",
    });
  }
  if (users.unverified > 0) {
    alerts.push({
      id: "unverified-users",
      tone: "teal",
      title: `${users.unverified} Akun Belum Verifikasi Email`,
      detail: "Pantau pengguna baru yang tertahan di gerbang verifikasi email.",
      href: "/admin/users?verified=unverified",
      cta: "Lihat Pengguna",
    });
  }

  // SVG Trend chart calculations
  const series = dailySeries;
  const activePointIndex =
    hoveredIdx !== null && hoveredIdx >= 0 && hoveredIdx < series.length
      ? hoveredIdx
      : series.length > 0
        ? series.length - 1
        : 0;
  const activePoint = series[activePointIndex] ?? null;

  const chartWidth = 760;
  const chartHeight = 230;
  const padLeft = 44;
  const padRight = 18;
  const padTop = 18;
  const padBottom = 30;
  const plotWidth = chartWidth - padLeft - padRight;
  const plotHeight = chartHeight - padTop - padBottom;

  const maxPrimaryValue = (() => {
    if (series.length === 0) {
      return 10;
    }
    const vals = series.flatMap((pt) => {
      if (trendView === "engagement") {
        return [pt.aiCalls, pt.savedApps];
      }
      if (trendView === "growth") {
        return [pt.newUsers, pt.cvReviews];
      }
      return [pt.revenueIdr];
    });
    const m = Math.max(0, ...vals);
    return m > 0 ? m : 10;
  })();

  function getPointX(index: number): number {
    if (series.length <= 1) {
      return padLeft + plotWidth / 2;
    }
    return padLeft + (index / (series.length - 1)) * plotWidth;
  }

  function getPointY(value: number): number {
    const ratio = Math.min(1, Math.max(0, value / maxPrimaryValue));
    return padTop + plotHeight - ratio * plotHeight;
  }

  function buildPolylinePoints(accessor: (pt: (typeof series)[number]) => number): string {
    return series
      .map((pt, idx) => `${getPointX(idx).toFixed(1)},${getPointY(accessor(pt)).toFixed(1)}`)
      .join(" ");
  }

  function buildAreaPath(accessor: (pt: (typeof series)[number]) => number): string {
    if (series.length === 0) {
      return "";
    }
    const firstX = getPointX(0).toFixed(1);
    const lastX = getPointX(series.length - 1).toFixed(1);
    const baseY = (padTop + plotHeight).toFixed(1);
    const linePts = series
      .map((pt, idx) => `L ${getPointX(idx).toFixed(1)} ${getPointY(accessor(pt)).toFixed(1)}`)
      .join(" ");
    return `M ${firstX} ${baseY} ${linePts} L ${lastX} ${baseY} Z`;
  }

  const funnelSteps = [
    { label: "Total Akun Terdaftar", count: users.total, base: users.total || 1 },
    { label: "Email Terverifikasi", count: users.verified, base: users.total || 1 },
    { label: "Atur Preferensi Loker", count: users.withPreferences, base: users.verified || 1 },
    { label: "Upload & Review CV AI", count: users.withCv, base: users.verified || 1 },
    { label: "Unlock Share Skor CV", count: users.withUnlockedCv, base: users.withCv || 1 },
    { label: "Simpan di Tracker", count: users.withSavedApp, base: users.verified || 1 },
  ];

  const maxPortalCount = Math.max(1, ...jobs.byPortal.map((p) => p.count));
  const maxClusterCount = Math.max(1, ...jobs.byCluster.map((c) => c.count));
  const maxTrackerStatusCount = Math.max(1, ...productFunnel.trackerByStatus.map((s) => s.count));

  const verifiedRate = computePercent(users.verified, users.total);
  const vectorCoverageRate = computePercent(jobs.vectorReady, jobs.active);
  const salaryCoverageRate = computePercent(jobs.salaryDisclosed, jobs.active);

  return (
    <div className="bg-[#F5F7FA] pb-14">
      {/* Header */}
      <section className="border-b border-[#E5E7EB] bg-white">
        <div className="mx-auto w-full max-w-[1640px] px-4 py-5 sm:px-5 lg:px-6">
          <div className="flex flex-col justify-between gap-5 lg:flex-row lg:items-end">
            <div className="max-w-2xl min-w-0">
              <Chip variant="teal">Executive Control Center</Chip>
              <h1 className="mt-3 text-2xl font-extrabold tracking-tight text-[#111827] sm:text-3xl">
                Dashboard Analitik &amp; Operasional LamarIn
              </h1>
              <p className="mt-2 text-sm leading-relaxed text-[#5B6779]">
                Pantau pertumbuhan pengguna, kesehatan katalog lowongan, funnel AI &amp; CV, ekonomi
                kredit, serta sinyal operasional lintas modul dalam satu layar.
              </p>
            </div>

            <div className="flex flex-col items-start gap-2 sm:items-end">
              <div className="flex flex-wrap items-center gap-2">
                <fieldset
                  aria-label="Rentang waktu analitik"
                  className="m-0 inline-flex rounded-lg border border-[#E5E7EB] bg-[#F8FAFC] p-1"
                >
                  <legend className="sr-only">Rentang waktu analitik</legend>
                  {([7, 30] as const).map((days) => (
                    <button
                      key={days}
                      type="button"
                      onClick={() => void fetchAnalytics(days)}
                      disabled={isRefreshing}
                      className={cn(
                        "min-h-[36px] cursor-pointer rounded-md px-3 text-xs font-semibold transition-colors",
                        rangeDays === days
                          ? "bg-[#0F766E] text-white"
                          : "text-[#334155] hover:bg-white hover:text-[#111827]",
                      )}
                    >
                      <span className="tnum-strict">{days}</span> Hari
                    </button>
                  ))}
                </fieldset>

                <Button
                  variant="secondary"
                  size="md"
                  onClick={() => void fetchAnalytics(rangeDays, true)}
                  disabled={isRefreshing}
                  className="min-h-[44px]"
                >
                  <RefreshCw
                    className={cn("h-4 w-4", isRefreshing && "animate-spin")}
                    aria-hidden="true"
                  />
                  <span>{isRefreshing ? "Memuat..." : "Muat Ulang"}</span>
                </Button>
              </div>
              {generatedWib ? (
                <p className="text-xs text-[#5B6779]">Diperbarui: {generatedWib}</p>
              ) : null}
            </div>
          </div>

          <AdminSubnav />

          {errorMessage ? (
            <div
              role="alert"
              className="mt-5 flex items-center gap-2.5 rounded-xl border border-[#FECDD3] bg-[#FFF1F2] px-4 py-3 text-sm font-medium text-[#BE123C]"
            >
              <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{errorMessage}</span>
            </div>
          ) : null}
        </div>
      </section>

      <div className="mx-auto mt-6 w-full max-w-[1640px] space-y-6 px-4 sm:px-5 lg:px-6">
        {/* Operational Alerts */}
        {(() => {
          const ackedSet = new Set(ackedAlertKeys);
          const visibleAlerts = alerts.filter((alert) => !ackedSet.has(buildAlertAckKey(alert)));
          const hiddenAckedCount = alerts.length - visibleAlerts.length;

          if (visibleAlerts.length > 0) {
            return (
              <section
                aria-label="Peringatan operasional"
                className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3"
              >
                {visibleAlerts.map((alert) => (
                  <div
                    key={alert.id}
                    className={cn(
                      "flex items-start justify-between gap-3 rounded-xl border p-4 shadow-card",
                      alert.tone === "rose"
                        ? "border-[#FECDD3] bg-[#FFF1F2]"
                        : alert.tone === "amber"
                          ? "border-[#FDE68A] bg-[#FFFBEB]"
                          : "border-[#99F6E4] bg-[#F0FDFA]",
                    )}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        {alert.tone === "rose" ? (
                          <ShieldAlert
                            className="h-4 w-4 shrink-0 text-[#BE123C]"
                            aria-hidden="true"
                          />
                        ) : (
                          <AlertTriangle
                            className={cn(
                              "h-4 w-4 shrink-0",
                              alert.tone === "amber" ? "text-[#B45309]" : "text-[#0F766E]",
                            )}
                            aria-hidden="true"
                          />
                        )}
                        <h2 className="text-sm font-bold text-[#111827]">{alert.title}</h2>
                      </div>
                      <p className="mt-1 text-xs leading-relaxed text-[#334155]">{alert.detail}</p>
                    </div>

                    <div className="flex shrink-0 items-center gap-1.5">
                      <Link
                        href={alert.href}
                        prefetch={false}
                        className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-[#D1D5DB] bg-white px-2.5 text-xs font-semibold text-[#111827] transition-colors hover:bg-[#F9FAFB]"
                      >
                        <span>{alert.cta}</span>
                        <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                      </Link>
                      <button
                        type="button"
                        onClick={() => acknowledgeAlert(alert)}
                        title="Tandai sudah dicek (Ack)"
                        className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-[#D1D5DB] bg-white/80 px-2 text-xs font-medium text-[#475569] transition-colors hover:bg-white hover:text-[#111827]"
                      >
                        <Check className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Ack</span>
                      </button>
                    </div>
                  </div>
                ))}
              </section>
            );
          }

          return (
            <section className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-[#86EFAC] bg-[#DCFCE7] px-4 py-3 text-sm font-medium text-[#15803D]">
              <div className="flex items-center gap-2.5">
                <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>
                  Semua indikator operasional utama (misi, scraper 24 jam, dan indeks vektor) dalam
                  kondisi sehat.
                </span>
              </div>
              {hiddenAckedCount > 0 ? (
                <button
                  type="button"
                  onClick={resetAcknowledgedAlerts}
                  className="text-xs font-semibold underline hover:text-[#14532D]"
                >
                  Tampilkan {hiddenAckedCount} alert yang di-ack
                </button>
              ) : null}
            </section>
          );
        })()}

        {/* Executive KPI Cards */}
        <section
          aria-label="Ringkasan metrik utama"
          className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6"
        >
          <div className="rounded-xl border border-[#E5E7EB] bg-white p-4 shadow-card">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[#5B6779]">Total Pengguna</span>
              <Users className="h-4 w-4 text-[#0F766E]" aria-hidden="true" />
            </div>
            <p className="tnum-strict mt-2 text-2xl font-extrabold text-[#111827]">{users.total}</p>
            <p className="mt-1 text-xs text-[#5B6779]">
              <span className="tnum-strict font-semibold text-[#15803D]">{verifiedRate}%</span>{" "}
              terverifikasi · +<span className="tnum-strict">{users.new7d}</span> (7h)
            </p>
          </div>

          <div className="rounded-xl border border-[#E5E7EB] bg-white p-4 shadow-card">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[#5B6779]">Lowongan Aktif</span>
              <BriefcaseBusiness className="h-4 w-4 text-[#0F766E]" aria-hidden="true" />
            </div>
            <p className="tnum-strict mt-2 text-2xl font-extrabold text-[#111827]">{jobs.active}</p>
            <p className="mt-1 text-xs text-[#5B6779]">
              <span className="tnum-strict font-semibold text-[#0F766E]">
                {vectorCoverageRate}%
              </span>{" "}
              vektor · <span className="tnum-strict">{jobs.featured}</span> unggulan
            </p>
          </div>

          <div className="rounded-xl border border-[#E5E7EB] bg-white p-4 shadow-card">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[#5B6779]">Pendapatan Top-Up</span>
              <CreditCard className="h-4 w-4 text-[#15803D]" aria-hidden="true" />
            </div>
            <p className="mt-2 text-xl font-extrabold tracking-tight text-[#111827]">
              {formatRupiah(creditsAndRevenue.totalRevenueIdr)}
            </p>
            <p className="mt-1 text-xs text-[#5B6779]">
              <span className="tnum-strict font-semibold">{creditsAndRevenue.totalPaidOrders}</span>{" "}
              order lunas · 30h {formatRupiah(creditsAndRevenue.revenue30dIdr)}
            </p>
          </div>

          <div className="rounded-xl border border-[#E5E7EB] bg-white p-4 shadow-card">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[#5B6779]">Kredit Beredar</span>
              <Coins className="h-4 w-4 text-[#B45309]" aria-hidden="true" />
            </div>
            <p className="tnum-strict mt-2 text-2xl font-extrabold text-[#111827]">
              {creditsAndRevenue.totalCirculatingCredits}
            </p>
            <p className="mt-1 text-xs text-[#5B6779]">
              Earned <span className="tnum-strict">{creditsAndRevenue.totalLifetimeEarned}</span> ·
              Spent <span className="tnum-strict">{creditsAndRevenue.totalLifetimeSpent}</span>
            </p>
          </div>

          <div className="rounded-xl border border-[#E5E7EB] bg-white p-4 shadow-card">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[#5B6779]">Aktivitas AI (24j)</span>
              <Cpu className="h-4 w-4 text-[#0F766E]" aria-hidden="true" />
            </div>
            <p className="tnum-strict mt-2 text-2xl font-extrabold text-[#111827]">
              {systemAndFeedback.aiCalls24h}
            </p>
            <p className="mt-1 text-xs text-[#5B6779]">
              <span className="tnum-strict font-semibold text-[#15803D]">
                {systemAndFeedback.aiSuccessRate24h}%
              </span>{" "}
              sukses · <span className="tnum-strict">{systemAndFeedback.aiCalls7d}</span> (7h)
            </p>
          </div>

          <div className="rounded-xl border border-[#E5E7EB] bg-white p-4 shadow-card">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[#5B6779]">Pipeline &amp; CV</span>
              <FileText className="h-4 w-4 text-[#0F766E]" aria-hidden="true" />
            </div>
            <p className="tnum-strict mt-2 text-2xl font-extrabold text-[#111827]">
              {productFunnel.trackerTotal}
            </p>
            <p className="mt-1 text-xs text-[#5B6779]">
              <span className="tnum-strict">{productFunnel.totalCvProfiles}</span> CV ·{" "}
              <span className="tnum-strict">{productFunnel.totalCoverLetters}</span> surat
            </p>
          </div>
        </section>

        {/* Trend Chart + Product Funnel */}
        <section className="grid grid-cols-1 gap-6 xl:grid-cols-12">
          {/* Native SVG Trend Chart */}
          <div className="rounded-[14px] border border-[#E5E7EB] bg-white p-5 shadow-card xl:col-span-7">
            <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
              <div>
                <div className="flex items-center gap-2">
                  <TrendingUp className="h-4 w-4 text-[#0F766E]" aria-hidden="true" />
                  <h2 className="text-base font-bold text-[#111827]">
                    Tren Harian ({rangeDays} Hari Terakhir)
                  </h2>
                </div>
                <p className="mt-0.5 text-xs text-[#5B6779]">
                  Arahkan kursor atau pilih titik tanggal untuk melihat rincian metrik harian.
                </p>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {(
                  [
                    { key: "engagement", label: "AI & Tracker" },
                    { key: "growth", label: "User & CV" },
                    { key: "revenue", label: "Pendapatan" },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => setTrendView(item.key)}
                    className={cn(
                      "min-h-[36px] cursor-pointer rounded-lg border px-2.5 text-xs font-semibold transition-colors",
                      trendView === item.key
                        ? "border-[#0F766E] bg-[#F0FDFA] text-[#0F766E]"
                        : "border-[#E5E7EB] bg-white text-[#5B6779] hover:text-[#111827]",
                    )}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Active Date Readout */}
            {activePoint ? (
              <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] px-3.5 py-2.5 text-xs">
                <span className="font-bold text-[#111827]">
                  {formatShortDateId(activePoint.date)}
                </span>
                <div className="flex flex-wrap items-center gap-3 text-[#334155]">
                  {trendView === "engagement" ? (
                    <>
                      <span className="inline-flex items-center gap-1.5">
                        <span className="h-2.5 w-2.5 rounded-full bg-[#0F766E]" />
                        AI Calls: <strong className="tnum-strict">{activePoint.aiCalls}</strong>
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <span className="h-2.5 w-2.5 rounded-full bg-[#F59E0B]" />
                        Lamaran Disimpan:{" "}
                        <strong className="tnum-strict">{activePoint.savedApps}</strong>
                      </span>
                    </>
                  ) : trendView === "growth" ? (
                    <>
                      <span className="inline-flex items-center gap-1.5">
                        <span className="h-2.5 w-2.5 rounded-full bg-[#0F766E]" />
                        User Baru: <strong className="tnum-strict">{activePoint.newUsers}</strong>
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <span className="h-2.5 w-2.5 rounded-full bg-[#15803D]" />
                        CV Direview:{" "}
                        <strong className="tnum-strict">{activePoint.cvReviews}</strong>
                      </span>
                    </>
                  ) : (
                    <>
                      <span className="inline-flex items-center gap-1.5">
                        <span className="h-2.5 w-2.5 rounded-full bg-[#15803D]" />
                        Pendapatan: <strong>{formatRupiah(activePoint.revenueIdr)}</strong>
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        Order Lunas:{" "}
                        <strong className="tnum-strict">{activePoint.paidOrders}</strong>
                      </span>
                    </>
                  )}
                </div>
              </div>
            ) : null}

            {/* SVG Canvas */}
            <div className="mt-3 overflow-x-auto">
              <div className="relative min-w-[460px]">
                <svg
                  viewBox={`0 0 ${chartWidth} ${chartHeight}`}
                  className="h-56 w-full"
                  role="img"
                  aria-label={`Grafik tren harian ${rangeDays} hari terakhir`}
                >
                  <title>Grafik Tren Harian LamarIn</title>
                  <defs>
                    <linearGradient id="adminPrimaryGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#0F766E" stopOpacity="0.22" />
                      <stop offset="100%" stopColor="#0F766E" stopOpacity="0.01" />
                    </linearGradient>
                    <linearGradient id="adminRevenueGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#15803D" stopOpacity="0.24" />
                      <stop offset="100%" stopColor="#15803D" stopOpacity="0.01" />
                    </linearGradient>
                  </defs>

                  {[0, 0.25, 0.5, 0.75, 1].map((step) => {
                    const y = padTop + plotHeight - step * plotHeight;
                    const val = Math.round(maxPrimaryValue * step);
                    return (
                      <g key={step}>
                        <line
                          x1={padLeft}
                          y1={y}
                          x2={chartWidth - padRight}
                          y2={y}
                          stroke="#E5E7EB"
                          strokeDasharray={step === 0 ? undefined : "4 4"}
                        />
                        <text
                          x={padLeft - 8}
                          y={y + 4}
                          textAnchor="end"
                          fill="#5B6779"
                          fontSize="10"
                        >
                          {trendView === "revenue" && val >= 1000
                            ? `${Math.round(val / 1000)}rb`
                            : val}
                        </text>
                      </g>
                    );
                  })}

                  {series.length > 0 ? (
                    <>
                      {trendView === "revenue" ? (
                        <>
                          <path
                            d={buildAreaPath((pt) => pt.revenueIdr)}
                            fill="url(#adminRevenueGrad)"
                          />
                          <polyline
                            fill="none"
                            stroke="#15803D"
                            strokeWidth="2.5"
                            strokeLinejoin="round"
                            strokeLinecap="round"
                            points={buildPolylinePoints((pt) => pt.revenueIdr)}
                          />
                        </>
                      ) : trendView === "growth" ? (
                        <>
                          <path
                            d={buildAreaPath((pt) => pt.newUsers)}
                            fill="url(#adminPrimaryGrad)"
                          />
                          <polyline
                            fill="none"
                            stroke="#0F766E"
                            strokeWidth="2.5"
                            strokeLinejoin="round"
                            strokeLinecap="round"
                            points={buildPolylinePoints((pt) => pt.newUsers)}
                          />
                          <polyline
                            fill="none"
                            stroke="#15803D"
                            strokeWidth="2"
                            strokeDasharray="5 3"
                            strokeLinejoin="round"
                            strokeLinecap="round"
                            points={buildPolylinePoints((pt) => pt.cvReviews)}
                          />
                        </>
                      ) : (
                        <>
                          <path
                            d={buildAreaPath((pt) => pt.aiCalls)}
                            fill="url(#adminPrimaryGrad)"
                          />
                          <polyline
                            fill="none"
                            stroke="#0F766E"
                            strokeWidth="2.5"
                            strokeLinejoin="round"
                            strokeLinecap="round"
                            points={buildPolylinePoints((pt) => pt.aiCalls)}
                          />
                          <polyline
                            fill="none"
                            stroke="#F59E0B"
                            strokeWidth="2"
                            strokeLinejoin="round"
                            strokeLinecap="round"
                            points={buildPolylinePoints((pt) => pt.savedApps)}
                          />
                        </>
                      )}

                      {/* Active vertical cursor line */}
                      {activePoint ? (
                        <line
                          x1={getPointX(activePointIndex)}
                          y1={padTop}
                          x2={getPointX(activePointIndex)}
                          y2={padTop + plotHeight}
                          stroke="#99F6E4"
                          strokeWidth="2"
                        />
                      ) : null}

                      {/* Interactive hover points & x-axis ticks */}
                      {series.map((pt, idx) => {
                        const x = getPointX(idx);
                        const yPrimary = getPointY(
                          trendView === "revenue"
                            ? pt.revenueIdr
                            : trendView === "growth"
                              ? pt.newUsers
                              : pt.aiCalls,
                        );
                        const showTick =
                          series.length <= 8 ||
                          idx === 0 ||
                          idx === series.length - 1 ||
                          idx % Math.ceil(series.length / 6) === 0;
                        const isHovered = idx === activePointIndex;

                        return (
                          <g key={pt.date}>
                            {showTick ? (
                              <text
                                x={x}
                                y={chartHeight - 8}
                                textAnchor="middle"
                                fill="#5B6779"
                                fontSize="10"
                              >
                                {formatShortDateId(pt.date)}
                              </text>
                            ) : null}
                            <circle
                              cx={x}
                              cy={yPrimary}
                              r={isHovered ? 5 : 2.5}
                              fill={trendView === "revenue" ? "#15803D" : "#0F766E"}
                              stroke="#FFFFFF"
                              strokeWidth="1.5"
                            />
                          </g>
                        );
                      })}
                    </>
                  ) : null}
                </svg>

                {series.length > 0 ? (
                  <div
                    className="absolute inset-y-0 flex"
                    style={{
                      left: `${(padLeft / chartWidth) * 100}%`,
                      right: `${(padRight / chartWidth) * 100}%`,
                    }}
                  >
                    {series.map((pt, idx) => (
                      <button
                        key={pt.date}
                        type="button"
                        aria-label={`Lihat metrik tanggal ${formatShortDateId(pt.date)}`}
                        onMouseEnter={() => setHoveredIdx(idx)}
                        onFocus={() => setHoveredIdx(idx)}
                        onClick={() => setHoveredIdx(idx)}
                        className="h-full flex-1 cursor-pointer bg-transparent focus-visible:outline-2 focus-visible:outline-[#0F766E]"
                      />
                    ))}
                  </div>
                ) : null}
              </div>
            </div>
          </div>

          {/* Product Adoption Funnel */}
          <div className="rounded-[14px] border border-[#134E4A] bg-midnight-petrol p-5 text-white shadow-proof xl:col-span-5">
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-wider text-[#2DD4BF]">
                  Funnel Adopsi Produk
                </p>
                <h2 className="mt-1 text-lg font-extrabold text-white">Perjalanan Pencari Kerja</h2>
              </div>
              <div className="rounded-xl border border-white/15 bg-white/10 px-3 py-1.5 text-right">
                <p className="text-[11px] text-[#CCFBF1]">Rata-rata Skor CV</p>
                <p className="tnum-strict text-lg font-extrabold text-[#4ADE80]">
                  {productFunnel.avgCvScore}
                </p>
              </div>
            </div>

            <div className="mt-4 space-y-3">
              {funnelSteps.map((step) => {
                const pct = Math.min(100, computePercent(step.count, step.base));
                return (
                  <div key={step.label}>
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-[#E2E8F0]">{step.label}</span>
                      <span className="font-semibold text-white">
                        <span className="tnum-strict">{step.count}</span>{" "}
                        <span className="text-[#99F6E4]">
                          (<span className="tnum-strict">{pct}%</span>)
                        </span>
                      </span>
                    </div>
                    <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-white/15">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-[#2DD4BF] to-[#4ADE80]"
                        style={{ width: `${Math.max(pct, step.count > 0 ? 4 : 0)}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="mt-5 grid grid-cols-3 gap-2.5 border-t border-white/15 pt-4 text-center">
              <div className="rounded-lg bg-white/10 p-2.5">
                <p className="text-[11px] text-[#CCFBF1]">Match Review</p>
                <p className="tnum-strict mt-0.5 text-base font-extrabold text-white">
                  {productFunnel.totalMatchReviews}
                </p>
              </div>
              <div className="rounded-lg bg-white/10 p-2.5">
                <p className="text-[11px] text-[#CCFBF1]">Saran Taktis</p>
                <p className="tnum-strict mt-0.5 text-base font-extrabold text-[#2DD4BF]">
                  {productFunnel.deepAdviceCount}
                </p>
              </div>
              <div className="rounded-lg bg-white/10 p-2.5">
                <p className="text-[11px] text-[#CCFBF1]">Avg Match</p>
                <p className="tnum-strict mt-0.5 text-base font-extrabold text-[#4ADE80]">
                  {productFunnel.avgMatchScore}%
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* Catalog Health & Distribution */}
        <section className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          {/* Portal & Cluster Breakdown */}
          <div className="rounded-[14px] border border-[#E5E7EB] bg-white p-5 shadow-card">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Layers className="h-4 w-4 text-[#0F766E]" aria-hidden="true" />
                <h2 className="text-base font-bold text-[#111827]">Distribusi Katalog Aktif</h2>
              </div>
              <Link
                href="/admin/jobs"
                prefetch={false}
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#0F766E] hover:underline"
              >
                <span>Kelola Loker</span>
                <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
            </div>

            <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="rounded-lg border border-[#E5E7EB] bg-[#F9FAFB] p-3">
                <p className="text-[11px] font-semibold text-[#5B6779]">Total Katalog</p>
                <p className="tnum-strict mt-1 text-lg font-extrabold text-[#111827]">
                  {jobs.total}
                </p>
              </div>
              <div className="rounded-lg border border-[#E5E7EB] bg-[#F9FAFB] p-3">
                <p className="text-[11px] font-semibold text-[#5B6779]">Diarsipkan</p>
                <p className="tnum-strict mt-1 text-lg font-extrabold text-[#334155]">
                  {jobs.archived}
                </p>
              </div>
              <div className="rounded-lg border border-[#E5E7EB] bg-[#F9FAFB] p-3">
                <p className="text-[11px] font-semibold text-[#5B6779]">Gaji Terbuka</p>
                <p className="tnum-strict mt-1 text-lg font-extrabold text-[#15803D]">
                  {salaryCoverageRate}%
                </p>
              </div>
              <div className="rounded-lg border border-[#E5E7EB] bg-[#F9FAFB] p-3">
                <p className="text-[11px] font-semibold text-[#5B6779]">Manual / Partner</p>
                <p className="tnum-strict mt-1 text-lg font-extrabold text-[#0F766E]">
                  {jobs.manualOrPartner}
                </p>
              </div>
            </div>

            <div className="mt-5 grid grid-cols-1 gap-5 sm:grid-cols-2">
              <div>
                <h3 className="text-xs font-bold uppercase tracking-wider text-[#5B6779]">
                  Per Portal Sumber
                </h3>
                <div className="mt-2.5 space-y-2.5">
                  {jobs.byPortal.map((item) => {
                    const widthPct = Math.round((item.count / maxPortalCount) * 100);
                    return (
                      <div key={item.key}>
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-medium text-[#111827]">
                            {getPortalDisplayLabel(item.key)}
                          </span>
                          <span className="tnum-strict font-bold text-[#334155]">{item.count}</span>
                        </div>
                        <div className="mt-1 h-2 w-full overflow-hidden rounded-full bg-[#EEF2F6]">
                          <div
                            className="h-full rounded-full bg-[#0F766E]"
                            style={{ width: `${Math.max(widthPct, item.count > 0 ? 4 : 0)}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div>
                <h3 className="text-xs font-bold uppercase tracking-wider text-[#5B6779]">
                  Per Klaster Bidang
                </h3>
                <div className="mt-2.5 space-y-2.5">
                  {jobs.byCluster.map((item) => {
                    const widthPct = Math.round((item.count / maxClusterCount) * 100);
                    return (
                      <div key={item.key}>
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-medium text-[#111827]">
                            {CLUSTER_META[item.key]?.label ?? item.key}
                          </span>
                          <span className="tnum-strict font-bold text-[#334155]">{item.count}</span>
                        </div>
                        <div className="mt-1 h-2 w-full overflow-hidden rounded-full bg-[#EEF2F6]">
                          <div
                            className="h-full rounded-full bg-[#2DD4BF]"
                            style={{ width: `${Math.max(widthPct, item.count > 0 ? 4 : 0)}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="mt-5 grid grid-cols-1 gap-4 border-t border-[#E5E7EB] pt-4 sm:grid-cols-3">
              <div>
                <p className="text-xs font-bold text-[#5B6779]">Sistem Kerja</p>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {jobs.byWorkMode.map((wm) => (
                    <Chip key={wm.key} variant="neutral">
                      <span>{WORK_MODE_LABELS[wm.key] ?? wm.key}</span>
                      <span className="tnum-strict font-bold">{wm.count}</span>
                    </Chip>
                  ))}
                </div>
              </div>
              <div>
                <p className="text-xs font-bold text-[#5B6779]">Tipe Pekerjaan</p>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {jobs.byEmploymentType.map((et) => (
                    <Chip key={et.key} variant="neutral">
                      <span>{EMPLOYMENT_TYPE_LABELS[et.key] ?? et.key}</span>
                      <span className="tnum-strict font-bold">{et.count}</span>
                    </Chip>
                  ))}
                </div>
              </div>
              <div>
                <p className="text-xs font-bold text-[#5B6779]">Level Pengalaman</p>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {jobs.byExperienceLevel.map((lvl) => (
                    <Chip key={lvl.key} variant="neutral">
                      <span>{EXPERIENCE_LEVEL_LABELS[lvl.key] ?? lvl.key}</span>
                      <span className="tnum-strict font-bold">{lvl.count}</span>
                    </Chip>
                  ))}
                </div>
              </div>
            </div>

            {jobs.topCities.length > 0 ? (
              <div className="mt-4 border-t border-[#E5E7EB] pt-4">
                <p className="flex items-center gap-1.5 text-xs font-bold text-[#5B6779]">
                  <MapPin className="h-3.5 w-3.5 text-[#0F766E]" aria-hidden="true" />
                  <span>Top Kota Lowongan Aktif</span>
                </p>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {jobs.topCities.map((c) => (
                    <Chip key={c.city} variant="teal">
                      <span>{c.city}</span>
                      <span className="tnum-strict font-bold">{c.count}</span>
                    </Chip>
                  ))}
                </div>
              </div>
            ) : null}
          </div>

          {/* Tracker Pipeline & Top Saved Jobs */}
          <div className="rounded-[14px] border border-[#E5E7EB] bg-white p-5 shadow-card">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Sparkles className="h-4 w-4 text-[#0F766E]" aria-hidden="true" />
                <h2 className="text-base font-bold text-[#111827]">
                  Tracker Lamaran, Surat &amp; Lowongan Terpopuler
                </h2>
              </div>
              <Chip variant="teal">
                <span className="tnum-strict font-bold">{productFunnel.trackerTotal}</span>{" "}
                <span>total kartu</span>
              </Chip>
            </div>

            <div className="mt-4 space-y-2.5">
              {productFunnel.trackerByStatus.map((item) => {
                const meta = TRACKER_STATUS_LABELS[item.key] ?? {
                  label: item.key,
                  barColor: "#64748B",
                  variant: "neutral" as const,
                };
                const widthPct = Math.round((item.count / maxTrackerStatusCount) * 100);
                return (
                  <div key={item.key}>
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-[#111827]">{meta.label}</span>
                      <span className="tnum-strict font-bold text-[#334155]">{item.count}</span>
                    </div>
                    <div className="mt-1 h-2 w-full overflow-hidden rounded-full bg-[#EEF2F6]">
                      <div
                        className="h-full rounded-full"
                        style={{
                          width: `${Math.max(widthPct, item.count > 0 ? 4 : 0)}%`,
                          backgroundColor: meta.barColor,
                        }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="mt-5 grid grid-cols-1 gap-3 border-t border-[#E5E7EB] pt-4 sm:grid-cols-2">
              <div>
                <p className="text-xs font-bold text-[#5B6779]">Readiness Skor CV</p>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {productFunnel.readinessDistribution.length > 0 ? (
                    productFunnel.readinessDistribution.map((r) => (
                      <Chip key={r.label} variant="neutral">
                        <span>{r.label}</span>
                        <span className="tnum-strict font-bold">{r.count}</span>
                      </Chip>
                    ))
                  ) : (
                    <span className="text-xs text-[#5B6779]">Belum ada data review CV.</span>
                  )}
                </div>
              </div>
              <div>
                <p className="text-xs font-bold text-[#5B6779]">Draf Surat Lamaran</p>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {productFunnel.coverLettersByTone.map((t) => (
                    <Chip key={t.key} variant="teal">
                      <span className="capitalize">{t.key}</span>
                      <span className="tnum-strict font-bold">{t.count}</span>
                    </Chip>
                  ))}
                  {productFunnel.coverLettersByLanguage.map((lang) => (
                    <Chip key={lang.key} variant="neutral">
                      <span className="uppercase">{lang.key}</span>
                      <span className="tnum-strict font-bold">{lang.count}</span>
                    </Chip>
                  ))}
                </div>
              </div>
            </div>

            <div className="mt-5 border-t border-[#E5E7EB] pt-4">
              <h3 className="text-xs font-bold uppercase tracking-wider text-[#5B6779]">
                Top Lowongan Paling Sering Disimpan
              </h3>
              {productFunnel.topSavedJobs.length === 0 ? (
                <p className="mt-2 text-xs text-[#5B6779]">Belum ada lowongan tersimpan.</p>
              ) : (
                <div className="mt-2.5 divide-y divide-[#E5E7EB] rounded-xl border border-[#E5E7EB]">
                  {productFunnel.topSavedJobs.map((job) => (
                    <div
                      key={job.jobId}
                      className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs"
                    >
                      <div className="min-w-0">
                        <Link
                          href={`/jobs/${job.jobId}`}
                          prefetch={false}
                          className="block truncate font-bold text-[#111827] hover:text-[#0F766E]"
                        >
                          {job.title}
                        </Link>
                        <p className="truncate text-[#5B6779]">
                          {job.companyName} · {getPortalDisplayLabel(job.sourcePortal)}
                        </p>
                      </div>
                      <div className="shrink-0 text-right">
                        <p className="font-bold text-[#0F766E]">
                          <span className="tnum-strict">{job.savedCount}</span> simpan
                        </p>
                        <p className="text-[11px] text-[#5B6779]">
                          <span className="tnum-strict">{job.appliedOrFurtherCount}</span> melamar+
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </section>

        {/* Credits Economy & System/Feedback Health */}
        <section className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          {/* Credits Economy & Revenue */}
          <div className="rounded-[14px] border border-[#E5E7EB] bg-white p-5 shadow-card">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Coins className="h-4 w-4 text-[#B45309]" aria-hidden="true" />
                <h2 className="text-base font-bold text-[#111827]">
                  Ekonomi Kredit, Order &amp; Misi
                </h2>
              </div>
              <Link
                href="/admin/credits"
                prefetch={false}
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#0F766E] hover:underline"
              >
                <span>Buka Kredit &amp; Order</span>
                <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
            </div>

            <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="rounded-lg border border-[#E5E7EB] bg-[#F9FAFB] p-3">
                <p className="text-[11px] font-semibold text-[#5B6779]">Revenue 7 Hari</p>
                <p className="mt-1 text-sm font-extrabold text-[#15803D]">
                  {formatRupiah(creditsAndRevenue.revenue7dIdr)}
                </p>
              </div>
              <div className="rounded-lg border border-[#E5E7EB] bg-[#F9FAFB] p-3">
                <p className="text-[11px] font-semibold text-[#5B6779]">Streak 3+ Hari</p>
                <p className="tnum-strict mt-1 text-lg font-extrabold text-[#111827]">
                  {creditsAndRevenue.activeStreaks3Plus}
                </p>
              </div>
              <div className="rounded-lg border border-[#E5E7EB] bg-[#F9FAFB] p-3">
                <p className="text-[11px] font-semibold text-[#5B6779]">Misi Disetujui</p>
                <p className="tnum-strict mt-1 text-lg font-extrabold text-[#0F766E]">
                  {creditsAndRevenue.approvedMissionSubmissions}
                </p>
              </div>
              <div className="rounded-lg border border-[#E5E7EB] bg-[#F9FAFB] p-3">
                <p className="text-[11px] font-semibold text-[#5B6779]">Referral Rewarded</p>
                <p className="tnum-strict mt-1 text-lg font-extrabold text-[#111827]">
                  {creditsAndRevenue.referralsRewarded}/{creditsAndRevenue.referralsTotal}
                </p>
              </div>
            </div>

            <div className="mt-5">
              <h3 className="text-xs font-bold uppercase tracking-wider text-[#5B6779]">
                Performa Paket Top-Up Lunas
              </h3>
              {creditsAndRevenue.ordersByPackage.length === 0 ? (
                <p className="mt-2 text-xs text-[#5B6779]">Belum ada order top-up yang lunas.</p>
              ) : (
                <div className="mt-2 overflow-x-auto rounded-xl border border-[#E5E7EB]">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-[#F9FAFB] text-[#5B6779]">
                      <tr>
                        <th className="px-3 py-2 font-semibold">Paket</th>
                        <th className="px-3 py-2 text-right font-semibold">Order Lunas</th>
                        <th className="px-3 py-2 text-right font-semibold">Revenue</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E5E7EB]">
                      {creditsAndRevenue.ordersByPackage.map((pkg) => (
                        <tr key={pkg.packageKey}>
                          <td className="px-3 py-2 font-semibold text-[#111827]">
                            {PACKAGE_DISPLAY_NAMES[pkg.packageKey] ?? pkg.packageKey}
                          </td>
                          <td className="tnum-strict px-3 py-2 text-right font-bold text-[#334155]">
                            {pkg.paidCount}
                          </td>
                          <td className="px-3 py-2 text-right font-bold text-[#15803D]">
                            {formatRupiah(pkg.revenueIdr)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            <div className="mt-4 grid grid-cols-1 gap-4 border-t border-[#E5E7EB] pt-4 sm:grid-cols-2">
              <div>
                <p className="text-xs font-bold text-[#5B6779]">Status Pesanan Midtrans</p>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {creditsAndRevenue.ordersByStatus.map((st) => {
                    const meta = CREDIT_ORDER_STATUS_META[st.key] ?? {
                      label: st.key,
                      variant: "neutral" as const,
                    };
                    return (
                      <Chip key={st.key} variant={meta.variant}>
                        <span>{meta.label}</span>
                        <span className="tnum-strict font-bold">{st.count}</span>
                      </Chip>
                    );
                  })}
                </div>
              </div>

              <div>
                <p className="text-xs font-bold text-[#5B6779]">Klaim Misi Gratis</p>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {creditsAndRevenue.missionClaimsByKey.map((mc) => (
                    <Chip key={mc.key} variant="teal">
                      <span>{MISSION_KEY_LABELS[mc.key] ?? mc.key}</span>
                      <span className="tnum-strict font-bold">{mc.count}</span>
                    </Chip>
                  ))}
                </div>
              </div>
            </div>

            {creditsAndRevenue.txVolume30dByType.length > 0 ? (
              <div className="mt-4 border-t border-[#E5E7EB] pt-4">
                <p className="text-xs font-bold text-[#5B6779]">Arus Mutasi Kredit (30 Hari)</p>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {creditsAndRevenue.txVolume30dByType.map((tx) => (
                    <Chip key={tx.txType} variant={tx.netCredits >= 0 ? "match" : "neutral"}>
                      <span>{CREDIT_TX_TYPE_LABELS[tx.txType] ?? tx.txType}</span>
                      <span className="tnum-strict font-bold">
                        {tx.netCredits >= 0 ? `+${tx.netCredits}` : tx.netCredits}
                      </span>
                    </Chip>
                  ))}
                </div>
              </div>
            ) : null}
          </div>

          {/* System Health & Feedback Summary */}
          <div className="rounded-[14px] border border-[#E5E7EB] bg-white p-5 shadow-card">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Database className="h-4 w-4 text-[#0F766E]" aria-hidden="true" />
                <h2 className="text-base font-bold text-[#111827]">
                  Kesehatan Infrastruktur, AI &amp; Masukan
                </h2>
              </div>
              <Link
                href="/admin/ai-usage"
                prefetch={false}
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#0F766E] hover:underline"
              >
                <span>Detail AI</span>
                <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
            </div>

            <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
              <div className="rounded-lg border border-[#E5E7EB] bg-[#F9FAFB] p-3">
                <p className="text-[11px] font-semibold text-[#5B6779]">
                  Latensi AI Rata-rata (7h)
                </p>
                <p className="mt-1 text-base font-extrabold text-[#111827]">
                  {systemAndFeedback.aiAvgLatencyMs7d !== null
                    ? `${Math.round(systemAndFeedback.aiAvgLatencyMs7d)} ms`
                    : "—"}
                </p>
              </div>
              <div className="rounded-lg border border-[#E5E7EB] bg-[#F9FAFB] p-3">
                <p className="text-[11px] font-semibold text-[#5B6779]">Latensi AI p95 (7h)</p>
                <p className="mt-1 text-base font-extrabold text-[#111827]">
                  {systemAndFeedback.aiP95LatencyMs7d !== null
                    ? `${Math.round(systemAndFeedback.aiP95LatencyMs7d)} ms`
                    : "—"}
                </p>
              </div>
              <div className="rounded-lg border border-[#E5E7EB] bg-[#F9FAFB] p-3">
                <p className="text-[11px] font-semibold text-[#5B6779]">Cache L2 Aktif</p>
                <p className="tnum-strict mt-1 text-base font-extrabold text-[#0F766E]">
                  {systemAndFeedback.queryCacheActiveEntries}
                </p>
                <p className="text-[11px] text-[#5B6779]">
                  <span className="tnum-strict">{systemAndFeedback.queryCacheTotalHits}</span> hits
                </p>
              </div>
              <div className="rounded-lg border border-[#E5E7EB] bg-[#F9FAFB] p-3">
                <p className="text-[11px] font-semibold text-[#5B6779]">Bucket Rate Limit</p>
                <p className="tnum-strict mt-1 text-base font-extrabold text-[#111827]">
                  {systemAndFeedback.activeRateLimitBuckets}
                </p>
              </div>
              <div className="rounded-lg border border-[#E5E7EB] bg-[#F9FAFB] p-3">
                <p className="text-[11px] font-semibold text-[#5B6779]">Scraper 24j Sukses</p>
                <p className="tnum-strict mt-1 text-base font-extrabold text-[#15803D]">
                  {systemAndFeedback.recentScrapeRuns24hSuccess}
                </p>
              </div>
              <div className="rounded-lg border border-[#E5E7EB] bg-[#F9FAFB] p-3">
                <p className="text-[11px] font-semibold text-[#5B6779]">Scraper 24j Gagal</p>
                <p
                  className={cn(
                    "tnum-strict mt-1 text-base font-extrabold",
                    systemAndFeedback.recentScrapeRuns24hFailed > 0
                      ? "text-[#BE123C]"
                      : "text-[#111827]",
                  )}
                >
                  {systemAndFeedback.recentScrapeRuns24hFailed}
                </p>
              </div>
            </div>

            {/* Platform Free-Tier Quota Monitor */}
            <div className="mt-5 rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Cpu className="h-4 w-4 text-[#0F766E]" aria-hidden="true" />
                  <h3 className="text-sm font-bold text-[#111827]">Monitor Kuota Free-Tier</h3>
                </div>
                <span className="text-[11px] font-medium text-[#5B6779]">
                  Batas waspada <span className="tnum-strict font-semibold">80%</span>
                </span>
              </div>

              <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                <QuotaProgressCard
                  title="Supabase Database"
                  pct={dbQuotaPct}
                  unavailable={dbSizeMb === null}
                  valueText={
                    dbSizeMb !== null
                      ? `${dbSizeMb.toFixed(1)} MB / ${SUPABASE_FREE_DB_MB} MB`
                      : "Ukuran DB belum tersedia"
                  }
                />

                <QuotaProgressCard
                  title="Supabase Storage"
                  pct={storageQuotaPct}
                  valueText={`${storageSizeMb.toFixed(1)} MB / ${SUPABASE_FREE_STORAGE_MB} MB`}
                  subtext={`CV ${cvStorageMb.toFixed(1)} MB · Bukti misi ${missionStorageMb.toFixed(1)} MB`}
                />

                {/* Gemini 429 / Auth Events 24h */}
                <div className="rounded-lg border border-[#E5E7EB] bg-white p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[#111827]">Gemini API (24j)</span>
                    <Chip
                      variant={
                        systemAndFeedback.geminiAuthErrors24h > 0
                          ? "rose"
                          : systemAndFeedback.gemini429_24h > 0
                            ? "amber"
                            : "match"
                      }
                    >
                      <span>{geminiIssues24h === 0 ? "Lancar" : "Terdeteksi Limit"}</span>
                    </Chip>
                  </div>
                  <p className="mt-1.5 text-xs font-bold text-[#334155]">
                    <span className="tnum-strict">{systemAndFeedback.gemini429_24h}</span> event 429
                    {systemAndFeedback.geminiAuthErrors24h > 0 ? (
                      <>
                        {" · "}
                        <span className="tnum-strict text-[#BE123C]">
                          {systemAndFeedback.geminiAuthErrors24h}
                        </span>{" "}
                        error key
                      </>
                    ) : null}
                  </p>
                  <p className="mt-1 text-[11px] text-[#5B6779]">
                    Pantau status tiap API key di{" "}
                    <Link
                      href="/admin/ai-usage"
                      prefetch={false}
                      className="text-[#0F766E] underline"
                    >
                      Kontrol AI
                    </Link>
                    .
                  </p>
                </div>

                <QuotaProgressCard
                  title="Proxy Email Brevo (24j)"
                  pct={brevoProxyPct}
                  valueText={`${users.new24h} / ${BREVO_FREE_DAILY_SIGNUP_PROXY} pendaftar baru`}
                  subtext="Bandwidth Vercel & Egress/MAU Supabase tetap dicek via dashboard vendor."
                />
              </div>
            </div>

            {/* Feedback Summary Card */}
            <div className="mt-5 rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <MessageSquareText className="h-4 w-4 text-[#0F766E]" aria-hidden="true" />
                  <h3 className="text-sm font-bold text-[#111827]">Masukan Pengguna</h3>
                </div>
                <Link
                  href="/admin/feedback"
                  prefetch={false}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#0F766E] hover:underline"
                >
                  <span>Moderasi Masukan</span>
                  <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                </Link>
              </div>

              <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div>
                  <p className="text-[11px] text-[#5B6779]">Total Responden</p>
                  <p className="tnum-strict mt-0.5 text-lg font-extrabold text-[#111827]">
                    {systemAndFeedback.totalFeedbackCount}
                  </p>
                </div>
                <div>
                  <p className="text-[11px] text-[#5B6779]">Usability</p>
                  <p className="mt-0.5 text-lg font-extrabold text-[#0F766E]">
                    <span className="tnum-strict">{systemAndFeedback.avgUsability.toFixed(1)}</span>
                    /5
                  </p>
                </div>
                <div>
                  <p className="text-[11px] text-[#5B6779]">UI/UX</p>
                  <p className="mt-0.5 text-lg font-extrabold text-[#0F766E]">
                    <span className="tnum-strict">{systemAndFeedback.avgUi.toFixed(1)}</span>/5
                  </p>
                </div>
                <div>
                  <p className="text-[11px] text-[#5B6779]">Business Value</p>
                  <p className="mt-0.5 text-lg font-extrabold text-[#0F766E]">
                    <span className="tnum-strict">
                      {systemAndFeedback.avgBusinessValue.toFixed(1)}
                    </span>
                    /5
                  </p>
                </div>
              </div>
            </div>

            {/* Quick Navigation Shortcuts */}
            <div className="mt-4 flex flex-wrap gap-2 border-t border-[#E5E7EB] pt-4">
              <Link
                href="/admin/jobs"
                prefetch={false}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-[#E5E7EB] bg-white px-3 text-xs font-semibold text-[#111827] hover:bg-[#F8FAFC]"
              >
                <BriefcaseBusiness className="h-3.5 w-3.5 text-[#0F766E]" aria-hidden="true" />
                <span>Tambah / Kelola Loker</span>
              </Link>
              <Link
                href="/admin/users"
                prefetch={false}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-[#E5E7EB] bg-white px-3 text-xs font-semibold text-[#111827] hover:bg-[#F8FAFC]"
              >
                <Users className="h-3.5 w-3.5 text-[#0F766E]" aria-hidden="true" />
                <span>Kelola Pengguna &amp; Kredit</span>
              </Link>
              <Link
                href="/admin/scraper"
                prefetch={false}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-[#E5E7EB] bg-white px-3 text-xs font-semibold text-[#111827] hover:bg-[#F8FAFC]"
              >
                <Activity className="h-3.5 w-3.5 text-[#0F766E]" aria-hidden="true" />
                <span>Status Scraper</span>
              </Link>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
