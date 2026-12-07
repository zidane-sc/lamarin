import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { TrackerCard } from "@/components/tracker/TrackerCard";
import { TrackerDetailDrawer } from "@/components/tracker/TrackerDetailDrawer";
import { TrackerSkeleton } from "@/components/tracker/TrackerSkeleton";
import { TrackerWorkspace } from "@/components/tracker/TrackerWorkspace";
import {
  computeTrackerPipelineMetrics,
  filterAndSortTrackerItems,
  formatTrackerCsv,
  parseClientApiEnvelope,
  type TrackerApplicationItem,
  type TrackerStatusCounts,
} from "@/components/tracker/tracker-constants";

vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    ...props
  }: {
    href: string;
    children?: React.ReactNode;
    [key: string]: unknown;
  }) => createElement("a", { href, ...props }, children),
}));

const SAMPLE_ITEMS: TrackerApplicationItem[] = [
  {
    id: "app-1",
    userId: "user-1",
    jobId: "job-1",
    status: "saved",
    notes: "Hubungi Bu Rina HR minggu depan",
    appliedAt: null,
    createdAt: "2026-12-01T08:00:00.000Z",
    updatedAt: "2026-12-03T08:00:00.000Z",
    jobTitle: "Frontend Engineer Intern",
    companyName: "PT Teknologi Nusantara",
    companyLogoUrl: null,
    sourcePortal: "glints",
    sourceUrl: "https://glints.com/id/opportunities/jobs/1",
    locationRaw: "Jakarta Selatan",
    city: "Jakarta",
    workMode: "hybrid",
    employmentType: "internship",
    categoryCluster: "software-it",
    jobStatus: "active",
    matchOverallScore: 88,
    hasCoverLetter: true,
  },
  {
    id: "app-2",
    userId: "user-1",
    jobId: "job-2",
    status: "interview",
    notes: "",
    appliedAt: "2026-12-02T10:00:00.000Z",
    createdAt: "2026-12-01T10:00:00.000Z",
    updatedAt: "2026-12-05T10:00:00.000Z",
    jobTitle: "Data Analyst Junior",
    companyName: "Bank Digital Karya",
    companyLogoUrl: null,
    sourcePortal: "kalibrr",
    sourceUrl: "https://www.kalibrr.com/c/bank-digital/jobs/2",
    locationRaw: "Bandung",
    city: "Bandung",
    workMode: "remote",
    employmentType: "full_time",
    categoryCluster: "data-analytics",
    jobStatus: "archived",
    matchOverallScore: 64,
    hasCoverLetter: false,
  },
  {
    id: "app-3",
    userId: "user-1",
    jobId: "job-3",
    status: "offer",
    notes: "=SUM(1,2) nego gaji",
    appliedAt: "2026-11-28T09:00:00.000Z",
    createdAt: "2026-11-27T09:00:00.000Z",
    updatedAt: "2026-12-04T09:00:00.000Z",
    jobTitle: "UI/UX Designer",
    companyName: "Arkadia Studio",
    companyLogoUrl: null,
    sourcePortal: "dealls",
    sourceUrl: "https://dealls.com/loker/ui-ux-3",
    locationRaw: "Yogyakarta",
    city: "Yogyakarta",
    workMode: "onsite",
    employmentType: "contract",
    categoryCluster: "uiux-design",
    jobStatus: "active",
    matchOverallScore: 93,
    hasCoverLetter: true,
  },
];

const SAMPLE_COUNTS: TrackerStatusCounts = {
  saved: 1,
  applied: 0,
  interview: 1,
  offer: 1,
  rejected: 0,
};

describe("Tracker utilities & workspace rendering", () => {
  it("filters tracker items by search text (including notes), workMode, coverLetter, and sorts correctly", () => {
    const byNote = filterAndSortTrackerItems(SAMPLE_ITEMS, {
      searchQuery: "rina",
      statusFilter: "all",
      portalFilter: "all",
      workModeFilter: "all",
      coverLetterFilter: "all",
      sortBy: "recent",
    });
    expect(byNote.map((item) => item.id)).toEqual(["app-1"]);

    const remoteOnly = filterAndSortTrackerItems(SAMPLE_ITEMS, {
      searchQuery: "",
      statusFilter: "all",
      portalFilter: "all",
      workModeFilter: "remote",
      coverLetterFilter: "without_draft",
      sortBy: "recent",
    });
    expect(remoteOnly.map((item) => item.id)).toEqual(["app-2"]);

    const byMatch = filterAndSortTrackerItems(SAMPLE_ITEMS, {
      searchQuery: "",
      statusFilter: "all",
      portalFilter: "all",
      workModeFilter: "all",
      coverLetterFilter: "all",
      sortBy: "match_desc",
    });
    expect(byMatch.map((item) => item.id)).toEqual(["app-3", "app-1", "app-2"]);

    const byCompany = filterAndSortTrackerItems(SAMPLE_ITEMS, {
      searchQuery: "",
      statusFilter: "all",
      portalFilter: "all",
      workModeFilter: "all",
      coverLetterFilter: "all",
      sortBy: "company_asc",
    });
    expect(byCompany.map((item) => item.companyName)).toEqual([
      "Arkadia Studio",
      "Bank Digital Karya",
      "PT Teknologi Nusantara",
    ]);

    const byStage = filterAndSortTrackerItems(SAMPLE_ITEMS, {
      searchQuery: "",
      statusFilter: "all",
      portalFilter: "all",
      workModeFilter: "all",
      coverLetterFilter: "all",
      sortBy: "stage_desc",
    });
    expect(byStage.map((item) => item.status)).toEqual(["offer", "interview", "saved"]);
  });

  it("computes tracker pipeline funnel metrics accurately", () => {
    const metrics = computeTrackerPipelineMetrics({
      saved: 2,
      applied: 3,
      interview: 1,
      offer: 1,
      rejected: 1,
    });

    expect(metrics.totalAll).toBe(8);
    expect(metrics.appliedOrFurther).toBe(6);
    expect(metrics.interviewOrOffer).toBe(2);
    expect(metrics.interviewRatePercent).toBe(33);
    expect(metrics.activePipelineCount).toBe(6);
    expect(metrics.segments).toHaveLength(5);
  });

  it("exports tracker CSV with UTF-8 BOM and formula-injection neutralization", () => {
    const csv = formatTrackerCsv(SAMPLE_ITEMS);

    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain("Posisi,Perusahaan,Status,Skor Kecocokan (%)");
    expect(csv).toContain("Frontend Engineer Intern");
    expect(csv).toContain('"\'=SUM(1,2) nego gaji"');
  });

  it("parses API envelopes consistently", () => {
    const ok = parseClientApiEnvelope(
      {
        data: [{ id: "1" }],
        meta: {
          nextCursor: "next-1",
          hasNextPage: true,
          statusCounts: SAMPLE_COUNTS,
          totalAll: 3,
        },
      },
      true,
      "Fallback",
    );
    expect(ok.ok).toBe(true);
    if (ok.ok) {
      expect(ok.meta?.nextCursor).toBe("next-1");
      expect(ok.meta?.totalAll).toBe(3);
    }

    const err = parseClientApiEnvelope(
      { error: { code: "NOT_FOUND", message: "Tidak ada" } },
      false,
      "Fallback",
    );
    expect(err).toEqual({ ok: false, code: "NOT_FOUND", message: "Tidak ada" });
  });

  it("renders TrackerWorkspace in Kanban mode with 5 columns, drag-and-drop attributes, archived badge, and CSV export", () => {
    const html = renderToStaticMarkup(
      createElement(TrackerWorkspace, {
        initialItems: SAMPLE_ITEMS,
        initialNextCursor: null,
        initialStatusCounts: SAMPLE_COUNTS,
      }),
    );

    expect(html).toContain("Pelacak Lamaran Kerja");
    expect(html).toContain("Ekspor CSV");
    expect(html).toContain("Alur Pipeline Lamaran");
    expect(html).toContain('data-kanban-column="saved"');
    expect(html).toContain('data-kanban-column="applied"');
    expect(html).toContain('data-kanban-column="interview"');
    expect(html).toContain('data-kanban-column="offer"');
    expect(html).toContain('data-kanban-column="rejected"');
    expect(html).toContain('draggable="true"');
    expect(html).toContain("Seret dan lepas kartu antar kolom");
    expect(html).toContain("Diarsipkan");
    expect(html).toContain("Draf Surat ✓");
  });

  it("renders empty state and TrackerSkeleton cleanly", () => {
    const emptyHtml = renderToStaticMarkup(
      createElement(TrackerWorkspace, {
        initialItems: [],
        initialNextCursor: null,
        initialStatusCounts: {
          saved: 0,
          applied: 0,
          interview: 0,
          offer: 0,
          rejected: 0,
        },
      }),
    );
    expect(emptyHtml).toContain("Belum Ada Lamaran yang Dipantau");
    expect(emptyHtml).toContain("Jelajahi Katalog Lowongan");

    const skeletonHtml = renderToStaticMarkup(createElement(TrackerSkeleton));
    expect(skeletonHtml).toContain("Memuat pelacak lamaran kerja");
  });

  it("renders TrackerCard in kanban and list modes with keyboard grip handle and TrackerDetailDrawer with 1-tap stage rail", () => {
    const firstItem = SAMPLE_ITEMS[0];
    const archivedItem = SAMPLE_ITEMS[1];
    if (!firstItem || !archivedItem) {
      throw new Error("Sample items missing");
    }

    const kanbanCardHtml = renderToStaticMarkup(
      createElement(TrackerCard, {
        item: firstItem,
        mode: "kanban",
        noteText: firstItem.notes ?? "",
        isStatusPending: false,
        isDeletePending: false,
        onStatusChange: () => {},
        onDeleteConfirm: () => {},
        onOpenDrawer: () => {},
      }),
    );

    expect(kanbanCardHtml).toContain('data-drag-handle="true"');
    expect(kanbanCardHtml).toContain('draggable="true"');
    expect(kanbanCardHtml).toContain("Frontend Engineer Intern");
    expect(kanbanCardHtml).toContain("PT Teknologi Nusantara");
    expect(kanbanCardHtml).toContain("Draf Surat ✓");
    expect(kanbanCardHtml).toContain('data-note-preview="true"');
    expect(kanbanCardHtml).toContain("Hubungi Bu Rina HR minggu depan");
    expect(kanbanCardHtml).toContain("Detail &amp; Surat");
    expect(kanbanCardHtml).not.toContain(">Catatan<");
    expect(kanbanCardHtml).toContain("bg-[#DCFCE7]");

    const lowMatchKanbanHtml = renderToStaticMarkup(
      createElement(TrackerCard, {
        item: { ...firstItem, matchOverallScore: 42 },
        mode: "kanban",
        noteText: "",
        isStatusPending: false,
        isDeletePending: false,
        onStatusChange: () => {},
        onDeleteConfirm: () => {},
        onOpenDrawer: () => {},
      }),
    );
    expect(lowMatchKanbanHtml).toContain("42%");
    expect(lowMatchKanbanHtml).toContain("bg-[#F1F5F9]");

    const listCardHtml = renderToStaticMarkup(
      createElement(TrackerCard, {
        item: archivedItem,
        mode: "list",
        noteText: "",
        isStatusPending: false,
        isDeletePending: false,
        onStatusChange: () => {},
        onDeleteConfirm: () => {},
        onOpenDrawer: () => {},
      }),
    );

    expect(listCardHtml).toContain('draggable="false"');
    expect(listCardHtml).toContain("Diarsipkan");
    expect(listCardHtml).toContain("Detail &amp; Surat");
    expect(listCardHtml).not.toContain(">Catatan<");
    expect(listCardHtml).not.toContain("Catatan Lamaran");

    const drawerHtml = renderToStaticMarkup(
      createElement(TrackerDetailDrawer, {
        item: archivedItem,
        activeTab: "notes",
        focusNotesRequestKey: 1,
        onTabChange: () => {},
        onClose: () => {},
        noteText: "Catatan interview",
        noteSaveState: "idle",
        isStatusPending: false,
        isDeletePending: false,
        hasPrev: true,
        hasNext: true,
        positionLabel: "2/3",
        onNavigate: () => {},
        onStatusChange: () => {},
        onNotesChange: () => {},
        onNotesBlur: () => {},
        onInsertNoteTemplate: () => {},
        onDeleteConfirm: () => {},
        onCoverLetterReady: () => {},
      }),
    );

    expect(drawerHtml).toContain('role="dialog"');
    expect(drawerHtml).toContain("Pindah tahap lamaran cepat");
    expect(drawerHtml).toContain("Lamaran sebelumnya");
    expect(drawerHtml).toContain("Lamaran berikutnya");
    expect(drawerHtml).toContain("2/3");
    expect(drawerHtml).toContain("Lowongan ini telah diarsipkan");
    expect(drawerHtml).toContain("Ringkasan &amp; Catatan");
    expect(drawerHtml).toContain("Surat Lamaran");
    expect(drawerHtml).toContain("+ Jadwal Wawancara");
    expect(drawerHtml).toContain("+ Kontak HR");
  });
});
