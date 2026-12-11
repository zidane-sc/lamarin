import { createServerClient } from "@supabase/ssr";
import { type NextRequest, NextResponse, type ProxyConfig } from "next/server";
import { getCachedSupabaseJwks, type SupabaseJwks } from "@/lib/auth/jwks";
import { safeRedirectPath } from "@/lib/security/url";

const PROTECTED_PAGE_PREFIXES = [
  "/cv",
  "/tracker",
  "/ai-search",
  "/profile",
  "/credits",
  "/admin",
] as const;

const PUBLIC_STATELESS_API_PATHS: Readonly<Record<string, true>> = {
  "/api/status": true,
  "/api/jobs/facets": true,
  "/api/health": true,
  "/api/internal/revalidate": true,
  "/api/webhooks/midtrans": true,
  "/api/monitoring/client-error": true,
};

export function isPublicStatelessApiPath(pathname: string): boolean {
  return Object.hasOwn(PUBLIC_STATELESS_API_PATHS, pathname);
}

function generateCspNonce(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  let binary = "";
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary);
}

function buildSupabaseConnectSources(): string[] {
  const rawSupabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  if (rawSupabaseUrl) {
    try {
      const parsed = new URL(rawSupabaseUrl);
      if (parsed.protocol === "https:" || parsed.protocol === "http:") {
        const wsProtocol = parsed.protocol === "https:" ? "wss:" : "ws:";
        return [parsed.origin, `${wsProtocol}//${parsed.host}`];
      }
    } catch {
      // Fall back to wildcard Supabase hosts if NEXT_PUBLIC_SUPABASE_URL is invalid.
    }
  }
  return ["https://*.supabase.co", "wss://*.supabase.co"];
}

export function buildContentSecurityPolicy(nonce: string): string {
  const isProd = process.env.NODE_ENV === "production";
  const isHttpsOrigin =
    (process.env.NEXT_PUBLIC_APP_URL ?? "").trim().startsWith("https://") ||
    Boolean(process.env.VERCEL);

  const connectSources = [
    "'self'",
    ...buildSupabaseConnectSources(),
    "https://accounts.google.com/gsi/",
    "https://app.midtrans.com",
    "https://app.sandbox.midtrans.com",
    "https://api.midtrans.com",
    "https://api.sandbox.midtrans.com",
    "https://*.midtrans.com",
    "https://vitals.vercel-insights.com",
    "https://va.vercel-scripts.com",
    ...(isProd
      ? []
      : ["http://localhost:*", "http://127.0.0.1:*", "ws://localhost:*", "ws://127.0.0.1:*"]),
  ];

  const directives = [
    "default-src 'self'",
    "img-src 'self' data: blob: https:",
    "font-src 'self'",
    "style-src 'self' 'unsafe-inline' https://accounts.google.com/gsi/style",
    isProd
      ? `script-src 'self' 'nonce-${nonce}' 'strict-dynamic' https://accounts.google.com/gsi/client https://app.midtrans.com https://app.sandbox.midtrans.com`
      : `script-src 'self' 'nonce-${nonce}' 'strict-dynamic' 'unsafe-eval' https://accounts.google.com/gsi/client https://app.midtrans.com https://app.sandbox.midtrans.com https://va.vercel-scripts.com`,
    `connect-src ${connectSources.join(" ")}`,
    "frame-src 'self' https://accounts.google.com/gsi/ https://app.midtrans.com https://app.sandbox.midtrans.com https://*.midtrans.com",
    "frame-ancestors 'none'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    ...(isProd && isHttpsOrigin ? ["upgrade-insecure-requests"] : []),
  ];

  return directives.join("; ");
}

function buildRedirectUrl(request: NextRequest, targetPathname: string): URL | null {
  const configuredAppUrl = process.env.NEXT_PUBLIC_APP_URL?.trim();
  if (configuredAppUrl) {
    try {
      const appUrl = new URL(configuredAppUrl);
      if (
        (appUrl.protocol === "http:" || appUrl.protocol === "https:") &&
        !appUrl.username &&
        !appUrl.password
      ) {
        return new URL(targetPathname, appUrl.origin);
      }
    } catch {
      // Ignore malformed NEXT_PUBLIC_APP_URL and apply environment policy below.
    }
  }

  if (process.env.NODE_ENV === "production") {
    return null;
  }

  const redirectUrl = request.nextUrl.clone();
  redirectUrl.pathname = targetPathname;
  redirectUrl.search = "";
  redirectUrl.hash = "";
  return redirectUrl;
}

function buildProtectedRedirectResponse(
  request: NextRequest,
  targetPathname: string,
  cspHeader: string,
  options: {
    searchParams?: Record<string, string>;
    sourceResponse?: NextResponse;
  } = {},
): NextResponse {
  const targetUrl = buildRedirectUrl(request, targetPathname);
  if (!targetUrl) {
    return new NextResponse("Konfigurasi domain aplikasi belum lengkap.", {
      status: 500,
      headers: {
        "Content-Type": "text/plain; charset=utf-8",
        "Content-Security-Policy": cspHeader,
        "Cache-Control": "no-store",
      },
    });
  }

  if (options.searchParams) {
    for (const [key, value] of Object.entries(options.searchParams)) {
      targetUrl.searchParams.set(key, value);
    }
  }

  const redirectResponse = NextResponse.redirect(targetUrl);
  redirectResponse.headers.set("Content-Security-Policy", cspHeader);
  redirectResponse.headers.set("Cache-Control", "no-store");
  if (options.sourceResponse) {
    for (const cookie of options.sourceResponse.cookies.getAll()) {
      redirectResponse.cookies.set(cookie);
    }
  }
  return redirectResponse;
}

export async function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  const isProtectedPage = PROTECTED_PAGE_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );

  const nonce = generateCspNonce();
  const cspHeader = buildContentSecurityPolicy(nonce);

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("Content-Security-Policy", cspHeader);

  const createNextResponse = () => {
    const res = NextResponse.next({
      request: {
        headers: requestHeaders,
      },
    });
    res.headers.set("Content-Security-Policy", cspHeader);
    return res;
  };

  // Never refresh Supabase sessions (or attach Set-Cookie) on stateless public APIs that may be cached.
  if (isPublicStatelessApiPath(pathname)) {
    return createNextResponse();
  }

  // API routes authenticate and refresh session cookies inside their own Route Handlers via getAuthSessionContext().
  // Skipping Supabase SSR getUser() here avoids a duplicate auth network round-trip on every API request while preserving CSP headers.
  if (pathname.startsWith("/api/")) {
    return createNextResponse();
  }

  // Fast path: skip Supabase SSR client creation when a public route has no Supabase auth cookie.
  const hasSbCookie = request.cookies.getAll().some((cookie) => cookie.name.startsWith("sb-"));
  if (!isProtectedPage && !hasSbCookie) {
    return createNextResponse();
  }

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!supabaseUrl || !supabaseAnonKey) {
    if (isProtectedPage) {
      return buildProtectedRedirectResponse(request, "/login", cspHeader, {
        searchParams: {
          next: safeRedirectPath(`${pathname}${search}`, "/cv"),
        },
      });
    }
    return createNextResponse();
  }

  let response = createNextResponse();

  const supabase = createServerClient(supabaseUrl, supabaseAnonKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet, headers) {
        for (const { name, value } of cookiesToSet) {
          request.cookies.set(name, value);
        }
        requestHeaders.set("cookie", request.cookies.toString());
        response = createNextResponse();
        for (const { name, value, options } of cookiesToSet) {
          response.cookies.set(name, value, options);
        }
        for (const [key, value] of Object.entries(headers)) {
          response.headers.set(key, value);
        }
        if (cookiesToSet.length > 0) {
          response.headers.set("Cache-Control", "private, no-store");
          response.headers.set("Vary", "Cookie");
        }
      },
    },
  });

  let user: {
    email?: string | null;
    email_confirmed_at?: string | null;
    banned_until?: string | null;
  } | null = null;
  let usedGetClaims = false;
  let isBanned = false;
  try {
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
            email?: string | null;
            email_confirmed_at?: string | null;
            banned_until?: string | null;
          } | null;
        };
        error: { code?: string; message?: string } | null;
      }>;
    };

    let shouldFallbackToGetUser = true;
    if (typeof authClient.getClaims === "function") {
      try {
        const jwks = await getCachedSupabaseJwks(supabaseUrl);
        const claimsRes = jwks
          ? await authClient.getClaims(undefined, { jwks })
          : await authClient.getClaims();
        if (!claimsRes?.error) {
          shouldFallbackToGetUser = false;
          usedGetClaims = true;
          const claims = claimsRes?.data?.claims;
          if (claims && typeof claims.sub === "string" && claims.sub.length > 0) {
            user = {
              email: typeof claims.email === "string" ? claims.email : null,
              email_confirmed_at:
                typeof claims.email_confirmed_at === "string" ? claims.email_confirmed_at : null,
            };
          }
        }
      } catch {
        shouldFallbackToGetUser = true;
      }
    }

    if (shouldFallbackToGetUser) {
      const { data, error } = await authClient.getUser();
      user = data.user;
      if (error) {
        const errCode = typeof error.code === "string" ? error.code.toLowerCase() : "";
        const errMsg = typeof error.message === "string" ? error.message.toLowerCase() : "";
        if (errCode === "user_banned" || errMsg.includes("banned")) {
          isBanned = true;
        }
      }
      if (user?.banned_until) {
        const bannedUntilMs = Date.parse(user.banned_until);
        if (Number.isFinite(bannedUntilMs) && bannedUntilMs > Date.now()) {
          isBanned = true;
        }
      }
    }
  } catch {
    user = null;
  }

  if (isBanned) {
    await supabase.auth.signOut({ scope: "local" }).catch(() => undefined);
    if (isProtectedPage) {
      return buildProtectedRedirectResponse(request, "/login", cspHeader, {
        searchParams: {
          error: "account_suspended",
        },
        sourceResponse: response,
      });
    }
  }

  if (isProtectedPage) {
    if (!user) {
      return buildProtectedRedirectResponse(request, "/login", cspHeader, {
        searchParams: {
          next: safeRedirectPath(`${pathname}${search}`, "/cv"),
        },
        sourceResponse: response,
      });
    }

    // When verified via getClaims(), defer email_confirmed_at check to Server Components
    // (getAuthSessionContext reads authoritative profiles.email_verified_at from PostgreSQL)
    // so newly verified users with an unrefreshed JWT are never bounced back to /verify-email.
    if (!usedGetClaims && !user.email_confirmed_at) {
      return buildProtectedRedirectResponse(request, "/verify-email", cspHeader, {
        searchParams: user.email ? { email: user.email } : undefined,
        sourceResponse: response,
      });
    }
  }

  return response;
}

export const config: ProxyConfig = {
  matcher: [
    "/((?!_next/static|_next/image|_vercel|favicon\\.ico|site\\.webmanifest|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)",
  ],
};
