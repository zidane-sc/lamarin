import {
  getActiveCvProfileForUser,
  getCreditBalanceForUser,
  getUserJobPreferences,
  listSavedApplicationsForUser,
} from "@lamarin/db";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import type { SavedBookmarkRef } from "@/components/catalog/JobBookmarkButton";
import { CvReviewStudio } from "@/components/cv/CvReviewStudio";
import { resolveAiFeatureConfig } from "@/lib/ai/runtime-config";
import { getAuthSessionContext } from "@/lib/auth";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "AI CV Review | LamarIn",
  description:
    "Unggah PDF CV untuk mendapatkan skor kesiapan kerja, ekstraksi profil terstruktur, saran perbaikan kalimat, dan 30 lowongan paling cocok.",
  robots: { index: false, follow: false },
};

export default async function VerifiedCvPage() {
  const session = await getAuthSessionContext();

  if (!session) {
    redirect("/login?next=/cv");
  }

  if (!session.isVerified) {
    redirect(`/verify-email?email=${encodeURIComponent(session.email)}`);
  }

  const [cv, savedApplicationsRes, userPrefs, initialCreditBalance, cvConfig] = await Promise.all([
    getActiveCvProfileForUser(session.userId),
    listSavedApplicationsForUser({ userId: session.userId, limit: 100 }).catch(() => null),
    getUserJobPreferences(session.userId).catch(() => null),
    getCreditBalanceForUser(session.userId, { assumeVerified: true }).catch(() => null),
    resolveAiFeatureConfig("cv_review"),
  ]);

  const initialSavedJobMap: Record<string, SavedBookmarkRef> = {};
  if (savedApplicationsRes) {
    for (const item of savedApplicationsRes.items) {
      initialSavedJobMap[item.jobId] = {
        id: item.id,
        status: item.status,
      };
    }
  }

  return (
    <main className="min-h-[calc(100vh-144px)] bg-[#F5F7FA]">
      <CvReviewStudio
        initialCv={cv}
        userEmail={session.email}
        initialSavedJobMap={initialSavedJobMap}
        preferredRoles={userPrefs?.preferredRoles ?? []}
        preferredSalaryMin={userPrefs?.preferredSalaryMin ?? null}
        initialCreditBalance={initialCreditBalance}
        cvReviewCost={cvConfig.creditCost}
        aiDisabledMessage={
          cvConfig.isEnabled
            ? null
            : (cvConfig.maintenanceMessage ??
              "Layanan AI CV Review sedang dalam pemeliharaan sementara.")
        }
      />
    </main>
  );
}
