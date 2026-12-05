"use client";

import type { ApplicationStatus, SavedApplicationRecordDto } from "@lamarin/db";
import {
  AlertCircle,
  ArrowRight,
  Bookmark,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Copy,
  ExternalLink,
  FileText,
  LayoutGrid,
  List,
  Loader2,
  MapPin,
  Search,
  StickyNote,
  Trash2,
  X,
} from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { Button, buttonVariants } from "@/components/ui/Button";
import { Chip } from "@/components/ui/Chip";
import { cn } from "@/components/ui/cn";
import { Monogram } from "@/components/ui/Monogram";
import { getPortalDisplayLabel, WORK_MODE_LABELS } from "@/lib/catalog/format";
import { safeExternalUrl } from "@/lib/security/url";
import {
  APPLICATION_STATUS_LABELS,
  formatShortDateId,
  parseClientApiEnvelope,
  TRACKER_COLUMNS,
  type TrackerApplicationItem,
  type TrackerColumnConfig,
  type TrackerStatusCounts,
} from "./tracker-constants";

export interface TrackerWorkspaceProps {
  initialItems: TrackerApplicationItem[];
  initialNextCursor: string | null;
  initialStatusCounts?: TrackerStatusCounts;
}

type ViewMode = "kanban" | "list";
type StatusFilter = "all" | ApplicationStatus;
type CoverLetterFilter = "all" | "with_draft";
type SortOption = "recent" | "match_desc";
type NoteSaveState = "idle" | "dirty" | "saving" | "saved" | "error";

const TRACKER_PAGE_SIZE = 60;

const STATUS_SEQUENCE: readonly ApplicationStatus[] = [
  "saved",
  "applied",
  "interview",
  "offer",
  "rejected",
];

const DEFAULT_TRACKER_COLUMN: TrackerColumnConfig = {
  status: "saved",
  label: "Tersimpan",
  shortLabel: "Tersimpan",
  description: "Lowongan yang ingin ditinjau & disiapkan lamarannya.",
  chipVariant: "neutral",
  headerBgClass: "bg-[#F8FAFC]",
  headerBorderClass: "border-[#CBD5E1]",
  dotClass: "bg-[#64748B]",
};

const TRACKER_COLUMN_BY_STATUS: Partial<Record<ApplicationStatus, TrackerColumnConfig>> =
  TRACKER_COLUMNS.reduce<Partial<Record<ApplicationStatus, TrackerColumnConfig>>>((acc, col) => {
    acc[col.status] = col;
    return acc;
  }, {});

const NOTES_DEBOUNCE_MS = 600;

function deriveStatusCountsFromItems(
  items: readonly TrackerApplicationItem[],
): TrackerStatusCounts {
  const counts: TrackerStatusCounts = {
    saved: 0,
    applied: 0,
    interview: 0,
    offer: 0,
    rejected: 0,
  };
  for (const item of items) {
    counts[item.status] += 1;
  }
  return counts;
}

function resolveInitialMobileStage(items: readonly TrackerApplicationItem[]): ApplicationStatus {
  const counts = deriveStatusCountsFromItems(items);
  for (const status of STATUS_SEQUENCE) {
    if (counts[status] > 0) {
      return status;
    }
  }
  return "saved";
}

export function TrackerWorkspace({
  initialItems,
  initialNextCursor,
  initialStatusCounts,
}: TrackerWorkspaceProps) {
  const [items, setItems] = useState<TrackerApplicationItem[]>(initialItems);
  const [statusCounts, setStatusCounts] = useState<TrackerStatusCounts>(
    () => initialStatusCounts ?? deriveStatusCountsFromItems(initialItems),
  );
  const [nextCursorByFilter, setNextCursorByFilter] = useState<
    Partial<Record<StatusFilter, string | null>>
  >(() => ({
    all: initialNextCursor,
  }));
  const [viewMode, setViewMode] = useState<ViewMode>("kanban");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [portalFilter, setPortalFilter] = useState<string>("all");
  const [coverLetterFilter, setCoverLetterFilter] = useState<CoverLetterFilter>("all");
  const [sortBy, setSortBy] = useState<SortOption>("recent");
  const [mobileActiveStage, setMobileActiveStage] = useState<ApplicationStatus>(() =>
    resolveInitialMobileStage(initialItems),
  );
  const [searchQuery, setSearchQuery] = useState<string>("");

  const [isLoadingMore, setIsLoadingMore] = useState<boolean>(false);
  const [toastError, setToastError] = useState<string | null>(null);

  const [pendingStatusIds, setPendingStatusIds] = useState<Record<string, boolean>>({});
  const [pendingDeleteIds, setPendingDeleteIds] = useState<Record<string, boolean>>({});

  const [expandedNotes, setExpandedNotes] = useState<Record<string, boolean>>({});
  const [noteDrafts, setNoteDrafts] = useState<Record<string, string>>(() => {
    const initial: Record<string, string> = {};
    for (const item of initialItems) {
      initial[item.id] = item.notes ?? "";
    }
    return initial;
  });
  const [noteSaveStates, setNoteSaveStates] = useState<Record<string, NoteSaveState>>({});

  const itemsRef = useRef<TrackerApplicationItem[]>(items);
  itemsRef.current = items;

  const noteDraftsRef = useRef<Record<string, string>>(noteDrafts);
  noteDraftsRef.current = noteDrafts;

  const noteSaveStatesRef = useRef<Record<string, NoteSaveState>>(noteSaveStates);
  noteSaveStatesRef.current = noteSaveStates;

  const isMountedRef = useRef<boolean>(true);
  const deletedIdsRef = useRef<Set<string>>(new Set());
  const statusSeqRef = useRef<Record<string, number>>({});
  const noteTimersRef = useRef<Record<string, number>>({});
  const noteSeqRef = useRef<Record<string, number>>({});
  const toastTimerRef = useRef<number | undefined>(undefined);

  const [coverLetterModal, setCoverLetterModal] = useState<{
    jobId: string;
    jobTitle: string;
    companyName: string;
    loading: boolean;
    error: string | null;
    draft: {
      content: string;
      language: string;
      tone: string;
    } | null;
    copied: boolean;
  } | null>(null);

  useEffect(() => {
    if (!coverLetterModal) {
      return;
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setCoverLetterModal(null);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [coverLetterModal]);

  async function handleOpenCoverLetterModal(item: TrackerApplicationItem) {
    setCoverLetterModal({
      jobId: item.jobId,
      jobTitle: item.jobTitle,
      companyName: item.companyName,
      loading: true,
      error: null,
      draft: null,
      copied: false,
    });

    try {
      const response = await fetch(`/api/jobs/${encodeURIComponent(item.jobId)}`, {
        method: "GET",
        cache: "no-store",
      });
      const json = (await response.json().catch(() => null)) as {
        data?: {
          userContext?: {
            latestCoverLetter?: {
              content?: string;
              language?: string;
              tone?: string;
            } | null;
          } | null;
        };
        error?: { message?: string };
      } | null;

      const latest = json?.data?.userContext?.latestCoverLetter;
      if (!response.ok || !latest?.content) {
        setCoverLetterModal((prev) =>
          prev && prev.jobId === item.jobId
            ? {
                ...prev,
                loading: false,
                error:
                  json?.error?.message ??
                  "Draf surat lamaran tidak ditemukan. Buat atau sunting langsung di halaman detail lowongan.",
              }
            : prev,
        );
        return;
      }

      setCoverLetterModal((prev) =>
        prev && prev.jobId === item.jobId
          ? {
              ...prev,
              loading: false,
              draft: {
                content: latest.content ?? "",
                language: latest.language ?? "id",
                tone: latest.tone ?? "profesional",
              },
            }
          : prev,
      );
    } catch {
      setCoverLetterModal((prev) =>
        prev && prev.jobId === item.jobId
          ? {
              ...prev,
              loading: false,
              error: "Koneksi terputus saat mengambil draf surat lamaran.",
            }
          : prev,
      );
    }
  }

  async function handleCopyCoverLetterModalDraft() {
    if (!coverLetterModal?.draft?.content) {
      return;
    }
    try {
      await navigator.clipboard.writeText(coverLetterModal.draft.content);
      setCoverLetterModal((prev) => (prev ? { ...prev, copied: true } : prev));
    } catch {
      setCoverLetterModal((prev) =>
        prev
          ? {
              ...prev,
              error: "Izin clipboard ditolak browser. Salin teks langsung dari kotak di atas.",
            }
          : prev,
      );
    }
  }

  function showToastError(message: string) {
    if (!isMountedRef.current) {
      return;
    }
    setToastError(message);
    window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => {
      if (isMountedRef.current) {
        setToastError(null);
      }
    }, 5000);
  }

  function dismissToastError() {
    window.clearTimeout(toastTimerRef.current);
    setToastError(null);
  }

  function flushPendingNotes(options: { keepalive?: boolean; unmount?: boolean } = {}) {
    const timers = noteTimersRef.current;
    const candidateIds = new Set<string>(Object.keys(timers));
    for (const [id, state] of Object.entries(noteSaveStatesRef.current)) {
      if (state === "dirty") {
        candidateIds.add(id);
      }
    }

    for (const applicationId of candidateIds) {
      const timerId = timers[applicationId];
      if (timerId !== undefined) {
        window.clearTimeout(timerId);
        delete timers[applicationId];
      }
      if (deletedIdsRef.current.has(applicationId)) {
        continue;
      }

      const currentItem = itemsRef.current.find((entry) => entry.id === applicationId);
      if (!currentItem) {
        continue;
      }
      const currentDraft = noteDraftsRef.current[applicationId] ?? currentItem.notes ?? "";
      if (currentDraft === currentItem.notes) {
        continue;
      }

      if (options.unmount) {
        const endpoint = ["/api/applications", encodeURIComponent(applicationId)].join("/");
        void fetch(endpoint, {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ notes: currentDraft }),
          keepalive: true,
        }).catch(() => {});
      } else {
        void persistApplicationNotes(applicationId, currentDraft, {
          keepalive: options.keepalive,
        });
      }
    }
  }

  const flushPendingNotesRef = useRef(flushPendingNotes);
  flushPendingNotesRef.current = flushPendingNotes;

  useEffect(() => {
    isMountedRef.current = true;

    const handleVisibilityChange = () => {
      if (document.visibilityState === "hidden") {
        flushPendingNotesRef.current({ keepalive: true });
      }
    };

    const handlePageHide = () => {
      flushPendingNotesRef.current({ keepalive: true });
    };

    document.addEventListener("visibilitychange", handleVisibilityChange);
    window.addEventListener("pagehide", handlePageHide);

    return () => {
      isMountedRef.current = false;
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      window.removeEventListener("pagehide", handlePageHide);
      window.clearTimeout(toastTimerRef.current);
      flushPendingNotesRef.current({ keepalive: true, unmount: true });
    };
  }, []);

  const totalAll = useMemo(
    () =>
      statusCounts.saved +
      statusCounts.applied +
      statusCounts.interview +
      statusCounts.offer +
      statusCounts.rejected,
    [statusCounts],
  );

  const availablePortals = useMemo(() => {
    const portalSet = new Set<string>();
    for (const item of items) {
      if (item.sourcePortal.trim().length > 0) {
        portalSet.add(item.sourcePortal);
      }
    }
    if (portalFilter !== "all") {
      portalSet.add(portalFilter);
    }
    return Array.from(portalSet).sort((a, b) =>
      getPortalDisplayLabel(a).localeCompare(getPortalDisplayLabel(b), "id"),
    );
  }, [items, portalFilter]);

  const filteredItems = useMemo(() => {
    const needle = searchQuery.trim().toLowerCase();
    const matched = items.filter((item) => {
      if (statusFilter !== "all" && item.status !== statusFilter) {
        return false;
      }
      if (portalFilter !== "all" && item.sourcePortal !== portalFilter) {
        return false;
      }
      if (coverLetterFilter === "with_draft" && !item.hasCoverLetter) {
        return false;
      }
      if (!needle) {
        return true;
      }
      const titleMatch = item.jobTitle.toLowerCase().includes(needle);
      const companyMatch = item.companyName.toLowerCase().includes(needle);
      const cityMatch = (item.city ?? item.locationRaw ?? "").toLowerCase().includes(needle);
      return titleMatch || companyMatch || cityMatch;
    });

    const sorted = [...matched];
    sorted.sort((a, b) => {
      if (sortBy === "match_desc") {
        const scoreA = a.matchOverallScore ?? -1;
        const scoreB = b.matchOverallScore ?? -1;
        if (scoreB !== scoreA) {
          return scoreB - scoreA;
        }
      }
      const timeA = Date.parse(String(a.updatedAt)) || 0;
      const timeB = Date.parse(String(b.updatedAt)) || 0;
      return timeB - timeA;
    });

    return sorted;
  }, [coverLetterFilter, items, portalFilter, searchQuery, sortBy, statusFilter]);

  const visibleColumns = useMemo(() => {
    if (statusFilter === "all") {
      return TRACKER_COLUMNS;
    }
    return TRACKER_COLUMNS.filter((col) => col.status === statusFilter);
  }, [statusFilter]);

  const itemsByStatus = useMemo(() => {
    const grouped: Record<ApplicationStatus, TrackerApplicationItem[]> = {
      saved: [],
      applied: [],
      interview: [],
      offer: [],
      rejected: [],
    };
    for (const item of filteredItems) {
      grouped[item.status].push(item);
    }
    return grouped;
  }, [filteredItems]);

  async function handleStatusChange(applicationId: string, nextStatus: ApplicationStatus) {
    const targetItem = itemsRef.current.find((entry) => entry.id === applicationId);
    if (!targetItem || targetItem.status === nextStatus) {
      return;
    }

    const previousItem = targetItem;
    const nextSeq = (statusSeqRef.current[applicationId] ?? 0) + 1;
    statusSeqRef.current[applicationId] = nextSeq;

    const optimisticAppliedAt =
      (nextStatus === "applied" || nextStatus === "interview" || nextStatus === "offer") &&
      !targetItem.appliedAt
        ? new Date().toISOString()
        : targetItem.appliedAt;

    setItems((prev) =>
      prev.map((entry) =>
        entry.id === applicationId
          ? {
              ...entry,
              status: nextStatus,
              appliedAt: optimisticAppliedAt,
              updatedAt: new Date().toISOString(),
            }
          : entry,
      ),
    );
    setStatusCounts((prev) => ({
      ...prev,
      [previousItem.status]: Math.max(0, prev[previousItem.status] - 1),
      [nextStatus]: prev[nextStatus] + 1,
    }));
    setPendingStatusIds((prev) => ({ ...prev, [applicationId]: true }));

    try {
      const endpoint = ["/api/applications", encodeURIComponent(applicationId)].join("/");
      const response = await fetch(endpoint, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ status: nextStatus }),
      });

      const payload: unknown = await response.json().catch(() => null);
      const parsed = parseClientApiEnvelope<SavedApplicationRecordDto>(
        payload,
        response.ok,
        "Gagal memperbarui status lamaran.",
      );

      if (statusSeqRef.current[applicationId] !== nextSeq) {
        return;
      }

      if (!parsed.ok) {
        setItems((prev) =>
          prev.map((entry) => (entry.id === applicationId ? previousItem : entry)),
        );
        setStatusCounts((prev) => ({
          ...prev,
          [nextStatus]: Math.max(0, prev[nextStatus] - 1),
          [previousItem.status]: prev[previousItem.status] + 1,
        }));
        showToastError(parsed.message);
        return;
      }

      if (parsed.data.status !== nextStatus) {
        setStatusCounts((prev) => ({
          ...prev,
          [nextStatus]: Math.max(0, prev[nextStatus] - 1),
          [parsed.data.status]: prev[parsed.data.status] + 1,
        }));
      }

      setItems((prev) =>
        prev.map((entry) =>
          entry.id === applicationId
            ? {
                ...entry,
                status: parsed.data.status,
                notes: parsed.data.notes,
                appliedAt: parsed.data.appliedAt,
                updatedAt: parsed.data.updatedAt,
              }
            : entry,
        ),
      );
    } catch {
      if (statusSeqRef.current[applicationId] === nextSeq) {
        setItems((prev) =>
          prev.map((entry) => (entry.id === applicationId ? previousItem : entry)),
        );
        setStatusCounts((prev) => ({
          ...prev,
          [nextStatus]: Math.max(0, prev[nextStatus] - 1),
          [previousItem.status]: prev[previousItem.status] + 1,
        }));
        showToastError("Koneksi terputus saat memperbarui status lamaran.");
      }
    } finally {
      if (statusSeqRef.current[applicationId] === nextSeq) {
        setPendingStatusIds((prev) => {
          const next = { ...prev };
          delete next[applicationId];
          return next;
        });
      }
    }
  }

  async function handleDeleteApplication(applicationId: string) {
    if (pendingDeleteIds[applicationId]) {
      return;
    }

    const existingIndex = itemsRef.current.findIndex((entry) => entry.id === applicationId);
    if (existingIndex === -1) {
      return;
    }
    const removedItem = itemsRef.current[existingIndex];
    if (!removedItem) {
      return;
    }

    window.clearTimeout(noteTimersRef.current[applicationId]);
    delete noteTimersRef.current[applicationId];
    deletedIdsRef.current.add(applicationId);

    setPendingDeleteIds((prev) => ({ ...prev, [applicationId]: true }));
    setItems((prev) => prev.filter((entry) => entry.id !== applicationId));
    setStatusCounts((prev) => ({
      ...prev,
      [removedItem.status]: Math.max(0, prev[removedItem.status] - 1),
    }));

    try {
      const endpoint = ["/api/applications", encodeURIComponent(applicationId)].join("/");
      const response = await fetch(endpoint, {
        method: "DELETE",
      });
      const payload: unknown = await response.json().catch(() => null);
      const parsed = parseClientApiEnvelope<{ deleted: boolean }>(
        payload,
        response.ok,
        "Gagal menghapus lamaran dari pelacak.",
      );

      if (!parsed.ok) {
        deletedIdsRef.current.delete(applicationId);
        setItems((prev) => {
          if (prev.some((entry) => entry.id === removedItem.id)) {
            return prev;
          }
          const restored = [...prev];
          restored.splice(Math.min(existingIndex, restored.length), 0, removedItem);
          return restored;
        });
        setStatusCounts((prev) => ({
          ...prev,
          [removedItem.status]: prev[removedItem.status] + 1,
        }));
        showToastError(parsed.message);
      }
    } catch {
      deletedIdsRef.current.delete(applicationId);
      setItems((prev) => {
        if (prev.some((entry) => entry.id === removedItem.id)) {
          return prev;
        }
        const restored = [...prev];
        restored.splice(Math.min(existingIndex, restored.length), 0, removedItem);
        return restored;
      });
      setStatusCounts((prev) => ({
        ...prev,
        [removedItem.status]: prev[removedItem.status] + 1,
      }));
      showToastError("Koneksi terputus saat menghapus lamaran.");
    } finally {
      setPendingDeleteIds((prev) => {
        const next = { ...prev };
        delete next[applicationId];
        return next;
      });
    }
  }

  async function persistApplicationNotes(
    applicationId: string,
    notesText: string,
    options: { keepalive?: boolean } = {},
  ) {
    const seq = (noteSeqRef.current[applicationId] ?? 0) + 1;
    noteSeqRef.current[applicationId] = seq;

    if (isMountedRef.current) {
      setNoteSaveStates((prev) => ({ ...prev, [applicationId]: "saving" }));
    }

    try {
      const endpoint = ["/api/applications", encodeURIComponent(applicationId)].join("/");
      const response = await fetch(endpoint, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ notes: notesText }),
        keepalive: options.keepalive,
      });

      const payload: unknown = await response.json().catch(() => null);
      const parsed = parseClientApiEnvelope<SavedApplicationRecordDto>(
        payload,
        response.ok,
        "Gagal menyimpan catatan lamaran.",
      );

      if (!isMountedRef.current || noteSeqRef.current[applicationId] !== seq) {
        return;
      }

      if (!parsed.ok) {
        setNoteSaveStates((prev) => ({ ...prev, [applicationId]: "error" }));
        showToastError(parsed.message);
        return;
      }

      setItems((prev) =>
        prev.map((entry) =>
          entry.id === applicationId
            ? {
                ...entry,
                notes: parsed.data.notes,
                updatedAt: parsed.data.updatedAt,
              }
            : entry,
        ),
      );
      setNoteSaveStates((prev) => ({
        ...prev,
        [applicationId]: noteDraftsRef.current[applicationId] === notesText ? "saved" : "dirty",
      }));
    } catch {
      if (isMountedRef.current && noteSeqRef.current[applicationId] === seq) {
        setNoteSaveStates((prev) => ({ ...prev, [applicationId]: "error" }));
        showToastError("Koneksi terputus saat menyimpan catatan lamaran.");
      }
    }
  }

  function handleNotesChange(applicationId: string, nextValue: string) {
    setNoteDrafts((prev) => ({ ...prev, [applicationId]: nextValue }));
    setNoteSaveStates((prev) => ({ ...prev, [applicationId]: "dirty" }));

    window.clearTimeout(noteTimersRef.current[applicationId]);
    noteTimersRef.current[applicationId] = window.setTimeout(() => {
      delete noteTimersRef.current[applicationId];
      void persistApplicationNotes(applicationId, nextValue);
    }, NOTES_DEBOUNCE_MS);
  }

  function handleNotesBlur(applicationId: string) {
    const timerId = noteTimersRef.current[applicationId];
    const currentItem = itemsRef.current.find((entry) => entry.id === applicationId);
    const currentDraft = noteDraftsRef.current[applicationId] ?? "";

    if (timerId !== undefined) {
      window.clearTimeout(timerId);
      delete noteTimersRef.current[applicationId];
    }

    if (currentItem && currentItem.notes !== currentDraft) {
      void persistApplicationNotes(applicationId, currentDraft);
    }
  }

  function toggleNotesExpanded(applicationId: string) {
    setExpandedNotes((prev) => ({
      ...prev,
      [applicationId]: !prev[applicationId],
    }));
  }

  function handleViewModeChange(nextMode: ViewMode) {
    if (nextMode !== viewMode) {
      flushPendingNotes();
      setViewMode(nextMode);
    }
  }

  function handleStatusFilterChange(nextFilter: StatusFilter) {
    if (nextFilter !== statusFilter) {
      flushPendingNotes();
      setStatusFilter(nextFilter);
      if (nextFilter !== "all") {
        setMobileActiveStage(nextFilter);
      }
    }
  }

  function handleMobileStageChange(nextStage: ApplicationStatus) {
    if (nextStage !== mobileActiveStage) {
      flushPendingNotes();
      setMobileActiveStage(nextStage);
    }
  }

  const activeNextCursor = useMemo(() => {
    const allCursor = nextCursorByFilter.all ?? null;
    if (allCursor === null) {
      return null;
    }
    if (statusFilter === "all") {
      return allCursor;
    }
    const filterCursor = nextCursorByFilter[statusFilter];
    return filterCursor !== undefined ? filterCursor : allCursor;
  }, [nextCursorByFilter, statusFilter]);

  async function handleLoadMore() {
    if (!activeNextCursor || isLoadingMore) {
      return;
    }

    const requestFilter = statusFilter;
    setIsLoadingMore(true);
    try {
      const params = new URLSearchParams();
      params.set("cursor", activeNextCursor);
      params.set("limit", String(TRACKER_PAGE_SIZE));
      if (requestFilter !== "all") {
        params.set("status", requestFilter);
      }
      const endpoint = ["/api/applications", params.toString()].join("?");

      const response = await fetch(endpoint, { method: "GET" });
      const payload: unknown = await response.json().catch(() => null);
      const parsed = parseClientApiEnvelope<TrackerApplicationItem[]>(
        payload,
        response.ok,
        "Gagal memuat lamaran berikutnya.",
      );

      if (!parsed.ok) {
        showToastError(parsed.message);
        return;
      }

      const incomingItems = parsed.data;
      setItems((prev) => {
        const seen = new Set(prev.map((entry) => entry.id));
        const merged = [...prev];
        for (const row of incomingItems) {
          if (!seen.has(row.id)) {
            seen.add(row.id);
            merged.push(row);
          }
        }
        return merged;
      });
      setNoteDrafts((prev) => {
        const next = { ...prev };
        for (const row of incomingItems) {
          if (next[row.id] === undefined) {
            next[row.id] = row.notes ?? "";
          }
        }
        return next;
      });
      if (parsed.meta?.statusCounts) {
        setStatusCounts(parsed.meta.statusCounts);
      }
      setNextCursorByFilter((prev) => ({
        ...prev,
        [requestFilter]: parsed.meta?.nextCursor ?? null,
      }));
    } catch {
      showToastError("Koneksi terputus saat memuat daftar lamaran.");
    } finally {
      setIsLoadingMore(false);
    }
  }

  function renderTrackerCard(item: TrackerApplicationItem, mode: ViewMode) {
    const colMeta = TRACKER_COLUMN_BY_STATUS[item.status] ?? DEFAULT_TRACKER_COLUMN;
    const safePortalUrl = safeExternalUrl(item.sourceUrl);
    const workModeLabel = WORK_MODE_LABELS[item.workMode] ?? item.workMode;
    const locationLabel = item.city?.trim() || item.locationRaw?.trim() || "Indonesia";
    const activityDateLabel = formatShortDateId(item.appliedAt ?? item.createdAt);
    const isStatusPending = Boolean(pendingStatusIds[item.id]);
    const isDeletePending = Boolean(pendingDeleteIds[item.id]);

    const currentStatusIndex = STATUS_SEQUENCE.indexOf(item.status);
    const prevStatus = currentStatusIndex > 0 ? STATUS_SEQUENCE[currentStatusIndex - 1] : undefined;
    const nextStatus =
      currentStatusIndex >= 0 && currentStatusIndex < STATUS_SEQUENCE.length - 1
        ? STATUS_SEQUENCE[currentStatusIndex + 1]
        : undefined;

    const noteText = noteDrafts[item.id] ?? item.notes ?? "";
    const isNotesOpen = Boolean(expandedNotes[item.id]);
    const noteSaveState = noteSaveStates[item.id] ?? "idle";

    return (
      <article
        key={item.id}
        className={cn(
          "min-w-0 rounded-[12px] border border-[#E5E7EB] bg-white p-4 shadow-card transition-colors hover:border-[#CBD5E1]",
          mode === "list" && "p-4 sm:p-5",
        )}
      >
        <div
          className={cn(
            "flex flex-col gap-3",
            mode === "list" && "lg:flex-row lg:items-start lg:justify-between lg:gap-5",
          )}
        >
          {/* Identity + Role Info */}
          <div className="flex min-w-0 flex-1 items-start gap-3">
            <Monogram name={item.companyName} size={mode === "list" ? "md" : "sm"} />

            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-1.5">
                {mode === "list" ? (
                  <Chip variant={colMeta.chipVariant}>{colMeta.label}</Chip>
                ) : null}

                {item.matchOverallScore !== null ? (
                  <Chip variant="match">
                    <span className="tnum-strict">{Math.round(item.matchOverallScore)}</span>% Cocok
                  </Chip>
                ) : null}

                {item.hasCoverLetter ? (
                  <button
                    type="button"
                    onClick={() => void handleOpenCoverLetterModal(item)}
                    className="inline-flex min-h-[44px] cursor-pointer items-center gap-1 rounded-full border border-[#99F6E4] bg-[#F0FDFA] px-3 py-0.5 text-[11px] font-semibold text-[#0F766E] transition-colors hover:bg-[#CCFBF1] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F766E] sm:min-h-[30px] sm:px-2.5"
                  >
                    <FileText className="h-3 w-3 shrink-0" aria-hidden="true" />
                    <span>Lihat Draf Surat</span>
                  </button>
                ) : null}
              </div>

              <h3 className="mt-1.5 text-sm font-bold leading-snug text-[#111827] sm:text-[15px]">
                <Link
                  href={`/jobs/${item.jobId}`}
                  className="line-clamp-2 transition-colors hover:text-[#0F766E] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F766E]"
                >
                  {item.jobTitle}
                </Link>
              </h3>

              <p className="mt-0.5 truncate text-xs font-semibold text-[#334155]">
                {item.companyName}
              </p>

              <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#5B6779]">
                <span className="inline-flex items-center gap-1">
                  <MapPin className="h-3.5 w-3.5 shrink-0 text-[#0F766E]" aria-hidden="true" />
                  <span className="truncate">
                    {locationLabel} · {workModeLabel}
                  </span>
                </span>
                <span>{getPortalDisplayLabel(item.sourcePortal)}</span>
                {activityDateLabel ? (
                  <span>
                    {item.appliedAt ? "Dilamar" : "Disimpan"} {activityDateLabel}
                  </span>
                ) : null}
              </div>
            </div>
          </div>

          {/* Controls */}
          <div
            className={cn(
              "flex flex-col gap-2 border-t border-[#F1F5F9] pt-3",
              mode === "list" && "lg:w-[320px] lg:shrink-0 lg:border-t-0 lg:pt-0",
            )}
          >
            {/* Stage Selector & Quick Move */}
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={!prevStatus || isStatusPending}
                onClick={() => {
                  if (prevStatus) {
                    void handleStatusChange(item.id, prevStatus);
                  }
                }}
                aria-label="Mundurkan tahap lamaran"
                title={
                  prevStatus
                    ? `Pindah ke ${APPLICATION_STATUS_LABELS[prevStatus]}`
                    : "Sudah di tahap awal"
                }
                className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] text-[#475569] transition-colors hover:bg-[#F1F5F9] disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F766E] sm:h-9 sm:w-9 sm:min-h-[36px] sm:min-w-[36px]"
              >
                <ChevronLeft className="h-4 w-4" aria-hidden="true" />
              </button>

              <select
                value={item.status}
                disabled={isStatusPending}
                onChange={(event) => {
                  const chosen = event.target.value as ApplicationStatus;
                  void handleStatusChange(item.id, chosen);
                }}
                aria-label="Ubah status lamaran"
                className="min-h-[44px] min-w-0 flex-1 rounded-lg border border-[#D1D5DB] bg-white px-2.5 text-xs font-semibold text-[#111827] transition-colors focus:border-[#0F766E] focus:outline-none focus:ring-2 focus:ring-[#0F766E]/20 disabled:cursor-wait disabled:opacity-60 sm:h-9 sm:min-h-[36px]"
              >
                {STATUS_SEQUENCE.map((statusOption) => (
                  <option key={statusOption} value={statusOption}>
                    {APPLICATION_STATUS_LABELS[statusOption]}
                  </option>
                ))}
              </select>

              <button
                type="button"
                disabled={!nextStatus || isStatusPending}
                onClick={() => {
                  if (nextStatus) {
                    void handleStatusChange(item.id, nextStatus);
                  }
                }}
                aria-label="Majukan tahap lamaran"
                title={
                  nextStatus
                    ? `Pindah ke ${APPLICATION_STATUS_LABELS[nextStatus]}`
                    : "Sudah di tahap akhir"
                }
                className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] text-[#475569] transition-colors hover:bg-[#F1F5F9] disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F766E] sm:h-9 sm:w-9 sm:min-h-[36px] sm:min-w-[36px]"
              >
                <ChevronRight className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            {/* Action Row: Notes toggle, Detail & Cover Letter link, External Portal Link, Remove */}
            <div className="flex flex-wrap items-center justify-between gap-1.5">
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => toggleNotesExpanded(item.id)}
                  aria-expanded={isNotesOpen}
                  className={cn(
                    "inline-flex min-h-[44px] min-w-[44px] items-center gap-1.5 rounded-lg border px-2.5 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F766E] sm:min-h-[36px]",
                    isNotesOpen || noteText.trim().length > 0
                      ? "border-[#99F6E4] bg-[#F0FDFA] text-[#0F766E] hover:bg-[#CCFBF1]"
                      : "border-[#E5E7EB] bg-white text-[#475569] hover:bg-[#F8FAFC]",
                  )}
                >
                  <StickyNote className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>{noteText.trim().length > 0 ? "Catatan" : "Tambah Catatan"}</span>
                  {isNotesOpen ? (
                    <ChevronUp className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  ) : (
                    <ChevronDown className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  )}
                </button>

                <Link
                  href={`/jobs/${item.jobId}#cover-letter`}
                  className="inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-lg border border-[#99F6E4] bg-[#F0FDFA] px-2.5 text-xs font-semibold text-[#0F766E] transition-colors hover:bg-[#CCFBF1] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F766E] sm:min-h-[36px]"
                >
                  <FileText className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>Buka Detail &amp; Surat</span>
                </Link>
              </div>

              <div className="flex items-center gap-1.5">
                {safePortalUrl ? (
                  <a
                    href={safePortalUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-lg border border-[#E5E7EB] bg-white px-2.5 text-xs font-semibold text-[#334155] transition-colors hover:bg-[#F9FAFB] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F766E] sm:min-h-[36px]"
                    title="Buka halaman asli lowongan"
                  >
                    <span>Portal</span>
                    <ExternalLink className="h-3 w-3 shrink-0" aria-hidden="true" />
                  </a>
                ) : null}

                <button
                  type="button"
                  disabled={isDeletePending}
                  onClick={() => void handleDeleteApplication(item.id)}
                  aria-label="Hapus lamaran dari pelacak"
                  title="Hapus dari pelacak"
                  className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg border border-[#FECDD3] bg-[#FFF1F2] px-2 text-xs font-semibold text-[#BE123C] transition-colors hover:bg-[#FFE4E6] disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#BE123C] sm:min-h-[36px] sm:min-w-[36px]"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* Collapsed note snippet preview */}
        {!isNotesOpen && noteText.trim().length > 0 ? (
          <button
            type="button"
            onClick={() => toggleNotesExpanded(item.id)}
            className="mt-2.5 flex min-h-[44px] w-full items-center gap-2 rounded-lg border border-[#F1F5F9] bg-[#F8FAFC] px-3 py-2 text-left text-xs text-[#475569] transition-colors hover:border-[#E2E8F0] sm:min-h-[36px]"
          >
            <StickyNote className="h-3.5 w-3.5 shrink-0 text-[#0F766E]" aria-hidden="true" />
            <span className="line-clamp-1">{noteText}</span>
          </button>
        ) : null}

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
              id={`notes-${item.id}`}
              rows={3}
              maxLength={2000}
              value={noteText}
              onChange={(event) => handleNotesChange(item.id, event.target.value)}
              onBlur={() => handleNotesBlur(item.id)}
              placeholder="Catat kontak rekruter, jadwal wawancara, tautan portofolio, atau evaluasi hasil..."
              className="w-full resize-y rounded-lg border border-[#D1D5DB] bg-white px-3 py-2 text-xs leading-relaxed text-[#111827] placeholder:text-[#94A3B8] focus:border-[#0F766E] focus:outline-none focus:ring-2 focus:ring-[#0F766E]/20"
            />
          </div>
        ) : null}
      </article>
    );
  }

  return (
    <div className="min-h-[calc(100vh-144px)] bg-[#F5F7FA]">
      {/* Header Band */}
      <section className="border-b border-[#E5E7EB] bg-white">
        <div className="mx-auto flex max-w-[1200px] flex-col justify-between gap-4 px-4 py-8 sm:flex-row sm:items-end sm:px-6 lg:px-[52px]">
          <div className="max-w-2xl">
            <Chip variant="teal">Pelacak Progres Lamaran</Chip>
            <h1 className="mt-2.5 text-2xl font-extrabold tracking-tight text-[#111827] sm:text-3xl">
              Pelacak Lamaran Kerja
            </h1>
            <p className="mt-1.5 text-sm leading-relaxed text-[#5B6779]">
              Pantau progres setiap lamaranmu dari tersimpan hingga penawaran kerja.
            </p>
          </div>

          <Link
            href="/jobs"
            className={buttonVariants({
              variant: "primary",
              size: "md",
              className: "min-h-[44px] w-full shrink-0 sm:w-auto",
            })}
          >
            <span>Cari Lowongan Baru</span>
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        </div>
      </section>

      <section className="mx-auto max-w-[1200px] space-y-6 px-4 py-7 sm:px-6 lg:px-[52px]">
        {/* Error Toast */}
        {toastError ? (
          <div
            role="alert"
            aria-live="polite"
            className="flex items-center justify-between gap-3 rounded-xl border border-[#FECDD3] bg-[#FFF1F2] px-4 py-2.5 text-xs font-medium text-[#BE123C] shadow-card"
          >
            <div className="flex items-start gap-2">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{toastError}</span>
            </div>
            <button
              type="button"
              onClick={dismissToastError}
              aria-label="Tutup pemberitahuan galat"
              className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-md text-[#BE123C] transition-colors hover:bg-[#FFE4E6] sm:min-h-[36px] sm:min-w-[36px]"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        ) : null}

        {/* 4 KPI Summary Cards */}
        <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
          <div className="rounded-[12px] border border-[#E5E7EB] bg-white p-4 shadow-card">
            <p className="text-xs font-semibold text-[#5B6779]">Total Lamaran</p>
            <p className="mt-1.5 text-2xl font-extrabold text-[#111827] sm:text-3xl">
              <span className="tnum-strict">{totalAll}</span>
            </p>
            <p className="mt-1 text-[11px] text-[#64748B]">Semua peluang yang dipantau</p>
          </div>

          <div className="rounded-[12px] border border-[#99F6E4] bg-[#F0FDFA]/50 p-4 shadow-card">
            <p className="text-xs font-semibold text-[#0F766E]">Sudah Melamar</p>
            <p className="mt-1.5 text-2xl font-extrabold text-[#0F766E] sm:text-3xl">
              <span className="tnum-strict">{statusCounts.applied}</span>
            </p>
            <p className="mt-1 text-[11px] text-[#475569]">Lamaran terkirim ke rekruter</p>
          </div>

          <div className="rounded-[12px] border border-[#FDE68A] bg-[#FFFBEB]/60 p-4 shadow-card">
            <p className="text-xs font-semibold text-[#B45309]">Tahap Wawancara</p>
            <p className="mt-1.5 text-2xl font-extrabold text-[#B45309] sm:text-3xl">
              <span className="tnum-strict">{statusCounts.interview}</span>
            </p>
            <p className="mt-1 text-[11px] text-[#64748B]">Sedang tes atau wawancara</p>
          </div>

          <div className="rounded-[12px] border border-[#86EFAC] bg-[#F0FDF4]/70 p-4 shadow-card">
            <p className="text-xs font-semibold text-[#15803D]">Penawaran Masuk</p>
            <p className="mt-1.5 text-2xl font-extrabold text-[#15803D] sm:text-3xl">
              <span className="tnum-strict">{statusCounts.offer}</span>
            </p>
            <p className="mt-1 text-[11px] text-[#475569]">Offering diterima</p>
          </div>
        </div>

        {/* Empty State vs Active Workspace */}
        {items.length === 0 && totalAll === 0 ? (
          <div className="rounded-[16px] border border-dashed border-[#CBD5E1] bg-white px-6 py-14 text-center shadow-card">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl border border-[#99F6E4] bg-[#F0FDFA] text-[#0F766E]">
              <Bookmark className="h-6 w-6" aria-hidden="true" />
            </div>
            <h2 className="mt-4 text-lg font-bold text-[#111827]">
              Belum Ada Lamaran yang Dipantau
            </h2>
            <p className="mx-auto mt-1.5 max-w-md text-sm leading-relaxed text-[#5B6779]">
              Simpan lowongan yang menarik dari katalog agar kamu bisa melacak progres lamaran,
              mencatat kontak rekruter, dan menyiapkan surat lamaran di satu tempat.
            </p>
            <Link
              href="/jobs"
              className={buttonVariants({
                variant: "primary",
                size: "lg",
                className: "mt-6 min-h-[44px]",
              })}
            >
              <span>Jelajahi Katalog Lowongan</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          </div>
        ) : (
          <>
            {/* Toolbar: Search + Portal/Draft/Sort Filters + View Switcher + Status Pills */}
            <div className="rounded-[12px] border border-[#E5E7EB] bg-white p-3.5 shadow-card sm:p-4">
              <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                {/* Search input */}
                <div className="relative min-w-0 flex-1 lg:max-w-sm">
                  <Search
                    className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#64748B]"
                    aria-hidden="true"
                  />
                  <input
                    type="search"
                    value={searchQuery}
                    onChange={(event) => setSearchQuery(event.target.value)}
                    placeholder="Cari posisi, perusahaan, atau kota..."
                    aria-label="Cari posisi atau perusahaan di pelacak"
                    className="min-h-[44px] w-full rounded-lg border border-[#D1D5DB] bg-[#F9FAFB] pr-12 pl-9 text-sm text-[#111827] placeholder:text-[#94A3B8] transition-colors focus:border-[#0F766E] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0F766E]/20 sm:min-h-[40px] sm:pr-9"
                  />
                  {searchQuery.length > 0 ? (
                    <button
                      type="button"
                      onClick={() => setSearchQuery("")}
                      aria-label="Hapus kata kunci pencarian"
                      className="absolute top-1/2 right-0.5 inline-flex min-h-[44px] min-w-[44px] -translate-y-1/2 items-center justify-center rounded-md text-[#64748B] hover:bg-[#E2E8F0] sm:right-1 sm:min-h-[36px] sm:min-w-[36px]"
                    >
                      <X className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  ) : null}
                </div>

                {/* Filters + View Switcher */}
                <div className="flex flex-col gap-2.5 sm:flex-row sm:flex-wrap sm:items-center">
                  <div className="grid grid-cols-1 gap-2 sm:flex sm:flex-wrap sm:items-center">
                    <select
                      value={portalFilter}
                      onChange={(event) => setPortalFilter(event.target.value)}
                      aria-label="Filter portal lowongan"
                      className="min-h-[44px] rounded-lg border border-[#D1D5DB] bg-white px-3 text-xs font-semibold text-[#111827] transition-colors focus:border-[#0F766E] focus:outline-none focus:ring-2 focus:ring-[#0F766E]/20 sm:min-h-[38px]"
                    >
                      <option value="all">Semua Portal</option>
                      {availablePortals.map((portal) => (
                        <option key={portal} value={portal}>
                          {getPortalDisplayLabel(portal)}
                        </option>
                      ))}
                    </select>

                    <select
                      value={coverLetterFilter}
                      onChange={(event) =>
                        setCoverLetterFilter(event.target.value as CoverLetterFilter)
                      }
                      aria-label="Filter status draf surat lamaran"
                      className="min-h-[44px] rounded-lg border border-[#D1D5DB] bg-white px-3 text-xs font-semibold text-[#111827] transition-colors focus:border-[#0F766E] focus:outline-none focus:ring-2 focus:ring-[#0F766E]/20 sm:min-h-[38px]"
                    >
                      <option value="all">Semua Status Surat</option>
                      <option value="with_draft">Ada Draf Surat</option>
                    </select>

                    <select
                      value={sortBy}
                      onChange={(event) => setSortBy(event.target.value as SortOption)}
                      aria-label="Urutkan daftar lamaran"
                      className="min-h-[44px] rounded-lg border border-[#D1D5DB] bg-white px-3 text-xs font-semibold text-[#111827] transition-colors focus:border-[#0F766E] focus:outline-none focus:ring-2 focus:ring-[#0F766E]/20 sm:min-h-[38px]"
                    >
                      <option value="recent">Urutkan: Terbaru</option>
                      <option value="match_desc">Urutkan: Skor Cocok</option>
                    </select>
                  </div>

                  {/* View Switcher */}
                  <fieldset className="inline-flex w-full rounded-lg border border-[#E5E7EB] bg-[#F8FAFC] p-1 sm:w-auto">
                    <legend className="sr-only">Pilih tampilan pelacak</legend>
                    <button
                      type="button"
                      aria-pressed={viewMode === "kanban"}
                      onClick={() => handleViewModeChange("kanban")}
                      className={cn(
                        "inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-md px-3 text-xs font-semibold transition-colors sm:min-h-[36px] sm:flex-initial",
                        viewMode === "kanban"
                          ? "bg-white text-[#0F766E] shadow-xs"
                          : "text-[#5B6779] hover:text-[#111827]",
                      )}
                    >
                      <LayoutGrid className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Kanban</span>
                    </button>

                    <button
                      type="button"
                      aria-pressed={viewMode === "list"}
                      onClick={() => handleViewModeChange("list")}
                      className={cn(
                        "inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-md px-3 text-xs font-semibold transition-colors sm:min-h-[36px] sm:flex-initial",
                        viewMode === "list"
                          ? "bg-white text-[#0F766E] shadow-xs"
                          : "text-[#5B6779] hover:text-[#111827]",
                      )}
                    >
                      <List className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Daftar</span>
                    </button>
                  </fieldset>
                </div>
              </div>

              {/* 390px-safe Horizontal Status Filter Pill Row */}
              <div className="mt-3 flex min-w-0 items-center gap-2 overflow-x-auto border-t border-[#F1F5F9] pt-3 pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                <button
                  type="button"
                  aria-pressed={statusFilter === "all"}
                  onClick={() => handleStatusFilterChange("all")}
                  className={cn(
                    "inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center gap-1.5 rounded-full border px-3 text-xs font-semibold whitespace-nowrap transition-colors sm:min-h-[36px]",
                    statusFilter === "all"
                      ? "border-[#0F766E] bg-[#0F766E] text-white"
                      : "border-[#E5E7EB] bg-white text-[#334155] hover:bg-[#F8FAFC]",
                  )}
                >
                  <span>Semua</span>
                  <span className="tnum-strict rounded-full bg-black/10 px-1.5 py-0.2 text-[11px]">
                    {totalAll}
                  </span>
                </button>

                {TRACKER_COLUMNS.map((col) => {
                  const isActive = statusFilter === col.status;
                  return (
                    <button
                      key={col.status}
                      type="button"
                      aria-pressed={isActive}
                      onClick={() => handleStatusFilterChange(col.status)}
                      className={cn(
                        "inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center gap-1.5 rounded-full border px-3 text-xs font-semibold whitespace-nowrap transition-colors sm:min-h-[36px]",
                        isActive
                          ? "border-[#0F766E] bg-[#F0FDFA] text-[#0F766E]"
                          : "border-[#E5E7EB] bg-white text-[#334155] hover:bg-[#F8FAFC]",
                      )}
                    >
                      <span
                        aria-hidden="true"
                        className={cn("h-2 w-2 shrink-0 rounded-full", col.dotClass)}
                      />
                      <span>{col.shortLabel}</span>
                      <span className="tnum-strict rounded-full bg-[#F1F5F9] px-1.5 py-0.2 text-[11px] text-[#475569]">
                        {statusCounts[col.status]}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Filtered Empty Result */}
            {filteredItems.length === 0 ? (
              <div className="rounded-[14px] border border-[#E5E7EB] bg-white px-6 py-12 text-center shadow-card">
                <p className="text-sm font-bold text-[#111827]">
                  Tidak ada lamaran yang sesuai filter saat ini
                </p>
                <p className="mt-1 text-xs text-[#5B6779]">
                  Coba ubah kata kunci pencarian, portal, atau tahap status lainnya.
                </p>
                <Button
                  variant="secondary"
                  size="sm"
                  className="mt-4 h-auto min-h-[44px] sm:min-h-[36px]"
                  onClick={() => {
                    setSearchQuery("");
                    handleStatusFilterChange("all");
                    setPortalFilter("all");
                    setCoverLetterFilter("all");
                  }}
                >
                  Tampilkan Semua Lamaran
                </Button>
              </div>
            ) : viewMode === "kanban" ? (
              <div className="space-y-3">
                {/* Mobile (<768px) Single Active-Stage Tab Selector when statusFilter === "all" */}
                {statusFilter === "all" ? (
                  <div
                    role="tablist"
                    aria-label="Pilih tahap lamaran di tampilan seluler"
                    className="flex min-w-0 items-center gap-2 overflow-x-auto pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden md:hidden"
                  >
                    {TRACKER_COLUMNS.map((col) => {
                      const isTabActive = mobileActiveStage === col.status;
                      const stageCount = itemsByStatus[col.status].length;
                      return (
                        <button
                          key={col.status}
                          type="button"
                          role="tab"
                          aria-selected={isTabActive}
                          onClick={() => handleMobileStageChange(col.status)}
                          className={cn(
                            "inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center gap-1.5 rounded-xl border px-3 text-xs font-semibold whitespace-nowrap transition-colors",
                            isTabActive
                              ? "border-[#0F766E] bg-[#0F766E] text-white shadow-xs"
                              : "border-[#E5E7EB] bg-white text-[#334155] hover:bg-[#F8FAFC]",
                          )}
                        >
                          <span
                            aria-hidden="true"
                            className={cn(
                              "h-2 w-2 shrink-0 rounded-full",
                              isTabActive ? "bg-white" : col.dotClass,
                            )}
                          />
                          <span>{col.shortLabel}</span>
                          <span
                            className={cn(
                              "tnum-strict rounded-full px-1.5 py-0.2 text-[11px]",
                              isTabActive
                                ? "bg-white/20 text-white"
                                : "bg-[#F1F5F9] text-[#475569]",
                            )}
                          >
                            {stageCount}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                ) : null}

                {/* Kanban Columns (single active stage on <768px when statusFilter === "all"; scrollable columns on lg+) */}
                <div
                  className={cn(
                    "gap-4",
                    visibleColumns.length === 1
                      ? "grid grid-cols-1"
                      : "grid grid-cols-1 md:grid-cols-2 lg:flex lg:items-start lg:overflow-x-auto lg:pb-3",
                  )}
                >
                  {visibleColumns.map((column) => {
                    const columnItems = itemsByStatus[column.status];
                    const hideOnMobile =
                      statusFilter === "all" && column.status !== mobileActiveStage;
                    return (
                      <section
                        key={column.status}
                        aria-label={`Kolom ${column.label}`}
                        className={cn(
                          "flex min-w-0 flex-col rounded-[14px] border border-[#E5E7EB] bg-[#F8FAFC] p-3",
                          visibleColumns.length > 1 && "lg:w-[292px] lg:min-w-[292px] lg:shrink-0",
                          hideOnMobile && "hidden md:flex",
                        )}
                      >
                        <div
                          className={cn(
                            "mb-3 flex items-center justify-between gap-2 rounded-xl border px-3 py-2.5",
                            column.headerBgClass,
                            column.headerBorderClass,
                          )}
                        >
                          <div className="flex min-w-0 items-center gap-2">
                            <span
                              aria-hidden="true"
                              className={cn("h-2.5 w-2.5 shrink-0 rounded-full", column.dotClass)}
                            />
                            <h2 className="truncate text-xs font-bold text-[#111827]">
                              {column.label}
                            </h2>
                          </div>
                          <span className="tnum-strict shrink-0 rounded-full bg-white px-2 py-0.5 text-xs font-bold text-[#334155] shadow-2xs">
                            {columnItems.length}
                          </span>
                        </div>

                        {columnItems.length === 0 ? (
                          <div className="flex min-h-[120px] items-center justify-center rounded-xl border border-dashed border-[#CBD5E1] bg-white/60 p-4 text-center text-xs text-[#64748B]">
                            Belum ada lamaran di tahap {column.shortLabel.toLowerCase()}.
                          </div>
                        ) : (
                          <div className="space-y-3">
                            {columnItems.map((item) => renderTrackerCard(item, "kanban"))}
                          </div>
                        )}
                      </section>
                    );
                  })}
                </div>
              </div>
            ) : (
              /* List View */
              <div className="space-y-3">
                {filteredItems.map((item) => renderTrackerCard(item, "list"))}
              </div>
            )}

            {/* Cursor Pagination */}
            {activeNextCursor ? (
              <div className="flex justify-center pt-2">
                <Button
                  variant="secondary"
                  size="lg"
                  disabled={isLoadingMore}
                  onClick={() => void handleLoadMore()}
                  className="min-h-[44px] w-full sm:w-auto"
                >
                  {isLoadingMore ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                      <span>Memuat Lamaran...</span>
                    </>
                  ) : (
                    <span>Muat Lebih Banyak</span>
                  )}
                </Button>
              </div>
            ) : null}
          </>
        )}
      </section>

      {coverLetterModal ? (
        <div className="fixed inset-0 z-50 flex items-end justify-center p-0 sm:items-center sm:p-4">
          <button
            type="button"
            tabIndex={-1}
            aria-label="Tutup dialog pratinjau surat lamaran"
            onClick={() => setCoverLetterModal(null)}
            className="fixed inset-0 bg-[#0F172A]/50"
          />
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="tracker-cover-letter-title"
            className="relative z-10 flex max-h-[88vh] w-full flex-col overflow-hidden rounded-t-2xl border border-[#E5E7EB] bg-white shadow-2xl sm:max-w-[640px] sm:rounded-2xl"
          >
            <div className="flex items-start justify-between gap-3 border-b border-[#E5E7EB] px-5 py-4">
              <div className="min-w-0">
                <p className="text-[11px] font-bold uppercase tracking-wide text-[#0F766E]">
                  Pratinjau Surat Lamaran
                </p>
                <h2
                  id="tracker-cover-letter-title"
                  className="mt-0.5 truncate text-base font-bold text-[#111827]"
                >
                  {coverLetterModal.jobTitle}
                </h2>
                <p className="truncate text-xs text-[#5B6779]">{coverLetterModal.companyName}</p>
              </div>

              <button
                type="button"
                aria-label="Tutup pratinjau surat lamaran"
                onClick={() => setCoverLetterModal(null)}
                className="inline-flex min-h-[44px] min-w-[44px] shrink-0 cursor-pointer items-center justify-center rounded-lg border border-[#E5E7EB] bg-[#F9FAFB] text-[#334155] hover:bg-[#F1F5F9]"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
              {coverLetterModal.loading ? (
                <div className="flex items-center justify-center gap-2 py-12 text-sm text-[#5B6779]">
                  <Loader2 className="h-4 w-4 animate-spin text-[#0F766E]" aria-hidden="true" />
                  <span>Memuat draf surat lamaran...</span>
                </div>
              ) : coverLetterModal.error ? (
                <div
                  role="alert"
                  className="rounded-xl border border-[#FECDD3] bg-[#FFF1F2] p-4 text-xs font-medium text-[#BE123C]"
                >
                  {coverLetterModal.error}
                </div>
              ) : coverLetterModal.draft ? (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <Chip variant="teal">
                      <span>
                        {coverLetterModal.draft.language === "en" ? "Inggris" : "Indonesia"}
                      </span>
                    </Chip>
                    <Chip variant="neutral">
                      <span className="capitalize">{coverLetterModal.draft.tone}</span>
                    </Chip>
                  </div>
                  <div className="rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] p-4">
                    <pre className="whitespace-pre-wrap break-words font-sans text-xs leading-relaxed text-[#111827] sm:text-[13px]">
                      {coverLetterModal.draft.content}
                    </pre>
                  </div>
                </div>
              ) : null}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E5E7EB] bg-[#F9FAFB] px-5 py-3.5">
              {coverLetterModal.draft ? (
                <Button
                  type="button"
                  variant="secondary"
                  size="md"
                  onClick={() => void handleCopyCoverLetterModalDraft()}
                  className="min-h-[44px]"
                >
                  {coverLetterModal.copied ? (
                    <Check className="h-4 w-4 text-[#15803D]" aria-hidden="true" />
                  ) : (
                    <Copy className="h-4 w-4" aria-hidden="true" />
                  )}
                  <span>{coverLetterModal.copied ? "Teks Tersalin" : "Salin Draf"}</span>
                </Button>
              ) : (
                <span />
              )}

              <Link
                href={`/jobs/${coverLetterModal.jobId}#cover-letter`}
                className={buttonVariants({
                  variant: "primary",
                  size: "md",
                  className: "min-h-[44px]",
                })}
              >
                <span>Sunting di Halaman Lowongan →</span>
              </Link>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
