import type { Metadata } from "next";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { VerifyEmailPanel } from "@/components/auth/VerifyEmailPanel";
import { getAuthSessionContext } from "@/lib/auth";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Verifikasi Email | LamarIn",
  description:
    "Konfirmasi alamat email kamu untuk mengaktifkan akses AI CV Review dan fitur pencari kerja LamarIn.",
  robots: { index: false, follow: false },
};

interface VerifyEmailPageProps {
  searchParams: Promise<{
    email?: string;
    sent?: string;
  }>;
}

export default async function VerifyEmailPage({ searchParams }: VerifyEmailPageProps) {
  const [params, session, headerStore] = await Promise.all([
    searchParams,
    getAuthSessionContext(),
    headers(),
  ]);

  if (session?.isVerified) {
    redirect("/cv");
  }

  const email = params.email?.trim() || session?.email || "";
  const sent = params.sent === "1" || params.sent === "true";
  const cspNonce = headerStore.get("x-nonce") ?? null;

  return (
    <section className="min-h-[calc(100vh-144px)] bg-[#F5F7FA] px-4 py-10 sm:px-5 lg:px-6">
      <VerifyEmailPanel email={email} sent={sent} cspNonce={cspNonce} />
    </section>
  );
}
