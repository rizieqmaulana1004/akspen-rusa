"use client";

// Jumlah kata isi materi untuk kartu daftar: endpoint daftar
// publik tidak membawa body, jadi durasi kartu sebelumnya jatuh
// ke teks durasi admin dan bisa beda jauh dari durasi detail/
// baca yang dihitung dari isi. Hook ini mengambil detail materi
// sekali per slug (cache modul, dibagi semua kartu) hanya saat
// kartu mendekati layar, lalu durasi dihitung dari isi yang
// sama persis dengan halaman detail/baca. Bila backend kelak
// mengirim word_count di daftar, kartu memakainya langsung
// tanpa ambil detail.

import { useEffect, useRef, useState } from "react";
import { fetchAkspenMaterial } from "@/lib/akspen";
import { materiBodyWordCount } from "@/lib/akspenMateri";

const cache = new Map<string, Promise<number>>();

function wordCountFor(slug: string): Promise<number> {
  let pending = cache.get(slug);
  if (!pending) {
    pending = fetchAkspenMaterial(slug)
      .then((m) => materiBodyWordCount(m.body))
      .catch(() => 0);
    cache.set(slug, pending);
  }
  return pending;
}

/**
 * Kata isi materi; 0 selama belum termuat (pemanggil jatuh ke
 * teks durasi admin). Pasang ref hasil hook ke elemen kartu
 * supaya ambil detail hanya saat kartu hampir terlihat.
 */
export function useMateriWordCount(
  slug: string,
  knownWords?: number | null,
): { words: number; ref: React.RefObject<HTMLElement | null> } {
  const [words, setWords] = useState(knownWords ?? 0);
  const ref = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (knownWords && knownWords > 0) {
      setWords(knownWords);
      return;
    }
    let alive = true;
    const load = () => {
      void wordCountFor(slug).then((count) => {
        if (alive && count > 0) setWords(count);
      });
    };
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") {
      load();
      return () => {
        alive = false;
      };
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          observer.disconnect();
          load();
        }
      },
      { rootMargin: "400px" },
    );
    observer.observe(el);
    return () => {
      alive = false;
      observer.disconnect();
    };
  }, [slug, knownWords]);

  return { words, ref };
}
