import { SkeletonBox } from "@/components/ui/Skeleton";

const SKELETON_COLUMNS = ["saved", "applied", "interview", "offer", "rejected"] as const;
const SKELETON_KPIS = ["total", "applied", "interview", "offer"] as const;

export function TrackerSkeleton() {
  return (
    <div
      role="status"
      aria-label="Memuat pelacak lamaran kerja"
      className="min-h-[calc(100vh-144px)] bg-[#F5F7FA]"
    >
      {/* Header Band Skeleton */}
      <section className="border-b border-[#E5E7EB] bg-white">
        <div className="mx-auto flex w-full max-w-[1640px] flex-col justify-between gap-3 px-4 py-3.5 sm:flex-row sm:items-end sm:gap-4 sm:px-5 sm:py-4 lg:px-6">
          <div className="max-w-2xl space-y-2.5">
            <SkeletonBox className="h-8 w-64 rounded-lg" />
            <SkeletonBox className="h-4 w-80 max-w-full rounded-md" />
          </div>
          <div className="grid grid-cols-2 gap-2 sm:flex sm:items-center sm:gap-2.5">
            <SkeletonBox className="h-11 w-full rounded-lg sm:w-32" />
            <SkeletonBox className="h-11 w-full rounded-lg sm:w-40" />
          </div>
        </div>
      </section>

      {/* Main Content Skeleton */}
      <section className="mx-auto w-full max-w-[1640px] space-y-3 px-4 py-4 sm:space-y-3.5 sm:px-5 lg:px-6">
        {/* 4 KPI Cards */}
        <div className="grid grid-cols-2 gap-2.5 sm:gap-3 lg:grid-cols-4">
          {SKELETON_KPIS.map((key) => (
            <div
              key={key}
              className="rounded-[12px] border border-[#E5E7EB] bg-white p-3 shadow-card"
            >
              <div className="flex items-center justify-between gap-2">
                <SkeletonBox className="h-3.5 w-24" />
                <SkeletonBox className="h-7 w-7 rounded-lg" />
              </div>
              <SkeletonBox className="mt-1.5 h-7 w-12" />
              <SkeletonBox className="mt-1 h-3 w-28" />
            </div>
          ))}
        </div>

        {/* Pipeline Strip */}
        <div className="rounded-[12px] border border-[#E5E7EB] bg-white px-3.5 py-2.5 shadow-card sm:px-4">
          <div className="flex items-center justify-between gap-2">
            <SkeletonBox className="h-3.5 w-36" />
            <SkeletonBox className="h-3 w-28" />
          </div>
          <SkeletonBox className="mt-2 h-2.5 w-full rounded-full" />
        </div>

        {/* Toolbar */}
        <div className="rounded-[12px] border border-[#E5E7EB] bg-white p-3 sm:p-3.5">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <SkeletonBox className="h-10 w-full rounded-lg lg:max-w-sm" />
            <SkeletonBox className="h-10 w-full rounded-lg lg:w-[460px]" />
          </div>
          <div className="mt-3 flex gap-2 border-t border-[#F1F5F9] pt-3">
            <SkeletonBox className="h-8 w-20 rounded-full" />
            <SkeletonBox className="h-8 w-24 rounded-full" />
            <SkeletonBox className="h-8 w-20 rounded-full" />
            <SkeletonBox className="h-8 w-24 rounded-full" />
          </div>
        </div>

        {/* 5-Column Kanban Skeleton */}
        <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2 md:items-stretch xl:grid-cols-5 xl:gap-2.5 wide:gap-3.5">
          {SKELETON_COLUMNS.map((col) => (
            <div
              key={col}
              className="min-h-[320px] overflow-hidden rounded-[14px] border border-[#E2E8F0] bg-[#EEF2F6]/75"
            >
              <SkeletonBox className="h-[3px] w-full rounded-none" />
              <div className="p-2.5">
                <div className="mb-3 flex items-center justify-between gap-2 px-0.5">
                  <div className="space-y-1.5">
                    <SkeletonBox className="h-3.5 w-24" />
                    <SkeletonBox className="h-3 w-32" />
                  </div>
                  <SkeletonBox className="h-6 w-8 rounded-full" />
                </div>

                <div className="space-y-2.5">
                  <div className="rounded-[12px] border border-[#E5E7EB] bg-white p-3 shadow-card">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex min-w-0 flex-1 items-center gap-2">
                        <SkeletonBox className="h-7 w-7 shrink-0 rounded-[7px]" />
                        <SkeletonBox className="h-3.5 w-24" />
                      </div>
                      <SkeletonBox className="h-5 w-10 rounded-full" />
                    </div>
                    <SkeletonBox className="mt-2.5 h-4 w-11/12" />
                    <SkeletonBox className="mt-2 h-3 w-3/4" />
                    <div className="mt-3 border-t border-[#F1F5F9] pt-2.5">
                      <SkeletonBox className="h-7 w-full rounded-lg" />
                      <div className="mt-2 flex items-center justify-between gap-2">
                        <div className="flex gap-1.5">
                          <SkeletonBox className="h-7 w-16 rounded-md" />
                          <SkeletonBox className="h-7 w-14 rounded-md" />
                        </div>
                        <div className="flex gap-1">
                          <SkeletonBox className="h-7 w-7 rounded-md" />
                          <SkeletonBox className="h-7 w-7 rounded-md" />
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
