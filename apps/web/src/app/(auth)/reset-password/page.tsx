import type { Metadata } from "next";
import { ResetPasswordForm } from "@/components/auth/ResetPasswordForm";
import { getAuthSessionContext } from "@/lib/auth";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Buat Kata Sandi Baru | LamarIn",
  description: "Atur kata sandi baru untuk mengamankan akun LamarIn kamu.",
};

export default async function ResetPasswordPage() {
  const session = await getAuthSessionContext();

  return (
    <section className="min-h-[calc(100vh-144px)] bg-[#F5F7FA] px-4 py-10 sm:px-6 lg:px-[52px]">
      <ResetPasswordForm hasActiveSession={Boolean(session)} />
    </section>
  );
}
