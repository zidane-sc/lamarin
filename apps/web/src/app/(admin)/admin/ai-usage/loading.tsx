import { SkeletonBox } from "@/components/ui/Skeleton";

export default function AdminAiUsageLoading() {
  return (
    <div className="bg-[#F5F7FA] pb-14">
      <section className="border-b border-[#E5E7EB] bg-white">
        <div className="mx-auto flex w-full max-w-[1640px] flex-col justify-between gap-5 px-4 py-5 sm:px-5 lg:flex-row lg:items-end lg:px-6">
          <div className="max-w-2xl space-y-2.5">
            <SkeletonBox className="h-6 w-44 rounded-full" />
            <SkeletonBox className="h-8 w-72 sm:w-96" />
            <SkeletonBox className="h-4 w-80 max-w-full" />
            <div className="flex gap-2 pt-2">
              <SkeletonBox className="h-11 w-40 rounded-lg" />
              <SkeletonBox className="h-11 w-48 rounded-lg" />
            </div>
          </div>
          <SkeletonBox className="h-11 w-32 rounded-lg" />
        </div>
      </section>

      <section
        aria-label="Memuat monitoring AI"
        className="mx-auto w-full max-w-[1640px] space-y-6 px-4 pt-5 sm:px-5 lg:px-6"
      >
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <SkeletonBox className="h-28 rounded-[14px]" />
          <SkeletonBox className="h-28 rounded-[14px]" />
          <SkeletonBox className="h-28 rounded-[14px]" />
          <SkeletonBox className="h-28 rounded-[14px]" />
        </div>

        <SkeletonBox className="h-64 rounded-[14px]" />
        <SkeletonBox className="h-72 rounded-[14px]" />
      </section>
    </div>
  );
}
