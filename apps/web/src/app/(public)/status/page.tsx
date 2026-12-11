import type {
  PublicPortalHealthDto,
  PublicPortalStatusSummaryDto,
  ScrapeRunStatus,
} from "@lamarin/db";
import { Activity, AlertTriangle, ArrowRight, Clock, Database, RefreshCw } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { buttonVariants } from "@/components/ui/Button";
import { Chip, type ChipVariant } from "@/components/ui/Chip";
import { Monogram } from "@/components/ui/Monogram";
import {
  CATEGORY_CLUSTERS,
  CLUSTER_META,
  formatRelativeAgeId,
  getPortalDisplayLabel,
  PORTAL_COUNT,
  PORTAL_KEYS,
} from "@/lib/catalog/format";
import { getCachedPortalStatus } from "@/lib/catalog/query";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Status Portal & Kesehatan Katalog — LamarIn",
  description: `Pantau kesehatan ${PORTAL_COUNT} portal lowongan kerja Indonesia, sebaran bidang karier aktif, dan riwayat sinkronisasi terbaru di LamarIn.`,
  alternates: { canonical: "/status" },
  openGraph: {
    title: "Status Portal & Kesehatan Katalog — LamarIn",
    description: `Pantau kesehatan ${PORTAL_COUNT} portal lowongan kerja Indonesia dan sebaran bidang karier aktif di LamarIn.`,
    url: "/status",
  },
  twitter: {
    card: "summary_large_image",
    title: "Status Portal & Kesehatan Katalog — LamarIn",
    description: `Pantau kesehatan ${PORTAL_COUNT} portal lowongan kerja Indonesia dan sebaran bidang karier aktif di LamarIn.`,
  },
};

const EMPTY_STATUS_SUMMARY: PublicPortalStatusSummaryDto = {
  totalActiveJobs: 0,
  totalVectorReadyJobs: 0,
  lastGlobalSyncAt: null,
  portals: PORTAL_KEYS.map((key) => ({
    portal: key,
    displayName: getPortalDisplayLabel(key),
    activeJobsCount: 0,
    lastJobSeenAt: null,
    latestRun: null,
  })),
  clusters: CATEGORY_CLUSTERS.map((cluster) => ({
    cluster,
    count: 0,
  })),
  recentRuns: [],
};

interface StatusBadgeMeta {
  label: string;
  variant: ChipVariant;
}

function getRunStatusMeta(status: ScrapeRunStatus): StatusBadgeMeta {
  switch (status) {
    case "success":
      return { label: "Aktif", variant: "match" };
    case "partial":
      return { label: "Parsial", variant: "amber" };
    case "running":
    case "queued":
      return { label: "Berjalan", variant: "teal" };
    case "failed":
      return { label: "Gangguan", variant: "rose" };
  }
}

function getPortalBadgeMeta(portal: PublicPortalHealthDto): StatusBadgeMeta {
  if (!portal.latestRun) {
    if (portal.activeJobsCount > 0) {
      return { label: "Aktif", variant: "match" };
    }
    return { label: "Menunggu Sinkron", variant: "neutral" };
  }
  return getRunStatusMeta(portal.latestRun.status);
}

function buildHumanPortalNote(portal: PublicPortalHealthDto, nowMs: number): string {
  const latestRun = portal.latestRun;
  if (!latestRun) {
    return portal.activeJobsCount > 0
      ? "Daftar lowongan tersedia dan siap ditelusuri di katalog."
      : "Menunggu jadwal sinkronisasi otomatis pertama.";
  }

  const runTimeText = formatRelativeAgeId(latestRun.finishedAt ?? latestRun.startedAt, nowMs);

  switch (latestRun.status) {
    case "success":
      return `Pembaruan terakhir ${runTimeText} selesai dengan lancar.`;
    case "partial":
      return `Pembaruan ${runTimeText} berhasil sebagian; item lainnya akan dicek ulang otomatis.`;
    case "running":
    case "queued":
      return "Proses sinkronisasi lowongan sedang berlangsung di latar belakang.";
    case "failed":
      return `Koneksi ke sumber ${portal.displayName} terkendala sementara (${runTimeText}) dan akan dicoba ulang pada jadwal berikutnya.`;
  }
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

export default async function PortalStatusPage() {
  let summary = EMPTY_STATUS_SUMMARY;
  let loadFailed = false;

  try {
    summary = await getCachedPortalStatus();
  } catch {
    loadFailed = true;
  }

  const nowMs = Date.now();
  const connectedPortalsCount = summary.portals.filter(
    (item) =>
      item.activeJobsCount > 0 ||
      item.latestRun?.status === "success" ||
      item.latestRun?.status === "partial",
  ).length;
  const healthyPortalsCount = summary.portals.filter(
    (item) => item.latestRun?.status === "success" || (!item.latestRun && item.activeJobsCount > 0),
  ).length;

  const maxClusterCount = summary.clusters.reduce((max, item) => Math.max(item.count, max), 0);

  const lastGlobalSyncRelative = summary.lastGlobalSyncAt
    ? formatRelativeAgeId(summary.lastGlobalSyncAt, nowMs)
    : "Belum ada jadwal";
  const lastGlobalSyncWib = formatWibDateTime(summary.lastGlobalSyncAt);

  return (
    <div className="bg-[#F5F7FA]">
      {/* Page Header */}
      <section className="border-b border-[#E5E7EB] bg-white">
        <div className="mx-auto flex w-full max-w-[1640px] flex-col justify-between gap-4 px-4 py-5 sm:flex-row sm:items-end sm:px-5 sm:py-6 lg:px-6">
          <div className="max-w-2xl">
            <Chip variant="teal">Transparansi Katalog &amp; Sumber Portal</Chip>
            <h1 className="mt-2.5 text-2xl font-extrabold tracking-tight text-[#111827] sm:text-3xl">
              Status Portal &amp; Kesehatan Katalog
            </h1>
            <p className="mt-1.5 text-sm leading-relaxed text-[#5B6779]">
              Pantau ketersediaan {summary.portals.length} portal karier Indonesia, sebaran lowongan
              aktif per bidang, dan riwayat pembaruan katalog terbaru.
            </p>
          </div>

          <Link
            href="/jobs"
            className={buttonVariants({
              variant: "primary",
              size: "md",
              className: "min-h-[44px] w-full shrink-0 sm:w-auto",
            })}
          >
            <span>Jelajahi Lowongan</span>
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        </div>
      </section>

      <div className="mx-auto w-full max-w-[1640px] space-y-6 px-4 py-5 sm:px-5 sm:py-6 lg:px-6">
        {loadFailed ? (
          <div
            role="alert"
            className="flex flex-col justify-between gap-3 rounded-[12px] border border-[#FECDD3] bg-[#FFF1F2] px-4 py-4 text-sm text-[#BE123C] sm:flex-row sm:items-center"
          >
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>
                Data status portal sedang tidak dapat diambil dari server. Silakan muat ulang
                halaman beberapa saat lagi.
              </span>
            </div>
            <Link
              href="/status"
              className={buttonVariants({
                variant: "danger",
                size: "sm",
                className: "min-h-[44px] shrink-0 sm:min-h-[36px]",
              })}
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Muat Ulang</span>
            </Link>
          </div>
        ) : null}

        {/* Live Aggregate KPI Strip */}
        <section aria-label="Ringkasan kesehatan katalog" className="grid gap-4 sm:grid-cols-3">
          <div className="rounded-[12px] border border-[#E5E7EB] bg-white p-5 shadow-card">
            <div className="flex items-center justify-between gap-2 text-xs font-semibold text-[#5B6779]">
              <span>Lowongan Aktif</span>
              <Database className="h-4 w-4 text-[#0F766E]" aria-hidden="true" />
            </div>
            <p className="mt-2.5 text-3xl font-extrabold tracking-tight text-[#111827]">
              <span className="tnum-strict">{summary.totalActiveJobs}</span>
            </p>
            <p className="mt-1 text-xs text-[#5B6779]">
              <span className="tnum-strict font-semibold text-[#0F766E]">
                {summary.totalVectorReadyJobs}
              </span>{" "}
              siap pencocokan AI
            </p>
          </div>

          <div className="rounded-[12px] border border-[#E5E7EB] bg-white p-5 shadow-card">
            <div className="flex items-center justify-between gap-2 text-xs font-semibold text-[#5B6779]">
              <span>Portal Terhubung</span>
              <Activity className="h-4 w-4 text-[#0F766E]" aria-hidden="true" />
            </div>
            <p className="mt-2.5 text-3xl font-extrabold tracking-tight text-[#111827]">
              <span className="tnum-strict">{connectedPortalsCount}</span>{" "}
              <span className="text-base font-semibold text-[#5B6779]">
                / {summary.portals.length}
              </span>
            </p>
            <p className="mt-1 text-xs text-[#5B6779]">
              <span className="tnum-strict font-semibold text-[#15803D]">
                {healthyPortalsCount}
              </span>{" "}
              portal beroperasi normal
            </p>
          </div>

          <div className="rounded-[12px] border border-[#E5E7EB] bg-white p-5 shadow-card">
            <div className="flex items-center justify-between gap-2 text-xs font-semibold text-[#5B6779]">
              <span>Sinkronisasi Terakhir</span>
              <Clock className="h-4 w-4 text-[#0F766E]" aria-hidden="true" />
            </div>
            <p className="mt-2.5 text-2xl font-extrabold tracking-tight text-[#111827] sm:text-[26px]">
              {lastGlobalSyncRelative}
            </p>
            <p className="mt-1 text-xs text-[#5B6779]">
              {lastGlobalSyncWib ?? "Menunggu pembaruan terjadwal pertama"}
            </p>
          </div>
        </section>

        {/* Portal Status Cards Grid */}
        <section aria-labelledby="portal-grid-heading" className="space-y-4">
          <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-end">
            <div>
              <h2
                id="portal-grid-heading"
                className="text-lg font-bold tracking-tight text-[#111827]"
              >
                Kesehatan {summary.portals.length} Sumber Portal Resmi
              </h2>
              <p className="text-xs text-[#5B6779]">
                Ringkasan jumlah lowongan aktif dan hasil pembaruan terakhir tiap portal.
              </p>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {summary.portals.map((portal) => {
              const badgeMeta = getPortalBadgeMeta(portal);
              const lastSeenText = portal.lastJobSeenAt
                ? `Dilihat ${formatRelativeAgeId(portal.lastJobSeenAt, nowMs)}`
                : "Belum ada pemindaian";

              return (
                <article
                  key={portal.portal}
                  className="flex flex-col justify-between rounded-[12px] border border-[#E5E7EB] bg-white p-5 shadow-card"
                >
                  <div>
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex min-w-0 items-center gap-3">
                        <Monogram name={portal.displayName} size="sm" />
                        <div className="min-w-0">
                          <h3 className="truncate text-sm font-bold text-[#111827]">
                            {portal.displayName}
                          </h3>
                          <p className="truncate text-xs text-[#5B6779]">{lastSeenText}</p>
                        </div>
                      </div>

                      <Chip variant={badgeMeta.variant} className="shrink-0">
                        {badgeMeta.label}
                      </Chip>
                    </div>

                    <div className="mt-4 grid grid-cols-3 gap-2">
                      <div className="rounded-lg border border-[#E5E7EB] bg-[#F9FAFB] p-2.5">
                        <p className="text-[11px] font-medium text-[#5B6779]">Aktif</p>
                        <p className="tnum-strict mt-0.5 text-base font-bold text-[#111827]">
                          {portal.activeJobsCount}
                        </p>
                      </div>
                      <div className="rounded-lg border border-[#E5E7EB] bg-[#F9FAFB] p-2.5">
                        <p className="text-[11px] font-medium text-[#5B6779]">Ditemukan</p>
                        <p className="tnum-strict mt-0.5 text-base font-bold text-[#111827]">
                          {portal.latestRun?.jobsFound ?? 0}
                        </p>
                      </div>
                      <div className="rounded-lg border border-[#E5E7EB] bg-[#F9FAFB] p-2.5">
                        <p className="text-[11px] font-medium text-[#5B6779]">Baru / Ubah</p>
                        <p className="mt-0.5 text-base font-bold text-[#0F766E]">
                          <span className="tnum-strict">{portal.latestRun?.jobsInserted ?? 0}</span>
                          <span className="mx-0.5 text-xs font-normal text-[#94A3B8]">/</span>
                          <span className="tnum-strict text-[#334155]">
                            {portal.latestRun?.jobsUpdated ?? 0}
                          </span>
                        </p>
                      </div>
                    </div>

                    <p className="mt-3.5 text-xs leading-relaxed text-[#5B6779]">
                      {buildHumanPortalNote(portal, nowMs)}
                    </p>
                  </div>

                  <div className="mt-4 border-t border-[#F1F5F9] pt-3">
                    <Link
                      href={`/jobs?source=${portal.portal}`}
                      className="inline-flex min-h-[44px] items-center gap-1 text-xs font-semibold text-[#0F766E] transition-colors hover:text-[#115E59] lg:min-h-[32px]"
                    >
                      <span>Lihat lowongan {portal.displayName}</span>
                      <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </Link>
                  </div>
                </article>
              );
            })}
          </div>
        </section>

        {/* 6 Cluster Distribution Bar Chart */}
        <section
          aria-labelledby="cluster-dist-heading"
          className="rounded-[14px] border border-[#E5E7EB] bg-white p-5 shadow-card sm:p-6"
        >
          <div className="flex flex-col justify-between gap-2 border-b border-[#F1F5F9] pb-4 sm:flex-row sm:items-center">
            <div>
              <h2
                id="cluster-dist-heading"
                className="text-lg font-bold tracking-tight text-[#111827]"
              >
                Sebaran Lowongan per Bidang Karier
              </h2>
              <p className="text-xs text-[#5B6779]">
                Klik bidang karier untuk langsung menyaring daftar lowongan aktif.
              </p>
            </div>
            <Chip variant="teal">
              <span className="tnum-strict font-bold">{summary.totalActiveJobs}</span>
              <span>lowongan aktif</span>
            </Chip>
          </div>

          <div className="mt-5 space-y-4">
            {summary.clusters.map((item) => {
              const meta = CLUSTER_META[item.cluster];
              const widthPercent =
                item.count > 0 && maxClusterCount > 0
                  ? Math.max(4, Math.round((item.count / maxClusterCount) * 100))
                  : 0;

              return (
                <div key={item.cluster} className="space-y-1.5">
                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <Link
                        href={`/jobs?cluster=${item.cluster}`}
                        className="inline-flex min-h-[44px] items-center text-sm font-semibold text-[#111827] transition-colors hover:text-[#0F766E] lg:min-h-[28px]"
                      >
                        {meta?.label ?? item.cluster}
                      </Link>
                    </div>
                    <span className="tnum-strict shrink-0 text-sm font-bold text-[#0F766E]">
                      {item.count}
                    </span>
                  </div>

                  <div className="h-2.5 w-full overflow-hidden rounded-full bg-[#EEF2F6]">
                    <div
                      className="h-full rounded-full bg-[#0F766E] transition-all duration-300"
                      style={{ width: `${widthPercent}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* Recent Sync History */}
        <section
          aria-labelledby="sync-history-heading"
          className="rounded-[14px] border border-[#E5E7EB] bg-white p-5 shadow-card sm:p-6"
        >
          <div className="border-b border-[#F1F5F9] pb-4">
            <h2
              id="sync-history-heading"
              className="text-lg font-bold tracking-tight text-[#111827]"
            >
              Riwayat Sinkronisasi Terbaru
            </h2>
            <p className="text-xs text-[#5B6779]">
              Catatan pembaruan terbaru dari seluruh portal karier yang terhubung.
            </p>
          </div>

          {summary.recentRuns.length === 0 ? (
            <div className="mt-5 rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] px-4 py-8 text-center text-sm text-[#5B6779]">
              Belum ada riwayat sinkronisasi yang tercatat saat ini.
            </div>
          ) : (
            <>
              {/* Mobile Cards (390px) */}
              <div className="mt-4 space-y-3 md:hidden">
                {summary.recentRuns.map((run) => {
                  const statusMeta = getRunStatusMeta(run.status);
                  const portalName = getPortalDisplayLabel(run.sourcePortal);
                  const runAge = formatRelativeAgeId(run.finishedAt ?? run.startedAt, nowMs);

                  return (
                    <div
                      key={run.id}
                      className="rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] p-4"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="truncate text-sm font-bold text-[#111827]">{portalName}</p>
                          <p className="mt-0.5 text-xs text-[#5B6779]">
                            {run.triggeredBy === "manual" ? "Manual" : "Otomatis"} · {runAge}
                          </p>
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
                    </div>
                  );
                })}
              </div>

              {/* Desktop Table (>=md) */}
              <div className="mt-4 hidden overflow-x-auto md:block">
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
                    {summary.recentRuns.map((run) => {
                      const statusMeta = getRunStatusMeta(run.status);
                      const portalName = getPortalDisplayLabel(run.sourcePortal);
                      const runAge = formatRelativeAgeId(run.finishedAt ?? run.startedAt, nowMs);

                      return (
                        <tr key={run.id} className="hover:bg-[#F9FAFB]">
                          <td className="py-3 pr-4 font-semibold text-[#111827]">{portalName}</td>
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
                          <td className="py-3 pl-3 text-right text-xs text-[#5B6779]">{runAge}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </section>
      </div>
    </div>
  );
}
