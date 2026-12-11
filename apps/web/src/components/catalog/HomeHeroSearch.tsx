"use client";

import { ArrowRight, Search, Sparkles } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { type SyntheticEvent, useState } from "react";
import { Button } from "@/components/ui/Button";

const HERO_QUICK_LINKS = [
  { label: "Software & IT", href: "/jobs?cluster=software-it" },
  { label: "Remote Data", href: "/jobs?mode=remote&cluster=data-analytics" },
  { label: "UI/UX", href: "/jobs?cluster=uiux-design" },
  { label: "Full-time", href: "/jobs?type=full_time" },
] as const;

export function HomeHeroSearch() {
  const router = useRouter();
  const [query, setQuery] = useState("");

  function handleSubmit(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    const clean = query.trim();
    router.push(clean ? `/jobs?q=${encodeURIComponent(clean)}` : "/jobs");
  }

  return (
    <div className="mt-6 rounded-[14px] border border-[#99F6E4] bg-white p-3.5 shadow-[0_6px_20px_rgba(15,118,110,0.08)]">
      <form onSubmit={handleSubmit} className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <div className="relative flex min-w-0 flex-1 items-center">
          <Search
            className="pointer-events-none absolute left-3 h-4 w-4 text-[#5B6779]"
            aria-hidden="true"
          />
          <input
            id="home-hero-search"
            name="q"
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            maxLength={120}
            aria-label="Cari posisi, skill, atau perusahaan"
            placeholder="Cari posisi, skill, atau kota..."
            className="h-11 min-h-[44px] w-full rounded-[9px] border border-[#CBD5E1] bg-[#F9FAFB] pr-3 pl-9 text-sm text-[#111827] placeholder:text-[#5B6779] transition-colors focus:border-[#0F766E] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#99F6E4]/60"
          />
        </div>

        <Button
          type="submit"
          variant="primary"
          size="md"
          className="min-h-[44px] w-full shrink-0 sm:w-auto"
        >
          <span>Cari Loker</span>
          <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </Button>
      </form>

      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="font-medium text-[#5B6779]">Populer:</span>
          {HERO_QUICK_LINKS.map((item) => (
            <Link
              key={item.label}
              href={item.href}
              prefetch={false}
              className="inline-flex min-h-[44px] items-center rounded-full border border-[#E5E7EB] bg-[#F9FAFB] px-3 text-[11.5px] font-medium text-[#334155] transition-colors hover:border-[#99F6E4] hover:bg-[#F0FDFA] hover:text-[#0F766E] sm:min-h-[32px] sm:px-2.5"
            >
              {item.label}
            </Link>
          ))}
        </div>

        <Link
          href={
            query.trim().length > 0
              ? `/jobs?tab=ai&q=${encodeURIComponent(query.trim())}`
              : "/jobs?tab=ai"
          }
          prefetch={false}
          className="inline-flex min-h-[44px] shrink-0 items-center gap-1 font-semibold text-[#0F766E] hover:underline sm:min-h-[32px]"
        >
          <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Cari AI</span>
        </Link>
      </div>
    </div>
  );
}
