"use client";

import { AlertTriangle, ShieldCheck } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { AuthSessionContext } from "@/lib/auth";
import { BrandLogo } from "./BrandLogo";
import { buttonVariants } from "./Button";
import { cn } from "./cn";
import { extractInitials } from "./initials";
import { getDisplayName, isNavItemActive, MobileNav, PRIMARY_NAV_ITEMS } from "./MobileNav";
import { SignOutButton } from "./SignOutButton";

export interface MastheadProps {
  session: AuthSessionContext | null;
}

export function Masthead({ session }: MastheadProps) {
  const pathname = usePathname();
  const displayName = session ? getDisplayName(session) : "";
  const isAdminRoute = pathname.startsWith("/admin");
  const isProfileRoute = pathname === "/profile" || pathname.startsWith("/profile/");

  return (
    <header className="sticky top-0 z-40 h-16 w-full border-b border-[#E5E7EB] bg-[#FFFFFF]">
      <div className="mx-auto flex h-full w-full max-w-[1840px] items-center justify-between gap-3 px-4 sm:px-5 lg:gap-4 lg:px-7">
        <Link
          href="/"
          className="flex min-h-[44px] min-w-0 shrink-0 items-center rounded-lg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F766E]"
        >
          <BrandLogo
            markSize={36}
            wordmarkSize="md"
            showBadge
            badgeClassName="hidden sm:inline-flex"
          />
        </Link>

        <nav
          aria-label="Navigasi utama"
          className="hidden h-full items-center gap-1 lg:flex xl:gap-2"
        >
          {PRIMARY_NAV_ITEMS.map((item) => {
            const active = isNavItemActive(pathname, item);
            return (
              <Link
                key={item.href}
                href={item.href}
                className={cn(
                  "inline-flex h-full items-center whitespace-nowrap border-b-[2.5px] px-3 text-sm transition-colors focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#0F766E] xl:px-3.5",
                  active
                    ? "border-[#0F766E] font-semibold text-[#0F766E]"
                    : "border-transparent font-medium text-[#334155] hover:bg-[#F8FAFC] hover:text-[#111827]",
                )}
              >
                {item.label}
              </Link>
            );
          })}
        </nav>

        <div className="hidden shrink-0 items-center gap-2.5 lg:flex">
          {!session ? (
            <>
              <Link href="/login" className={buttonVariants({ variant: "secondary", size: "sm" })}>
                Masuk
              </Link>
              <Link href="/cv" className={buttonVariants({ variant: "primary", size: "sm" })}>
                AI CV Review ✦
              </Link>
            </>
          ) : !session.isVerified ? (
            <>
              <Link
                href="/verify-email"
                className="inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-lg border border-[#FDE68A] bg-[#FFFBEB] px-3 text-xs font-semibold text-[#B45309] transition-colors hover:bg-[#FEF3C7]"
              >
                <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Belum Terverifikasi</span>
              </Link>
              <SignOutButton variant="ghost" size="sm" ariaLabel="Keluar dari akun" />
            </>
          ) : (
            <>
              {session.role === "admin" ? (
                <Link
                  href="/admin/scraper"
                  aria-current={isAdminRoute ? "page" : undefined}
                  className={buttonVariants({
                    variant: isAdminRoute ? "primary" : "soft",
                    size: "sm",
                  })}
                >
                  <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Admin</span>
                </Link>
              ) : null}

              <Link
                href="/profile"
                title={`Profil & Pengaturan — ${displayName}`}
                aria-label={`Buka profil dan pengaturan akun ${displayName}`}
                aria-current={isProfileRoute ? "page" : undefined}
                className={cn(
                  "inline-flex h-9 items-center gap-2 rounded-full border py-1 pl-1 pr-3 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F766E]",
                  isProfileRoute
                    ? "border-[#99F6E4] bg-[#F0FDFA] text-[#0F766E]"
                    : "border-[#E5E7EB] bg-[#F9FAFB] text-[#111827] hover:bg-[#F1F5F9]",
                )}
              >
                <span className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-[#0F766E] text-[11px] font-bold text-white">
                  {extractInitials(displayName)}
                </span>
                <span className="max-w-[120px] truncate">{displayName}</span>
              </Link>

              <SignOutButton variant="ghost" size="sm" ariaLabel="Keluar dari akun" />
            </>
          )}
        </div>

        <MobileNav session={session} />
      </div>
    </header>
  );
}
