"use client";

const reportedSignatures = new Set<string>();

export function reportClientBoundaryError(
  boundary: "route" | "global",
  error: Error & { digest?: string },
): void {
  const digest = error.digest?.trim() || undefined;
  const message = (error.message || error.name || "Unknown client error").slice(0, 240);
  const signature = `${boundary}:${digest ?? message}`;

  if (reportedSignatures.has(signature)) {
    return;
  }
  reportedSignatures.add(signature);
  if (reportedSignatures.size > 50) {
    reportedSignatures.clear();
  }

  if (typeof window === "undefined") {
    return;
  }

  const pathname = window.location?.pathname?.slice(0, 200) || "/";

  void fetch("/api/monitoring/client-error", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "same-origin",
    keepalive: true,
    body: JSON.stringify({
      boundary,
      pathname,
      digest: digest ?? null,
      message,
    }),
  }).catch(() => undefined);
}
