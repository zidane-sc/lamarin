import type {
  CategoryCluster,
  CvParsedProfile,
  UserJobPreferencesRecord,
  WorkMode,
} from "@lamarin/db";

export interface ResolvedMatchPreferences {
  city: string | null;
  preferredWorkMode: WorkMode | null;
  clusters: CategoryCluster[];
}

export function resolveMatchPreferences(
  parsedProfile: Pick<CvParsedProfile, "preferred_city" | "identity" | "inferred_clusters">,
  userPrefs: UserJobPreferencesRecord | null | undefined,
): ResolvedMatchPreferences {
  const prefCity = userPrefs?.preferredCity?.trim() || null;
  const cvCity =
    parsedProfile.preferred_city?.trim() || parsedProfile.identity?.location?.trim() || null;

  const prefClusters = userPrefs?.preferredClusters ?? [];
  const cvClusters = parsedProfile.inferred_clusters ?? [];

  return {
    city: prefCity ?? cvCity,
    preferredWorkMode: userPrefs?.preferredWorkMode ?? null,
    clusters: prefClusters.length > 0 ? prefClusters : cvClusters,
  };
}
