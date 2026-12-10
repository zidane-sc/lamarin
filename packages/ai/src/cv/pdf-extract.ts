import { createHash } from "node:crypto";
import { getDocumentProxy } from "unpdf";
import type { PDFDocumentProxy } from "unpdf/pdfjs";
import { createGeminiClient, type GeminiClientLike } from "../provider/gemini";
import { isRetryableGeminiError } from "../provider/retry";
import { extractPdfTextViaGeminiOcr } from "./cv-analyzer";

export const MAX_CV_PDF_BYTES = 3 * 1024 * 1024;
export const MAX_CV_PDF_PAGES = 15;
export const MIN_EXTRACTED_PDF_CHARS = 120;
export const MIN_READABLE_PDF_CHARS = 40;
export const DEFAULT_MAX_PDF_TEXT_CHARS = 12_000;
const DEFAULT_PDF_PARSE_TIMEOUT_MS = 10_000;

const PDF_MAGIC_BYTES = [0x25, 0x50, 0x44, 0x46, 0x2d] as const; // %PDF-

export class InvalidPdfError extends Error {
  readonly code = "INVALID_PDF" as const;

  constructor(message = "File bukan dokumen PDF yang valid.") {
    super(message);
    this.name = "InvalidPdfError";
    Object.setPrototypeOf(this, InvalidPdfError.prototype);
  }
}

export class UnreadablePdfError extends Error {
  readonly code = "UNREADABLE_PDF" as const;
  public readonly ocrAttempted: boolean;

  constructor(
    message = "Teks di dalam PDF tidak dapat terbaca. Pastikan file CV jelas dan tidak terkunci kata sandi.",
    options?: { ocrAttempted?: boolean; cause?: unknown },
  ) {
    super(message, options?.cause !== undefined ? { cause: options.cause } : undefined);
    this.name = "UnreadablePdfError";
    this.ocrAttempted = options?.ocrAttempted ?? false;
    Object.setPrototypeOf(this, UnreadablePdfError.prototype);
  }
}

export class PdfOcrUnavailableError extends Error {
  readonly code = "AI_UNAVAILABLE" as const;

  constructor(
    message = "Layanan AI untuk membaca PDF hasil pindai sedang tidak tersedia. Silakan coba lagi sebentar lagi.",
    options?: { cause?: unknown },
  ) {
    super(message, options?.cause !== undefined ? { cause: options.cause } : undefined);
    this.name = "PdfOcrUnavailableError";
    Object.setPrototypeOf(this, PdfOcrUnavailableError.prototype);
  }
}

function isOcrServiceUnavailableError(err: unknown): boolean {
  if (!err) {
    return false;
  }
  if (
    err instanceof PdfOcrUnavailableError ||
    (err instanceof Error && err.name === "PdfOcrUnavailableError")
  ) {
    return true;
  }
  if (isRetryableGeminiError(err)) {
    return true;
  }
  if (err instanceof Error) {
    return /\b(GEMINI_API_KEY|API_KEY_INVALID|PERMISSION_DENIED|UNAUTHENTICATED|AI_UNAVAILABLE|quota|rate\s*limit)\b/i.test(
      err.message,
    );
  }
  return false;
}

export interface ExtractPdfTextOptions {
  ocrFallbackFn?: (pdfBase64: string) => Promise<string>;
  allowGeminiOcr?: boolean;
  geminiClient?: GeminiClientLike;
  geminiApiKey?: string;
  geminiModel?: string;
  maxChars?: number;
  parseTimeoutMs?: number;
}

export interface ExtractedPdfTextResult {
  rawText: string;
  pageCount: number;
  usedOcrFallback: boolean;
  ocrAttempted: boolean;
  charCount: number;
  fileSha256: string;
}

export function validatePdfMagicBytes(buffer: Uint8Array): boolean {
  if (
    !(buffer instanceof Uint8Array) ||
    buffer.byteLength < 5 ||
    buffer.byteLength > MAX_CV_PDF_BYTES
  ) {
    return false;
  }

  let offset = 0;
  if (buffer.byteLength >= 3 && buffer[0] === 0xef && buffer[1] === 0xbb && buffer[2] === 0xbf) {
    offset = 3;
  } else {
    while (
      offset < 3 &&
      offset < buffer.byteLength &&
      (buffer[offset] === 0x20 ||
        buffer[offset] === 0x09 ||
        buffer[offset] === 0x0a ||
        buffer[offset] === 0x0d)
    ) {
      offset++;
    }
  }

  if (offset + PDF_MAGIC_BYTES.length > 8 || offset + PDF_MAGIC_BYTES.length > buffer.byteLength) {
    return false;
  }

  for (let i = 0; i < PDF_MAGIC_BYTES.length; i++) {
    if (buffer[offset + i] !== PDF_MAGIC_BYTES[i]) {
      return false;
    }
  }

  return true;
}

export function computeBufferSha256(buffer: Uint8Array): string {
  return createHash("sha256").update(buffer).digest("hex");
}

export function sanitizeExtractedCvText(
  text: string,
  maxChars: number = DEFAULT_MAX_PDF_TEXT_CHARS,
): string {
  if (!text || maxChars <= 0) {
    return "";
  }

  let cleaned = "";
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (
      code === 0 ||
      (code < 32 && code !== 9 && code !== 10 && code !== 13) ||
      (code >= 0x7f && code <= 0x9f)
    ) {
      cleaned += " ";
    } else {
      cleaned += text[i];
    }
  }

  const normalized = cleaned
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => line.replace(/[ \t\f\v]+/g, " ").trim())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  if (normalized.length <= maxChars) {
    return normalized;
  }

  return normalized.slice(0, maxChars).trimEnd();
}

async function destroyPdfProxy(pdf: PDFDocumentProxy | undefined): Promise<void> {
  if (!pdf) {
    return;
  }
  try {
    const maybeLoadingTask = pdf.loadingTask;
    if (maybeLoadingTask && typeof maybeLoadingTask.destroy === "function") {
      await Promise.resolve(maybeLoadingTask.destroy());
      return;
    }
    if ("destroy" in pdf && typeof pdf.destroy === "function") {
      await Promise.resolve(pdf.destroy());
    }
  } catch {
    // Best-effort cleanup of PDF.js document/worker resources.
  }
}

async function extractDigitalPdfWithTimeout(
  bufferCopy: Uint8Array,
  parseTimeoutMs: number,
): Promise<{ pageCount: number; digitalText: string }> {
  let pdf: PDFDocumentProxy | undefined;
  let timedOut = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const parsePromise = (async () => {
    const loadedPdf = await getDocumentProxy(bufferCopy);
    if (timedOut) {
      await destroyPdfProxy(loadedPdf);
      throw new Error("PDF_PARSE_TIMEOUT");
    }
    pdf = loadedPdf;

    const totalPages = loadedPdf.numPages;
    if (!Number.isInteger(totalPages) || totalPages < 1) {
      throw new UnreadablePdfError();
    }
    if (totalPages > MAX_CV_PDF_PAGES) {
      throw new UnreadablePdfError(
        `Dokumen CV melebihi batas maksimal ${MAX_CV_PDF_PAGES} halaman. Ringkas CV-mu lalu unggah ulang.`,
      );
    }

    const pageTexts: string[] = [];
    for (let pageNumber = 1; pageNumber <= totalPages; pageNumber += 1) {
      if (timedOut) {
        throw new Error("PDF_PARSE_TIMEOUT");
      }
      const page = await loadedPdf.getPage(pageNumber);
      const content = await page.getTextContent();
      let pageText = "";
      for (const item of content.items) {
        if ("str" in item && typeof item.str === "string") {
          pageText += item.str + (item.hasEOL ? "\n" : "");
        }
      }
      pageTexts.push(pageText);
    }

    const digitalText = pageTexts
      .join("\n")
      .replace(/[^\S\n]+/g, " ")
      .replace(/ ?\n ?/g, "\n")
      .replace(/\n{3,}/g, "\n\n");

    return { pageCount: totalPages, digitalText };
  })();

  parsePromise.catch(() => undefined);

  const timeoutPromise = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      timedOut = true;
      reject(new Error("PDF_PARSE_TIMEOUT"));
    }, parseTimeoutMs);
  });

  try {
    return await Promise.race([parsePromise, timeoutPromise]);
  } finally {
    clearTimeout(timer);
    await destroyPdfProxy(pdf);
  }
}

export async function extractTextFromPdfBuffer(
  buffer: Uint8Array,
  options: ExtractPdfTextOptions = {},
): Promise<ExtractedPdfTextResult> {
  if (!(buffer instanceof Uint8Array) || buffer.byteLength === 0) {
    throw new InvalidPdfError("File PDF kosong atau tidak ditemukan.");
  }

  if (buffer.byteLength > MAX_CV_PDF_BYTES) {
    throw new InvalidPdfError("Ukuran file PDF melebihi batas maksimal 3 MB.");
  }

  if (!validatePdfMagicBytes(buffer)) {
    throw new InvalidPdfError("File bukan dokumen PDF yang valid.");
  }

  const maxChars = options.maxChars ?? DEFAULT_MAX_PDF_TEXT_CHARS;
  const rawTimeout = options.parseTimeoutMs ?? DEFAULT_PDF_PARSE_TIMEOUT_MS;
  const parseTimeoutMs =
    Number.isFinite(rawTimeout) && rawTimeout > 0 ? rawTimeout : DEFAULT_PDF_PARSE_TIMEOUT_MS;
  const fileSha256 = computeBufferSha256(buffer);

  let pageCount = 0;
  let digitalText = "";

  try {
    const bufferCopy = new Uint8Array(buffer);
    const parsed = await extractDigitalPdfWithTimeout(bufferCopy, parseTimeoutMs);
    pageCount = parsed.pageCount;
    digitalText = parsed.digitalText;
  } catch (err) {
    if (err instanceof UnreadablePdfError) {
      throw err;
    }
    throw new UnreadablePdfError(undefined, { cause: err });
  }

  let rawText = sanitizeExtractedCvText(digitalText, maxChars);
  let usedOcrFallback = false;
  let ocrAttempted = false;

  const canRunOcr = Boolean(options.ocrFallbackFn) || options.allowGeminiOcr === true;

  if (rawText.length < MIN_EXTRACTED_PDF_CHARS && canRunOcr) {
    const pdfBase64 = Buffer.from(buffer.buffer, buffer.byteOffset, buffer.byteLength).toString(
      "base64",
    );

    const ocrFallbackFn =
      options.ocrFallbackFn ??
      ((base64: string) => {
        const client =
          options.geminiClient ??
          (options.geminiApiKey ? createGeminiClient(options.geminiApiKey) : undefined);
        return extractPdfTextViaGeminiOcr(
          base64,
          client,
          options.geminiModel ? { model: options.geminiModel } : undefined,
        );
      });

    ocrAttempted = true;
    try {
      const ocrRawText = await ocrFallbackFn(pdfBase64);
      const sanitizedOcr = sanitizeExtractedCvText(ocrRawText, maxChars);
      if (sanitizedOcr.length > rawText.length) {
        rawText = sanitizedOcr;
        usedOcrFallback = true;
      }
    } catch (err) {
      if (rawText.length < MIN_READABLE_PDF_CHARS) {
        if (isOcrServiceUnavailableError(err)) {
          throw err instanceof PdfOcrUnavailableError
            ? err
            : new PdfOcrUnavailableError(undefined, { cause: err });
        }
        throw new UnreadablePdfError(undefined, { ocrAttempted: true, cause: err });
      }
    }
  }

  if (rawText.length < MIN_READABLE_PDF_CHARS) {
    throw new UnreadablePdfError(undefined, { ocrAttempted });
  }

  return {
    rawText,
    pageCount: Math.max(1, pageCount),
    usedOcrFallback,
    ocrAttempted,
    charCount: rawText.length,
    fileSha256,
  };
}
