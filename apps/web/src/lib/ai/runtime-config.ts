import type { AiActionType, AiFeatureConfigDto } from "@lamarin/db";
import * as dbModule from "@lamarin/db";
import { CREDIT_COSTS } from "@lamarin/db/credits";

export interface EffectiveAiCreditCosts {
  CV_REVIEW: number;
  CV_BUILDER: number;
  NL_SEARCH: number;
  DEEP_MATCH: number;
  CV_REEMBED: number;
  COVER_LETTER: number;
  availability: Record<AiActionType, { isEnabled: boolean; maintenanceMessage: string | null }>;
}

const FALLBACK_CONFIGS: Readonly<Record<AiActionType, AiFeatureConfigDto>> = {
  cv_review: {
    featureKey: "cv_review",
    isEnabled: true,
    creditCost: CREDIT_COSTS.CV_REVIEW,
    geminiModel: null,
    temperature: 0.1,
    maxOutputTokens: 2500,
    burstLimitPerMin: 5,
    dailyQuotaLimit: 15,
    maintenanceMessage: null,
    customGuidance: null,
    updatedByUserId: null,
    updatedAt: new Date(0),
  },
  cv_builder: {
    featureKey: "cv_builder",
    isEnabled: true,
    creditCost: CREDIT_COSTS.CV_BUILDER,
    geminiModel: null,
    temperature: 0.15,
    maxOutputTokens: 3200,
    burstLimitPerMin: 3,
    dailyQuotaLimit: 10,
    maintenanceMessage: null,
    customGuidance: null,
    updatedByUserId: null,
    updatedAt: new Date(0),
  },
  deep_match: {
    featureKey: "deep_match",
    isEnabled: true,
    creditCost: CREDIT_COSTS.DEEP_MATCH,
    geminiModel: null,
    temperature: 0.25,
    maxOutputTokens: 1200,
    burstLimitPerMin: 5,
    dailyQuotaLimit: null,
    maintenanceMessage: null,
    customGuidance: null,
    updatedByUserId: null,
    updatedAt: new Date(0),
  },
  nl_search: {
    featureKey: "nl_search",
    isEnabled: true,
    creditCost: CREDIT_COSTS.NL_SEARCH,
    geminiModel: null,
    temperature: null,
    maxOutputTokens: null,
    burstLimitPerMin: 6,
    dailyQuotaLimit: null,
    maintenanceMessage: null,
    customGuidance: null,
    updatedByUserId: null,
    updatedAt: new Date(0),
  },
};

export async function resolveAiFeatureConfig(
  featureKey: AiActionType,
): Promise<AiFeatureConfigDto> {
  const getter =
    "getAiFeatureRuntimeConfig" in dbModule &&
    typeof dbModule.getAiFeatureRuntimeConfig === "function"
      ? dbModule.getAiFeatureRuntimeConfig
      : null;

  if (!getter) {
    return { ...FALLBACK_CONFIGS[featureKey] };
  }

  try {
    return await getter(featureKey);
  } catch {
    return { ...FALLBACK_CONFIGS[featureKey] };
  }
}

export async function resolveEffectiveAiCreditCosts(): Promise<EffectiveAiCreditCosts> {
  const getter =
    "getEffectiveAiCreditCosts" in dbModule &&
    typeof dbModule.getEffectiveAiCreditCosts === "function"
      ? dbModule.getEffectiveAiCreditCosts
      : null;

  if (!getter) {
    return {
      CV_REVIEW: CREDIT_COSTS.CV_REVIEW,
      CV_BUILDER: CREDIT_COSTS.CV_BUILDER,
      NL_SEARCH: CREDIT_COSTS.NL_SEARCH,
      DEEP_MATCH: CREDIT_COSTS.DEEP_MATCH,
      CV_REEMBED: CREDIT_COSTS.CV_REEMBED,
      COVER_LETTER: CREDIT_COSTS.COVER_LETTER,
      availability: {
        cv_review: { isEnabled: true, maintenanceMessage: null },
        cv_builder: { isEnabled: true, maintenanceMessage: null },
        deep_match: { isEnabled: true, maintenanceMessage: null },
        nl_search: { isEnabled: true, maintenanceMessage: null },
      },
    };
  }

  try {
    return await getter();
  } catch {
    return {
      CV_REVIEW: CREDIT_COSTS.CV_REVIEW,
      CV_BUILDER: CREDIT_COSTS.CV_BUILDER,
      NL_SEARCH: CREDIT_COSTS.NL_SEARCH,
      DEEP_MATCH: CREDIT_COSTS.DEEP_MATCH,
      CV_REEMBED: CREDIT_COSTS.CV_REEMBED,
      COVER_LETTER: CREDIT_COSTS.COVER_LETTER,
      availability: {
        cv_review: { isEnabled: true, maintenanceMessage: null },
        cv_builder: { isEnabled: true, maintenanceMessage: null },
        deep_match: { isEnabled: true, maintenanceMessage: null },
        nl_search: { isEnabled: true, maintenanceMessage: null },
      },
    };
  }
}
