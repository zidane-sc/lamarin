import { SkeletonBox } from "@/components/ui/Skeleton";

export default function VerifiedCreditsLoading() {
  return (
    <div className="bg-[#F5F7FA] pb-14">
      <section className="border-b border-[#E5E7EB] bg-white">
        <div className="mx-auto w-full max-w-[1640px] px-4 py-6 sm:px-5 lg:px-6">
          <SkeletonBox className="h-56 w-full rounded-2xl" />
        </div>
      </section>
      <div className="mx-auto mt-6 w-full max-w-[1640px] space-y-6 px-4 sm:px-5 lg:px-6">
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <SkeletonBox className="h-44 rounded-2xl" />
          <SkeletonBox className="h-44 rounded-2xl" />
          <SkeletonBox className="h-44 rounded-2xl" />
        </div>
        <SkeletonBox className="h-64 rounded-2xl" />
      </div>
    </div>
  );
}
