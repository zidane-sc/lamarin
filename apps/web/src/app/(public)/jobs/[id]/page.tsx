import {
  getJobDetailById,
  getSavedApplicationsByJobIds,
  isValidUuid,
  listSimilarJobs,
} from "@lamarin/db";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Bookmark,
  Briefcase,
  ExternalLink,
  MapPin,
  ShieldAlert,
  Wallet,
} from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cache, Suspense } from "react";
import { JobCopilotSidebarSkeleton } from "@/components/catalog/CatalogSkeletons";
import { CopyJobLinkButton } from "@/components/catalog/CopyJobLinkButton";
import type { SavedBookmarkRef } from "@/components/catalog/JobBookmarkButton";
import { JobCopilotSidebar } from "@/components/catalog/JobCopilotSidebar";
import { MonogramJobCard } from "@/components/catalog/MonogramJobCard";
import { ReportClosedJobButton } from "@/components/catalog/ReportClosedJobButton";
import { buttonVariants } from "@/components/ui/Button";
import { Chip } from "@/components/ui/Chip";
import { Monogram } from "@/components/ui/Monogram";
import { getAuthSessionContext } from "@/lib/auth";
import {
  CLUSTER_META,
  dedupeDescriptionBlocksWithSummary,
  EMPLOYMENT_TYPE_LABELS,
  formatCatalogSalaryDisplay,
  formatEmploymentExperienceText,
  formatJobDescriptionDisplay,
  formatRelativeAgeId,
  getJobFreshnessInfo,
  getNormalizedJobPortalLinks,
  getPortalDisplayLabel,
  parsePlainTextDescription,
  sanitizeSummaryShortDisplay,
  WORK_MODE_LABELS,
} from "@/lib/catalog/format";
import { safeExternalUrl } from "@/lib/security/url";
import { getCachedUserJobPreferences } from "@/lib/server/request-cache";

export const dynamic = "force-dynamic";

const getPublicJobDetail = cache((jobId: string) => getJobDetailById(jobId, null));

export interface JobDetailPageProps {
  params: Promise<{ id: string }>;
}

export async function generateMetadata({ params }: JobDetailPageProps): Promise<Metadata> {
  const { id } = await params;
  if (!isValidUuid(id)) {
    return { title: "Lowongan Tidak Ditemukan — LamarIn" };
  }

  const job = await getPublicJobDetail(id).catch(() => null);
  if (!job) {
    return { title: "Lowongan Tidak Ditemukan — LamarIn" };
  }

  const portalLabel = getPortalDisplayLabel(job.sourcePortal);
  const metaFallback = `Lowongan ${job.title} di ${job.companyName} dari ${portalLabel}. Cek ringkasan peran, kualifikasi, dan kecocokan CV di LamarIn.`;
  const pageTitle = `${job.title} — ${job.companyName} | LamarIn`;
  const pageDescription = sanitizeSummaryShortDisplay(job.summaryShort, metaFallback);
  const canonicalUrl = `/jobs/${id}`;
  return {
    title: pageTitle,
    description: pageDescription,
    alternates: { canonical: canonicalUrl },
    openGraph: {
      type: "article",
      title: pageTitle,
      description: pageDescription,
      url: canonicalUrl,
    },
    twitter: {
      card: "summary_large_image",
      title: pageTitle,
      description: pageDescription,
    },
  };
}

export default async function JobDetailPage({ params }: JobDetailPageProps) {
  const { id } = await params;
  if (!isValidUuid(id)) {
    notFound();
  }

  const job = await getPublicJobDetail(id);
  if (!job) {
    notFound();
  }

  const [session, similarJobs] = await Promise.all([
    getAuthSessionContext().catch(() => null),
    listSimilarJobs({
      jobId: job.id,
      categoryCluster: job.categoryCluster,
      companyName: job.companyName,
      limit: 6,
    }).catch(() => []),
  ]);

  const emptySimilarSavedMap: Record<string, SavedBookmarkRef> = {};
  const [similarSavedMap, userPrefs] = session?.isVerified
    ? await Promise.all([
        similarJobs.length > 0
          ? getSavedApplicationsByJobIds(
              session.userId,
              similarJobs.map((item) => item.id),
            ).catch(() => emptySimilarSavedMap)
          : Promise.resolve(emptySimilarSavedMap),
        getCachedUserJobPreferences(session.userId).catch(() => null),
      ])
    : [emptySimilarSavedMap, null];

  const preferredSalaryMin = userPrefs?.preferredSalaryMin ?? null;

  const nowMs = Date.now();
  const portalLabel = getPortalDisplayLabel(job.sourcePortal);
  const clusterMeta = CLUSTER_META[job.categoryCluster];
  const workModeLabel = WORK_MODE_LABELS[job.workMode] ?? job.workMode;
  const employmentLabel = EMPLOYMENT_TYPE_LABELS[job.employmentType] ?? job.employmentType;
  const employmentExperienceText = formatEmploymentExperienceText(
    job.employmentType,
    job.experienceLevel,
    "full",
  );
  const { text: salaryText, hasExplicitSalary } = formatCatalogSalaryDisplay(job);
  const effectiveSalaryIdr =
    hasExplicitSalary &&
    preferredSalaryMin !== null &&
    preferredSalaryMin > 0 &&
    (job.salaryCurrency || "IDR").toUpperCase() === "IDR"
      ? (job.salaryMax ?? job.salaryMin)
      : null;
  const salaryAlignment: "meets" | "below" | null =
    effectiveSalaryIdr !== null && preferredSalaryMin !== null
      ? effectiveSalaryIdr >= preferredSalaryMin
        ? "meets"
        : "below"
      : null;
  const updatedAge = formatRelativeAgeId(job.lastSeenAt, nowMs);
  const postedAge = job.postedAt ? formatRelativeAgeId(job.postedAt, nowMs) : null;
  const freshness = getJobFreshnessInfo(job, nowMs);
  const locationDisplay = job.city?.trim() || job.locationRaw?.trim() || "Indonesia";
  const portalLinks = getNormalizedJobPortalLinks(job, safeExternalUrl);
  const safeApplyUrl = safeExternalUrl(job.sourceUrl);
  const primaryPortalLink =
    portalLinks[0] ??
    (safeApplyUrl
      ? {
          portal: job.sourcePortal,
          label: portalLabel,
          url: safeApplyUrl,
          isPrimary: true,
        }
      : null);
  const alternatePortalLinks = portalLinks.filter(
    (link) => link.portal !== primaryPortalLink?.portal,
  );
  const allPortalsSummary =
    portalLinks.length > 0 ? portalLinks.map((item) => item.label).join(" · ") : portalLabel;
  const isInternalDirectJob = job.sourcePortal === "manual" || job.sourcePortal === "partner";
  const summaryDisplay = sanitizeSummaryShortDisplay(
    job.summaryShort,
    safeApplyUrl
      ? `Posisi ${job.title} di ${job.companyName} dengan sistem kerja ${workModeLabel.toLowerCase()} (${employmentLabel}) pada bidang ${clusterMeta?.label ?? job.categoryCluster}. Tautan lamaran resmi mengarah langsung ke ${portalLabel}.`
      : `Posisi ${job.title} di ${job.companyName} dengan sistem kerja ${workModeLabel.toLowerCase()} (${employmentLabel}) pada bidang ${clusterMeta?.label ?? job.categoryCluster}.`,
  );
  const rawDescriptionBlocks = parsePlainTextDescription(
    formatJobDescriptionDisplay(job.descriptionRaw),
  );
  const descriptionBlocks = dedupeDescriptionBlocksWithSummary(
    rawDescriptionBlocks,
    summaryDisplay,
  );

  return (
    <div className="bg-[#F5F7FA]">
      <section className="mx-auto w-full max-w-[1640px] px-4 pt-5 pb-24 sm:px-5 lg:px-6 lg:pb-10">
        {/* Top Breadcrumb & Portal Metadata */}
        <div className="flex flex-col justify-between gap-2 pb-4 sm:flex-row sm:items-center">
          <Link
            href="/jobs"
            className="inline-flex min-h-[44px] w-fit items-center gap-1.5 rounded-lg text-sm font-semibold text-[#0F766E] transition-colors hover:text-[#115E59] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F766E] sm:min-h-[36px]"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            <span>Kembali ke Semua Lowongan</span>
          </Link>

          <p className="text-xs font-medium text-[#5B6779]">
            {portalLinks.length > 1 ? `Sumber (${portalLinks.length} portal)` : "Sumber Asli"}:{" "}
            <span className="font-semibold text-[#334155]">{allPortalsSummary}</span> · Diperbarui{" "}
            {updatedAge}
            {freshness.expiresDateLabel ? ` · Batas lamaran ${freshness.expiresDateLabel}` : ""}
          </p>
        </div>

        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_380px] lg:items-start lg:gap-6 wide:grid-cols-[minmax(0,1fr)_400px]">
          {/* Left Main Sheet */}
          <article className="min-w-0 rounded-[14px] border border-[#E5E7EB] bg-white p-5 shadow-card sm:p-7">
            {job.status === "archived" ? (
              <div className="mb-5 flex items-start gap-2.5 rounded-xl border border-[#FDE68A] bg-[#FFFBEB] px-4 py-3 text-xs font-medium text-[#B45309]">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>
                  Lowongan ini telah diarsipkan dari katalog aktif. Periksa status terbarunya di
                  portal resmi sebelum mengirim lamaran.
                </span>
              </div>
            ) : freshness.isExpired ? (
              <div className="mb-5 flex items-start gap-2.5 rounded-xl border border-[#FDE68A] bg-[#FFFBEB] px-4 py-3 text-xs font-medium text-[#B45309]">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>
                  Batas waktu lowongan ini berakhir pada{" "}
                  {freshness.expiresDateLabel ?? "tanggal penutupan"}. Periksa status terbarunya di{" "}
                  {portalLabel} sebelum mengirim lamaran.
                </span>
              </div>
            ) : freshness.isStaleUnseen ? (
              <div className="mb-5 flex items-start gap-2.5 rounded-xl border border-[#FDE68A] bg-[#FFFBEB] px-4 py-3 text-xs font-medium text-[#B45309]">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>
                  Lowongan ini terakhir terkonfirmasi aktif {updatedAge} di {portalLabel}. Pastikan
                  lowongan masih dibuka saat mengakses portal resmi.
                </span>
              </div>
            ) : null}

            {/* Header */}
            <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
              <Monogram name={job.companyName} size="lg" />

              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  {job.isFeatured ? <Chip variant="amber">Partner Unggulan</Chip> : null}
                  <Chip
                    variant="teal"
                    title={portalLinks.length > 1 ? allPortalsSummary : undefined}
                  >
                    {portalLinks.length > 1 ? `${portalLinks.length} Portal` : portalLabel} ·{" "}
                    {clusterMeta?.label ?? job.categoryCluster}
                  </Chip>
                  {postedAge ? <Chip variant="neutral">Tayang {postedAge}</Chip> : null}
                </div>

                <h1 className="mt-3 text-2xl font-extrabold leading-snug tracking-tight text-[#111827] sm:text-[26px]">
                  {job.title}
                </h1>

                <p className="mt-1 text-base font-semibold text-[#334155]">
                  {job.companyName}
                  {job.locationRaw?.trim() ? (
                    <span className="font-normal text-[#5B6779]"> · {job.locationRaw.trim()}</span>
                  ) : null}
                </p>
              </div>
            </div>

            {/* 3 Quick Fact Tiles */}
            <div className="mt-6 grid gap-3 sm:grid-cols-3">
              <div className="rounded-[10px] border border-[#E5E7EB] bg-[#F9FAFB] p-3.5">
                <div className="flex items-center gap-1.5 text-xs font-medium text-[#5B6779]">
                  <MapPin className="h-3.5 w-3.5 text-[#0F766E]" aria-hidden="true" />
                  <span>Lokasi &amp; Sistem Kerja</span>
                </div>
                <p className="mt-1.5 text-sm font-bold text-[#111827]">
                  {workModeLabel} · {locationDisplay}
                </p>
              </div>

              <div className="rounded-[10px] border border-[#E5E7EB] bg-[#F9FAFB] p-3.5">
                <div className="flex items-center gap-1.5 text-xs font-medium text-[#5B6779]">
                  <Briefcase className="h-3.5 w-3.5 text-[#0F766E]" aria-hidden="true" />
                  <span>Tipe &amp; Level</span>
                </div>
                <p className="mt-1.5 text-sm font-bold text-[#111827]">
                  {employmentExperienceText}
                </p>
              </div>

              <div className="rounded-[10px] border border-[#E5E7EB] bg-[#F9FAFB] p-3.5">
                <div className="flex items-center gap-1.5 text-xs font-medium text-[#5B6779]">
                  <Wallet className="h-3.5 w-3.5 text-[#0F766E]" aria-hidden="true" />
                  <span>Estimasi Gaji</span>
                </div>
                <p
                  className={
                    hasExplicitSalary
                      ? "mt-1.5 text-sm font-bold text-[#0F766E]"
                      : "mt-1.5 text-sm font-semibold text-[#5B6779]"
                  }
                >
                  {salaryText}
                </p>
                {salaryAlignment === "meets" ? (
                  <p className="mt-1 text-[11px] font-semibold text-[#15803D]">
                    Sesuai target gaji kamu
                  </p>
                ) : salaryAlignment === "below" ? (
                  <p className="mt-1 text-[11px] font-medium text-[#B45309]">
                    Di bawah target gaji kamu
                  </p>
                ) : null}
              </div>
            </div>

            {/* Primary & Secondary CTAs */}
            <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
              {primaryPortalLink ? (
                <a
                  href={primaryPortalLink.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={buttonVariants({
                    variant: "primary",
                    size: "lg",
                    className: "min-h-[44px] w-full sm:w-auto",
                  })}
                >
                  <span>Lamar di Portal {primaryPortalLink.label}</span>
                  <ExternalLink className="h-4 w-4" aria-hidden="true" />
                </a>
              ) : (
                <span className="inline-flex min-h-[44px] items-center rounded-lg border border-[#E5E7EB] bg-[#F9FAFB] px-4 text-sm font-medium text-[#5B6779]">
                  {isInternalDirectJob
                    ? "Lowongan kurasi langsung — ikuti instruksi lamaran di deskripsi"
                    : "Tautan portal eksternal tidak tersedia"}
                </span>
              )}

              <CopyJobLinkButton jobTitle={job.title} companyName={job.companyName} />
            </div>

            {alternatePortalLinks.length > 0 ? (
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <span className="text-xs font-medium text-[#5B6779]">
                  Lamar di portal lain ({alternatePortalLinks.length}):
                </span>
                {alternatePortalLinks.map((alt) => (
                  <a
                    key={alt.portal}
                    href={alt.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={buttonVariants({
                      variant: "secondary",
                      size: "sm",
                      className: "min-h-[38px] gap-1.5",
                    })}
                  >
                    <span>{alt.label}</span>
                    <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                  </a>
                ))}
              </div>
            ) : null}

            <ReportClosedJobButton jobId={job.id} initialArchived={job.status === "archived"} />

            {/* Role Summary */}
            <section className="mt-8 border-t border-[#E5E7EB] pt-6">
              <h2 className="text-base font-bold text-[#111827]">Ringkasan Peran</h2>
              <p className="mt-2.5 text-sm leading-relaxed text-[#334155]">{summaryDisplay}</p>
            </section>

            {/* Skills */}
            {job.requiredSkills.length > 0 || job.preferredSkills.length > 0 ? (
              <section className="mt-7 border-t border-[#E5E7EB] pt-6">
                <h2 className="text-base font-bold text-[#111827]">Keahlian yang Dicari</h2>

                {job.requiredSkills.length > 0 ? (
                  <div className="mt-3">
                    <p className="mb-2 text-xs font-semibold tracking-wide text-[#5B6779] uppercase">
                      Keahlian Utama
                    </p>
                    <div className="flex flex-wrap gap-2">
                      {job.requiredSkills.map((skill) => (
                        <Chip key={skill} variant="teal">
                          {skill}
                        </Chip>
                      ))}
                    </div>
                  </div>
                ) : null}

                {job.preferredSkills.length > 0 ? (
                  <div className="mt-4">
                    <p className="mb-2 text-xs font-semibold tracking-wide text-[#5B6779] uppercase">
                      Nilai Tambah
                    </p>
                    <div className="flex flex-wrap gap-2">
                      {job.preferredSkills.map((skill) => (
                        <Chip key={skill} variant="neutral">
                          {skill}
                        </Chip>
                      ))}
                    </div>
                  </div>
                ) : null}
              </section>
            ) : null}

            {/* Original Raw Plain-Text Description */}
            <section className="mt-7 border-t border-[#E5E7EB] pt-6">
              <h2 className="text-base font-bold text-[#111827]">
                Kualifikasi &amp; Deskripsi Asli dari {portalLabel}
              </h2>

              {descriptionBlocks.length > 0 ? (
                <div className="mt-3 max-w-[76ch] space-y-3 text-sm leading-relaxed text-[#334155]">
                  {descriptionBlocks.map((block) => {
                    if (block.type === "list") {
                      return (
                        <ul key={block.id} className="list-disc space-y-1.5 pl-5">
                          {block.items.map((item) => (
                            <li key={item.id}>{item.text}</li>
                          ))}
                        </ul>
                      );
                    }

                    return <p key={block.id}>{block.text}</p>;
                  })}
                </div>
              ) : (
                <p className="mt-3 text-sm text-[#5B6779]">
                  Deskripsi rinci tersedia langsung di halaman portal resmi {portalLabel}.
                </p>
              )}
            </section>

            {/* Anti-Scam Safety Notice */}
            <aside
              aria-label="Peringatan keamanan pelamar"
              className="mt-8 flex items-start gap-3 rounded-[12px] border border-[#FDE68A] bg-[#FFFBEB] p-4 text-xs leading-relaxed text-[#92400E]"
            >
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-[#B45309]" aria-hidden="true" />
              <div>
                <p className="font-bold text-[#92400E]">Waspada Penipuan Rekrutmen</p>
                <p className="mt-0.5">
                  LamarIn dan perusahaan resmi tidak pernah memungut biaya pendaftaran, akomodasi,
                  transportasi, atau transfer uang selama proses seleksi kerja.
                </p>
              </div>
            </aside>
          </article>

          {/* Right Streaming Copilot Sidebar */}
          <aside id="copilot-actions" className="space-y-4 scroll-mt-24 lg:sticky lg:top-24">
            <Suspense fallback={<JobCopilotSidebarSkeleton />}>
              <JobCopilotSidebar job={job} />
            </Suspense>
          </aside>
        </div>

        {/* Similar Jobs Section */}
        {similarJobs.length > 0 ? (
          <section className="mt-10 border-t border-[#E5E7EB] pt-8">
            <div className="mb-5 flex flex-col justify-between gap-2 sm:flex-row sm:items-end">
              <div>
                <h2 className="text-xl font-bold tracking-tight text-[#111827]">
                  Loker Serupa di {clusterMeta?.label ?? job.categoryCluster}
                </h2>
                <p className="mt-0.5 text-sm text-[#5B6779]">
                  Peluang aktif lain dalam bidang yang sama untuk membandingkan kualifikasi.
                </p>
              </div>
              <Link
                href={`/jobs?cluster=${job.categoryCluster}`}
                className="inline-flex min-h-[44px] items-center gap-1.5 text-sm font-semibold text-[#0F766E] hover:text-[#115E59] sm:min-h-[36px]"
              >
                <span>Lihat Semua Loker {clusterMeta?.label ?? "Terkait"}</span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            </div>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
              {similarJobs.map((simJob) => (
                <MonogramJobCard
                  key={simJob.id}
                  job={simJob}
                  nowMs={nowMs}
                  savedApplication={similarSavedMap[simJob.id] ?? null}
                  canBookmark={Boolean(session?.isVerified)}
                  bookmarkLoginHref={!session ? `/login?next=/jobs/${simJob.id}` : "/verify-email"}
                  preferredSalaryMin={preferredSalaryMin}
                />
              ))}
            </div>
          </section>
        ) : null}
      </section>

      {/* Mobile Sticky Bottom Apply & Copilot Bar */}
      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-[#E5E7EB] bg-white/95 px-4 py-2.5 backdrop-blur-xs lg:hidden">
        <div className="mx-auto flex max-w-[640px] items-center gap-2.5">
          <a
            href="#copilot-actions"
            className={buttonVariants({
              variant: "secondary",
              size: "md",
              className: "min-h-[44px] shrink-0",
            })}
          >
            <Bookmark className="h-4 w-4" aria-hidden="true" />
            <span>Simpan &amp; AI</span>
          </a>
          {primaryPortalLink ? (
            <a
              href={primaryPortalLink.url}
              target="_blank"
              rel="noopener noreferrer"
              className={buttonVariants({
                variant: "primary",
                size: "md",
                className: "min-h-[44px] flex-1",
              })}
            >
              <span>Lamar di {primaryPortalLink.label}</span>
              <ExternalLink className="h-4 w-4" aria-hidden="true" />
            </a>
          ) : (
            <Link
              href="/jobs"
              className={buttonVariants({
                variant: "primary",
                size: "md",
                className: "min-h-[44px] flex-1",
              })}
            >
              <span>Lihat Loker Serupa</span>
            </Link>
          )}
        </div>
      </div>
    </div>
  );
}
