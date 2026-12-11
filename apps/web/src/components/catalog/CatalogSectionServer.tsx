import {
  type ActiveUnlockedCvRef,
  AI_SEARCH_HOURLY_LIMIT,
  type AiQuotaStatus,
  type CatalogFacetsDto,
  getAiUsageQuotaStatus,
  getSavedApplicationsByJobIds,
  listActiveJobs,
  type UserJobPreferencesRecord,
} from "@lamarin/db";
import type { JobsSearchTab } from "@/components/catalog/SearchCapsule";
import { getAuthSessionContext } from "@/lib/auth";
import {
  buildPreferenceCatalogQuery,
  type CatalogPortalKey,
  PORTAL_KEYS,
} from "@/lib/catalog/format";
import {
  getCachedCatalogFacets,
  getCachedPublicCatalogJobs,
  hasExplicitCatalogFilterParams,
  parseCatalogSearchParams,
  searchParamsRecordToUrlParams,
} from "@/lib/catalog/query";
import {
  getCachedActiveCvRefForUser,
  getCachedAiFeatureConfig,
  getCachedCreditBalanceForUser,
  getCachedUserJobPreferences,
} from "@/lib/server/request-cache";
import { CatalogExplorer } from "./CatalogExplorer";

const EMPTY_FACETS: CatalogFacetsDto = {
  totalActive: 0,
  clusters: {
    "software-it": 0,
    "data-analytics": 0,
    "uiux-design": 0,
    "digital-marketing": 0,
    "product-ops": 0,
    "finance-admin": 0,
  },
  employmentTypes: {
    internship: 0,
    full_time: 0,
    part_time: 0,
    contract: 0,
    freelance: 0,
  },
  experienceLevels: {
    intern: 0,
    fresh_grad: 0,
    junior: 0,
    mid: 0,
    senior: 0,
  },
  workModes: {
    remote: 0,
    hybrid: 0,
    onsite: 0,
  },
  sourcePortals: Object.fromEntries(PORTAL_KEYS.map((key) => [key, 0])) as Record<
    CatalogPortalKey,
    number
  >,
  withSalaryCount: 0,
  topCities: [],
};

export interface CatalogSectionServerProps {
  searchParamsPromise?: Promise<Record<string, string | string[] | undefined>>;
}

export async function CatalogSectionServer({ searchParamsPromise }: CatalogSectionServerProps) {
  const resolvedParams = searchParamsPromise ? await searchParamsPromise : {};
  const urlParams = searchParamsRecordToUrlParams(resolvedParams);
  const rawTab = (urlParams.get("tab") ?? "").trim().toLowerCase();
  const initialSearchTab: JobsSearchTab = rawTab === "ai" ? "ai" : "catalog";
  const initialAiQuery =
    initialSearchTab === "ai" ? (urlParams.get("q") ?? "").trim().slice(0, 300) : "";
  const initialPrefsExplicitlyOff = (urlParams.get("prefs") ?? "").trim().toLowerCase() === "off";

  const catalogUrlParams = new URLSearchParams(urlParams);
  catalogUrlParams.delete("tab");
  catalogUrlParams.delete("prefs");
  if (initialSearchTab === "ai") {
    catalogUrlParams.delete("q");
  }
  const hasExplicitUrlFilters = hasExplicitCatalogFilterParams(catalogUrlParams);
  const parsedQuery = parseCatalogSearchParams(catalogUrlParams, { strict: false });

  const session = await getAuthSessionContext().catch(() => null);
  const [activeCvRef, userJobPreferences, initialAiQuota, initialCreditBalance]: [
    ActiveUnlockedCvRef | null,
    UserJobPreferencesRecord | null,
    AiQuotaStatus | null,
    number | null,
  ] = session?.isVerified
    ? await Promise.all([
        getCachedActiveCvRefForUser(session.userId).catch(() => null),
        getCachedUserJobPreferences(session.userId).catch(() => null),
        getAiUsageQuotaStatus({
          userId: session.userId,
          actionType: "nl_search",
          limit: AI_SEARCH_HOURLY_LIMIT,
          windowSeconds: 3600,
        }).catch(() => ({
          used: 0,
          limit: AI_SEARCH_HOURLY_LIMIT,
          remaining: AI_SEARCH_HOURLY_LIMIT,
          resetAt: new Date(Date.now() + 3600 * 1000).toISOString(),
        })),
        getCachedCreditBalanceForUser(session.userId).catch(() => null),
      ])
    : [null, null, null, null];
  const activeCvId = activeCvRef?.id ?? null;

  let effectiveQuery = parsedQuery;
  if (
    session?.isVerified &&
    userJobPreferences &&
    !initialPrefsExplicitlyOff &&
    !hasExplicitUrlFilters
  ) {
    const resolvedPrefs = buildPreferenceCatalogQuery(userJobPreferences, parsedQuery.sort);
    if (resolvedPrefs.hasActionablePrefs) {
      effectiveQuery = {
        ...resolvedPrefs.query,
        cursor: parsedQuery.cursor,
        limit: parsedQuery.limit,
      };
    }
  }

  const jobsQueryInput = {
    q: effectiveQuery.q,
    roles: effectiveQuery.roles,
    cluster: effectiveQuery.cluster,
    employmentTypes: effectiveQuery.employmentTypes,
    experienceLevels: effectiveQuery.experienceLevels,
    workModes: effectiveQuery.workModes,
    sourcePortals: effectiveQuery.sourcePortals,
    city: effectiveQuery.city,
    featuredOnly: effectiveQuery.featuredOnly,
    hasSalaryOnly: effectiveQuery.hasSalaryOnly,
    postedWithinDays: effectiveQuery.postedWithinDays,
    sort: effectiveQuery.sort,
    limit: effectiveQuery.limit,
    diversifyCompanies: true,
    activeCvId,
    activeCvUserId: activeCvId && session?.isVerified ? session.userId : null,
  };

  const [jobsResult, facetsResult, nlSearchConfig] = await Promise.allSettled([
    session?.isVerified
      ? listActiveJobs(jobsQueryInput)
      : getCachedPublicCatalogJobs(jobsQueryInput),
    getCachedCatalogFacets(),
    getCachedAiFeatureConfig("nl_search"),
  ]);

  const initialJobs = jobsResult.status === "fulfilled" ? jobsResult.value.items : [];
  const initialNextCursor = jobsResult.status === "fulfilled" ? jobsResult.value.nextCursor : null;
  const initialHasNextPage =
    jobsResult.status === "fulfilled" ? jobsResult.value.hasNextPage : false;
  const initialLoadError =
    jobsResult.status === "rejected"
      ? "Gagal memuat katalog lowongan saat ini. Silakan tekan Coba Lagi beberapa saat lagi."
      : null;

  const facets = facetsResult.status === "fulfilled" ? facetsResult.value : EMPTY_FACETS;
  const resolvedNlConfig = nlSearchConfig.status === "fulfilled" ? nlSearchConfig.value : null;

  const initialSavedJobMap =
    session?.isVerified && initialJobs.length > 0
      ? await getSavedApplicationsByJobIds(
          session.userId,
          initialJobs.map((job) => job.id),
        ).catch(() => ({}))
      : {};

  return (
    <CatalogExplorer
      initialJobs={initialJobs}
      initialNextCursor={initialNextCursor}
      initialHasNextPage={initialHasNextPage}
      facets={facets}
      initialQuery={effectiveQuery}
      initialPrefsExplicitlyOff={initialPrefsExplicitlyOff}
      initialSearchTab={initialSearchTab}
      initialAiQuery={initialAiQuery}
      initialAiQuota={initialAiQuota}
      initialCreditBalance={initialCreditBalance}
      nlSearchCost={resolvedNlConfig?.creditCost}
      aiDisabledMessage={
        resolvedNlConfig && !resolvedNlConfig.isEnabled
          ? (resolvedNlConfig.maintenanceMessage ??
            "Layanan Pencarian Pintar AI sedang dalam pemeliharaan sementara.")
          : null
      }
      isAuthenticated={Boolean(session)}
      isVerifiedUser={Boolean(session?.isVerified)}
      userEmail={session?.email ?? null}
      initialPersonalized={Boolean(activeCvId)}
      userJobPreferences={userJobPreferences}
      initialSavedJobMap={initialSavedJobMap}
      initialLoadError={initialLoadError}
      initialNowMs={Date.now()}
    />
  );
}
