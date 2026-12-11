import type { MetadataRoute } from "next";
import { resolvePublicAppOrigin } from "@/lib/auth/client-config";

export default function robots(): MetadataRoute.Robots {
  const baseUrl = resolvePublicAppOrigin();

  return {
    rules: [
      {
        userAgent: "*",
        allow: ["/", "/jobs", "/jobs/", "/status", "/cara-kerja", "/partner", "/tim", "/feedback"],
        disallow: [
          "/admin",
          "/api",
          "/auth",
          "/cv",
          "/tracker",
          "/profile",
          "/credits",
          "/ai-search",
          "/verify-email",
          "/reset-password",
          "/forgot-password",
          "/confirm-auth",
        ],
      },
    ],
    sitemap: `${baseUrl}/sitemap.xml`,
  };
}
