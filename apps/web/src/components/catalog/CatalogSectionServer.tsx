import {
  type CatalogFacetsDto,
  getActiveCvRefForUser,
  getSavedApplicationsByJobIds,
  getUserJobPreferences,
  listActiveJobs,
} from "@lamarin/db";
import { getAuthSessionContext } from "@/lib/auth";
import {
  getCachedCatalogFacets,
  parseCatalogSearchParams,
  searchParamsRecordToUrlParams,
} from "@/lib/catalog/query";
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
  sourcePortals: {
    glints: 0,
    karirhub: 0,
    techinasia: 0,
    kalibrr: 0,
    dealls: 0,
    remotive: 0,
  },
  withSalaryCount: 0,
  topCities: [],
};

export interface CatalogSectionServerProps {
  searchParamsPromise?: Promise<Record<string, string | string[] | undefined>>;
}

export async function CatalogSectionServer({ searchParamsPromise }: CatalogSectionServerProps) {
  const resolvedParams = searchParamsPromise ? await searchParamsPromise : {};
  const urlParams = searchParamsRecordToUrlParams(resolvedParams);
  const parsedQuery = parseCatalogSearchParams(urlParams, { strict: false });

  const session = await getAuthSessionContext().catch(() => null);
  const [activeCvRef, userJobPreferences] = session?.isVerified
    ? await Promise.all([
        getActiveCvRefForUser(session.userId).catch(() => null),
        getUserJobPreferences(session.userId).catch(() => null),
      ])
    : [null, null];
  const activeCvId = activeCvRef?.id ?? null;

  const [jobsResult, facetsResult] = await Promise.allSettled([
    listActiveJobs({
      q: parsedQuery.q,
      cluster: parsedQuery.cluster,
      employmentTypes: parsedQuery.employmentTypes,
      experienceLevels: parsedQuery.experienceLevels,
      workModes: parsedQuery.workModes,
      sourcePortals: parsedQuery.sourcePortals,
      city: parsedQuery.city,
      featuredOnly: parsedQuery.featuredOnly,
      hasSalaryOnly: parsedQuery.hasSalaryOnly,
      postedWithinDays: parsedQuery.postedWithinDays,
      sort: parsedQuery.sort,
      limit: parsedQuery.limit,
      diversifyCompanies: true,
      activeCvId,
      activeCvUserId: activeCvId && session?.isVerified ? session.userId : null,
    }),
    getCachedCatalogFacets(),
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
      initialQuery={parsedQuery}
      isAuthenticated={Boolean(session)}
      isVerifiedUser={Boolean(session?.isVerified)}
      initialPersonalized={Boolean(activeCvId)}
      userJobPreferences={userJobPreferences}
      initialSavedJobMap={initialSavedJobMap}
      initialLoadError={initialLoadError}
      initialNowMs={Date.now()}
    />
  );
}
