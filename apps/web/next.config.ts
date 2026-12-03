import type { NextConfig } from "next";

const isProd = process.env.NODE_ENV === "production";
const isHttpsOrigin =
  (process.env.NEXT_PUBLIC_APP_URL ?? "").trim().startsWith("https://") ||
  Boolean(process.env.VERCEL);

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
      // Fall back to wildcard Supabase hosts if NEXT_PUBLIC_SUPABASE_URL is invalid at build time.
    }
  }
  return ["https://*.supabase.co", "wss://*.supabase.co"];
}

const connectSources = [
  "'self'",
  ...buildSupabaseConnectSources(),
  ...(isProd
    ? []
    : ["http://localhost:*", "http://127.0.0.1:*", "ws://localhost:*", "ws://127.0.0.1:*"]),
];

const cspDirectives = [
  "default-src 'self'",
  "img-src 'self' data: blob: https:",
  "font-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  isProd ? "script-src 'self' 'unsafe-inline'" : "script-src 'self' 'unsafe-inline' 'unsafe-eval'",
  `connect-src ${connectSources.join(" ")}`,
  "frame-ancestors 'none'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  ...(isProd && isHttpsOrigin ? ["upgrade-insecure-requests"] : []),
];

const securityHeaders = [
  ...(isProd && isHttpsOrigin
    ? [
        {
          key: "Strict-Transport-Security",
          value: "max-age=63072000; includeSubDomains; preload",
        },
      ]
    : []),
  {
    key: "X-Content-Type-Options",
    value: "nosniff",
  },
  {
    key: "X-Frame-Options",
    value: "DENY",
  },
  {
    key: "Referrer-Policy",
    value: "strict-origin-when-cross-origin",
  },
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=(), interest-cohort=()",
  },
  {
    key: "Content-Security-Policy",
    value: cspDirectives.join("; "),
  },
];

const nextConfig: NextConfig = {
  transpilePackages: ["@lamarin/db", "@lamarin/ai"],
  poweredByHeader: false,
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: securityHeaders,
      },
    ];
  },
};

export default nextConfig;
