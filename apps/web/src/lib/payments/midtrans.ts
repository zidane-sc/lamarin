import "server-only";

import { createHash, timingSafeEqual } from "node:crypto";
import type { CreditPackageDefinition } from "@lamarin/db";

export interface MidtransPublicConfig {
  enabled: boolean;
  isProduction: boolean;
  clientKey: string | null;
  snapScriptUrl: string;
}

export interface MidtransSnapSessionResult {
  token: string;
  redirectUrl: string | null;
}

export interface MidtransTransactionStatusPayload {
  order_id: string;
  status_code?: string;
  gross_amount?: string;
  transaction_status: string;
  fraud_status?: string;
  transaction_id?: string;
  payment_type?: string;
  settlement_time?: string;
  status_message?: string;
  [key: string]: unknown;
}

export type FetchMidtransStatusResult =
  | { found: false }
  | { found: true; data: MidtransTransactionStatusPayload };

export function isMidtransProduction(): boolean {
  return process.env.MIDTRANS_IS_PRODUCTION?.trim().toLowerCase() === "true";
}

export function getMidtransServerKey(): string {
  return process.env.MIDTRANS_SERVER_KEY?.trim() ?? "";
}

export function getMidtransSignatureSecretKey(): string {
  return (
    process.env.MIDTRANS_SIGNATURE_SECRET_KEY?.trim() ||
    process.env.MIDTRANS_SIGNATURE_KEY?.trim() ||
    ""
  );
}

export function getMidtransWebhookSecretKey(): string {
  return getMidtransSignatureSecretKey() || getMidtransServerKey();
}

export function getMidtransClientKey(): string {
  return process.env.NEXT_PUBLIC_MIDTRANS_CLIENT_KEY?.trim() ?? "";
}

export function hasMidtransKeyModeMismatch(): boolean {
  const isProd = isMidtransProduction();
  const serverKey = getMidtransServerKey();
  const clientKey = getMidtransClientKey();

  if (isProd) {
    return serverKey.startsWith("SB-Mid-") || clientKey.startsWith("SB-Mid-");
  }

  return (
    (serverKey.startsWith("Mid-") && !serverKey.startsWith("SB-Mid-")) ||
    (clientKey.startsWith("Mid-") && !clientKey.startsWith("SB-Mid-"))
  );
}

export function hasMidtransConfig(): boolean {
  return (
    getMidtransServerKey().length > 0 &&
    getMidtransClientKey().length > 0 &&
    !hasMidtransKeyModeMismatch()
  );
}

function assertMidtransKeysReady(): string {
  const serverKey = getMidtransServerKey();
  if (!serverKey) {
    throw new Error("MIDTRANS_SERVER_KEY is not configured");
  }
  if (hasMidtransKeyModeMismatch()) {
    throw new Error(
      isMidtransProduction()
        ? "MIDTRANS_IS_PRODUCTION=true tidak boleh memakai key Sandbox (SB-Mid-*)."
        : "MIDTRANS_IS_PRODUCTION=false tidak boleh memakai key Production (Mid-*).",
    );
  }
  return serverKey;
}

function resolvePublicNotificationUrl(appOrigin: string | null | undefined): string | null {
  const raw = appOrigin?.trim();
  if (!raw) {
    return null;
  }
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== "https:") {
      return null;
    }
    const host = parsed.hostname.toLowerCase();
    if (
      host === "localhost" ||
      host === "127.0.0.1" ||
      host === "::1" ||
      host === "[::1]" ||
      host.endsWith(".local")
    ) {
      return null;
    }
    return [parsed.origin, "/api/webhooks/midtrans"].join("");
  } catch {
    return null;
  }
}

export function getMidtransSnapScriptUrl(): string {
  return isMidtransProduction()
    ? "https://app.midtrans.com/snap/snap.js"
    : "https://app.sandbox.midtrans.com/snap/snap.js";
}

export function getMidtransPublicConfig(): MidtransPublicConfig {
  const clientKey = getMidtransClientKey();
  return {
    enabled: hasMidtransConfig(),
    isProduction: isMidtransProduction(),
    clientKey: clientKey.length > 0 ? clientKey : null,
    snapScriptUrl: getMidtransSnapScriptUrl(),
  };
}

function getMidtransSnapApiEndpoint(): string {
  return isMidtransProduction()
    ? "https://app.midtrans.com/snap/v1/transactions"
    : "https://app.sandbox.midtrans.com/snap/v1/transactions";
}

function getMidtransCoreStatusEndpoint(orderId: string): string {
  const base = isMidtransProduction()
    ? "https://api.midtrans.com"
    : "https://api.sandbox.midtrans.com";
  return `${base}/v2/${encodeURIComponent(orderId)}/status`;
}

function buildBasicAuthHeader(serverKey: string): string {
  return `Basic ${Buffer.from(`${serverKey}:`, "utf8").toString("base64")}`;
}

function sanitizeCustomerFirstName(fullName: string | null | undefined, email: string): string {
  const raw = fullName?.trim() || email.split("@")[0] || "Pengguna LamarIn";
  return raw
    .replace(/[\r\n\t]+/g, " ")
    .trim()
    .slice(0, 50);
}

export async function createMidtransSnapTransaction(input: {
  orderId: string;
  pkg: CreditPackageDefinition;
  customerEmail: string;
  customerName?: string | null;
  appOrigin?: string | null;
}): Promise<MidtransSnapSessionResult> {
  const serverKey = assertMidtransKeysReady();

  const callbacksBase = input.appOrigin?.trim() || "";
  const hasHttpsOrHttpOrigin =
    callbacksBase.startsWith("https://") || callbacksBase.startsWith("http://");
  const overrideNotificationUrl = resolvePublicNotificationUrl(callbacksBase);

  const payload: Record<string, unknown> = {
    transaction_details: {
      order_id: input.orderId,
      gross_amount: input.pkg.priceIdr,
    },
    item_details: [
      {
        id: input.pkg.key,
        price: input.pkg.priceIdr,
        quantity: 1,
        name: `${input.pkg.name} (${input.pkg.credits} Kredit)`.slice(0, 50),
      },
    ],
    customer_details: {
      first_name: sanitizeCustomerFirstName(input.customerName, input.customerEmail),
      email: input.customerEmail.trim().slice(0, 120),
    },
    expiry: input.pkg.allowsVirtualAccount
      ? { unit: "hours", duration: 24 }
      : { unit: "minutes", duration: 60 },
  };

  if (input.pkg.enabledPayments && input.pkg.enabledPayments.length > 0) {
    payload.enabled_payments = [...input.pkg.enabledPayments];
  }

  if (hasHttpsOrHttpOrigin) {
    const encodedOrder = encodeURIComponent(input.orderId);
    payload.callbacks = {
      finish: `${callbacksBase}/credits?order_id=${encodedOrder}&payment=finish`,
      error: `${callbacksBase}/credits?order_id=${encodedOrder}&payment=error`,
      pending: `${callbacksBase}/credits?order_id=${encodedOrder}&payment=pending`,
    };
  }

  const requestHeaders: Record<string, string> = {
    Accept: "application/json",
    "Content-Type": "application/json",
    Authorization: buildBasicAuthHeader(serverKey),
  };
  if (overrideNotificationUrl) {
    requestHeaders["X-Override-Notification"] = overrideNotificationUrl;
  }

  const response = await fetch(getMidtransSnapApiEndpoint(), {
    method: "POST",
    headers: requestHeaders,
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(15_000),
  });

  const data = (await response.json().catch(() => null)) as {
    token?: unknown;
    redirect_url?: unknown;
    error_messages?: unknown;
    status_message?: unknown;
  } | null;

  if (!response.ok || !data || typeof data.token !== "string" || data.token.trim().length === 0) {
    const detail =
      Array.isArray(data?.error_messages) && data.error_messages.length > 0
        ? data.error_messages.join("; ")
        : typeof data?.status_message === "string"
          ? data.status_message
          : `HTTP ${response.status}`;
    throw new Error(`Midtrans Snap error: ${detail}`);
  }

  return {
    token: data.token.trim(),
    redirectUrl:
      typeof data.redirect_url === "string" && data.redirect_url.trim().length > 0
        ? data.redirect_url.trim()
        : null,
  };
}

export async function fetchMidtransTransactionStatus(
  orderId: string,
): Promise<FetchMidtransStatusResult> {
  const serverKey = assertMidtransKeysReady();

  const response = await fetch(getMidtransCoreStatusEndpoint(orderId), {
    method: "GET",
    headers: {
      Accept: "application/json",
      Authorization: buildBasicAuthHeader(serverKey),
    },
    signal: AbortSignal.timeout(12_000),
    cache: "no-store",
  });

  if (response.status === 404) {
    return { found: false };
  }

  const raw = (await response.json().catch(() => null)) as Record<string, unknown> | null;
  if (!raw) {
    throw new Error(`Midtrans status invalid JSON (${response.status})`);
  }

  if (raw.status_code === "404") {
    return { found: false };
  }

  if (!response.ok) {
    throw new Error(`Midtrans status check failed (${response.status})`);
  }

  if (typeof raw.order_id !== "string" || typeof raw.transaction_status !== "string") {
    throw new Error("Midtrans status response missing required transaction fields");
  }

  return {
    found: true,
    data: raw as MidtransTransactionStatusPayload,
  };
}

export function computeMidtransSignatureKey(input: {
  orderId: string;
  statusCode: string;
  grossAmount: string;
  serverKey: string;
}): string {
  const payload = `${input.orderId}${input.statusCode}${input.grossAmount}${input.serverKey}`;
  return createHash("sha512").update(payload, "utf8").digest("hex");
}

export function verifyMidtransNotificationSignature(input: {
  orderId: string;
  statusCode: string;
  grossAmount: string;
  signatureKey: string;
  serverKey?: string;
}): boolean {
  const key = (input.serverKey ?? getMidtransWebhookSecretKey()).trim();
  if (!key) {
    return false;
  }

  const provided = input.signatureKey.trim().toLowerCase();
  if (!/^[0-9a-f]{128}$/.test(provided)) {
    return false;
  }

  const expected = computeMidtransSignatureKey({
    orderId: input.orderId,
    statusCode: input.statusCode,
    grossAmount: input.grossAmount,
    serverKey: key,
  });

  return timingSafeEqual(Buffer.from(provided, "utf8"), Buffer.from(expected, "utf8"));
}
