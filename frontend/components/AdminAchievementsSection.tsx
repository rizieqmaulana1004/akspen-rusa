"use client";

// Admin: target + reward gelar pencapaian dinamis, flag/kuota
// buka bab via iklan Marathon. Simpan = PATCH /admin/achievements.
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { authFetch } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";

interface Definition {
  code: string;
  category: string;
  name_id: string;
  thresholds: number[];
  rewards: number[];
}

interface AdminAchievements {
  definitions: Definition[];
  ad_unlock_enabled: boolean;
  ad_unlock_quota_percent: number;
  ad_unlock_provider: string;
}

const inputClass =
  "mt-1 w-full rounded-xl border border-ink/15 bg-transparent px-3 py-2 text-sm text-ink dark:border-white/15 dark:text-white";

export function AdminAchievementsSection() {
  const { lang } = useI18n();
  const { user } = useAuth();
  const isOwner = user?.role === "super_admin";
  const [data, setData] = useState<AdminAchievements | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    try {
      setData(await authFetch<AdminAchievements>("/api/v1/admin/achievements"));
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error");
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!data) return;
    setSaving(true);
    setNotice("");
    setError("");
    try {
      const thresholds: Record<string, number[]> = {};
      const rewards: Record<string, number[]> = {};
      for (const d of data.definitions) {
        thresholds[d.code] = d.thresholds;
        rewards[d.code] = d.rewards;
      }
      setData(
        await authFetch<AdminAchievements>("/api/v1/admin/achievements", {
          method: "PATCH",
          body: JSON.stringify({
            thresholds,
            rewards,
            ad_unlock_enabled: data.ad_unlock_enabled,
            ad_unlock_quota_percent: data.ad_unlock_quota_percent,
            ad_unlock_provider: data.ad_unlock_provider,
          }),
        }),
      );
      setNotice(lang === "en" ? "Saved." : "Tersimpan.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error");
    } finally {
      setSaving(false);
    }
  }

  if (!data) {
    return error ? (
      <p role="alert" className="mt-6 text-sm text-danger">{error}</p>
    ) : null;
  }

  const setDef = (code: string, patch: Partial<Definition>) =>
    setData((prev) =>
      prev
        ? {
            ...prev,
            definitions: prev.definitions.map((d) =>
              d.code === code ? { ...d, ...patch } : d,
            ),
          }
        : prev,
    );

  return (
    <form onSubmit={onSubmit} className="mt-10 max-w-3xl">
      <h3 className="text-lg font-extrabold text-ink dark:text-white">
        {lang === "en" ? "Achievement titles" : "Gelar Pencapaian"}
      </h3>
      <p className="mt-1 text-sm text-ink/60 dark:text-white/60">
        {lang === "en"
          ? "Targets per tier (comma separated, ascending) and small coin rewards."
          : "Target per tingkat (pisah koma, naik) dan reward koin kecil."}
      </p>
      {notice && <p className="mt-3 text-sm font-semibold text-ice-deep dark:text-ice-bright">{notice}</p>}
      {error && <p role="alert" className="mt-3 text-sm text-danger">{error}</p>}
      <div className="mt-4 grid gap-4">
        {data.definitions.map((d) => (
          <fieldset key={d.code} className="rounded-2xl border border-ink/10 p-4 dark:border-white/10">
            <legend className="px-1 text-sm font-bold text-ink dark:text-white">
              {d.name_id} <span className="font-medium text-ink/50 dark:text-white/50">({d.category})</span>
            </legend>
            <label className="block text-xs font-semibold text-ink/60 dark:text-white/60">
              {lang === "en" ? "Targets" : "Target"}
              <input
                className={inputClass}
                disabled={!isOwner}
                value={d.thresholds.join(", ")}
                onChange={(e) =>
                  setDef(d.code, {
                    thresholds: e.target.value
                      .split(",")
                      .map((v) => Number(v.trim()) || 0),
                  })
                }
              />
            </label>
            <label className="mt-2 block text-xs font-semibold text-ink/60 dark:text-white/60">
              {lang === "en" ? "Coin rewards" : "Reward koin"}
              <input
                className={inputClass}
                disabled={!isOwner}
                value={d.rewards.join(", ")}
                onChange={(e) =>
                  setDef(d.code, {
                    rewards: e.target.value
                      .split(",")
                      .map((v) => Number(v.trim()) || 0),
                  })
                }
              />
            </label>
          </fieldset>
        ))}
      </div>
      <fieldset className="mt-4 rounded-2xl border border-ink/10 p-4 dark:border-white/10">
        <legend className="px-1 text-sm font-bold text-ink dark:text-white">
          Marathon Pro — {lang === "en" ? "ad unlock" : "buka via iklan"}
        </legend>
        <label className="flex min-h-[44px] items-center gap-2.5 text-sm font-semibold text-ink/85 dark:text-white/85">
          <input
            type="checkbox"
            className="h-4 w-4 accent-ice-deep"
            disabled={!isOwner}
            checked={data.ad_unlock_enabled}
            onChange={(e) => setData({ ...data, ad_unlock_enabled: e.target.checked })}
          />
          {lang === "en" ? "Enabled (needs a real ad provider)" : "Aktif (butuh provider iklan asli)"}
        </label>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block text-xs font-semibold text-ink/60 dark:text-white/60">
            {lang === "en" ? "Quota %" : "Kuota %"}
            <input
              type="number"
              min={0}
              max={100}
              className={inputClass}
              disabled={!isOwner}
              value={data.ad_unlock_quota_percent}
              onChange={(e) =>
                setData({ ...data, ad_unlock_quota_percent: Number(e.target.value) || 0 })
              }
            />
          </label>
          <label className="block text-xs font-semibold text-ink/60 dark:text-white/60">
            Provider
            <input
              className={inputClass}
              disabled={!isOwner}
              value={data.ad_unlock_provider}
              onChange={(e) => setData({ ...data, ad_unlock_provider: e.target.value })}
            />
          </label>
        </div>
      </fieldset>
      {isOwner && (
        <button
          type="submit"
          disabled={saving}
          className="mt-4 min-h-[44px] rounded-full bg-ice px-5 text-sm font-bold text-white disabled:opacity-60"
        >
          {saving ? "…" : lang === "en" ? "Save titles" : "Simpan Gelar"}
        </button>
      )}
    </form>
  );
}
