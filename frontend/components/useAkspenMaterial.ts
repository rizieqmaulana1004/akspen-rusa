"use client";

// Muat satu materi dinamis dari API untuk detail + reader.
// Status "hold" tetap kembali (metadata saja, body kosong dari
// server); slug tak dikenal / API gagal jadi keadaan error yang
// jujur, bukan halaman kosong.

import { useEffect, useMemo, useState } from "react";
import {
  fetchAkspenMaterial,
  type AkspenMaterial,
} from "@/lib/akspen";
import {
  splitMateriSections,
  type MateriSection,
} from "@/lib/akspenMateri";

export interface AkspenMaterialState {
  materi: AkspenMaterial | null;
  sections: MateriSection[];
  loading: boolean;
  error: string;
}

export function useAkspenMaterial(slug: string): AkspenMaterialState {
  const [materi, setMateri] = useState<AkspenMaterial | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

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
            "Materi ini belum bisa dibuka. Mungkin belum terbit, atau koneksi ke server sedang bermasalah.",
          );
        }
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [slug]);

  const sections = useMemo(
    () => splitMateriSections(materi?.body),
    [materi?.body],
  );

  return { materi, sections, loading, error };
}
