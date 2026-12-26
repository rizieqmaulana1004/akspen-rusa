"use client";

// Tinjau saran revisi AI sebagai diff per potongan: penulis
// menerima/menolak tiap hunk, hasil akhir hanya memuat yang
// diterima. Teks asli tidak pernah diubah tanpa pilihan ini.

import { useMemo, useState } from "react";
import { applyDiffHunks, diffLines } from "@/lib/textDiff";

export function AiDiffReview({
  original, suggestion, onApply,
}: {
  original: string;
  suggestion: string;
  onApply: (result: string) => void;
}) {
  const hunks = useMemo(
    () => diffLines(original, suggestion), [original, suggestion]);
  const [accepted, setAccepted] = useState<Set<number>>(new Set());

  if (hunks.length === 0) {
    return (
      <p role="status" className="text-sm font-semibold">
        Saran AI sama persis dengan teks aslimu, tidak ada perubahan.
      </p>
    );
  }
  function toggle(id: number) {
    setAccepted((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }
  return (
    <div className="grid gap-3">
      <p className="text-sm text-ink/65 dark:text-white/65">
        {`${hunks.length} potongan perubahan. Terima yang kamu setujui, tolak sisanya. Teks aslimu tidak berubah sampai kamu menekan Terapkan.`}
      </p>
      {hunks.map((hunk) => (
        <div key={hunk.id} className="aks-card p-3">
          {hunk.before.length > 0 ? (
            <pre className="whitespace-pre-wrap rounded-xl bg-danger/10 p-2 text-sm leading-6">
              {hunk.before.join("\n")}
            </pre>
          ) : null}
          {hunk.after.length > 0 ? (
            <pre className="mt-2 whitespace-pre-wrap rounded-xl bg-ice-soft p-2 text-sm leading-6 dark:bg-ice/15">
              {hunk.after.join("\n")}
            </pre>
          ) : null}
          <div className="mt-2 flex gap-2">
            <button type="button" aria-pressed={accepted.has(hunk.id)}
              onClick={() => toggle(hunk.id)}
              className={accepted.has(hunk.id)
                ? "aks-btn-primary aks-btn-sm"
                : "aks-btn-secondary aks-btn-sm"}>
              {accepted.has(hunk.id) ? "Diterima ✓" : "Terima"}
            </button>
            <button type="button" aria-pressed={!accepted.has(hunk.id)}
              onClick={() => setAccepted((prev) => {
                const next = new Set(prev);
                next.delete(hunk.id);
                return next;
              })}
              className="aks-btn-secondary aks-btn-sm">
              Tolak
            </button>
          </div>
        </div>
      ))}
      <button type="button" className="aks-btn-primary"
        onClick={() => onApply(applyDiffHunks(original, hunks, accepted))}>
        {`Terapkan ${accepted.size} dari ${hunks.length} Perubahan`}
      </button>
    </div>
  );
}
