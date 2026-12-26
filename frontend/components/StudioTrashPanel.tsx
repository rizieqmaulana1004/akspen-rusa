"use client";

// Sampah Studio Sastra: bab yang dihapus penulis bisa
// dipulihkan sebagai draf pribadi atau dihapus permanen.
// Snapshot dibuat server saat bab dihapus (000123).

import { useCallback, useEffect, useState } from "react";
import { authFetch } from "@/lib/api";
import { useConfirm } from "@/components/ConfirmDialog";

interface TrashItem {
  id: string;
  novel_slug: string;
  novel_title: string;
  chapter_number: number;
  title: string;
  preview: string;
  deleted_at: string;
}

export function StudioTrashPanel() {
  const confirm = useConfirm();
  const [items, setItems] = useState<TrashItem[] | null>(null);
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);

  const reload = useCallback(async () => {
    try {
      const data = await authFetch<{ items: TrashItem[] }>(
        "/api/v1/author/studio-trash");
      setItems(data.items ?? []);
    } catch {
      setItems([]);
    }
  }, []);

  useEffect(() => { void reload(); }, [reload]);

  async function restore(item: TrashItem) {
    if (busy) return;
    setBusy(true);
    try {
      const data = await authFetch<{ chapter_number: number }>(
        `/api/v1/author/studio-trash/${item.id}/restore`,
        { method: "POST" });
      setNotice(
        `“${item.title}” dipulihkan sebagai draf Bab ${data.chapter_number} di ${item.novel_title}.`);
      await reload();
    } catch {
      setNotice("Bab belum bisa dipulihkan. Coba lagi.");
    } finally {
      setBusy(false);
    }
  }

  async function remove(item: TrashItem) {
    if (busy || !await confirm(
      `Hapus permanen “${item.title}”? Tidak bisa dipulihkan lagi.`,
      { title: "Hapus Permanen?", destructive: true,
        confirmLabel: "Hapus Permanen" })) return;
    setBusy(true);
    try {
      await authFetch(`/api/v1/author/studio-trash/${item.id}`,
        { method: "DELETE" });
      await reload();
    } finally {
      setBusy(false);
    }
  }

  if (!items || items.length === 0) return null;
  return (
    <section aria-labelledby="studio-trash-title" className="mt-8">
      <h2 id="studio-trash-title" className="text-base font-bold">
        Sampah Studio
      </h2>
      <p className="mt-1 text-sm text-ink/60 dark:text-white/60">
        Bab yang kamu hapus. Pulihkan jadi draf pribadi, atau
        hapus permanen.
      </p>
      {notice ? (
        <p role="status" className="mt-2 text-sm font-semibold">
          {notice}
        </p>
      ) : null}
      <ul className="mt-3 grid gap-2">
        {items.map((item) => (
          <li key={item.id}
            className="aks-card flex flex-wrap items-center gap-3 p-3">
            <span className="min-w-0 flex-1">
              <span className="block truncate font-bold">
                {item.title || "Tanpa judul"}
              </span>
              <span className="block truncate text-[13px] text-ink/55 dark:text-white/55">
                {`${item.novel_title} · Bab ${item.chapter_number} · ${item.preview}`}
              </span>
            </span>
            <button type="button" disabled={busy}
              onClick={() => void restore(item)}
              className="aks-btn-secondary aks-btn-sm">
              Pulihkan
            </button>
            <button type="button" disabled={busy}
              onClick={() => void remove(item)}
              className="aks-btn-secondary aks-btn-sm">
              Hapus Permanen
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
