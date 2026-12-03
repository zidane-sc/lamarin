import { type JobScraperAdapter, PORTAL_KEYS, type PortalKey } from "../types";
import { deallsAdapter } from "./dealls";
import { glintsAdapter } from "./glints";
import { kalibrrAdapter } from "./kalibrr";
import { karirhubAdapter } from "./karirhub";
import { remotiveAdapter } from "./remotive";
import { techinasiaAdapter } from "./techinasia";

export const ADAPTERS: Readonly<Record<PortalKey, JobScraperAdapter>> = {
  remotive: remotiveAdapter,
  karirhub: karirhubAdapter,
  kalibrr: kalibrrAdapter,
  dealls: deallsAdapter,
  glints: glintsAdapter,
  techinasia: techinasiaAdapter,
};

const PORTAL_SET = new Set<string>(PORTAL_KEYS);

export function isPortalKey(value: string): value is PortalKey {
  return PORTAL_SET.has(value);
}

export function parsePortalList(raw: string | undefined | null): PortalKey[] {
  const trimmed = raw?.trim();
  if (!trimmed || trimmed.toLowerCase() === "all") {
    return [...PORTAL_KEYS];
  }

  const parsed: PortalKey[] = [];
  const seen = new Set<PortalKey>();

  for (const token of trimmed.split(",")) {
    const normalized = token.trim().toLowerCase();
    if (!normalized) {
      continue;
    }
    if (!isPortalKey(normalized)) {
      throw new Error(
        `Unknown portal key "${token.trim()}". Valid portals: ${PORTAL_KEYS.join(", ")}`,
      );
    }
    if (!seen.has(normalized)) {
      seen.add(normalized);
      parsed.push(normalized);
    }
  }

  return parsed.length > 0 ? parsed : [...PORTAL_KEYS];
}

export {
  deallsAdapter,
  glintsAdapter,
  kalibrrAdapter,
  karirhubAdapter,
  remotiveAdapter,
  techinasiaAdapter,
};
