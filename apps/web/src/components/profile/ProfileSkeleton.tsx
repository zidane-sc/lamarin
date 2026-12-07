import { SkeletonBox } from "@/components/ui/Skeleton";

export function ProfileSkeleton() {
  return (
    <div className="min-h-[calc(100vh-144px)] bg-[#F5F7FA]">
      <section className="border-b border-[#E5E7EB] bg-white">
        <div className="mx-auto flex w-full max-w-[1640px] flex-col justify-between gap-4 px-4 py-5 sm:flex-row sm:items-center sm:px-5 lg:px-6">
          <div className="flex items-center gap-4">
            <SkeletonBox className="h-14 w-14 shrink-0 rounded-xl" />
            <div className="space-y-2">
              <SkeletonBox className="h-6 w-48" />
              <SkeletonBox className="h-4 w-64" />
            </div>
          </div>
          <div className="flex items-center gap-2.5">
            <SkeletonBox className="h-10 w-36 rounded-lg" />
            <SkeletonBox className="h-10 w-36 rounded-lg" />
          </div>
        </div>
      </section>

      <section className="mx-auto w-full max-w-[1640px] px-4 py-5 sm:px-5 lg:px-6">
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="space-y-4 lg:col-span-4">
            <div className="rounded-[12px] border border-[#E5E7EB] bg-white p-2.5 shadow-card">
              <div className="grid grid-cols-2 gap-1.5 lg:grid-cols-1">
                <SkeletonBox className="h-11 w-full rounded-lg" />
                <SkeletonBox className="h-11 w-full rounded-lg" />
                <SkeletonBox className="h-11 w-full rounded-lg" />
                <SkeletonBox className="h-11 w-full rounded-lg" />
              </div>
            </div>

            <div className="rounded-[12px] border border-[#E5E7EB] bg-white p-5 shadow-card">
              <SkeletonBox className="h-4 w-36" />
              <SkeletonBox className="mt-3 h-14 w-full rounded-lg" />
              <SkeletonBox className="mt-3 h-9 w-full rounded-lg" />
            </div>

            <div className="rounded-[12px] border border-[#E5E7EB] bg-white p-5 shadow-card">
              <SkeletonBox className="h-4 w-32" />
              <div className="mt-3 space-y-3">
                <SkeletonBox className="h-10 w-full rounded-lg" />
                <SkeletonBox className="h-10 w-full rounded-lg" />
                <SkeletonBox className="h-10 w-full rounded-lg" />
              </div>
            </div>
          </div>

          <div className="space-y-5 lg:col-span-8">
            <div className="rounded-[12px] border border-[#E5E7EB] bg-white p-6 shadow-card">
              <SkeletonBox className="h-5 w-44" />
              <SkeletonBox className="mt-2 h-4 w-72" />
              <div className="mt-5 space-y-4">
                <SkeletonBox className="h-11 w-full rounded-[9px]" />
                <SkeletonBox className="h-11 w-full rounded-[9px]" />
                <SkeletonBox className="h-11 w-40 rounded-lg" />
              </div>
            </div>

            <div className="rounded-[12px] border border-[#E5E7EB] bg-white p-6 shadow-card">
              <SkeletonBox className="h-5 w-48" />
              <SkeletonBox className="mt-2 h-4 w-80" />
              <div className="mt-5 space-y-4">
                <SkeletonBox className="h-11 w-full rounded-[9px]" />
                <SkeletonBox className="h-11 w-44 rounded-lg" />
              </div>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
