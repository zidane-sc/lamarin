import type { Metadata } from "next";
import { redirect } from "next/navigation";
import {
  type EmailChangeQueryStatus,
  type ProfileTab,
  ProfileWorkspace,
} from "@/components/profile/ProfileWorkspace";
import { resolveEffectiveAiCreditCosts } from "@/lib/ai/runtime-config";
import { getAuthSessionContext } from "@/lib/auth";
import { getProfileOverviewForSession } from "@/lib/profile/overview";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Profil & Pengaturan Akun | LamarIn",
  description:
    "Kelola informasi profil, alamat email, kata sandi, preferensi lowongan kerja, dan privasi data CV pada akun LamarIn kamu.",
  robots: { index: false, follow: false },
};

function parseProfileTab(rawTab: string | string[] | undefined): ProfileTab {
  const value = Array.isArray(rawTab) ? rawTab[0] : rawTab;
  if (value === "preferensi" || value === "keamanan" || value === "privasi") {
    return value;
  }
  return "profil";
}

function parseEmailChangeStatus(rawStatus: string | string[] | undefined): EmailChangeQueryStatus {
  const value = Array.isArray(rawStatus) ? rawStatus[0] : rawStatus;
  if (value === "step1" || value === "updated" || value === "error") {
    return value;
  }
  return null;
}

export interface VerifiedProfilePageProps {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}

export default async function VerifiedProfilePage({ searchParams }: VerifiedProfilePageProps) {
  const session = await getAuthSessionContext();

  if (!session) {
    redirect("/login?next=%2Fprofile");
  }

  if (!session.isVerified) {
    redirect(`/verify-email?email=${encodeURIComponent(session.email)}`);
  }

  const resolvedParams = searchParams ? await searchParams : {};
  const initialTab = parseProfileTab(resolvedParams.tab);
  const initialEmailChangeStatus = parseEmailChangeStatus(resolvedParams.email_change);

  const [overview, costs] = await Promise.all([
    getProfileOverviewForSession(session),
    resolveEffectiveAiCreditCosts(),
  ]);

  return (
    <ProfileWorkspace
      initialOverview={overview}
      initialTab={initialTab}
      initialEmailChangeStatus={initialEmailChangeStatus}
      costs={costs}
    />
  );
}
