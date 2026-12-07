import { CatalogSectionSkeleton } from "@/components/catalog/CatalogSkeletons";
import { SkeletonBox } from "@/components/ui/Skeleton";

export default function JobsCatalogLoading() {
  return (
    <div className="bg-[#F5F7FA]">
      <section className="border-b border-[#E5E7EB] bg-white">
        <div className="mx-auto flex w-full max-w-[1640px] flex-col justify-between gap-3.5 px-4 py-4 sm:flex-row sm:items-end sm:px-5 sm:py-4.5 lg:px-6">
          <div className="max-w-2xl space-y-3">
            <SkeletonBox className="h-6 w-44 rounded-full" />
            <SkeletonBox className="h-8 w-80 max-w-full sm:h-9 sm:w-[440px]" />
            <SkeletonBox className="h-4 w-72 max-w-full sm:w-[400px]" />
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <SkeletonBox className="h-11 w-32 rounded-lg sm:h-9" />
            <SkeletonBox className="h-11 w-36 rounded-lg sm:h-9" />
          </div>
        </div>
      </section>

      <section className="mx-auto w-full max-w-[1640px] px-4 py-4 sm:px-5 sm:py-5 lg:px-6">
        <CatalogSectionSkeleton />
      </section>
    </div>
  );
}
