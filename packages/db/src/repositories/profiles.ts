import { eq } from "drizzle-orm";
import { db } from "../client";
import { PROFILE_AUTH_COLUMNS } from "../projections/index";
import { type ProfileRole, profiles } from "../schema/index";

export interface UserProfileRoleRecord {
  id: string;
  role: ProfileRole;
  emailVerifiedAt: Date | null;
}

export interface UserProfileAuthRecord extends UserProfileRoleRecord {
  email: string;
  fullName: string | null;
  avatarUrl: string | null;
}

export async function getUserProfileRole(userId: string): Promise<UserProfileRoleRecord | null> {
  if (!userId) {
    return null;
  }

  const rows = await db
    .select({
      id: profiles.id,
      role: profiles.role,
      emailVerifiedAt: profiles.emailVerifiedAt,
    })
    .from(profiles)
    .where(eq(profiles.id, userId))
    .limit(1);

  return rows[0] ?? null;
}

export async function getUserProfileAuth(userId: string): Promise<UserProfileAuthRecord | null> {
  if (!userId) {
    return null;
  }

  const rows = await db
    .select(PROFILE_AUTH_COLUMNS)
    .from(profiles)
    .where(eq(profiles.id, userId))
    .limit(1);

  return rows[0] ?? null;
}
