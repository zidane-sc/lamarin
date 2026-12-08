import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AuthPanel } from "@/components/auth/AuthPanel";
import { getAuthSessionContext } from "@/lib/auth";
import { safeRedirectPath } from "@/lib/security/url";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Masuk & Daftar | LamarIn",
  description:
    "Masuk atau buat akun LamarIn untuk mengakses AI CV Review, pencarian lowongan berbasis bahasa alami, dan pelacak lamaran kerja.",
  robots: { index: false, follow: false },
};

interface LoginPageProps {
  searchParams: Promise<{
    tab?: string;
    next?: string;
    error?: string;
    ref?: string;
  }>;
}

export default async function LoginPage({ searchParams }: LoginPageProps) {
  const session = await getAuthSessionContext();

  if (session?.isVerified) {
    redirect("/cv");
  }

  if (session && !session.isVerified) {
    redirect(`/verify-email?email=${encodeURIComponent(session.email)}`);
  }

  const params = await searchParams;
  const initialTab = params.tab === "register" ? "register" : "login";
  const nextPath = safeRedirectPath(params.next, "/cv");
  const initialReferralCode = params.ref?.trim().toUpperCase() || null;

  return (
    <section className="min-h-[calc(100vh-144px)] bg-[#F5F7FA] px-4 py-10 sm:px-5 lg:px-6">
      <AuthPanel
        initialTab={initialTab}
        nextPath={nextPath}
        initialError={params.error ?? null}
        initialReferralCode={initialReferralCode}
      />
    </section>
  );
}
