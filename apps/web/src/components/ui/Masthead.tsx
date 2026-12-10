"use client";

import { AlertTriangle, Coins, ShieldCheck } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import type { AuthSessionContext } from "@/lib/auth";
import { hasBrowserSupabasePublicEnv } from "@/lib/auth/client-config";
import { type RefreshAttemptRecord, reconcileAuthSession } from "@/lib/auth/session-sync";
import {
  CREDITS_UPDATED_EVENT,
  clearPendingReferralCode,
  dispatchCreditsUpdated,
  readPendingReferralCode,
} from "@/lib/credits/client";
import { createBrowserSupabaseClient } from "@/lib/supabase/browser";
import { BrandLogo } from "./BrandLogo";
import { buttonVariants } from "./Button";
import { cn } from "./cn";
import { extractInitials } from "./initials";
import { getDisplayName, isNavItemActive, MobileNav, PRIMARY_NAV_ITEMS } from "./MobileNav";
import { SignOutButton } from "./SignOutButton";

export interface MastheadProps {
  session: AuthSessionContext | null;
  creditBalance?: number | null;
}

export function Masthead({ session, creditBalance = null }: MastheadProps) {
  const pathname = usePathname();
  const router = useRouter();
  const [liveSession, setLiveSession] = useState<AuthSessionContext | null>(session);
  const [liveCreditBalance, setLiveCreditBalance] = useState<number | null>(creditBalance);

  const serverSessionRef = useRef<AuthSessionContext | null>(session);
  serverSessionRef.current = session;
  const liveSessionRef = useRef<AuthSessionContext | null>(liveSession);
  liveSessionRef.current = liveSession;
  const lastRefreshAttemptRef = useRef<RefreshAttemptRecord | null>(null);
  const inFlightSyncRef = useRef<Promise<void> | null>(null);
  const prevPathnameRef = useRef<string>(pathname);

  const displayName = liveSession ? getDisplayName(liveSession) : "";
  const isAdminRoute = pathname.startsWith("/admin");
  const isProfileRoute = pathname === "/profile" || pathname.startsWith("/profile/");
  const isCreditsRoute = pathname === "/credits" || pathname.startsWith("/credits/");

  useEffect(() => {
    setLiveSession(session);
    liveSessionRef.current = session;
  }, [session]);

  useEffect(() => {
    setLiveCreditBalance(creditBalance);
  }, [creditBalance]);

  const syncAuthState = useCallback(
    (checkRemoteVerification = false) => {
      if (!hasBrowserSupabasePublicEnv()) {
        return Promise.resolve();
      }
      if (inFlightSyncRef.current) {
        return inFlightSyncRef.current;
      }

      const promise = (async () => {
        try {
          const supabase = createBrowserSupabaseClient();
          await reconcileAuthSession({
            serverSession: serverSessionRef.current,
            liveSession: liveSessionRef.current,
            lastRefreshAttempt: lastRefreshAttemptRef.current,
            checkRemoteVerification,
            getSession: () => supabase.auth.getSession(),
            getUser: () => supabase.auth.getUser(),
            onSessionChange: (nextSession) => {
              liveSessionRef.current = nextSession;
              setLiveSession(nextSession);
              if (!nextSession) {
                setLiveCreditBalance(null);
              }
            },
            onRefreshAttempt: (record) => {
              lastRefreshAttemptRef.current = record;
            },
            onRefresh: () => {
              router.refresh();
            },
          });
        } catch {
          // Non-fatal: keep server-rendered session state if browser Supabase client is unavailable.
        } finally {
          inFlightSyncRef.current = null;
        }
      })();

      inFlightSyncRef.current = promise;
      return promise;
    },
    [router],
  );

  useEffect(() => {
    if (!hasBrowserSupabasePublicEnv()) {
      return;
    }

    let subscription: { unsubscribe: () => void } | null = null;
    try {
      const supabase = createBrowserSupabaseClient();
      const { data } = supabase.auth.onAuthStateChange((event) => {
        if (
          event === "SIGNED_IN" ||
          event === "SIGNED_OUT" ||
          event === "USER_UPDATED" ||
          event === "TOKEN_REFRESHED" ||
          event === "PASSWORD_RECOVERY" ||
          event === "INITIAL_SESSION"
        ) {
          void syncAuthState(event === "USER_UPDATED");
        }
      });
      subscription = data.subscription;
    } catch {
      return;
    }

    function handleFocusOrPageShow() {
      void syncAuthState(true);
    }

    function handleVisibilityChange() {
      if (document.visibilityState === "visible") {
        void syncAuthState(true);
      }
    }

    window.addEventListener("focus", handleFocusOrPageShow);
    window.addEventListener("pageshow", handleFocusOrPageShow);
    document.addEventListener("visibilitychange", handleVisibilityChange);

    return () => {
      subscription?.unsubscribe();
      window.removeEventListener("focus", handleFocusOrPageShow);
      window.removeEventListener("pageshow", handleFocusOrPageShow);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [syncAuthState]);

  useEffect(() => {
    if (prevPathnameRef.current !== pathname) {
      prevPathnameRef.current = pathname;
      void syncAuthState(false);
    }
  }, [pathname, syncAuthState]);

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
    if (!liveSession?.isVerified) {
      return;
    }

    const pendingCode = readPendingReferralCode();
    if (!pendingCode) {
      return;
    }

    let cancelled = false;
    void fetch("/api/credits/referrals/apply", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ referralCode: pendingCode }),
    })
      .then(async (res) => {
        if (cancelled) {
          return;
        }
        if (res.ok || res.status === 400 || res.status === 404 || res.status === 409) {
          clearPendingReferralCode();
        }
        if (res.ok) {
          const json = (await res.json().catch(() => null)) as {
            data?: { creditBalance?: number };
          } | null;
          if (typeof json?.data?.creditBalance === "number") {
            setLiveCreditBalance(json.data.creditBalance);
            dispatchCreditsUpdated(json.data.creditBalance);
          }
        }
      })
      .catch(() => undefined);

    return () => {
      cancelled = true;
    };
  }, [liveSession?.isVerified]);

  return (
    <header className="sticky top-0 z-40 h-16 w-full border-b border-[#E5E7EB] bg-[#FFFFFF]">
      <div className="mx-auto flex h-full w-full max-w-[1840px] items-center justify-between gap-3 px-4 sm:px-5 lg:gap-4 lg:px-7">
        <Link
          href="/"
          prefetch={false}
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
                prefetch={false}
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
          {!liveSession ? (
            <>
              <Link
                href="/login"
                prefetch={false}
                className={buttonVariants({ variant: "secondary", size: "sm" })}
              >
                Masuk
              </Link>
              <Link
                href="/cv"
                prefetch={false}
                className={buttonVariants({ variant: "primary", size: "sm" })}
              >
                AI CV Review ✦
              </Link>
            </>
          ) : !liveSession.isVerified ? (
            <>
              <Link
                href="/verify-email"
                prefetch={false}
                className="inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-lg border border-[#FDE68A] bg-[#FFFBEB] px-3 text-xs font-semibold text-[#B45309] transition-colors hover:bg-[#FEF3C7]"
              >
                <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Belum Terverifikasi</span>
              </Link>
              <SignOutButton variant="ghost" size="sm" ariaLabel="Keluar dari akun" />
            </>
          ) : (
            <>
              <Link
                href="/credits"
                prefetch={false}
                title="Dompet Kredit AI, Misi Gratis & Top Up"
                aria-current={isCreditsRoute ? "page" : undefined}
                className={cn(
                  "inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-full border px-3 text-xs font-bold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F766E]",
                  isCreditsRoute
                    ? "border-[#0F766E] bg-[#0F766E] text-white"
                    : liveCreditBalance !== null && liveCreditBalance < 5
                      ? "border-[#FDE68A] bg-[#FFFBEB] text-[#B45309] hover:bg-[#FEF3C7]"
                      : "border-[#99F6E4] bg-[#F0FDFA] text-[#0F766E] hover:bg-[#CCFBF1]/70",
                )}
              >
                <Coins className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>
                  {liveCreditBalance !== null ? (
                    <>
                      <span className="tnum-strict">{liveCreditBalance}</span> Kredit
                    </>
                  ) : (
                    "Kredit AI"
                  )}
                </span>
              </Link>

              {liveSession.role === "admin" ? (
                <Link
                  href="/admin"
                  prefetch={false}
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
                prefetch={false}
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

        <MobileNav
          session={liveSession}
          creditBalance={liveCreditBalance}
          onDrawerOpen={() => {
            void syncAuthState(true);
          }}
        />
      </div>
    </header>
  );
}
