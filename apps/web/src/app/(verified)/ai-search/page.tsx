import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getAuthSessionContext } from "@/lib/auth";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Pencarian Pintar AI | LamarIn",
  robots: { index: false, follow: false },
};

export interface VerifiedAiSearchPageProps {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}

export default async function VerifiedAiSearchPage({ searchParams }: VerifiedAiSearchPageProps) {
  const resolvedParams = searchParams ? await searchParams : {};
  const rawQuery = Array.isArray(resolvedParams.q) ? resolvedParams.q[0] : resolvedParams.q;
  const initialQuery = typeof rawQuery === "string" ? rawQuery.trim().slice(0, 300) : "";

  const session = await getAuthSessionContext();
  const unifiedTarget =
    initialQuery.length > 0 ? `/jobs?tab=ai&q=${encodeURIComponent(initialQuery)}` : "/jobs?tab=ai";

  if (!session) {
    redirect(`/login?next=${encodeURIComponent(unifiedTarget)}`);
  }

  if (!session.isVerified) {
    redirect(`/verify-email?email=${encodeURIComponent(session.email)}`);
  }

  redirect(unifiedTarget);
}
