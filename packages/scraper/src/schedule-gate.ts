import { createHmac } from "node:crypto";
import { closeDbClients, getPgClient } from "@lamarin/db";

export const WIB_OFFSET_MS = 7 * 60 * 60 * 1000;
export const DEFAULT_CRON_SLOTS_UTC: readonly number[] = [23, 3, 7, 12, 16];
export const DEFAULT_MAX_JITTER_MINUTES = 45;

export type ScheduleGateReason =
  | "already_ran_today"
  | "matched_random_slot"
  | "fallback_last_slot"
  | "waiting_for_target_slot";

export interface ScheduleSlotInfo {
  utcHour: number;
  wibHour: number;
}

export interface ScheduleGateOptions {
  slotsUtc?: readonly number[];
  maxJitterMinutes?: number;
  seed?: string;
  now?: Date;
  portals?: readonly string[];
}

export interface ScheduleGateDependencies {
  hasCronRunSince?: (sinceUtc: Date, portals?: readonly string[]) => Promise<boolean>;
  randomFn?: () => number;
}

export interface ScheduleGateDecision {
  shouldRun: boolean;
  reason: ScheduleGateReason;
  wibDateKey: string;
  currentSlotUtc: number;
  currentSlotWib: number;
  targetSlotUtc: number;
  targetSlotWib: number;
  isFallbackSlot: boolean;
  jitterMs: number;
  jitterMinutes: number;
  dayStartUtc: string;
}

export function normalizeCronSlotsUtc(
  slotsUtc: readonly number[] = DEFAULT_CRON_SLOTS_UTC,
): ScheduleSlotInfo[] {
  const unique = new Set<number>();
  for (const raw of slotsUtc) {
    if (Number.isInteger(raw) && raw >= 0 && raw <= 23) {
      unique.add(raw);
    }
  }
  const resolved = unique.size > 0 ? [...unique] : [...DEFAULT_CRON_SLOTS_UTC];
  return resolved
    .map((utcHour) => ({
      utcHour,
      wibHour: (utcHour + 7) % 24,
    }))
    .sort((a, b) => a.wibHour - b.wibHour);
}

function formatWibDateKey(wibShiftedDate: Date): string {
  const year = wibShiftedDate.getUTCFullYear();
  const month = String(wibShiftedDate.getUTCMonth() + 1).padStart(2, "0");
  const day = String(wibShiftedDate.getUTCDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function resolveWibScheduleContext(
  now: Date,
  orderedSlots: readonly ScheduleSlotInfo[],
): {
  wibDateKey: string;
  dayStartUtc: Date;
  currentSlot: ScheduleSlotInfo;
  isFallbackSlot: boolean;
} {
  const wibShifted = new Date(now.getTime() + WIB_OFFSET_MS);
  const wibHour = wibShifted.getUTCHours();
  const firstSlot = orderedSlots[0] as ScheduleSlotInfo;
  const lastSlot = orderedSlots[orderedSlots.length - 1] as ScheduleSlotInfo;

  // Before the first WIB slot of the day (e.g. 00:00–05:59 WIB from a delayed late-night trigger),
  // attribute to the previous WIB day's final fallback slot.
  if (wibHour < firstSlot.wibHour) {
    const prevWibShifted = new Date(wibShifted.getTime() - 24 * 60 * 60 * 1000);
    const prevDayStartWibUtc = Date.UTC(
      prevWibShifted.getUTCFullYear(),
      prevWibShifted.getUTCMonth(),
      prevWibShifted.getUTCDate(),
      0,
      0,
      0,
      0,
    );
    return {
      wibDateKey: formatWibDateKey(prevWibShifted),
      dayStartUtc: new Date(prevDayStartWibUtc - WIB_OFFSET_MS),
      currentSlot: lastSlot,
      isFallbackSlot: true,
    };
  }

  let matchedSlot = firstSlot;
  for (const slot of orderedSlots) {
    if (slot.wibHour <= wibHour) {
      matchedSlot = slot;
    }
  }

  const currentDayStartWibUtc = Date.UTC(
    wibShifted.getUTCFullYear(),
    wibShifted.getUTCMonth(),
    wibShifted.getUTCDate(),
    0,
    0,
    0,
    0,
  );

  return {
    wibDateKey: formatWibDateKey(wibShifted),
    dayStartUtc: new Date(currentDayStartWibUtc - WIB_OFFSET_MS),
    currentSlot: matchedSlot,
    isFallbackSlot: matchedSlot.utcHour === lastSlot.utcHour,
  };
}

export function selectDeterministicDailySlotIndex(
  wibDateKey: string,
  slotCount: number,
  seed: string,
): number {
  if (slotCount <= 1) {
    return 0;
  }
  const digest = createHmac("sha256", seed || "lamarin-schedule-gate")
    .update(wibDateKey)
    .digest();
  const value = digest.readUInt32BE(0);
  return value % slotCount;
}

const GHA_SCHEDULE_CORE_PORTALS = [
  "karirhub",
  "kalibrr",
  "dealls",
  "glints",
  "techinasia",
  "pintarnya",
  "kitalulus",
] as const;

export async function hasDbCronRunSince(
  sinceUtc: Date,
  portals?: readonly string[],
): Promise<boolean> {
  const targetPortals =
    portals && portals.length > 0 ? [...portals] : [...GHA_SCHEDULE_CORE_PORTALS];
  const sql = getPgClient("direct");
  try {
    const rows = await sql<{ exists: boolean }[]>`
      SELECT EXISTS (
        SELECT 1
        FROM public.scrape_runs
        WHERE triggered_by = 'cron'
          AND status IN ('success', 'partial', 'running')
          AND source_portal = ANY(${targetPortals}::text[])
          AND started_at >= ${sinceUtc.toISOString()}::timestamptz
      ) AS exists
    `;
    return rows[0]?.exists === true;
  } finally {
    await closeDbClients().catch(() => undefined);
  }
}

export async function evaluateDailyScheduleGate(
  options: ScheduleGateOptions = {},
  deps: ScheduleGateDependencies = {},
): Promise<ScheduleGateDecision> {
  const now = options.now ?? new Date();
  const orderedSlots = normalizeCronSlotsUtc(options.slotsUtc);
  const maxJitterMinutes =
    options.maxJitterMinutes !== undefined &&
    Number.isFinite(options.maxJitterMinutes) &&
    options.maxJitterMinutes >= 0
      ? Math.floor(options.maxJitterMinutes)
      : DEFAULT_MAX_JITTER_MINUTES;
  const scopedPortals =
    options.portals && options.portals.length > 0
      ? options.portals.map((p) => p.trim().toLowerCase()).filter(Boolean)
      : undefined;
  const seed =
    options.seed?.trim() ||
    process.env.SCRAPE_JITTER_SEED?.trim() ||
    (scopedPortals && scopedPortals.length > 0
      ? `lamarin-gate:${scopedPortals.join(",")}`
      : process.env.GITHUB_REPOSITORY?.trim() || "lamarin-schedule-gate");
  const randomFn = deps.randomFn ?? Math.random;
  const hasCronRunSince = deps.hasCronRunSince ?? hasDbCronRunSince;

  const { wibDateKey, dayStartUtc, currentSlot, isFallbackSlot } = resolveWibScheduleContext(
    now,
    orderedSlots,
  );
  const targetSlotIndex = selectDeterministicDailySlotIndex(wibDateKey, orderedSlots.length, seed);
  const targetSlot = orderedSlots[targetSlotIndex] ?? (orderedSlots[0] as ScheduleSlotInfo);

  const alreadyRan = await hasCronRunSince(dayStartUtc, scopedPortals);
  if (alreadyRan) {
    return {
      shouldRun: false,
      reason: "already_ran_today",
      wibDateKey,
      currentSlotUtc: currentSlot.utcHour,
      currentSlotWib: currentSlot.wibHour,
      targetSlotUtc: targetSlot.utcHour,
      targetSlotWib: targetSlot.wibHour,
      isFallbackSlot,
      jitterMs: 0,
      jitterMinutes: 0,
      dayStartUtc: dayStartUtc.toISOString(),
    };
  }

  const matchedTarget = currentSlot.utcHour === targetSlot.utcHour;
  if (matchedTarget || isFallbackSlot) {
    const maxJitterMs = maxJitterMinutes * 60_000;
    const jitterMs = maxJitterMs > 0 ? Math.floor(randomFn() * (maxJitterMs + 1)) : 0;
    return {
      shouldRun: true,
      reason: matchedTarget ? "matched_random_slot" : "fallback_last_slot",
      wibDateKey,
      currentSlotUtc: currentSlot.utcHour,
      currentSlotWib: currentSlot.wibHour,
      targetSlotUtc: targetSlot.utcHour,
      targetSlotWib: targetSlot.wibHour,
      isFallbackSlot,
      jitterMs,
      jitterMinutes: Math.round((jitterMs / 60_000) * 10) / 10,
      dayStartUtc: dayStartUtc.toISOString(),
    };
  }

  return {
    shouldRun: false,
    reason: "waiting_for_target_slot",
    wibDateKey,
    currentSlotUtc: currentSlot.utcHour,
    currentSlotWib: currentSlot.wibHour,
    targetSlotUtc: targetSlot.utcHour,
    targetSlotWib: targetSlot.wibHour,
    isFallbackSlot,
    jitterMs: 0,
    jitterMinutes: 0,
    dayStartUtc: dayStartUtc.toISOString(),
  };
}
