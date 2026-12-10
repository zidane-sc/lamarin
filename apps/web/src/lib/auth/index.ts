import "server-only";

import { getUserProfileRole, type ProfileRole } from "@lamarin/db";
import type { NextResponse } from "next/server";
import { cache } from "react";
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
    const supabase = await createServerSupabaseClient();
    const { data, error } = await supabase.auth.getUser();
    if (error || !data.user) {
      return null;
    }

    const user = data.user;
    if (typeof user.banned_until === "string" && user.banned_until.trim().length > 0) {
      const bannedUntilMs = Date.parse(user.banned_until);
      if (Number.isFinite(bannedUntilMs) && bannedUntilMs > Date.now()) {
        return null;
      }
    }

    let role: ProfileRole = "user";
    let profileFullName: string | null | undefined;
    try {
      const profile = await getUserProfileRole(user.id);
      if (profile) {
        role = profile.role;
        profileFullName = profile.fullName;
      }
    } catch {
      // Allow public SSR pages to render with default "user" role if local DB is unavailable.
      role = "user";
    }

    const metadata =
      user.user_metadata && typeof user.user_metadata === "object"
        ? (user.user_metadata as Record<string, unknown>)
        : null;
    const rawFullName =
      profileFullName !== undefined ? profileFullName : (metadata?.full_name ?? metadata?.name);
    const rawAvatarUrl = metadata?.avatar_url ?? metadata?.picture;

    return {
      userId: user.id,
      email: user.email ?? "",
      emailConfirmedAt: user.email_confirmed_at ?? null,
      isVerified: Boolean(user.email_confirmed_at),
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
