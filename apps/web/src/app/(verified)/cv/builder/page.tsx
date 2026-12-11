import { buildInitialBuilderDoc } from "@lamarin/ai";
import { getActiveCvProfileForUser, getUserProfileSettings } from "@lamarin/db";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { CvBuilderWorkspace } from "@/components/cv/CvBuilderWorkspace";
import { getAuthSessionContext } from "@/lib/auth";
import {
  getCachedAiFeatureConfig,
  getCachedCreditBalanceForUser,
  getCachedUserJobPreferences,
} from "@/lib/server/request-cache";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "AI CV Builder ATS | LamarIn",
  description:
    "Susun CV ATS 1-kolom siap rekruter dari nol atau profil aktifmu. Edit manual, ganti 3 template ATS, dan unduh PDF asli secara gratis setelah penyusunan AI.",
  robots: { index: false, follow: false },
};

export interface VerifiedCvBuilderPageProps {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}

export default async function VerifiedCvBuilderPage({ searchParams }: VerifiedCvBuilderPageProps) {
  const session = await getAuthSessionContext();

  if (!session) {
    redirect("/login?next=%2Fcv%2Fbuilder");
  }

  if (!session.isVerified) {
    redirect(`/verify-email?email=${encodeURIComponent(session.email)}`);
  }

  const resolvedParams = searchParams ? await searchParams : {};
  const fromParam = Array.isArray(resolvedParams.from)
    ? resolvedParams.from[0]
    : resolvedParams.from;
  const preferFromActiveCv = fromParam === "active-cv";

  const [activeCv, profileSettings, userPrefs, initialCreditBalance, builderConfig] =
    await Promise.all([
      getActiveCvProfileForUser(session.userId).catch(() => null),
      getUserProfileSettings(session.userId).catch(() => null),
      getCachedUserJobPreferences(session.userId).catch(() => null),
      getCachedCreditBalanceForUser(session.userId).catch(() => null),
      getCachedAiFeatureConfig("cv_builder"),
    ]);

  const profileDefaults = {
    fullName: profileSettings?.fullName ?? session.fullName ?? null,
    email: profileSettings?.email ?? session.email ?? null,
    preferredCity: userPrefs?.preferredCity ?? profileSettings?.preferredCity ?? null,
    preferredRole: userPrefs?.preferredRoles?.[0] ?? profileSettings?.preferredRoles?.[0] ?? null,
  };

  const initialBuilderDoc = buildInitialBuilderDoc({
    activeCv,
    profileDefaults,
    preferFreshPrefillFromActiveCv: preferFromActiveCv,
  });

  const initialActiveBuilderCv = activeCv && activeCv.sourceType === "builder" ? activeCv : null;

  const activeSourceCvSummary = activeCv
    ? {
        id: activeCv.id,
        label: activeCv.label,
        sourceType: activeCv.sourceType,
        targetRole: activeCv.targetRole,
      }
    : null;

  const freshPrefillFromActiveCvDoc = activeCv
    ? buildInitialBuilderDoc({
        activeCv,
        profileDefaults,
        preferFreshPrefillFromActiveCv: true,
      })
    : null;

  return (
    <main className="min-h-[calc(100vh-144px)] bg-[#F5F7FA]">
      <CvBuilderWorkspace
        initialBuilderDoc={initialBuilderDoc}
        initialActiveBuilderCv={initialActiveBuilderCv}
        activeSourceCvSummary={activeSourceCvSummary}
        freshPrefillFromActiveCvDoc={freshPrefillFromActiveCvDoc}
        userEmail={session.email}
        initialCreditBalance={initialCreditBalance}
        cvBuilderCost={builderConfig.creditCost}
        aiDisabledMessage={
          builderConfig.isEnabled
            ? null
            : (builderConfig.maintenanceMessage ??
              "Layanan AI CV Builder sedang dalam pemeliharaan sementara.")
        }
        preferredRoles={userPrefs?.preferredRoles ?? profileSettings?.preferredRoles ?? []}
        preferFromActiveCvQuery={preferFromActiveCv}
      />
    </main>
  );
}
