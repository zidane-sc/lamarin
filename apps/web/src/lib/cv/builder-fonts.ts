"use client";

import { type BuilderPdfFonts, renderBuilderCvPdfBytes } from "@lamarin/ai/cv-builder-client";
import type { CvBuilderDocument } from "@lamarin/db";

let cachedFontsPromise: Promise<BuilderPdfFonts> | null = null;

async function fetchFontBytes(path: string): Promise<Uint8Array> {
  const response = await fetch(path, { cache: "force-cache" });
  if (!response.ok) {
    throw new Error(`Gagal memuat font PDF (${path}: HTTP ${response.status}).`);
  }
  const buffer = await response.arrayBuffer();
  return new Uint8Array(buffer);
}

export async function loadBuilderPdfFonts(): Promise<BuilderPdfFonts> {
  if (!cachedFontsPromise) {
    cachedFontsPromise = Promise.all([
      fetchFontBytes("/fonts/cv/LiberationSans-Regular.ttf"),
      fetchFontBytes("/fonts/cv/LiberationSans-Bold.ttf"),
      fetchFontBytes("/fonts/cv/LiberationSans-Italic.ttf"),
    ])
      .then(([regular, bold, italic]) => ({
        regular,
        bold,
        italic,
      }))
      .catch((err) => {
        cachedFontsPromise = null;
        throw err;
      });
  }
  return cachedFontsPromise;
}

function sanitizeFileSegment(raw: string, fallback: string): string {
  const ascii = raw
    .normalize("NFKD")
    .replace(/[^a-zA-Z0-9\s_-]+/g, "")
    .trim()
    .replace(/\s+/g, "_")
    .slice(0, 40);
  return ascii.length > 0 ? ascii : fallback;
}

export function buildBuilderPdfFilename(doc: CvBuilderDocument): string {
  const namePart = sanitizeFileSegment(doc.identity.fullName, "Kandidat");
  const rolePart = doc.targetRole?.trim() ? `_${sanitizeFileSegment(doc.targetRole, "")}` : "";
  return `CV_ATS_${namePart}${rolePart}.pdf`;
}

export async function generateAndDownloadBuilderPdf(doc: CvBuilderDocument): Promise<string> {
  const fonts = await loadBuilderPdfFonts();
  const bytes = await renderBuilderCvPdfBytes(doc, fonts);
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const blob = new Blob([copy.buffer], { type: "application/pdf" });
  const objectUrl = URL.createObjectURL(blob);
  const filename = buildBuilderPdfFilename(doc);

  try {
    const anchor = document.createElement("a");
    anchor.href = objectUrl;
    anchor.download = filename;
    anchor.style.display = "none";
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
  } finally {
    window.setTimeout(() => {
      URL.revokeObjectURL(objectUrl);
    }, 1_500);
  }

  return filename;
}
