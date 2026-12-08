import type { Session, User } from "@supabase/supabase-js";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { usePathnameMock, useRouterMock } = vi.hoisted(() => ({
  usePathnameMock: vi.fn(() => "/"),
  useRouterMock: vi.fn(() => ({
    push: vi.fn(),
    replace: vi.fn(),
    refresh: vi.fn(),
  })),
}));

vi.mock("next/navigation", () => ({
  usePathname: usePathnameMock,
  useRouter: useRouterMock,
}));

import { Masthead } from "@/components/ui/Masthead";
import { MobileNav } from "@/components/ui/MobileNav";
import type { AuthSessionContext } from "@/lib/auth";
import {
  buildClientAuthSessionContext,
  getAuthSessionSignature,
  isSupabaseUserBanned,
  type RefreshAttemptRecord,
  reconcileAuthSession,
} from "@/lib/auth/session-sync";

function makeSupabaseUser(overrides: Partial<User> = {}): User {
  return {
    id: "11111111-1111-4111-8111-111111111111",
    app_metadata: { provider: "email" },
    user_metadata: { full_name: "Budi Santoso" },
    aud: "authenticated",
    created_at: "2026-12-01T00:00:00.000Z",
    email: "budi@example.com",
    email_confirmed_at: "2026-12-01T00:00:00.000Z",
    ...overrides,
  };
}

function makeAuthContext(overrides: Partial<AuthSessionContext> = {}): AuthSessionContext {
  return {
    userId: "11111111-1111-4111-8111-111111111111",
    email: "budi@example.com",
    emailConfirmedAt: "2026-12-01T00:00:00.000Z",
    isVerified: true,
    role: "user",
    fullName: "Budi Santoso",
    avatarUrl: null,
    ...overrides,
  };
}

describe("reconcileAuthSession & MobileNav auth state sync", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    usePathnameMock.mockReturnValue("/");
  });

  it("promotes stale guest serverSession to verified client session and refreshes once", async () => {
    const verifiedUser = makeSupabaseUser();
    const onSessionChange = vi.fn();
    const onRefresh = vi.fn();
    let lastAttempt: RefreshAttemptRecord | null = null;
    const getUser = vi.fn(async () => ({ data: { user: verifiedUser }, error: null }));

    await reconcileAuthSession({
      serverSession: null,
      liveSession: null,
      lastRefreshAttempt: lastAttempt,
      getSession: async () => ({
        data: { session: { user: verifiedUser } as Session },
      }),
      getUser,
      onSessionChange,
      onRefresh,
      onRefreshAttempt: (record) => {
        lastAttempt = record;
      },
    });

    expect(getUser).toHaveBeenCalledTimes(1);
    expect(onSessionChange).toHaveBeenCalledTimes(1);
    expect(onSessionChange).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: verifiedUser.id,
        email: "budi@example.com",
        isVerified: true,
        fullName: "Budi Santoso",
      }),
    );
    expect(onRefresh).toHaveBeenCalledTimes(1);

    // Repeating reconciliation before server re-renders updates must NOT loop router.refresh()
    await reconcileAuthSession({
      serverSession: null,
      liveSession: buildClientAuthSessionContext(verifiedUser),
      lastRefreshAttempt: lastAttempt,
      getSession: async () => ({
        data: { session: { user: verifiedUser } as Session },
      }),
      getUser,
      onSessionChange,
      onRefresh,
      onRefreshAttempt: (record) => {
        lastAttempt = record;
      },
    });

    expect(onRefresh).toHaveBeenCalledTimes(1);
  });

  it("skips getUser and refresh when browser session matches serverSession", async () => {
    const serverSession = makeAuthContext({ role: "admin" });
    const browserUser = makeSupabaseUser();
    const getUser = vi.fn();
    const onSessionChange = vi.fn();
    const onRefresh = vi.fn();

    await reconcileAuthSession({
      serverSession,
      liveSession: serverSession,
      lastRefreshAttempt: null,
      getSession: async () => ({
        data: { session: { user: browserUser } as Session },
      }),
      getUser,
      onSessionChange,
      onRefresh,
      onRefreshAttempt: vi.fn(),
    });

    expect(getUser).not.toHaveBeenCalled();
    expect(onSessionChange).not.toHaveBeenCalled();
    expect(onRefresh).not.toHaveBeenCalled();
  });

  it("upgrades unverified session on remote verification check while preserving role", async () => {
    const unverifiedServer = makeAuthContext({
      emailConfirmedAt: null,
      isVerified: false,
      role: "admin",
    });
    const unverifiedBrowserUser = makeSupabaseUser({ email_confirmed_at: undefined });
    const confirmedRemoteUser = makeSupabaseUser({
      email_confirmed_at: "2026-12-08T10:00:00.000Z",
    });
    const onSessionChange = vi.fn();
    const onRefresh = vi.fn();

    await reconcileAuthSession({
      serverSession: unverifiedServer,
      liveSession: unverifiedServer,
      lastRefreshAttempt: null,
      checkRemoteVerification: true,
      getSession: async () => ({
        data: { session: { user: unverifiedBrowserUser } as Session },
      }),
      getUser: async () => ({ data: { user: confirmedRemoteUser }, error: null }),
      onSessionChange,
      onRefresh,
      onRefreshAttempt: vi.fn(),
    });

    expect(onSessionChange).toHaveBeenCalledWith(
      expect.objectContaining({
        isVerified: true,
        role: "admin",
        fullName: "Budi Santoso",
      }),
    );
    expect(onRefresh).toHaveBeenCalledTimes(1);
  });

  it("clears liveSession and refreshes when browser signed out in another tab", async () => {
    const serverSession = makeAuthContext();
    const onSessionChange = vi.fn();
    const onRefresh = vi.fn();

    await reconcileAuthSession({
      serverSession,
      liveSession: serverSession,
      lastRefreshAttempt: null,
      getSession: async () => ({ data: { session: null } }),
      getUser: vi.fn(),
      onSessionChange,
      onRefresh,
      onRefreshAttempt: vi.fn(),
    });

    expect(onSessionChange).toHaveBeenCalledWith(null);
    expect(onRefresh).toHaveBeenCalledTimes(1);
  });

  it("rejects banned Supabase users and never promotes stale session", async () => {
    const bannedUser = makeSupabaseUser({ banned_until: "2099-01-01T00:00:00.000Z" });
    expect(isSupabaseUserBanned(bannedUser)).toBe(true);
    expect(buildClientAuthSessionContext(bannedUser)).toBeNull();
    expect(getAuthSessionSignature(null)).toBe("guest");

    const onSessionChange = vi.fn();
    const onRefresh = vi.fn();

    // Case A: guest serverSession + locally non-banned cookie, but remote getUser() says banned -> stays guest
    await reconcileAuthSession({
      serverSession: null,
      liveSession: null,
      lastRefreshAttempt: null,
      getSession: async () => ({
        data: { session: { user: makeSupabaseUser() } as Session },
      }),
      getUser: async () => ({ data: { user: bannedUser }, error: null }),
      onSessionChange,
      onRefresh,
      onRefreshAttempt: vi.fn(),
    });

    expect(onSessionChange).not.toHaveBeenCalled();
    expect(onRefresh).not.toHaveBeenCalled();

    // Case B: stale logged-in serverSession + cookie/remote shows banned -> clears to null & refreshes
    await reconcileAuthSession({
      serverSession: makeAuthContext(),
      liveSession: makeAuthContext(),
      lastRefreshAttempt: null,
      getSession: async () => ({
        data: { session: { user: bannedUser } as Session },
      }),
      getUser: async () => ({ data: { user: bannedUser }, error: null }),
      onSessionChange,
      onRefresh,
      onRefreshAttempt: vi.fn(),
    });

    expect(onSessionChange).toHaveBeenCalledWith(null);
    expect(onRefresh).toHaveBeenCalledTimes(1);
  });

  it("renders Masthead and MobileNav cleanly in SSR without browser Supabase env", () => {
    const guestHtml = renderToStaticMarkup(createElement(Masthead, { session: null }));
    expect(guestHtml).toContain('aria-label="Buka menu navigasi"');
    expect(guestHtml).toContain("Masuk");

    const verifiedHtml = renderToStaticMarkup(
      createElement(Masthead, { session: makeAuthContext(), creditBalance: 25 }),
    );
    expect(verifiedHtml).toContain("Budi Santoso");
    expect(verifiedHtml).toContain("25");

    const mobileBtnHtml = renderToStaticMarkup(
      createElement(MobileNav, { session: makeAuthContext(), creditBalance: 25 }),
    );
    expect(mobileBtnHtml).toContain("mobile-nav-drawer");
  });
});
