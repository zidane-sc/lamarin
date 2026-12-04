import { type NextRequest, NextResponse } from "next/server";
import { apiError } from "@/lib/http/response";
import { getTrustedAppOrigin } from "@/lib/security";
import { safeRedirectPath } from "@/lib/security/url";
import { createServerSupabaseClient, hasSupabasePublicEnv } from "@/lib/supabase/server";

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
  const code = searchParams.get("code")?.trim();
  const nextParam = searchParams.get("next");

  if (!code || !hasSupabasePublicEnv()) {
    return redirectNoStore(new URL("/login?error=oauth_failed", appOrigin));
  }

  try {
    const supabase = await createServerSupabaseClient();
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (error) {
      return redirectNoStore(new URL("/login?error=oauth_failed", appOrigin));
    }

    const destination = safeRedirectPath(nextParam, "/cv");
    return redirectNoStore(new URL(destination, appOrigin));
  } catch {
    return redirectNoStore(new URL("/login?error=oauth_failed", appOrigin));
  }
}
