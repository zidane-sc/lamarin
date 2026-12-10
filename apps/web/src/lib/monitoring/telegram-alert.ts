import "server-only";

import {
  type DispatchTelegramAlertDeps,
  formatCompactSafeStack,
  formatTelegramAlertMessage,
  type MonitoringAlertCategory,
  type MonitoringAlertEvent,
  resetTelegramAlertCooldownsForTests,
  sendTelegramMonitoringAlert,
} from "@lamarin/db/telegram";
import { after } from "next/server";

export type { DispatchTelegramAlertDeps, MonitoringAlertCategory, MonitoringAlertEvent };
export {
  formatCompactSafeStack,
  formatTelegramAlertMessage,
  resetTelegramAlertCooldownsForTests,
  sendTelegramMonitoringAlert,
};

export interface NotifyTelegramAlertDeps extends DispatchTelegramAlertDeps {
  scheduleBackground?: (task: Promise<void>) => void;
}

function scheduleNonBlocking(task: Promise<void>): void {
  try {
    after(() => task);
    return;
  } catch {
    // Not inside a Next.js request lifecycle (e.g. unit tests or module init); run detached.
  }
  void task;
}

export function notifyTelegramAlert(
  event: MonitoringAlertEvent,
  deps: NotifyTelegramAlertDeps = {},
): void {
  const isTestEnv = Boolean(process.env.VITEST) || process.env.NODE_ENV === "test";
  if (isTestEnv && !deps.allowInTest) {
    return;
  }

  const task = sendTelegramMonitoringAlert(event, deps).then(() => undefined);
  if (deps.scheduleBackground) {
    deps.scheduleBackground(task);
    return;
  }
  scheduleNonBlocking(task);
}
