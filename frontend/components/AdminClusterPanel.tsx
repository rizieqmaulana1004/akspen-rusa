"use client";

// Klaster tuyul vs wifi bersama (000080): skor + alasan per
// klaster, tandai wifi bersama/aman (membatalkan auto-suspend),
// klaim campaign tertahan pending_review, banding suspend.
// IP sama saja bukan bukti nuyul; auto-suspend hanya perangkat
// sama + perilaku terkoordinasi, dan tercatat untuk ditinjau.

import { useCallback, useEffect, useState } from "react";
import {
  adminAbuseClusters,
  adminDecideAppeal,
  adminDecidePendingClaim,
  adminReviewCluster,
  type AbuseCluster,
  type PendingClaim,
  type SuspensionAppeal,
} from "@/lib/adminConsoleApi";
import { useI18n } from "@/lib/i18n";

export function AdminClusterPanel() {
  const { lang } = useI18n();
  const id = lang === "id";
  const [clusters, setClusters] = useState<AbuseCluster[]>([]);
  const [pending, setPending] = useState<PendingClaim[]>([]);
  const [appeals, setAppeals] = useState<SuspensionAppeal[]>([]);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);

  const load = useCallback(async () => {
    try {
      const data = await adminAbuseClusters();
      setClusters(data.clusters);
      setPending(data.pendingClaims);
      setAppeals(data.appeals);
    } catch {
      setError(id ? "Klaster gagal dimuat." : "Failed to load clusters.");
    } finally {
      setLoaded(true);
    }
  }, [id]);

  useEffect(() => {
    void load();
  }, [load]);

  async function act(key: string, fn: () => Promise<void>) {
    if (note.trim().length < 3) {
      setError(
        id
          ? "Isi catatan/alasan keputusan dulu (minimal 3 karakter)."
          : "Enter a decision note/reason first (at least 3 characters).",
      );
      return;
    }
    setBusy(key);
    setError(null);
    try {
      await fn();
      setNote("");
      await load();
    } catch {
      setError(id ? "Keputusan gagal disimpan." : "Failed to save decision.");
    } finally {
      setBusy(null);
    }
  }

  if (!loaded) return null;
  if (clusters.length === 0 && pending.length === 0 && appeals.length === 0) {
    return null;
  }

  const tierLabel = (tier: string) =>
    tier === "auto_suspend"
      ? id
        ? "Sangat tinggi — auto-suspend"
        : "Very high — auto-suspended"
      : tier === "review"
        ? id
          ? "Sedang — klaim ditahan review"
          : "Medium — claims held for review"
        : id
          ? "Rendah — wifi bersama/keluarga"
          : "Low — shared wifi/family";

  return (
    <div className="mt-8 border-t border-ink/10 pt-6 dark:border-white/10">
      <h3 className="aks-h3">
        {id ? "Klaster Akun Tuyul vs Wifi Bersama" : "Alt-Account Clusters vs Shared Wifi"}
      </h3>
      <p className="aks-meta mt-1 max-w-2xl">
        {id
          ? "IP sama saja bukan bukti nuyul. Skor tinggi hanya bila perangkat sama + perilaku terkoordinasi; wifi bersama beda perangkat tidak kena auto-suspend."
          : "A shared IP alone is not proof of alt accounts. High scores need the same device plus coordinated behavior; shared wifi on different devices is never auto-suspended."}
      </p>
      <label className="mt-4 block max-w-xl">
        <span className="aks-label">
          {id ? "Catatan/alasan keputusan" : "Decision note/reason"}
        </span>
        <input
          value={note}
          onChange={(e) => setNote(e.target.value)}
          className="aks-input w-full"
          placeholder={
            id
              ? "mis. wifi kos bersama, perangkat berbeda-beda"
              : "e.g. shared dorm wifi, different devices"
          }
        />
      </label>
      {error && (
        <p className="mt-2 text-sm font-semibold text-danger dark:text-danger-bright">
          {error}
        </p>
      )}

      <ul className="mt-4 space-y-4">
        {clusters.map((c) => (
          <li
            key={c.clusterKey}
            className="rounded-2xl border border-ink/10 p-4 dark:border-white/10"
          >
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-bold tabular-nums">
                {id ? "Skor" : "Score"} {c.riskScore}
              </span>
              <span className="aks-meta font-semibold">{tierLabel(c.tier)}</span>
              <span className="aks-meta">
                {c.kind === "device_id"
                  ? id
                    ? "Perangkat sama"
                    : "Same device"
                  : id
                    ? "IP sama"
                    : "Same IP"}
              </span>
              {c.reviewVerdict && (
                <span className="aks-meta font-semibold text-ice-deep dark:text-ice-bright">
                  {c.reviewVerdict === "shared_wifi"
                    ? id
                      ? "Ditandai wifi bersama"
                      : "Marked shared wifi"
                    : id
                      ? "Ditandai aman"
                      : "Marked safe"}
                </span>
              )}
            </div>
            {c.reasons.length > 0 && (
              <p className="aks-meta mt-1">{c.reasons.join(" · ")}</p>
            )}
            <ul className="mt-2 space-y-1 text-sm">
              {c.accounts.map((a) => (
                <li key={a.id} className="flex flex-wrap gap-x-2">
                  <span className="font-semibold">{`${a.displayName} `}</span>
                  <span className="aks-meta">{a.email}</span>
                  {a.autoSuspended && (
                    <span className="font-semibold text-danger dark:text-danger-bright">
                      {id ? "auto-suspend" : "auto-suspended"}
                    </span>
                  )}
                  {a.earnedFrozen && (
                    <span className="aks-meta font-semibold">
                      {id ? "earned dibekukan" : "earned frozen"}
                    </span>
                  )}
                </li>
              ))}
            </ul>
            {!c.reviewVerdict && (
              <div className="mt-3 flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={busy !== null}
                  onClick={() =>
                    void act(c.clusterKey, () =>
                      adminReviewCluster(c.clusterKey, "shared_wifi", note.trim()),
                    )
                  }
                  className="aks-btn-ghost aks-btn-sm border border-ink/10 dark:border-white/10"
                >
                  {id ? "Tandai wifi bersama" : "Mark shared wifi"}
                </button>
                <button
                  type="button"
                  disabled={busy !== null}
                  onClick={() =>
                    void act(c.clusterKey, () =>
                      adminReviewCluster(c.clusterKey, "safe", note.trim()),
                    )
                  }
                  className="aks-btn-ghost aks-btn-sm border border-ink/10 dark:border-white/10"
                >
                  {id ? "Tandai aman / batalkan suspend" : "Mark safe / cancel suspension"}
                </button>
              </div>
            )}
          </li>
        ))}
      </ul>

      {pending.length > 0 && (
        <>
          <h4 className="aks-h3 mt-6">
            {id ? "Klaim Ditahan Review" : "Claims Held for Review"}
          </h4>
          <ul className="mt-2 space-y-2">
            {pending.map((p) => (
              <li
                key={p.id}
                className="flex flex-wrap items-center gap-2 rounded-2xl border border-ink/10 p-3 dark:border-white/10"
              >
                <span className="font-semibold">{`${p.displayName} `}</span>
                <span className="aks-meta">
                  {`${p.eventTitle} · ${p.rewardCoins} ${id ? "koin" : "coins"}`}
                </span>
                <span className="ml-auto flex gap-2">
                  <button
                    type="button"
                    disabled={busy !== null}
                    onClick={() =>
                      void act(p.id, () =>
                        adminDecidePendingClaim(p.id, "release", note.trim()),
                      )
                    }
                    className="aks-btn-primary aks-btn-sm"
                  >
                    {id ? "Lepaskan" : "Release"}
                  </button>
                  <button
                    type="button"
                    disabled={busy !== null}
                    onClick={() =>
                      void act(p.id, () =>
                        adminDecidePendingClaim(p.id, "reject", note.trim()),
                      )
                    }
                    className="aks-btn-ghost aks-btn-sm border border-ink/10 dark:border-white/10"
                  >
                    {id ? "Tolak" : "Reject"}
                  </button>
                </span>
              </li>
            ))}
          </ul>
        </>
      )}

      {appeals.length > 0 && (
        <>
          <h4 className="aks-h3 mt-6">
            {id ? "Banding Suspend" : "Suspension Appeals"}
          </h4>
          <ul className="mt-2 space-y-2">
            {appeals.map((a) => (
              <li
                key={a.id}
                className="rounded-2xl border border-ink/10 p-3 dark:border-white/10"
              >
                <p className="font-semibold">
                  {`${a.displayName} `}
                  <span className="aks-meta font-normal">{a.email}</span>
                </p>
                <p className="mt-1 text-sm">{a.message}</p>
                <div className="mt-2 flex gap-2">
                  <button
                    type="button"
                    disabled={busy !== null}
                    onClick={() =>
                      void act(a.id, () =>
                        adminDecideAppeal(a.id, "accept", note.trim()),
                      )
                    }
                    className="aks-btn-primary aks-btn-sm"
                  >
                    {id ? "Terima — buka suspend" : "Accept — lift suspension"}
                  </button>
                  <button
                    type="button"
                    disabled={busy !== null}
                    onClick={() =>
                      void act(a.id, () =>
                        adminDecideAppeal(a.id, "reject", note.trim()),
                      )
                    }
                    className="aks-btn-ghost aks-btn-sm border border-ink/10 dark:border-white/10"
                  >
                    {id ? "Tolak" : "Reject"}
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
