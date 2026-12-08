import type { NextConfig } from "next";

const isProd = process.env.NODE_ENV === "production";
const isHttpsOrigin =
  (process.env.NEXT_PUBLIC_APP_URL ?? "").trim().startsWith("https://") ||
  Boolean(process.env.VERCEL);

// Content-Security-Policy with per-request cryptographic nonces is emitted dynamically by src/proxy.ts.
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
      {
        source: "/(login|register|verify-email)",
        headers: [
          {
            key: "Cross-Origin-Opener-Policy",
            value: "same-origin-allow-popups",
          },
        ],
      },
    ];
  },
};

export default nextConfig;
