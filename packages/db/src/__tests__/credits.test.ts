import { describe, expect, it } from "vitest";
import {
  CREDIT_COSTS,
  CREDIT_MISSIONS,
  CREDIT_PACKAGE_LIST,
  CREDIT_PACKAGES,
  canonicalizeEmailForReferral,
  computeNextCheckinPreview,
  getWibDateString,
  getYesterdayWibDateString,
  isValidCreditPackageKey,
  resolveDailyCheckinProgression,
} from "../index";

describe("Credit system constants, packages, & referral canonicalization", () => {
  it("enforces the revised 25 / 5 / 3 credit cost ratio and free deterministic tools", () => {
    expect(CREDIT_COSTS.CV_REVIEW).toBe(25);
    expect(CREDIT_COSTS.NL_SEARCH).toBe(5);
    expect(CREDIT_COSTS.DEEP_MATCH).toBe(3);
    expect(CREDIT_COSTS.CV_REEMBED).toBe(0);
    expect(CREDIT_COSTS.COVER_LETTER).toBe(0);
  });

  it("balances initial onboarding missions (30 credits) to cover 1x CV Review + 1x Deep Review/Search", () => {
    const onboardingTotal = CREDIT_MISSIONS.SIGNUP_VERIFIED + CREDIT_MISSIONS.COMPLETE_PROFILE;
    expect(onboardingTotal).toBe(30);
    expect(onboardingTotal).toBeGreaterThanOrEqual(
      CREDIT_COSTS.CV_REVIEW + CREDIT_COSTS.DEEP_MATCH,
    );
    expect(onboardingTotal).toBeGreaterThanOrEqual(CREDIT_COSTS.CV_REVIEW + CREDIT_COSTS.NL_SEARCH);
    expect(CREDIT_MISSIONS.DAILY_CHECKIN_BASE).toBe(2);
    expect(CREDIT_MISSIONS.DAILY_CHECKIN_STREAK_BONUS).toBe(6);
    expect(CREDIT_MISSIONS.DAILY_CHECKIN_STREAK_CYCLE).toBe(7);
    expect(CREDIT_MISSIONS.YOUTUBE_ENGAGEMENT).toBe(15);
    expect(CREDIT_MISSIONS.REFERRAL_INVITER).toBe(15);
    expect(CREDIT_MISSIONS.REFERRAL_INVITEE).toBe(5);
    expect(CREDIT_MISSIONS.REFERRAL_MAX_PER_INVITER).toBe(10);
  });

  it("restricts Virtual Account to packages >= Rp 29.000 to prevent gateway fee erosion", () => {
    expect(CREDIT_PACKAGE_LIST.map((p) => p.key)).toEqual(["mini", "starter", "pejuang", "allout"]);

    expect(CREDIT_PACKAGES.mini.allowsVirtualAccount).toBe(false);
    expect(CREDIT_PACKAGES.mini.enabledPayments).toEqual(["other_qris", "gopay", "shopeepay"]);
    expect(CREDIT_PACKAGES.starter.allowsVirtualAccount).toBe(false);
    expect(CREDIT_PACKAGES.starter.enabledPayments).toEqual(["other_qris", "gopay", "shopeepay"]);

    expect(CREDIT_PACKAGES.pejuang.allowsVirtualAccount).toBe(true);
    expect(CREDIT_PACKAGES.pejuang.priceIdr).toBe(29_000);
    expect(CREDIT_PACKAGES.pejuang.credits).toBe(70);
    expect(CREDIT_PACKAGES.allout.allowsVirtualAccount).toBe(true);
    expect(CREDIT_PACKAGES.allout.enabledPayments).toBeNull();

    expect(isValidCreditPackageKey("pejuang")).toBe(true);
    expect(isValidCreditPackageKey("invalid_pkg")).toBe(false);
  });

  it("canonicalizes Gmail/Googlemail subaddresses and dots to block multi-account referral farming", () => {
    expect(canonicalizeEmailForReferral("Budi.Santoso+1@gmail.com")).toBe("budisantoso@gmail.com");
    expect(canonicalizeEmailForReferral("budi.santoso+lamarin@googlemail.com")).toBe(
      "budisantoso@gmail.com",
    );
    expect(canonicalizeEmailForReferral("nadia+test@kampus.ac.id")).toBe("nadia@kampus.ac.id");
  });

  it("computes WIB (Asia/Jakarta) calendar dates accurately across UTC midnight boundaries", () => {
    // 2026-12-07T18:30:00Z = 2026-12-08 01:30 WIB
    const utcEvening = new Date("2026-12-07T18:30:00.000Z");
    expect(getWibDateString(utcEvening)).toBe("2026-12-08");
    expect(getYesterdayWibDateString(utcEvening)).toBe("2026-12-07");

    // 2026-12-07T16:30:00Z = 2026-12-07 23:30 WIB
    const wibLateNight = new Date("2026-12-07T16:30:00.000Z");
    expect(getWibDateString(wibLateNight)).toBe("2026-12-07");
    expect(getYesterdayWibDateString(wibLateNight)).toBe("2026-12-06");
  });

  it("tracks streak progression, 7-day cycle bonuses, and missed-day resets accurately", () => {
    expect(resolveDailyCheckinProgression(0, null, "2026-12-10")).toEqual({
      nextStreak: 1,
      isStreakBonus: false,
      reward: 2,
      streakResetFrom: null,
    });

    expect(resolveDailyCheckinProgression(6, "2026-12-10", "2026-12-10")).toEqual({
      nextStreak: 7,
      isStreakBonus: true,
      reward: 8,
      streakResetFrom: null,
    });

    expect(resolveDailyCheckinProgression(7, "2026-12-10", "2026-12-10")).toEqual({
      nextStreak: 8,
      isStreakBonus: false,
      reward: 2,
      streakResetFrom: null,
    });

    expect(resolveDailyCheckinProgression(5, "2026-12-08", "2026-12-10")).toEqual({
      nextStreak: 1,
      isStreakBonus: false,
      reward: 2,
      streakResetFrom: 5,
    });

    expect(computeNextCheckinPreview(5, "2026-12-08", "2026-12-11", "2026-12-10")).toEqual({
      effectiveCheckinStreak: 0,
      checkedInTodayWib: false,
      nextCheckinReward: 2,
    });

    expect(computeNextCheckinPreview(7, "2026-12-10", "2026-12-11", "2026-12-10")).toEqual({
      effectiveCheckinStreak: 7,
      checkedInTodayWib: false,
      nextCheckinReward: 2,
    });
  });
});
