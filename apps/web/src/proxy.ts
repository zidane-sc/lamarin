import { createServerClient } from "@supabase/ssr";
import { type NextRequest, NextResponse, type ProxyConfig } from "next/server";
import { safeRedirectPath } from "@/lib/security/url";

const PROTECTED_PAGE_PREFIXES = ["/cv", "/tracker", "/ai-search", "/admin"] as const;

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
    ...(isProd
      ? []
      : ["http://localhost:*", "http://127.0.0.1:*", "ws://localhost:*", "ws://127.0.0.1:*"]),
  ];

  const directives = [
    "default-src 'self'",
    "img-src 'self' data: blob: https:",
    "font-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    isProd
      ? `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'`
      : `script-src 'self' 'nonce-${nonce}' 'strict-dynamic' 'unsafe-eval'`,
    `connect-src ${connectSources.join(" ")}`,
    "frame-ancestors 'none'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    ...(isProd && isHttpsOrigin ? ["upgrade-insecure-requests"] : []),
  ];

  return directives.join("; ");
}

function buildRedirectUrl(request: NextRequest, targetPathname: string): URL {
  const configuredAppUrl = process.env.NEXT_PUBLIC_APP_URL?.trim();
  if (configuredAppUrl) {
    try {
      const appUrl = new URL(configuredAppUrl);
      if (appUrl.protocol === "http:" || appUrl.protocol === "https:") {
        return new URL(targetPathname, appUrl.origin);
      }
    } catch {
      // Fall back to cloned request URL when NEXT_PUBLIC_APP_URL is invalid.
    }
  }

  const redirectUrl = request.nextUrl.clone();
  redirectUrl.pathname = targetPathname;
  redirectUrl.search = "";
  redirectUrl.hash = "";
  return redirectUrl;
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

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!supabaseUrl || !supabaseAnonKey) {
    if (isProtectedPage) {
      const loginUrl = buildRedirectUrl(request, "/login");
      loginUrl.searchParams.set("next", safeRedirectPath(`${pathname}${search}`, "/cv"));
      const redirectResponse = NextResponse.redirect(loginUrl);
      redirectResponse.headers.set("Content-Security-Policy", cspHeader);
      redirectResponse.headers.set("Cache-Control", "no-store");
      return redirectResponse;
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
      },
    },
  });

  let user: { email?: string | null; email_confirmed_at?: string | null } | null = null;
  try {
    const { data } = await supabase.auth.getUser();
    user = data.user;
  } catch {
    user = null;
  }

  if (isProtectedPage) {
    if (!user) {
      const loginUrl = buildRedirectUrl(request, "/login");
      loginUrl.searchParams.set("next", safeRedirectPath(`${pathname}${search}`, "/cv"));

      const redirectResponse = NextResponse.redirect(loginUrl);
      redirectResponse.headers.set("Content-Security-Policy", cspHeader);
      redirectResponse.headers.set("Cache-Control", "no-store");
      for (const cookie of response.cookies.getAll()) {
        redirectResponse.cookies.set(cookie);
      }
      return redirectResponse;
    }

    if (!user.email_confirmed_at) {
      const verifyUrl = buildRedirectUrl(request, "/verify-email");
      if (user.email) {
        verifyUrl.searchParams.set("email", user.email);
      }

      const redirectResponse = NextResponse.redirect(verifyUrl);
      redirectResponse.headers.set("Content-Security-Policy", cspHeader);
      redirectResponse.headers.set("Cache-Control", "no-store");
      for (const cookie of response.cookies.getAll()) {
        redirectResponse.cookies.set(cookie);
      }
      return redirectResponse;
    }
  }

  return response;
}

export const config: ProxyConfig = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)"],
};
