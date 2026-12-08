import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { ForgotPasswordForm } from "@/components/auth/ForgotPasswordForm";
import { getAuthSessionContext } from "@/lib/auth";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Lupa Kata Sandi | LamarIn",
  description: "Kirim tautan aman untuk mengatur ulang kata sandi akun LamarIn kamu.",
  robots: { index: false, follow: false },
};

export default async function ForgotPasswordPage() {
  const session = await getAuthSessionContext();

  if (session?.isVerified) {
    redirect("/cv");
  }

  return (
    <section className="min-h-[calc(100vh-144px)] bg-[#F5F7FA] px-4 py-10 sm:px-5 lg:px-6">
      <ForgotPasswordForm />
    </section>
  );
}
