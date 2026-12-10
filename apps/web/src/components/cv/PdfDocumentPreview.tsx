"use client";

import {
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  FileText,
  Maximize2,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { PDFDocumentProxy, RenderTask } from "unpdf/pdfjs";
import { Button, buttonVariants } from "@/components/ui/Button";
import { Chip } from "@/components/ui/Chip";
import { cn } from "@/components/ui/cn";
import { SkeletonBox } from "@/components/ui/Skeleton";
import {
  classifyPdfLoadError,
  destroyClientPdfDocument,
  inspectLoadedPdfDocument,
  loadClientPdfDocument,
  type PdfInspectionResult,
  renderPdfPageToCanvas,
} from "@/lib/cv/pdf-preview";

export type PdfPreviewSource =
  | {
      kind: "file";
      file: File;
    }
  | {
      kind: "remote";
      cvId: string;
      fileName?: string | null;
      hasStoredFile?: boolean;
      cachedBytes?: Uint8Array | null;
      loadBytes?: () => Promise<Uint8Array>;
      onBytesLoaded?: (cvId: string, bytes: Uint8Array) => void;
    };

export interface PdfDocumentPreviewProps {
  source: PdfPreviewSource;
  variant: "compact" | "thumbnail" | "panel" | "modal";
  onInspectionResult?: (result: PdfInspectionResult) => void;
  onExpand?: () => void;
  onSwitchToRawText?: () => void;
  openTabUrl?: string | null;
  downloadUrl?: string | null;
  className?: string;
}

interface PdfPageCanvasProps {
  doc: PDFDocumentProxy;
  pageNumber: number;
  targetCssWidth: number;
  className?: string;
  lazy?: boolean;
}

function PdfPageCanvas({
  doc,
  pageNumber,
  targetCssWidth,
  className,
  lazy = false,
}: PdfPageCanvasProps) {
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const renderTaskRef = useRef<RenderTask | null>(null);
  const activeRenderPromiseRef = useRef<Promise<void> | null>(null);

  const [visibleTarget, setVisibleTarget] = useState<{
    doc: PDFDocumentProxy;
    pageNumber: number;
  } | null>(null);
  const [paintedTarget, setPaintedTarget] = useState<{
    doc: PDFDocumentProxy;
    pageNumber: number;
  } | null>(null);
  const [isRendering, setIsRendering] = useState(true);
  const [pageError, setPageError] = useState(false);

  const isVisible =
    !lazy || (visibleTarget?.doc === doc && visibleTarget?.pageNumber === pageNumber);
  const hasPainted = paintedTarget?.doc === doc && paintedTarget?.pageNumber === pageNumber;

  useEffect(() => {
    if (!lazy) {
      return;
    }
    const el = wrapperRef.current;
    if (!el || typeof IntersectionObserver === "undefined") {
      setVisibleTarget({ doc, pageNumber });
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setVisibleTarget({ doc, pageNumber });
          observer.disconnect();
        }
      },
      { rootMargin: "240px 0px" },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [doc, lazy, pageNumber]);

  useEffect(() => {
    if (!isVisible) {
      return;
    }
    const canvas = canvasRef.current;
    if (!canvas) {
      return;
    }

    const priorController = abortControllerRef.current;
    const priorTask = renderTaskRef.current;
    const priorPromise = activeRenderPromiseRef.current;

    if (priorController) {
      priorController.abort();
    }
    if (priorTask) {
      try {
        priorTask.cancel();
      } catch {
        // Ignore cancellation errors on completed tasks.
      }
      renderTaskRef.current = null;
    }

    const controller = new AbortController();
    abortControllerRef.current = controller;

    let localTask: RenderTask | null = null;
    let runPromise: Promise<void> | null = null;
    let settled = false;

    setIsRendering(true);
    setPageError(false);

    const dpr = typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1;

    runPromise = (async () => {
      try {
        if (priorPromise) {
          try {
            await priorPromise;
          } catch {
            // Prior render failed or cancelled before this render started.
          }
        }

        if (controller.signal.aborted) {
          return;
        }

        const completedTask = await renderPdfPageToCanvas({
          doc,
          pageNumber,
          canvas,
          targetCssWidth,
          devicePixelRatio: dpr,
          previousTask: null,
          signal: controller.signal,
          onTaskCreated: (task) => {
            localTask = task;
            if (controller.signal.aborted) {
              try {
                task.cancel();
              } catch {
                // Ignore cancellation errors.
              }
              return;
            }
            if (abortControllerRef.current === controller) {
              renderTaskRef.current = task;
            }
          },
        });

        if (controller.signal.aborted) {
          return;
        }

        if (completedTask === null) {
          setIsRendering(false);
          return;
        }

        setPaintedTarget({ doc, pageNumber });
        setIsRendering(false);
        setPageError(false);
      } catch (err) {
        if (
          controller.signal.aborted ||
          (err instanceof Error && err.name === "RenderingCancelledException")
        ) {
          return;
        }
        setIsRendering(false);
        setPageError(true);
      } finally {
        settled = true;
        if (localTask && renderTaskRef.current === localTask) {
          renderTaskRef.current = null;
        }
        if (abortControllerRef.current === controller) {
          abortControllerRef.current = null;
        }
        if (runPromise && activeRenderPromiseRef.current === runPromise) {
          activeRenderPromiseRef.current = null;
        }
      }
    })();

    if (!settled) {
      activeRenderPromiseRef.current = runPromise;
    }

    return () => {
      controller.abort();
      const taskToCancel =
        localTask ?? (abortControllerRef.current === controller ? renderTaskRef.current : null);
      if (taskToCancel) {
        try {
          taskToCancel.cancel();
        } catch {
          // Ignore cancellation errors on unmount.
        }
        if (renderTaskRef.current === taskToCancel) {
          renderTaskRef.current = null;
        }
      }
    };
  }, [doc, isVisible, pageNumber, targetCssWidth]);

  return (
    <div
      ref={wrapperRef}
      className={cn("relative overflow-hidden bg-white", className)}
      style={
        lazy && !hasPainted && !pageError
          ? { minHeight: Math.round(targetCssWidth * Math.SQRT2) }
          : undefined
      }
    >
      {isRendering && !pageError ? (
        <div
          aria-hidden="true"
          className="absolute inset-0 flex items-center justify-center bg-[#F8FAFC]"
        >
          <div className="h-6 w-6 rounded-full border-2 border-[#99F6E4] border-t-[#0F766E] motion-safe:animate-spin" />
        </div>
      ) : null}
      {pageError ? (
        <div className="flex min-h-[160px] items-center justify-center p-4 text-center text-xs text-[#BE123C]">
          Gagal merender halaman <span className="tnum-strict ml-1">{pageNumber}</span>.
        </div>
      ) : null}
      <canvas
        ref={canvasRef}
        aria-label={`Halaman ${pageNumber} dokumen PDF CV`}
        className={cn("block h-auto w-full", pageError ? "hidden" : "")}
      />
    </div>
  );
}

export function PdfDocumentPreview({
  source,
  variant,
  onInspectionResult,
  onExpand,
  onSwitchToRawText,
  openTabUrl,
  downloadUrl,
  className,
}: PdfDocumentPreviewProps) {
  const remoteCachedBytes = source.kind === "remote" ? source.cachedBytes : undefined;
  const hasRemoteCachedBytes = Boolean(remoteCachedBytes && remoteCachedBytes.byteLength > 0);
  const shouldDeferInitialLoad =
    variant === "thumbnail" && source.kind === "remote" && !hasRemoteCachedBytes;

  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null);
  const [inspection, setInspection] = useState<PdfInspectionResult | null>(null);
  const [isLoading, setIsLoading] = useState(!shouldDeferInitialLoad);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [currentPage, setCurrentPage] = useState(1);
  const [zoomFactor, setZoomFactor] = useState(1);
  const [localBlobUrl, setLocalBlobUrl] = useState<string | null>(null);
  const [stageInnerWidth, setStageInnerWidth] = useState(0);

  const viewportRef = useRef<HTMLDivElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);

  const onInspectionRef = useRef(onInspectionResult);
  onInspectionRef.current = onInspectionResult;

  const remoteCachedBytesRef = useRef(remoteCachedBytes);
  remoteCachedBytesRef.current = remoteCachedBytes;

  const remoteCvId = source.kind === "remote" ? source.cvId : null;
  const remoteHasStoredFile = source.kind === "remote" ? source.hasStoredFile : undefined;
  const remoteLoadBytes = source.kind === "remote" ? source.loadBytes : undefined;
  const remoteLoadBytesRef = useRef(remoteLoadBytes);
  remoteLoadBytesRef.current = remoteLoadBytes;

  const remoteOnBytesLoaded = source.kind === "remote" ? source.onBytesLoaded : undefined;
  const remoteOnBytesLoadedRef = useRef(remoteOnBytesLoaded);
  remoteOnBytesLoadedRef.current = remoteOnBytesLoaded;

  const localFile = source.kind === "file" ? source.file : null;

  useEffect(() => {
    if (!localFile) {
      setLocalBlobUrl(null);
      return;
    }
    const blob =
      localFile.type === "application/pdf"
        ? localFile
        : new Blob([localFile], { type: "application/pdf" });
    const url = URL.createObjectURL(blob);
    setLocalBlobUrl(url);
    return () => {
      URL.revokeObjectURL(url);
    };
  }, [localFile]);

  useEffect(() => {
    if (variant !== "panel" && variant !== "modal") {
      return;
    }

    const viewport = viewportRef.current;
    const stage = stageRef.current;
    if (!viewport || !stage) {
      return;
    }

    const measure = () => {
      const clientWidth = viewport.clientWidth;
      if (clientWidth <= 0) {
        return;
      }
      const style = window.getComputedStyle(stage);
      const padLeft = Number.parseFloat(style.paddingLeft) || 0;
      const padRight = Number.parseFloat(style.paddingRight) || 0;
      const nextWidth = Math.max(120, clientWidth - Math.ceil(padLeft + padRight));
      setStageInnerWidth((prev) => (prev === nextWidth ? prev : nextWidth));
    };

    measure();

    const resizeObserver =
      typeof ResizeObserver !== "undefined" ? new ResizeObserver(() => measure()) : null;
    resizeObserver?.observe(viewport);
    window.addEventListener("resize", measure);

    return () => {
      resizeObserver?.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [variant]);

  useEffect(() => {
    let cancelled = false;
    let loadedDoc: PDFDocumentProxy | null = null;

    setCurrentPage(1);
    setZoomFactor(1);
    setLoadError(null);
    setInspection(null);
    setDoc(null);

    const initialCachedBytes = remoteCachedBytesRef.current;
    const hasUsableCache =
      hasRemoteCachedBytes && Boolean(initialCachedBytes && initialCachedBytes.byteLength > 0);

    if (source.kind === "remote" && remoteHasStoredFile === false && !hasUsableCache) {
      setIsLoading(false);
      setLoadError(
        "Berkas PDF asli tidak tersimpan untuk riwayat CV ini, tetapi teks hasil ekstrak tetap tersedia.",
      );
      return;
    }

    // Defer remote PDF download + 1.6 MB PDF.js initialization for small thumbnail cards
    // until the user explicitly opens the reader modal or PDF tab.
    if (variant === "thumbnail" && source.kind === "remote" && !hasUsableCache) {
      setIsLoading(false);
      return;
    }

    setIsLoading(true);

    void (async () => {
      try {
        let bytes: Uint8Array;

        if (localFile) {
          const buf = await localFile.arrayBuffer();
          bytes = new Uint8Array(buf);
        } else if (initialCachedBytes && initialCachedBytes.byteLength > 0) {
          bytes = initialCachedBytes;
        } else if (remoteLoadBytesRef.current) {
          bytes = await remoteLoadBytesRef.current();
        } else if (remoteCvId) {
          const res = await fetch(`/api/cv/${encodeURIComponent(remoteCvId)}/file`, {
            method: "GET",
            cache: "no-store",
          });
          if (!res.ok) {
            const errJson = (await res.json().catch(() => null)) as {
              error?: { message?: string };
            } | null;
            throw new Error(
              errJson?.error?.message ??
                (res.status === 404
                  ? "Berkas PDF asli tidak ditemukan di penyimpanan."
                  : "Gagal memuat pratinjau file PDF."),
            );
          }
          const buf = await res.arrayBuffer();
          bytes = new Uint8Array(buf);
          remoteOnBytesLoadedRef.current?.(remoteCvId, bytes);
        } else {
          throw new Error("Sumber PDF tidak tersedia.");
        }

        if (cancelled) {
          return;
        }

        let nextDoc: PDFDocumentProxy;
        try {
          nextDoc = await loadClientPdfDocument(bytes);
        } catch (pdfErr) {
          const classified = classifyPdfLoadError(pdfErr);
          const failure: PdfInspectionResult = {
            ok: false,
            reason: classified.reason,
            message: classified.message,
          };
          if (!cancelled) {
            setDoc(null);
            setInspection(failure);
            setLoadError(classified.message);
            setIsLoading(false);
            onInspectionRef.current?.(failure);
          }
          return;
        }

        if (cancelled) {
          await destroyClientPdfDocument(nextDoc);
          return;
        }

        loadedDoc = nextDoc;
        const inspected = await inspectLoadedPdfDocument(nextDoc);
        if (cancelled) {
          await destroyClientPdfDocument(nextDoc);
          loadedDoc = null;
          return;
        }

        setInspection(inspected);
        onInspectionRef.current?.(inspected);

        if (!inspected.ok) {
          if (inspected.reason !== "too_many_pages") {
            await destroyClientPdfDocument(nextDoc);
            loadedDoc = null;
            setDoc(null);
            setLoadError(inspected.message);
            setIsLoading(false);
            return;
          }

          setLoadError(inspected.message);
          setDoc(nextDoc);
          setIsLoading(false);
          return;
        }

        setDoc(nextDoc);
        setIsLoading(false);
      } catch (err) {
        if (!cancelled) {
          setDoc(null);
          setLoadError(
            err instanceof Error && err.message
              ? err.message
              : "Gagal memuat pratinjau dokumen PDF.",
          );
          setIsLoading(false);
        }
      }
    })();

    return () => {
      cancelled = true;
      if (loadedDoc) {
        void destroyClientPdfDocument(loadedDoc);
      }
    };
  }, [hasRemoteCachedBytes, localFile, remoteCvId, remoteHasStoredFile, source.kind, variant]);

  const pageCount = doc?.numPages ?? (inspection?.ok ? inspection.pageCount : 0);
  const resolvedOpenUrl = useMemo(() => {
    if (openTabUrl) {
      return openTabUrl;
    }
    return localBlobUrl;
  }, [localBlobUrl, openTabUrl]);

  const canExposeExternalLinks =
    !isLoading &&
    (Boolean(doc) || (inspection !== null && !inspection.ok && inspection.reason === "password"));
  const effectiveOpenTabUrl = canExposeExternalLinks ? resolvedOpenUrl : null;
  const effectiveDownloadUrl = canExposeExternalLinks ? (downloadUrl ?? null) : null;

  const handleZoomOut = useCallback(() => {
    setZoomFactor((prev) => Math.max(0.75, Math.round((prev - 0.15) * 100) / 100));
  }, []);

  const handleZoomIn = useCallback(() => {
    setZoomFactor((prev) => Math.min(1.8, Math.round((prev + 0.15) * 100) / 100));
  }, []);

  // Thumbnail variant (used in Active CV card)
  if (variant === "thumbnail") {
    if (isLoading) {
      return (
        <SkeletonBox
          className={cn(
            "h-[104px] w-[76px] shrink-0 rounded-lg border border-[#E5E7EB]",
            className,
          )}
        />
      );
    }

    if (!doc || loadError) {
      if (!loadError && remoteHasStoredFile !== false && onExpand) {
        return (
          <button
            type="button"
            onClick={onExpand}
            aria-label="Buka pratinjau penuh file PDF CV"
            className={cn(
              "group flex h-[104px] w-[76px] shrink-0 cursor-pointer flex-col items-center justify-center gap-1 rounded-lg border border-[#CBD5E1] bg-[#F8FAFC] p-2 text-center text-[#334155] transition-colors hover:border-[#0F766E] hover:bg-[#F0FDFA] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F766E]",
              className,
            )}
          >
            <FileText className="h-5 w-5 text-[#0F766E]" aria-hidden="true" />
            <span className="text-[10px] font-bold text-[#111827]">PDF</span>
            <span className="inline-flex items-center gap-0.5 text-[9.5px] font-semibold text-[#0F766E]">
              <Maximize2 className="h-2.5 w-2.5" aria-hidden="true" />
              <span>Lihat</span>
            </span>
          </button>
        );
      }
      return (
        <div
          className={cn(
            "flex h-[104px] w-[76px] shrink-0 flex-col items-center justify-center rounded-lg border border-[#E5E7EB] bg-[#EEF2F6] p-2 text-center text-[#5B6779]",
            className,
          )}
        >
          <FileText className="h-5 w-5 text-[#0F766E]" aria-hidden="true" />
          <span className="mt-1 text-[10px] font-semibold">PDF</span>
        </div>
      );
    }

    return (
      <button
        type="button"
        onClick={onExpand}
        aria-label="Buka pratinjau penuh file PDF CV"
        className={cn(
          "group relative h-[104px] w-[76px] shrink-0 cursor-pointer overflow-hidden rounded-lg border border-[#CBD5E1] bg-white text-left transition-colors hover:border-[#0F766E] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F766E]",
          className,
        )}
      >
        <PdfPageCanvas doc={doc} pageNumber={1} targetCssWidth={120} className="h-full w-full" />
        <span className="absolute inset-x-0 bottom-0 flex items-center justify-between bg-[#042F2E]/85 px-1.5 py-0.5 text-[10px] font-bold text-white">
          <span>
            <span className="tnum-strict">{pageCount}</span> hal
          </span>
          <Maximize2 className="h-2.5 w-2.5 text-[#99F6E4]" aria-hidden="true" />
        </span>
      </button>
    );
  }

  // Compact variant (used inside left upload card before analyzing)
  if (variant === "compact") {
    const isFatalCompactError =
      Boolean(loadError) &&
      (!doc || (inspection !== null && !inspection.ok && inspection.reason !== "too_many_pages"));

    return (
      <div className={cn("space-y-2.5", className)}>
        {inspection?.ok ? (
          <div className="flex flex-wrap items-center justify-center gap-1.5">
            <Chip variant="neutral">
              <span className="tnum-strict">{inspection.pageCount}</span>
              <span>Halaman</span>
            </Chip>
            {inspection.hasEmbeddedText ? (
              <Chip variant="match">
                <span>PDF Teks Terbaca</span>
              </Chip>
            ) : (
              <Chip variant="teal">
                <span>PDF Gambar / Pindai · Siap OCR AI</span>
              </Chip>
            )}
          </div>
        ) : null}

        {isLoading ? (
          <div className="overflow-hidden rounded-xl border border-[#E5E7EB] bg-[#EEF2F6] p-3">
            <SkeletonBox className="mx-auto h-[220px] w-full max-w-[260px] rounded-lg" />
            <p className="mt-2 text-center text-[11px] font-medium text-[#5B6779]">
              Memeriksa &amp; merender pratinjau halaman PDF...
            </p>
          </div>
        ) : isFatalCompactError ? (
          <div
            role="alert"
            className="space-y-2.5 rounded-xl border border-[#FECDD3] bg-[#FFF1F2] p-3 text-left text-xs font-medium text-[#BE123C]"
          >
            <div className="flex items-start gap-2">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="min-w-0 break-words">{loadError}</span>
            </div>
            {effectiveOpenTabUrl || effectiveDownloadUrl ? (
              <div className="flex flex-wrap items-center gap-2">
                {effectiveOpenTabUrl ? (
                  <a
                    href={effectiveOpenTabUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={buttonVariants({
                      variant: "secondary",
                      size: "sm",
                      className: "min-h-[44px] sm:min-h-[36px]",
                    })}
                  >
                    <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Tab Baru</span>
                  </a>
                ) : null}
                {effectiveDownloadUrl ? (
                  <a
                    href={effectiveDownloadUrl}
                    className={buttonVariants({
                      variant: "soft",
                      size: "sm",
                      className: "min-h-[44px] sm:min-h-[36px]",
                    })}
                  >
                    <Download className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Unduh PDF</span>
                  </a>
                ) : null}
              </div>
            ) : null}
          </div>
        ) : doc ? (
          <div className="overflow-hidden rounded-xl border border-[#E5E7EB] bg-[#EEF2F6]">
            {loadError ? (
              <div
                role="alert"
                className="flex items-start gap-2 border-b border-[#FECDD3] bg-[#FFF1F2] px-3 py-2.5 text-left text-xs font-medium text-[#BE123C]"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span className="min-w-0 break-words">{loadError}</span>
              </div>
            ) : null}

            <div className="max-h-[320px] overflow-y-auto p-3">
              <div className="mx-auto w-full max-w-[300px] overflow-hidden rounded-md bg-white shadow-card">
                <PdfPageCanvas doc={doc} pageNumber={currentPage} targetCssWidth={420} />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E5E7EB] bg-white px-3 py-2">
              <div className="flex items-center gap-1">
                {pageCount > 1 ? (
                  <>
                    <button
                      type="button"
                      disabled={currentPage <= 1}
                      onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                      aria-label="Halaman PDF sebelumnya"
                      className="inline-flex h-11 w-11 cursor-pointer items-center justify-center rounded-lg border border-[#E5E7EB] bg-[#F9FAFB] text-[#334155] hover:bg-[#EEF2F6] disabled:cursor-not-allowed disabled:opacity-40 sm:h-9 sm:w-9"
                    >
                      <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                    </button>
                    <span className="px-1.5 text-xs font-semibold text-[#334155]">
                      <span className="tnum-strict">{currentPage}</span>
                      <span> / </span>
                      <span className="tnum-strict">{pageCount}</span>
                    </span>
                    <button
                      type="button"
                      disabled={currentPage >= pageCount}
                      onClick={() => setCurrentPage((p) => Math.min(pageCount, p + 1))}
                      aria-label="Halaman PDF berikutnya"
                      className="inline-flex h-11 w-11 cursor-pointer items-center justify-center rounded-lg border border-[#E5E7EB] bg-[#F9FAFB] text-[#334155] hover:bg-[#EEF2F6] disabled:cursor-not-allowed disabled:opacity-40 sm:h-9 sm:w-9"
                    >
                      <ChevronRight className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </>
                ) : (
                  <span className="text-xs font-medium text-[#5B6779]">
                    Halaman <span className="tnum-strict font-semibold text-[#111827]">1</span>
                  </span>
                )}
              </div>

              <div className="flex items-center gap-1.5">
                {effectiveOpenTabUrl ? (
                  <a
                    href={effectiveOpenTabUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={buttonVariants({
                      variant: "secondary",
                      size: "sm",
                      className: "min-h-[44px] sm:min-h-[36px]",
                    })}
                  >
                    <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Tab Baru</span>
                  </a>
                ) : null}
                {onExpand ? (
                  <Button
                    type="button"
                    variant="soft"
                    size="sm"
                    onClick={onExpand}
                    className="min-h-[44px] sm:min-h-[36px]"
                  >
                    <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Perbesar</span>
                  </Button>
                ) : null}
              </div>
            </div>
          </div>
        ) : null}
      </div>
    );
  }

  // Panel / Modal variants (full multi-page reader with zoom & actions)
  const showExpand = variant === "panel" && Boolean(onExpand) && Boolean(doc);
  const hasToolbarMetadata = pageCount > 0 || Boolean(inspection?.ok);
  const hasExternalLinks = Boolean(effectiveOpenTabUrl || effectiveDownloadUrl);
  const hasToolbarControls = Boolean(doc) || hasExternalLinks || showExpand;
  const showToolbar = hasToolbarMetadata || hasToolbarControls;

  const isStageMeasuredAndLoaded = Boolean(doc) && stageInnerWidth > 0 && !isLoading;
  const pageCssWidth =
    stageInnerWidth > 0 ? Math.max(120, Math.floor(stageInnerWidth * zoomFactor)) : 0;

  return (
    <div
      className={cn(
        "flex min-h-0 flex-col bg-[#EEF2F6]",
        variant === "panel" ? "overflow-hidden rounded-xl border border-[#E5E7EB]" : "flex-1",
        className,
      )}
    >
      {/* Reader Controls Toolbar */}
      {showToolbar ? (
        <div
          className={cn(
            "flex flex-col gap-2 border-b border-[#E5E7EB] bg-[#F9FAFB] px-3 py-2.5 md:flex-row md:flex-wrap md:items-center md:justify-between",
            variant === "modal" ? "sm:px-4" : "",
          )}
        >
          <div
            className={cn(
              "flex gap-2",
              showExpand
                ? "flex-col md:flex-1 md:flex-row md:flex-wrap md:items-center md:justify-between"
                : "flex-wrap items-center justify-between md:flex-1",
            )}
          >
            {hasToolbarMetadata ? (
              <div
                className={cn(
                  "flex text-xs text-[#334155]",
                  !showExpand
                    ? "flex-col items-start gap-1 sm:flex-row sm:flex-wrap sm:items-center sm:gap-2"
                    : "flex-wrap items-center gap-2",
                )}
              >
                {pageCount > 0 ? (
                  <span className="font-semibold">
                    Total <span className="tnum-strict text-[#111827]">{pageCount}</span> halaman
                  </span>
                ) : null}
                {inspection?.ok ? (
                  <Chip variant={inspection.hasEmbeddedText ? "match" : "teal"}>
                    <span>
                      {inspection.hasEmbeddedText
                        ? "PDF Teks Terbaca"
                        : "PDF Gambar / Pindai (OCR AI)"}
                    </span>
                  </Chip>
                ) : null}
              </div>
            ) : null}

            {doc || showExpand ? (
              <div
                className={cn(
                  "flex items-center gap-1.5",
                  showExpand ? "justify-between md:justify-end" : "ml-auto justify-end",
                )}
              >
                {doc ? (
                  <div className="inline-flex items-center rounded-lg border border-[#E5E7EB] bg-white p-0.5">
                    <button
                      type="button"
                      onClick={handleZoomOut}
                      disabled={zoomFactor <= 0.75}
                      aria-label="Perkecil tampilan PDF"
                      className="inline-flex h-11 w-11 cursor-pointer items-center justify-center rounded-md text-[#334155] hover:bg-[#F1F5F9] disabled:opacity-40 sm:h-9 sm:w-9"
                    >
                      <ZoomOut className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setZoomFactor(1)}
                      aria-label="Reset zoom PDF ke 100%"
                      className="min-h-[44px] min-w-[52px] cursor-pointer px-1.5 text-center text-xs font-semibold text-[#111827] sm:min-h-[36px]"
                    >
                      <span className="tnum-strict">{Math.round(zoomFactor * 100)}</span>%
                    </button>
                    <button
                      type="button"
                      onClick={handleZoomIn}
                      disabled={zoomFactor >= 1.8}
                      aria-label="Perbesar tampilan PDF"
                      className="inline-flex h-11 w-11 cursor-pointer items-center justify-center rounded-md text-[#334155] hover:bg-[#F1F5F9] disabled:opacity-40 sm:h-9 sm:w-9"
                    >
                      <ZoomIn className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                ) : null}

                {showExpand ? (
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={onExpand}
                    className="min-h-[44px] sm:min-h-[36px]"
                  >
                    <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Layar Penuh</span>
                  </Button>
                ) : null}
              </div>
            ) : null}
          </div>

          {hasExternalLinks ? (
            <div
              className={cn(
                "grid w-full gap-1.5 md:flex md:w-auto md:items-center",
                effectiveOpenTabUrl && effectiveDownloadUrl ? "grid-cols-2" : "grid-cols-1",
              )}
            >
              {effectiveOpenTabUrl ? (
                <a
                  href={effectiveOpenTabUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={buttonVariants({
                    variant: "secondary",
                    size: "sm",
                    className: "min-h-[44px] w-full sm:min-h-[36px] md:w-auto",
                  })}
                >
                  <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Tab Baru</span>
                </a>
              ) : null}

              {effectiveDownloadUrl ? (
                <a
                  href={effectiveDownloadUrl}
                  className={buttonVariants({
                    variant: "soft",
                    size: "sm",
                    className: "min-h-[44px] w-full sm:min-h-[36px] md:w-auto",
                  })}
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Unduh PDF</span>
                </a>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}

      {/* Pinned Non-Fatal Inspection Warning */}
      {loadError && doc ? (
        <div
          role="alert"
          className={cn(
            "flex items-start gap-2 border-b border-[#FECDD3] bg-[#FFF1F2] px-3 py-2.5 text-xs font-medium text-[#BE123C]",
            variant === "modal" ? "sm:px-4" : "",
          )}
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span className="min-w-0 break-words">{loadError}</span>
        </div>
      ) : null}

      {/* Document Viewport */}
      <div
        ref={viewportRef}
        className={cn(
          "min-h-0 flex-1 overflow-auto overscroll-contain",
          variant === "panel" ? "max-h-[560px]" : "",
        )}
      >
        <div
          ref={stageRef}
          className={cn(
            "box-border p-3 sm:p-5",
            isStageMeasuredAndLoaded
              ? "flex min-w-full w-max flex-col items-center gap-4"
              : "w-full",
          )}
        >
          {isLoading || (doc && stageInnerWidth === 0) ? (
            <div className="mx-auto max-w-[540px] space-y-3">
              <SkeletonBox className="aspect-[1/1.41] w-full rounded-lg" />
            </div>
          ) : loadError && !doc ? (
            <div className="mx-auto max-w-md rounded-xl border border-[#E5E7EB] bg-white p-6 text-center">
              <AlertCircle className="mx-auto h-7 w-7 text-[#B45309]" aria-hidden="true" />
              <p className="mt-2.5 text-sm font-bold text-[#111827]">
                Pratinjau PDF Tidak Tersedia
              </p>
              <p className="mt-1 text-xs leading-relaxed text-[#5B6779]">{loadError}</p>
              {onSwitchToRawText ? (
                <div className="mt-4">
                  <Button
                    type="button"
                    variant="soft"
                    size="sm"
                    onClick={onSwitchToRawText}
                    className="min-h-[44px] sm:min-h-[36px]"
                  >
                    <span>Lihat Teks Mentah Hasil Ekstrak</span>
                  </Button>
                </div>
              ) : null}
            </div>
          ) : doc && pageCssWidth > 0 ? (
            Array.from({ length: doc.numPages }, (_, index) => {
              const pageNum = index + 1;
              return (
                <div
                  key={pageNum}
                  className="overflow-hidden rounded-md bg-white shadow-card"
                  style={{ width: `${pageCssWidth}px`, maxWidth: "none" }}
                >
                  <PdfPageCanvas
                    doc={doc}
                    pageNumber={pageNum}
                    targetCssWidth={pageCssWidth}
                    lazy={doc.numPages > 3 && pageNum > 2}
                  />
                  {doc.numPages > 1 ? (
                    <div className="border-t border-[#F1F5F9] bg-[#F9FAFB] px-3 py-1.5 text-right text-[11px] font-medium text-[#5B6779]">
                      Halaman{" "}
                      <span className="tnum-strict font-semibold text-[#111827]">{pageNum}</span>{" "}
                      dari <span className="tnum-strict">{doc.numPages}</span>
                    </div>
                  ) : null}
                </div>
              );
            })
          ) : null}
        </div>
      </div>
    </div>
  );
}

export interface PdfReaderModalProps {
  open: boolean;
  title: string;
  subtitle?: string;
  source: PdfPreviewSource | null;
  openTabUrl?: string | null;
  downloadUrl?: string | null;
  onClose: () => void;
}

export function PdfReaderModal({
  open,
  title,
  subtitle,
  source,
  openTabUrl,
  downloadUrl,
  onClose,
}: PdfReaderModalProps) {
  const isActive = open && Boolean(source);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!isActive) {
      return;
    }
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onCloseRef.current();
      }
    };
    window.addEventListener("keydown", onKeyDown);

    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [isActive]);

  if (!isActive || !source) {
    return null;
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="pdf-reader-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5"
    >
      <button
        type="button"
        aria-label="Tutup pratinjau PDF"
        onClick={onClose}
        className="fixed inset-0 bg-[#042F2E]/60 backdrop-blur-[1px]"
      />
      <div className="relative z-10 flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-[#E5E7EB] bg-white shadow-proof">
        <div className="flex items-center justify-between gap-3 border-b border-[#E5E7EB] px-4 py-3 sm:px-5">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#F0FDFA] text-[#0F766E]">
              <FileText className="h-4 w-4" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h2
                id="pdf-reader-modal-title"
                className="truncate text-sm font-bold text-[#111827] sm:text-base"
              >
                {title}
              </h2>
              {subtitle ? <p className="truncate text-xs text-[#5B6779]">{subtitle}</p> : null}
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup pratinjau PDF"
            className="inline-flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-lg text-[#5B6779] hover:bg-[#F1F5F9] hover:text-[#111827] sm:h-10 sm:w-10"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <PdfDocumentPreview
          source={source}
          variant="modal"
          openTabUrl={openTabUrl}
          downloadUrl={downloadUrl}
          className="min-h-0 flex-1"
        />
      </div>
    </div>
  );
}
