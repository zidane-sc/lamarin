import { getJobDetailById, isValidUuid } from "@lamarin/db";
import {
  AlertTriangle,
  ArrowLeft,
  Bookmark,
  Briefcase,
  ExternalLink,
  MapPin,
  Wallet,
} from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cache, Suspense } from "react";
import { JobCopilotSidebarSkeleton } from "@/components/catalog/CatalogSkeletons";
import { JobCopilotSidebar } from "@/components/catalog/JobCopilotSidebar";
import { buttonVariants } from "@/components/ui/Button";
import { Chip } from "@/components/ui/Chip";
import { Monogram } from "@/components/ui/Monogram";
import {
  CLUSTER_META,
  EMPLOYMENT_TYPE_LABELS,
  EXPERIENCE_LEVEL_LABELS,
  formatRelativeAgeId,
  formatSalaryRangeText,
  getPortalDisplayLabel,
  WORK_MODE_LABELS,
} from "@/lib/catalog/format";
import { safeExternalUrl } from "@/lib/security/url";

export const dynamic = "force-dynamic";

const getPublicJobDetail = cache((jobId: string) => getJobDetailById(jobId, null));

type DescriptionBlock =
  | { id: string; type: "paragraph"; text: string }
  | { id: string; type: "list"; items: Array<{ id: string; text: string }> };

const BULLET_LINE_PATTERN = /^(?:[-*•▪◦]|\d+[.)])\s+/;

function parsePlainTextDescription(raw: string): DescriptionBlock[] {
  const normalized = raw.replace(/\r\n/g, "\n").trim();
  if (normalized.length === 0) {
    return [];
  }

  const lines = normalized.split("\n");
  const blocks: DescriptionBlock[] = [];
  let paragraphLines: string[] = [];
  let listItems: Array<{ id: string; text: string }> = [];
  let blockSeq = 0;

  function flushParagraph() {
    if (paragraphLines.length > 0) {
      blockSeq += 1;
      blocks.push({ id: `p-${blockSeq}`, type: "paragraph", text: paragraphLines.join(" ") });
      paragraphLines = [];
    }
  }

  function flushList() {
    if (listItems.length > 0) {
      blockSeq += 1;
      blocks.push({ id: `list-${blockSeq}`, type: "list", items: listItems });
      listItems = [];
    }
  }

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (line.length === 0) {
      flushParagraph();
      flushList();
      continue;
    }

    if (BULLET_LINE_PATTERN.test(line)) {
      flushParagraph();
      const cleaned = line.replace(BULLET_LINE_PATTERN, "").trim();
      if (cleaned.length > 0) {
        listItems.push({ id: `li-${blockSeq + 1}-${listItems.length + 1}`, text: cleaned });
      }
      continue;
    }

    flushList();
    paragraphLines.push(line);
  }

  flushParagraph();
  flushList();
  return blocks;
}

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
  return {
    title: `${job.title} — ${job.companyName} | LamarIn`,
    description:
      job.summaryShort?.trim() ||
      `Lowongan ${job.title} di ${job.companyName} dari ${portalLabel}. Cek ringkasan peran, kualifikasi, dan kecocokan CV di LamarIn.`,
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

  const nowMs = Date.now();
  const portalLabel = getPortalDisplayLabel(job.sourcePortal);
  const clusterMeta = CLUSTER_META[job.categoryCluster];
  const workModeLabel = WORK_MODE_LABELS[job.workMode] ?? job.workMode;
  const employmentLabel = EMPLOYMENT_TYPE_LABELS[job.employmentType] ?? job.employmentType;
  const experienceLabel = EXPERIENCE_LEVEL_LABELS[job.experienceLevel] ?? job.experienceLevel;
  const salaryText = formatSalaryRangeText(job.salaryMin, job.salaryMax, job.salaryCurrency);
  const updatedAge = formatRelativeAgeId(job.lastSeenAt, nowMs);
  const postedAge = job.postedAt ? formatRelativeAgeId(job.postedAt, nowMs) : null;
  const locationDisplay = job.city?.trim() || job.locationRaw?.trim() || "Indonesia";
  const safeApplyUrl = safeExternalUrl(job.sourceUrl);
  const descriptionBlocks = parsePlainTextDescription(job.descriptionRaw);

  return (
    <div className="bg-[#F5F7FA]">
      <section className="mx-auto max-w-[1200px] px-4 py-7 sm:px-6 lg:px-[52px]">
        {/* Top Breadcrumb & Portal Metadata */}
        <div className="flex flex-col justify-between gap-2 pb-5 sm:flex-row sm:items-center">
          <Link
            href="/jobs"
            className="inline-flex min-h-[44px] w-fit items-center gap-1.5 rounded-lg text-sm font-semibold text-[#0F766E] transition-colors hover:text-[#115E59] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F766E] sm:min-h-[36px]"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            <span>Kembali ke Semua Lowongan</span>
          </Link>

          <p className="text-xs font-medium text-[#5B6779]">
            Sumber Asli: <span className="font-semibold text-[#334155]">{portalLabel}</span> ·
            Diperbarui {updatedAge}
          </p>
        </div>

        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_360px] lg:items-start">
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
            ) : null}

            {/* Header */}
            <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
              <Monogram name={job.companyName} size="lg" />

              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  {job.isFeatured ? <Chip variant="amber">Partner Unggulan</Chip> : null}
                  <Chip variant="teal">
                    {portalLabel} · {clusterMeta?.label ?? job.categoryCluster}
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
                  {employmentLabel} · {experienceLabel}
                </p>
              </div>

              <div className="rounded-[10px] border border-[#E5E7EB] bg-[#F9FAFB] p-3.5">
                <div className="flex items-center gap-1.5 text-xs font-medium text-[#5B6779]">
                  <Wallet className="h-3.5 w-3.5 text-[#0F766E]" aria-hidden="true" />
                  <span>Estimasi Gaji</span>
                </div>
                <p className="mt-1.5 text-sm font-bold text-[#0F766E]">{salaryText}</p>
              </div>
            </div>

            {/* Primary & Secondary CTAs */}
            <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
              {safeApplyUrl ? (
                <a
                  href={safeApplyUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={buttonVariants({
                    variant: "primary",
                    size: "lg",
                    className: "min-h-[44px] w-full sm:w-auto",
                  })}
                >
                  <span>Lamar di Portal {portalLabel}</span>
                  <ExternalLink className="h-4 w-4" aria-hidden="true" />
                </a>
              ) : (
                <span className="inline-flex min-h-[44px] items-center rounded-lg border border-[#E5E7EB] bg-[#F9FAFB] px-4 text-sm font-medium text-[#5B6779]">
                  Tautan portal eksternal tidak tersedia
                </span>
              )}

              <a
                href="#copilot-actions"
                className={buttonVariants({
                  variant: "secondary",
                  size: "lg",
                  className: "min-h-[44px] w-full sm:w-auto",
                })}
              >
                <Bookmark className="h-4 w-4" aria-hidden="true" />
                <span>Simpan &amp; Copilot Lamaran</span>
              </a>
            </div>

            {/* Role Summary */}
            <section className="mt-8 border-t border-[#E5E7EB] pt-6">
              <h2 className="text-base font-bold text-[#111827]">Ringkasan Peran</h2>
              <p className="mt-2.5 text-sm leading-relaxed text-[#334155]">
                {job.summaryShort?.trim() ||
                  `Posisi ${job.title} di ${job.companyName} dengan sistem kerja ${workModeLabel.toLowerCase()} (${employmentLabel}) pada bidang ${clusterMeta?.label ?? job.categoryCluster}. Tautan lamaran resmi mengarah langsung ke ${portalLabel}.`}
              </p>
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
                <div className="mt-3 space-y-3 text-sm leading-relaxed text-[#334155]">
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
          </article>

          {/* Right Streaming Copilot Sidebar */}
          <aside id="copilot-actions" className="space-y-4 scroll-mt-24 lg:sticky lg:top-24">
            <Suspense fallback={<JobCopilotSidebarSkeleton />}>
              <JobCopilotSidebar job={job} />
            </Suspense>
          </aside>
        </div>
      </section>
    </div>
  );
}
