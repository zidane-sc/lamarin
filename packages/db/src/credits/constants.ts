export const CREDIT_COSTS = {
  CV_REVIEW: 25,
  CV_BUILDER: 35,
  NL_SEARCH: 5,
  DEEP_MATCH: 3,
  CV_REEMBED: 0,
  COVER_LETTER: 0,
} as const;

export const CREDIT_MISSIONS = {
  SIGNUP_VERIFIED: 20,
  COMPLETE_PROFILE: 10,
  SHARE_CV_SCORE: 5,
  YOUTUBE_ENGAGEMENT: 15,
  DAILY_CHECKIN_BASE: 2,
  DAILY_CHECKIN_STREAK_BONUS: 6,
  DAILY_CHECKIN_STREAK_CYCLE: 7,
  REFERRAL_INVITER: 15,
  REFERRAL_INVITEE: 5,
  REFERRAL_MAX_PER_INVITER: 10,
} as const;

export const MAX_MISSION_PROOF_BYTES = 3 * 1024 * 1024;
export const PAID_SEARCH_SESSION_TTL_SECONDS = 2 * 60 * 60;

export const CREDIT_PACKAGE_KEYS = ["mini", "starter", "pejuang", "allout"] as const;
export type CreditPackageKey = (typeof CREDIT_PACKAGE_KEYS)[number];

export interface CreditPackageDefinition {
  key: CreditPackageKey;
  name: string;
  tagline: string;
  credits: number;
  priceIdr: number;
  pricePerCreditIdr: number;
  badge: string | null;
  paymentSummary: string;
  allowsVirtualAccount: boolean;
  /**
   * Explicit Snap `enabled_payments` whitelist. `null` enables all channels active in Midtrans MAP.
   */
  enabledPayments: readonly string[] | null;
}

export const CREDIT_PACKAGES: Readonly<Record<CreditPackageKey, CreditPackageDefinition>> = {
  mini: {
    key: "mini",
    name: "Paket Mini",
    tagline: "Pas untuk tambah saldo AI Search & Saran Taktis",
    credits: 18,
    priceIdr: 10_000,
    pricePerCreditIdr: 556,
    badge: null,
    paymentSummary: "QRIS & E-Wallet",
    allowsVirtualAccount: false,
    enabledPayments: ["other_qris", "gopay", "shopeepay"],
  },
  starter: {
    key: "starter",
    name: "Paket Starter",
    tagline: "Cukup untuk 1x AI CV Review + 1x Saran Taktis",
    credits: 30,
    priceIdr: 15_000,
    pricePerCreditIdr: 500,
    badge: null,
    paymentSummary: "QRIS & E-Wallet",
    allowsVirtualAccount: false,
    enabledPayments: ["other_qris", "gopay", "shopeepay"],
  },
  pejuang: {
    key: "pejuang",
    name: "Paket Pejuang Kerja",
    tagline: "2x AI CV Review + 6x Saran Taktis — paling hemat",
    credits: 70,
    priceIdr: 29_000,
    pricePerCreditIdr: 414,
    badge: "Paling Hemat",
    paymentSummary: "QRIS, E-Wallet, & Virtual Account",
    allowsVirtualAccount: true,
    enabledPayments: [
      "other_qris",
      "gopay",
      "shopeepay",
      "bca_va",
      "bni_va",
      "bri_va",
      "echannel",
      "permata_va",
      "cimb_va",
      "other_va",
    ],
  },
  allout: {
    key: "allout",
    name: "Paket All-Out Karier",
    tagline: "5x AI CV Review + 11x Saran Taktis untuk buruan intensif",
    credits: 160,
    priceIdr: 59_000,
    pricePerCreditIdr: 369,
    badge: "Maksimal",
    paymentSummary: "Semua Metode Pembayaran Aktif",
    allowsVirtualAccount: true,
    enabledPayments: null,
  },
} as const;

export const CREDIT_PACKAGE_LIST: readonly CreditPackageDefinition[] = [
  CREDIT_PACKAGES.mini,
  CREDIT_PACKAGES.starter,
  CREDIT_PACKAGES.pejuang,
  CREDIT_PACKAGES.allout,
];

export type CreditTxType =
  | "mission_reward"
  | "daily_checkin"
  | "referral_inviter"
  | "referral_invitee"
  | "topup_purchase"
  | "topup_refund"
  | "ai_spend"
  | "ai_refund"
  | "admin_adjustment";

export type CreditReferenceType =
  | "ai_action"
  | "mission"
  | "checkin"
  | "referral"
  | "credit_order"
  | "mission_submission"
  | "admin";

export type MissionKey =
  | "signup_verified"
  | "complete_profile"
  | "share_cv_score"
  | "youtube_engagement"
  | "daily_checkin"
  | "referral_invitee";

export type ManualMissionKey = "youtube_engagement";
export type MissionSubmissionStatus = "pending" | "approved" | "rejected";
export type CreditReferralStatus = "pending" | "rewarded" | "rejected";
export type CreditOrderStatus =
  | "created"
  | "pending"
  | "paid"
  | "failed"
  | "expired"
  | "canceled"
  | "refunded";

export function isValidCreditPackageKey(value: unknown): value is CreditPackageKey {
  return typeof value === "string" && Object.hasOwn(CREDIT_PACKAGES, value);
}

/**
 * Canonicalizes emails for anti-farming referral uniqueness checks.
 * Strips `+subaddress` tags and dots in Gmail/Googlemail local-parts so
 * `budi.santoso+1@gmail.com` and `budisantoso@googlemail.com` map identically.
 */
export function canonicalizeEmailForReferral(rawEmail: string): string {
  const normalized = rawEmail.trim().toLowerCase();
  const atIdx = normalized.lastIndexOf("@");
  if (atIdx <= 0) {
    return normalized;
  }

  let local = normalized.slice(0, atIdx);
  let domain = normalized.slice(atIdx + 1);

  if (domain === "googlemail.com") {
    domain = "gmail.com";
  }

  const plusIdx = local.indexOf("+");
  if (plusIdx > 0) {
    local = local.slice(0, plusIdx);
  }

  if (domain === "gmail.com") {
    local = local.replaceAll(".", "");
  }

  return `${local}@${domain}`;
}
