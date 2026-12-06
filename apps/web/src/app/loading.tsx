import { JobCardSkeleton, SkeletonBox } from "@/components/ui/Skeleton";

export default function Loading() {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-label="Memuat halaman"
      className="mx-auto max-w-[1400px] px-4 py-10 sm:px-6 lg:px-8"
    >
      <div className="mb-8 space-y-3">
        <SkeletonBox className="h-6 w-40 rounded-full" />
        <SkeletonBox className="h-9 w-full max-w-md" />
        <SkeletonBox className="h-5 w-full max-w-xl" />
      </div>

      <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
        <JobCardSkeleton />
        <JobCardSkeleton />
        <JobCardSkeleton />
        <JobCardSkeleton />
        <JobCardSkeleton />
        <JobCardSkeleton />
      </div>
    </div>
  );
}
