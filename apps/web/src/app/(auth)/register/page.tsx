import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AuthPanel } from "@/components/auth/AuthPanel";
import { getAuthSessionContext } from "@/lib/auth";
import { safeRedirectPath } from "@/lib/security/url";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Daftar Gratis | LamarIn",
  description:
    "Buat akun LamarIn gratis untuk mahasiswa dan lulusan baru. Mulai analisis CV PDF dengan AI dan lacak lamaranmu.",
};

interface RegisterPageProps {
  searchParams: Promise<{
    next?: string;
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

  const params = await searchParams;
  const nextPath = safeRedirectPath(params.next, "/cv");

  return (
    <section className="min-h-[calc(100vh-144px)] bg-[#F5F7FA] px-4 py-10 sm:px-6 lg:px-[52px]">
      <AuthPanel initialTab="register" nextPath={nextPath} />
    </section>
  );
}
