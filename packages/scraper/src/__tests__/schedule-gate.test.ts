import { describe, expect, it } from "vitest";
import {
  evaluateDailyScheduleGate,
  normalizeCronSlotsUtc,
  resolveWibScheduleContext,
  selectDeterministicDailySlotIndex,
} from "../schedule-gate";

describe("schedule-gate randomized daily scheduler", () => {
  it("orders UTC slots chronologically in WIB (UTC+7)", () => {
    const ordered = normalizeCronSlotsUtc([16, 7, 23, 12, 3]);
    expect(ordered).toEqual([
      { utcHour: 23, wibHour: 6 },
      { utcHour: 3, wibHour: 10 },
      { utcHour: 7, wibHour: 14 },
      { utcHour: 12, wibHour: 19 },
      { utcHour: 16, wibHour: 23 },
    ]);
  });

  it("picks deterministic target slot per WIB date and varies across dates", () => {
    const picked = new Set<number>();
    for (let day = 1; day <= 20; day += 1) {
      const dateKey = `2026-12-${String(day).padStart(2, "0")}`;
      const idxA = selectDeterministicDailySlotIndex(dateKey, 5, "test-seed");
      const idxB = selectDeterministicDailySlotIndex(dateKey, 5, "test-seed");
      expect(idxA).toBe(idxB);
      expect(idxA).toBeGreaterThanOrEqual(0);
      expect(idxA).toBeLessThan(5);
      picked.add(idxA);
    }
    expect(picked.size).toBeGreaterThan(2);
  });

  it("skips immediately if cron already ran in the same WIB calendar day", async () => {
    let checkedSinceIso = "";
    const decision = await evaluateDailyScheduleGate(
      {
        slotsUtc: [23, 3, 7, 12, 16],
        maxJitterMinutes: 45,
        seed: "seed-1",
        now: new Date("2026-12-11T07:25:00.000Z"), // 14:25 WIB on Dec 11
      },
      {
        hasCronRunSince: async (since) => {
          checkedSinceIso = since.toISOString();
          return true;
        },
      },
    );

    expect(checkedSinceIso).toBe("2026-12-10T17:00:00.000Z"); // 00:00 WIB Dec 11
    expect(decision.shouldRun).toBe(false);
    expect(decision.reason).toBe("already_ran_today");
    expect(decision.jitterMs).toBe(0);
  });

  it("runs with bounded random jitter on the selected slot and waits on earlier non-target slots", async () => {
    const ordered = normalizeCronSlotsUtc([23, 3, 7, 12, 16]);
    const wibDate = "2026-12-11";
    const targetIdx = selectDeterministicDailySlotIndex(wibDate, ordered.length, "seed-fixed");
    const targetSlot = ordered[targetIdx];
    expect(targetSlot).toBeDefined();

    // Pick a non-target, non-fallback slot if available
    const nonTargetNonFallback = ordered.find(
      (_slot, idx) => idx !== targetIdx && idx !== ordered.length - 1,
    );
    if (nonTargetNonFallback) {
      const waitHourUtc = nonTargetNonFallback.utcHour;
      const waitDate =
        waitHourUtc === 23
          ? new Date("2026-12-10T23:20:00.000Z")
          : new Date(`2026-12-11T${String(waitHourUtc).padStart(2, "0")}:40:00.000Z`);

      const waitDecision = await evaluateDailyScheduleGate(
        {
          slotsUtc: [23, 3, 7, 12, 16],
          maxJitterMinutes: 45,
          seed: "seed-fixed",
          now: waitDate,
        },
        {
          hasCronRunSince: async () => false,
        },
      );

      expect(waitDecision.shouldRun).toBe(false);
      expect(waitDecision.reason).toBe("waiting_for_target_slot");
    }

    const matchUtc = targetSlot?.utcHour ?? 7;
    const matchDate =
      matchUtc === 23
        ? new Date("2026-12-10T23:20:00.000Z")
        : new Date(`2026-12-11T${String(matchUtc).padStart(2, "0")}:30:00.000Z`);

    const runDecision = await evaluateDailyScheduleGate(
      {
        slotsUtc: [23, 3, 7, 12, 16],
        maxJitterMinutes: 40,
        seed: "seed-fixed",
        now: matchDate,
      },
      {
        hasCronRunSince: async () => false,
        randomFn: () => 0.5,
      },
    );

    expect(runDecision.shouldRun).toBe(true);
    expect(runDecision.wibDateKey).toBe(wibDate);
    expect(runDecision.jitterMs).toBe(20 * 60_000);
    expect(runDecision.jitterMinutes).toBe(20);
  });

  it("attributes delayed post-midnight WIB triggers to the previous WIB day fallback slot", async () => {
    const ordered = normalizeCronSlotsUtc([23, 3, 7, 12, 16]);
    // 17:20 UTC Dec 11 == 00:20 WIB Dec 12 (before first slot 06:00 WIB)
    const ctx = resolveWibScheduleContext(new Date("2026-12-11T17:20:00.000Z"), ordered);
    expect(ctx.wibDateKey).toBe("2026-12-11");
    expect(ctx.currentSlot.utcHour).toBe(16);
    expect(ctx.isFallbackSlot).toBe(true);

    const decision = await evaluateDailyScheduleGate(
      {
        slotsUtc: [23, 3, 7, 12, 16],
        maxJitterMinutes: 30,
        seed: "seed-force-fallback",
        now: new Date("2026-12-11T17:20:00.000Z"),
      },
      {
        hasCronRunSince: async () => false,
        randomFn: () => 0.25,
      },
    );

    expect(decision.shouldRun).toBe(true);
    expect(decision.isFallbackSlot).toBe(true);
  });

  it("passes scoped portals into hasCronRunSince for external runners like foundit and jobstreet", async () => {
    let seenPortals: readonly string[] | undefined;
    const decision = await evaluateDailyScheduleGate(
      {
        slotsUtc: [17, 21, 2, 6, 13],
        maxJitterMinutes: 45,
        portals: ["foundit"],
        now: new Date("2026-12-11T09:00:00.000Z"),
      },
      {
        hasCronRunSince: async (_since, portals) => {
          seenPortals = portals;
          return true;
        },
      },
    );

    expect(seenPortals).toEqual(["foundit"]);
    expect(decision.shouldRun).toBe(false);
    expect(decision.reason).toBe("already_ran_today");
  });
});
