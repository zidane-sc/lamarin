import "server-only";

import {
  AI_SEARCH_HOURLY_LIMIT,
  type AiQuotaStatus,
  type CategoryCluster,
  type EmploymentType,
  type ExperienceLevel,
  getActiveCvProfileForUser,
  getAiUsageQuotaStatus,
  getCreditBalanceForUser,
  getUserProfileSettings,
  listUserCvStoragePaths,
  type ProfileRole,
  type WorkMode,
} from "@lamarin/db";
import type { AuthSessionContext } from "@/lib/auth";
import { createServerSupabaseClient, hasSupabasePublicEnv } from "@/lib/supabase/server";

export const CV_REVIEW_DAILY_LIMIT = 10 as const;
export const DEEP_MATCH_DAILY_LIMIT = 5 as const;
const DAILY_WINDOW_SECONDS = 86_400 as const;
const HOURLY_WINDOW_SECONDS = 3_600 as const;

export interface ProfileSettingsClientDto {
  id: string;
  email: string;
  fullName: string | null;
  avatarUrl: string | null;
  emailVerifiedAt: string | null;
  role: ProfileRole;
  preferredCity: string | null;
  preferredWorkMode: WorkMode | null;
  preferredClusters: CategoryCluster[];
  preferredRoles: string[];
  preferredEmploymentTypes: EmploymentType[];
  preferredExperienceLevels: ExperienceLevel[];
  preferredSalaryMin: number | null;
  preferSalaryDisclosed: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ProfileAuthProviderInfoDto {
  providers: string[];
  hasPasswordProvider: boolean;
  pendingEmail?: string | null;
}

export interface ProfileActiveCvSummaryDto {
  id: string;
  label: string;
  fileName: string | null;
  targetRole: string | null;
  overallScore: number;
  readinessLabel: string;
  isShareUnlocked: boolean;
  updatedAt: string;
}

export interface ProfileAiQuotasDto {
  cvReview: AiQuotaStatus;
  deepMatch: AiQuotaStatus;
  nlSearch: AiQuotaStatus;
}

export interface ProfileOverviewDto {
  profile: ProfileSettingsClientDto;
  auth: ProfileAuthProviderInfoDto;
  activeCvSummary: ProfileActiveCvSummaryDto | null;
  storedCvFileCount: number;
  creditBalance: number;
  quotas: ProfileAiQuotasDto;
}

interface SupabaseLikeUser {
  new_email?: string | null;
  identities?: Array<{ provider?: string | null } | null> | null;
  app_metadata?: {
    provider?: unknown;
    providers?: unknown;
  } | null;
}

export function extractAuthProviderInfo(
  user: SupabaseLikeUser | null | undefined,
): ProfileAuthProviderInfoDto {
  if (!user) {
    return { providers: [], hasPasswordProvider: false, pendingEmail: null };
  }

  const seen = new Set<string>();
  const providers: string[] = [];

  const pushProvider = (raw: unknown) => {
    if (typeof raw !== "string") {
      return;
    }
    const normalized = raw.trim().toLowerCase();
    if (normalized.length > 0 && !seen.has(normalized)) {
      seen.add(normalized);
      providers.push(normalized);
    }
  };

  if (Array.isArray(user.identities)) {
    for (const identity of user.identities) {
      pushProvider(identity?.provider);
    }
  }

  if (Array.isArray(user.app_metadata?.providers)) {
    for (const provider of user.app_metadata.providers) {
      pushProvider(provider);
    }
  }

  pushProvider(user.app_metadata?.provider);

  const pendingEmail =
    typeof user.new_email === "string" && user.new_email.trim().length > 0
      ? user.new_email.trim().toLowerCase()
      : null;

  return {
    providers,
    hasPasswordProvider: seen.has("email"),
    pendingEmail,
  };
}

function buildFallbackQuota(limit: number, windowSeconds: number): AiQuotaStatus {
  return {
    used: 0,
    limit,
    remaining: limit,
    resetAt: new Date(Date.now() + windowSeconds * 1000).toISOString(),
  };
}

export async function getProfileOverviewForSession(
  session: AuthSessionContext,
): Promise<ProfileOverviewDto> {
  const userId = session.userId;

  const [
    profileRecord,
    activeCv,
    storagePaths,
    cvQuota,
    deepQuota,
    searchQuota,
    creditBalance,
    providerInfo,
  ] = await Promise.all([
    getUserProfileSettings(userId).catch(() => null),
    getActiveCvProfileForUser(userId).catch(() => null),
    listUserCvStoragePaths(userId).catch(() => []),
    getAiUsageQuotaStatus({
      userId,
      actionType: "cv_review",
      limit: CV_REVIEW_DAILY_LIMIT,
      windowSeconds: DAILY_WINDOW_SECONDS,
    }).catch(() => buildFallbackQuota(CV_REVIEW_DAILY_LIMIT, DAILY_WINDOW_SECONDS)),
    getAiUsageQuotaStatus({
      userId,
      actionType: "deep_match",
      limit: DEEP_MATCH_DAILY_LIMIT,
      windowSeconds: DAILY_WINDOW_SECONDS,
    }).catch(() => buildFallbackQuota(DEEP_MATCH_DAILY_LIMIT, DAILY_WINDOW_SECONDS)),
    getAiUsageQuotaStatus({
      userId,
      actionType: "nl_search",
      limit: AI_SEARCH_HOURLY_LIMIT,
      windowSeconds: HOURLY_WINDOW_SECONDS,
    }).catch(() => buildFallbackQuota(AI_SEARCH_HOURLY_LIMIT, HOURLY_WINDOW_SECONDS)),
    typeof getCreditBalanceForUser === "function"
      ? getCreditBalanceForUser(userId, { assumeVerified: true }).catch(() => 0)
      : Promise.resolve(0),
    (async () => {
      if (!hasSupabasePublicEnv()) {
        return { providers: [], hasPasswordProvider: false, pendingEmail: null };
      }
      try {
        const supabase = await createServerSupabaseClient();
        const { data } = await supabase.auth.getUser();
        return extractAuthProviderInfo(data.user);
      } catch {
        return { providers: [], hasPasswordProvider: false, pendingEmail: null };
      }
    })(),
  ]);

  const nowIso = new Date().toISOString();

  const profile: ProfileSettingsClientDto = profileRecord
    ? {
        id: profileRecord.id,
        email: session.email || profileRecord.email,
        fullName: profileRecord.fullName,
        avatarUrl: profileRecord.avatarUrl ?? session.avatarUrl,
        emailVerifiedAt: profileRecord.emailVerifiedAt
          ? profileRecord.emailVerifiedAt.toISOString()
          : session.emailConfirmedAt,
        role: profileRecord.role,
        preferredCity: profileRecord.preferredCity,
        preferredWorkMode: profileRecord.preferredWorkMode,
        preferredClusters: profileRecord.preferredClusters,
        preferredRoles: profileRecord.preferredRoles,
        preferredEmploymentTypes: profileRecord.preferredEmploymentTypes,
        preferredExperienceLevels: profileRecord.preferredExperienceLevels,
        preferredSalaryMin: profileRecord.preferredSalaryMin,
        preferSalaryDisclosed: profileRecord.preferSalaryDisclosed,
        createdAt: profileRecord.createdAt.toISOString(),
        updatedAt: profileRecord.updatedAt.toISOString(),
      }
    : {
        id: session.userId,
        email: session.email,
        fullName: session.fullName,
        avatarUrl: session.avatarUrl,
        emailVerifiedAt: session.emailConfirmedAt,
        role: session.role,
        preferredCity: null,
        preferredWorkMode: null,
        preferredClusters: [],
        preferredRoles: [],
        preferredEmploymentTypes: [],
        preferredExperienceLevels: [],
        preferredSalaryMin: null,
        preferSalaryDisclosed: false,
        createdAt: nowIso,
        updatedAt: nowIso,
      };

  const activeCvSummary: ProfileActiveCvSummaryDto | null = activeCv
    ? {
        id: activeCv.id,
        label: activeCv.label,
        fileName: activeCv.fileName,
        targetRole: activeCv.targetRole,
        overallScore: Math.round(activeCv.overallScore),
        readinessLabel: activeCv.readinessLabel,
        isShareUnlocked: activeCv.isShareUnlocked,
        updatedAt: activeCv.updatedAt.toISOString(),
      }
    : null;

  return {
    profile,
    auth: providerInfo,
    activeCvSummary,
    storedCvFileCount: storagePaths.length,
    creditBalance,
    quotas: {
      cvReview: cvQuota,
      deepMatch: deepQuota,
      nlSearch: searchQuota,
    },
  };
}
