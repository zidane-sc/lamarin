"use client";

import type { ApplicationStatus } from "@lamarin/db";
import {
  Archive,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  FileText,
  GripVertical,
  Loader2,
  MapPin,
  PanelRightOpen,
  StickyNote,
  Trash2,
} from "lucide-react";
import Link from "next/link";
import {
  type DragEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  useEffect,
  useRef,
  useState,
} from "react";
import { Button } from "@/components/ui/Button";
import { Chip } from "@/components/ui/Chip";
import { cn } from "@/components/ui/cn";
import { Monogram } from "@/components/ui/Monogram";
import { getPortalDisplayLabel, WORK_MODE_LABELS } from "@/lib/catalog/format";
import { safeExternalUrl } from "@/lib/security/url";
import {
  APPLICATION_STATUS_LABELS,
  formatShortDateId,
  NOTE_QUICK_TEMPLATES,
  TRACKER_COLUMN_MAP,
  TRACKER_STATUS_SEQUENCE,
  type TrackerApplicationItem,
} from "./tracker-constants";

export type NoteSaveState = "idle" | "dirty" | "saving" | "saved" | "error";
export type TrackerViewMode = "kanban" | "list";
export type TrackerDrawerTab = "notes" | "cover-letter";

export interface TrackerCardProps {
  item: TrackerApplicationItem;
  mode: TrackerViewMode;
  noteText: string;
  isNotesOpen: boolean;
  noteSaveState: NoteSaveState;
  isStatusPending: boolean;
  isDeletePending: boolean;
  isDragging?: boolean;
  isJustMoved?: boolean;
  onDragStartCard?: (event: DragEvent<HTMLElement>, item: TrackerApplicationItem) => void;
  onDragEndCard?: () => void;
  onStatusChange: (applicationId: string, nextStatus: ApplicationStatus) => void;
  onDeleteConfirm: (applicationId: string) => void;
  onToggleNotes: (applicationId: string) => void;
  onNotesChange: (applicationId: string, nextValue: string) => void;
  onNotesBlur: (applicationId: string) => void;
  onInsertNoteTemplate: (applicationId: string, snippet: string) => void;
  onOpenDrawer: (item: TrackerApplicationItem, initialTab?: TrackerDrawerTab) => void;
}

export function TrackerCard({
  item,
  mode,
  noteText,
  isNotesOpen,
  noteSaveState,
  isStatusPending,
  isDeletePending,
  isDragging = false,
  isJustMoved = false,
  onDragStartCard,
  onDragEndCard,
  onStatusChange,
  onDeleteConfirm,
  onToggleNotes,
  onNotesChange,
  onNotesBlur,
  onInsertNoteTemplate,
  onOpenDrawer,
}: TrackerCardProps) {
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const cardRef = useRef<HTMLElement | null>(null);
  const notesTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const prevNotesOpenRef = useRef<boolean>(isNotesOpen);

  useEffect(() => {
    const wasOpen = prevNotesOpenRef.current;
    prevNotesOpenRef.current = isNotesOpen;
    if (!wasOpen && isNotesOpen) {
      window.requestAnimationFrame(() => {
        const textarea = notesTextareaRef.current;
        if (textarea) {
          textarea.focus({ preventScroll: true });
          const len = textarea.value.length;
          textarea.setSelectionRange(len, len);
        }
      });
    }
  }, [isNotesOpen]);

  useEffect(() => {
    if (!confirmingDelete) {
      return;
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setConfirmingDelete(false);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [confirmingDelete]);

  const colMeta = TRACKER_COLUMN_MAP[item.status];
  const safePortalUrl = safeExternalUrl(item.sourceUrl);
  const workModeLabel = WORK_MODE_LABELS[item.workMode] ?? item.workMode;
  const locationLabel = item.city?.trim() || item.locationRaw?.trim() || "Indonesia";
  const activityDateLabel = formatShortDateId(item.appliedAt ?? item.createdAt);

  const currentStatusIndex = TRACKER_STATUS_SEQUENCE.indexOf(item.status);
  const prevStatus =
    currentStatusIndex > 0 ? TRACKER_STATUS_SEQUENCE[currentStatusIndex - 1] : undefined;
  const nextStatus =
    currentStatusIndex >= 0 && currentStatusIndex < TRACKER_STATUS_SEQUENCE.length - 1
      ? TRACKER_STATUS_SEQUENCE[currentStatusIndex + 1]
      : undefined;

  const canDrag =
    mode === "kanban" && !isStatusPending && !isDeletePending && !confirmingDelete && !isNotesOpen;
  const hasNotes = noteText.trim().length > 0;
  const matchScore = item.matchOverallScore !== null ? Math.round(item.matchOverallScore) : null;

  function handleCardDragStart(event: DragEvent<HTMLElement>) {
    if (!canDrag) {
      event.preventDefault();
      return;
    }
    const target = event.target;
    if (
      target instanceof HTMLElement &&
      target.closest("a, button, textarea, input, select, option") &&
      !target.closest("[data-drag-handle='true']")
    ) {
      event.preventDefault();
      return;
    }
    if (
      target instanceof HTMLElement &&
      target.closest("[data-drag-handle='true']") &&
      cardRef.current
    ) {
      event.dataTransfer.setDragImage(cardRef.current, 24, 24);
    }
    onDragStartCard?.(event, item);
  }

  function handleGripKeyDown(event: ReactKeyboardEvent<HTMLButtonElement>) {
    if (isStatusPending) {
      return;
    }
    if (event.key === "ArrowLeft" && prevStatus) {
      event.preventDefault();
      onStatusChange(item.id, prevStatus);
    } else if (event.key === "ArrowRight" && nextStatus) {
      event.preventDefault();
      onStatusChange(item.id, nextStatus);
    }
  }

  return (
    <article
      ref={cardRef}
      data-tracker-card-id={item.id}
      data-tracker-status={item.status}
      draggable={canDrag}
      onDragStart={handleCardDragStart}
      onDragEnd={onDragEndCard}
      aria-roledescription={mode === "kanban" ? "Kartu lamaran dapat diseret" : undefined}
      className={cn(
        "group min-w-0 rounded-[12px] border bg-white transition-all duration-150",
        mode === "kanban" ? "p-2.5 min-[1380px]:p-3" : "p-4 sm:p-5",
        canDrag && "cursor-grab active:cursor-grabbing",
        isDragging
          ? "scale-[0.98] border-dashed border-[#0F766E] bg-[#F0FDFA]/65 opacity-40 shadow-none"
          : isJustMoved
            ? "border-[#0F766E] bg-[#F0FDFA]/40 ring-2 ring-[#0F766E]/25 shadow-[0_6px_18px_rgba(15,118,110,0.12)]"
            : "border-[#E5E7EB] shadow-card hover:border-[#99F6E4] hover:shadow-[0_6px_16px_rgba(15,118,110,0.08)]",
      )}
    >
      <div
        className={cn(
          "flex flex-col gap-2.5",
          mode === "list" && "lg:flex-row lg:items-start lg:justify-between lg:gap-5",
        )}
      >
        {/* Identity + Role Info */}
        <div className="min-w-0 flex-1">
          {mode === "kanban" ? (
            <>
              {/* Kanban Row 1: Drag Grip + Monogram + Company Name + Match Pill */}
              <div className="flex items-center justify-between gap-1.5">
                <div className="flex min-w-0 flex-1 items-center gap-1.5">
                  <button
                    type="button"
                    data-drag-handle="true"
                    draggable={canDrag}
                    onKeyDown={handleGripKeyDown}
                    aria-keyshortcuts="ArrowLeft ArrowRight"
                    aria-label={`Pindahkan ${item.jobTitle} dengan tombol panah kiri atau kanan, atau seret kartu`}
                    title="Seret kartu atau tekan panah kiri/kanan untuk pindah tahap"
                    className="hidden h-6 w-3.5 shrink-0 cursor-grab items-center justify-center rounded text-[#94A3B8] transition-colors group-hover:text-[#0F766E] hover:bg-[#F0FDFA] focus-visible:text-[#0F766E] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#0F766E] active:cursor-grabbing sm:inline-flex"
                  >
                    <GripVertical className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>

                  <Monogram
                    name={item.companyName}
                    size="sm"
                    className="h-6 w-6 rounded-[6px] text-[10px]"
                  />

                  <p
                    title={item.companyName}
                    className="min-w-0 flex-1 truncate text-xs font-semibold text-[#334155]"
                  >
                    {item.companyName}
                  </p>
                </div>

                {matchScore !== null ? (
                  <span
                    title="Skor kecocokan dengan CV aktif"
                    className={cn(
                      "inline-flex shrink-0 items-center rounded-full border px-1.5 py-0.5 text-[10.5px] font-bold",
                      matchScore >= 70
                        ? "border-[#86EFAC] bg-[#DCFCE7] text-[#15803D]"
                        : "border-[#FDE68A] bg-[#FFFBEB] text-[#B45309]",
                    )}
                  >
                    <span className="tnum-strict">{matchScore}%</span>
                  </span>
                ) : null}
              </div>

              {/* Kanban Row 2: Full-Width Job Title (+ Archived Badge if needed) */}
              <div className="mt-2 min-w-0">
                {item.jobStatus === "archived" ? (
                  <div className="mb-1">
                    <Chip
                      variant="amber"
                      className="px-1.5 py-0 text-[10px] leading-4"
                      title="Lowongan ini telah diarsipkan dari katalog aktif"
                    >
                      <Archive className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />
                      <span>Diarsipkan</span>
                    </Chip>
                  </div>
                ) : null}

                <h3 className="text-[13.5px] font-bold leading-snug text-[#111827]">
                  <Link
                    href={`/jobs/${item.jobId}`}
                    draggable={false}
                    className="line-clamp-2 transition-colors hover:text-[#0F766E] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F766E]"
                  >
                    {item.jobTitle}
                  </Link>
                </h3>
              </div>

              {/* Kanban Row 3: Fact Strip */}
              <div className="mt-1.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] text-[#5B6779]">
                <span className="inline-flex min-w-0 items-center gap-1">
                  <MapPin className="h-3 w-3 shrink-0 text-[#0F766E]" aria-hidden="true" />
                  <span className="truncate">
                    {locationLabel} · {workModeLabel}
                  </span>
                </span>
                <span aria-hidden="true" className="text-[#CBD5E1]">
                  ·
                </span>
                <span>{getPortalDisplayLabel(item.sourcePortal)}</span>
                {activityDateLabel ? (
                  <>
                    <span aria-hidden="true" className="text-[#CBD5E1]">
                      ·
                    </span>
                    <span className="text-[#64748B]">
                      {item.appliedAt ? "Dilamar" : "Disimpan"} {activityDateLabel}
                    </span>
                  </>
                ) : null}
              </div>
            </>
          ) : (
            <div className="flex min-w-0 flex-1 items-start gap-3">
              <Monogram name={item.companyName} size="md" />

              <div className="min-w-0 flex-1">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="mb-1 flex flex-wrap items-center gap-1.5">
                      <Chip variant={colMeta.chipVariant}>{colMeta.label}</Chip>
                      {item.jobStatus === "archived" ? (
                        <Chip
                          variant="amber"
                          title="Lowongan ini telah diarsipkan dari katalog aktif"
                        >
                          <Archive className="h-3 w-3 shrink-0" aria-hidden="true" />
                          <span>Diarsipkan</span>
                        </Chip>
                      ) : null}
                    </div>

                    <h3 className="text-sm font-bold leading-snug text-[#111827]">
                      <Link
                        href={`/jobs/${item.jobId}`}
                        draggable={false}
                        className="line-clamp-2 transition-colors hover:text-[#0F766E] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F766E]"
                      >
                        {item.jobTitle}
                      </Link>
                    </h3>

                    <p className="mt-0.5 truncate text-xs font-semibold text-[#334155]">
                      {item.companyName}
                    </p>
                  </div>

                  {matchScore !== null ? (
                    <span
                      title="Skor kecocokan dengan CV aktif"
                      className={cn(
                        "inline-flex shrink-0 items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-bold",
                        matchScore >= 70
                          ? "border-[#86EFAC] bg-[#DCFCE7] text-[#15803D]"
                          : "border-[#FDE68A] bg-[#FFFBEB] text-[#B45309]",
                      )}
                    >
                      <span className="tnum-strict">{matchScore}%</span>
                      <span>Cocok</span>
                    </span>
                  ) : null}
                </div>

                <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11.5px] text-[#5B6779]">
                  <span className="inline-flex min-w-0 items-center gap-1">
                    <MapPin className="h-3 w-3 shrink-0 text-[#0F766E]" aria-hidden="true" />
                    <span className="truncate">
                      {locationLabel} · {workModeLabel}
                    </span>
                  </span>
                  <span aria-hidden="true" className="text-[#CBD5E1]">
                    ·
                  </span>
                  <span>{getPortalDisplayLabel(item.sourcePortal)}</span>
                  {activityDateLabel ? (
                    <>
                      <span aria-hidden="true" className="text-[#CBD5E1]">
                        ·
                      </span>
                      <span>
                        {item.appliedAt ? "Dilamar" : "Disimpan"} {activityDateLabel}
                      </span>
                    </>
                  ) : null}
                </div>
              </div>
            </div>
          )}

          {/* Soft Signal Chips (Cover Letter & Note Preview) */}
          {item.hasCoverLetter || (!isNotesOpen && hasNotes) ? (
            <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
              {item.hasCoverLetter ? (
                <button
                  type="button"
                  onClick={() => onOpenDrawer(item, "cover-letter")}
                  className="inline-flex min-h-[36px] cursor-pointer items-center gap-1 rounded-md bg-[#F0FDFA] px-2.5 py-0.5 text-[11px] font-semibold text-[#0F766E] transition-colors hover:bg-[#CCFBF1] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F766E] sm:min-h-[26px] sm:px-2"
                >
                  <FileText className="h-3 w-3 shrink-0" aria-hidden="true" />
                  <span>Draf Surat ✓</span>
                </button>
              ) : null}

              {!isNotesOpen && hasNotes ? (
                <button
                  type="button"
                  onClick={() => onToggleNotes(item.id)}
                  title="Klik untuk edit catatan cepat"
                  className="inline-flex min-h-[36px] max-w-full cursor-pointer items-center gap-1.5 rounded-md bg-[#F1F5F9] px-2.5 py-0.5 text-left text-[11px] text-[#475569] transition-colors hover:bg-[#E2E8F0] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F766E] sm:min-h-[26px] sm:px-2"
                >
                  <StickyNote className="h-3 w-3 shrink-0 text-[#0F766E]" aria-hidden="true" />
                  <span className="line-clamp-1">{noteText}</span>
                </button>
              ) : null}
            </div>
          ) : null}
        </div>

        {/* Controls */}
        <div
          className={cn(
            "flex flex-col gap-2 border-t border-[#F1F5F9] pt-2.5",
            mode === "list" && "lg:w-[330px] lg:shrink-0 lg:border-t-0 lg:pt-0",
          )}
        >
          {confirmingDelete ? (
            <fieldset className="flex flex-col gap-2 rounded-lg border border-[#FECDD3] bg-[#FFF1F2] p-2.5">
              <legend className="sr-only">Konfirmasi hapus lamaran</legend>
              <p className="text-[11.5px] font-semibold text-[#BE123C]">
                Hapus lamaran &amp; catatan dari pelacak?
              </p>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="danger"
                  size="sm"
                  disabled={isDeletePending}
                  onClick={() => {
                    setConfirmingDelete(false);
                    onDeleteConfirm(item.id);
                  }}
                  className="h-auto min-h-[44px] flex-1 sm:min-h-[32px]"
                >
                  {isDeletePending ? "Menghapus..." : "Ya, Hapus"}
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={isDeletePending}
                  onClick={() => setConfirmingDelete(false)}
                  className="h-auto min-h-[44px] flex-1 sm:min-h-[32px]"
                >
                  Batal
                </Button>
              </div>
            </fieldset>
          ) : (
            <>
              {/* Unified Segmented Stage Stepper */}
              <div className="flex items-center rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-0.5">
                <button
                  type="button"
                  disabled={!prevStatus || isStatusPending}
                  onClick={() => {
                    if (prevStatus) {
                      onStatusChange(item.id, prevStatus);
                    }
                  }}
                  aria-label="Mundurkan tahap lamaran"
                  title={
                    prevStatus
                      ? `Pindah ke ${APPLICATION_STATUS_LABELS[prevStatus]}`
                      : "Sudah di tahap awal"
                  }
                  className="inline-flex min-h-[44px] min-w-[44px] shrink-0 cursor-pointer items-center justify-center rounded-md text-[#475569] transition-colors hover:bg-white hover:text-[#111827] disabled:cursor-not-allowed disabled:opacity-35 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#0F766E] sm:h-7 sm:w-7 sm:min-h-[28px] sm:min-w-[28px]"
                >
                  <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
                </button>

                <div className="relative min-w-0 flex-1 border-x border-[#E2E8F0]">
                  <select
                    value={item.status}
                    disabled={isStatusPending}
                    onChange={(event) => {
                      const chosen = event.target.value as ApplicationStatus;
                      onStatusChange(item.id, chosen);
                    }}
                    aria-label="Ubah status lamaran"
                    className="min-h-[44px] w-full cursor-pointer appearance-none bg-transparent pl-2.5 pr-6 text-xs font-semibold text-[#111827] transition-colors focus:bg-white focus:outline-none focus:ring-2 focus:ring-inset focus:ring-[#0F766E]/25 disabled:cursor-wait disabled:opacity-60 sm:h-7 sm:min-h-[28px]"
                  >
                    {TRACKER_STATUS_SEQUENCE.map((statusOption) => (
                      <option key={statusOption} value={statusOption}>
                        {mode === "kanban"
                          ? TRACKER_COLUMN_MAP[statusOption].shortLabel
                          : APPLICATION_STATUS_LABELS[statusOption]}
                      </option>
                    ))}
                  </select>
                  {isStatusPending ? (
                    <Loader2
                      className="pointer-events-none absolute top-1/2 right-1.5 h-3.5 w-3.5 -translate-y-1/2 animate-spin text-[#0F766E]"
                      aria-hidden="true"
                    />
                  ) : (
                    <ChevronDown
                      className="pointer-events-none absolute top-1/2 right-1.5 h-3.5 w-3.5 -translate-y-1/2 text-[#64748B]"
                      aria-hidden="true"
                    />
                  )}
                </div>

                <button
                  type="button"
                  disabled={!nextStatus || isStatusPending}
                  onClick={() => {
                    if (nextStatus) {
                      onStatusChange(item.id, nextStatus);
                    }
                  }}
                  aria-label="Majukan tahap lamaran"
                  title={
                    nextStatus
                      ? `Pindah ke ${APPLICATION_STATUS_LABELS[nextStatus]}`
                      : "Sudah di tahap akhir"
                  }
                  className="inline-flex min-h-[44px] min-w-[44px] shrink-0 cursor-pointer items-center justify-center rounded-md text-[#475569] transition-colors hover:bg-white hover:text-[#111827] disabled:cursor-not-allowed disabled:opacity-35 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#0F766E] sm:h-7 sm:w-7 sm:min-h-[28px] sm:min-w-[28px]"
                >
                  <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>

              {/* Single-Line Compact Utility Row */}
              <div className="flex flex-wrap items-center justify-between gap-1 sm:flex-nowrap">
                <div className="flex min-w-0 items-center gap-1">
                  <button
                    type="button"
                    onClick={() => onToggleNotes(item.id)}
                    aria-expanded={isNotesOpen}
                    title={isNotesOpen ? "Tutup catatan cepat" : "Buka catatan cepat"}
                    className={cn(
                      "inline-flex min-h-[44px] cursor-pointer items-center gap-1 rounded-md px-2 text-[11px] font-semibold whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F766E] sm:min-h-[28px] sm:px-1.5 min-[1380px]:px-2",
                      isNotesOpen || hasNotes
                        ? "bg-[#F0FDFA] text-[#0F766E] hover:bg-[#CCFBF1]"
                        : "bg-[#F8FAFC] text-[#475569] hover:bg-[#F1F5F9]",
                    )}
                  >
                    <StickyNote className="h-3 w-3 shrink-0" aria-hidden="true" />
                    <span>Catatan</span>
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      onOpenDrawer(item, item.hasCoverLetter ? "cover-letter" : "notes")
                    }
                    aria-label={mode === "kanban" ? "Detail & Surat" : undefined}
                    title="Buka detail, catatan & draf surat"
                    className="inline-flex min-h-[44px] cursor-pointer items-center gap-1 rounded-md bg-[#F0FDFA] px-2 text-[11px] font-semibold whitespace-nowrap text-[#0F766E] transition-colors hover:bg-[#CCFBF1] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F766E] sm:min-h-[28px] sm:px-1.5 min-[1380px]:px-2"
                  >
                    <PanelRightOpen className="h-3 w-3 shrink-0" aria-hidden="true" />
                    <span>{mode === "kanban" ? "Detail" : "Detail & Surat"}</span>
                  </button>
                </div>

                <div className="flex shrink-0 items-center gap-0.5">
                  {safePortalUrl ? (
                    <a
                      href={safePortalUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      draggable={false}
                      aria-label={`Buka lowongan ${item.jobTitle} di portal ${getPortalDisplayLabel(item.sourcePortal)}`}
                      title={`Buka di ${getPortalDisplayLabel(item.sourcePortal)}`}
                      className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-md text-[#475569] transition-colors hover:bg-[#F1F5F9] hover:text-[#0F766E] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F766E] sm:h-7 sm:w-[26px] sm:min-h-[28px] sm:min-w-[26px] min-[1380px]:w-7 min-[1380px]:min-w-[28px]"
                    >
                      <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                    </a>
                  ) : null}

                  <button
                    type="button"
                    disabled={isDeletePending}
                    onClick={() => setConfirmingDelete(true)}
                    aria-label="Hapus lamaran dari pelacak"
                    title="Hapus dari pelacak"
                    className="inline-flex min-h-[44px] min-w-[44px] cursor-pointer items-center justify-center rounded-md text-[#94A3B8] transition-colors hover:bg-[#FFF1F2] hover:text-[#BE123C] disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#BE123C] sm:h-7 sm:w-[26px] sm:min-h-[28px] sm:min-w-[26px] min-[1380px]:w-7 min-[1380px]:min-w-[28px]"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>
            </>
          )}
        </div>
      </div>

      {/* Expandable Inline Catatan Lamaran with 600ms Debounced Autosave */}
      {isNotesOpen ? (
        <div className="mt-3 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3">
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <label htmlFor={`notes-${item.id}`} className="text-xs font-semibold text-[#334155]">
              Catatan Lamaran
            </label>

            <span className="inline-flex items-center gap-1 text-[11px] font-medium">
              {noteSaveState === "saving" ? (
                <span className="inline-flex items-center gap-1 text-[#0F766E]">
                  <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                  <span>Menyimpan...</span>
                </span>
              ) : noteSaveState === "saved" ? (
                <span className="inline-flex items-center gap-1 text-[#15803D]">
                  <Check className="h-3 w-3" aria-hidden="true" />
                  <span>Tersimpan</span>
                </span>
              ) : noteSaveState === "dirty" ? (
                <span className="text-[#64748B]">Menunggu ketikan...</span>
              ) : noteSaveState === "error" ? (
                <span className="text-[#BE123C]">Gagal menyimpan</span>
              ) : (
                <span className="text-[#64748B]">Simpan otomatis</span>
              )}
            </span>
          </div>

          <textarea
            ref={notesTextareaRef}
            id={`notes-${item.id}`}
            rows={3}
            maxLength={2000}
            value={noteText}
            onChange={(event) => onNotesChange(item.id, event.target.value)}
            onBlur={() => onNotesBlur(item.id)}
            onKeyDown={(event) => {
              if (event.key === "Escape") {
                event.preventDefault();
                onNotesBlur(item.id);
                onToggleNotes(item.id);
              }
            }}
            placeholder="Catat kontak rekruter, jadwal wawancara, tautan portofolio, atau evaluasi hasil..."
            className="w-full resize-y rounded-lg border border-[#D1D5DB] bg-white px-3 py-2 text-xs leading-relaxed text-[#111827] placeholder:text-[#94A3B8] focus:border-[#0F766E] focus:outline-none focus:ring-2 focus:ring-[#0F766E]/20"
          />

          <div className="mt-2 flex flex-wrap items-center justify-between gap-1.5">
            <div className="flex flex-wrap items-center gap-1">
              {NOTE_QUICK_TEMPLATES.slice(0, 2).map((tpl) => (
                <button
                  key={tpl.id}
                  type="button"
                  onClick={() => onInsertNoteTemplate(item.id, tpl.snippet)}
                  className="inline-flex min-h-[36px] cursor-pointer items-center rounded-md border border-[#CBD5E1] bg-white px-2.5 text-[11px] font-medium text-[#334155] transition-colors hover:border-[#99F6E4] hover:bg-[#F0FDFA] hover:text-[#0F766E] sm:min-h-[26px] sm:px-2"
                >
                  + {tpl.label}
                </button>
              ))}
            </div>
            {noteText.length > 1400 ? (
              <span className="tnum-strict text-[11px] text-[#64748B]">{noteText.length}/2000</span>
            ) : null}
          </div>
        </div>
      ) : null}
    </article>
  );
}
