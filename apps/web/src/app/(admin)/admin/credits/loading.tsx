import { SkeletonBox } from "@/components/ui/Skeleton";

export default function AdminCreditsLoading() {
  return (
    <div className="bg-[#F5F7FA] pb-14">
      <section className="border-b border-[#E5E7EB] bg-white">
        <div className="mx-auto w-full max-w-[1640px] space-y-3 px-4 py-5 sm:px-5 lg:px-6">
          <SkeletonBox className="h-6 w-44 rounded-full" />
          <SkeletonBox className="h-8 w-80" />
          <SkeletonBox className="h-4 w-96 max-w-full" />
        </div>
      </section>
      <div className="mx-auto mt-6 w-full max-w-[1640px] space-y-6 px-4 sm:px-5 lg:px-6">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <SkeletonBox className="h-28 rounded-xl" />
          <SkeletonBox className="h-28 rounded-xl" />
          <SkeletonBox className="h-28 rounded-xl" />
          <SkeletonBox className="h-28 rounded-xl" />
        </div>
        <SkeletonBox className="h-80 rounded-2xl" />
      </div>
    </div>
  );
}
