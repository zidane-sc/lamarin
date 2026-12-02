import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { VerifyEmailPanel } from "@/components/auth/VerifyEmailPanel";
import { getAuthSessionContext } from "@/lib/auth";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Verifikasi Email | LamarIn",
  description:
    "Konfirmasi alamat email kamu untuk mengaktifkan akses AI CV Review dan fitur pencari kerja LamarIn.",
};

interface VerifyEmailPageProps {
  searchParams: Promise<{
    email?: string;
    sent?: string;
  }>;
}

export default async function VerifyEmailPage({ searchParams }: VerifyEmailPageProps) {
  const params = await searchParams;
  const session = await getAuthSessionContext();

  if (session?.isVerified) {
    redirect("/cv");
  }

  const email = params.email?.trim() || session?.email || "";
  const sent = params.sent === "1" || params.sent === "true";

  return (
    <section className="min-h-[calc(100vh-144px)] bg-[#F5F7FA] px-4 py-10 sm:px-6 lg:px-[52px]">
      <VerifyEmailPanel email={email} sent={sent} />
    </section>
  );
}
