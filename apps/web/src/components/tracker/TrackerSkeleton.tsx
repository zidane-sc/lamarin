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
        <div className="mx-auto flex max-w-[1200px] flex-col justify-between gap-4 px-4 py-8 sm:flex-row sm:items-end sm:px-6 lg:px-[52px]">
          <div className="max-w-2xl space-y-3">
            <SkeletonBox className="h-6 w-40 rounded-full" />
            <SkeletonBox className="h-8 w-72 max-w-full sm:h-9 sm:w-[420px]" />
            <SkeletonBox className="h-4 w-80 max-w-full sm:w-[480px]" />
          </div>
          <SkeletonBox className="h-11 w-44 rounded-lg" />
        </div>
      </section>

      {/* Main Content Skeleton */}
      <section className="mx-auto max-w-[1200px] space-y-6 px-4 py-8 sm:px-6 lg:px-[52px]">
        {/* 4 KPI Cards */}
        <div className="grid grid-cols-2 gap-3.5 lg:grid-cols-4">
          {SKELETON_KPIS.map((key) => (
            <div
              key={key}
              className="rounded-[12px] border border-[#E5E7EB] bg-white p-4 shadow-card"
            >
              <SkeletonBox className="h-3.5 w-24" />
              <SkeletonBox className="mt-2.5 h-8 w-12" />
            </div>
          ))}
        </div>

        {/* Toolbar */}
        <div className="flex flex-col gap-3 rounded-[12px] border border-[#E5E7EB] bg-white p-4 shadow-card sm:flex-row sm:items-center sm:justify-between">
          <SkeletonBox className="h-11 w-full rounded-lg sm:w-64" />
          <SkeletonBox className="h-11 w-full rounded-lg sm:w-80" />
        </div>

        {/* 5-Column Kanban Skeleton */}
        <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
          {SKELETON_COLUMNS.map((col) => (
            <div
              key={col}
              className="rounded-[12px] border border-[#E5E7EB] bg-white p-3 shadow-card"
            >
              <div className="mb-3 flex items-center justify-between border-b border-[#F1F5F9] pb-2.5">
                <SkeletonBox className="h-4 w-24" />
                <SkeletonBox className="h-6 w-8 rounded-full" />
              </div>

              <div className="space-y-3">
                <div className="rounded-[10px] border border-[#E5E7EB] p-3">
                  <div className="flex items-start gap-2.5">
                    <SkeletonBox className="h-10 w-10 shrink-0 rounded-[10px]" />
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <SkeletonBox className="h-4 w-4/5" />
                      <SkeletonBox className="h-3 w-3/5" />
                    </div>
                  </div>
                  <SkeletonBox className="mt-3 h-11 w-full rounded-lg" />
                  <SkeletonBox className="mt-2.5 h-16 w-full rounded-lg" />
                  <div className="mt-2.5 flex items-center justify-between gap-2">
                    <SkeletonBox className="h-9 w-20 rounded-lg" />
                    <SkeletonBox className="h-9 w-16 rounded-lg" />
                  </div>
                </div>

                <div className="rounded-[10px] border border-[#E5E7EB] p-3">
                  <div className="flex items-start gap-2.5">
                    <SkeletonBox className="h-10 w-10 shrink-0 rounded-[10px]" />
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <SkeletonBox className="h-4 w-3/4" />
                      <SkeletonBox className="h-3 w-1/2" />
                    </div>
                  </div>
                  <SkeletonBox className="mt-3 h-11 w-full rounded-lg" />
                </div>
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
