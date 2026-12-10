import type { Instrumentation } from "next";

export const onRequestError: Instrumentation.onRequestError = async (error, request, context) => {
  if (process.env.NEXT_RUNTIME === "edge") {
    return;
  }

  const digest =
    typeof error === "object" &&
    error !== null &&
    "digest" in error &&
    typeof (error as { digest?: unknown }).digest === "string"
      ? (error as { digest: string }).digest
      : undefined;

  const message =
    error instanceof Error
      ? error.message || error.name
      : typeof error === "string"
        ? error
        : "Unhandled server error";

  const { formatCompactSafeStack, sendTelegramMonitoringAlert } = await import(
    "@/lib/monitoring/telegram-alert"
  );
  const stack = formatCompactSafeStack(error, { maxFrames: 5 }) ?? undefined;
  await sendTelegramMonitoringAlert({
    category: "server_error",
    title: `Unhandled ${context.routeType} error`,
    fingerprint: `${context.routePath}:${digest ?? message.slice(0, 80)}`,
    route: `${request.method} ${context.routePath} (${request.path})`,
    detail: `${digest ? `digest=${digest} | ` : ""}${message}`,
    stack,
  });
};
