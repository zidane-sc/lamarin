import { JobCardSkeleton, SkeletonBox } from "@/components/ui/Skeleton";

export function CvStudioSkeleton() {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-label="Memuat studio review CV"
      className="mx-auto w-full max-w-[1640px] px-4 py-5 sm:px-5 lg:px-6 lg:py-6"
    >
      {/* Header Band */}
      <div className="flex flex-col gap-4 rounded-2xl border border-[#E5E7EB] bg-white p-5 shadow-card sm:flex-row sm:items-center sm:justify-between sm:p-6">
        <div className="min-w-0 flex-1 space-y-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <SkeletonBox className="h-6 w-36 rounded-full" />
            <SkeletonBox className="h-6 w-28 rounded-full" />
          </div>
          <SkeletonBox className="h-8 w-56 sm:w-72" />
          <SkeletonBox className="h-4 w-full max-w-[540px]" />
        </div>
        <SkeletonBox className="h-11 w-full shrink-0 rounded-lg sm:w-44" />
      </div>

      {/* 3-Step Pipeline Strip */}
      <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-3">
        {[1, 2, 3].map((step) => (
          <div
            key={step}
            className="flex items-center gap-3 rounded-xl border border-[#E5E7EB] bg-white px-4 py-3 shadow-card"
          >
            <SkeletonBox className="h-8 w-8 shrink-0 rounded-full" />
            <div className="min-w-0 flex-1 space-y-1.5">
              <SkeletonBox className="h-3.5 w-36" />
              <SkeletonBox className="h-3 w-24" />
            </div>
          </div>
        ))}
      </div>

      {/* 2-Column Studio Workspace */}
      <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left Column: PDF Uploader + Privacy Card */}
        <div className="space-y-4 lg:col-span-5">
          <div className="rounded-2xl border border-[#E5E7EB] bg-white p-5 shadow-card sm:p-6">
            <SkeletonBox className="h-5 w-44" />
            <SkeletonBox className="mt-2 h-3.5 w-64" />
            <SkeletonBox className="mt-4 h-44 w-full rounded-xl" />

            <div className="mt-5 space-y-2.5">
              <SkeletonBox className="h-4 w-48" />
              <SkeletonBox className="h-10 w-full rounded-lg" />
              <div className="flex flex-wrap gap-2 pt-1">
                <SkeletonBox className="h-7 w-32 rounded-full" />
                <SkeletonBox className="h-7 w-28 rounded-full" />
                <SkeletonBox className="h-7 w-24 rounded-full" />
              </div>
            </div>

            <SkeletonBox className="mt-5 h-11 w-full rounded-lg" />
          </div>

          <div className="rounded-2xl border border-[#E5E7EB] bg-white p-4 shadow-card">
            <div className="flex items-start gap-3">
              <SkeletonBox className="h-8 w-8 shrink-0 rounded-lg" />
              <div className="flex-1 space-y-1.5">
                <SkeletonBox className="h-3.5 w-36" />
                <SkeletonBox className="h-3 w-full" />
                <SkeletonBox className="h-3 w-4/5" />
              </div>
            </div>
          </div>
        </div>

        {/* Right Column: Midnight Petrol Score Card + Extracted Profile + Section Review Cards */}
        <div className="space-y-6 lg:col-span-7">
          {/* Midnight Petrol Score Card */}
          <div className="bg-midnight-petrol rounded-2xl border border-[#134E4A] p-5 text-white shadow-card sm:p-6">
            <div className="flex flex-col gap-5 sm:flex-row sm:items-center">
              <div className="flex items-center gap-4">
                <div className="h-24 w-24 shrink-0 rounded-full bg-[#134E4A]/80 motion-safe:animate-pulse" />
                <div className="space-y-2 sm:hidden">
                  <div className="h-5 w-28 rounded bg-[#134E4A]/80 motion-safe:animate-pulse" />
                  <div className="h-4 w-36 rounded bg-[#134E4A]/60 motion-safe:animate-pulse" />
                </div>
              </div>
              <div className="min-w-0 flex-1 space-y-3">
                <div className="hidden items-center gap-2 sm:flex">
                  <div className="h-6 w-28 rounded-full bg-[#134E4A]/80 motion-safe:animate-pulse" />
                  <div className="h-5 w-40 rounded bg-[#134E4A]/60 motion-safe:animate-pulse" />
                </div>
                <div className="space-y-2.5">
                  {[1, 2, 3, 4].map((bar) => (
                    <div key={bar} className="space-y-1">
                      <div className="flex justify-between">
                        <div className="h-3 w-32 rounded bg-[#134E4A]/70 motion-safe:animate-pulse" />
                        <div className="h-3 w-10 rounded bg-[#134E4A]/70 motion-safe:animate-pulse" />
                      </div>
                      <div className="h-2 w-full rounded-full bg-[#134E4A]/70 motion-safe:animate-pulse" />
                    </div>
                  ))}
                </div>
              </div>
            </div>
            <div className="mt-5 space-y-2 border-t border-[#134E4A] pt-4">
              <div className="h-3.5 w-36 rounded bg-[#134E4A]/80 motion-safe:animate-pulse" />
              <div className="h-3.5 w-full rounded bg-[#134E4A]/60 motion-safe:animate-pulse" />
              <div className="h-3.5 w-5/6 rounded bg-[#134E4A]/60 motion-safe:animate-pulse" />
            </div>
          </div>

          {/* Extracted Profile Card */}
          <div className="rounded-2xl border border-[#E5E7EB] bg-white p-5 shadow-card sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <SkeletonBox className="h-5 w-56" />
              <SkeletonBox className="h-8 w-44 rounded-lg" />
            </div>
            <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
              <SkeletonBox className="h-14 rounded-xl" />
              <SkeletonBox className="h-14 rounded-xl" />
              <SkeletonBox className="h-14 rounded-xl" />
              <SkeletonBox className="h-14 rounded-xl" />
            </div>
            <div className="mt-4 flex flex-wrap gap-2">
              <SkeletonBox className="h-6 w-20 rounded-full" />
              <SkeletonBox className="h-6 w-24 rounded-full" />
              <SkeletonBox className="h-6 w-16 rounded-full" />
              <SkeletonBox className="h-6 w-28 rounded-full" />
            </div>
          </div>

          {/* Section Review Cards */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            {[1, 2, 3, 4].map((card) => (
              <div
                key={card}
                className="rounded-2xl border border-[#E5E7EB] bg-white p-5 shadow-card"
              >
                <div className="flex items-center justify-between gap-2">
                  <SkeletonBox className="h-5 w-40" />
                  <SkeletonBox className="h-6 w-16 rounded-full" />
                </div>
                <div className="mt-3 space-y-2">
                  <SkeletonBox className="h-3.5 w-full" />
                  <SkeletonBox className="h-3.5 w-5/6" />
                  <SkeletonBox className="h-3.5 w-4/5" />
                </div>
              </div>
            ))}
          </div>

          {/* Matched Jobs Preview */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <JobCardSkeleton />
            <JobCardSkeleton />
          </div>
        </div>
      </div>
    </div>
  );
}

export function ShareStudioSkeleton() {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-label="Memuat studio kartu skor CV"
      className="mx-auto w-full max-w-[1520px] px-4 py-5 sm:px-5 lg:px-6 lg:py-6"
    >
      {/* Top Breadcrumb / Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-2">
          <SkeletonBox className="h-4 w-40" />
          <SkeletonBox className="h-8 w-64" />
          <SkeletonBox className="h-4 w-full max-w-[480px]" />
        </div>
        <SkeletonBox className="h-10 w-36 rounded-lg" />
      </div>

      {/* 2-Column Canvas Preview + Controls */}
      <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="rounded-2xl border border-[#E5E7EB] bg-white p-5 shadow-card lg:col-span-6">
          <div className="flex items-center justify-between gap-2">
            <SkeletonBox className="h-5 w-36" />
            <SkeletonBox className="h-6 w-24 rounded-full" />
          </div>
          <div className="mt-4 flex justify-center">
            <div className="bg-midnight-petrol aspect-square w-full max-w-[440px] rounded-2xl border border-[#134E4A] p-6">
              <div className="flex h-full flex-col justify-between">
                <div className="flex items-center justify-between">
                  <div className="h-8 w-28 rounded bg-[#134E4A]/80 motion-safe:animate-pulse" />
                  <div className="h-6 w-24 rounded-full bg-[#134E4A]/70 motion-safe:animate-pulse" />
                </div>
                <div className="space-y-4">
                  <div className="h-16 w-32 rounded-xl bg-[#134E4A]/80 motion-safe:animate-pulse" />
                  <div className="space-y-2">
                    <div className="h-3 w-full rounded bg-[#134E4A]/70 motion-safe:animate-pulse" />
                    <div className="h-3 w-full rounded bg-[#134E4A]/70 motion-safe:animate-pulse" />
                    <div className="h-3 w-5/6 rounded bg-[#134E4A]/70 motion-safe:animate-pulse" />
                    <div className="h-3 w-4/6 rounded bg-[#134E4A]/70 motion-safe:animate-pulse" />
                  </div>
                </div>
                <div className="h-4 w-32 rounded bg-[#134E4A]/70 motion-safe:animate-pulse" />
              </div>
            </div>
          </div>
        </div>

        <div className="space-y-4 lg:col-span-6">
          <div className="rounded-2xl border border-[#E5E7EB] bg-white p-5 shadow-card sm:p-6">
            <SkeletonBox className="h-5 w-44" />
            <div className="mt-4 grid grid-cols-2 gap-3">
              <SkeletonBox className="h-12 rounded-xl" />
              <SkeletonBox className="h-12 rounded-xl" />
            </div>
            <SkeletonBox className="mt-4 h-14 w-full rounded-xl" />
          </div>

          <div className="rounded-2xl border border-[#E5E7EB] bg-white p-5 shadow-card sm:p-6">
            <SkeletonBox className="h-5 w-52" />
            <SkeletonBox className="mt-2 h-4 w-full max-w-[380px]" />
            <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
              <SkeletonBox className="h-11 rounded-lg" />
              <SkeletonBox className="h-11 rounded-lg" />
              <SkeletonBox className="h-11 rounded-lg" />
              <SkeletonBox className="h-11 rounded-lg" />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
