import type { Session, User } from "@supabase/supabase-js";
import type { AuthSessionContext } from "@/lib/auth";

export interface RefreshAttemptRecord {
  fromSig: string;
  toSig: string;
}

export interface ReconcileAuthSessionParams {
  serverSession: AuthSessionContext | null;
  liveSession: AuthSessionContext | null;
  lastRefreshAttempt: RefreshAttemptRecord | null;
  checkRemoteVerification?: boolean;
  getSession: () => Promise<{ data: { session: Session | null } }>;
  getUser: () => Promise<{ data: { user: User | null }; error: unknown }>;
  onSessionChange: (nextSession: AuthSessionContext | null) => void;
  onRefresh: () => void;
  onRefreshAttempt: (record: RefreshAttemptRecord) => void;
}

export function isSupabaseUserBanned(user: Pick<User, "banned_until"> | null | undefined): boolean {
  const rawBannedUntil = user?.banned_until;
  if (typeof rawBannedUntil !== "string" || rawBannedUntil.trim().length === 0) {
    return false;
  }
  const bannedUntilMs = Date.parse(rawBannedUntil);
  return Number.isFinite(bannedUntilMs) && bannedUntilMs > Date.now();
}

export function getAuthSessionSignature(session: AuthSessionContext | null): string {
  if (!session) {
    return "guest";
  }
  return `${session.userId}:${session.isVerified ? "verified" : "unverified"}:${session.email}`;
}

export function getSupabaseUserSignature(
  user: Pick<User, "id" | "email" | "email_confirmed_at" | "banned_until"> | null | undefined,
): string {
  if (!user || isSupabaseUserBanned(user)) {
    return "guest";
  }
  return `${user.id}:${user.email_confirmed_at ? "verified" : "unverified"}:${user.email ?? ""}`;
}

export function buildClientAuthSessionContext(
  user: User,
  previousSession?: AuthSessionContext | null,
): AuthSessionContext | null {
  if (isSupabaseUserBanned(user)) {
    return null;
  }

  const metadata =
    user.user_metadata && typeof user.user_metadata === "object"
      ? (user.user_metadata as Record<string, unknown>)
      : null;

  const sameUser = previousSession?.userId === user.id;
  const rawMetadataName = metadata?.full_name ?? metadata?.name;
  const metadataFullName =
    typeof rawMetadataName === "string" && rawMetadataName.trim().length > 0
      ? rawMetadataName.trim()
      : null;
  const rawAvatarUrl = metadata?.avatar_url ?? metadata?.picture;

  return {
    userId: user.id,
    email: user.email ?? "",
    emailConfirmedAt: user.email_confirmed_at ?? null,
    isVerified: Boolean(user.email_confirmed_at),
    role: sameUser && previousSession ? previousSession.role : "user",
    fullName: sameUser && previousSession?.fullName ? previousSession.fullName : metadataFullName,
    avatarUrl:
      typeof rawAvatarUrl === "string" && rawAvatarUrl.trim().length > 0
        ? rawAvatarUrl.trim()
        : sameUser && previousSession
          ? previousSession.avatarUrl
          : null,
  };
}

export async function reconcileAuthSession({
  serverSession,
  liveSession,
  lastRefreshAttempt,
  checkRemoteVerification = false,
  getSession,
  getUser,
  onSessionChange,
  onRefresh,
  onRefreshAttempt,
}: ReconcileAuthSessionParams): Promise<void> {
  const serverSig = getAuthSessionSignature(serverSession);
  const liveSig = getAuthSessionSignature(liveSession);

  function triggerRefreshOnce(toSig: string) {
    if (
      lastRefreshAttempt &&
      lastRefreshAttempt.fromSig === serverSig &&
      lastRefreshAttempt.toSig === toSig
    ) {
      return;
    }
    onRefreshAttempt({ fromSig: serverSig, toSig });
    onRefresh();
  }

  let browserSession: Session | null = null;
  try {
    const res = await getSession();
    browserSession = res.data.session;
  } catch {
    return;
  }

  const browserUser = browserSession?.user ?? null;
  if (!browserUser) {
    if (liveSig !== "guest") {
      onSessionChange(null);
    }
    if (serverSig !== "guest") {
      triggerRefreshOnce("guest");
    }
    return;
  }

  const browserSig = getSupabaseUserSignature(browserUser);
  const needsRemoteVerificationCheck =
    checkRemoteVerification && serverSession !== null && !serverSession.isVerified;

  if (browserSig === serverSig && !needsRemoteVerificationCheck) {
    if (liveSig !== serverSig) {
      onSessionChange(serverSession);
    }
    return;
  }

  let verifiedUser: User | null = null;
  try {
    const { data, error } = await getUser();
    if (error || !data.user || isSupabaseUserBanned(data.user)) {
      if (liveSig !== "guest") {
        onSessionChange(null);
      }
      if (serverSig !== "guest") {
        triggerRefreshOnce("guest");
      }
      return;
    }
    verifiedUser = data.user;
  } catch {
    return;
  }

  const verifiedSig = getSupabaseUserSignature(verifiedUser);
  if (verifiedSig === serverSig) {
    if (liveSig !== serverSig) {
      onSessionChange(serverSession);
    }
    return;
  }

  const nextSession = buildClientAuthSessionContext(verifiedUser, serverSession);
  const nextSig = getAuthSessionSignature(nextSession);
  if (liveSig !== nextSig) {
    onSessionChange(nextSession);
  }
  triggerRefreshOnce(nextSig);
}
