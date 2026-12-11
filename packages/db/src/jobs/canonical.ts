import { createHash } from "node:crypto";
import type { WorkMode } from "../schema/index";

export interface JobPortalLink {
  portal: string;
  url: string;
  lastSeenAt: string;
  postedAt?: string | null;
}

const DIRECT_ADMIN_PORTALS = new Set(["manual", "partner"]);

export function normalizeJobTitleForCanonical(title: string): string {
  return title.trim().toLowerCase().replace(/\s+/g, " ");
}

export function normalizeCompanyNameForCanonical(companyName: string): string {
  const rawLower = companyName.trim().toLowerCase().replace(/\s+/g, " ");
  if (!rawLower) {
    return "";
  }
  const cleaned = rawLower.replace(/[.,]+/g, " ").replace(/\s+/g, " ").trim();
  const stripped = cleaned
    .replace(/^(?:pt|cv|ud|yayasan|koperasi)\s+/i, "")
    .replace(/\s+tbk$/i, "")
    .replace(/\s+/g, " ")
    .trim();
  return stripped || rawLower;
}

export function normalizeLocationBucketForCanonical(
  city: string | null | undefined,
  workMode: WorkMode,
): string {
  const cityClean = (city ?? "").trim().toLowerCase().replace(/\s+/g, " ");
  if (workMode === "remote" && (!cityClean || cityClean.startsWith("remote"))) {
    return "remote";
  }
  return cityClean || "indonesia";
}

export function computeJobCanonicalKey(input: {
  sourcePortal: string;
  externalId: string;
  title: string;
  companyName: string;
  city?: string | null;
  workMode: WorkMode;
}): string {
  const portal = input.sourcePortal.trim().toLowerCase();
  if (DIRECT_ADMIN_PORTALS.has(portal)) {
    return `direct:${portal}:${input.externalId.trim()}`;
  }

  const normTitle = normalizeJobTitleForCanonical(input.title);
  const normCompany = normalizeCompanyNameForCanonical(input.companyName);
  const normLocation = normalizeLocationBucketForCanonical(input.city, input.workMode);
  const payload = `${normTitle}|${normCompany}|${normLocation}`;
  return createHash("sha256").update(payload, "utf8").digest("hex");
}

function toIsoStringSafe(value: unknown, fallbackIso: string): string {
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? fallbackIso : value.toISOString();
  }
  if (typeof value === "string" && value.trim().length > 0) {
    const ms = Date.parse(value);
    if (Number.isFinite(ms)) {
      return new Date(ms).toISOString();
    }
  }
  return fallbackIso;
}

export function coercePortalLinks(
  rawLinks: unknown,
  fallback: {
    sourcePortal: string;
    sourceUrl: string;
    lastSeenAt: Date | string;
    postedAt?: Date | string | null;
  },
): JobPortalLink[] {
  let parsed: unknown = rawLinks;
  if (typeof rawLinks === "string") {
    try {
      parsed = JSON.parse(rawLinks);
    } catch {
      parsed = [];
    }
  }

  const fallbackLastSeenIso = toIsoStringSafe(fallback.lastSeenAt, new Date(0).toISOString());
  const fallbackPostedIso = fallback.postedAt
    ? toIsoStringSafe(fallback.postedAt, fallbackLastSeenIso)
    : null;
  const primaryPortal = fallback.sourcePortal.trim().toLowerCase();

  const seenPortals = new Set<string>();
  const collected: JobPortalLink[] = [];

  if (Array.isArray(parsed)) {
    for (const item of parsed) {
      if (!item || typeof item !== "object") {
        continue;
      }
      const record = item as Record<string, unknown>;
      const portal = typeof record.portal === "string" ? record.portal.trim().toLowerCase() : "";
      const url = typeof record.url === "string" ? record.url.trim() : "";
      if (!portal || !url || seenPortals.has(portal)) {
        continue;
      }
      seenPortals.add(portal);
      collected.push({
        portal,
        url,
        lastSeenAt: toIsoStringSafe(record.lastSeenAt, fallbackLastSeenIso),
        postedAt: record.postedAt ? toIsoStringSafe(record.postedAt, fallbackLastSeenIso) : null,
      });
    }
  }

  if (primaryPortal && fallback.sourceUrl.trim() && !seenPortals.has(primaryPortal)) {
    collected.unshift({
      portal: primaryPortal,
      url: fallback.sourceUrl.trim(),
      lastSeenAt: fallbackLastSeenIso,
      postedAt: fallbackPostedIso,
    });
  }

  collected.sort((a, b) => {
    if (a.portal === primaryPortal && b.portal !== primaryPortal) return -1;
    if (b.portal === primaryPortal && a.portal !== primaryPortal) return 1;
    return b.lastSeenAt.localeCompare(a.lastSeenAt);
  });

  return collected;
}

export function coerceSourcePortals(
  rawPortals: unknown,
  fallbackPortal: string,
  portalLinks?: readonly JobPortalLink[],
): string[] {
  const primary = fallbackPortal.trim().toLowerCase();
  const seen = new Set<string>();
  const result: string[] = [];

  const pushPortal = (value: unknown) => {
    if (typeof value !== "string") return;
    const clean = value.trim().toLowerCase();
    if (!clean || seen.has(clean)) return;
    seen.add(clean);
    result.push(clean);
  };

  if (primary) {
    pushPortal(primary);
  }
  if (Array.isArray(rawPortals)) {
    for (const entry of rawPortals) {
      pushPortal(entry);
    }
  }
  if (portalLinks) {
    for (const link of portalLinks) {
      pushPortal(link.portal);
    }
  }

  return result;
}
