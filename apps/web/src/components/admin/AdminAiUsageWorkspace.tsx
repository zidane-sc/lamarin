"use client";

import type {
  ActionUsageWindowStatsDto,
  AdminAiUsageSummaryDto,
  AiActionType,
  GeminiKeyEventType,
  KeyHealthStatus,
} from "@lamarin/db";
import { CREDIT_COSTS } from "@lamarin/db/credits";
import {
  AlertCircle,
  CheckCircle2,
  Cpu,
  Database,
  FileText,
  KeyRound,
  ListChecks,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldAlert,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Zap,
} from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import {
  AdminAiConfigsPanel,
  type SerializedAiFeatureConfig,
} from "@/components/admin/AdminAiConfigsPanel";
import { AdminAiCvReviewsPanel } from "@/components/admin/AdminAiCvReviewsPanel";
import { AdminAiDeepReviewsPanel } from "@/components/admin/AdminAiDeepReviewsPanel";
import { AdminAiLogsPanel } from "@/components/admin/AdminAiLogsPanel";
import { AdminAiSearchPanel } from "@/components/admin/AdminAiSearchPanel";
import { AdminSubnav } from "@/components/admin/AdminSubnav";
import { Button, buttonVariants } from "@/components/ui/Button";
import { Chip, type ChipVariant } from "@/components/ui/Chip";
import { cn } from "@/components/ui/cn";
import { formatRelativeAgeId } from "@/lib/catalog/format";

type UsageWindow = "24h" | "7d";
export type AdminAiWorkspaceTab =
  | "overview"
  | "cv-reviews"
  | "deep-reviews"
  | "search"
  | "logs"
  | "configs";

export interface AdminAiUsageWorkspaceProps {
  initialSummary: AdminAiUsageSummaryDto;
  initialNowMs: number;
  initialLoadError?: boolean;
  initialConfigs?: SerializedAiFeatureConfig[];
  initialConfigsTableMissing?: boolean;
  initialTab?: AdminAiWorkspaceTab;
}

const DEFAULT_SERIALIZED_CONFIGS: SerializedAiFeatureConfig[] = [
  {
    featureKey: "cv_review",
    isEnabled: true,
    creditCost: CREDIT_COSTS.CV_REVIEW,
    geminiModel: null,
    temperature: 0.1,
    maxOutputTokens: 2500,
    burstLimitPerMin: 5,
    dailyQuotaLimit: 15,
    maintenanceMessage: null,
    customGuidance: null,
    updatedByUserId: null,
    updatedAt: new Date(0).toISOString(),
  },
  {
    featureKey: "cv_builder",
    isEnabled: true,
    creditCost: CREDIT_COSTS.CV_BUILDER,
    geminiModel: null,
    temperature: 0.15,
    maxOutputTokens: 3200,
    burstLimitPerMin: 3,
    dailyQuotaLimit: 10,
    maintenanceMessage: null,
    customGuidance: null,
    updatedByUserId: null,
    updatedAt: new Date(0).toISOString(),
  },
  {
    featureKey: "deep_match",
    isEnabled: true,
    creditCost: CREDIT_COSTS.DEEP_MATCH,
    geminiModel: null,
    temperature: 0.25,
    maxOutputTokens: 1200,
    burstLimitPerMin: 5,
    dailyQuotaLimit: null,
    maintenanceMessage: null,
    customGuidance: null,
    updatedByUserId: null,
    updatedAt: new Date(0).toISOString(),
  },
  {
    featureKey: "nl_search",
    isEnabled: true,
    creditCost: CREDIT_COSTS.NL_SEARCH,
    geminiModel: null,
    temperature: null,
    maxOutputTokens: null,
    burstLimitPerMin: 6,
    dailyQuotaLimit: null,
    maintenanceMessage: null,
    customGuidance: null,
    updatedByUserId: null,
    updatedAt: new Date(0).toISOString(),
  },
];

const ACTION_LABELS: Readonly<Record<AiActionType, { title: string; subtitle: string }>> = {
  nl_search: {
    title: "Pencarian Pintar AI",
    subtitle: "Embedding query & hybrid pgvector",
  },
  cv_review: {
    title: "AI CV Review & OCR",
    subtitle: "Analisis CV, skor ATS, & embedding profil",
  },
  cv_builder: {
    title: "AI CV Builder",
    subtitle: "Penyusunan CV ATS anti-halusinasi & embedding profil",
  },
  deep_match: {
    title: "Deep Match Advice",
    subtitle: "Saran kecocokan mendalam per lowongan",
  },
};

const KEY_HEALTH_META: Readonly<Record<KeyHealthStatus, { label: string; variant: ChipVariant }>> =
  {
    healthy: { label: "Sehat", variant: "match" },
    daily_quota: { label: "Kuota Harian", variant: "amber" },
    rate_limited: { label: "Rate Limit", variant: "amber" },
    auth_issue: { label: "Masalah Auth", variant: "rose" },
    idle: { label: "Belum Terpakai", variant: "neutral" },
  };

const KEY_EVENT_META: Readonly<
  Record<GeminiKeyEventType, { label: string; variant: ChipVariant }>
> = {
  ok: { label: "OK", variant: "match" },
  "429_daily": { label: "429 Harian", variant: "amber" },
  "429_rate": { label: "429 RPM", variant: "amber" },
  auth_error: { label: "Auth Error", variant: "rose" },
  error: { label: "Error", variant: "rose" },
};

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

function formatLatencyMs(value: number | null): string {
  if (value === null || !Number.isFinite(value)) {
    return "—";
  }
  if (value >= 1000) {
    return `${(value / 1000).toFixed(2)} dtk`;
  }
  return `${Math.round(value)} ms`;
}

function readActionStatsForWindow(action: ActionUsageWindowStatsDto, window: UsageWindow) {
  if (window === "24h") {
    return {
      total: action.total24h,
      success: action.success24h,
      fallback: action.fallback24h,
      rateLimited: action.rateLimited24h,
      error: action.error24h,
      issueRate: action.fallbackOrErrorRate24h,
      p50: action.p50LatencyMs24h,
      p95: action.p95LatencyMs24h,
    };
  }
  return {
    total: action.total7d,
    success: action.success7d,
    fallback: action.fallback7d,
    rateLimited: action.rateLimited7d,
    error: action.error7d,
    issueRate: action.fallbackOrErrorRate7d,
    p50: action.p50LatencyMs7d,
    p95: action.p95LatencyMs7d,
  };
}

const AI_WORKSPACE_TABS: ReadonlyArray<{
  key: AdminAiWorkspaceTab;
  label: string;
  icon: typeof Sparkles;
}> = [
  { key: "overview", label: "Overview & Key Pool", icon: Cpu },
  { key: "cv-reviews", label: "AI CV Review", icon: FileText },
  { key: "deep-reviews", label: "AI Deep Review", icon: Zap },
  { key: "search", label: "AI Search & Cache", icon: Search },
  { key: "logs", label: "Log Eksekusi", icon: ListChecks },
  { key: "configs", label: "Pengaturan & Tarif", icon: SlidersHorizontal },
];

export function AdminAiUsageWorkspace({
  initialSummary,
  initialNowMs,
  initialLoadError = false,
  initialConfigs = DEFAULT_SERIALIZED_CONFIGS,
  initialConfigsTableMissing = false,
  initialTab = "overview",
}: AdminAiUsageWorkspaceProps) {
  const [summary, setSummary] = useState<AdminAiUsageSummaryDto>(initialSummary);
  const [configs, setConfigs] = useState<SerializedAiFeatureConfig[]>(initialConfigs);
  const [configsTableMissing, setConfigsTableMissing] = useState<boolean>(
    initialConfigsTableMissing,
  );
  const [activeTab, setActiveTab] = useState<AdminAiWorkspaceTab>(initialTab);
  const [nowMs, setNowMs] = useState<number>(initialNowMs);
  const [activeWindow, setActiveWindow] = useState<UsageWindow>("24h");
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);
  const [maintenanceBusy, setMaintenanceBusy] = useState<string | null>(null);
  const [maintenanceNotice, setMaintenanceNotice] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(
    initialLoadError
      ? "Sebagian data monitoring AI gagal dimuat saat inisialisasi. Coba muat ulang."
      : null,
  );

  async function handleRefresh() {
    if (isRefreshing) {
      return;
    }
    setIsRefreshing(true);
    setErrorMessage(null);
    try {
      const [summaryRes, configsRes] = await Promise.all([
        fetch("/api/admin/ai-usage", {
          method: "GET",
          cache: "no-store",
        }),
        fetch("/api/admin/ai-usage/configs", {
          method: "GET",
          cache: "no-store",
        }).catch(() => null),
      ]);
      const json = (await summaryRes.json()) as {
        data?: { summary?: AdminAiUsageSummaryDto };
        error?: { message?: string };
      };
      if (!summaryRes.ok || !json.data?.summary) {
        throw new Error(json.error?.message ?? "Gagal memperbarui data monitoring AI.");
      }
      setSummary(json.data.summary);

      if (configsRes?.ok) {
        const cfgJson = (await configsRes.json().catch(() => null)) as {
          data?: { items?: SerializedAiFeatureConfig[]; tableMissing?: boolean };
        } | null;
        if (Array.isArray(cfgJson?.data?.items) && cfgJson.data.items.length > 0) {
          setConfigs(cfgJson.data.items);
        }
        if (typeof cfgJson?.data?.tableMissing === "boolean") {
          setConfigsTableMissing(cfgJson.data.tableMissing);
        }
      }

      setNowMs(Date.now());
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : "Gagal memperbarui data monitoring AI.");
    } finally {
      setIsRefreshing(false);
    }
  }

  async function runQuickMaintenance(
    action: "cleanup_expired" | "cleanup_key_events" | "cleanup_usage_logs",
  ) {
    setMaintenanceBusy(action);
    setErrorMessage(null);
    setMaintenanceNotice(null);
    try {
      const res = await fetch("/api/admin/ai-usage/search-cache", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      const json = (await res.json().catch(() => null)) as {
        data?: { deletedCount?: number };
        error?: { message?: string };
      } | null;
      if (!res.ok || !json?.data) {
        throw new Error(json?.error?.message ?? "Gagal menjalankan pemeliharaan AI.");
      }
      const deletedCount = json.data.deletedCount ?? 0;
      setMaintenanceNotice(
        action === "cleanup_expired"
          ? `Cache L2 expired dibersihkan (${deletedCount} entri dihapus).`
          : action === "cleanup_usage_logs"
            ? `Log eksekusi AI >90 hari dibersihkan (${deletedCount} entri dihapus).`
            : `Log kendala kunci Gemini >30 hari dibersihkan (${deletedCount} entri dihapus).`,
      );
      void handleRefresh();
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : "Gagal menjalankan pemeliharaan AI.");
    } finally {
      setMaintenanceBusy(null);
    }
  }

  function handleTabSwitch(nextTab: AdminAiWorkspaceTab) {
    setActiveTab(nextTab);
    if (typeof window !== "undefined") {
      const nextUrl =
        nextTab === "overview"
          ? window.location.pathname
          : `${window.location.pathname}?tab=${encodeURIComponent(nextTab)}`;
      window.history.replaceState(null, "", nextUrl);
    }
  }

  function handleConfigUpdated(nextConfig: SerializedAiFeatureConfig) {
    setConfigs((prev) =>
      prev.map((item) => (item.featureKey === nextConfig.featureKey ? nextConfig : item)),
    );
  }

  const totalCalls24h = summary.actions.reduce((acc, item) => acc + item.total24h, 0);
  const successCalls24h = summary.actions.reduce((acc, item) => acc + item.success24h, 0);
  const issueCalls24h = summary.actions.reduce(
    (acc, item) => acc + item.fallback24h + item.error24h,
    0,
  );
  const healthyKeysCount = summary.keyPool.filter(
    (k) => k.inCurrentPool && k.status === "healthy",
  ).length;
  const dailyQuotaKeysCount = summary.keyPool.filter(
    (k) => k.inCurrentPool && k.status === "daily_quota",
  ).length;
  const authIssueKeysCount = summary.keyPool.filter(
    (k) => k.inCurrentPool && k.status === "auth_issue",
  ).length;

  const indexPercent =
    summary.vectorIndex.activeJobs > 0
      ? Math.round((summary.vectorIndex.vectorReadyJobs / summary.vectorIndex.activeJobs) * 1000) /
        10
      : 0;
  const generatedWib = formatWibDateTime(summary.generatedAt);

  return (
    <div className="bg-[#F5F7FA] pb-14">
      <section className="border-b border-[#E5E7EB] bg-white">
        <div className="mx-auto w-full max-w-[1640px] px-4 py-5 sm:px-5 lg:px-6">
          <div className="flex flex-col justify-between gap-5 lg:flex-row lg:items-end">
            <div className="max-w-2xl min-w-0">
              <Chip variant="teal">AI Control Center &amp; Kuota</Chip>
              <h1 className="mt-3 text-2xl font-extrabold tracking-tight text-[#111827] sm:text-3xl">
                Kontrol Penuh AI, Cache, &amp; Pool API Key
              </h1>
              <p className="mt-2 text-sm leading-relaxed text-[#5B6779]">
                Kelola hasil AI CV Review, reset cache AI Deep Review, uji AI Search Playground,
                audit log eksekusi AI, dan ubah tarif/model/status fitur AI secara real-time.
              </p>
            </div>

            <div className="flex flex-col items-start gap-2 sm:items-end">
              <Button
                variant="secondary"
                size="md"
                onClick={() => void handleRefresh()}
                disabled={isRefreshing}
                className="min-h-[44px] w-full sm:w-auto"
              >
                <RefreshCw
                  className={cn("h-4 w-4", isRefreshing && "animate-spin")}
                  aria-hidden="true"
                />
                <span>{isRefreshing ? "Memuat..." : "Muat Ulang"}</span>
              </Button>
              {generatedWib ? (
                <p className="text-xs text-[#5B6779]">Diperbarui: {generatedWib}</p>
              ) : null}
            </div>
          </div>

          <AdminSubnav />

          {/* Internal AI Control Center Tabs */}
          <div
            role="tablist"
            aria-label="Submenu kontrol fitur AI"
            className="mt-4 flex flex-wrap items-center gap-1.5 border-t border-[#F1F5F9] pt-4"
          >
            {AI_WORKSPACE_TABS.map((tab) => {
              const Icon = tab.icon;
              const isSelected = activeTab === tab.key;
              return (
                <button
                  key={tab.key}
                  type="button"
                  role="tab"
                  aria-selected={isSelected}
                  onClick={() => handleTabSwitch(tab.key)}
                  className={cn(
                    "inline-flex min-h-[40px] cursor-pointer items-center gap-2 rounded-lg border px-3.5 text-xs font-semibold transition-colors",
                    isSelected
                      ? "border-[#0F766E] bg-[#0F766E] text-white"
                      : "border-[#E5E7EB] bg-white text-[#334155] hover:border-[#99F6E4] hover:text-[#0F766E]",
                  )}
                >
                  <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>

          {maintenanceNotice ? (
            <div
              role="status"
              className="mt-4 flex items-center gap-2 rounded-xl border border-[#86EFAC] bg-[#DCFCE7] px-4 py-3 text-xs font-semibold text-[#15803D]"
            >
              <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{maintenanceNotice}</span>
            </div>
          ) : null}

          {errorMessage ? (
            <div
              role="alert"
              className="mt-4 flex items-center justify-between gap-3 rounded-xl border border-[#FECDD3] bg-[#FFF1F2] px-4 py-3 text-sm text-[#BE123C]"
            >
              <div className="flex items-center gap-2">
                <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{errorMessage}</span>
              </div>
              <Button
                variant="danger"
                size="sm"
                onClick={() => void handleRefresh()}
                className="min-h-[44px] shrink-0"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Coba Lagi</span>
              </Button>
            </div>
          ) : null}
        </div>
      </section>

      <div className="mx-auto w-full max-w-[1640px] space-y-6 px-4 pt-5 sm:px-5 lg:px-6">
        {activeTab === "overview" ? (
          <>
            {/* Feature Status & Pricing Quick Strip */}
            <section
              aria-label="Status dan tarif fitur AI aktif"
              className="grid gap-3 md:grid-cols-3"
            >
              {configs.map((cfg) => {
                const label = ACTION_LABELS[cfg.featureKey];
                return (
                  <div
                    key={cfg.featureKey}
                    className="flex items-center justify-between gap-3 rounded-[14px] border border-[#E5E7EB] bg-white p-4 shadow-card"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <p className="truncate text-sm font-bold text-[#111827]">{label.title}</p>
                        <Chip variant={cfg.isEnabled ? "match" : "rose"}>
                          {cfg.isEnabled ? "Aktif" : "Maintenance"}
                        </Chip>
                      </div>
                      <p className="tnum-strict mt-1 text-xs text-[#5B6779]">
                        Tarif: <strong className="text-[#0F766E]">{cfg.creditCost} kr</strong> ·
                        Burst {cfg.burstLimitPerMin}/mnt
                        {cfg.geminiModel ? ` · ${cfg.geminiModel}` : ""}
                      </p>
                    </div>
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      onClick={() => handleTabSwitch("configs")}
                      className="shrink-0"
                    >
                      Kelola
                    </Button>
                  </div>
                );
              })}
            </section>

            {/* Quick Maintenance Bar */}
            <section className="flex flex-wrap items-center justify-between gap-3 rounded-[14px] border border-[#E5E7EB] bg-white px-5 py-4 shadow-card">
              <div>
                <h2 className="text-sm font-bold text-[#111827]">
                  Pemeliharaan Cepat Cache &amp; Vektor AI
                </h2>
                <p className="text-xs text-[#5B6779]">
                  Bersihkan cache query kedaluwarsa, hapus log kunci lama, atau lengkapi indeks
                  vektor lowongan.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={maintenanceBusy !== null}
                  onClick={() => void runQuickMaintenance("cleanup_expired")}
                >
                  <Database className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Bersihkan Cache Expired ({summary.queryCache.expiredEntries})</span>
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={maintenanceBusy !== null}
                  onClick={() => void runQuickMaintenance("cleanup_key_events")}
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Prune Log Key (&gt;30 Hari)</span>
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={maintenanceBusy !== null}
                  onClick={() => void runQuickMaintenance("cleanup_usage_logs")}
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Prune Log AI (&gt;90 Hari)</span>
                </Button>
                <Link
                  href="/admin/jobs?vectorStatus=missing"
                  className={buttonVariants({ variant: "soft", size: "sm" })}
                >
                  <Cpu className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Index Vektor Loker Kosong</span>
                </Link>
              </div>
            </section>

            {/* Executive KPI Cards */}
            <section
              aria-label="Ringkasan kesehatan AI"
              className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4"
            >
              <div className="bg-midnight-petrol rounded-[14px] p-5 text-white shadow-proof">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-semibold uppercase tracking-wider text-[#99F6E4]">
                    Pool Kunci Gemini
                  </p>
                  <KeyRound className="h-4 w-4 text-[#99F6E4]" aria-hidden="true" />
                </div>
                <p className="tnum-strict mt-2 text-3xl font-extrabold tracking-tight">
                  {summary.poolSize}
                </p>
                <p className="mt-1 text-xs text-[#CCFBF1]">
                  {healthyKeysCount} sehat · {dailyQuotaKeysCount} limit harian
                  {authIssueKeysCount > 0 ? ` · ${authIssueKeysCount} auth` : ""}
                </p>
              </div>

              <div className="rounded-[14px] border border-[#E5E7EB] bg-white p-5 shadow-card">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-semibold uppercase tracking-wider text-[#5B6779]">
                    Cache L2 Bersama
                  </p>
                  <Database className="h-4 w-4 text-[#0F766E]" aria-hidden="true" />
                </div>
                <p className="tnum-strict mt-2 text-3xl font-extrabold tracking-tight text-[#111827]">
                  {summary.queryCache.totalHits}
                </p>
                <p className="mt-1 text-xs text-[#5B6779]">
                  Hits dihemat · {summary.queryCache.activeEntries} entri aktif (
                  {summary.queryCache.l2SharePercent}% pangsa 7h)
                </p>
              </div>

              <div className="rounded-[14px] border border-[#E5E7EB] bg-white p-5 shadow-card">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-semibold uppercase tracking-wider text-[#5B6779]">
                    Panggilan AI (24 Jam)
                  </p>
                  <Sparkles className="h-4 w-4 text-[#0F766E]" aria-hidden="true" />
                </div>
                <p className="tnum-strict mt-2 text-3xl font-extrabold tracking-tight text-[#111827]">
                  {totalCalls24h}
                </p>
                <p className="mt-1 text-xs text-[#5B6779]">
                  {successCalls24h} sukses · {issueCalls24h} fallback/error
                </p>
              </div>

              <div className="rounded-[14px] border border-[#E5E7EB] bg-white p-5 shadow-card">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-semibold uppercase tracking-wider text-[#5B6779]">
                    Vector Index Aktif
                  </p>
                  <Cpu className="h-4 w-4 text-[#0F766E]" aria-hidden="true" />
                </div>
                <p className="tnum-strict mt-2 text-3xl font-extrabold tracking-tight text-[#111827]">
                  {indexPercent}%
                </p>
                <p className="tnum-strict mt-1 text-xs text-[#5B6779]">
                  {summary.vectorIndex.vectorReadyJobs} / {summary.vectorIndex.activeJobs} lowongan
                  ({summary.vectorIndex.embeddingModel})
                </p>
              </div>
            </section>

            {/* Action Breakdown */}
            <section className="rounded-[14px] border border-[#E5E7EB] bg-white p-5 shadow-card sm:p-6">
              <div className="flex flex-col justify-between gap-3 border-b border-[#E5E7EB] pb-4 sm:flex-row sm:items-center">
                <div>
                  <h2 className="text-base font-bold text-[#111827]">
                    Konsumsi &amp; Latensi per Fitur AI
                  </h2>
                  <p className="mt-0.5 text-xs text-[#5B6779]">
                    Termasuk persentase fallback/error serta persentil latensi p50 dan p95 dari
                    <code className="ml-1 rounded bg-[#F1F5F9] px-1.5 py-0.5 text-[11px]">
                      ai_usage_logs
                    </code>
                    .
                  </p>
                </div>

                <fieldset
                  aria-label="Pilih rentang waktu statistik"
                  className="m-0 inline-flex rounded-lg border border-[#E5E7EB] bg-[#F8FAFC] p-1"
                >
                  <legend className="sr-only">Pilih rentang waktu statistik</legend>
                  {(["24h", "7d"] as const).map((win) => (
                    <button
                      key={win}
                      type="button"
                      onClick={() => setActiveWindow(win)}
                      className={cn(
                        "min-h-[36px] cursor-pointer rounded-md px-3 text-xs font-semibold transition-colors",
                        activeWindow === win
                          ? "bg-[#0F766E] text-white"
                          : "text-[#334155] hover:text-[#111827]",
                      )}
                    >
                      {win === "24h" ? "24 Jam Terakhir" : "7 Hari Terakhir"}
                    </button>
                  ))}
                </fieldset>
              </div>

              <div className="mt-4 overflow-x-auto">
                <table className="w-full min-w-[680px] border-collapse text-left text-sm">
                  <thead>
                    <tr className="border-b border-[#E5E7EB] text-xs font-semibold uppercase tracking-wider text-[#5B6779]">
                      <th className="py-2.5 pr-4">Fitur</th>
                      <th className="px-3 py-2.5 text-right">Total</th>
                      <th className="px-3 py-2.5 text-right">Sukses</th>
                      <th className="px-3 py-2.5 text-right">Fallback</th>
                      <th className="px-3 py-2.5 text-right">Rate Limited</th>
                      <th className="px-3 py-2.5 text-right">Error</th>
                      <th className="px-3 py-2.5 text-right">Rasio Kendala</th>
                      <th className="px-3 py-2.5 text-right">Latensi p50</th>
                      <th className="pl-3 py-2.5 text-right">Latensi p95</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F1F5F9]">
                    {summary.actions.map((action) => {
                      const meta = ACTION_LABELS[action.actionType];
                      const stats = readActionStatsForWindow(action, activeWindow);
                      return (
                        <tr key={action.actionType} className="hover:bg-[#F9FAFB]">
                          <td className="py-3 pr-4">
                            <p className="font-semibold text-[#111827]">{meta.title}</p>
                            <p className="text-xs text-[#5B6779]">{meta.subtitle}</p>
                          </td>
                          <td className="tnum-strict px-3 py-3 text-right font-bold text-[#111827]">
                            {stats.total}
                          </td>
                          <td className="tnum-strict px-3 py-3 text-right font-semibold text-[#15803D]">
                            {stats.success}
                          </td>
                          <td className="tnum-strict px-3 py-3 text-right font-semibold text-[#B45309]">
                            {stats.fallback}
                          </td>
                          <td className="tnum-strict px-3 py-3 text-right text-[#334155]">
                            {stats.rateLimited}
                          </td>
                          <td className="tnum-strict px-3 py-3 text-right font-semibold text-[#BE123C]">
                            {stats.error}
                          </td>
                          <td className="tnum-strict px-3 py-3 text-right">
                            <Chip
                              variant={
                                stats.issueRate >= 20
                                  ? "rose"
                                  : stats.issueRate > 0
                                    ? "amber"
                                    : "match"
                              }
                            >
                              {stats.issueRate}%
                            </Chip>
                          </td>
                          <td className="tnum-strict px-3 py-3 text-right text-[#334155]">
                            {formatLatencyMs(stats.p50)}
                          </td>
                          <td className="tnum-strict pl-3 py-3 text-right text-[#334155]">
                            {formatLatencyMs(stats.p95)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E5E7EB] bg-[#F8FAFC] px-4 py-3 text-xs text-[#5B6779]">
                <span>
                  Cache L2 aktif saat ini:{" "}
                  <strong className="tnum-strict text-[#111827]">
                    {summary.queryCache.activeEntries}
                  </strong>{" "}
                  entri · Kedaluwarsa:{" "}
                  <strong className="tnum-strict text-[#111827]">
                    {summary.queryCache.expiredEntries}
                  </strong>{" "}
                  · Entri terpakai 24j terakhir:{" "}
                  <strong className="tnum-strict text-[#111827]">
                    {summary.queryCache.activeLast24h}
                  </strong>
                </span>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => handleTabSwitch("search")}
                >
                  Kelola Cache &amp; Playground →
                </Button>
              </div>
            </section>

            {/* Key Pool Telemetry Table */}
            <section className="rounded-[14px] border border-[#E5E7EB] bg-white p-5 shadow-card sm:p-6">
              <div className="flex flex-col justify-between gap-2 border-b border-[#E5E7EB] pb-4 sm:flex-row sm:items-center">
                <div>
                  <h2 className="text-base font-bold text-[#111827]">
                    Kesehatan Pool Kunci Gemini (SHA-8)
                  </h2>
                  <p className="mt-0.5 text-xs text-[#5B6779]">
                    Hanya menampilkan 8 karakter hash SHA-256 dan status kuota dari{" "}
                    <code className="rounded bg-[#F1F5F9] px-1.5 py-0.5 text-[11px]">
                      gemini_key_events
                    </code>
                    . Tidak ada kunci mentah yang disimpan atau dikirim ke browser.
                  </p>
                </div>
                <Chip variant="neutral" className="self-start sm:self-auto">
                  <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{summary.keyPool.length} fingerprint terpantau</span>
                </Chip>
              </div>

              {summary.keyPool.length === 0 ? (
                <p className="mt-4 rounded-xl border border-[#E5E7EB] bg-[#F8FAFC] p-4 text-sm text-[#5B6779]">
                  Belum ada kunci Gemini aktif atau event tercatat di lingkungan ini.
                </p>
              ) : (
                <div className="mt-4 overflow-x-auto">
                  <table className="w-full min-w-[780px] border-collapse text-left text-sm">
                    <thead>
                      <tr className="border-b border-[#E5E7EB] text-xs font-semibold uppercase tracking-wider text-[#5B6779]">
                        <th className="py-2.5 pr-3">Posisi</th>
                        <th className="px-3 py-2.5">Fingerprint</th>
                        <th className="px-3 py-2.5">Status</th>
                        <th className="px-3 py-2.5 text-right">24j OK</th>
                        <th className="px-3 py-2.5 text-right">24j 429 Harian</th>
                        <th className="px-3 py-2.5 text-right">24j 429 RPM</th>
                        <th className="px-3 py-2.5 text-right">24j Error</th>
                        <th className="px-3 py-2.5 text-right">7j Total</th>
                        <th className="px-3 py-2.5">Model Terakhir</th>
                        <th className="pl-3 py-2.5">Aktivitas Terakhir</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#F1F5F9]">
                      {summary.keyPool.map((item) => {
                        const badge = KEY_HEALTH_META[item.status];
                        const total7d =
                          item.ok7d +
                          item.daily429_7d +
                          item.rate429_7d +
                          item.authError7d +
                          item.error7d;
                        const err24h = item.authError24h + item.error24h;
                        const lastRelative = item.lastEventAt
                          ? formatRelativeAgeId(item.lastEventAt, nowMs)
                          : "Belum ada aktivitas";
                        return (
                          <tr key={item.keySha8} className="hover:bg-[#F9FAFB]">
                            <td className="tnum-strict py-3 pr-3 font-semibold text-[#334155]">
                              {item.poolPosition !== null ? `#${item.poolPosition}` : "Arsip"}
                            </td>
                            <td className="px-3 py-3">
                              <code className="rounded bg-[#F1F5F9] px-2 py-0.5 font-mono text-xs font-semibold text-[#111827]">
                                {item.keySha8}
                              </code>
                            </td>
                            <td className="px-3 py-3">
                              <Chip variant={badge.variant}>{badge.label}</Chip>
                            </td>
                            <td className="tnum-strict px-3 py-3 text-right font-semibold text-[#15803D]">
                              {item.ok24h}
                            </td>
                            <td className="tnum-strict px-3 py-3 text-right font-semibold text-[#B45309]">
                              {item.daily429_24h}
                            </td>
                            <td className="tnum-strict px-3 py-3 text-right text-[#334155]">
                              {item.rate429_24h}
                            </td>
                            <td className="tnum-strict px-3 py-3 text-right font-semibold text-[#BE123C]">
                              {err24h}
                            </td>
                            <td className="tnum-strict px-3 py-3 text-right text-[#334155]">
                              {total7d}
                            </td>
                            <td className="px-3 py-3 text-xs text-[#5B6779]">
                              {item.lastModel ?? "—"}
                            </td>
                            <td className="pl-3 py-3 text-xs text-[#5B6779]">{lastRelative}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            {/* Failure reasons + Recent key issues */}
            <section className="grid gap-6 lg:grid-cols-2">
              <div className="rounded-[14px] border border-[#E5E7EB] bg-white p-5 shadow-card sm:p-6">
                <h2 className="text-base font-bold text-[#111827]">
                  Alasan Fallback &amp; Error Teratas (7 Hari)
                </h2>
                <p className="mt-0.5 text-xs text-[#5B6779]">
                  Dirangkum dari <code className="rounded bg-[#F1F5F9] px-1">metadata_json</code>{" "}
                  pada <code className="rounded bg-[#F1F5F9] px-1">ai_usage_logs</code>.
                </p>

                {summary.topFailureReasons7d.length === 0 ? (
                  <p className="mt-4 rounded-xl border border-[#E5E7EB] bg-[#F8FAFC] p-4 text-sm text-[#5B6779]">
                    Tidak ada fallback atau error tercatat dalam 7 hari terakhir.
                  </p>
                ) : (
                  <ul className="mt-4 space-y-2.5">
                    {summary.topFailureReasons7d.map((item) => (
                      <li
                        key={`${item.status}:${item.reason}`}
                        className="flex items-start justify-between gap-3 rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] px-3.5 py-2.5"
                      >
                        <div className="min-w-0">
                          <p className="break-words text-sm font-medium text-[#111827]">
                            {item.reason}
                          </p>
                          <div className="mt-1">
                            <Chip variant={item.status === "error" ? "rose" : "amber"}>
                              {item.status}
                            </Chip>
                          </div>
                        </div>
                        <span className="tnum-strict shrink-0 rounded-full bg-white px-2.5 py-0.5 text-xs font-bold text-[#111827]">
                          {item.count7d}x
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="rounded-[14px] border border-[#E5E7EB] bg-white p-5 shadow-card sm:p-6">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h2 className="text-base font-bold text-[#111827]">
                      Log Kendala Kunci Terbaru (7 Hari)
                    </h2>
                    <p className="mt-0.5 text-xs text-[#5B6779]">
                      Maksimal 20 kejadian non-OK terakhir lintas instance &amp; scraper.
                    </p>
                  </div>
                  <ShieldAlert className="h-4 w-4 text-[#B45309]" aria-hidden="true" />
                </div>

                {summary.recentKeyIssues.length === 0 ? (
                  <p className="mt-4 rounded-xl border border-[#E5E7EB] bg-[#F8FAFC] p-4 text-sm text-[#5B6779]">
                    Belum ada kejadian 429 atau error kunci tercatat dalam 7 hari terakhir.
                  </p>
                ) : (
                  <ul className="mt-4 space-y-2">
                    {summary.recentKeyIssues.map((ev) => {
                      const meta = KEY_EVENT_META[ev.eventType];
                      const wib = formatWibDateTime(ev.createdAt);
                      return (
                        <li
                          key={ev.id}
                          className="rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] px-3.5 py-2.5 text-xs"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-2">
                              <code className="rounded bg-white px-2 py-0.5 font-mono font-bold text-[#111827]">
                                {ev.keySha8}
                              </code>
                              <Chip variant={meta.variant}>{meta.label}</Chip>
                              <span className="font-medium text-[#334155]">{ev.model}</span>
                              <span className="text-[#5B6779]">({ev.operation})</span>
                              {ev.httpStatus !== null ? (
                                <span className="tnum-strict text-[#5B6779]">
                                  HTTP {ev.httpStatus}
                                </span>
                              ) : null}
                            </div>
                            <span className="text-[#5B6779]">
                              {wib ?? formatRelativeAgeId(ev.createdAt, nowMs)}
                            </span>
                          </div>
                          {ev.errorMessage ? (
                            <p className="mt-1.5 break-all rounded bg-white px-2 py-1 font-mono text-[11px] text-[#BE123C]">
                              {ev.errorMessage}
                            </p>
                          ) : null}
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            </section>
          </>
        ) : null}

        {activeTab === "cv-reviews" ? <AdminAiCvReviewsPanel /> : null}
        {activeTab === "deep-reviews" ? <AdminAiDeepReviewsPanel /> : null}
        {activeTab === "search" ? <AdminAiSearchPanel /> : null}
        {activeTab === "logs" ? <AdminAiLogsPanel /> : null}
        {activeTab === "configs" ? (
          <AdminAiConfigsPanel
            initialConfigs={configs}
            tableMissing={configsTableMissing}
            onConfigUpdated={handleConfigUpdated}
          />
        ) : null}
      </div>
    </div>
  );
}
