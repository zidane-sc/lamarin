"use client";

import type { ApplicationStatus, SavedApplicationRecordDto } from "@lamarin/db";
import {
  AlertCircle,
  ArrowRight,
  Award,
  Bookmark,
  Check,
  ChevronLeft,
  ChevronRight,
  Download,
  GripHorizontal,
  LayoutGrid,
  List,
  Loader2,
  MessageSquare,
  RotateCcw,
  Search,
  Send,
  SlidersHorizontal,
  Undo2,
  X,
} from "lucide-react";
import Link from "next/link";
import {
  type DragEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Button, buttonVariants } from "@/components/ui/Button";
import { cn } from "@/components/ui/cn";
import { getPortalDisplayLabel, WORK_MODE_LABELS, WORK_MODES } from "@/lib/catalog/format";
import {
  type NoteSaveState,
  TrackerCard,
  type TrackerDrawerTab,
  type TrackerViewMode,
} from "./TrackerCard";
import { TrackerDetailDrawer } from "./TrackerDetailDrawer";
import {
  APPLICATION_STATUS_LABELS,
  computeTrackerPipelineMetrics,
  filterAndSortTrackerItems,
  formatTrackerCsv,
  parseClientApiEnvelope,
  TRACKER_COLUMNS,
  TRACKER_SORT_OPTIONS,
  TRACKER_STATUS_SEQUENCE,
  type TrackerApplicationItem,
  type TrackerCoverLetterFilter,
  type TrackerSortOption,
  type TrackerStatusCounts,
  type TrackerStatusFilter,
  type TrackerWorkModeFilter,
} from "./tracker-constants";

export interface TrackerWorkspaceProps {
  initialItems: TrackerApplicationItem[];
  initialNextCursor: string | null;
  initialStatusCounts?: TrackerStatusCounts;
}

const TRACKER_PAGE_SIZE = 60;
const NOTES_DEBOUNCE_MS = 600;
const VIEW_MODE_STORAGE_KEY = "lamarin_tracker_view_mode";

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
  for (const status of TRACKER_STATUS_SEQUENCE) {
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
    Partial<Record<TrackerStatusFilter, string | null>>
  >(() => ({
    all: initialNextCursor,
  }));

  const [viewMode, setViewMode] = useState<TrackerViewMode>("kanban");
  const [statusFilter, setStatusFilter] = useState<TrackerStatusFilter>("all");
  const [portalFilter, setPortalFilter] = useState<string>("all");
  const [workModeFilter, setWorkModeFilter] = useState<TrackerWorkModeFilter>("all");
  const [coverLetterFilter, setCoverLetterFilter] = useState<TrackerCoverLetterFilter>("all");
  const [sortBy, setSortBy] = useState<TrackerSortOption>("recent");
  const [showMobileFilters, setShowMobileFilters] = useState<boolean>(false);
  const [mobileActiveStage, setMobileActiveStage] = useState<ApplicationStatus>(() =>
    resolveInitialMobileStage(initialItems),
  );
  const [searchQuery, setSearchQuery] = useState<string>("");

  const [isLoadingMore, setIsLoadingMore] = useState<boolean>(false);
  const [csvExported, setCsvExported] = useState<boolean>(false);
  const [toastError, setToastError] = useState<string | null>(null);
  const [moveFeedback, setMoveFeedback] = useState<{
    applicationId: string;
    jobTitle: string;
    fromStatus: ApplicationStatus;
    toStatus: ApplicationStatus;
  } | null>(null);
  const [liveAnnouncement, setLiveAnnouncement] = useState<string>("");

  const [pendingStatusIds, setPendingStatusIds] = useState<Record<string, boolean>>({});
  const [pendingDeleteIds, setPendingDeleteIds] = useState<Record<string, boolean>>({});

  const [noteDrafts, setNoteDrafts] = useState<Record<string, string>>(() => {
    const initial: Record<string, string> = {};
    for (const item of initialItems) {
      initial[item.id] = item.notes ?? "";
    }
    return initial;
  });
  const [noteSaveStates, setNoteSaveStates] = useState<Record<string, NoteSaveState>>({});

  // Kanban Drag & Drop state
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dragOverTarget, setDragOverTarget] = useState<{
    scope: "column" | "pill";
    status: ApplicationStatus;
  } | null>(null);
  const [justMovedId, setJustMovedId] = useState<string | null>(null);

  // Slide-over Detail & Cover Letter Drawer state
  const [drawerState, setDrawerState] = useState<{
    applicationId: string;
    tab: TrackerDrawerTab;
    focusNotesRequestKey?: number;
  } | null>(null);
  const focusNotesSeqRef = useRef<number>(0);

  const itemsRef = useRef<TrackerApplicationItem[]>(items);
  itemsRef.current = items;

  const noteDraftsRef = useRef<Record<string, string>>(noteDrafts);
  noteDraftsRef.current = noteDrafts;

  const noteSaveStatesRef = useRef<Record<string, NoteSaveState>>(noteSaveStates);
  noteSaveStatesRef.current = noteSaveStates;

  const isMountedRef = useRef<boolean>(true);
  const deletedIdsRef = useRef<Set<string>>(new Set());
  const confirmedItemsRef = useRef<Map<string, TrackerApplicationItem>>(
    new Map(initialItems.map((entry) => [entry.id, entry])),
  );
  const statusSeqRef = useRef<Record<string, number>>({});
  const noteTimersRef = useRef<Record<string, number>>({});
  const noteSeqRef = useRef<Record<string, number>>({});
  const toastTimerRef = useRef<number | undefined>(undefined);
  const moveToastTimerRef = useRef<number | undefined>(undefined);
  const justMovedTimerRef = useRef<number | undefined>(undefined);
  const csvTimerRef = useRef<number | undefined>(undefined);

  const draggingIdRef = useRef<string | null>(null);
  const dragDepthRef = useRef<Record<string, number>>({});
  const kanbanBoardScrollRef = useRef<HTMLDivElement | null>(null);
  const pendingFocusGripIdRef = useRef<string | null>(null);

  useEffect(() => {
    const focusId = pendingFocusGripIdRef.current;
    if (!focusId) {
      return;
    }
    const movedItem = items.find((entry) => entry.id === focusId);
    if (!movedItem) {
      return;
    }
    pendingFocusGripIdRef.current = null;
    window.requestAnimationFrame(() => {
      const cardEl = document.querySelector<HTMLElement>(
        `[data-tracker-card-id="${movedItem.id}"]`,
      );
      const gripEl = cardEl?.querySelector<HTMLElement>("[data-drag-handle='true']");
      if (gripEl) {
        gripEl.focus({ preventScroll: true });
        cardEl?.scrollIntoView({ block: "nearest", inline: "nearest" });
      }
    });
  }, [items]);

  useEffect(() => {
    try {
      const savedMode = window.localStorage.getItem(VIEW_MODE_STORAGE_KEY);
      if (savedMode === "kanban" || savedMode === "list") {
        setViewMode(savedMode);
      }
    } catch {
      // Ignore storage access restrictions
    }
  }, []);

  useEffect(() => {
    if (!draggingId) {
      return;
    }

    const handleWindowDragCleanup = () => {
      draggingIdRef.current = null;
      dragDepthRef.current = {};
      setDraggingId(null);
      setDragOverTarget(null);
    };

    const handleWindowKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        handleWindowDragCleanup();
      }
    };

    window.addEventListener("dragend", handleWindowDragCleanup);
    window.addEventListener("drop", handleWindowDragCleanup);
    window.addEventListener("keydown", handleWindowKeyDown);
    return () => {
      window.removeEventListener("dragend", handleWindowDragCleanup);
      window.removeEventListener("drop", handleWindowDragCleanup);
      window.removeEventListener("keydown", handleWindowKeyDown);
    };
  }, [draggingId]);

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

  function showMoveFeedback(payload: {
    applicationId: string;
    jobTitle: string;
    fromStatus: ApplicationStatus;
    toStatus: ApplicationStatus;
  }) {
    if (!isMountedRef.current) {
      return;
    }
    setMoveFeedback(payload);
    setLiveAnnouncement(
      `Lamaran ${payload.jobTitle} dipindahkan ke tahap ${APPLICATION_STATUS_LABELS[payload.toStatus]}.`,
    );
    window.clearTimeout(moveToastTimerRef.current);
    moveToastTimerRef.current = window.setTimeout(() => {
      if (isMountedRef.current) {
        setMoveFeedback(null);
      }
    }, 5500);
  }

  function clearDragState() {
    draggingIdRef.current = null;
    dragDepthRef.current = {};
    setDraggingId(null);
    setDragOverTarget(null);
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
      window.clearTimeout(moveToastTimerRef.current);
      window.clearTimeout(justMovedTimerRef.current);
      window.clearTimeout(csvTimerRef.current);
      flushPendingNotesRef.current({ keepalive: true, unmount: true });
    };
  }, []);

  const pipelineMetrics = useMemo(
    () => computeTrackerPipelineMetrics(statusCounts),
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

  const filteredItems = useMemo(
    () =>
      filterAndSortTrackerItems(items, {
        searchQuery,
        statusFilter,
        portalFilter,
        workModeFilter,
        coverLetterFilter,
        sortBy,
        noteDrafts,
      }),
    [
      coverLetterFilter,
      items,
      noteDrafts,
      portalFilter,
      searchQuery,
      sortBy,
      statusFilter,
      workModeFilter,
    ],
  );

  const activeSecondaryFilterCount =
    (portalFilter !== "all" ? 1 : 0) +
    (workModeFilter !== "all" ? 1 : 0) +
    (coverLetterFilter !== "all" ? 1 : 0);

  const hasSearchOrSecondaryFilters =
    searchQuery.trim().length > 0 || activeSecondaryFilterCount > 0;

  const hasActiveFilters = hasSearchOrSecondaryFilters || statusFilter !== "all";

  const stageTabCounts = useMemo<TrackerStatusCounts>(() => {
    if (!hasSearchOrSecondaryFilters) {
      return statusCounts;
    }
    const preStatusItems = filterAndSortTrackerItems(items, {
      searchQuery,
      statusFilter: "all",
      portalFilter,
      workModeFilter,
      coverLetterFilter,
      sortBy,
      noteDrafts,
    });
    return deriveStatusCountsFromItems(preStatusItems);
  }, [
    coverLetterFilter,
    hasSearchOrSecondaryFilters,
    items,
    noteDrafts,
    portalFilter,
    searchQuery,
    sortBy,
    statusCounts,
    workModeFilter,
  ]);

  const stageTabTotal = hasSearchOrSecondaryFilters
    ? stageTabCounts.saved +
      stageTabCounts.applied +
      stageTabCounts.interview +
      stageTabCounts.offer +
      stageTabCounts.rejected
    : pipelineMetrics.totalAll;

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

  const activeDrawerItem = useMemo(() => {
    if (!drawerState) {
      return null;
    }
    return items.find((entry) => entry.id === drawerState.applicationId) ?? null;
  }, [drawerState, items]);

  const drawerOrderedItems = useMemo(() => {
    if (viewMode === "list") {
      return filteredItems;
    }
    return [
      ...itemsByStatus.saved,
      ...itemsByStatus.applied,
      ...itemsByStatus.interview,
      ...itemsByStatus.offer,
      ...itemsByStatus.rejected,
    ];
  }, [filteredItems, itemsByStatus, viewMode]);

  const drawerNavigation = useMemo(() => {
    if (!activeDrawerItem) {
      return {
        hasPrev: false,
        hasNext: false,
        positionLabel: undefined,
        prevId: null as string | null,
        nextId: null as string | null,
      };
    }
    const list = drawerOrderedItems.length > 0 ? drawerOrderedItems : items;
    const index = list.findIndex((entry) => entry.id === activeDrawerItem.id);
    if (index === -1) {
      return {
        hasPrev: false,
        hasNext: false,
        positionLabel: undefined,
        prevId: null as string | null,
        nextId: null as string | null,
      };
    }
    return {
      hasPrev: index > 0,
      hasNext: index < list.length - 1,
      positionLabel: `${index + 1}/${list.length}`,
      prevId: index > 0 ? (list[index - 1]?.id ?? null) : null,
      nextId: index < list.length - 1 ? (list[index + 1]?.id ?? null) : null,
    };
  }, [activeDrawerItem, drawerOrderedItems, items]);

  function handleOpenDrawer(
    targetItem: TrackerApplicationItem,
    tab: TrackerDrawerTab = "notes",
    options?: { focusNotes?: boolean },
  ) {
    const focusNotesRequestKey = options?.focusNotes ? ++focusNotesSeqRef.current : undefined;
    setDrawerState({
      applicationId: targetItem.id,
      tab,
      focusNotesRequestKey,
    });
  }

  function handleDrawerNavigate(direction: "prev" | "next") {
    const targetId = direction === "prev" ? drawerNavigation.prevId : drawerNavigation.nextId;
    if (!targetId) {
      return;
    }
    flushPendingNotes();
    setDrawerState((prev) => (prev ? { applicationId: targetId, tab: prev.tab } : null));
  }

  async function handleStatusChange(
    applicationId: string,
    nextStatus: ApplicationStatus,
    options: { showFeedback?: boolean; highlightCard?: boolean; viaGripKeyboard?: boolean } = {},
  ) {
    const targetItem = itemsRef.current.find((entry) => entry.id === applicationId);
    if (!targetItem || targetItem.status === nextStatus) {
      return;
    }

    if (options.viaGripKeyboard) {
      pendingFocusGripIdRef.current = applicationId;
      if (statusFilter !== "all" && statusFilter !== nextStatus) {
        setStatusFilter("all");
      }
      setMobileActiveStage(nextStatus);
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

    if (options.highlightCard) {
      setJustMovedId(applicationId);
      window.clearTimeout(justMovedTimerRef.current);
      justMovedTimerRef.current = window.setTimeout(() => {
        if (isMountedRef.current) {
          setJustMovedId(null);
        }
      }, 1500);
    }

    if (options.showFeedback) {
      showMoveFeedback({
        applicationId,
        jobTitle: targetItem.jobTitle,
        fromStatus: previousItem.status,
        toStatus: nextStatus,
      });
    } else {
      setLiveAnnouncement(
        `Lamaran ${targetItem.jobTitle} diubah ke tahap ${APPLICATION_STATUS_LABELS[nextStatus]}.`,
      );
    }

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
        const fallbackItem = confirmedItemsRef.current.get(applicationId) ?? previousItem;
        setItems((prev) =>
          prev.map((entry) =>
            entry.id === applicationId
              ? {
                  ...entry,
                  status: fallbackItem.status,
                  appliedAt: fallbackItem.appliedAt,
                  updatedAt: fallbackItem.updatedAt,
                }
              : entry,
          ),
        );
        if (fallbackItem.status !== nextStatus) {
          setStatusCounts((prev) => ({
            ...prev,
            [nextStatus]: Math.max(0, prev[nextStatus] - 1),
            [fallbackItem.status]: prev[fallbackItem.status] + 1,
          }));
        }
        setMoveFeedback(null);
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

      const confirmedSnapshot: TrackerApplicationItem = {
        ...previousItem,
        status: parsed.data.status,
        notes: parsed.data.notes,
        appliedAt: parsed.data.appliedAt,
        updatedAt: parsed.data.updatedAt,
      };
      confirmedItemsRef.current.set(applicationId, confirmedSnapshot);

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
        const fallbackItem = confirmedItemsRef.current.get(applicationId) ?? previousItem;
        setItems((prev) =>
          prev.map((entry) =>
            entry.id === applicationId
              ? {
                  ...entry,
                  status: fallbackItem.status,
                  appliedAt: fallbackItem.appliedAt,
                  updatedAt: fallbackItem.updatedAt,
                }
              : entry,
          ),
        );
        if (fallbackItem.status !== nextStatus) {
          setStatusCounts((prev) => ({
            ...prev,
            [nextStatus]: Math.max(0, prev[nextStatus] - 1),
            [fallbackItem.status]: prev[fallbackItem.status] + 1,
          }));
        }
        setMoveFeedback(null);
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
    setLiveAnnouncement(`Lamaran ${removedItem.jobTitle} dihapus dari pelacak.`);

    if (drawerState?.applicationId === applicationId) {
      setDrawerState(null);
    }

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

      const confirmedPrev = confirmedItemsRef.current.get(applicationId);
      if (confirmedPrev) {
        confirmedItemsRef.current.set(applicationId, {
          ...confirmedPrev,
          notes: parsed.data.notes,
          updatedAt: parsed.data.updatedAt,
        });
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

  function handleInsertNoteTemplate(applicationId: string, snippet: string) {
    const existing = noteDraftsRef.current[applicationId] ?? "";
    const trimmed = existing.trim();
    const combined = trimmed.length === 0 ? snippet : `${trimmed}\n${snippet}`;
    const bounded = combined.slice(0, 2000);
    handleNotesChange(applicationId, bounded);
  }

  function handleViewModeChange(nextMode: TrackerViewMode) {
    if (nextMode !== viewMode) {
      flushPendingNotes();
      setViewMode(nextMode);
      try {
        window.localStorage.setItem(VIEW_MODE_STORAGE_KEY, nextMode);
      } catch {
        // Ignore storage restrictions
      }
    }
  }

  function handleStatusFilterChange(nextFilter: TrackerStatusFilter) {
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

  function handleResetAllFilters() {
    setSearchQuery("");
    handleStatusFilterChange("all");
    setPortalFilter("all");
    setWorkModeFilter("all");
    setCoverLetterFilter("all");
  }

  function handleExportCsv() {
    const sourceItems = filteredItems.length > 0 ? filteredItems : items;
    if (sourceItems.length === 0) {
      return;
    }
    const csvContent = formatTrackerCsv(sourceItems, noteDrafts);
    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    const todayIso = new Date().toISOString().slice(0, 10);
    link.href = url;
    link.setAttribute("download", `lamarin-tracker-${todayIso}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);

    setCsvExported(true);
    setLiveAnnouncement(`File CSV (${sourceItems.length} lamaran) berhasil diunduh.`);
    window.clearTimeout(csvTimerRef.current);
    csvTimerRef.current = window.setTimeout(() => {
      if (isMountedRef.current) {
        setCsvExported(false);
      }
    }, 2500);
  }

  // Drag & Drop handlers
  function handleDragStartCard(event: DragEvent<HTMLElement>, item: TrackerApplicationItem) {
    draggingIdRef.current = item.id;
    dragDepthRef.current = {};
    window.clearTimeout(justMovedTimerRef.current);
    setJustMovedId(null);
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("text/plain", item.id);
    event.dataTransfer.setData("application/x-lamarin-tracker-id", item.id);

    const startedId = item.id;
    window.requestAnimationFrame(() => {
      if (isMountedRef.current && draggingIdRef.current === startedId) {
        setDraggingId(startedId);
      }
    });
  }

  function handleDragEndCard() {
    clearDragState();
  }

  function handleStageDragEnter(
    event: DragEvent<HTMLElement>,
    scope: "column" | "pill",
    status: ApplicationStatus,
  ) {
    if (!draggingIdRef.current) {
      return;
    }
    event.preventDefault();
    const key = `${scope}:${status}`;
    for (const existingKey of Object.keys(dragDepthRef.current)) {
      if (existingKey !== key) {
        dragDepthRef.current[existingKey] = 0;
      }
    }
    dragDepthRef.current[key] = (dragDepthRef.current[key] ?? 0) + 1;

    const draggedItem = itemsRef.current.find((entry) => entry.id === draggingIdRef.current);
    if (draggedItem && draggedItem.status !== status) {
      setDragOverTarget({ scope, status });
    } else {
      setDragOverTarget(null);
    }
  }

  function autoScrollKanbanOnDrag(clientX: number, clientY: number) {
    const container = kanbanBoardScrollRef.current;
    if (container && container.scrollWidth > container.clientWidth) {
      const rect = container.getBoundingClientRect();
      const edgeThreshold = 68;
      if (clientX < rect.left + edgeThreshold) {
        container.scrollLeft -= 16;
      } else if (clientX > rect.right - edgeThreshold) {
        container.scrollLeft += 16;
      }
    }

    const verticalThreshold = 96;
    if (clientY > 0 && clientY < verticalThreshold) {
      window.scrollBy({ top: -14 });
    } else if (clientY > window.innerHeight - verticalThreshold) {
      window.scrollBy({ top: 14 });
    }
  }

  function handleStageDragOver(
    event: DragEvent<HTMLElement>,
    scope: "column" | "pill",
    status: ApplicationStatus,
  ) {
    if (!draggingIdRef.current) {
      return;
    }
    event.preventDefault();
    autoScrollKanbanOnDrag(event.clientX, event.clientY);
    const draggedItem = itemsRef.current.find((entry) => entry.id === draggingIdRef.current);
    const canDropHere = Boolean(draggedItem && draggedItem.status !== status);
    event.dataTransfer.dropEffect = canDropHere ? "move" : "none";
    if (canDropHere) {
      setDragOverTarget((prev) =>
        prev && prev.scope === scope && prev.status === status ? prev : { scope, status },
      );
    } else {
      setDragOverTarget((prev) => (prev ? null : prev));
    }
  }

  function handleStageDragLeave(
    event: DragEvent<HTMLElement>,
    scope: "column" | "pill",
    status: ApplicationStatus,
  ) {
    const key = `${scope}:${status}`;
    if (event.relatedTarget instanceof Node) {
      if (event.currentTarget.contains(event.relatedTarget)) {
        dragDepthRef.current[key] = Math.max(1, (dragDepthRef.current[key] ?? 1) - 1);
        return;
      }
      dragDepthRef.current[key] = 0;
      setDragOverTarget((prev) =>
        prev && prev.scope === scope && prev.status === status ? null : prev,
      );
      return;
    }

    const nextCount = Math.max(0, (dragDepthRef.current[key] ?? 1) - 1);
    dragDepthRef.current[key] = nextCount;
    if (nextCount === 0) {
      setDragOverTarget((prev) =>
        prev && prev.scope === scope && prev.status === status ? null : prev,
      );
    }
  }

  function handleStageDrop(event: DragEvent<HTMLElement>, targetStatus: ApplicationStatus) {
    event.preventDefault();
    const droppedId =
      draggingIdRef.current ||
      event.dataTransfer.getData("application/x-lamarin-tracker-id") ||
      event.dataTransfer.getData("text/plain");

    clearDragState();

    if (!droppedId) {
      return;
    }

    const draggedItem = itemsRef.current.find((entry) => entry.id === droppedId);
    if (!draggedItem || draggedItem.status === targetStatus) {
      return;
    }

    if (statusFilter !== "all" && statusFilter !== targetStatus) {
      setStatusFilter("all");
    }
    setMobileActiveStage(targetStatus);
    void handleStatusChange(droppedId, targetStatus, {
      showFeedback: true,
      highlightCard: true,
    });
  }

  function scrollKanbanBoardBy(deltaX: number) {
    const container = kanbanBoardScrollRef.current;
    if (!container) {
      return;
    }
    container.scrollBy({ left: deltaX, behavior: "smooth" });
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
      for (const row of incomingItems) {
        if (!confirmedItemsRef.current.has(row.id)) {
          confirmedItemsRef.current.set(row.id, row);
        }
      }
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

  const draggedItem = draggingId ? (items.find((entry) => entry.id === draggingId) ?? null) : null;

  return (
    <div className="min-h-[calc(100vh-144px)] bg-[#F5F7FA]">
      <div className="sr-only" aria-live="polite" aria-atomic="true">
        {liveAnnouncement}
      </div>

      {/* Header Band */}
      <section className="border-b border-[#E5E7EB] bg-white">
        <div className="mx-auto flex w-full max-w-[1640px] flex-col justify-between gap-3 px-4 py-3.5 sm:flex-row sm:items-end sm:gap-4 sm:px-5 sm:py-4 lg:px-6">
          <div className="max-w-2xl">
            <h1 className="text-2xl font-extrabold tracking-tight text-[#111827] sm:text-[28px]">
              Pelacak Lamaran Kerja
            </h1>
            <p className="mt-1 text-sm leading-relaxed text-[#5B6779]">
              Pantau progres setiap lamaranmu dari tersimpan hingga penawaran kerja — seret kartu di
              papan Kanban untuk pindah tahap.
            </p>
          </div>

          <div
            className={cn(
              "gap-2 sm:flex sm:items-center sm:gap-2.5",
              items.length > 0 ? "grid grid-cols-2" : "flex flex-col",
            )}
          >
            {items.length > 0 ? (
              <Button
                type="button"
                variant="secondary"
                size="md"
                onClick={handleExportCsv}
                className="min-h-[44px] w-full shrink-0 sm:w-auto"
              >
                {csvExported ? (
                  <>
                    <Check className="h-4 w-4 text-[#15803D]" aria-hidden="true" />
                    <span className="text-[#15803D]">CSV Diunduh</span>
                  </>
                ) : (
                  <>
                    <Download className="h-4 w-4" aria-hidden="true" />
                    <span>Ekspor CSV</span>
                  </>
                )}
              </Button>
            ) : null}

            <Link
              href="/jobs"
              className={buttonVariants({
                variant: "primary",
                size: "md",
                className: "min-h-[44px] w-full shrink-0 sm:w-auto",
              })}
            >
              <span>Cari Lowongan</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          </div>
        </div>
      </section>

      <section className="mx-auto w-full max-w-[1640px] space-y-3 px-4 py-4 sm:space-y-3.5 sm:px-5 lg:px-6">
        {/* Error Toast */}
        {toastError ? (
          <div
            role="alert"
            aria-live="polite"
            className="flex items-center justify-between gap-3 rounded-xl border border-[#FECDD3] bg-[#FFF1F2] px-4 py-2.5 text-xs font-medium text-[#BE123C]"
          >
            <div className="flex items-start gap-2">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{toastError}</span>
            </div>
            <button
              type="button"
              onClick={dismissToastError}
              aria-label="Tutup pemberitahuan galat"
              className="inline-flex min-h-[44px] min-w-[44px] shrink-0 cursor-pointer items-center justify-center rounded-md text-[#BE123C] transition-colors hover:bg-[#FFE4E6] sm:min-h-[36px] sm:min-w-[36px]"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        ) : null}

        {/* Interactive 4 KPI Summary Cards */}
        <div className="grid grid-cols-2 gap-2.5 sm:gap-3 lg:grid-cols-4">
          <button
            type="button"
            aria-pressed={statusFilter === "all"}
            onClick={() => handleStatusFilterChange("all")}
            className={cn(
              "group cursor-pointer rounded-[12px] border bg-white p-3 text-left shadow-card transition-all hover:-translate-y-0.5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F766E]",
              statusFilter !== "all"
                ? "border-[#E5E7EB] hover:border-[#0F766E]/50"
                : "border-[#CBD5E1] hover:border-[#0F766E]/60",
            )}
          >
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-semibold text-[#5B6779]">Total Lamaran</p>
              <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#F1F5F9] text-[#475569]">
                <Bookmark className="h-3.5 w-3.5" aria-hidden="true" />
              </span>
            </div>
            <p className="mt-1 text-2xl font-extrabold text-[#111827] sm:text-[26px]">
              <span className="tnum-strict">{pipelineMetrics.totalAll}</span>
            </p>
            <p className="mt-0.5 text-[11px] text-[#64748B]">
              {statusCounts.saved === 0 && pipelineMetrics.totalAll > 0 ? (
                "Semua sudah diproses"
              ) : (
                <>
                  <span className="tnum-strict">{statusCounts.saved}</span> menunggu dikirim
                </>
              )}
            </p>
          </button>

          <button
            type="button"
            aria-pressed={statusFilter === "applied"}
            onClick={() => handleStatusFilterChange(statusFilter === "applied" ? "all" : "applied")}
            className={cn(
              "group cursor-pointer rounded-[12px] border bg-white p-3 text-left shadow-card transition-all hover:-translate-y-0.5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F766E]",
              statusFilter === "applied"
                ? "border-[#0F766E] bg-[#F0FDFA]/40 ring-2 ring-[#0F766E]/20"
                : "border-[#E5E7EB] hover:border-[#99F6E4]",
            )}
          >
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-semibold text-[#0F766E]">Sudah Melamar</p>
              <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#F0FDFA] text-[#0F766E]">
                <Send className="h-3.5 w-3.5" aria-hidden="true" />
              </span>
            </div>
            <p className="mt-1 text-2xl font-extrabold text-[#0F766E] sm:text-[26px]">
              <span className="tnum-strict">{statusCounts.applied}</span>
            </p>
            <p className="mt-0.5 text-[11px] text-[#5B6779]">Terkirim ke rekruter</p>
          </button>

          <button
            type="button"
            aria-pressed={statusFilter === "interview"}
            onClick={() =>
              handleStatusFilterChange(statusFilter === "interview" ? "all" : "interview")
            }
            className={cn(
              "group cursor-pointer rounded-[12px] border bg-white p-3 text-left shadow-card transition-all hover:-translate-y-0.5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#D97706]",
              statusFilter === "interview"
                ? "border-[#D97706] bg-[#FFFBEB]/45 ring-2 ring-[#D97706]/20"
                : "border-[#E5E7EB] hover:border-[#FDE68A]",
            )}
          >
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-semibold text-[#B45309]">Tahap Wawancara</p>
              <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#FFFBEB] text-[#D97706]">
                <MessageSquare className="h-3.5 w-3.5" aria-hidden="true" />
              </span>
            </div>
            <p className="mt-1 text-2xl font-extrabold text-[#B45309] sm:text-[26px]">
              <span className="tnum-strict">{statusCounts.interview}</span>
            </p>
            <p className="mt-0.5 text-[11px] text-[#5B6779]">
              {pipelineMetrics.interviewRatePercent !== null ? (
                <>
                  Rasio lolos:{" "}
                  <span className="tnum-strict font-semibold text-[#B45309]">
                    {pipelineMetrics.interviewRatePercent}%
                  </span>
                </>
              ) : (
                "Sedang tes atau wawancara"
              )}
            </p>
          </button>

          <button
            type="button"
            aria-pressed={statusFilter === "offer"}
            onClick={() => handleStatusFilterChange(statusFilter === "offer" ? "all" : "offer")}
            className={cn(
              "group cursor-pointer rounded-[12px] border bg-white p-3 text-left shadow-card transition-all hover:-translate-y-0.5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#15803D]",
              statusFilter === "offer"
                ? "border-[#15803D] bg-[#F0FDF4]/50 ring-2 ring-[#15803D]/20"
                : "border-[#E5E7EB] hover:border-[#86EFAC]",
            )}
          >
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-semibold text-[#15803D]">Penawaran Masuk</p>
              <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#F0FDF4] text-[#15803D]">
                <Award className="h-3.5 w-3.5" aria-hidden="true" />
              </span>
            </div>
            <p className="mt-1 text-2xl font-extrabold text-[#15803D] sm:text-[26px]">
              <span className="tnum-strict">{statusCounts.offer}</span>
            </p>
            <p className="mt-0.5 text-[11px] text-[#5B6779]">Offering diterima</p>
          </button>
        </div>

        {/* Empty State vs Active Workspace */}
        {items.length === 0 && pipelineMetrics.totalAll === 0 ? (
          <div className="rounded-[16px] border border-dashed border-[#CBD5E1] bg-white px-6 py-14 text-center">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl border border-[#99F6E4] bg-[#F0FDFA] text-[#0F766E]">
              <Bookmark className="h-6 w-6" aria-hidden="true" />
            </div>
            <h2 className="mt-4 text-lg font-bold text-[#111827]">
              Belum Ada Lamaran yang Dipantau
            </h2>
            <p className="mx-auto mt-1.5 max-w-md text-sm leading-relaxed text-[#5B6779]">
              Simpan lowongan yang menarik dari katalog agar kamu bisa melacak progres lamaran,
              seret kartu antar tahap, mencatat kontak rekruter, dan menyusun surat lamaran instan.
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
            {/* Interactive Pipeline Distribution Bar */}
            <div className="rounded-[12px] border border-[#E5E7EB] bg-white px-3.5 py-2.5 shadow-card sm:px-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-bold text-[#111827]">Alur Pipeline Lamaran</span>
                <div className="flex flex-wrap items-center gap-3 text-[11px] text-[#5B6779]">
                  <span>
                    <strong className="tnum-strict font-bold text-[#0F766E]">
                      {pipelineMetrics.activePipelineCount}
                    </strong>{" "}
                    sedang aktif diproses
                  </span>
                  {statusCounts.offer > 0 ? (
                    <span>
                      <strong className="tnum-strict font-bold text-[#15803D]">
                        {statusCounts.offer}
                      </strong>{" "}
                      penawaran
                    </span>
                  ) : null}
                  {statusCounts.rejected > 0 ? (
                    <span>
                      <strong className="tnum-strict font-bold text-[#BE123C]">
                        {statusCounts.rejected}
                      </strong>{" "}
                      belum lolos
                    </span>
                  ) : null}
                </div>
              </div>

              <div
                role="img"
                aria-label={`Distribusi alur lamaran: ${pipelineMetrics.segments
                  .map((seg) => `${seg.label} ${seg.count}`)
                  .join(", ")}`}
                className="mt-2 flex h-2.5 w-full gap-0.5 overflow-hidden rounded-full bg-[#F1F5F9]"
              >
                {pipelineMetrics.segments.map((seg) =>
                  seg.count > 0 ? (
                    <div
                      key={seg.status}
                      style={{ flexGrow: seg.count }}
                      title={`${seg.label}: ${seg.count} lamaran (${seg.percent}%)`}
                      className={cn(
                        "h-full min-w-[6px] transition-opacity",
                        seg.barColorClass,
                        statusFilter !== "all" && statusFilter !== seg.status && "opacity-35",
                      )}
                    />
                  ) : null,
                )}
              </div>
            </div>

            {/* Toolbar: Search + Filters + View Switcher + Drop-Enabled Status Pills */}
            <div className="rounded-[12px] border border-[#E5E7EB] bg-white p-3 sm:p-3.5">
              <div className="flex flex-col gap-2.5 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between xl:flex-nowrap">
                {/* Search input */}
                <div className="relative order-1 w-full min-w-0 sm:min-w-[220px] sm:flex-1 xl:min-w-[200px] xl:max-w-[300px]">
                  <Search
                    className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#64748B]"
                    aria-hidden="true"
                  />
                  <input
                    id="tracker-search-input"
                    name="q"
                    type="search"
                    value={searchQuery}
                    onChange={(event) => setSearchQuery(event.target.value)}
                    placeholder="Cari posisi atau perusahaan..."
                    aria-label="Cari posisi, perusahaan, kota, atau catatan di pelacak"
                    className="min-h-[44px] w-full rounded-lg border border-[#D1D5DB] bg-[#F9FAFB] pr-12 pl-9 text-sm text-[#111827] placeholder:text-[#94A3B8] transition-colors focus:border-[#0F766E] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0F766E]/20 sm:min-h-[38px] sm:pr-9"
                  />
                  {searchQuery.length > 0 ? (
                    <button
                      type="button"
                      onClick={() => setSearchQuery("")}
                      aria-label="Hapus kata kunci pencarian"
                      className="absolute top-1/2 right-0.5 inline-flex min-h-[44px] min-w-[44px] -translate-y-1/2 cursor-pointer items-center justify-center rounded-md text-[#64748B] hover:bg-[#E2E8F0] sm:right-1 sm:min-h-[32px] sm:min-w-[32px]"
                    >
                      <X className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  ) : null}
                </div>

                {/* Mobile compact row: Filter toggle + Sort select */}
                <div className="order-2 flex items-center gap-2 sm:hidden">
                  <button
                    type="button"
                    aria-expanded={showMobileFilters}
                    onClick={() => setShowMobileFilters((prev) => !prev)}
                    className={cn(
                      "inline-flex min-h-[44px] shrink-0 cursor-pointer items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F766E]",
                      showMobileFilters || activeSecondaryFilterCount > 0
                        ? "border-[#0F766E] bg-[#F0FDFA] text-[#0F766E]"
                        : "border-[#D1D5DB] bg-white text-[#334155]",
                    )}
                  >
                    <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Filter</span>
                    {activeSecondaryFilterCount > 0 ? (
                      <span className="tnum-strict inline-flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[#0F766E] px-1 text-[10px] font-bold text-white">
                        {activeSecondaryFilterCount}
                      </span>
                    ) : null}
                  </button>

                  <select
                    id="tracker-sort-mobile"
                    name="sortMobile"
                    value={sortBy}
                    onChange={(event) => setSortBy(event.target.value as TrackerSortOption)}
                    aria-label="Urutkan daftar lamaran (seluler)"
                    className="min-h-[44px] min-w-0 flex-1 cursor-pointer rounded-lg border border-[#D1D5DB] bg-white px-2.5 text-xs font-semibold text-[#111827] transition-colors focus:border-[#0F766E] focus:outline-none focus:ring-2 focus:ring-[#0F766E]/20"
                  >
                    {TRACKER_SORT_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        Urutkan: {opt.label}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Secondary filters (toggleable on mobile, row 2 on sm-lg, inline on xl+) */}
                <div
                  className={cn(
                    "order-3 gap-2 sm:flex sm:w-full sm:flex-wrap sm:items-center xl:order-2 xl:w-auto xl:flex-nowrap",
                    showMobileFilters ? "grid grid-cols-2" : "hidden",
                  )}
                >
                  <select
                    id="tracker-portal-filter"
                    name="portal"
                    value={portalFilter}
                    onChange={(event) => setPortalFilter(event.target.value)}
                    aria-label="Filter portal lowongan"
                    className="min-h-[44px] cursor-pointer rounded-lg border border-[#D1D5DB] bg-white px-2.5 text-xs font-semibold text-[#111827] transition-colors focus:border-[#0F766E] focus:outline-none focus:ring-2 focus:ring-[#0F766E]/20 sm:min-h-[38px]"
                  >
                    <option value="all">Semua Portal</option>
                    {availablePortals.map((portal) => (
                      <option key={portal} value={portal}>
                        {getPortalDisplayLabel(portal)}
                      </option>
                    ))}
                  </select>

                  <select
                    id="tracker-work-mode-filter"
                    name="workMode"
                    value={workModeFilter}
                    onChange={(event) =>
                      setWorkModeFilter(event.target.value as TrackerWorkModeFilter)
                    }
                    aria-label="Filter sistem kerja"
                    className="min-h-[44px] cursor-pointer rounded-lg border border-[#D1D5DB] bg-white px-2.5 text-xs font-semibold text-[#111827] transition-colors focus:border-[#0F766E] focus:outline-none focus:ring-2 focus:ring-[#0F766E]/20 sm:min-h-[38px]"
                  >
                    <option value="all">Semua Sistem</option>
                    {WORK_MODES.map((wm) => (
                      <option key={wm} value={wm}>
                        {WORK_MODE_LABELS[wm]}
                      </option>
                    ))}
                  </select>

                  <select
                    id="tracker-cover-letter-filter"
                    name="coverLetter"
                    value={coverLetterFilter}
                    onChange={(event) =>
                      setCoverLetterFilter(event.target.value as TrackerCoverLetterFilter)
                    }
                    aria-label="Filter status draf surat lamaran"
                    className="col-span-2 min-h-[44px] cursor-pointer rounded-lg border border-[#D1D5DB] bg-white px-2.5 text-xs font-semibold text-[#111827] transition-colors focus:border-[#0F766E] focus:outline-none focus:ring-2 focus:ring-[#0F766E]/20 sm:col-span-1 sm:min-h-[38px]"
                  >
                    <option value="all">Semua Surat</option>
                    <option value="with_draft">Ada Draf Surat</option>
                    <option value="without_draft">Belum Ada Draf</option>
                  </select>

                  <select
                    id="tracker-sort-desktop"
                    name="sortDesktop"
                    value={sortBy}
                    onChange={(event) => setSortBy(event.target.value as TrackerSortOption)}
                    aria-label="Urutkan daftar lamaran"
                    className="hidden min-h-[38px] cursor-pointer rounded-lg border border-[#D1D5DB] bg-white px-2.5 text-xs font-semibold text-[#111827] transition-colors focus:border-[#0F766E] focus:outline-none focus:ring-2 focus:ring-[#0F766E]/20 sm:block"
                  >
                    {TRACKER_SORT_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        Urutkan: {opt.label}
                      </option>
                    ))}
                  </select>
                </div>

                {/* View Switcher */}
                <fieldset className="order-4 inline-flex w-full rounded-lg border border-[#E5E7EB] bg-[#F8FAFC] p-1 sm:order-2 sm:w-auto sm:shrink-0 xl:order-3">
                  <legend className="sr-only">Pilih tampilan pelacak</legend>
                  <button
                    type="button"
                    aria-pressed={viewMode === "kanban"}
                    onClick={() => handleViewModeChange("kanban")}
                    className={cn(
                      "inline-flex min-h-[44px] flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-md px-3 text-xs font-semibold transition-colors sm:min-h-[34px] sm:flex-initial",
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
                      "inline-flex min-h-[44px] flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-md px-3 text-xs font-semibold transition-colors sm:min-h-[34px] sm:flex-initial",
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

              {/* Status Filter Pills (hidden on mobile Kanban where stage tabs already sit directly above cards) */}
              <div
                className={cn(
                  "mt-3 min-w-0 items-center justify-between gap-3 border-t border-[#F1F5F9] pt-3",
                  viewMode === "kanban" ? "hidden md:flex" : "flex",
                )}
              >
                <div className="flex min-w-0 flex-1 items-center gap-2 overflow-x-auto pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden sm:flex-wrap sm:overflow-visible sm:pb-0">
                  <button
                    type="button"
                    aria-pressed={statusFilter === "all"}
                    onClick={() => handleStatusFilterChange("all")}
                    className={cn(
                      "inline-flex min-h-[44px] min-w-[44px] shrink-0 cursor-pointer items-center gap-1.5 rounded-full border px-3 text-xs font-semibold whitespace-nowrap transition-colors sm:min-h-[34px]",
                      statusFilter === "all"
                        ? "border-[#0F766E] bg-[#0F766E] text-white"
                        : "border-[#E5E7EB] bg-white text-[#334155] hover:bg-[#F8FAFC]",
                    )}
                  >
                    <span>Semua</span>
                    <span
                      className={cn(
                        "tnum-strict rounded-full px-1.5 py-0.2 text-[11px]",
                        statusFilter === "all"
                          ? "bg-white/20 text-white"
                          : "bg-[#F1F5F9] text-[#475569]",
                      )}
                    >
                      {stageTabTotal}
                    </span>
                  </button>

                  {TRACKER_COLUMNS.map((col) => {
                    const isActive = statusFilter === col.status;
                    const isPillDropOver =
                      dragOverTarget?.scope === "pill" &&
                      dragOverTarget.status === col.status &&
                      draggedItem?.status !== col.status;
                    const isPillEligible =
                      Boolean(draggingId) && draggedItem?.status !== col.status;

                    return (
                      <button
                        key={col.status}
                        type="button"
                        data-status-pill={col.status}
                        aria-pressed={isActive}
                        onClick={() => handleStatusFilterChange(col.status)}
                        onDragEnter={(event) => handleStageDragEnter(event, "pill", col.status)}
                        onDragOver={(event) => handleStageDragOver(event, "pill", col.status)}
                        onDragLeave={(event) => handleStageDragLeave(event, "pill", col.status)}
                        onDrop={(event) => handleStageDrop(event, col.status)}
                        className={cn(
                          "inline-flex min-h-[44px] min-w-[44px] shrink-0 cursor-pointer items-center gap-1.5 rounded-full border px-3 text-xs font-semibold whitespace-nowrap transition-all sm:min-h-[34px]",
                          isPillDropOver
                            ? "scale-105 border-[#0F766E] bg-[#CCFBF1] text-[#042F2E] ring-2 ring-[#0F766E]/35"
                            : isPillEligible
                              ? "border-dashed border-[#0F766E]/55 bg-[#F0FDFA]/50 text-[#0F766E]"
                              : isActive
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
                          {stageTabCounts[col.status]}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Active Filter Summary Strip */}
              {hasActiveFilters ? (
                <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-[#F1F5F9] pt-2.5 text-xs">
                  <div className="flex flex-wrap items-center gap-1.5 text-[#5B6779]">
                    <span>
                      Menampilkan{" "}
                      <strong className="tnum-strict font-bold text-[#111827]">
                        {filteredItems.length}
                      </strong>{" "}
                      dari{" "}
                      <strong className="tnum-strict font-bold text-[#111827]">
                        {items.length}
                      </strong>{" "}
                      lamaran
                    </span>

                    {searchQuery.trim() ? (
                      <button
                        type="button"
                        onClick={() => setSearchQuery("")}
                        className="inline-flex min-h-[44px] cursor-pointer items-center gap-1 rounded-full border border-[#99F6E4] bg-[#F0FDFA] px-3 text-[11px] font-semibold text-[#0F766E] hover:bg-[#CCFBF1] sm:min-h-[28px] sm:px-2.5"
                      >
                        <span>&ldquo;{searchQuery.trim()}&rdquo;</span>
                        <X className="h-3 w-3" aria-hidden="true" />
                      </button>
                    ) : null}

                    {portalFilter !== "all" ? (
                      <button
                        type="button"
                        onClick={() => setPortalFilter("all")}
                        className="inline-flex min-h-[44px] cursor-pointer items-center gap-1 rounded-full border border-[#E2E8F0] bg-[#F8FAFC] px-3 text-[11px] font-semibold text-[#334155] hover:bg-[#F1F5F9] sm:min-h-[28px] sm:px-2.5"
                      >
                        <span>Portal: {getPortalDisplayLabel(portalFilter)}</span>
                        <X className="h-3 w-3" aria-hidden="true" />
                      </button>
                    ) : null}

                    {workModeFilter !== "all" ? (
                      <button
                        type="button"
                        onClick={() => setWorkModeFilter("all")}
                        className="inline-flex min-h-[44px] cursor-pointer items-center gap-1 rounded-full border border-[#E2E8F0] bg-[#F8FAFC] px-3 text-[11px] font-semibold text-[#334155] hover:bg-[#F1F5F9] sm:min-h-[28px] sm:px-2.5"
                      >
                        <span>Sistem: {WORK_MODE_LABELS[workModeFilter]}</span>
                        <X className="h-3 w-3" aria-hidden="true" />
                      </button>
                    ) : null}

                    {coverLetterFilter !== "all" ? (
                      <button
                        type="button"
                        onClick={() => setCoverLetterFilter("all")}
                        className="inline-flex min-h-[44px] cursor-pointer items-center gap-1 rounded-full border border-[#E2E8F0] bg-[#F8FAFC] px-3 text-[11px] font-semibold text-[#334155] hover:bg-[#F1F5F9] sm:min-h-[28px] sm:px-2.5"
                      >
                        <span>
                          {coverLetterFilter === "with_draft" ? "Ada Draf Surat" : "Belum Ada Draf"}
                        </span>
                        <X className="h-3 w-3" aria-hidden="true" />
                      </button>
                    ) : null}
                  </div>

                  <button
                    type="button"
                    onClick={handleResetAllFilters}
                    className="inline-flex min-h-[44px] cursor-pointer items-center gap-1 rounded-md px-2.5 text-xs font-semibold text-[#0F766E] hover:bg-[#F0FDFA] sm:min-h-[32px] sm:px-2"
                  >
                    <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Reset Filter</span>
                  </button>
                </div>
              ) : null}
            </div>

            {/* Filtered Empty Result */}
            {filteredItems.length === 0 ? (
              <div className="rounded-[14px] border border-[#E5E7EB] bg-white px-6 py-12 text-center">
                <p className="text-sm font-bold text-[#111827]">
                  Tidak ada lamaran yang sesuai filter saat ini
                </p>
                <p className="mt-1 text-xs text-[#5B6779]">
                  Coba ubah kata kunci pencarian, portal, sistem kerja, atau tahap status lainnya.
                </p>
                <Button
                  variant="secondary"
                  size="sm"
                  className="mt-4 h-auto min-h-[44px] sm:min-h-[36px]"
                  onClick={handleResetAllFilters}
                >
                  Tampilkan Semua Lamaran
                </Button>
              </div>
            ) : viewMode === "kanban" ? (
              <div className="space-y-2.5">
                {/* Mobile (<768px) Active-Stage Tab Selector (always accessible, even after KPI filter) */}
                <div className="flex min-w-0 items-center gap-2 overflow-x-auto pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden md:hidden">
                  {statusFilter !== "all" ? (
                    <button
                      type="button"
                      onClick={() => handleStatusFilterChange("all")}
                      className="inline-flex min-h-[44px] shrink-0 cursor-pointer items-center gap-1 rounded-xl border border-[#CBD5E1] bg-white px-3 text-xs font-semibold whitespace-nowrap text-[#334155] hover:bg-[#F8FAFC]"
                    >
                      <span>Semua</span>
                      <span className="tnum-strict rounded-full bg-[#F1F5F9] px-1.5 py-0.2 text-[11px] text-[#475569]">
                        {stageTabTotal}
                      </span>
                    </button>
                  ) : null}

                  <div
                    role="tablist"
                    aria-label="Pilih tahap lamaran di tampilan seluler"
                    className="flex shrink-0 items-center gap-2"
                  >
                    {TRACKER_COLUMNS.map((col, colIndex) => {
                      const isTabActive =
                        statusFilter === "all"
                          ? mobileActiveStage === col.status
                          : statusFilter === col.status;
                      const stageCount = stageTabCounts[col.status];
                      const isTabDropOver =
                        dragOverTarget?.scope === "pill" &&
                        dragOverTarget.status === col.status &&
                        draggedItem?.status !== col.status;
                      const isTabEligible =
                        Boolean(draggingId) && draggedItem?.status !== col.status;

                      function handleMobileTabKeyDown(
                        event: ReactKeyboardEvent<HTMLButtonElement>,
                      ) {
                        let nextIndex: number | null = null;
                        if (event.key === "ArrowRight") {
                          nextIndex = (colIndex + 1) % TRACKER_COLUMNS.length;
                        } else if (event.key === "ArrowLeft") {
                          nextIndex =
                            (colIndex - 1 + TRACKER_COLUMNS.length) % TRACKER_COLUMNS.length;
                        } else if (event.key === "Home") {
                          nextIndex = 0;
                        } else if (event.key === "End") {
                          nextIndex = TRACKER_COLUMNS.length - 1;
                        }
                        if (nextIndex === null) {
                          return;
                        }
                        event.preventDefault();
                        const nextCol = TRACKER_COLUMNS[nextIndex];
                        if (!nextCol) {
                          return;
                        }
                        const tablist = event.currentTarget.parentElement;
                        if (statusFilter !== "all") {
                          handleStatusFilterChange(nextCol.status);
                        } else {
                          handleMobileStageChange(nextCol.status);
                        }
                        window.requestAnimationFrame(() => {
                          const targetTab = tablist?.querySelector<HTMLButtonElement>(
                            `button[role="tab"][data-mobile-stage-tab="${nextCol.status}"]`,
                          );
                          targetTab?.focus();
                        });
                      }

                      return (
                        <button
                          key={col.status}
                          type="button"
                          role="tab"
                          data-mobile-stage-tab={col.status}
                          aria-selected={isTabActive}
                          onKeyDown={handleMobileTabKeyDown}
                          onClick={() => {
                            if (statusFilter !== "all") {
                              handleStatusFilterChange(col.status);
                            } else {
                              handleMobileStageChange(col.status);
                            }
                          }}
                          onDragEnter={(event) => handleStageDragEnter(event, "pill", col.status)}
                          onDragOver={(event) => handleStageDragOver(event, "pill", col.status)}
                          onDragLeave={(event) => handleStageDragLeave(event, "pill", col.status)}
                          onDrop={(event) => handleStageDrop(event, col.status)}
                          className={cn(
                            "inline-flex min-h-[44px] min-w-[44px] shrink-0 cursor-pointer items-center gap-1.5 rounded-xl border px-3 text-xs font-semibold whitespace-nowrap transition-colors",
                            isTabDropOver
                              ? "border-[#0F766E] bg-[#CCFBF1] text-[#042F2E] ring-2 ring-[#0F766E]/35"
                              : isTabEligible
                                ? "border-dashed border-[#0F766E]/55 bg-[#F0FDFA]/50 text-[#0F766E]"
                                : isTabActive
                                  ? "border-[#0F766E] bg-[#0F766E] text-white"
                                  : "border-[#E5E7EB] bg-white text-[#334155] hover:bg-[#F8FAFC]",
                          )}
                        >
                          <span
                            aria-hidden="true"
                            className={cn(
                              "h-2 w-2 shrink-0 rounded-full",
                              isTabActive && !isTabDropOver ? "bg-white" : col.dotClass,
                            )}
                          />
                          <span>{col.shortLabel}</span>
                          <span
                            className={cn(
                              "tnum-strict rounded-full px-1.5 py-0.2 text-[11px]",
                              isTabActive && !isTabDropOver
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
                </div>

                {/* Subtle Drag & Drop Hint Strip on Desktop */}
                {visibleColumns.length > 1 ? (
                  <div className="hidden items-center justify-between gap-3 text-[11.5px] text-[#5B6779] md:flex">
                    <span className="inline-flex items-center gap-1.5">
                      <GripHorizontal className="h-3.5 w-3.5 text-[#0F766E]" aria-hidden="true" />
                      <span>
                        Tip: Seret dan lepas kartu antar kolom (atau gunakan panah kiri/kanan pada
                        ikon grip) untuk pindah tahap.
                      </span>
                    </span>

                    <div className="flex shrink-0 items-center gap-2">
                      {draggingId && draggedItem ? (
                        <span className="rounded-full bg-[#CCFBF1] px-2.5 py-0.5 font-semibold text-[#042F2E]">
                          Memindahkan: {draggedItem.jobTitle} · Esc batal
                        </span>
                      ) : null}

                      {/* Horizontal Board Scroll Controls for 1024px–1279px only */}
                      <div className="hidden items-center gap-1 lg:flex xl:hidden">
                        <button
                          type="button"
                          onClick={() => scrollKanbanBoardBy(-280)}
                          aria-label="Geser papan Kanban ke kiri"
                          className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-md border border-[#E5E7EB] bg-white text-[#475569] shadow-xs hover:bg-[#F8FAFC]"
                        >
                          <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => scrollKanbanBoardBy(280)}
                          aria-label="Geser papan Kanban ke kanan"
                          className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-md border border-[#E5E7EB] bg-white text-[#475569] shadow-xs hover:bg-[#F8FAFC]"
                        >
                          <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                  </div>
                ) : statusFilter !== "all" ? (
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#5B6779]">
                    <span>
                      Menampilkan hanya tahap{" "}
                      <strong className="font-semibold text-[#111827]">
                        {APPLICATION_STATUS_LABELS[statusFilter]}
                      </strong>
                      .
                    </span>
                    <button
                      type="button"
                      onClick={() => handleStatusFilterChange("all")}
                      className="inline-flex min-h-[44px] cursor-pointer items-center gap-1 rounded-lg border border-[#99F6E4] bg-[#F0FDFA] px-3 text-xs font-semibold text-[#0F766E] transition-colors hover:bg-[#CCFBF1] sm:min-h-[32px] sm:px-2.5"
                    >
                      <span>Lihat Semua Tahap</span>
                    </button>
                  </div>
                ) : null}

                {/* Kanban Columns: 5-col grid at >=1280px (xl), scrollable lane on lg (1024–1279px), 2-col on md, single tab on <md */}
                <div
                  ref={kanbanBoardScrollRef}
                  className={cn(
                    "tracker-kanban-scroll gap-3.5 xl:gap-2.5 wide:gap-3.5",
                    draggingId && "cursor-grabbing",
                    visibleColumns.length === 1
                      ? "grid grid-cols-1"
                      : "grid grid-cols-1 md:grid-cols-2 md:items-stretch lg:flex lg:items-stretch lg:overflow-x-auto lg:pb-2 xl:grid xl:grid-cols-5 xl:items-stretch xl:overflow-visible xl:pb-0",
                  )}
                >
                  {visibleColumns.map((column) => {
                    const columnItems = itemsByStatus[column.status];
                    const hideOnMobile =
                      statusFilter === "all" && column.status !== mobileActiveStage;
                    const isColumnDropTarget =
                      dragOverTarget?.scope === "column" &&
                      dragOverTarget.status === column.status &&
                      draggedItem?.status !== column.status;
                    const isEligibleTarget =
                      Boolean(draggingId) && draggedItem?.status !== column.status;

                    return (
                      <section
                        key={column.status}
                        data-kanban-column={column.status}
                        aria-label={`Kolom ${column.label}`}
                        onDragEnter={(event) =>
                          handleStageDragEnter(event, "column", column.status)
                        }
                        onDragOver={(event) => handleStageDragOver(event, "column", column.status)}
                        onDragLeave={(event) =>
                          handleStageDragLeave(event, "column", column.status)
                        }
                        onDrop={(event) => handleStageDrop(event, column.status)}
                        className={cn(
                          "flex min-w-0 flex-col self-stretch overflow-hidden rounded-[14px] border transition-all duration-150",
                          visibleColumns.length > 1 &&
                            "md:min-h-[340px] lg:w-[258px] lg:min-w-[258px] lg:shrink-0 xl:w-auto xl:min-w-0",
                          hideOnMobile && "hidden md:flex",
                          isColumnDropTarget
                            ? column.dropHighlightClass
                            : isEligibleTarget
                              ? "border-dashed border-[#94A3B8] bg-[#EEF2F6]/90"
                              : "border-[#E2E8F0] bg-[#EEF2F6]/75",
                        )}
                      >
                        {/* 3px Color-Coded Top Accent Strip (DESIGN.md) */}
                        <div
                          className={cn("h-[3px] w-full shrink-0", column.topStripClass)}
                          aria-hidden="true"
                        />

                        <div className="flex flex-1 flex-col p-2.5 xl:p-2 wide:p-2.5">
                          {/* Flat Column Header (no nested box) */}
                          <div className="mb-3 flex items-start justify-between gap-2 px-0.5">
                            <div className="min-w-0">
                              <div className="flex items-center gap-2">
                                <span
                                  aria-hidden="true"
                                  className={cn(
                                    "h-2.5 w-2.5 shrink-0 rounded-full",
                                    column.dotClass,
                                  )}
                                />
                                <h2 className="truncate text-xs font-extrabold text-[#111827]">
                                  {column.label}
                                </h2>
                              </div>
                              <p className="mt-0.5 truncate pl-4.5 text-[11px] text-[#5B6779]">
                                {column.description}
                              </p>
                            </div>

                            {isColumnDropTarget ? (
                              <span className="shrink-0 rounded-full border border-[#0F766E] bg-[#0F766E] px-2 py-0.5 text-[10.5px] font-bold text-white">
                                Lepas →
                              </span>
                            ) : (
                              <span className="tnum-strict shrink-0 rounded-full border border-[#E2E8F0] bg-white px-2 py-0.5 text-xs font-bold text-[#334155]">
                                {columnItems.length}
                              </span>
                            )}
                          </div>

                          {columnItems.length === 0 ? (
                            <div
                              className={cn(
                                "flex min-h-[132px] flex-1 flex-col items-center justify-center rounded-xl border border-dashed p-4 text-center text-xs transition-colors",
                                isColumnDropTarget
                                  ? cn(
                                      column.headerBorderClass,
                                      column.headerBgClass,
                                      "font-semibold text-[#111827]",
                                    )
                                  : "border-[#CBD5E1] bg-white/60 text-[#64748B]",
                              )}
                            >
                              {isColumnDropTarget ? (
                                <p className="inline-flex items-center gap-1.5 font-bold text-[#0F766E]">
                                  <span
                                    aria-hidden="true"
                                    className={cn("h-2 w-2 rounded-full", column.dotClass)}
                                  />
                                  <span>Lepas di sini → {column.shortLabel}</span>
                                </p>
                              ) : (
                                <>
                                  <p>
                                    Belum ada lamaran di tahap {column.shortLabel.toLowerCase()}.
                                  </p>
                                  {draggingId ? (
                                    <p className="mt-1 text-[11px] font-medium text-[#0F766E]">
                                      Jatuhkan kartu di kolom ini
                                    </p>
                                  ) : null}
                                </>
                              )}
                            </div>
                          ) : (
                            <div className="flex flex-1 flex-col">
                              <div
                                className={cn(
                                  visibleColumns.length === 1
                                    ? "grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3"
                                    : "space-y-2.5",
                                )}
                              >
                                {columnItems.map((item) => (
                                  <TrackerCard
                                    key={item.id}
                                    item={item}
                                    mode="kanban"
                                    noteText={noteDrafts[item.id] ?? item.notes ?? ""}
                                    isStatusPending={Boolean(pendingStatusIds[item.id])}
                                    isDeletePending={Boolean(pendingDeleteIds[item.id])}
                                    isDragging={draggingId === item.id}
                                    isJustMoved={justMovedId === item.id}
                                    onDragStartCard={handleDragStartCard}
                                    onDragEndCard={handleDragEndCard}
                                    onStatusChange={(id, next, opts) =>
                                      void handleStatusChange(id, next, {
                                        showFeedback: true,
                                        highlightCard: true,
                                        viaGripKeyboard: opts?.viaGripKeyboard,
                                      })
                                    }
                                    onDeleteConfirm={(id) => void handleDeleteApplication(id)}
                                    onOpenDrawer={handleOpenDrawer}
                                  />
                                ))}
                              </div>

                              {isColumnDropTarget ? (
                                <div
                                  className={cn(
                                    "mt-2.5 flex items-center justify-center gap-1.5 rounded-xl border-2 border-dashed px-3 py-2.5 text-center text-xs font-bold text-[#111827]",
                                    column.headerBorderClass,
                                    column.headerBgClass,
                                  )}
                                >
                                  <span
                                    aria-hidden="true"
                                    className={cn("h-2 w-2 shrink-0 rounded-full", column.dotClass)}
                                  />
                                  <span className="truncate">Lepas ke {column.shortLabel}</span>
                                </div>
                              ) : null}
                            </div>
                          )}
                        </div>
                      </section>
                    );
                  })}
                </div>
              </div>
            ) : (
              /* List View */
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11.5px] text-[#5B6779]">
                  <span>
                    Menampilkan{" "}
                    <strong className="tnum-strict font-bold text-[#111827]">
                      {filteredItems.length}
                    </strong>{" "}
                    lamaran dalam tampilan daftar.
                  </span>
                  <span className="hidden sm:inline">
                    Klik{" "}
                    <strong className="font-semibold text-[#0F766E]">Detail &amp; Surat</strong>{" "}
                    untuk catatan lengkap &amp; draf surat lamaran.
                  </span>
                </div>

                {filteredItems.map((item) => (
                  <TrackerCard
                    key={item.id}
                    item={item}
                    mode="list"
                    noteText={noteDrafts[item.id] ?? item.notes ?? ""}
                    isStatusPending={Boolean(pendingStatusIds[item.id])}
                    isDeletePending={Boolean(pendingDeleteIds[item.id])}
                    isJustMoved={justMovedId === item.id}
                    onStatusChange={(id, next) =>
                      void handleStatusChange(id, next, {
                        showFeedback: true,
                        highlightCard: true,
                      })
                    }
                    onDeleteConfirm={(id) => void handleDeleteApplication(id)}
                    onOpenDrawer={handleOpenDrawer}
                  />
                ))}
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
                  ) : statusFilter === "all" && pipelineMetrics.totalAll > items.length ? (
                    <span>
                      Muat Lebih Banyak ({items.length} dari {pipelineMetrics.totalAll} dimuat)
                    </span>
                  ) : (
                    <span>Muat Lebih Banyak</span>
                  )}
                </Button>
              </div>
            ) : null}
          </>
        )}
      </section>

      {/* Floating Stage-Move Undo Toast */}
      {moveFeedback ? (
        <div
          role="status"
          className="fixed right-4 bottom-4 left-4 z-30 flex flex-col gap-2.5 rounded-xl border border-[#134E4A] bg-[#042F2E] px-4 py-3 text-xs text-white shadow-proof sm:left-auto sm:max-w-md sm:flex-row sm:items-center sm:justify-between sm:gap-3"
        >
          <div className="min-w-0">
            <p className="truncate font-bold text-white">{moveFeedback.jobTitle}</p>
            <p className="mt-0.5 text-[#CCFBF1]">
              Dipindahkan ke{" "}
              <strong className="font-semibold text-[#2DD4BF]">
                {APPLICATION_STATUS_LABELS[moveFeedback.toStatus]}
              </strong>
            </p>
          </div>

          <div className="flex shrink-0 items-center justify-end gap-1.5">
            {viewMode === "kanban" &&
            statusFilter === "all" &&
            mobileActiveStage !== moveFeedback.toStatus ? (
              <button
                type="button"
                onClick={() => {
                  const targetStatus = moveFeedback.toStatus;
                  setMobileActiveStage(targetStatus);
                  setMoveFeedback(null);
                  window.clearTimeout(moveToastTimerRef.current);
                }}
                className="inline-flex min-h-[44px] cursor-pointer items-center rounded-lg border border-white/20 bg-white/10 px-2.5 text-xs font-bold text-white transition-colors hover:bg-white/20 md:hidden"
              >
                <span>Lihat</span>
              </button>
            ) : null}

            {statusFilter !== "all" && statusFilter !== moveFeedback.toStatus ? (
              <button
                type="button"
                onClick={() => {
                  const targetStatus = moveFeedback.toStatus;
                  handleStatusFilterChange(targetStatus);
                  setMoveFeedback(null);
                  window.clearTimeout(moveToastTimerRef.current);
                }}
                className="inline-flex min-h-[44px] cursor-pointer items-center rounded-lg border border-white/20 bg-white/10 px-2.5 text-xs font-bold text-white transition-colors hover:bg-white/20 sm:min-h-[36px]"
              >
                <span>Lihat</span>
              </button>
            ) : null}

            <button
              type="button"
              onClick={() => {
                const target = moveFeedback;
                setMoveFeedback(null);
                window.clearTimeout(moveToastTimerRef.current);
                setMobileActiveStage(target.fromStatus);
                if (statusFilter !== "all" && statusFilter !== target.fromStatus) {
                  setStatusFilter(target.fromStatus);
                }
                void handleStatusChange(target.applicationId, target.fromStatus, {
                  highlightCard: true,
                });
              }}
              className="inline-flex min-h-[44px] cursor-pointer items-center gap-1 rounded-lg border border-[#2DD4BF]/40 bg-[#134E4A] px-3 text-xs font-bold text-[#2DD4BF] transition-colors hover:bg-[#0F766E] hover:text-white sm:min-h-[36px] sm:px-2.5"
            >
              <Undo2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Urungkan</span>
            </button>

            <button
              type="button"
              onClick={() => {
                window.clearTimeout(moveToastTimerRef.current);
                setMoveFeedback(null);
              }}
              aria-label="Tutup pemberitahuan"
              className="inline-flex min-h-[44px] min-w-[44px] cursor-pointer items-center justify-center rounded-lg text-[#99F6E4] hover:bg-white/10 sm:min-h-[36px] sm:min-w-[36px]"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>
      ) : null}

      {/* Slide-over Quick Detail, Notes & Cover Letter Drawer */}
      <TrackerDetailDrawer
        item={activeDrawerItem}
        activeTab={drawerState?.tab ?? "notes"}
        focusNotesRequestKey={drawerState?.focusNotesRequestKey}
        onTabChange={(nextTab) =>
          setDrawerState((prev) =>
            prev ? { applicationId: prev.applicationId, tab: nextTab } : null,
          )
        }
        onClose={() => {
          flushPendingNotes();
          setDrawerState(null);
        }}
        noteText={
          activeDrawerItem ? (noteDrafts[activeDrawerItem.id] ?? activeDrawerItem.notes ?? "") : ""
        }
        noteSaveState={activeDrawerItem ? (noteSaveStates[activeDrawerItem.id] ?? "idle") : "idle"}
        isStatusPending={activeDrawerItem ? Boolean(pendingStatusIds[activeDrawerItem.id]) : false}
        isDeletePending={activeDrawerItem ? Boolean(pendingDeleteIds[activeDrawerItem.id]) : false}
        hasPrev={drawerNavigation.hasPrev}
        hasNext={drawerNavigation.hasNext}
        positionLabel={drawerNavigation.positionLabel}
        onNavigate={handleDrawerNavigate}
        onStatusChange={(id, next) =>
          void handleStatusChange(id, next, { showFeedback: true, highlightCard: true })
        }
        onNotesChange={handleNotesChange}
        onNotesBlur={handleNotesBlur}
        onInsertNoteTemplate={handleInsertNoteTemplate}
        onDeleteConfirm={(id) => void handleDeleteApplication(id)}
        onCoverLetterReady={(readyJobId) => {
          setItems((prev) =>
            prev.map((entry) =>
              entry.jobId === readyJobId ? { ...entry, hasCoverLetter: true } : entry,
            ),
          );
        }}
      />
    </div>
  );
}
