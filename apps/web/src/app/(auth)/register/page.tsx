import type { Metadata } from "next";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { AuthPanel } from "@/components/auth/AuthPanel";
import { getAuthSessionContext } from "@/lib/auth";
import { safeRedirectPath } from "@/lib/security/url";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Daftar Akun (+20 Kredit Awal) | LamarIn",
  description:
    "Buat akun LamarIn gratis untuk pencari kerja Indonesia. Katalog & tracker gratis selamanya, plus +20 kredit awal untuk fitur AI.",
  robots: { index: false, follow: false },
};

interface RegisterPageProps {
  searchParams: Promise<{
    next?: string;
    ref?: string;
  }>;
}

export default async function RegisterPage({ searchParams }: RegisterPageProps) {
  const session = await getAuthSessionContext();

  if (session?.isVerified) {
    redirect("/cv");
  }

  if (session && !session.isVerified) {
    redirect(`/verify-email?email=${encodeURIComponent(session.email)}`);
  }

  const [params, headerStore] = await Promise.all([searchParams, headers()]);
  const nextPath = safeRedirectPath(params.next, "/cv");
  const initialReferralCode = params.ref?.trim().toUpperCase() || null;
  const cspNonce = headerStore.get("x-nonce") ?? null;

  return (
    <section className="min-h-[calc(100vh-144px)] bg-[#F5F7FA] px-4 py-10 sm:px-5 lg:px-6">
      <AuthPanel
        initialTab="register"
        nextPath={nextPath}
        initialReferralCode={initialReferralCode}
        cspNonce={cspNonce}
      />
    </section>
  );
}
