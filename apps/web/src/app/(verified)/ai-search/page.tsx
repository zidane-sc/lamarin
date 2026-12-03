import { AI_SEARCH_HOURLY_LIMIT, type AiQuotaStatus, getAiUsageQuotaStatus } from "@lamarin/db";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AiSearchWorkspace } from "@/components/search/AiSearchWorkspace";
import { getAuthSessionContext } from "@/lib/auth";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Pencarian Pintar AI | LamarIn",
  description:
    "Cari lowongan magang dan kerja pemula dengan kalimat sehari-hari yang otomatis mendeteksi filter dan mengurutkan peluang paling relevan.",
};

export interface VerifiedAiSearchPageProps {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}

export default async function VerifiedAiSearchPage({ searchParams }: VerifiedAiSearchPageProps) {
  const resolvedParams = searchParams ? await searchParams : {};
  const rawQuery = Array.isArray(resolvedParams.q) ? resolvedParams.q[0] : resolvedParams.q;
  const initialQuery = typeof rawQuery === "string" ? rawQuery.trim().slice(0, 300) : "";

  const session = await getAuthSessionContext();

  if (!session) {
    const nextPath =
      initialQuery.length > 0 ? `/ai-search?q=${encodeURIComponent(initialQuery)}` : "/ai-search";
    redirect(`/login?next=${encodeURIComponent(nextPath)}`);
  }

  if (!session.isVerified) {
    redirect(`/verify-email?email=${encodeURIComponent(session.email)}`);
  }

  let initialQuota: AiQuotaStatus;
  try {
    initialQuota = await getAiUsageQuotaStatus({
      userId: session.userId,
      actionType: "nl_search",
      limit: AI_SEARCH_HOURLY_LIMIT,
      windowSeconds: 3600,
    });
  } catch {
    initialQuota = {
      used: 0,
      limit: AI_SEARCH_HOURLY_LIMIT,
      remaining: AI_SEARCH_HOURLY_LIMIT,
      resetAt: new Date(Date.now() + 3600 * 1000).toISOString(),
    };
  }

  return (
    <AiSearchWorkspace
      initialQuota={initialQuota}
      initialQuery={initialQuery}
      initialNowMs={Date.now()}
    />
  );
}
