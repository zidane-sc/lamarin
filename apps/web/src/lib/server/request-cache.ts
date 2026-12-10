import "server-only";

import {
  type AiActionType,
  getActiveCvRefForUser,
  getCreditBalanceForUser,
  getUserJobPreferences,
} from "@lamarin/db";
import { cache } from "react";
import { resolveAiFeatureConfig } from "@/lib/ai/runtime-config";

/** Per-request React.cache() deduplication for repeated SSR layout/page/sidebar reads. */
export const getCachedCreditBalanceForUser = cache(async (userId: string) =>
  getCreditBalanceForUser(userId, { assumeVerified: true }),
);

export const getCachedActiveCvRefForUser = cache(async (userId: string) =>
  getActiveCvRefForUser(userId),
);

export const getCachedUserJobPreferences = cache(async (userId: string) =>
  getUserJobPreferences(userId),
);

export const getCachedAiFeatureConfig = cache(async (featureKey: AiActionType) =>
  resolveAiFeatureConfig(featureKey),
);
