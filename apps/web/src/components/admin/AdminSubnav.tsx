"use client";

import { Activity, Coins, Cpu } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/components/ui/cn";

const ADMIN_ROUTES = [
  {
    href: "/admin/scraper",
    label: "Kurasi & Scraper",
    icon: Activity,
  },
  {
    href: "/admin/ai-usage",
    label: "Monitoring AI & Kuota",
    icon: Cpu,
  },
  {
    href: "/admin/credits",
    label: "Misi & Kredit",
    icon: Coins,
  },
] as const;

export function AdminSubnav() {
  const pathname = usePathname();

  return (
    <nav aria-label="Navigasi panel admin" className="mt-4 flex flex-wrap gap-2">
      {ADMIN_ROUTES.map((item) => {
        const Icon = item.icon;
        const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "inline-flex min-h-[44px] items-center gap-2 rounded-lg border px-3.5 text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F766E]",
              active
                ? "border-[#0F766E] bg-[#0F766E] text-white"
                : "border-[#E5E7EB] bg-[#F8FAFC] text-[#334155] hover:bg-[#F1F5F9] hover:text-[#111827]",
            )}
          >
            <Icon className="h-4 w-4" aria-hidden="true" />
            <span>{item.label}</span>
          </Link>
        );
      })}
    </nav>
  );
}
