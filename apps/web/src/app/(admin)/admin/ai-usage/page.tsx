import { getGeminiKeyPoolFingerprints } from "@lamarin/ai";
import {
  type AdminAiUsageSummaryDto,
  DEFAULT_EMBEDDING_MODEL,
  getAdminAiUsageSummary,
} from "@lamarin/db";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AdminAiUsageWorkspace } from "@/components/admin/AdminAiUsageWorkspace";
import { getAuthSessionContext } from "@/lib/auth";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Monitoring AI & Kuota — LamarIn",
  description:
    "Panel internal LamarIn untuk memantau penggunaan AI, efektivitas cache query embedding L2, latensi p50/p95, dan kesehatan pool kunci Gemini.",
  robots: {
    index: false,
    follow: false,
  },
};

const EMPTY_AI_USAGE_SUMMARY: AdminAiUsageSummaryDto = {
  generatedAt: new Date(0).toISOString(),
  poolSize: 0,
  vectorIndex: {
    activeJobs: 0,
    vectorReadyJobs: 0,
    embeddingModel: DEFAULT_EMBEDDING_MODEL,
  },
  queryCache: {
    activeEntries: 0,
    expiredEntries: 0,
    totalHits: 0,
    activeLast24h: 0,
    uncachedNlSearch24h: 0,
    uncachedNlSearch7d: 0,
    l2SharePercent: 0,
  },
  actions: [
    {
      actionType: "nl_search",
      total24h: 0,
      success24h: 0,
      fallback24h: 0,
      rateLimited24h: 0,
      error24h: 0,
      fallbackOrErrorRate24h: 0,
      p50LatencyMs24h: null,
      p95LatencyMs24h: null,
      total7d: 0,
      success7d: 0,
      fallback7d: 0,
      rateLimited7d: 0,
      error7d: 0,
      fallbackOrErrorRate7d: 0,
      p50LatencyMs7d: null,
      p95LatencyMs7d: null,
    },
    {
      actionType: "cv_review",
      total24h: 0,
      success24h: 0,
      fallback24h: 0,
      rateLimited24h: 0,
      error24h: 0,
      fallbackOrErrorRate24h: 0,
      p50LatencyMs24h: null,
      p95LatencyMs24h: null,
      total7d: 0,
      success7d: 0,
      fallback7d: 0,
      rateLimited7d: 0,
      error7d: 0,
      fallbackOrErrorRate7d: 0,
      p50LatencyMs7d: null,
      p95LatencyMs7d: null,
    },
    {
      actionType: "deep_match",
      total24h: 0,
      success24h: 0,
      fallback24h: 0,
      rateLimited24h: 0,
      error24h: 0,
      fallbackOrErrorRate24h: 0,
      p50LatencyMs24h: null,
      p95LatencyMs24h: null,
      total7d: 0,
      success7d: 0,
      fallback7d: 0,
      rateLimited7d: 0,
      error7d: 0,
      fallbackOrErrorRate7d: 0,
      p50LatencyMs7d: null,
      p95LatencyMs7d: null,
    },
  ],
  topFailureReasons7d: [],
  keyPool: [],
  recentKeyIssues: [],
};

export default async function AdminAiUsagePage() {
  const session = await getAuthSessionContext();

  if (!session) {
    redirect("/login?next=/admin/ai-usage");
  }

  if (!session.isVerified) {
    redirect("/verify-email");
  }

  if (session.role !== "admin") {
    redirect("/");
  }

  const poolKeySha8s = getGeminiKeyPoolFingerprints();
  let initialSummary: AdminAiUsageSummaryDto = {
    ...EMPTY_AI_USAGE_SUMMARY,
    generatedAt: new Date().toISOString(),
    poolSize: poolKeySha8s.length,
  };
  let initialLoadError = false;

  try {
    initialSummary = await getAdminAiUsageSummary({ poolKeySha8s });
  } catch {
    initialLoadError = true;
  }

  return (
    <AdminAiUsageWorkspace
      initialSummary={initialSummary}
      initialNowMs={Date.now()}
      initialLoadError={initialLoadError}
    />
  );
}
