"use client";

// Jalan pintas dari simpan lokal perangkat ini di halaman
// offline: materi yang pernah dibuka + tools favorit. Cuma
// judul/slug yang disimpan lokal, bukan isi materi; tautannya
// baru bisa dibuka sesudah koneksi balik.

import { useEffect, useState } from "react";
import { loadMateriHistory, type MateriHistoryEntry } from "@/lib/pwaLocal";
import { loadToolFavorites } from "@/lib/toolShell";

export function OfflineLocalList() {
  const [materi, setMateri] = useState<MateriHistoryEntry[]>([]);
  const [favorites, setFavorites] = useState<string[]>([]);

  useEffect(() => {
    setMateri(loadMateriHistory().slice(0, 5));
    setFavorites(loadToolFavorites().slice(0, 6));
  }, []);

  if (materi.length === 0 && favorites.length === 0) return null;
  return (
    <div className="mt-7 grid gap-5 text-left">
      {materi.length > 0 ? (
        <section aria-labelledby="offline-materi-terakhir">
          <h2
            id="offline-materi-terakhir"
            className="text-sm font-bold text-ink dark:text-white"
          >
            Materi terakhir dibuka
          </h2>
          <ul className="mt-2 grid gap-1.5">
            {materi.map((item) => (
              <li key={item.slug}>
                <a
                  href={`/materi/${item.slug}/baca`}
                  className="aks-link text-sm font-semibold"
                >
                  {item.title}
                </a>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {favorites.length > 0 ? (
        <section aria-labelledby="offline-tools-favorit">
          <h2
            id="offline-tools-favorit"
            className="text-sm font-bold text-ink dark:text-white"
          >
            Tools favorit
          </h2>
          <ul className="mt-2 flex flex-wrap gap-1.5">
            {favorites.map((slug) => (
              <li key={slug}>
                <a
                  href={`/tools/${slug}`}
                  className="inline-flex min-h-9 items-center rounded-full border border-ink/15 px-3 text-[13px] font-semibold text-ink dark:border-white/20 dark:text-white"
                >
                  {slug.replace(/-/g, " ")}
                </a>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      <p className="text-[13px] leading-5 text-ink/60 dark:text-white/60">
        Draft, flashcard, dan favoritmu tersimpan di perangkat ini dan
        tersinkron otomatis sesudah koneksi balik.
      </p>
    </div>
  );
}
