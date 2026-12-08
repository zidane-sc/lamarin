import { SkeletonBox } from "@/components/ui/Skeleton";

export default function AdminUsersLoading() {
  return (
    <div className="bg-[#F5F7FA] pb-14">
      <section className="border-b border-[#E5E7EB] bg-white">
        <div className="mx-auto w-full max-w-[1640px] space-y-3 px-4 py-5 sm:px-5 lg:px-6">
          <SkeletonBox className="h-6 w-44 rounded-full" />
          <SkeletonBox className="h-8 w-96 max-w-full" />
          <SkeletonBox className="h-4 w-80 max-w-full" />
        </div>
      </section>
      <div className="mx-auto mt-6 w-full max-w-[1640px] space-y-6 px-4 sm:px-5 lg:px-6">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
          <SkeletonBox className="h-24 rounded-xl" />
          <SkeletonBox className="h-24 rounded-xl" />
          <SkeletonBox className="h-24 rounded-xl" />
          <SkeletonBox className="h-24 rounded-xl" />
          <SkeletonBox className="h-24 rounded-xl" />
          <SkeletonBox className="h-24 rounded-xl" />
        </div>
        <SkeletonBox className="h-20 rounded-[14px]" />
        <SkeletonBox className="h-96 rounded-[14px]" />
      </div>
    </div>
  );
}
