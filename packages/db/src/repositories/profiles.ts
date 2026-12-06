import { eq } from "drizzle-orm";
import { db } from "../client";
import {
  PROFILE_AUTH_COLUMNS,
  PROFILE_SETTINGS_COLUMNS,
  USER_JOB_PREFERENCES_COLUMNS,
} from "../projections/index";
import { type CategoryCluster, type ProfileRole, profiles, type WorkMode } from "../schema/index";
import { isValidUuid } from "./jobs";

const VALID_CLUSTER_MAP: Readonly<Record<CategoryCluster, true>> = {
  "software-it": true,
  "data-analytics": true,
  "uiux-design": true,
  "digital-marketing": true,
  "product-ops": true,
  "finance-admin": true,
};

const VALID_WORK_MODE_MAP: Readonly<Record<WorkMode, true>> = {
  remote: true,
  hybrid: true,
  onsite: true,
};

export interface UserProfileRoleRecord {
  id: string;
  role: ProfileRole;
  emailVerifiedAt: Date | null;
  fullName?: string | null;
}

export interface UserProfileAuthRecord extends UserProfileRoleRecord {
  email: string;
  fullName: string | null;
  avatarUrl: string | null;
}

export interface UserJobPreferencesRecord {
  preferredCity: string | null;
  preferredWorkMode: WorkMode | null;
  preferredClusters: CategoryCluster[];
}

export interface UserProfileSettingsRecord extends UserProfileAuthRecord, UserJobPreferencesRecord {
  createdAt: Date;
  updatedAt: Date;
}

export interface UpdateUserProfileSettingsInput {
  userId: string;
  fullName?: string | null;
  preferredCity?: string | null;
  preferredWorkMode?: WorkMode | null;
  preferredClusters?: readonly CategoryCluster[];
}

function normalizeOptionalText(value: string | null | undefined, maxLength: number): string | null {
  if (typeof value !== "string") {
    return null;
  }
  const trimmed = value.trim().slice(0, maxLength);
  return trimmed.length > 0 ? trimmed : null;
}

function normalizePreferredClusters(
  clusters: readonly CategoryCluster[] | null | undefined,
): CategoryCluster[] {
  if (!Array.isArray(clusters)) {
    return [];
  }
  const seen = new Set<CategoryCluster>();
  const result: CategoryCluster[] = [];
  for (const cluster of clusters) {
    if (Object.hasOwn(VALID_CLUSTER_MAP, cluster) && !seen.has(cluster)) {
      seen.add(cluster);
      result.push(cluster);
    }
  }
  return result;
}

function normalizePreferredWorkMode(mode: WorkMode | null | undefined): WorkMode | null {
  if (mode === null || mode === undefined) {
    return null;
  }
  return Object.hasOwn(VALID_WORK_MODE_MAP, mode) ? mode : null;
}

export async function getUserProfileRole(userId: string): Promise<UserProfileRoleRecord | null> {
  if (!isValidUuid(userId)) {
    return null;
  }

  const rows = await db
    .select({
      id: profiles.id,
      role: profiles.role,
      emailVerifiedAt: profiles.emailVerifiedAt,
      fullName: profiles.fullName,
    })
    .from(profiles)
    .where(eq(profiles.id, userId.trim()))
    .limit(1);

  return rows[0] ?? null;
}

export async function getUserProfileAuth(userId: string): Promise<UserProfileAuthRecord | null> {
  if (!isValidUuid(userId)) {
    return null;
  }

  const rows = await db
    .select(PROFILE_AUTH_COLUMNS)
    .from(profiles)
    .where(eq(profiles.id, userId.trim()))
    .limit(1);

  return rows[0] ?? null;
}

export async function getUserJobPreferences(
  userId: string,
): Promise<UserJobPreferencesRecord | null> {
  if (!isValidUuid(userId)) {
    return null;
  }

  const rows = await db
    .select(USER_JOB_PREFERENCES_COLUMNS)
    .from(profiles)
    .where(eq(profiles.id, userId.trim()))
    .limit(1);

  const row = rows[0];
  if (!row) {
    return null;
  }

  return {
    preferredCity: normalizeOptionalText(row.preferredCity, 80),
    preferredWorkMode: normalizePreferredWorkMode(row.preferredWorkMode),
    preferredClusters: normalizePreferredClusters(row.preferredClusters),
  };
}

export async function getUserProfileSettings(
  userId: string,
): Promise<UserProfileSettingsRecord | null> {
  if (!isValidUuid(userId)) {
    return null;
  }

  const rows = await db
    .select(PROFILE_SETTINGS_COLUMNS)
    .from(profiles)
    .where(eq(profiles.id, userId.trim()))
    .limit(1);

  const row = rows[0];
  if (!row) {
    return null;
  }

  return {
    ...row,
    fullName: normalizeOptionalText(row.fullName, 120),
    preferredCity: normalizeOptionalText(row.preferredCity, 80),
    preferredWorkMode: normalizePreferredWorkMode(row.preferredWorkMode),
    preferredClusters: normalizePreferredClusters(row.preferredClusters),
  };
}

export async function updateUserProfileSettings(
  input: UpdateUserProfileSettingsInput,
): Promise<UserProfileSettingsRecord | null> {
  if (!isValidUuid(input.userId)) {
    return null;
  }

  const updates: {
    updatedAt: Date;
    fullName?: string | null;
    preferredCity?: string | null;
    preferredWorkMode?: WorkMode | null;
    preferredClusters?: CategoryCluster[];
  } = {
    updatedAt: new Date(),
  };

  if (input.fullName !== undefined) {
    updates.fullName = normalizeOptionalText(input.fullName, 120);
  }
  if (input.preferredCity !== undefined) {
    updates.preferredCity = normalizeOptionalText(input.preferredCity, 80);
  }
  if (input.preferredWorkMode !== undefined) {
    updates.preferredWorkMode = normalizePreferredWorkMode(input.preferredWorkMode);
  }
  if (input.preferredClusters !== undefined) {
    updates.preferredClusters = normalizePreferredClusters(input.preferredClusters);
  }

  const rows = await db
    .update(profiles)
    .set(updates)
    .where(eq(profiles.id, input.userId.trim()))
    .returning(PROFILE_SETTINGS_COLUMNS);

  const row = rows[0];
  if (!row) {
    return null;
  }

  return {
    ...row,
    fullName: normalizeOptionalText(row.fullName, 120),
    preferredCity: normalizeOptionalText(row.preferredCity, 80),
    preferredWorkMode: normalizePreferredWorkMode(row.preferredWorkMode),
    preferredClusters: normalizePreferredClusters(row.preferredClusters),
  };
}
