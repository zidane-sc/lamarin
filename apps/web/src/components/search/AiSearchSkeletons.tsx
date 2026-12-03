import { cn } from "@/components/ui/cn";
import { JobCardSkeleton, SkeletonBox } from "@/components/ui/Skeleton";

export function AiSearchCardSkeleton({ className }: { className?: string }) {
  return (
    <div
      aria-hidden="true"
      className={cn(
        "flex h-full flex-col overflow-hidden rounded-[12px] border border-[#E5E7EB] bg-white shadow-card",
        className,
      )}
    >
      {/* Matches ~38px Relevansi + matchedTerms header bar */}
      <div className="flex h-[38px] items-center justify-between gap-2.5 border-b border-[#F1F5F9] bg-[#F8FAFC] px-4">
        <SkeletonBox className="h-[22px] w-28 rounded-full" />
        <SkeletonBox className="h-3.5 w-32" />
      </div>

      <JobCardSkeleton className="flex-1 rounded-none border-0 shadow-none" />
    </div>
  );
}
