"use client";

// Muat satu materi dinamis dari API untuk detail + reader
// (tanpa status, langsung terbit). Slug tak dikenal / API gagal
// jadi keadaan error yang jujur, bukan halaman kosong.

import { useEffect, useMemo, useState } from "react";
import {
  fetchAkspenMaterial,
  type AkspenMaterial,
} from "@/lib/akspen";
import {
  parseMateriArticle,
  type MateriBlock,
} from "@/lib/akspenMateri";

export interface AkspenMaterialState {
  materi: AkspenMaterial | null;
  blocks: MateriBlock[];
  loading: boolean;
  error: string;
  reload: () => void;
}

export function useAkspenMaterial(slug: string): AkspenMaterialState {
  const [materi, setMateri] = useState<AkspenMaterial | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError("");
    fetchAkspenMaterial(slug)
      .then((data) => {
        if (alive) setMateri(data);
      })
      .catch(() => {
        if (alive) {
          setError(
            "Materi ini belum bisa dibuka. Mungkin sudah dihapus, atau koneksi ke server sedang bermasalah.",
          );
        }
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [slug, reloadKey]);

  const blocks = useMemo(
    () => parseMateriArticle(materi?.body),
    [materi?.body],
  );

  return { materi, blocks, loading, error, reload: () => setReloadKey((k) => k + 1) };
}
