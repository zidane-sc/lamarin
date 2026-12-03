import { getActiveCvProfileForUser } from "@lamarin/db";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { CvReviewStudio } from "@/components/cv/CvReviewStudio";
import { getAuthSessionContext } from "@/lib/auth";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "AI CV Review | LamarIn",
  description:
    "Unggah PDF CV untuk mendapatkan skor kesiapan kerja, ekstraksi profil terstruktur, saran perbaikan kalimat, dan 30 lowongan paling cocok.",
};

export default async function VerifiedCvPage() {
  const session = await getAuthSessionContext();

  if (!session) {
    redirect("/login?next=/cv");
  }

  if (!session.isVerified) {
    redirect(`/verify-email?email=${encodeURIComponent(session.email)}`);
  }

  const cv = await getActiveCvProfileForUser(session.userId);

  return (
    <main className="min-h-[calc(100vh-144px)] bg-[#F5F7FA]">
      <CvReviewStudio initialCv={cv} userEmail={session.email} />
    </main>
  );
}
