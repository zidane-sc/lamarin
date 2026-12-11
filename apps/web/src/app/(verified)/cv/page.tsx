import {
  getActiveCvProfileForUser,
  listSavedApplicationsForUser,
  listSavedMatchesForCv,
} from "@lamarin/db";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import type { SavedBookmarkRef } from "@/components/catalog/JobBookmarkButton";
import { CvReviewStudio } from "@/components/cv/CvReviewStudio";
import { getAuthSessionContext } from "@/lib/auth";
import {
  getCachedAiFeatureConfig,
  getCachedCreditBalanceForUser,
  getCachedUserJobPreferences,
} from "@/lib/server/request-cache";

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

  const [cv, savedApplicationsRes, userPrefs, initialCreditBalance, cvConfig, cvBuilderConfig] =
    await Promise.all([
      getActiveCvProfileForUser(session.userId),
      listSavedApplicationsForUser({ userId: session.userId, limit: 100 }).catch(() => null),
      getCachedUserJobPreferences(session.userId).catch(() => null),
      getCachedCreditBalanceForUser(session.userId).catch(() => null),
      getCachedAiFeatureConfig("cv_review"),
      getCachedAiFeatureConfig("cv_builder"),
    ]);

  const initialMatches = cv
    ? await listSavedMatchesForCv({ userId: session.userId, cvId: cv.id, limit: 30 }).catch(
        () => [],
      )
    : [];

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
        initialMatches={initialMatches}
        userEmail={session.email}
        initialSavedJobMap={initialSavedJobMap}
        preferredRoles={userPrefs?.preferredRoles ?? []}
        preferredSalaryMin={userPrefs?.preferredSalaryMin ?? null}
        initialCreditBalance={initialCreditBalance}
        cvReviewCost={cvConfig.creditCost}
        cvBuilderCost={cvBuilderConfig.creditCost}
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
