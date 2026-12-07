import { AiSearchCardSkeleton } from "@/components/search/AiSearchSkeletons";
import { SkeletonBox } from "@/components/ui/Skeleton";

export default function AiSearchLoading() {
  return (
    <div
      role="status"
      aria-label="Memuat ruang pencarian pintar AI"
      className="min-h-[calc(100vh-144px)] bg-[#F5F7FA]"
    >
      {/* Header Band Skeleton */}
      <section className="border-b border-[#E5E7EB] bg-white">
        <div className="mx-auto flex w-full max-w-[1640px] flex-col justify-between gap-4 px-4 py-5 sm:flex-row sm:items-end sm:px-5 lg:px-6">
          <div className="max-w-2xl space-y-3">
            <SkeletonBox className="h-6 w-40 rounded-full" />
            <SkeletonBox className="h-8 w-80 max-w-full sm:h-9 sm:w-[460px]" />
            <SkeletonBox className="h-4 w-72 max-w-full sm:w-[420px]" />
          </div>

          <SkeletonBox className="h-11 w-36 rounded-lg sm:h-9" />
        </div>
      </section>

      {/* Main Workspace Skeleton */}
      <section className="mx-auto w-full max-w-[1640px] space-y-6 px-4 py-5 sm:px-5 lg:px-6">
        <div className="rounded-[12px] border border-[#E5E7EB] bg-white p-4 shadow-capsule sm:p-5">
          <div className="mb-3.5 flex flex-wrap items-center justify-between gap-3">
            <SkeletonBox className="h-10 w-64 rounded-[10px]" />
            <SkeletonBox className="h-4 w-44" />
          </div>

          <div className="flex flex-col gap-2.5 sm:flex-row">
            <SkeletonBox className="h-11 flex-1 rounded-[10px]" />
            <SkeletonBox className="h-11 w-full rounded-lg sm:w-40" />
          </div>

          <div className="mt-3.5 flex flex-wrap items-center gap-2 border-t border-[#F1F5F9] pt-3.5">
            <SkeletonBox className="h-4 w-28" />
            <SkeletonBox className="h-8 w-44 rounded-full" />
            <SkeletonBox className="h-8 w-48 rounded-full" />
            <SkeletonBox className="h-8 w-40 rounded-full" />
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          <AiSearchCardSkeleton />
          <AiSearchCardSkeleton />
          <AiSearchCardSkeleton />
          <AiSearchCardSkeleton />
          <AiSearchCardSkeleton />
          <AiSearchCardSkeleton />
        </div>
      </section>
    </div>
  );
}
