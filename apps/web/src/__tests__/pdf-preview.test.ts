import type { CvProfileClientDto } from "@lamarin/db";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { PDFDocumentProxy, RenderTask } from "unpdf/pdfjs";
import { describe, expect, it, vi } from "vitest";
import { CvReviewStudio } from "@/components/cv/CvReviewStudio";
import { buildPdfContentDisposition, sanitizePdfDownloadFilename } from "@/lib/cv/file-disposition";
import {
  classifyPdfLoadError,
  hasPdfMagicBytes,
  inspectLoadedPdfDocument,
  MAX_CLIENT_CV_PDF_PAGES,
  renderPdfPageToCanvas,
  validatePdfFileHeader,
} from "@/lib/cv/pdf-preview";

function makeFakePdfDoc(params: { numPages: number; textPerPage: string[] }): PDFDocumentProxy {
  return {
    numPages: params.numPages,
    async getPage(pageNumber: number) {
      const text = params.textPerPage[pageNumber - 1] ?? "";
      return {
        async getTextContent() {
          return {
            items: text ? [{ str: text }] : [],
          };
        },
      };
    },
  } as unknown as PDFDocumentProxy;
}

describe("PDF preview helpers & Content-Disposition sanitization", () => {
  it("validates %PDF- magic bytes with optional BOM/whitespace and rejects fake files", async () => {
    expect(hasPdfMagicBytes(new TextEncoder().encode("%PDF-1.7\n..."))).toBe(true);
    expect(hasPdfMagicBytes(new Uint8Array([0xef, 0xbb, 0xbf, 0x25, 0x50, 0x44, 0x46, 0x2d]))).toBe(
      true,
    );
    expect(hasPdfMagicBytes(new TextEncoder().encode("  %PDF-1.4"))).toBe(true);
    expect(hasPdfMagicBytes(new TextEncoder().encode("PK\x03\x04docx"))).toBe(false);
    expect(hasPdfMagicBytes(new TextEncoder().encode("<html>not pdf</html>"))).toBe(false);

    const validBlob = new Blob(["%PDF-1.5\ncontent"], { type: "application/pdf" });
    const fakeBlob = new Blob(["PK\x03\x04fake"], { type: "application/pdf" });
    expect(await validatePdfFileHeader(validBlob)).toBe(true);
    expect(await validatePdfFileHeader(fakeBlob)).toBe(false);
  });

  it("classifies password-protected, invalid header, and corrupt PDF errors cleanly", () => {
    const headerErr = new Error("bad header");
    headerErr.name = "InvalidPdfHeaderError";
    expect(classifyPdfLoadError(headerErr).reason).toBe("invalid_header");

    const passwordErr = new Error("No password given");
    passwordErr.name = "PasswordException";
    expect(classifyPdfLoadError(passwordErr).reason).toBe("password");

    expect(classifyPdfLoadError(new Error("Invalid XRef")).reason).toBe("corrupt");
  });

  it("inspects page counts, digital text vs OCR fallback, and enforces 15-page max", async () => {
    const digitalDoc = makeFakePdfDoc({
      numPages: 2,
      textPerPage: [
        "Budi Santoso Backend Engineer Golang PostgreSQL Docker Kubernetes Microservices Experience 2024 ".repeat(
          3,
        ),
      ],
    });
    const digitalRes = await inspectLoadedPdfDocument(digitalDoc);
    expect(digitalRes.ok).toBe(true);
    if (digitalRes.ok) {
      expect(digitalRes.pageCount).toBe(2);
      expect(digitalRes.hasEmbeddedText).toBe(true);
      expect(digitalRes.needsOcrFallback).toBe(false);
    }

    const scannedDoc = makeFakePdfDoc({
      numPages: 1,
      textPerPage: ["Canva"],
    });
    const scannedRes = await inspectLoadedPdfDocument(scannedDoc);
    expect(scannedRes.ok).toBe(true);
    if (scannedRes.ok) {
      expect(scannedRes.pageCount).toBe(1);
      expect(scannedRes.hasEmbeddedText).toBe(false);
      expect(scannedRes.needsOcrFallback).toBe(true);
    }

    const oversizedDoc = makeFakePdfDoc({
      numPages: MAX_CLIENT_CV_PDF_PAGES + 1,
      textPerPage: [],
    });
    const oversizedRes = await inspectLoadedPdfDocument(oversizedDoc);
    expect(oversizedRes.ok).toBe(false);
    if (!oversizedRes.ok) {
      expect(oversizedRes.reason).toBe("too_many_pages");
      expect(oversizedRes.pageCount).toBe(MAX_CLIENT_CV_PDF_PAGES + 1);
    }
  });

  it("sanitizes PDF download filenames and prevents header injection", () => {
    expect(sanitizePdfDownloadFilename('../../evil\r\nname;"test')).toBe("evilname__test.pdf");
    expect(sanitizePdfDownloadFilename("  ")).toBe("cv-lamarin.pdf");
    expect(sanitizePdfDownloadFilename("CV Budi (2026).pdf")).toBe("CV Budi (2026).pdf");

    const disposition = buildPdfContentDisposition("CV Budi — Terbaru.pdf", "attachment");
    expect(disposition).toMatch(
      /^attachment; filename="CV Budi _ Terbaru\.pdf"; filename\*=UTF-8''/,
    );
    expect(disposition).not.toContain("\r");
    expect(disposition).not.toContain("\n");
  });

  it("renders a page to canvas, passes RenderTask to onTaskCreated, cancels previousTask, and clamps DPR", async () => {
    const cancelPrevious = vi.fn();
    const previousTask = { cancel: cancelPrevious } as unknown as RenderTask;

    const cancelActive = vi.fn();
    const activeTask = {
      promise: Promise.resolve(),
      cancel: cancelActive,
    } as unknown as RenderTask;

    const getViewport = vi.fn(({ scale }: { scale: number }) => ({
      width: 600 * scale,
      height: 800 * scale,
    }));
    const renderMock = vi.fn(() => activeTask);

    const doc = {
      numPages: 2,
      getPage: vi.fn(async () => ({
        getViewport,
        render: renderMock,
      })),
    } as unknown as PDFDocumentProxy;

    const canvas = { width: 0, height: 0 } as unknown as HTMLCanvasElement;
    const onTaskCreated = vi.fn();

    const result = await renderPdfPageToCanvas({
      doc,
      pageNumber: 1,
      canvas,
      targetCssWidth: 300,
      devicePixelRatio: 4,
      previousTask,
      onTaskCreated,
    });

    expect(cancelPrevious).toHaveBeenCalledTimes(1);
    expect(onTaskCreated).toHaveBeenCalledTimes(1);
    expect(onTaskCreated).toHaveBeenCalledWith(activeTask);
    expect(result).toBe(activeTask);
    expect(canvas.width).toBe(750);
    expect(canvas.height).toBe(1000);
    expect(renderMock).toHaveBeenCalledTimes(1);
  });

  it("caps canvas pixel area at MAX_CANVAS_RENDER_PIXELS (12_000_000)", async () => {
    const activeTask = {
      promise: Promise.resolve(),
      cancel: vi.fn(),
    } as unknown as RenderTask;

    const doc = {
      numPages: 1,
      getPage: vi.fn(async () => ({
        getViewport: ({ scale }: { scale: number }) => ({
          width: 600 * scale,
          height: 800 * scale,
        }),
        render: vi.fn(() => activeTask),
      })),
    } as unknown as PDFDocumentProxy;

    const canvas = { width: 0, height: 0 } as unknown as HTMLCanvasElement;

    await renderPdfPageToCanvas({
      doc,
      pageNumber: 1,
      canvas,
      targetCssWidth: 3000,
      devicePixelRatio: 2.5,
    });

    expect(canvas.width).toBe(3000);
    expect(canvas.height).toBe(4000);
    expect(canvas.width * canvas.height).toBeLessThanOrEqual(12_000_000);
  });

  it("handles pre-abort, mid-getPage abort, and mid-render AbortSignal cancellation cleanly", async () => {
    const getPagePreAbort = vi.fn();
    const docPreAbort = {
      numPages: 2,
      getPage: getPagePreAbort,
    } as unknown as PDFDocumentProxy;

    const preController = new AbortController();
    preController.abort();
    const preResult = await renderPdfPageToCanvas({
      doc: docPreAbort,
      pageNumber: 1,
      canvas: { width: 0, height: 0 } as unknown as HTMLCanvasElement,
      targetCssWidth: 400,
      signal: preController.signal,
    });
    expect(preResult).toBeNull();
    expect(getPagePreAbort).not.toHaveBeenCalled();

    const midGetPageController = new AbortController();
    const midGetPageRender = vi.fn();
    const docMidGetPage = {
      numPages: 1,
      getPage: vi.fn(async () => {
        midGetPageController.abort();
        return {
          getViewport: ({ scale }: { scale: number }) => ({
            width: 600 * scale,
            height: 800 * scale,
          }),
          render: midGetPageRender,
        };
      }),
    } as unknown as PDFDocumentProxy;

    const midGetPageResult = await renderPdfPageToCanvas({
      doc: docMidGetPage,
      pageNumber: 1,
      canvas: { width: 0, height: 0 } as unknown as HTMLCanvasElement,
      targetCssWidth: 400,
      signal: midGetPageController.signal,
    });
    expect(midGetPageResult).toBeNull();
    expect(midGetPageRender).not.toHaveBeenCalled();

    const midRenderController = new AbortController();
    // Promise.withResolvers is unavailable: tsconfig lib predates es2024.
    let rejectRender: (reason?: unknown) => void = () => {};
    const midRenderPromise = new Promise<void>((_resolve, reject) => {
      rejectRender = reject;
    });
    const cancelRenderTask = vi.fn(() => {
      const cancelErr = new Error("Rendering cancelled");
      cancelErr.name = "RenderingCancelledException";
      rejectRender(cancelErr);
    });
    const midRenderTask = {
      promise: midRenderPromise,
      cancel: cancelRenderTask,
    } as unknown as RenderTask;

    const docMidRender = {
      numPages: 1,
      getPage: vi.fn(async () => ({
        getViewport: ({ scale }: { scale: number }) => ({
          width: 600 * scale,
          height: 800 * scale,
        }),
        render: vi.fn(() => midRenderTask),
      })),
    } as unknown as PDFDocumentProxy;

    const onTaskCreated = vi.fn(() => {
      midRenderController.abort();
    });

    const midRenderResult = await renderPdfPageToCanvas({
      doc: docMidRender,
      pageNumber: 1,
      canvas: { width: 0, height: 0 } as unknown as HTMLCanvasElement,
      targetCssWidth: 400,
      signal: midRenderController.signal,
      onTaskCreated,
    });
    expect(onTaskCreated).toHaveBeenCalledWith(midRenderTask);
    expect(cancelRenderTask).toHaveBeenCalledTimes(1);
    expect(midRenderResult).toBeNull();
  });

  it("renders CvReviewStudio active CV with single-row mobile tabs, PDF controls, and 44px mobile targets", () => {
    const sampleCv: CvProfileClientDto = {
      id: "22222222-2222-4222-8222-222222222222",
      label: "CV Utama",
      fileName: "CV_Nadia_2026.pdf",
      fileSizeBytes: 184_320,
      hasStoredFile: true,
      sourceType: "pdf",
      targetRole: "Frontend Engineer",
      targetRoleSource: "user",
      isActive: true,
      isShareUnlocked: true,
      shareUnlockedAt: new Date("2026-12-08T10:00:00.000Z"),
      shareChannel: "linkedin",
      rawText: "Nadia Larasati",
      parsedProfile: {
        identity: {
          full_name: "Nadia Larasati",
          email: "nadia@example.com",
          phone: null,
          location: "Jakarta",
        },
        headline: "Frontend Engineer",
        summary: "Frontend developer.",
        skills: ["React", "TypeScript"],
        years_of_experience: 1.5,
        primary_industry: "Technology",
        preferred_city: "Jakarta",
        inferred_level: "junior",
        inferred_clusters: ["software-it"],
        work_experiences: [],
        educations: [],
      },
      overallScore: 84,
      readinessLabel: "Siap Melamar",
      generalReview: ["Profil rapi dan relevan."],
      sectionScores: {
        profile_contact: 88,
        work_experience: 82,
        education_achievements: 85,
        skills_target_fit: 81,
      },
      profileContactSection: {
        score: 88,
        positives: ["Kontak jelas."],
        strengths: ["Kontak jelas."],
        improvements: ["Tambah portofolio."],
      },
      topPriorities: ["Tambah portofolio."],
      sections: {
        profile_contact: {
          score: 88,
          positives: ["Kontak jelas."],
          strengths: ["Kontak jelas."],
          improvements: ["Tambah portofolio."],
        },
        work_experience: {
          score: 82,
          positives: ["Terstruktur."],
          strengths: ["Terstruktur."],
          improvements: ["Tambah metrik."],
        },
        education_achievements: {
          score: 85,
          positives: ["Relevan."],
          strengths: ["Relevan."],
          improvements: ["Tambah proyek."],
        },
        skills_target_fit: {
          score: 81,
          positives: ["Stack inti kuat."],
          strengths: ["Stack inti kuat."],
          improvements: ["Tambah testing."],
        },
      },
      rewrites: [],
      lockedSectionsSummary: null,
      createdAt: new Date("2026-12-08T10:00:00.000Z"),
      updatedAt: new Date("2026-12-08T10:00:00.000Z"),
    };

    const html = renderToStaticMarkup(
      createElement(CvReviewStudio, {
        initialCv: sampleCv,
        userEmail: "nadia@example.com",
        initialCreditBalance: 45,
        cvReviewCost: 25,
      }),
    );

    expect(html).toContain('accept="application/pdf,.pdf"');
    expect(html).toContain("CV_Nadia_2026.pdf");
    expect(html).toContain("Lihat File PDF");
    expect(html).toContain("Buka pratinjau penuh file PDF CV");
    expect(html).toContain("/api/cv/22222222-2222-4222-8222-222222222222/file?download=1");
    expect(html).toContain("Profil Terstruktur");
    expect(html).toContain("Dokumen PDF");
    expect(html).toContain("Teks Mentah");
    expect(html).toContain("grid w-full grid-cols-3");
    expect(html).toContain("min-h-[44px]");
  });
});
