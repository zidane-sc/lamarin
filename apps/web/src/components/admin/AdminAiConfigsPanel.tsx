"use client";

import type { AiActionType, AiFeatureConfigDto } from "@lamarin/db";
import { AlertCircle, AlertTriangle, CheckCircle2, Save, SlidersHorizontal } from "lucide-react";
import { type SyntheticEvent, useEffect, useState } from "react";
import { Button } from "@/components/ui/Button";
import { Chip } from "@/components/ui/Chip";

export interface SerializedAiFeatureConfig extends Omit<AiFeatureConfigDto, "updatedAt"> {
  updatedAt: string;
}

export interface AdminAiConfigsPanelProps {
  initialConfigs: SerializedAiFeatureConfig[];
  tableMissing: boolean;
  onConfigUpdated: (nextConfig: SerializedAiFeatureConfig) => void;
}

const FEATURE_META: Readonly<
  Record<
    AiActionType,
    {
      title: string;
      subtitle: string;
      supportsLlmTuning: boolean;
      supportsDailyQuota: boolean;
    }
  >
> = {
  cv_review: {
    title: "AI CV Review & OCR",
    subtitle: "Ekstraksi CV PDF, skor 4 bagian, rewrite suggestions, dan embedding profil.",
    supportsLlmTuning: true,
    supportsDailyQuota: true,
  },
  cv_builder: {
    title: "AI CV Builder",
    subtitle: "Penyusunan CV ATS anti-halusinasi, HITL diff verification, dan embedding profil.",
    supportsLlmTuning: true,
    supportsDailyQuota: true,
  },
  deep_match: {
    title: "AI Deep Review (Saran Taktis)",
    subtitle: "Analisis why_fit, biggest_gap, cv_highlights, dan prediksi pertanyaan wawancara.",
    supportsLlmTuning: true,
    supportsDailyQuota: false,
  },
  nl_search: {
    title: "Pencarian Pintar AI",
    subtitle:
      "Parser kueri natural + query embedding gemini-embedding-001 (768-dim) + hybrid search.",
    supportsLlmTuning: false,
    supportsDailyQuota: false,
  },
};

const MODEL_SUGGESTIONS = [
  "",
  "gemini-3.5-flash-lite",
  "gemini-2.5-flash",
  "gemini-2.5-flash-lite",
] as const;

interface SingleFeatureConfigCardProps {
  config: SerializedAiFeatureConfig;
  tableMissing: boolean;
  onSaved: (updated: SerializedAiFeatureConfig) => void;
}

function SingleFeatureConfigCard({ config, tableMissing, onSaved }: SingleFeatureConfigCardProps) {
  const meta = FEATURE_META[config.featureKey];
  const [isEnabled, setIsEnabled] = useState(config.isEnabled);
  const [creditCost, setCreditCost] = useState(String(config.creditCost));
  const [geminiModel, setGeminiModel] = useState(config.geminiModel ?? "");
  const [temperature, setTemperature] = useState(
    config.temperature !== null ? String(config.temperature) : "",
  );
  const [maxOutputTokens, setMaxOutputTokens] = useState(
    config.maxOutputTokens !== null ? String(config.maxOutputTokens) : "",
  );
  const [burstLimitPerMin, setBurstLimitPerMin] = useState(String(config.burstLimitPerMin));
  const [dailyQuotaLimit, setDailyQuotaLimit] = useState(
    config.dailyQuotaLimit !== null ? String(config.dailyQuotaLimit) : "",
  );
  const [maintenanceMessage, setMaintenanceMessage] = useState(config.maintenanceMessage ?? "");
  const [customGuidance, setCustomGuidance] = useState(config.customGuidance ?? "");
  const [isSaving, setIsSaving] = useState(false);
  const [notice, setNotice] = useState<{ tone: "match" | "danger"; message: string } | null>(null);

  useEffect(() => {
    setIsEnabled(config.isEnabled);
    setCreditCost(String(config.creditCost));
    setGeminiModel(config.geminiModel ?? "");
    setTemperature(config.temperature !== null ? String(config.temperature) : "");
    setMaxOutputTokens(config.maxOutputTokens !== null ? String(config.maxOutputTokens) : "");
    setBurstLimitPerMin(String(config.burstLimitPerMin));
    setDailyQuotaLimit(config.dailyQuotaLimit !== null ? String(config.dailyQuotaLimit) : "");
    setMaintenanceMessage(config.maintenanceMessage ?? "");
    setCustomGuidance(config.customGuidance ?? "");
  }, [config]);

  async function handleSubmit(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isSaving) {
      return;
    }
    setNotice(null);

    const parsedCost = Number(creditCost);
    const parsedBurst = Number(burstLimitPerMin);
    if (!Number.isInteger(parsedCost) || parsedCost < 0 || parsedCost > 1000) {
      setNotice({ tone: "danger", message: "Tarif kredit harus bilangan bulat 0–1000." });
      return;
    }
    if (!Number.isInteger(parsedBurst) || parsedBurst < 1 || parsedBurst > 120) {
      setNotice({ tone: "danger", message: "Burst rate limit harus antara 1–120 req/menit." });
      return;
    }

    const parsedTemp =
      meta.supportsLlmTuning && temperature.trim().length > 0 ? Number(temperature) : null;
    if (parsedTemp !== null && (!Number.isFinite(parsedTemp) || parsedTemp < 0 || parsedTemp > 2)) {
      setNotice({ tone: "danger", message: "Temperature harus antara 0.0 dan 2.0." });
      return;
    }

    const parsedTokens =
      meta.supportsLlmTuning && maxOutputTokens.trim().length > 0 ? Number(maxOutputTokens) : null;
    if (
      parsedTokens !== null &&
      (!Number.isInteger(parsedTokens) || parsedTokens < 256 || parsedTokens > 8192)
    ) {
      setNotice({ tone: "danger", message: "Max output tokens harus antara 256–8192." });
      return;
    }

    const parsedDaily =
      meta.supportsDailyQuota && dailyQuotaLimit.trim().length > 0 ? Number(dailyQuotaLimit) : null;
    if (
      parsedDaily !== null &&
      (!Number.isInteger(parsedDaily) || parsedDaily < 1 || parsedDaily > 5000)
    ) {
      setNotice({ tone: "danger", message: "Batas harian gagal harus antara 1–5000." });
      return;
    }

    setIsSaving(true);
    try {
      const res = await fetch("/api/admin/ai-usage/configs", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          featureKey: config.featureKey,
          isEnabled,
          creditCost: parsedCost,
          geminiModel: geminiModel.trim() || null,
          temperature: parsedTemp,
          maxOutputTokens: parsedTokens,
          burstLimitPerMin: parsedBurst,
          dailyQuotaLimit: parsedDaily,
          maintenanceMessage: maintenanceMessage.trim() || null,
          customGuidance: meta.supportsLlmTuning ? customGuidance.trim() || null : null,
        }),
      });
      const json = (await res.json().catch(() => null)) as {
        data?: { config?: SerializedAiFeatureConfig };
        error?: { message?: string };
      } | null;

      if (!res.ok || !json?.data?.config) {
        throw new Error(json?.error?.message ?? "Gagal menyimpan konfigurasi AI.");
      }

      onSaved(json.data.config);
      setNotice({
        tone: "match",
        message: `Konfigurasi ${meta.title} disimpan dan langsung berlaku.`,
      });
    } catch (err) {
      setNotice({
        tone: "danger",
        message: err instanceof Error ? err.message : "Gagal menyimpan konfigurasi AI.",
      });
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <form
      onSubmit={handleSubmit}
      className="flex flex-col justify-between rounded-[14px] border border-[#E5E7EB] bg-white p-5 shadow-card"
    >
      <div className="space-y-4">
        <div className="flex items-start justify-between gap-3 border-b border-[#F1F5F9] pb-3.5">
          <div>
            <div className="flex items-center gap-2">
              <h3 className="text-base font-bold text-[#111827]">{meta.title}</h3>
              <Chip variant={isEnabled ? "match" : "rose"}>
                {isEnabled ? "Aktif" : "Maintenance"}
              </Chip>
            </div>
            <p className="mt-1 text-xs text-[#5B6779]">{meta.subtitle}</p>
          </div>
          <SlidersHorizontal className="h-4 w-4 shrink-0 text-[#0F766E]" aria-hidden="true" />
        </div>

        {/* Toggle */}
        <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-[#E5E7EB] bg-[#F8FAFC] px-3.5 py-2.5 text-xs font-semibold text-[#111827]">
          <span>Aktifkan Fitur untuk Pengguna</span>
          <input
            type="checkbox"
            checked={isEnabled}
            onChange={(e) => setIsEnabled(e.target.checked)}
            className="h-4 w-4 accent-[#0F766E]"
          />
        </label>

        {!isEnabled ? (
          <div>
            <label
              htmlFor={`ai-maint-${config.featureKey}`}
              className="block text-xs font-semibold text-[#334155]"
            >
              Pesan Mode Pemeliharaan
            </label>
            <input
              id={`ai-maint-${config.featureKey}`}
              type="text"
              maxLength={320}
              value={maintenanceMessage}
              onChange={(e) => setMaintenanceMessage(e.target.value)}
              placeholder="Contoh: Layanan sedang dioptimasi sementara."
              className="mt-1 min-h-[40px] w-full rounded-lg border border-[#FDE68A] bg-[#FFFBEB] px-3 text-xs text-[#111827]"
            />
          </div>
        ) : null}

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label
              htmlFor={`ai-cost-${config.featureKey}`}
              className="block text-xs font-semibold text-[#334155]"
            >
              Tarif Kredit
            </label>
            <input
              id={`ai-cost-${config.featureKey}`}
              type="number"
              min={0}
              max={1000}
              value={creditCost}
              onChange={(e) => setCreditCost(e.target.value)}
              className="tnum-strict mt-1 min-h-[40px] w-full rounded-lg border border-[#CBD5E1] bg-white px-3 text-sm font-bold text-[#0F766E]"
            />
          </div>

          <div>
            <label
              htmlFor={`ai-burst-${config.featureKey}`}
              className="block text-xs font-semibold text-[#334155]"
            >
              Burst / Menit
            </label>
            <input
              id={`ai-burst-${config.featureKey}`}
              type="number"
              min={1}
              max={120}
              value={burstLimitPerMin}
              onChange={(e) => setBurstLimitPerMin(e.target.value)}
              className="tnum-strict mt-1 min-h-[40px] w-full rounded-lg border border-[#CBD5E1] bg-white px-3 text-sm text-[#111827]"
            />
          </div>
        </div>

        {meta.supportsLlmTuning ? (
          <>
            <div>
              <label
                htmlFor={`ai-model-${config.featureKey}`}
                className="block text-xs font-semibold text-[#334155]"
              >
                Model Gemini (Kosong = Default Env)
              </label>
              <input
                id={`ai-model-${config.featureKey}`}
                type="text"
                list={`ai-models-${config.featureKey}`}
                maxLength={120}
                value={geminiModel}
                onChange={(e) => setGeminiModel(e.target.value)}
                placeholder="gemini-3.5-flash-lite"
                className="mt-1 min-h-[40px] w-full rounded-lg border border-[#CBD5E1] bg-white px-3 font-mono text-xs text-[#111827]"
              />
              <datalist id={`ai-models-${config.featureKey}`}>
                {MODEL_SUGGESTIONS.filter(Boolean).map((m) => (
                  <option key={m} value={m} />
                ))}
              </datalist>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor={`ai-temp-${config.featureKey}`}
                  className="block text-xs font-semibold text-[#334155]"
                >
                  Temperature (0–2)
                </label>
                <input
                  id={`ai-temp-${config.featureKey}`}
                  type="number"
                  step="0.05"
                  min={0}
                  max={2}
                  value={temperature}
                  onChange={(e) => setTemperature(e.target.value)}
                  className="tnum-strict mt-1 min-h-[40px] w-full rounded-lg border border-[#CBD5E1] bg-white px-3 text-sm text-[#111827]"
                />
              </div>

              <div>
                <label
                  htmlFor={`ai-tokens-${config.featureKey}`}
                  className="block text-xs font-semibold text-[#334155]"
                >
                  Max Tokens
                </label>
                <input
                  id={`ai-tokens-${config.featureKey}`}
                  type="number"
                  min={256}
                  max={8192}
                  value={maxOutputTokens}
                  onChange={(e) => setMaxOutputTokens(e.target.value)}
                  className="tnum-strict mt-1 min-h-[40px] w-full rounded-lg border border-[#CBD5E1] bg-white px-3 text-sm text-[#111827]"
                />
              </div>
            </div>

            {meta.supportsDailyQuota ? (
              <div>
                <label
                  htmlFor={`ai-daily-${config.featureKey}`}
                  className="block text-xs font-semibold text-[#334155]"
                >
                  Batas Percobaan Gagal Harian
                </label>
                <input
                  id={`ai-daily-${config.featureKey}`}
                  type="number"
                  min={1}
                  max={5000}
                  value={dailyQuotaLimit}
                  onChange={(e) => setDailyQuotaLimit(e.target.value)}
                  className="tnum-strict mt-1 min-h-[40px] w-full rounded-lg border border-[#CBD5E1] bg-white px-3 text-sm text-[#111827]"
                />
              </div>
            ) : null}

            <div>
              <label
                htmlFor={`ai-guidance-${config.featureKey}`}
                className="block text-xs font-semibold text-[#334155]"
              >
                Panduan Tambahan Prompt (Opsional)
              </label>
              <textarea
                id={`ai-guidance-${config.featureKey}`}
                rows={3}
                maxLength={1500}
                value={customGuidance}
                onChange={(e) => setCustomGuidance(e.target.value)}
                placeholder="Tambahan pedoman kurasi yang disisipkan aman setelah aturan inti anti-injection..."
                className="mt-1 w-full rounded-lg border border-[#CBD5E1] bg-white p-2.5 text-xs text-[#111827]"
              />
            </div>
          </>
        ) : (
          <div className="rounded-xl border border-[#E5E7EB] bg-[#F8FAFC] p-3 text-xs text-[#5B6779]">
            Model embedding terkunci pada <code className="font-mono">gemini-embedding-001</code>{" "}
            (768 dimensi) agar konsisten dengan indeks vektor HNSW lowongan.
          </div>
        )}
      </div>

      <div className="mt-5 space-y-2.5 border-t border-[#F1F5F9] pt-4">
        {notice ? (
          <div
            role={notice.tone === "danger" ? "alert" : "status"}
            className={
              notice.tone === "match"
                ? "flex items-center gap-1.5 rounded-lg border border-[#86EFAC] bg-[#DCFCE7] px-3 py-2 text-xs font-medium text-[#15803D]"
                : "flex items-center gap-1.5 rounded-lg border border-[#FECDD3] bg-[#FFF1F2] px-3 py-2 text-xs font-medium text-[#BE123C]"
            }
          >
            {notice.tone === "match" ? (
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            ) : (
              <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            )}
            <span>{notice.message}</span>
          </div>
        ) : null}

        <Button
          type="submit"
          variant="primary"
          size="md"
          disabled={isSaving || tableMissing}
          className="min-h-[42px] w-full"
        >
          <Save className="h-4 w-4" aria-hidden="true" />
          <span>{isSaving ? "Menyimpan..." : "Simpan Pengaturan"}</span>
        </Button>
      </div>
    </form>
  );
}

export function AdminAiConfigsPanel({
  initialConfigs,
  tableMissing,
  onConfigUpdated,
}: AdminAiConfigsPanelProps) {
  return (
    <div className="space-y-5">
      {tableMissing ? (
        <div
          role="status"
          className="flex items-start gap-2.5 rounded-xl border border-[#FDE68A] bg-[#FFFBEB] p-4 text-xs font-medium text-[#B45309]"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <div>
            <p className="font-bold">Tabel ai_feature_configs belum terpasang di database aktif.</p>
            <p className="mt-0.5">
              Saat ini nilai default statis sedang aktif. Jalankan{" "}
              <code className="rounded bg-white px-1.5 py-0.5 font-mono">pnpm db:migrate</code>{" "}
              (migrasi <code className="font-mono">0007_ai_control_center.sql</code>) untuk
              mengaktifkan perubahan tarif &amp; konfigurasi live.
            </p>
          </div>
        </div>
      ) : null}

      <div className="grid gap-5 lg:grid-cols-3">
        {initialConfigs.map((cfg) => (
          <SingleFeatureConfigCard
            key={cfg.featureKey}
            config={cfg}
            tableMissing={tableMissing}
            onSaved={onConfigUpdated}
          />
        ))}
      </div>
    </div>
  );
}
