import { createHash } from "node:crypto";
import { extractText } from "unpdf";
import { createGeminiClient, type GeminiClientLike } from "../provider/gemini";
import { isRetryableGeminiError } from "../provider/retry";
import { extractPdfTextViaGeminiOcr } from "./cv-analyzer";

export const MAX_CV_PDF_BYTES = 3 * 1024 * 1024;
export const MAX_CV_PDF_PAGES = 15;
export const MIN_EXTRACTED_PDF_CHARS = 120;
export const MIN_READABLE_PDF_CHARS = 40;
export const DEFAULT_MAX_PDF_TEXT_CHARS = 12_000;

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

  constructor(
    message = "Teks di dalam PDF tidak dapat terbaca. Pastikan file CV jelas dan tidak terkunci kata sandi.",
  ) {
    super(message);
    this.name = "UnreadablePdfError";
    Object.setPrototypeOf(this, UnreadablePdfError.prototype);
  }
}

export class PdfOcrUnavailableError extends Error {
  readonly code = "AI_UNAVAILABLE" as const;

  constructor(
    message = "Layanan AI untuk membaca PDF hasil pindai sedang tidak tersedia. Silakan coba lagi sebentar lagi.",
  ) {
    super(message);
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
  maxChars?: number;
}

export interface ExtractedPdfTextResult {
  rawText: string;
  pageCount: number;
  usedOcrFallback: boolean;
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
  const fileSha256 = computeBufferSha256(buffer);

  let pageCount = 0;
  let digitalText = "";

  try {
    const bufferCopy = new Uint8Array(buffer);
    const extracted = await extractText(bufferCopy, { mergePages: true });
    pageCount = extracted.totalPages;
    digitalText = typeof extracted.text === "string" ? extracted.text : "";
  } catch (err) {
    if (
      err instanceof Error &&
      (err.name === "PasswordException" || /\bpassword\b/i.test(err.message))
    ) {
      throw new UnreadablePdfError();
    }
    digitalText = "";
  }

  if (pageCount > MAX_CV_PDF_PAGES) {
    throw new UnreadablePdfError(
      `Dokumen CV melebihi batas maksimal ${MAX_CV_PDF_PAGES} halaman. Ringkas CV-mu lalu unggah ulang.`,
    );
  }

  let rawText = sanitizeExtractedCvText(digitalText, maxChars);
  let usedOcrFallback = false;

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
        return extractPdfTextViaGeminiOcr(base64, client);
      });

    try {
      const ocrRawText = await ocrFallbackFn(pdfBase64);
      const sanitizedOcr = sanitizeExtractedCvText(ocrRawText, maxChars);
      if (sanitizedOcr.length > rawText.length) {
        rawText = sanitizedOcr;
        usedOcrFallback = true;
      }
      if (pageCount === 0 && rawText.length > 0) {
        pageCount = 1;
      }
    } catch (err) {
      if (rawText.length < MIN_READABLE_PDF_CHARS) {
        if (isOcrServiceUnavailableError(err)) {
          throw err instanceof PdfOcrUnavailableError ? err : new PdfOcrUnavailableError();
        }
        throw new UnreadablePdfError();
      }
    }
  }

  if (rawText.length < MIN_READABLE_PDF_CHARS) {
    throw new UnreadablePdfError();
  }

  return {
    rawText,
    pageCount: Math.max(1, pageCount),
    usedOcrFallback,
    charCount: rawText.length,
    fileSha256,
  };
}
