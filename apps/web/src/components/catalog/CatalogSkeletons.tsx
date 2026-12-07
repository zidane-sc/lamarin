import { JobCardSkeleton, PortalHealthSkeleton, SkeletonBox } from "@/components/ui/Skeleton";

export function CatalogSectionSkeleton() {
  return (
    <div role="status" aria-label="Memuat katalog lowongan" className="space-y-6">
      {/* Search capsule skeleton */}
      <div className="rounded-[14px] border border-[#E5E7EB] bg-white p-4 shadow-card">
        <SkeletonBox className="h-9 w-64 rounded-[10px]" />
        <div className="mt-3 flex flex-col gap-2.5 sm:flex-row">
          <SkeletonBox className="h-11 flex-1 rounded-[10px]" />
          <SkeletonBox className="h-11 w-full rounded-lg sm:w-40" />
        </div>
      </div>

      {/* Cluster tabs skeleton */}
      <div className="flex items-center justify-between gap-3">
        <div className="flex gap-2 overflow-hidden">
          <SkeletonBox className="h-10 w-24 shrink-0 rounded-full" />
          <SkeletonBox className="h-10 w-32 shrink-0 rounded-full" />
          <SkeletonBox className="h-10 w-36 shrink-0 rounded-full" />
          <SkeletonBox className="h-10 w-32 shrink-0 rounded-full" />
        </div>
        <SkeletonBox className="hidden h-10 w-44 shrink-0 rounded-lg sm:block" />
      </div>

      {/* Sidebar + 6-card grid */}
      <div className="flex gap-4 xl:gap-5">
        <aside className="hidden shrink-0 space-y-5 rounded-[12px] border border-[#E5E7EB] bg-white p-4 lg:block lg:w-[248px] wide:w-[258px]">
          <SkeletonBox className="h-5 w-32" />
          <div className="space-y-2.5">
            <SkeletonBox className="h-4 w-28" />
            <SkeletonBox className="h-4 w-full" />
            <SkeletonBox className="h-4 w-5/6" />
            <SkeletonBox className="h-4 w-4/5" />
          </div>
          <div className="space-y-2.5 border-t border-[#F1F5F9] pt-4">
            <SkeletonBox className="h-4 w-24" />
            <div className="flex gap-2">
              <SkeletonBox className="h-8 w-16 rounded-full" />
              <SkeletonBox className="h-8 w-16 rounded-full" />
              <SkeletonBox className="h-8 w-16 rounded-full" />
            </div>
          </div>
          <div className="space-y-2.5 border-t border-[#F1F5F9] pt-4">
            <SkeletonBox className="h-4 w-28" />
            <SkeletonBox className="h-9 w-full rounded-lg" />
          </div>
          <div className="space-y-2.5 border-t border-[#F1F5F9] pt-4">
            <SkeletonBox className="h-4 w-28" />
            <div className="flex flex-wrap gap-2">
              <SkeletonBox className="h-8 w-20 rounded-full" />
              <SkeletonBox className="h-8 w-24 rounded-full" />
              <SkeletonBox className="h-8 w-24 rounded-full" />
              <SkeletonBox className="h-8 w-20 rounded-full" />
              <SkeletonBox className="h-8 w-16 rounded-full" />
              <SkeletonBox className="h-8 w-20 rounded-full" />
            </div>
          </div>
        </aside>

        <div className="grid min-w-0 flex-1 grid-cols-1 gap-4 md:grid-cols-2 wide:grid-cols-3">
          <JobCardSkeleton />
          <JobCardSkeleton />
          <JobCardSkeleton />
          <JobCardSkeleton />
          <JobCardSkeleton />
          <JobCardSkeleton />
        </div>
      </div>
    </div>
  );
}

export function JobCopilotSidebarSkeleton() {
  return (
    <div role="status" aria-label="Memuat asisten karier AI" className="space-y-4">
      <div className="rounded-[14px] border border-[#134E4A] bg-[#042F2E]/95 p-6 shadow-proof">
        <SkeletonBox className="h-5 w-32 rounded-full bg-white/15" />
        <SkeletonBox className="mt-3 h-6 w-52 bg-white/15" />
        <SkeletonBox className="mt-2 h-4 w-full bg-white/10" />
        <div className="mt-4 space-y-2.5">
          <SkeletonBox className="h-4 w-11/12 bg-white/15" />
          <SkeletonBox className="h-4 w-10/12 bg-white/15" />
          <SkeletonBox className="h-4 w-9/12 bg-white/15" />
        </div>
        <SkeletonBox className="mt-5 h-11 w-full rounded-lg bg-[#2DD4BF]/25" />
      </div>

      <div className="rounded-[14px] border border-[#E5E7EB] bg-white p-6 shadow-card">
        <SkeletonBox className="h-5 w-32 rounded-full" />
        <SkeletonBox className="mt-3 h-5 w-48" />
        <SkeletonBox className="mt-2 h-4 w-full" />
        <SkeletonBox className="mt-1.5 h-4 w-5/6" />
      </div>

      <div className="rounded-[14px] border border-[#E5E7EB] bg-white p-6 shadow-card">
        <div className="flex items-center justify-between gap-2">
          <SkeletonBox className="h-5 w-40" />
          <SkeletonBox className="h-5 w-28 rounded-full" />
        </div>
        <SkeletonBox className="mt-2.5 h-4 w-full" />
        <SkeletonBox className="mt-3 h-6 w-48 rounded-full" />
        <SkeletonBox className="mt-4 h-11 w-full rounded-lg" />
      </div>
    </div>
  );
}

export function JobDetailSkeleton() {
  return (
    <section
      aria-label="Memuat detail lowongan"
      className="mx-auto w-full max-w-[1640px] px-4 py-6 sm:px-5 lg:px-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 pb-5">
        <SkeletonBox className="h-5 w-48" />
        <SkeletonBox className="h-4 w-56" />
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_380px] lg:items-start lg:gap-6 wide:grid-cols-[minmax(0,1fr)_400px]">
        {/* Main sheet */}
        <div className="rounded-[14px] border border-[#E5E7EB] bg-white p-6 shadow-card sm:p-7">
          <div className="flex items-start gap-4">
            <SkeletonBox className="h-[58px] w-[58px] shrink-0 rounded-xl" />
            <div className="min-w-0 flex-1 space-y-2">
              <div className="flex gap-2">
                <SkeletonBox className="h-5 w-28 rounded-full" />
                <SkeletonBox className="h-5 w-24 rounded-full" />
              </div>
              <SkeletonBox className="h-7 w-4/5" />
              <SkeletonBox className="h-4 w-44" />
            </div>
          </div>

          <div className="mt-6 grid gap-3 sm:grid-cols-3">
            <SkeletonBox className="h-20 rounded-[10px]" />
            <SkeletonBox className="h-20 rounded-[10px]" />
            <SkeletonBox className="h-20 rounded-[10px]" />
          </div>

          <div className="mt-6 flex flex-col gap-3 sm:flex-row">
            <SkeletonBox className="h-11 w-full rounded-lg sm:w-52" />
            <SkeletonBox className="h-11 w-full rounded-lg sm:w-44" />
          </div>

          <div className="mt-8 space-y-3 border-t border-[#E5E7EB] pt-6">
            <SkeletonBox className="h-5 w-40" />
            <SkeletonBox className="h-4 w-full" />
            <SkeletonBox className="h-4 w-11/12" />
            <SkeletonBox className="h-4 w-3/4" />
          </div>

          <div className="mt-8 space-y-3 border-t border-[#E5E7EB] pt-6">
            <SkeletonBox className="h-5 w-48" />
            <div className="flex flex-wrap gap-2">
              <SkeletonBox className="h-7 w-20 rounded-full" />
              <SkeletonBox className="h-7 w-24 rounded-full" />
              <SkeletonBox className="h-7 w-20 rounded-full" />
              <SkeletonBox className="h-7 w-28 rounded-full" />
            </div>
          </div>
        </div>

        {/* Right Copilot sidebar */}
        <aside>
          <JobCopilotSidebarSkeleton />
        </aside>
      </div>
    </section>
  );
}

export function StatusPageSkeleton() {
  return (
    <section
      aria-label="Memuat status portal"
      className="mx-auto w-full max-w-[1640px] space-y-6 px-4 py-5 sm:px-5 lg:px-6"
    >
      <div className="space-y-2">
        <SkeletonBox className="h-6 w-40 rounded-full" />
        <SkeletonBox className="h-8 w-72 sm:w-96" />
        <SkeletonBox className="h-4 w-80 max-w-full" />
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <SkeletonBox className="h-28 rounded-[12px]" />
        <SkeletonBox className="h-28 rounded-[12px]" />
        <SkeletonBox className="h-28 rounded-[12px]" />
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <PortalHealthSkeleton />
        <PortalHealthSkeleton />
        <PortalHealthSkeleton />
        <PortalHealthSkeleton />
        <PortalHealthSkeleton />
        <PortalHealthSkeleton />
      </div>

      <div className="rounded-[14px] border border-[#E5E7EB] bg-white p-6 shadow-card">
        <SkeletonBox className="h-6 w-52" />
        <div className="mt-5 space-y-4">
          <SkeletonBox className="h-7 w-full" />
          <SkeletonBox className="h-7 w-full" />
          <SkeletonBox className="h-7 w-full" />
          <SkeletonBox className="h-7 w-full" />
        </div>
      </div>
    </section>
  );
}
