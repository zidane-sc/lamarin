import { CREDIT_PACKAGE_LIST, getCreditOverviewForUser } from "@lamarin/db";
import type { Metadata } from "next";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { CreditsWorkspace } from "@/components/credits/CreditsWorkspace";
import { getAuthSessionContext } from "@/lib/auth";
import { getMidtransPublicConfig } from "@/lib/payments/midtrans";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Kredit AI, Misi Gratis & Top Up | LamarIn",
  description:
    "Kelola saldo kredit AI LamarIn, klaim misi harian dan referral gratis, unggah bukti video YouTube, atau top up instan melalui Midtrans.",
};

export default async function VerifiedCreditsPage() {
  const session = await getAuthSessionContext();

  if (!session) {
    redirect("/login?next=%2Fcredits");
  }

  if (!session.isVerified) {
    redirect(`/verify-email?email=${encodeURIComponent(session.email)}`);
  }

  const [overview, headerStore] = await Promise.all([
    getCreditOverviewForUser(session.userId, { assumeVerified: true }),
    headers(),
  ]);
  const youtubeIntroUrl = process.env.NEXT_PUBLIC_YOUTUBE_INTRO_URL?.trim() || null;
  const midtrans = getMidtransPublicConfig();
  const cspNonce = headerStore.get("x-nonce") ?? null;

  return (
    <CreditsWorkspace
      initialOverview={overview}
      packages={CREDIT_PACKAGE_LIST}
      youtubeIntroUrl={youtubeIntroUrl}
      midtrans={midtrans}
      cspNonce={cspNonce}
    />
  );
}
