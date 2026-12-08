"use client";

import type {
  CategoryCluster,
  EmploymentType,
  ExperienceLevel,
  JobStatus,
  WorkMode,
} from "@lamarin/db";
import { AlertCircle, LoaderCircle, Sparkles, X } from "lucide-react";
import { type SyntheticEvent, useEffect, useState } from "react";
import { Button } from "@/components/ui/Button";
import {
  ADMIN_JOB_PORTAL_VALUES,
  ADMIN_MANUAL_PORTAL_VALUES,
  type SerializedAdminJobFullDetail,
  type SerializedAdminJobManageItem,
} from "@/lib/admin/types";
import {
  CATEGORY_CLUSTERS,
  CLUSTER_META,
  EMPLOYMENT_TYPE_LABELS,
  EMPLOYMENT_TYPES,
  EXPERIENCE_LEVEL_LABELS,
  EXPERIENCE_LEVELS,
  getPortalDisplayLabel,
  WORK_MODE_LABELS,
  WORK_MODES,
} from "@/lib/catalog/format";

export interface AdminJobFormModalProps {
  mode: "create" | "edit";
  initialJob?: SerializedAdminJobFullDetail | null;
  onClose: () => void;
  onSuccess: (result: {
    job: SerializedAdminJobManageItem;
    embeddingWarning: string | null;
    mode: "create" | "edit";
  }) => void;
}

const EDITABLE_PORTALS = ADMIN_JOB_PORTAL_VALUES.filter((p) => p !== "all");

export function AdminJobFormModal({
  mode,
  initialJob,
  onClose,
  onSuccess,
}: AdminJobFormModalProps) {
  const isEdit = mode === "edit" && Boolean(initialJob);

  const [sourcePortal, setSourcePortal] = useState<string>(initialJob?.sourcePortal ?? "manual");
  const [sourceUrl, setSourceUrl] = useState<string>(
    initialJob?.sourceUrl && !initialJob.sourceUrl.startsWith("manual://")
      ? initialJob.sourceUrl
      : "",
  );
  const [title, setTitle] = useState<string>(initialJob?.title ?? "");
  const [companyName, setCompanyName] = useState<string>(initialJob?.companyName ?? "");
  const [companyLogoUrl, setCompanyLogoUrl] = useState<string>(initialJob?.companyLogoUrl ?? "");
  const [city, setCity] = useState<string>(initialJob?.city ?? "");
  const [locationRaw, setLocationRaw] = useState<string>(initialJob?.locationRaw ?? "");
  const [categoryCluster, setCategoryCluster] = useState<CategoryCluster>(
    initialJob?.categoryCluster ?? "software-it",
  );
  const [workMode, setWorkMode] = useState<WorkMode>(initialJob?.workMode ?? "hybrid");
  const [employmentType, setEmploymentType] = useState<EmploymentType>(
    initialJob?.employmentType ?? "full_time",
  );
  const [experienceLevel, setExperienceLevel] = useState<ExperienceLevel>(
    initialJob?.experienceLevel ?? "fresh_grad",
  );
  const [salaryMin, setSalaryMin] = useState<string>(
    initialJob?.salaryMin !== null && initialJob?.salaryMin !== undefined
      ? String(initialJob.salaryMin)
      : "",
  );
  const [salaryMax, setSalaryMax] = useState<string>(
    initialJob?.salaryMax !== null && initialJob?.salaryMax !== undefined
      ? String(initialJob.salaryMax)
      : "",
  );
  const [salaryCurrency, setSalaryCurrency] = useState<"IDR" | "USD">(
    initialJob?.salaryCurrency === "USD" ? "USD" : "IDR",
  );
  const [summaryShort, setSummaryShort] = useState<string>(initialJob?.summaryShort ?? "");
  const [requiredSkillsText, setRequiredSkillsText] = useState<string>(
    initialJob?.requiredSkills?.join(", ") ?? "",
  );
  const [preferredSkillsText, setPreferredSkillsText] = useState<string>(
    initialJob?.preferredSkills?.join(", ") ?? "",
  );
  const [descriptionRaw, setDescriptionRaw] = useState<string>(initialJob?.descriptionRaw ?? "");
  const [status, setStatus] = useState<JobStatus>(initialJob?.status ?? "active");
  const [isFeatured, setIsFeatured] = useState<boolean>(initialJob?.isFeatured ?? false);
  const [generateOrReembed, setGenerateOrReembed] = useState<boolean>(!isEdit);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !isSubmitting) {
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isSubmitting, onClose]);

  async function handleSubmit(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isSubmitting) {
      return;
    }

    setErrorMessage(null);

    const parsedSalaryMin = salaryMin.trim().length > 0 ? Number(salaryMin.trim()) : null;
    const parsedSalaryMax = salaryMax.trim().length > 0 ? Number(salaryMax.trim()) : null;

    if (
      parsedSalaryMin !== null &&
      (!Number.isFinite(parsedSalaryMin) ||
        parsedSalaryMin < 0 ||
        !Number.isInteger(parsedSalaryMin))
    ) {
      setErrorMessage("Gaji minimum harus berupa bilangan bulat non-negatif.");
      return;
    }

    if (
      parsedSalaryMax !== null &&
      (!Number.isFinite(parsedSalaryMax) ||
        parsedSalaryMax < 0 ||
        !Number.isInteger(parsedSalaryMax))
    ) {
      setErrorMessage("Gaji maksimum harus berupa bilangan bulat non-negatif.");
      return;
    }

    if (parsedSalaryMin !== null && parsedSalaryMax !== null && parsedSalaryMax < parsedSalaryMin) {
      setErrorMessage("Gaji maksimum tidak boleh lebih kecil dari gaji minimum.");
      return;
    }

    setIsSubmitting(true);

    try {
      const payload = {
        sourcePortal,
        sourceUrl: sourceUrl.trim().length > 0 ? sourceUrl.trim() : null,
        title: title.trim(),
        companyName: companyName.trim(),
        companyLogoUrl: companyLogoUrl.trim().length > 0 ? companyLogoUrl.trim() : null,
        city: city.trim().length > 0 ? city.trim() : null,
        locationRaw: locationRaw.trim().length > 0 ? locationRaw.trim() : null,
        categoryCluster,
        workMode,
        employmentType,
        experienceLevel,
        salaryMin: parsedSalaryMin,
        salaryMax: parsedSalaryMax,
        salaryCurrency,
        summaryShort: summaryShort.trim().length > 0 ? summaryShort.trim() : null,
        requiredSkills: requiredSkillsText,
        preferredSkills: preferredSkillsText,
        descriptionRaw: descriptionRaw.trim(),
        status,
        isFeatured,
        ...(isEdit ? { reembed: generateOrReembed } : { generateEmbedding: generateOrReembed }),
      };

      const url =
        isEdit && initialJob
          ? `/api/admin/jobs/${encodeURIComponent(initialJob.id)}`
          : "/api/admin/jobs";
      const method = isEdit ? "PATCH" : "POST";

      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const json = (await res.json().catch(() => null)) as {
        data?: {
          job?: SerializedAdminJobManageItem;
          embeddingWarning?: string | null;
        } & Partial<SerializedAdminJobManageItem>;
        error?: { message?: string };
      } | null;

      if (!res.ok || !json?.data) {
        throw new Error(json?.error?.message ?? "Gagal menyimpan data lowongan.");
      }

      const savedJob = isEdit ? (json.data as SerializedAdminJobManageItem) : json.data.job;

      if (!savedJob?.id) {
        throw new Error("Respons penyimpanan lowongan tidak valid.");
      }

      onSuccess({
        job: savedJob,
        embeddingWarning: json.data.embeddingWarning ?? null,
        mode: isEdit ? "edit" : "create",
      });
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : "Gagal menyimpan data lowongan.");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#042F2E]/50 p-3 backdrop-blur-[1px] sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-labelledby="admin-job-form-title"
    >
      <div className="flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-[#E5E7EB] bg-white shadow-proof">
        <div className="flex items-center justify-between gap-3 border-b border-[#E5E7EB] px-5 py-4">
          <div>
            <h2 id="admin-job-form-title" className="text-lg font-extrabold text-[#111827]">
              {isEdit ? "Edit Lowongan Lengkap" : "Tambah Lowongan Baru (Manual / Partner)"}
            </h2>
            <p className="mt-0.5 text-xs text-[#5B6779]">
              {isEdit
                ? "Perbarui detail lowongan, status kurasi, atau bangun ulang vektor embedding."
                : "Lowongan manual atau partner langsung masuk ke katalog publik dan dapat diindeks AI."}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            aria-label="Tutup modal formulir lowongan"
            className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-[#E5E7EB] text-[#334155] hover:bg-[#F1F5F9] disabled:opacity-50"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto px-5 py-4">
          {errorMessage ? (
            <div
              role="alert"
              className="mb-4 flex items-start gap-2 rounded-xl border border-[#FECDD3] bg-[#FFF1F2] px-3.5 py-2.5 text-xs font-medium text-[#BE123C]"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{errorMessage}</span>
            </div>
          ) : null}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="job-form-portal"
                className="block text-xs font-semibold text-[#334155]"
              >
                Sumber Portal
              </label>
              <select
                id="job-form-portal"
                value={sourcePortal}
                onChange={(e) => setSourcePortal(e.target.value)}
                className="mt-1 min-h-[42px] w-full rounded-lg border border-[#CBD5E1] bg-white px-3 text-sm text-[#111827]"
              >
                {(isEdit ? EDITABLE_PORTALS : ADMIN_MANUAL_PORTAL_VALUES).map((portal) => (
                  <option key={portal} value={portal}>
                    {getPortalDisplayLabel(portal)}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="job-form-url" className="block text-xs font-semibold text-[#334155]">
                URL Lamaran Eksternal{" "}
                <span className="font-normal text-[#5B6779]">
                  {sourcePortal === "manual" || sourcePortal === "partner"
                    ? "(opsional)"
                    : "(wajib untuk portal luar)"}
                </span>
              </label>
              <input
                id="job-form-url"
                type="url"
                value={sourceUrl}
                onChange={(e) => setSourceUrl(e.target.value)}
                placeholder="https://perusahaan.com/careers/posisi"
                className="mt-1 min-h-[42px] w-full rounded-lg border border-[#CBD5E1] bg-white px-3 text-sm text-[#111827]"
              />
            </div>

            <div>
              <label
                htmlFor="job-form-title"
                className="block text-xs font-semibold text-[#334155]"
              >
                Judul Posisi *
              </label>
              <input
                id="job-form-title"
                type="text"
                required
                minLength={3}
                maxLength={180}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Backend Engineer (Golang)"
                className="mt-1 min-h-[42px] w-full rounded-lg border border-[#CBD5E1] bg-white px-3 text-sm text-[#111827]"
              />
            </div>

            <div>
              <label
                htmlFor="job-form-company"
                className="block text-xs font-semibold text-[#334155]"
              >
                Nama Perusahaan *
              </label>
              <input
                id="job-form-company"
                type="text"
                required
                minLength={2}
                maxLength={160}
                value={companyName}
                onChange={(e) => setCompanyName(e.target.value)}
                placeholder="PT Teknologi Nusantara"
                className="mt-1 min-h-[42px] w-full rounded-lg border border-[#CBD5E1] bg-white px-3 text-sm text-[#111827]"
              />
            </div>

            <div>
              <label htmlFor="job-form-city" className="block text-xs font-semibold text-[#334155]">
                Kota Utama
              </label>
              <input
                id="job-form-city"
                type="text"
                maxLength={100}
                value={city}
                onChange={(e) => setCity(e.target.value)}
                placeholder="Jakarta"
                className="mt-1 min-h-[42px] w-full rounded-lg border border-[#CBD5E1] bg-white px-3 text-sm text-[#111827]"
              />
            </div>

            <div>
              <label htmlFor="job-form-loc" className="block text-xs font-semibold text-[#334155]">
                Lokasi Lengkap
              </label>
              <input
                id="job-form-loc"
                type="text"
                maxLength={180}
                value={locationRaw}
                onChange={(e) => setLocationRaw(e.target.value)}
                placeholder="Jakarta Selatan, DKI Jakarta"
                className="mt-1 min-h-[42px] w-full rounded-lg border border-[#CBD5E1] bg-white px-3 text-sm text-[#111827]"
              />
            </div>

            <div>
              <label
                htmlFor="job-form-cluster"
                className="block text-xs font-semibold text-[#334155]"
              >
                Klaster Bidang *
              </label>
              <select
                id="job-form-cluster"
                value={categoryCluster}
                onChange={(e) => setCategoryCluster(e.target.value as CategoryCluster)}
                className="mt-1 min-h-[42px] w-full rounded-lg border border-[#CBD5E1] bg-white px-3 text-sm text-[#111827]"
              >
                {CATEGORY_CLUSTERS.map((c) => (
                  <option key={c} value={c}>
                    {CLUSTER_META[c].label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="job-form-workmode"
                className="block text-xs font-semibold text-[#334155]"
              >
                Sistem Kerja *
              </label>
              <select
                id="job-form-workmode"
                value={workMode}
                onChange={(e) => setWorkMode(e.target.value as WorkMode)}
                className="mt-1 min-h-[42px] w-full rounded-lg border border-[#CBD5E1] bg-white px-3 text-sm text-[#111827]"
              >
                {WORK_MODES.map((wm) => (
                  <option key={wm} value={wm}>
                    {WORK_MODE_LABELS[wm]}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="job-form-emptype"
                className="block text-xs font-semibold text-[#334155]"
              >
                Tipe Pekerjaan *
              </label>
              <select
                id="job-form-emptype"
                value={employmentType}
                onChange={(e) => setEmploymentType(e.target.value as EmploymentType)}
                className="mt-1 min-h-[42px] w-full rounded-lg border border-[#CBD5E1] bg-white px-3 text-sm text-[#111827]"
              >
                {EMPLOYMENT_TYPES.map((et) => (
                  <option key={et} value={et}>
                    {EMPLOYMENT_TYPE_LABELS[et]}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="job-form-exp" className="block text-xs font-semibold text-[#334155]">
                Level Pengalaman *
              </label>
              <select
                id="job-form-exp"
                value={experienceLevel}
                onChange={(e) => setExperienceLevel(e.target.value as ExperienceLevel)}
                className="mt-1 min-h-[42px] w-full rounded-lg border border-[#CBD5E1] bg-white px-3 text-sm text-[#111827]"
              >
                {EXPERIENCE_LEVELS.map((lvl) => (
                  <option key={lvl} value={lvl}>
                    {EXPERIENCE_LEVEL_LABELS[lvl]}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="job-form-logo" className="block text-xs font-semibold text-[#334155]">
                URL Logo Perusahaan <span className="font-normal text-[#5B6779]">(opsional)</span>
              </label>
              <input
                id="job-form-logo"
                type="url"
                value={companyLogoUrl}
                onChange={(e) => setCompanyLogoUrl(e.target.value)}
                placeholder="https://cdn.perusahaan.com/logo.png"
                className="mt-1 min-h-[42px] w-full rounded-lg border border-[#CBD5E1] bg-white px-3 text-sm text-[#111827]"
              />
            </div>

            <div className="grid grid-cols-3 gap-2">
              <div>
                <label
                  htmlFor="job-form-salmin"
                  className="block text-xs font-semibold text-[#334155]"
                >
                  Gaji Min
                </label>
                <input
                  id="job-form-salmin"
                  type="number"
                  min={0}
                  value={salaryMin}
                  onChange={(e) => setSalaryMin(e.target.value)}
                  placeholder="6000000"
                  className="mt-1 min-h-[42px] w-full rounded-lg border border-[#CBD5E1] bg-white px-2.5 text-sm text-[#111827]"
                />
              </div>
              <div>
                <label
                  htmlFor="job-form-salmax"
                  className="block text-xs font-semibold text-[#334155]"
                >
                  Gaji Max
                </label>
                <input
                  id="job-form-salmax"
                  type="number"
                  min={0}
                  value={salaryMax}
                  onChange={(e) => setSalaryMax(e.target.value)}
                  placeholder="10000000"
                  className="mt-1 min-h-[42px] w-full rounded-lg border border-[#CBD5E1] bg-white px-2.5 text-sm text-[#111827]"
                />
              </div>
              <div>
                <label
                  htmlFor="job-form-curr"
                  className="block text-xs font-semibold text-[#334155]"
                >
                  Mata Uang
                </label>
                <select
                  id="job-form-curr"
                  value={salaryCurrency}
                  onChange={(e) => setSalaryCurrency(e.target.value as "IDR" | "USD")}
                  className="mt-1 min-h-[42px] w-full rounded-lg border border-[#CBD5E1] bg-white px-2 text-sm text-[#111827]"
                >
                  <option value="IDR">IDR</option>
                  <option value="USD">USD</option>
                </select>
              </div>
            </div>
          </div>

          <div className="mt-4 space-y-4">
            <div>
              <label
                htmlFor="job-form-summary"
                className="block text-xs font-semibold text-[#334155]"
              >
                Ringkasan Singkat{" "}
                <span className="font-normal text-[#5B6779]">
                  (opsional — otomatis diringkas jika kosong)
                </span>
              </label>
              <input
                id="job-form-summary"
                type="text"
                maxLength={260}
                value={summaryShort}
                onChange={(e) => setSummaryShort(e.target.value)}
                placeholder="Membangun API layanan pembayaran berkinerja tinggi dengan Go dan PostgreSQL."
                className="mt-1 min-h-[42px] w-full rounded-lg border border-[#CBD5E1] bg-white px-3 text-sm text-[#111827]"
              />
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="job-form-reqskills"
                  className="block text-xs font-semibold text-[#334155]"
                >
                  Skill Wajib <span className="font-normal text-[#5B6779]">(pisahkan koma)</span>
                </label>
                <input
                  id="job-form-reqskills"
                  type="text"
                  maxLength={1000}
                  value={requiredSkillsText}
                  onChange={(e) => setRequiredSkillsText(e.target.value)}
                  placeholder="Golang, PostgreSQL, REST API"
                  className="mt-1 min-h-[42px] w-full rounded-lg border border-[#CBD5E1] bg-white px-3 text-sm text-[#111827]"
                />
              </div>

              <div>
                <label
                  htmlFor="job-form-prefskills"
                  className="block text-xs font-semibold text-[#334155]"
                >
                  Skill Nilai Plus{" "}
                  <span className="font-normal text-[#5B6779]">(pisahkan koma)</span>
                </label>
                <input
                  id="job-form-prefskills"
                  type="text"
                  maxLength={1000}
                  value={preferredSkillsText}
                  onChange={(e) => setPreferredSkillsText(e.target.value)}
                  placeholder="Docker, Redis, Kubernetes"
                  className="mt-1 min-h-[42px] w-full rounded-lg border border-[#CBD5E1] bg-white px-3 text-sm text-[#111827]"
                />
              </div>
            </div>

            <div>
              <label htmlFor="job-form-desc" className="block text-xs font-semibold text-[#334155]">
                Deskripsi Lengkap Pekerjaan *
              </label>
              <textarea
                id="job-form-desc"
                required
                minLength={20}
                maxLength={25000}
                rows={6}
                value={descriptionRaw}
                onChange={(e) => setDescriptionRaw(e.target.value)}
                placeholder="Tuliskan tanggung jawab, kualifikasi, benefit, dan cara melamar jika kurasi internal..."
                className="mt-1 w-full rounded-lg border border-[#CBD5E1] bg-white p-3 text-sm text-[#111827]"
              />
            </div>

            <div className="flex flex-wrap items-center gap-5 rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] px-4 py-3">
              <div>
                <label
                  htmlFor="job-form-status"
                  className="mr-2 text-xs font-semibold text-[#334155]"
                >
                  Status:
                </label>
                <select
                  id="job-form-status"
                  value={status}
                  onChange={(e) => setStatus(e.target.value as JobStatus)}
                  className="min-h-[36px] rounded-lg border border-[#CBD5E1] bg-white px-2.5 text-xs font-semibold text-[#111827]"
                >
                  <option value="active">Aktif (Tayang)</option>
                  <option value="archived">Diarsipkan</option>
                </select>
              </div>

              <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-semibold text-[#111827]">
                <input
                  type="checkbox"
                  checked={isFeatured}
                  onChange={(e) => setIsFeatured(e.target.checked)}
                  className="h-4 w-4 accent-[#0F766E]"
                />
                <span>Tandai sebagai Lowongan Unggulan</span>
              </label>

              <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-semibold text-[#0F766E]">
                <input
                  type="checkbox"
                  checked={generateOrReembed}
                  onChange={(e) => setGenerateOrReembed(e.target.checked)}
                  className="h-4 w-4 accent-[#0F766E]"
                />
                <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                <span>
                  {isEdit
                    ? "Bangun ulang vektor embedding AI setelah simpan"
                    : "Buat vektor embedding AI otomatis"}
                </span>
              </label>
            </div>
          </div>

          <div className="mt-5 flex flex-wrap items-center justify-end gap-2.5 border-t border-[#E5E7EB] pt-4">
            <Button
              type="button"
              variant="secondary"
              size="md"
              onClick={onClose}
              disabled={isSubmitting}
              className="min-h-[44px]"
            >
              Batal
            </Button>
            <Button
              type="submit"
              variant="primary"
              size="md"
              disabled={isSubmitting}
              className="min-h-[44px]"
            >
              {isSubmitting ? (
                <>
                  <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />
                  <span>Menyimpan...</span>
                </>
              ) : (
                <span>{isEdit ? "Simpan Perubahan" : "Terbitkan Lowongan"}</span>
              )}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
