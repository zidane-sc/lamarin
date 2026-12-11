import "server-only";

import { getUserProfileRole, type ProfileRole } from "@lamarin/db";
import type { NextResponse } from "next/server";
import { cache } from "react";
import { getCachedSupabaseJwks, type SupabaseJwks } from "@/lib/auth/jwks";
import { type ApiErrorEnvelope, apiError } from "@/lib/http/response";
import { createServerSupabaseClient, hasSupabasePublicEnv } from "@/lib/supabase/server";

export { safeRedirectPath } from "@/lib/security/url";

export interface AuthSessionContext {
  userId: string;
  email: string;
  emailConfirmedAt: string | null;
  isVerified: boolean;
  role: ProfileRole;
  fullName: string | null;
  avatarUrl: string | null;
}

export type RequireAuthResult =
  | { ok: true; user: AuthSessionContext }
  | { ok: false; response: NextResponse<ApiErrorEnvelope> };

export const getAuthSessionContext = cache(async (): Promise<AuthSessionContext | null> => {
  if (!hasSupabasePublicEnv()) {
    return null;
  }

  try {
    const [supabase, cachedJwks] = await Promise.all([
      createServerSupabaseClient(),
      getCachedSupabaseJwks(),
    ]);

    let userId: string | null = null;
    let email = "";
    let emailConfirmedAt: string | null = null;
    let metadata: Record<string, unknown> | null = null;
    let authBannedUntilMs = Number.NaN;

    const authClient = supabase.auth as unknown as {
      getClaims?: (
        jwt?: string,
        options?: { jwks?: SupabaseJwks },
      ) => Promise<{
        data?: { claims?: Record<string, unknown> | null } | null;
        error?: unknown;
      }>;
      getUser: () => Promise<{
        data: {
          user: {
            id: string;
            email?: string | null;
            email_confirmed_at?: string | null;
            banned_until?: string | null;
            user_metadata?: unknown;
          } | null;
        };
        error: unknown;
      }>;
    };

    // Fast path: local asymmetric JWKS verification (0 network round-trips to Supabase Auth).
    // Uses Data Cache / in-memory public JWKS with automatic fallback in GoTrueClient when kid rotates.
    // Falls back to getUser() when getClaims() is unavailable (e.g. unit test mocks) or fails.
    if (typeof authClient.getClaims === "function") {
      try {
        const claimsRes = cachedJwks
          ? await authClient.getClaims(undefined, { jwks: cachedJwks })
          : await authClient.getClaims();
        const claims = claimsRes?.data?.claims;
        if (
          !claimsRes?.error &&
          claims &&
          typeof claims.sub === "string" &&
          claims.sub.length > 0
        ) {
          userId = claims.sub;
          email = typeof claims.email === "string" ? claims.email : "";
          const rawMetadata = claims.user_metadata;
          metadata =
            rawMetadata && typeof rawMetadata === "object"
              ? (rawMetadata as Record<string, unknown>)
              : null;
          if (typeof claims.email_confirmed_at === "string") {
            emailConfirmedAt = claims.email_confirmed_at;
          }
        }
      } catch {
        // Fall through to getUser() below.
      }
    }

    if (!userId) {
      const { data, error } = await authClient.getUser();
      if (error || !data.user) {
        return null;
      }

      const user = data.user;
      userId = user.id;
      email = user.email ?? "";
      emailConfirmedAt = user.email_confirmed_at ?? null;
      metadata =
        user.user_metadata && typeof user.user_metadata === "object"
          ? (user.user_metadata as Record<string, unknown>)
          : null;
      if (typeof user.banned_until === "string" && user.banned_until.trim().length > 0) {
        authBannedUntilMs = Date.parse(user.banned_until);
      }
    }

    if (Number.isFinite(authBannedUntilMs) && authBannedUntilMs > Date.now()) {
      return null;
    }

    let role: ProfileRole = "user";
    let profileFullName: string | null | undefined;
    let profileEmailVerifiedAt: Date | null | undefined;
    let profileBannedUntil: Date | null | undefined;
    try {
      const profile = await getUserProfileRole(userId);
      if (profile) {
        role = profile.role;
        profileFullName = profile.fullName;
        profileEmailVerifiedAt = profile.emailVerifiedAt;
        profileBannedUntil = profile.bannedUntil;
      }
    } catch {
      // Allow public SSR pages to render with default "user" role if local DB is unavailable.
      role = "user";
    }

    if (profileBannedUntil instanceof Date && profileBannedUntil.getTime() > Date.now()) {
      return null;
    }

    const effectiveEmailConfirmedAt =
      profileEmailVerifiedAt !== undefined
        ? profileEmailVerifiedAt
          ? profileEmailVerifiedAt.toISOString()
          : null
        : emailConfirmedAt;

    const rawFullName =
      profileFullName !== undefined ? profileFullName : (metadata?.full_name ?? metadata?.name);
    const rawAvatarUrl = metadata?.avatar_url ?? metadata?.picture;

    return {
      userId,
      email,
      emailConfirmedAt: effectiveEmailConfirmedAt,
      isVerified: Boolean(effectiveEmailConfirmedAt),
      role,
      fullName:
        typeof rawFullName === "string" && rawFullName.trim().length > 0
          ? rawFullName.trim()
          : null,
      avatarUrl:
        typeof rawAvatarUrl === "string" && rawAvatarUrl.trim().length > 0
          ? rawAvatarUrl.trim()
          : null,
    };
  } catch {
    return null;
  }
});

export async function requireVerifiedUser(requestId?: string): Promise<RequireAuthResult> {
  const ctx = await getAuthSessionContext();
  if (!ctx) {
    return {
      ok: false,
      response: apiError({
        code: "UNAUTHENTICATED",
        message: "Silakan masuk terlebih dahulu.",
        requestId,
      }),
    };
  }

  if (!ctx.isVerified) {
    return {
      ok: false,
      response: apiError({
        code: "EMAIL_NOT_VERIFIED",
        message: "Verifikasi email akunmu terlebih dahulu sebelum mengakses fitur AI.",
        requestId,
      }),
    };
  }

  return { ok: true, user: ctx };
}

export async function requireAdmin(requestId?: string): Promise<RequireAuthResult> {
  const auth = await requireVerifiedUser(requestId);
  if (!auth.ok) {
    return auth;
  }

  if (auth.user.role !== "admin") {
    return {
      ok: false,
      response: apiError({
        code: "FORBIDDEN",
        message: "Akses ditolak.",
        requestId,
      }),
    };
  }

  return auth;
}
