import type { PDFDocumentProxy, RenderTask } from "unpdf/pdfjs";

export const MAX_CLIENT_CV_PDF_BYTES = 3 * 1024 * 1024;
export const MAX_CLIENT_CV_PDF_PAGES = 15;
export const MIN_EMBEDDED_PDF_SAMPLE_CHARS = 120;

const PDF_MAGIC_BYTES = [0x25, 0x50, 0x44, 0x46, 0x2d] as const; // %PDF-

export function hasPdfMagicBytes(bytes: Uint8Array): boolean {
  if (!(bytes instanceof Uint8Array) || bytes.byteLength < 5) {
    return false;
  }

  let offset = 0;
  if (bytes.byteLength >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    offset = 3;
  } else {
    while (
      offset < 3 &&
      offset < bytes.byteLength &&
      (bytes[offset] === 0x20 ||
        bytes[offset] === 0x09 ||
        bytes[offset] === 0x0a ||
        bytes[offset] === 0x0d)
    ) {
      offset += 1;
    }
  }

  if (offset + PDF_MAGIC_BYTES.length > 8 || offset + PDF_MAGIC_BYTES.length > bytes.byteLength) {
    return false;
  }

  for (let i = 0; i < PDF_MAGIC_BYTES.length; i += 1) {
    if (bytes[offset + i] !== PDF_MAGIC_BYTES[i]) {
      return false;
    }
  }

  return true;
}

export async function validatePdfFileHeader(file: Blob): Promise<boolean> {
  if (file.size < 5) {
    return false;
  }
  const slice = file.slice(0, 16);
  const buffer = await slice.arrayBuffer();
  return hasPdfMagicBytes(new Uint8Array(buffer));
}

export type PdfValidationFailureReason =
  | "invalid_header"
  | "password"
  | "too_many_pages"
  | "corrupt";

export type PdfInspectionResult =
  | {
      ok: true;
      pageCount: number;
      sampleCharCount: number;
      hasEmbeddedText: boolean;
      needsOcrFallback: boolean;
    }
  | {
      ok: false;
      reason: PdfValidationFailureReason;
      message: string;
      pageCount?: number;
    };

export async function loadClientPdfDocument(bytes: Uint8Array): Promise<PDFDocumentProxy> {
  if (!hasPdfMagicBytes(bytes)) {
    const err = new Error("Isi file bukan dokumen PDF yang valid.");
    err.name = "InvalidPdfHeaderError";
    throw err;
  }

  // Browser-only 1.7 MB PDF.js bundle: defer loading until client PDF preview runs and avoid SSR execution.
  const pdfjs = await import("unpdf/pdfjs");
  const loadingTask = pdfjs.getDocument({
    data: new Uint8Array(bytes),
    useSystemFonts: true,
    useWasm: false,
    isOffscreenCanvasSupported: false,
    isImageDecoderSupported: false,
    verbosity: pdfjs.VerbosityLevel?.ERRORS ?? 0,
  });

  return await loadingTask.promise;
}

export function classifyPdfLoadError(err: unknown): {
  reason: PdfValidationFailureReason;
  message: string;
} {
  const name = err instanceof Error ? err.name : "";
  const message = err instanceof Error ? err.message : "";

  if (name === "InvalidPdfHeaderError") {
    return {
      reason: "invalid_header",
      message: "File yang dipilih bukan dokumen PDF asli. Pastikan hasil ekspor berformat .pdf.",
    };
  }

  if (name === "PasswordException" || /password/i.test(message)) {
    return {
      reason: "password",
      message:
        "File PDF ini dilindungi kata sandi. Hapus kunci kata sandi terlebih dahulu sebelum mengunggah.",
    };
  }

  return {
    reason: "corrupt",
    message:
      "Dokumen PDF tidak dapat dibuka atau rusak. Coba ekspor ulang sebagai PDF standar dari editor CV-mu.",
  };
}

export async function inspectLoadedPdfDocument(
  doc: PDFDocumentProxy,
): Promise<PdfInspectionResult> {
  const pageCount = doc.numPages;

  if (!Number.isInteger(pageCount) || pageCount < 1) {
    return {
      ok: false,
      reason: "corrupt",
      message: "Dokumen PDF tidak memiliki halaman yang terbaca.",
    };
  }

  if (pageCount > MAX_CLIENT_CV_PDF_PAGES) {
    return {
      ok: false,
      reason: "too_many_pages",
      pageCount,
      message: `Dokumen CV memiliki ${pageCount} halaman (maksimal ${MAX_CLIENT_CV_PDF_PAGES} halaman). Ringkas CV terlebih dahulu sebelum diunggah.`,
    };
  }

  let sampleCharCount = 0;
  const pagesToSample = Math.min(pageCount, 3);

  try {
    for (let pageNumber = 1; pageNumber <= pagesToSample; pageNumber += 1) {
      const page = await doc.getPage(pageNumber);
      const textContent = await page.getTextContent();
      for (const item of textContent.items) {
        if ("str" in item && typeof item.str === "string") {
          const compact = item.str.replace(/\s+/g, "");
          sampleCharCount += compact.length;
        }
      }
      if (sampleCharCount >= MIN_EMBEDDED_PDF_SAMPLE_CHARS) {
        break;
      }
    }
  } catch {
    // Some Canva/scanned PDFs may still render cleanly even if text extraction skips an item.
    sampleCharCount = 0;
  }

  const hasEmbeddedText = sampleCharCount >= MIN_EMBEDDED_PDF_SAMPLE_CHARS;

  return {
    ok: true,
    pageCount,
    sampleCharCount,
    hasEmbeddedText,
    needsOcrFallback: !hasEmbeddedText,
  };
}

export async function destroyClientPdfDocument(
  doc: PDFDocumentProxy | null | undefined,
): Promise<void> {
  if (!doc) {
    return;
  }
  try {
    if (doc.loadingTask && typeof doc.loadingTask.destroy === "function") {
      await Promise.resolve(doc.loadingTask.destroy());
      return;
    }
    if ("destroy" in doc && typeof doc.destroy === "function") {
      await Promise.resolve(doc.destroy());
    }
  } catch {
    // Best-effort PDF.js cleanup.
  }
}

const MAX_CANVAS_RENDER_PIXELS = 12_000_000;

export async function renderPdfPageToCanvas(params: {
  doc: PDFDocumentProxy;
  pageNumber: number;
  canvas: HTMLCanvasElement;
  targetCssWidth: number;
  devicePixelRatio?: number;
  previousTask?: RenderTask | null;
  signal?: AbortSignal;
  onTaskCreated?: (task: RenderTask) => void;
}): Promise<RenderTask | null> {
  const { doc, pageNumber, canvas, targetCssWidth, previousTask, signal, onTaskCreated } = params;

  if (previousTask) {
    try {
      previousTask.cancel();
    } catch {
      // Ignore cancellation errors on completed tasks.
    }
  }

  if (signal?.aborted || pageNumber < 1 || pageNumber > doc.numPages) {
    return null;
  }

  const page = await doc.getPage(pageNumber);
  if (signal?.aborted) {
    return null;
  }

  const baseViewport = page.getViewport({ scale: 1 });
  const safeTargetWidth = Math.max(48, targetCssWidth);
  const cssScale = safeTargetWidth / Math.max(1, baseViewport.width);
  const dpr = Math.min(Math.max(params.devicePixelRatio ?? 1, 1), 2.5);

  let effectiveScale = cssScale * dpr;
  let renderViewport = page.getViewport({ scale: effectiveScale });
  const rawArea = renderViewport.width * renderViewport.height;
  if (rawArea > MAX_CANVAS_RENDER_PIXELS) {
    effectiveScale *= Math.sqrt(MAX_CANVAS_RENDER_PIXELS / rawArea);
    renderViewport = page.getViewport({ scale: effectiveScale });
  }

  const pixelWidth = Math.max(1, Math.floor(renderViewport.width));
  const pixelHeight = Math.max(1, Math.floor(renderViewport.height));

  canvas.width = pixelWidth;
  canvas.height = pixelHeight;

  const renderTask = page.render({
    canvas,
    viewport: renderViewport,
    background: "#FFFFFF",
  });
  onTaskCreated?.(renderTask);

  const onAbort = () => {
    try {
      renderTask.cancel();
    } catch {
      // Ignore cancellation errors on completed tasks.
    }
  };
  signal?.addEventListener("abort", onAbort, { once: true });

  try {
    if (signal?.aborted) {
      onAbort();
    }
    await renderTask.promise;
    return signal?.aborted ? null : renderTask;
  } catch (err) {
    if (signal?.aborted || (err instanceof Error && err.name === "RenderingCancelledException")) {
      return null;
    }
    throw err;
  } finally {
    signal?.removeEventListener("abort", onAbort);
  }
}
