import { type NextRequest, NextResponse } from "next/server";
import {
  buildAuthCookieOptions,
  createPendingOtpCookieValue,
  createRecoveryProofCookieValue,
  isAllowedOtpType,
  isSecureCookieContext,
  OTP_PENDING_COOKIE_NAME,
  OTP_PENDING_TTL_SECONDS,
  parsePendingOtpCookieValue,
  RECOVERY_PROOF_COOKIE_NAME,
  RECOVERY_PROOF_TTL_SECONDS,
  verifySecretTokenConstantTime,
} from "@/lib/auth/tokens";
import { apiError } from "@/lib/http/response";
import { assertSameOrigin, buildOriginErrorResponse, getTrustedAppOrigin } from "@/lib/security";
import { safeRedirectPath } from "@/lib/security/url";
import { createServerSupabaseClient, hasSupabasePublicEnv } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

function redirectNoStore(
  url: URL,
  options: { status?: 303 | 307; noReferrer?: boolean } = {},
): NextResponse {
  const headers: Record<string, string> = {
    "Cache-Control": "no-store",
  };
  if (options.noReferrer) {
    headers["Referrer-Policy"] = "no-referrer";
  }
  return NextResponse.redirect(url, {
    status: options.status ?? 307,
    headers,
  });
}

function isPrefetchRequest(request: NextRequest): boolean {
  const purpose = (
    request.headers.get("sec-purpose") ??
    request.headers.get("purpose") ??
    ""
  ).toLowerCase();
  return purpose.includes("prefetch") || request.headers.get("next-router-prefetch") === "1";
}

function resolvePostAuthDestination(type: string | null, nextParam: string | null): string {
  if (type === "recovery") {
    return "/reset-password";
  }
  const fallback = type === "email_change" ? "/profile" : "/cv";
  return safeRedirectPath(nextParam, fallback);
}

function attachRecoveryProofCookie(
  response: NextResponse,
  userId: string | null | undefined,
  secure: boolean,
): void {
  if (!userId) {
    return;
  }
  try {
    const proof = createRecoveryProofCookieValue(userId);
    response.cookies.set(
      RECOVERY_PROOF_COOKIE_NAME,
      proof,
      buildAuthCookieOptions(secure, RECOVERY_PROOF_TTL_SECONDS),
    );
  } catch {
    // Do not block redirect if cookie signing secret is misconfigured; reset-password will fail closed.
  }
}

export async function GET(request: NextRequest) {
  if (isPrefetchRequest(request)) {
    return new NextResponse(null, {
      status: 204,
      headers: {
        "Cache-Control": "no-store",
      },
    });
  }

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

  const secureCookies = isSecureCookieContext(appOrigin);

  // Never redeem stateless token_hash via GET (prevents Login CSRF / Session Fixation and email scanner burn).
  // Store signed HttpOnly pending token and require explicit same-origin POST confirmation on /confirm-auth.
  if (tokenHash) {
    if (!isAllowedOtpType(rawType)) {
      return redirectNoStore(new URL("/login?error=verify_failed", appOrigin));
    }

    try {
      const { cookieValue } = createPendingOtpCookieValue({
        tokenHash,
        type: rawType,
        next: nextParam,
      });

      const response = redirectNoStore(new URL("/confirm-auth", appOrigin), {
        status: 303,
        noReferrer: true,
      });
      response.cookies.set(
        OTP_PENDING_COOKIE_NAME,
        cookieValue,
        buildAuthCookieOptions(secureCookies, OTP_PENDING_TTL_SECONDS),
      );
      return response;
    } catch {
      return redirectNoStore(new URL("/login?error=verify_failed", appOrigin));
    }
  }

  // PKCE ?code= flow is cryptographically bound to the browser's PKCE code verifier cookie.
  if (code) {
    try {
      const supabase = await createServerSupabaseClient();
      const { data, error } = await supabase.auth.exchangeCodeForSession(code);

      if (error) {
        if (searchParams.get("flow") === "email_change") {
          return redirectNoStore(new URL("/profile?email_change=error", appOrigin));
        }
        return redirectNoStore(new URL("/login?error=verify_failed", appOrigin));
      }

      const destination = resolvePostAuthDestination(rawType, nextParam);
      const response = redirectNoStore(new URL(destination, appOrigin));

      if (rawType === "recovery") {
        let verifiedUserId: string | null = data?.user?.id ?? null;
        if (!verifiedUserId && typeof supabase.auth.getUser === "function") {
          const userRes = await supabase.auth.getUser().catch(() => null);
          verifiedUserId = userRes?.data?.user?.id ?? null;
        }
        attachRecoveryProofCookie(response, verifiedUserId, secureCookies);
      }

      return response;
    } catch {
      return redirectNoStore(new URL("/login?error=verify_failed", appOrigin));
    }
  }

  if (searchParams.get("flow") === "email_change") {
    if (searchParams.get("error") || searchParams.get("error_code")) {
      return redirectNoStore(new URL("/profile?email_change=error", appOrigin));
    }
    return redirectNoStore(new URL("/profile?email_change=step1", appOrigin));
  }

  return redirectNoStore(new URL("/login?error=verify_failed", appOrigin));
}

export async function POST(request: NextRequest) {
  const originCheck = assertSameOrigin(request);
  if (!originCheck.ok) {
    return buildOriginErrorResponse(originCheck.reason);
  }

  const appOrigin = getTrustedAppOrigin(request);
  if (!appOrigin) {
    return apiError({
      code: "INTERNAL_ERROR",
      message: "Konfigurasi domain aplikasi belum lengkap.",
    });
  }

  const secureCookies = isSecureCookieContext(appOrigin);
  const clearPendingCookie = (res: NextResponse) => {
    res.cookies.set(OTP_PENDING_COOKIE_NAME, "", buildAuthCookieOptions(secureCookies, 0));
    return res;
  };

  if (!hasSupabasePublicEnv()) {
    return clearPendingCookie(
      redirectNoStore(new URL("/login?error=verify_failed", appOrigin), { status: 303 }),
    );
  }

  const rawPendingCookie = request.cookies.get(OTP_PENDING_COOKIE_NAME)?.value;
  const pending = parsePendingOtpCookieValue(rawPendingCookie);
  if (!pending) {
    return clearPendingCookie(
      redirectNoStore(new URL("/login?error=verify_failed", appOrigin), { status: 303 }),
    );
  }

  let submittedCsrf = "";
  let intent = "confirm";
  try {
    const formData = await request.formData();
    const rawCsrf = formData.get("csrf");
    const rawIntent = formData.get("intent");
    submittedCsrf = typeof rawCsrf === "string" ? rawCsrf.trim() : "";
    intent = typeof rawIntent === "string" ? rawIntent.trim().toLowerCase() : "confirm";
  } catch {
    return clearPendingCookie(
      redirectNoStore(new URL("/login?error=verify_failed", appOrigin), { status: 303 }),
    );
  }

  if (!verifySecretTokenConstantTime(pending.csrf, submittedCsrf)) {
    return clearPendingCookie(
      redirectNoStore(new URL("/login?error=verify_failed", appOrigin), { status: 303 }),
    );
  }

  if (intent === "cancel") {
    return clearPendingCookie(redirectNoStore(new URL("/", appOrigin), { status: 303 }));
  }

  try {
    const supabase = await createServerSupabaseClient();
    const { data, error } = await supabase.auth.verifyOtp({
      token_hash: pending.tokenHash,
      type: pending.type,
    });

    if (error) {
      return clearPendingCookie(
        redirectNoStore(new URL("/login?error=verify_failed", appOrigin), { status: 303 }),
      );
    }

    const destination = resolvePostAuthDestination(pending.type, pending.next);
    const response = clearPendingCookie(
      redirectNoStore(new URL(destination, appOrigin), { status: 303 }),
    );

    if (pending.type === "recovery") {
      let verifiedUserId: string | null = data?.user?.id ?? null;
      if (!verifiedUserId && typeof supabase.auth.getUser === "function") {
        const userRes = await supabase.auth.getUser().catch(() => null);
        verifiedUserId = userRes?.data?.user?.id ?? null;
      }
      attachRecoveryProofCookie(response, verifiedUserId, secureCookies);
    }

    return response;
  } catch {
    return clearPendingCookie(
      redirectNoStore(new URL("/login?error=verify_failed", appOrigin), { status: 303 }),
    );
  }
}
