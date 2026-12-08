import type { Metadata } from "next";
import { ResetPasswordForm } from "@/components/auth/ResetPasswordForm";
import { getAuthSessionContext } from "@/lib/auth";
import { hasValidRecoverySession } from "@/lib/auth/tokens";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Buat Kata Sandi Baru | LamarIn",
  description: "Atur kata sandi baru untuk mengamankan akun LamarIn kamu.",
  robots: { index: false, follow: false },
};

export default async function ResetPasswordPage() {
  const session = await getAuthSessionContext();
  const hasActiveRecoverySession = Boolean(
    session?.isVerified && (await hasValidRecoverySession(session.userId)),
  );

  return (
    <section className="min-h-[calc(100vh-144px)] bg-[#F5F7FA] px-4 py-10 sm:px-5 lg:px-6">
      <ResetPasswordForm hasActiveSession={hasActiveRecoverySession} />
    </section>
  );
}
