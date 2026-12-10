"use client";

import { ChevronRight, Coins, Menu, ShieldCheck, Sparkles, X } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import type { AuthSessionContext } from "@/lib/auth";
import { CREDITS_UPDATED_EVENT } from "@/lib/credits/client";
import { BrandLogo } from "./BrandLogo";
import { buttonVariants } from "./Button";
import { cn } from "./cn";
import { Monogram } from "./Monogram";
import { SignOutButton } from "./SignOutButton";

export interface NavItem {
  label: string;
  href: string;
  matchHome?: boolean;
  matchPrefixes?: readonly string[];
}

export const PRIMARY_NAV_ITEMS: readonly NavItem[] = [
  { label: "Lowongan", href: "/jobs", matchPrefixes: ["/ai-search"] },
  { label: "Cek CV", href: "/cv" },
  { label: "Tracker", href: "/tracker" },
  { label: "Cara Kerja", href: "/cara-kerja" },
  { label: "Status", href: "/status" },
] as const;

export function isNavItemActive(pathname: string, item: NavItem): boolean {
  if (item.matchHome && pathname === "/") {
    return true;
  }
  if (pathname === item.href || pathname.startsWith(`${item.href}/`)) {
    return true;
  }
  if (item.matchPrefixes) {
    return item.matchPrefixes.some(
      (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
    );
  }
  return false;
}

export function getDisplayName(session: AuthSessionContext): string {
  const fullName = session.fullName?.trim();
  if (fullName && fullName.length > 0) {
    return fullName;
  }
  return session.email;
}

export interface MobileNavProps {
  session: AuthSessionContext | null;
  creditBalance?: number | null;
  onDrawerOpen?: () => void;
}

export function MobileNav({ session, creditBalance = null, onDrawerOpen }: MobileNavProps) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [liveCreditBalance, setLiveCreditBalance] = useState<number | null>(creditBalance);
  const prevPathRef = useRef(pathname);

  useEffect(() => {
    setLiveCreditBalance(creditBalance);
  }, [creditBalance]);

  useEffect(() => {
    function handleCreditsUpdated(event: Event) {
      const custom = event as CustomEvent<{ balance?: number }>;
      if (typeof custom.detail?.balance === "number" && Number.isFinite(custom.detail.balance)) {
        setLiveCreditBalance(custom.detail.balance);
      }
    }

    window.addEventListener(CREDITS_UPDATED_EVENT, handleCreditsUpdated);
    return () => window.removeEventListener(CREDITS_UPDATED_EVENT, handleCreditsUpdated);
  }, []);

  useEffect(() => {
    if (prevPathRef.current !== pathname) {
      prevPathRef.current = pathname;
      setOpen(false);
    }
  }, [pathname]);

  useEffect(() => {
    if (!open) {
      return;
    }

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setOpen(false);
      }
    }

    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  return (
    <div className="shrink-0 lg:hidden">
      <button
        type="button"
        onClick={() => {
          setOpen((prev) => {
            const next = !prev;
            if (next) {
              onDrawerOpen?.();
            }
            return next;
          });
        }}
        aria-expanded={open}
        aria-controls="mobile-nav-drawer"
        aria-label={open ? "Tutup menu navigasi" : "Buka menu navigasi"}
        className="inline-flex h-11 w-11 min-h-[44px] min-w-[44px] items-center justify-center rounded-lg border border-[#E5E7EB] bg-white text-[#334155] transition-colors hover:bg-[#F1F5F9] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F766E]"
      >
        {open ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
      </button>

      {open ? (
        <div className="fixed inset-0 z-50 flex justify-end lg:hidden">
          <button
            type="button"
            tabIndex={-1}
            aria-label="Tutup menu navigasi"
            onClick={() => setOpen(false)}
            className="fixed inset-0 bg-[#042F2E]/40 backdrop-blur-[1px]"
          />

          <nav
            id="mobile-nav-drawer"
            aria-label="Navigasi seluler"
            className="relative z-10 flex h-full w-full max-w-[320px] flex-col bg-white shadow-proof"
          >
            <div className="flex h-16 items-center justify-between border-b border-[#E5E7EB] px-4">
              <Link
                href="/"
                prefetch={false}
                onClick={() => setOpen(false)}
                className="flex min-h-[44px] items-center rounded-lg"
              >
                <BrandLogo markSize={36} wordmarkSize="sm" showBadge />
              </Link>

              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Tutup menu navigasi"
                className="inline-flex h-11 w-11 min-h-[44px] min-w-[44px] items-center justify-center rounded-lg text-[#334155] hover:bg-[#F1F5F9] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F766E]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto px-3 py-4">
              <ul className="space-y-1">
                {PRIMARY_NAV_ITEMS.map((item) => {
                  const active = isNavItemActive(pathname, item);
                  return (
                    <li key={item.href}>
                      <Link
                        href={item.href}
                        prefetch={false}
                        onClick={() => setOpen(false)}
                        className={cn(
                          "flex min-h-[44px] items-center justify-between rounded-lg px-3.5 py-2.5 text-sm transition-colors",
                          active
                            ? "bg-[#F0FDFA] font-semibold text-[#0F766E]"
                            : "font-medium text-[#334155] hover:bg-[#F1F5F9] hover:text-[#111827]",
                        )}
                      >
                        <span>{item.label}</span>
                        {active ? <span className="h-2 w-2 rounded-full bg-[#0F766E]" /> : null}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>

            <div className="border-t border-[#E5E7EB] bg-[#F9FAFB] p-4">
              {!session ? (
                <div className="flex flex-col gap-2.5">
                  <Link
                    href="/cv"
                    prefetch={false}
                    onClick={() => setOpen(false)}
                    className={buttonVariants({
                      variant: "primary",
                      size: "lg",
                      className: "min-h-[44px] w-full",
                    })}
                  >
                    <Sparkles className="h-4 w-4" aria-hidden="true" />
                    <span>AI CV Review</span>
                  </Link>
                  <Link
                    href="/login"
                    prefetch={false}
                    onClick={() => setOpen(false)}
                    className={buttonVariants({
                      variant: "secondary",
                      size: "lg",
                      className: "min-h-[44px] w-full",
                    })}
                  >
                    Masuk
                  </Link>
                </div>
              ) : !session.isVerified ? (
                <div className="space-y-2.5">
                  <div className="rounded-lg border border-[#FDE68A] bg-[#FFFBEB] px-3 py-2 text-xs text-[#B45309]">
                    Akun <span className="break-all font-semibold">{session.email}</span> belum
                    terverifikasi.
                  </div>
                  <Link
                    href="/verify-email"
                    prefetch={false}
                    onClick={() => setOpen(false)}
                    className={buttonVariants({
                      variant: "primary",
                      size: "lg",
                      className: "min-h-[44px] w-full bg-[#B45309] hover:bg-[#92400E]",
                    })}
                  >
                    Verifikasi Email
                  </Link>
                  <SignOutButton
                    variant="secondary"
                    size="lg"
                    iconClassName="h-4 w-4"
                    className="min-h-[44px] w-full"
                    onAfterSignOut={() => setOpen(false)}
                  />
                </div>
              ) : (
                <div className="space-y-3">
                  {(() => {
                    const isProfileRoute =
                      pathname === "/profile" || pathname.startsWith("/profile/");
                    return (
                      <Link
                        href="/profile"
                        prefetch={false}
                        onClick={() => setOpen(false)}
                        aria-current={isProfileRoute ? "page" : undefined}
                        className={cn(
                          "flex min-h-[44px] items-center gap-3 rounded-lg border p-2.5 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F766E]",
                          isProfileRoute
                            ? "border-[#99F6E4] bg-[#F0FDFA]"
                            : "border-[#E5E7EB] bg-white hover:bg-[#F9FAFB]",
                        )}
                      >
                        <Monogram name={getDisplayName(session)} size="sm" />
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-semibold text-[#111827]">
                            {getDisplayName(session)}
                          </p>
                          <p className="truncate text-xs text-[#5B6779]">
                            Profil &amp; Pengaturan Akun
                          </p>
                        </div>
                        <ChevronRight
                          className={cn(
                            "h-4 w-4 shrink-0",
                            isProfileRoute ? "text-[#0F766E]" : "text-[#5B6779]",
                          )}
                          aria-hidden="true"
                        />
                      </Link>
                    );
                  })()}

                  <Link
                    href="/credits"
                    prefetch={false}
                    onClick={() => setOpen(false)}
                    className={cn(
                      "flex min-h-[44px] items-center justify-between gap-2 rounded-lg border px-3 py-2.5 text-sm font-semibold transition-colors",
                      pathname.startsWith("/credits")
                        ? "border-[#0F766E] bg-[#0F766E] text-white"
                        : "border-[#99F6E4] bg-[#F0FDFA] text-[#0F766E]",
                    )}
                  >
                    <span className="flex items-center gap-2">
                      <Coins className="h-4 w-4" aria-hidden="true" />
                      <span>Dompet Kredit &amp; Misi</span>
                    </span>
                    <span className="tnum-strict font-extrabold">
                      {liveCreditBalance !== null ? `${liveCreditBalance} cr` : "Buka"}
                    </span>
                  </Link>

                  {session.role === "admin" ? (
                    <Link
                      href="/admin"
                      prefetch={false}
                      onClick={() => setOpen(false)}
                      aria-current={pathname.startsWith("/admin") ? "page" : undefined}
                      className={buttonVariants({
                        variant: pathname.startsWith("/admin") ? "primary" : "soft",
                        size: "lg",
                        className: "min-h-[44px] w-full",
                      })}
                    >
                      <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                      <span>Panel Admin</span>
                    </Link>
                  ) : null}

                  <SignOutButton
                    variant="secondary"
                    size="lg"
                    iconClassName="h-4 w-4"
                    className="min-h-[44px] w-full"
                    onAfterSignOut={() => setOpen(false)}
                  />
                </div>
              )}
            </div>
          </nav>
        </div>
      ) : null}
    </div>
  );
}
