import { eq } from "drizzle-orm";
import { db } from "../client";
import {
  PROFILE_AUTH_COLUMNS,
  PROFILE_SETTINGS_COLUMNS,
  USER_JOB_PREFERENCES_COLUMNS,
} from "../projections/index";
import {
  type CategoryCluster,
  type EmploymentType,
  type ExperienceLevel,
  type ProfileRole,
  profiles,
  type WorkMode,
} from "../schema/index";
import { isValidUuid } from "./jobs";

export const MAX_PREFERRED_ROLES = 5 as const;
export const MAX_PREFERRED_SALARY_IDR = 1_000_000_000 as const;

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

const VALID_EMPLOYMENT_TYPE_MAP: Readonly<Record<EmploymentType, true>> = {
  internship: true,
  full_time: true,
  part_time: true,
  contract: true,
  freelance: true,
};

const VALID_EXPERIENCE_LEVEL_MAP: Readonly<Record<Exclude<ExperienceLevel, "intern">, true>> = {
  fresh_grad: true,
  junior: true,
  mid: true,
  senior: true,
};

export interface UserProfileRoleRecord {
  id: string;
  role: ProfileRole;
  emailVerifiedAt: Date | null;
  bannedUntil?: Date | null;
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
  preferredRoles: string[];
  preferredEmploymentTypes: EmploymentType[];
  preferredExperienceLevels: ExperienceLevel[];
  preferredSalaryMin: number | null;
  preferSalaryDisclosed: boolean;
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
  preferredRoles?: readonly string[];
  preferredEmploymentTypes?: readonly EmploymentType[];
  preferredExperienceLevels?: readonly ExperienceLevel[];
  preferredSalaryMin?: number | null;
  preferSalaryDisclosed?: boolean;
}

function stripControlCharacters(value: string): string {
  let out = "";
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if ((code >= 0 && code <= 31) || code === 127) {
      continue;
    }
    out += value[i];
  }
  return out;
}

function normalizeOptionalText(value: string | null | undefined, maxLength: number): string | null {
  if (typeof value !== "string") {
    return null;
  }
  const trimmed = stripControlCharacters(value).trim().slice(0, maxLength);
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

function normalizePreferredRoles(roles: readonly string[] | null | undefined): string[] {
  if (!Array.isArray(roles)) {
    return [];
  }
  const seenLower = new Set<string>();
  const result: string[] = [];
  for (const rawRole of roles) {
    if (typeof rawRole !== "string") {
      continue;
    }
    const cleaned = stripControlCharacters(rawRole).replace(/\s+/g, " ").trim().slice(0, 60);
    if (cleaned.length < 2) {
      continue;
    }
    const lowerKey = cleaned.toLowerCase();
    if (seenLower.has(lowerKey)) {
      continue;
    }
    seenLower.add(lowerKey);
    result.push(cleaned);
    if (result.length >= MAX_PREFERRED_ROLES) {
      break;
    }
  }
  return result;
}

function normalizePreferredEmploymentTypes(
  types: readonly EmploymentType[] | null | undefined,
): EmploymentType[] {
  if (!Array.isArray(types)) {
    return [];
  }
  const seen = new Set<EmploymentType>();
  const result: EmploymentType[] = [];
  for (const item of types) {
    if (Object.hasOwn(VALID_EMPLOYMENT_TYPE_MAP, item) && !seen.has(item)) {
      seen.add(item);
      result.push(item);
    }
  }
  return result;
}

function normalizePreferredExperienceLevels(
  levels: readonly ExperienceLevel[] | null | undefined,
): ExperienceLevel[] {
  if (!Array.isArray(levels)) {
    return [];
  }
  const seen = new Set<ExperienceLevel>();
  const result: ExperienceLevel[] = [];
  for (const item of levels) {
    if (Object.hasOwn(VALID_EXPERIENCE_LEVEL_MAP, item) && !seen.has(item)) {
      seen.add(item);
      result.push(item);
    }
  }
  return result;
}

function normalizePreferredSalaryMin(value: number | null | undefined): number | null {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return null;
  }
  const truncated = Math.trunc(value);
  if (truncated <= 0) {
    return null;
  }
  return Math.min(MAX_PREFERRED_SALARY_IDR, truncated);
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
      bannedUntil: profiles.bannedUntil,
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
    preferredRoles: normalizePreferredRoles(row.preferredRoles),
    preferredEmploymentTypes: normalizePreferredEmploymentTypes(row.preferredEmploymentTypes),
    preferredExperienceLevels: normalizePreferredExperienceLevels(row.preferredExperienceLevels),
    preferredSalaryMin: normalizePreferredSalaryMin(row.preferredSalaryMin),
    preferSalaryDisclosed: Boolean(row.preferSalaryDisclosed),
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
    preferredRoles: normalizePreferredRoles(row.preferredRoles),
    preferredEmploymentTypes: normalizePreferredEmploymentTypes(row.preferredEmploymentTypes),
    preferredExperienceLevels: normalizePreferredExperienceLevels(row.preferredExperienceLevels),
    preferredSalaryMin: normalizePreferredSalaryMin(row.preferredSalaryMin),
    preferSalaryDisclosed: Boolean(row.preferSalaryDisclosed),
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
    preferredRoles?: string[];
    preferredEmploymentTypes?: EmploymentType[];
    preferredExperienceLevels?: ExperienceLevel[];
    preferredSalaryMin?: number | null;
    preferSalaryDisclosed?: boolean;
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
  if (input.preferredRoles !== undefined) {
    updates.preferredRoles = normalizePreferredRoles(input.preferredRoles);
  }
  if (input.preferredEmploymentTypes !== undefined) {
    updates.preferredEmploymentTypes = normalizePreferredEmploymentTypes(
      input.preferredEmploymentTypes,
    );
  }
  if (input.preferredExperienceLevels !== undefined) {
    updates.preferredExperienceLevels = normalizePreferredExperienceLevels(
      input.preferredExperienceLevels,
    );
  }
  if (input.preferredSalaryMin !== undefined) {
    updates.preferredSalaryMin = normalizePreferredSalaryMin(input.preferredSalaryMin);
  }
  if (input.preferSalaryDisclosed !== undefined) {
    updates.preferSalaryDisclosed = Boolean(input.preferSalaryDisclosed);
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
    preferredRoles: normalizePreferredRoles(row.preferredRoles),
    preferredEmploymentTypes: normalizePreferredEmploymentTypes(row.preferredEmploymentTypes),
    preferredExperienceLevels: normalizePreferredExperienceLevels(row.preferredExperienceLevels),
    preferredSalaryMin: normalizePreferredSalaryMin(row.preferredSalaryMin),
    preferSalaryDisclosed: Boolean(row.preferSalaryDisclosed),
  };
}
