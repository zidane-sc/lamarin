import { createServerClient } from "@supabase/ssr";
import { type NextRequest, NextResponse, type ProxyConfig } from "next/server";
import { safeRedirectPath } from "@/lib/security/url";

const PROTECTED_PAGE_PREFIXES = ["/cv", "/tracker", "/ai-search", "/admin"] as const;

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

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!supabaseUrl || !supabaseAnonKey) {
    if (isProtectedPage) {
      const loginUrl = buildRedirectUrl(request, "/login");
      loginUrl.searchParams.set("next", safeRedirectPath(`${pathname}${search}`, "/cv"));
      return NextResponse.redirect(loginUrl);
    }
    return NextResponse.next();
  }

  let response = NextResponse.next({ request });

  const supabase = createServerClient(supabaseUrl, supabaseAnonKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet, headers) {
        for (const { name, value } of cookiesToSet) {
          request.cookies.set(name, value);
        }
        response = NextResponse.next({ request });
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
