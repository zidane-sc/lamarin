import { getGeminiKeyPoolFingerprints } from "@lamarin/ai";
import {
  type AdminAiUsageSummaryDto,
  DEFAULT_AI_FEATURE_CONFIGS,
  DEFAULT_EMBEDDING_MODEL,
  getAdminAiUsageSummary,
  listAiFeatureConfigs,
} from "@lamarin/db";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import {
  AdminAiUsageWorkspace,
  type AdminAiWorkspaceTab,
} from "@/components/admin/AdminAiUsageWorkspace";
import { toIsoTimestamp } from "@/lib/admin/types";
import { getAuthSessionContext } from "@/lib/auth";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "AI Control Center & Kuota — LamarIn",
  description:
    "Panel internal LamarIn untuk mengelola AI CV Review, AI Deep Review, AI Search Playground, Cache L2, log eksekusi AI, pool kunci Gemini, serta tarif dan konfigurasi fitur AI.",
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
      actionType: "cv_builder",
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

function parseAiWorkspaceTab(raw: string | string[] | undefined): AdminAiWorkspaceTab {
  const val = Array.isArray(raw) ? raw[0] : raw;
  switch (val) {
    case "cv-reviews":
    case "deep-reviews":
    case "search":
    case "logs":
    case "configs":
      return val;
    default:
      return "overview";
  }
}

export interface AdminAiUsagePageProps {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}

export default async function AdminAiUsagePage({ searchParams }: AdminAiUsagePageProps) {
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

  const resolvedParams = searchParams ? await searchParams : {};
  const initialTab = parseAiWorkspaceTab(resolvedParams.tab);
  const poolKeySha8s = getGeminiKeyPoolFingerprints();

  let initialSummary: AdminAiUsageSummaryDto = {
    ...EMPTY_AI_USAGE_SUMMARY,
    generatedAt: new Date().toISOString(),
    poolSize: poolKeySha8s.length,
  };
  let initialLoadError = false;
  let initialConfigs = [
    DEFAULT_AI_FEATURE_CONFIGS.cv_review,
    DEFAULT_AI_FEATURE_CONFIGS.cv_builder,
    DEFAULT_AI_FEATURE_CONFIGS.deep_match,
    DEFAULT_AI_FEATURE_CONFIGS.nl_search,
  ];
  let initialConfigsTableMissing = false;

  const [summaryRes, configsRes] = await Promise.allSettled([
    getAdminAiUsageSummary({ poolKeySha8s }),
    listAiFeatureConfigs(),
  ]);

  if (summaryRes.status === "fulfilled") {
    initialSummary = summaryRes.value;
  } else {
    initialLoadError = true;
  }

  if (configsRes.status === "fulfilled") {
    initialConfigs = configsRes.value.items;
    initialConfigsTableMissing = configsRes.value.tableMissing;
  }

  return (
    <AdminAiUsageWorkspace
      initialSummary={initialSummary}
      initialNowMs={Date.now()}
      initialLoadError={initialLoadError}
      initialConfigs={initialConfigs.map((cfg) => ({
        ...cfg,
        updatedAt: toIsoTimestamp(cfg.updatedAt),
      }))}
      initialConfigsTableMissing={initialConfigsTableMissing}
      initialTab={initialTab}
    />
  );
}
