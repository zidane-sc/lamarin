import { PortalHealthSkeleton, SkeletonBox } from "@/components/ui/Skeleton";

export default function AdminScraperLoading() {
  return (
    <div className="bg-[#F5F7FA] pb-14">
      <section className="border-b border-[#E5E7EB] bg-white">
        <div className="mx-auto flex w-full max-w-[1640px] flex-col justify-between gap-5 px-4 py-5 sm:px-5 lg:flex-row lg:items-end lg:px-6">
          <div className="max-w-2xl space-y-2.5">
            <SkeletonBox className="h-6 w-40 rounded-full" />
            <SkeletonBox className="h-8 w-72 sm:w-96" />
            <SkeletonBox className="h-4 w-80 max-w-full" />
          </div>
          <div className="flex flex-col gap-2.5 sm:flex-row">
            <SkeletonBox className="h-11 w-full rounded-lg sm:w-48" />
            <SkeletonBox className="h-11 w-full rounded-lg sm:w-44" />
            <SkeletonBox className="h-11 w-full rounded-lg sm:w-32" />
          </div>
        </div>
      </section>

      <section
        aria-label="Memuat dasbor admin"
        className="mx-auto w-full max-w-[1640px] space-y-6 px-4 pt-5 sm:px-5 lg:px-6"
      >
        <div className="grid gap-4 sm:grid-cols-3">
          <SkeletonBox className="h-28 rounded-[14px]" />
          <SkeletonBox className="h-28 rounded-[14px]" />
          <SkeletonBox className="h-28 rounded-[14px]" />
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
          <div className="flex flex-wrap gap-2 border-b border-[#E5E7EB] pb-4">
            <SkeletonBox className="h-11 w-44 rounded-lg" />
            <SkeletonBox className="h-11 w-40 rounded-lg" />
            <SkeletonBox className="h-11 w-44 rounded-lg" />
          </div>
          <div className="mt-5 space-y-3">
            <SkeletonBox className="h-12 w-full rounded-xl" />
            <SkeletonBox className="h-12 w-full rounded-xl" />
            <SkeletonBox className="h-12 w-full rounded-xl" />
            <SkeletonBox className="h-12 w-full rounded-xl" />
          </div>
        </div>
      </section>
    </div>
  );
}
