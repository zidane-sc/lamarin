import { existsSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  BRAND_MARK_ARROW_PATH,
  BRAND_MARK_L_PATH,
  BrandLogo,
  BrandMark,
  BrandWordmark,
} from "@/components/ui/BrandLogo";

const WEB_PUBLIC_DIR = path.resolve(__dirname, "../../public");
const EMAIL_TEMPLATES_DIR = path.resolve(__dirname, "../../../../docs/email-templates");

describe("BrandLogo & BrandMark", () => {
  it("renders primary and dark gradient marks with shared vector geometry and unique gradient IDs", () => {
    const html = renderToStaticMarkup(
      createElement(
        "div",
        null,
        createElement(BrandMark, { size: 36, variant: "primary" }),
        createElement(BrandMark, { size: 36, variant: "dark" }),
      ),
    );

    expect(html).toContain(BRAND_MARK_L_PATH);
    expect(html).toContain(BRAND_MARK_ARROW_PATH);
    expect(html).toContain('role="img"');
    expect(html).toContain('aria-label="LamarIn"');

    const gradientIds = Array.from(html.matchAll(/<linearGradient id="([^"]+)"/g), (m) => m[1]);
    expect(gradientIds.length).toBe(4);
    expect(new Set(gradientIds).size).toBe(4);
  });

  it("renders decorative marks as aria-hidden and supports monochrome knockout variants", () => {
    const monoDark = renderToStaticMarkup(
      createElement(BrandMark, { size: 24, variant: "mono-dark", decorative: true }),
    );
    const monoWhite = renderToStaticMarkup(
      createElement(BrandMark, { size: 24, variant: "mono-white", decorative: true }),
    );

    expect(monoDark).toContain('aria-hidden="true"');
    expect(monoDark).toContain('fill="#111827"');
    expect(monoDark).toContain('fill-rule="evenodd"');
    expect(monoWhite).toContain('fill="#FFFFFF"');
  });

  it("renders BrandWordmark and BrandLogo lockup with dual-tone LamarIn text and optional badge", () => {
    const lightLockup = renderToStaticMarkup(
      createElement(BrandLogo, { markSize: 36, wordmarkSize: "md", showBadge: true }),
    );
    const darkWordmark = renderToStaticMarkup(
      createElement(BrandWordmark, { surface: "dark", size: "lg" }),
    );

    expect(lightLockup).toContain("Lamar");
    expect(lightLockup).toContain("In");
    expect(lightLockup).toContain("AI Karir");
    expect(lightLockup).toContain("text-[#0F766E]");
    expect(darkWordmark).toContain("text-white");
    expect(darkWordmark).toContain("text-[#2DD4BF]");
  });
});

describe("Brand static assets & email templates", () => {
  it("ships favicon, app icons, manifest, and full brand kit files in apps/web/public", () => {
    const requiredAssets = [
      "favicon.ico",
      "icon.svg",
      "apple-touch-icon.png",
      "icon-192.png",
      "icon-512.png",
      "site.webmanifest",
      "brand/lamarin-mark.svg",
      "brand/lamarin-mark-dark.svg",
      "brand/lamarin-mark-mono-dark.svg",
      "brand/lamarin-mark-mono-white.svg",
      "brand/lamarin-mark-512.png",
      "brand/lamarin-mark-1024.png",
      "brand/lamarin-logo-light.svg",
      "brand/lamarin-logo-dark.svg",
      "brand/lamarin-logo-light.png",
      "brand/lamarin-logo-dark.png",
      "brand/lamarin-logo-stacked-light.svg",
      "brand/lamarin-logo-stacked-dark.svg",
      "brand/lamarin-email-light.png",
      "brand/lamarin-email-dark.png",
      "brand/lamarin-og.png",
    ];

    for (const relPath of requiredAssets) {
      const fullPath = path.join(WEB_PUBLIC_DIR, relPath);
      expect(existsSync(fullPath), `Missing brand asset: ${relPath}`).toBe(true);
      expect(statSync(fullPath).size, `Empty brand asset: ${relPath}`).toBeGreaterThan(100);
    }

    const manifest = JSON.parse(
      readFileSync(path.join(WEB_PUBLIC_DIR, "site.webmanifest"), "utf8"),
    ) as {
      short_name: string;
      theme_color: string;
      icons: Array<{ src: string }>;
    };

    expect(manifest.short_name).toBe("LamarIn");
    expect(manifest.theme_color).toBe("#0F766E");
    for (const icon of manifest.icons) {
      const iconPath = path.join(WEB_PUBLIC_DIR, icon.src.replace(/^\//, ""));
      expect(existsSync(iconPath), `Manifest icon missing: ${icon.src}`).toBe(true);
    }
  });

  it("ships Supabase email templates using the hosted PNG logo and valid confirm links", () => {
    const tokenHashTemplates = [
      { file: "confirm-signup.html", expectedType: "type=signup" },
      { file: "reset-password.html", expectedType: "type=recovery" },
    ];

    for (const { file, expectedType } of tokenHashTemplates) {
      const html = readFileSync(path.join(EMAIL_TEMPLATES_DIR, file), "utf8");
      expect(html).toContain("{{ .SiteURL }}/brand/lamarin-email-dark.png");
      expect(html).toContain("{{ .TokenHash }}");
      expect(html).toContain(expectedType);
      expect(html).not.toContain("<svg");
    }

    const changeEmailHtml = readFileSync(
      path.join(EMAIL_TEMPLATES_DIR, "change-email.html"),
      "utf8",
    );
    expect(changeEmailHtml).toContain("{{ .SiteURL }}/brand/lamarin-email-dark.png");
    expect(changeEmailHtml).toContain("{{ .ConfirmationURL }}");
    expect(changeEmailHtml).not.toContain("type=email_change");
    expect(changeEmailHtml).not.toContain("<svg");
  });
});
