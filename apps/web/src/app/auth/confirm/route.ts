import { type NextRequest, NextResponse } from "next/server";
import { apiError } from "@/lib/http/response";
import { getTrustedAppOrigin } from "@/lib/security";
import { safeRedirectPath } from "@/lib/security/url";
import { createServerSupabaseClient, hasSupabasePublicEnv } from "@/lib/supabase/server";

const ALLOWED_OTP_TYPES = ["signup", "recovery", "email"] as const;

export const dynamic = "force-dynamic";

function redirectNoStore(url: URL): NextResponse {
  return NextResponse.redirect(url, {
    headers: {
      "Cache-Control": "no-store",
    },
  });
}

export async function GET(request: NextRequest) {
  const appOrigin = getTrustedAppOrigin(request);
  if (!appOrigin) {
    return apiError({
      code: "INTERNAL_ERROR",
      message: "Konfigurasi domain aplikasi belum lengkap.",
    });
  }

  const searchParams = request.nextUrl.searchParams;
  const tokenHash = searchParams.get("token_hash")?.trim();
  const code = searchParams.get("code")?.trim();
  const rawType = searchParams.get("type");
  const nextParam = searchParams.get("next");

  if (!hasSupabasePublicEnv()) {
    return redirectNoStore(new URL("/login?error=verify_failed", appOrigin));
  }

  if (tokenHash) {
    const otpType = ALLOWED_OTP_TYPES.find((candidate) => candidate === rawType);
    if (!otpType) {
      return redirectNoStore(new URL("/login?error=verify_failed", appOrigin));
    }

    try {
      const supabase = await createServerSupabaseClient();
      const { error } = await supabase.auth.verifyOtp({
        token_hash: tokenHash,
        type: otpType,
      });

      if (error) {
        return redirectNoStore(new URL("/login?error=verify_failed", appOrigin));
      }

      const fallbackPath = otpType === "recovery" ? "/reset-password" : "/cv";
      const destination = safeRedirectPath(nextParam, fallbackPath);
      return redirectNoStore(new URL(destination, appOrigin));
    } catch {
      return redirectNoStore(new URL("/login?error=verify_failed", appOrigin));
    }
  }

  if (code) {
    try {
      const supabase = await createServerSupabaseClient();
      const { error } = await supabase.auth.exchangeCodeForSession(code);

      if (error) {
        return redirectNoStore(new URL("/login?error=verify_failed", appOrigin));
      }

      const fallbackPath = rawType === "recovery" ? "/reset-password" : "/cv";
      const destination = safeRedirectPath(nextParam, fallbackPath);
      return redirectNoStore(new URL(destination, appOrigin));
    } catch {
      return redirectNoStore(new URL("/login?error=verify_failed", appOrigin));
    }
  }

  return redirectNoStore(new URL("/login?error=verify_failed", appOrigin));
}
