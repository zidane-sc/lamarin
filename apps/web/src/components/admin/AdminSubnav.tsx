"use client";

import {
  Activity,
  BriefcaseBusiness,
  ClipboardList,
  Coins,
  Cpu,
  LayoutDashboard,
  MessageSquareText,
  Users,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/components/ui/cn";

const ADMIN_ROUTES = [
  {
    href: "/admin",
    label: "Overview",
    icon: LayoutDashboard,
    exact: true,
  },
  {
    href: "/admin/jobs",
    label: "Kelola Loker",
    icon: BriefcaseBusiness,
    exact: false,
  },
  {
    href: "/admin/users",
    label: "Pengguna",
    icon: Users,
    exact: false,
  },
  {
    href: "/admin/credits",
    label: "Kredit & Order",
    icon: Coins,
    exact: false,
  },
  {
    href: "/admin/scraper",
    label: "Scraper",
    icon: Activity,
    exact: false,
  },
  {
    href: "/admin/ai-usage",
    label: "AI & Kuota",
    icon: Cpu,
    exact: false,
  },
  {
    href: "/admin/feedback",
    label: "Masukan",
    icon: MessageSquareText,
    exact: false,
  },
  {
    href: "/admin/audit-logs",
    label: "Audit Log",
    icon: ClipboardList,
    exact: false,
  },
] as const;

export function AdminSubnav() {
  const pathname = usePathname();

  return (
    <nav aria-label="Navigasi panel admin" className="mt-4 flex flex-wrap gap-2">
      {ADMIN_ROUTES.map((item) => {
        const Icon = item.icon;
        const active = item.exact
          ? pathname === item.href
          : pathname === item.href || pathname.startsWith(`${item.href}/`);
        return (
          <Link
            key={item.href}
            href={item.href}
            prefetch={false}
            aria-current={active ? "page" : undefined}
            className={cn(
              "inline-flex min-h-[44px] items-center gap-2 whitespace-nowrap rounded-lg border px-3 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F766E] sm:px-3.5 sm:text-sm",
              active
                ? "border-[#0F766E] bg-[#0F766E] text-white"
                : "border-[#E5E7EB] bg-[#F8FAFC] text-[#334155] hover:bg-[#F1F5F9] hover:text-[#111827]",
            )}
          >
            <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{item.label}</span>
          </Link>
        );
      })}
    </nav>
  );
}
