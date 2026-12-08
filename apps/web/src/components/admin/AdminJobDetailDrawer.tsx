"use client";

import {
  AlertCircle,
  Archive,
  BriefcaseBusiness,
  CheckCircle2,
  Cpu,
  ExternalLink,
  FileText,
  LoaderCircle,
  MapPin,
  Pencil,
  Sparkles,
  Star,
  Trash2,
  Users,
  X,
} from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/Button";
import { Chip } from "@/components/ui/Chip";
import { cn } from "@/components/ui/cn";
import { Monogram } from "@/components/ui/Monogram";
import type { SerializedAdminJobFullDetail, SerializedAdminJobManageItem } from "@/lib/admin/types";
import {
  CLUSTER_META,
  EMPLOYMENT_TYPE_LABELS,
  EXPERIENCE_LEVEL_LABELS,
  formatCatalogSalaryDisplay,
  getPortalDisplayLabel,
  WORK_MODE_LABELS,
} from "@/lib/catalog/format";
import { safeExternalUrl } from "@/lib/security/url";

export interface AdminJobDetailDrawerProps {
  jobId: string;
  onClose: () => void;
  onRequestEdit: (detail: SerializedAdminJobFullDetail) => void;
  onJobPatched: (updated: Partial<SerializedAdminJobManageItem> & { id: string }) => void;
  onJobDeleted: (deletedId: string) => void;
}

function formatWibDateTime(iso: string | null): string {
  if (!iso) {
    return "—";
  }
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) {
    return "—";
  }
  return `${new Intl.DateTimeFormat("id-ID", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Asia/Jakarta",
  }).format(new Date(ts))} WIB`;
}

export function AdminJobDetailDrawer({
  jobId,
  onClose,
  onRequestEdit,
  onJobPatched,
  onJobDeleted,
}: AdminJobDetailDrawerProps) {
  const [detail, setDetail] = useState<SerializedAdminJobFullDetail | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [actionBusy, setActionBusy] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [notice, setNotice] = useState<{ tone: "match" | "danger"; message: string } | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    setIsLoading(true);
    setErrorMessage(null);
    setConfirmDelete(false);
    setNotice(null);

    fetch(`/api/admin/jobs/${encodeURIComponent(jobId)}`, {
      method: "GET",
      cache: "no-store",
      signal: controller.signal,
    })
      .then(async (res) => {
        const json = (await res.json().catch(() => null)) as {
          data?: SerializedAdminJobFullDetail;
          error?: { message?: string };
        } | null;
        if (!res.ok || !json?.data) {
          throw new Error(json?.error?.message ?? "Gagal memuat detail lowongan.");
        }
        if (!controller.signal.aborted) {
          setDetail(json.data);
        }
      })
      .catch((err) => {
        if (err instanceof Error && err.name === "AbortError") {
          return;
        }
        if (!controller.signal.aborted) {
          setErrorMessage(err instanceof Error ? err.message : "Gagal memuat detail lowongan.");
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setIsLoading(false);
        }
      });

    return () => controller.abort();
  }, [jobId]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !actionBusy) {
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [actionBusy, onClose]);

  async function handleQuickToggle(field: "isFeatured" | "status") {
    if (!detail || actionBusy) {
      return;
    }
    setActionBusy(field);
    setNotice(null);

    const payload =
      field === "isFeatured"
        ? { isFeatured: !detail.isFeatured }
        : { status: detail.status === "archived" ? "active" : "archived" };

    try {
      const res = await fetch(`/api/admin/jobs/${encodeURIComponent(detail.id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = (await res.json().catch(() => null)) as {
        data?: { isFeatured?: boolean; status?: SerializedAdminJobFullDetail["status"] };
        error?: { message?: string };
      } | null;

      if (!res.ok || !json?.data) {
        throw new Error(json?.error?.message ?? "Gagal memperbarui status lowongan.");
      }

      const nextStatus = json.data.status ?? detail.status;
      const nextFeatured =
        typeof json.data.isFeatured === "boolean" ? json.data.isFeatured : detail.isFeatured;

      setDetail((prev) =>
        prev ? { ...prev, status: nextStatus, isFeatured: nextFeatured } : prev,
      );
      onJobPatched({
        id: detail.id,
        status: nextStatus,
        isFeatured: nextFeatured,
      });
      setNotice({
        tone: "match",
        message:
          field === "isFeatured"
            ? nextFeatured
              ? "Lowongan ditandai sebagai Unggulan."
              : "Label Unggulan dicabut."
            : nextStatus === "active"
              ? "Lowongan diaktifkan kembali ke katalog."
              : "Lowongan dipindahkan ke arsip.",
      });
    } catch (err) {
      setNotice({
        tone: "danger",
        message: err instanceof Error ? err.message : "Gagal memperbarui lowongan.",
      });
    } finally {
      setActionBusy(null);
    }
  }

  async function handleReembed() {
    if (!detail || actionBusy) {
      return;
    }
    setActionBusy("reembed");
    setNotice(null);

    try {
      const res = await fetch(`/api/admin/jobs/${encodeURIComponent(detail.id)}/reembed`, {
        method: "POST",
      });
      const json = (await res.json().catch(() => null)) as {
        data?: { id?: string; hasEmbedding?: boolean; embeddingModel?: string };
        error?: { message?: string };
      } | null;

      if (!res.ok || !json?.data?.hasEmbedding) {
        throw new Error(json?.error?.message ?? "Gagal membangun ulang vektor embedding.");
      }

      const model = json.data.embeddingModel ?? detail.embeddingModel;
      setDetail((prev) => (prev ? { ...prev, hasEmbedding: true, embeddingModel: model } : prev));
      onJobPatched({
        id: detail.id,
        hasEmbedding: true,
        embeddingModel: model,
      });
      setNotice({
        tone: "match",
        message: `Vektor AI berhasil diperbarui (${model}).`,
      });
    } catch (err) {
      setNotice({
        tone: "danger",
        message: err instanceof Error ? err.message : "Gagal membangun ulang vektor AI.",
      });
    } finally {
      setActionBusy(null);
    }
  }

  async function handleDelete() {
    if (!detail || actionBusy) {
      return;
    }
    setActionBusy("delete");
    setNotice(null);

    try {
      const res = await fetch(`/api/admin/jobs/${encodeURIComponent(detail.id)}`, {
        method: "DELETE",
      });
      const json = (await res.json().catch(() => null)) as {
        data?: { deletedId?: string };
        error?: { message?: string };
      } | null;

      if (!res.ok || !json?.data?.deletedId) {
        throw new Error(json?.error?.message ?? "Gagal menghapus lowongan.");
      }

      onJobDeleted(detail.id);
    } catch (err) {
      setNotice({
        tone: "danger",
        message: err instanceof Error ? err.message : "Gagal menghapus lowongan.",
      });
      setActionBusy(null);
    }
  }

  const externalApplyUrl = detail ? safeExternalUrl(detail.sourceUrl) : null;
  const salaryInfo = detail
    ? formatCatalogSalaryDisplay({
        salaryMin: detail.salaryMin,
        salaryMax: detail.salaryMax,
        salaryCurrency: detail.salaryCurrency,
        sourcePortal: detail.sourcePortal,
      })
    : null;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-[#042F2E]/45 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-label="Detail Lengkap Lowongan Admin"
    >
      <button
        type="button"
        tabIndex={-1}
        aria-label="Tutup laci detail lowongan"
        onClick={() => {
          if (!actionBusy) {
            onClose();
          }
        }}
        className="flex-1 cursor-default"
      />

      <aside className="relative flex h-full w-full max-w-2xl flex-col bg-white shadow-proof">
        <div className="flex items-center justify-between gap-3 border-b border-[#E5E7EB] px-5 py-4">
          <div className="min-w-0">
            <p className="text-[11px] font-bold uppercase tracking-wider text-[#0F766E]">
              Inspeksi Lowongan Admin
            </p>
            <h2 className="mt-0.5 truncate text-base font-extrabold text-[#111827]">
              {detail ? detail.title : "Memuat detail lowongan..."}
            </h2>
          </div>

          <button
            type="button"
            onClick={onClose}
            disabled={Boolean(actionBusy)}
            aria-label="Tutup panel detail"
            className="inline-flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-lg text-[#334155] hover:bg-[#F1F5F9]"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-5">
          {isLoading ? (
            <div className="space-y-4">
              <div className="h-24 animate-pulse rounded-xl bg-[#F1F5F9]" />
              <div className="grid grid-cols-3 gap-3">
                <div className="h-20 animate-pulse rounded-xl bg-[#F1F5F9]" />
                <div className="h-20 animate-pulse rounded-xl bg-[#F1F5F9]" />
                <div className="h-20 animate-pulse rounded-xl bg-[#F1F5F9]" />
              </div>
              <div className="h-60 animate-pulse rounded-xl bg-[#F1F5F9]" />
            </div>
          ) : errorMessage || !detail ? (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-xl border border-[#FECDD3] bg-[#FFF1F2] p-4 text-sm text-[#BE123C]"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{errorMessage ?? "Lowongan tidak ditemukan."}</span>
            </div>
          ) : (
            <div className="space-y-5">
              {notice ? (
                <div
                  role={notice.tone === "danger" ? "alert" : "status"}
                  className={cn(
                    "flex items-start gap-2.5 rounded-xl border px-3.5 py-2.5 text-xs font-medium",
                    notice.tone === "match"
                      ? "border-[#86EFAC] bg-[#DCFCE7] text-[#15803D]"
                      : "border-[#FECDD3] bg-[#FFF1F2] text-[#BE123C]",
                  )}
                >
                  {notice.tone === "match" ? (
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                  ) : (
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                  )}
                  <span>{notice.message}</span>
                </div>
              ) : null}

              {/* Identity Header */}
              <div className="rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] p-4">
                <div className="flex items-start gap-3">
                  <Monogram name={detail.companyName} size="md" />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Chip variant={detail.status === "active" ? "match" : "neutral"}>
                        {detail.status === "active" ? "Aktif" : "Diarsipkan"}
                      </Chip>
                      {detail.isFeatured ? <Chip variant="amber">Unggulan</Chip> : null}
                      <Chip variant={detail.hasEmbedding ? "teal" : "rose"}>
                        {detail.hasEmbedding ? "Vektor AI Siap" : "Belum Ada Vektor"}
                      </Chip>
                      <Chip variant="neutral">{getPortalDisplayLabel(detail.sourcePortal)}</Chip>
                    </div>
                    <h3 className="mt-2 text-lg font-extrabold text-[#111827]">{detail.title}</h3>
                    <p className="text-sm font-semibold text-[#334155]">{detail.companyName}</p>
                    <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#5B6779]">
                      <span className="inline-flex items-center gap-1">
                        <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
                        {detail.city || detail.locationRaw || "Lokasi fleksibel"} ·{" "}
                        {WORK_MODE_LABELS[detail.workMode] ?? detail.workMode}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <BriefcaseBusiness className="h-3.5 w-3.5" aria-hidden="true" />
                        {EMPLOYMENT_TYPE_LABELS[detail.employmentType] ?? detail.employmentType} ·{" "}
                        {EXPERIENCE_LEVEL_LABELS[detail.experienceLevel] ?? detail.experienceLevel}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-[#E5E7EB] pt-3">
                  <Link
                    href={`/jobs/${detail.id}`}
                    target="_blank"
                    className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[#CBD5E1] bg-white px-3 text-xs font-semibold text-[#111827] hover:bg-[#F1F5F9]"
                  >
                    <span>Halaman Publik</span>
                    <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                  </Link>

                  {externalApplyUrl ? (
                    <a
                      href={externalApplyUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[#99F6E4] bg-[#F0FDFA] px-3 text-xs font-semibold text-[#0F766E] hover:bg-[#CCFBF1]/60"
                    >
                      <span>Sumber Asli Portal</span>
                      <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                    </a>
                  ) : (
                    <span className="text-xs text-[#5B6779]">
                      Sumber internal LamarIn ({detail.externalId})
                    </span>
                  )}
                </div>
              </div>

              {/* Engagement & Vector Telemetry */}
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div className="rounded-xl border border-[#E5E7EB] bg-white p-3">
                  <div className="flex items-center justify-between text-[11px] font-semibold text-[#5B6779]">
                    <span>Tracker Pelamar</span>
                    <Users className="h-3.5 w-3.5 text-[#0F766E]" aria-hidden="true" />
                  </div>
                  <p className="tnum-strict mt-1.5 text-xl font-extrabold text-[#111827]">
                    {detail.savedCount}
                  </p>
                </div>

                <div className="rounded-xl border border-[#E5E7EB] bg-white p-3">
                  <div className="flex items-center justify-between text-[11px] font-semibold text-[#5B6779]">
                    <span>AI Match Review</span>
                    <Sparkles className="h-3.5 w-3.5 text-[#0F766E]" aria-hidden="true" />
                  </div>
                  <p className="tnum-strict mt-1.5 text-xl font-extrabold text-[#111827]">
                    {detail.matchCount}
                  </p>
                </div>

                <div className="rounded-xl border border-[#E5E7EB] bg-white p-3">
                  <div className="flex items-center justify-between text-[11px] font-semibold text-[#5B6779]">
                    <span>Surat Lamaran</span>
                    <FileText className="h-3.5 w-3.5 text-[#0F766E]" aria-hidden="true" />
                  </div>
                  <p className="tnum-strict mt-1.5 text-xl font-extrabold text-[#111827]">
                    {detail.coverLetterCount}
                  </p>
                </div>

                <div className="rounded-xl border border-[#E5E7EB] bg-white p-3">
                  <div className="flex items-center justify-between text-[11px] font-semibold text-[#5B6779]">
                    <span>Model Vektor</span>
                    <Cpu className="h-3.5 w-3.5 text-[#0F766E]" aria-hidden="true" />
                  </div>
                  <p className="mt-1.5 truncate text-xs font-bold text-[#111827]">
                    {detail.hasEmbedding ? detail.embeddingModel : "Belum diindeks"}
                  </p>
                </div>
              </div>

              {/* Pipeline Breakdown */}
              <div className="rounded-xl border border-[#E5E7EB] bg-white p-4">
                <p className="text-xs font-bold uppercase tracking-wide text-[#5B6779]">
                  Distribusi Pipeline Pelamar
                </p>
                <div className="mt-3 grid grid-cols-5 gap-2 text-center">
                  {[
                    {
                      key: "saved",
                      label: "Disimpan",
                      val: detail.applicationStatusBreakdown.saved,
                    },
                    {
                      key: "applied",
                      label: "Melamar",
                      val: detail.applicationStatusBreakdown.applied,
                    },
                    {
                      key: "interview",
                      label: "Wawancara",
                      val: detail.applicationStatusBreakdown.interview,
                    },
                    { key: "offer", label: "Offer", val: detail.applicationStatusBreakdown.offer },
                    {
                      key: "rejected",
                      label: "Ditolak",
                      val: detail.applicationStatusBreakdown.rejected,
                    },
                  ].map((item) => (
                    <div
                      key={item.key}
                      className="rounded-lg border border-[#F1F5F9] bg-[#F9FAFB] px-2 py-2"
                    >
                      <span className="block text-[10px] font-medium text-[#5B6779]">
                        {item.label}
                      </span>
                      <span className="tnum-strict mt-0.5 block text-sm font-extrabold text-[#111827]">
                        {item.val}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              {/* Structured Metadata */}
              <div className="rounded-xl border border-[#E5E7EB] bg-white p-4">
                <p className="text-xs font-bold uppercase tracking-wide text-[#5B6779]">
                  Metadata Terstruktur
                </p>
                <dl className="mt-3 grid grid-cols-1 gap-x-4 gap-y-2.5 text-xs sm:grid-cols-2">
                  <div>
                    <dt className="text-[#5B6779]">Klaster Bidang</dt>
                    <dd className="font-semibold text-[#111827]">
                      {CLUSTER_META[detail.categoryCluster]?.label ?? detail.categoryCluster}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[#5B6779]">Kompensasi</dt>
                    <dd className="font-semibold text-[#111827]">
                      {salaryInfo?.text ?? "Gaji tidak ditampilkan"}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[#5B6779]">Terakhir Terpantau</dt>
                    <dd className="font-medium text-[#334155]">
                      {formatWibDateTime(detail.lastSeenAt)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[#5B6779]">Dibuat / Diperbarui</dt>
                    <dd className="font-medium text-[#334155]">
                      {formatWibDateTime(detail.createdAt)}
                    </dd>
                  </div>
                  <div className="sm:col-span-2">
                    <dt className="text-[#5B6779]">Content Hash</dt>
                    <dd className="truncate font-mono text-[11px] text-[#5B6779]">
                      {detail.contentHash}
                    </dd>
                  </div>
                </dl>
              </div>

              {/* Skills & Summary */}
              <div className="rounded-xl border border-[#E5E7EB] bg-white p-4 space-y-3">
                <div>
                  <p className="text-xs font-bold text-[#111827]">Skill Wajib</p>
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {detail.requiredSkills.length > 0 ? (
                      detail.requiredSkills.map((skill) => (
                        <Chip key={skill} variant="teal">
                          {skill}
                        </Chip>
                      ))
                    ) : (
                      <span className="text-xs text-[#5B6779]">
                        Belum ada skill wajib tercatat.
                      </span>
                    )}
                  </div>
                </div>

                {detail.preferredSkills.length > 0 ? (
                  <div>
                    <p className="text-xs font-bold text-[#111827]">Skill Nilai Plus</p>
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      {detail.preferredSkills.map((skill) => (
                        <Chip key={skill} variant="neutral">
                          {skill}
                        </Chip>
                      ))}
                    </div>
                  </div>
                ) : null}

                {detail.summaryShort ? (
                  <div>
                    <p className="text-xs font-bold text-[#111827]">Ringkasan Singkat</p>
                    <p className="mt-1 text-xs leading-relaxed text-[#334155]">
                      {detail.summaryShort}
                    </p>
                  </div>
                ) : null}

                <div>
                  <p className="text-xs font-bold text-[#111827]">Deskripsi Pekerjaan</p>
                  <div className="mt-1.5 max-h-72 overflow-y-auto rounded-lg border border-[#E5E7EB] bg-[#F9FAFB] p-3 text-xs leading-relaxed whitespace-pre-wrap text-[#334155]">
                    {detail.descriptionRaw}
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Action Footer */}
        {detail ? (
          <div className="border-t border-[#E5E7EB] bg-[#F9FAFB] px-5 py-3.5">
            {confirmDelete ? (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#FECDD3] bg-[#FFF1F2] px-3.5 py-2.5">
                <p className="text-xs font-semibold text-[#BE123C]">
                  Hapus permanen lowongan ini dari database beserta data relasi?
                </p>
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    disabled={actionBusy === "delete"}
                    onClick={() => setConfirmDelete(false)}
                    className="min-h-[38px]"
                  >
                    Batal
                  </Button>
                  <Button
                    type="button"
                    variant="danger"
                    size="sm"
                    disabled={actionBusy === "delete"}
                    onClick={() => void handleDelete()}
                    className="min-h-[38px]"
                  >
                    {actionBusy === "delete" ? (
                      <>
                        <LoaderCircle className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                        <span>Menghapus...</span>
                      </>
                    ) : (
                      <span>Ya, Hapus Permanen</span>
                    )}
                  </Button>
                </div>
              </div>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    variant="primary"
                    size="sm"
                    disabled={Boolean(actionBusy)}
                    onClick={() => onRequestEdit(detail)}
                    className="min-h-[40px]"
                  >
                    <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Edit Lengkap</span>
                  </Button>

                  <Button
                    type="button"
                    variant="soft"
                    size="sm"
                    disabled={Boolean(actionBusy)}
                    onClick={() => void handleReembed()}
                    className="min-h-[40px]"
                  >
                    {actionBusy === "reembed" ? (
                      <LoaderCircle className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                    ) : (
                      <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                    <span>Re-index Vektor</span>
                  </Button>

                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    disabled={Boolean(actionBusy)}
                    onClick={() => void handleQuickToggle("isFeatured")}
                    className="min-h-[40px]"
                  >
                    <Star
                      className={cn(
                        "h-3.5 w-3.5",
                        detail.isFeatured ? "fill-[#0F766E] text-[#0F766E]" : "text-[#64748B]",
                      )}
                      aria-hidden="true"
                    />
                    <span>{detail.isFeatured ? "Cabut Unggulan" : "Unggulan"}</span>
                  </Button>

                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    disabled={Boolean(actionBusy)}
                    onClick={() => void handleQuickToggle("status")}
                    className="min-h-[40px]"
                  >
                    <Archive className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{detail.status === "archived" ? "Aktifkan" : "Arsipkan"}</span>
                  </Button>
                </div>

                <Button
                  type="button"
                  variant="danger"
                  size="sm"
                  disabled={Boolean(actionBusy)}
                  onClick={() => setConfirmDelete(true)}
                  className="min-h-[40px]"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Hapus</span>
                </Button>
              </div>
            )}
          </div>
        ) : null}
      </aside>
    </div>
  );
}
