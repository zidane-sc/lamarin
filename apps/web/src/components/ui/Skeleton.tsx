import type { HTMLAttributes } from "react";
import { cn } from "./cn";

export interface SkeletonBoxProps extends HTMLAttributes<HTMLDivElement> {}

export function SkeletonBox({ className, ...props }: SkeletonBoxProps) {
  return (
    <div
      aria-hidden="true"
      className={cn("rounded-md bg-[#E5E7EB]/80 motion-safe:animate-pulse", className)}
      {...props}
    />
  );
}

export function JobCardSkeleton({ className }: { className?: string }) {
  return (
    <div
      aria-hidden="true"
      className={cn("rounded-[12px] border border-[#E5E7EB] bg-white p-5 shadow-card", className)}
    >
      {/* Line 1: 42px square monogram + company & badge line */}
      <div className="flex items-start gap-3">
        <SkeletonBox className="h-[42px] w-[42px] shrink-0 rounded-[10px]" />
        <div className="flex min-w-0 flex-1 items-center justify-between gap-2 pt-0.5">
          <div className="space-y-1.5">
            <SkeletonBox className="h-3.5 w-28" />
            <SkeletonBox className="h-3 w-20" />
          </div>
          <SkeletonBox className="h-6 w-20 rounded-full" />
        </div>
      </div>

      {/* Line 2: 1-line title */}
      <SkeletonBox className="mt-4 h-5 w-4/5" />

      {/* Line 3: fact strip */}
      <div className="mt-2.5 flex flex-wrap items-center gap-2">
        <SkeletonBox className="h-3.5 w-24" />
        <SkeletonBox className="h-3.5 w-20" />
        <SkeletonBox className="h-3.5 w-28" />
      </div>

      {/* Line 4: 2 skill pills */}
      <div className="mt-3.5 flex items-center gap-2">
        <SkeletonBox className="h-6 w-20 rounded-full" />
        <SkeletonBox className="h-6 w-24 rounded-full" />
      </div>

      {/* Line 5: footer buttons */}
      <div className="mt-4 flex items-center justify-between gap-2 border-t border-[#F1F5F9] pt-3.5">
        <SkeletonBox className="h-9 w-28 rounded-lg" />
        <SkeletonBox className="h-9 w-24 rounded-lg" />
      </div>
    </div>
  );
}

export function PortalHealthSkeleton({ className }: { className?: string }) {
  return (
    <div
      aria-hidden="true"
      className={cn("rounded-[12px] border border-[#E5E7EB] bg-white p-5 shadow-card", className)}
    >
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <SkeletonBox className="h-10 w-10 rounded-[10px]" />
          <div className="space-y-1.5">
            <SkeletonBox className="h-4 w-32" />
            <SkeletonBox className="h-3 w-24" />
          </div>
        </div>
        <SkeletonBox className="h-6 w-20 rounded-full" />
      </div>
      <div className="mt-4 grid grid-cols-3 gap-3">
        <SkeletonBox className="h-14 rounded-lg" />
        <SkeletonBox className="h-14 rounded-lg" />
        <SkeletonBox className="h-14 rounded-lg" />
      </div>
      <SkeletonBox className="mt-3.5 h-3 w-44" />
    </div>
  );
}
