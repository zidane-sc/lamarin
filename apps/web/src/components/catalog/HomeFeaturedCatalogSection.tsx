import { getSavedApplicationsByJobIds, listActiveJobs } from "@lamarin/db";
import { ArrowRight } from "lucide-react";
import Link from "next/link";
import { buttonVariants } from "@/components/ui/Button";
import { getAuthSessionContext } from "@/lib/auth";
import {
  CATEGORY_CLUSTERS,
  CLUSTER_META,
  PORTAL_COUNT,
  selectDiverseHomeJobs,
} from "@/lib/catalog/format";
import { getCachedCatalogFacets, getCachedHomePreviewJobs } from "@/lib/catalog/query";
import { getCachedActiveCvRefForUser } from "@/lib/server/request-cache";
import type { SavedBookmarkRef } from "./JobBookmarkButton";
import { MonogramJobCard } from "./MonogramJobCard";

export async function HomeFeaturedCatalogSection() {
  const session = await getAuthSessionContext().catch(() => null);
  const activeCvRef = session?.isVerified
    ? await getCachedActiveCvRefForUser(session.userId).catch(() => null)
    : null;
  const activeCvId = activeCvRef?.id ?? null;

  const [jobsResult, facetsResult] = await Promise.allSettled([
    activeCvId && session?.isVerified
      ? listActiveJobs({
          limit: 24,
          sort: "featured_recent",
          diversifyCompanies: true,
          activeCvId,
          activeCvUserId: session.userId,
        })
      : getCachedHomePreviewJobs(),
    getCachedCatalogFacets(),
  ]);

  const rawPreviewJobs = jobsResult.status === "fulfilled" ? jobsResult.value.items : [];
  const previewJobs = selectDiverseHomeJobs(rawPreviewJobs, 6);
  const facets = facetsResult.status === "fulfilled" ? facetsResult.value : null;
  const totalActive = facets?.totalActive ?? previewJobs.length;

  const emptySavedMap: Record<string, SavedBookmarkRef> = {};
  const savedJobMap: Record<string, SavedBookmarkRef> =
    session?.isVerified && previewJobs.length > 0
      ? await getSavedApplicationsByJobIds(
          session.userId,
          previewJobs.map((job) => job.id),
        ).catch(() => emptySavedMap)
      : emptySavedMap;

  const nowMs = Date.now();

  return (
    <div className="space-y-6">
      {/* Cluster Quick Links */}
      <div className="flex flex-nowrap items-center gap-2 overflow-x-auto pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden md:flex-wrap md:overflow-visible md:pb-0">
        <Link
          href="/jobs"
          prefetch={false}
          className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-[#0F766E] bg-[#0F766E] px-3.5 text-xs font-semibold text-white transition-colors hover:bg-[#115E59] sm:min-h-[38px]"
        >
          <span>Semua Bidang</span>
          <span className="tnum-strict rounded-full bg-white/20 px-1.5 py-0.5 text-[11px]">
            {totalActive}
          </span>
        </Link>

        {CATEGORY_CLUSTERS.map((cluster) => {
          const count = facets?.clusters[cluster] ?? 0;
          return (
            <Link
              key={cluster}
              href={`/jobs?cluster=${cluster}`}
              prefetch={false}
              className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-[#E5E7EB] bg-white px-3.5 text-xs font-semibold text-[#334155] transition-colors hover:border-[#99F6E4] hover:bg-[#F0FDFA] hover:text-[#0F766E] sm:min-h-[38px]"
            >
              <span>{CLUSTER_META[cluster].label}</span>
              <span className="tnum-strict rounded-full bg-[#EEF2F6] px-1.5 py-0.5 text-[11px] text-[#5B6779]">
                {count}
              </span>
            </Link>
          );
        })}
      </div>

      {/* Curated Preview Grid (6 cards: 2x3 on wide desktop) */}
      {previewJobs.length > 0 ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {previewJobs.map((job) => (
            <MonogramJobCard
              key={job.id}
              job={job}
              nowMs={nowMs}
              savedApplication={savedJobMap[job.id] ?? null}
              canBookmark={Boolean(session?.isVerified)}
              bookmarkLoginHref={!session ? `/login?next=/jobs/${job.id}` : "/verify-email"}
            />
          ))}
        </div>
      ) : (
        <div className="rounded-[12px] border border-[#E5E7EB] bg-white p-8 text-center text-sm text-[#5B6779] shadow-card">
          Katalog lowongan sedang diperbarui. Buka halaman katalog untuk melihat hasil terbaru.
        </div>
      )}

      {/* Prominent CTA to Full Filter Workspace (/jobs) */}
      <div className="flex flex-col items-center justify-between gap-4 rounded-[14px] border border-[#E5E7EB] bg-white px-5 py-5 shadow-card sm:flex-row">
        <div>
          <p className="text-sm font-bold text-[#111827]">
            Ingin menyaring berdasarkan tipe kontrak, sistem kerja, kota, atau gaji?
          </p>
          <p className="mt-0.5 text-xs text-[#5B6779]">
            Buka katalog lengkap untuk memfilter{" "}
            <span className="tnum-strict font-semibold text-[#111827]">{totalActive}</span> lowongan
            aktif dari {PORTAL_COUNT} portal karier Indonesia.
          </p>
        </div>

        <Link
          href="/jobs"
          prefetch={false}
          className={buttonVariants({
            variant: "primary",
            size: "lg",
            className: "min-h-[44px] w-full shrink-0 sm:w-auto",
          })}
        >
          <span>Jelajahi Semua Lowongan</span>
          <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </Link>
      </div>
    </div>
  );
}
