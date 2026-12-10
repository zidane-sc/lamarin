import { Analytics } from "@vercel/analytics/next";
import { SpeedInsights } from "@vercel/speed-insights/next";
import type { Metadata, Viewport } from "next";
import { Schibsted_Grotesk } from "next/font/google";
import { connection } from "next/server";
import type { ReactNode } from "react";
import { Footer } from "@/components/ui/Footer";
import { Masthead } from "@/components/ui/Masthead";
import { getAuthSessionContext } from "@/lib/auth";
import { getCachedCreditBalanceForUser } from "@/lib/server/request-cache";
import "./globals.css";

const schibstedGrotesk = Schibsted_Grotesk({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700", "800"],
  variable: "--font-schibsted-grotesk",
  display: "swap",
});

function resolveMetadataBase(): URL {
  const configured = process.env.NEXT_PUBLIC_APP_URL?.trim();
  if (configured) {
    try {
      return new URL(configured);
    } catch {
      // Fallback to default production origin if env is malformed.
    }
  }
  return new URL("https://lamarin-drab.vercel.app");
}

const SITE_TITLE = "LamarIn — Agregator Lowongan Kerja & AI CV Review Indonesia";
const SITE_DESCRIPTION =
  "Jelajahi lowongan kerja terkurasi lintas jenjang dari berbagai portal karier Indonesia, lengkap dengan evaluasi CV berbasis AI dan pelacak lamaran pribadi.";

export const viewport: Viewport = {
  themeColor: "#0F766E",
};

export const metadata: Metadata = {
  metadataBase: resolveMetadataBase(),
  title: SITE_TITLE,
  description: SITE_DESCRIPTION,
  applicationName: "LamarIn",
  manifest: "/site.webmanifest",
  icons: {
    icon: [
      { url: "/icon.svg", type: "image/svg+xml" },
      { url: "/favicon.ico", sizes: "16x16 32x32 48x48" },
      { url: "/icon-192.png", sizes: "192x192", type: "image/png" },
    ],
    shortcut: "/favicon.ico",
    apple: [{ url: "/apple-touch-icon.png", sizes: "180x180", type: "image/png" }],
  },
  openGraph: {
    type: "website",
    locale: "id_ID",
    siteName: "LamarIn",
    title: SITE_TITLE,
    description: SITE_DESCRIPTION,
    images: [
      {
        url: "/brand/lamarin-og.png",
        width: 1200,
        height: 630,
        alt: "LamarIn — Cari Loker Lebih Cerdas. Mulai dari AI CV Review.",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: SITE_TITLE,
    description: SITE_DESCRIPTION,
    images: ["/brand/lamarin-og.png"],
  },
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: ReactNode;
}>) {
  await connection();
  const session = await getAuthSessionContext().catch(() => null);
  const creditBalance = session?.isVerified
    ? await getCachedCreditBalanceForUser(session.userId).catch(() => null)
    : null;

  return (
    <html lang="id" className={schibstedGrotesk.variable}>
      <body className="bg-[#F5F7FA] text-[#111827] font-sans antialiased overflow-x-clip">
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-lg focus:bg-[#0F766E] focus:px-4 focus:py-2.5 focus:text-sm focus:font-semibold focus:text-white focus:shadow-proof"
        >
          Langsung ke konten utama
        </a>
        <Masthead session={session} creditBalance={creditBalance} />
        <main id="main-content" className="min-h-[calc(100vh-64px)]">
          {children}
        </main>
        <Footer />
        {process.env.NODE_ENV !== "test" ? (
          <>
            <Analytics />
            <SpeedInsights />
          </>
        ) : null}
      </body>
    </html>
  );
}
