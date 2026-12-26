"use client";

// Filter kategori satu kelompok (Rizieq, 2026-12-26): tanpa
// tombol Reset di permukaan kamus mana pun — melepas filter
// lewat pilihan "Semua" di popup atau pill x filter aktif.
// Implementasi sekarang numpang ToolFilterBar (komponen Filter
// popup bersama, audit 2026-12-27): satu tombol Filter
// (+badge) -> popup radio + Urutkan di popup yang sama ->
// Terapkan, pill aktif x. API lama dipertahankan buat
// pemanggil yang belum pindah; sort tidak lagi dropdown
// native terpisah.

import { ToolFilterBar } from "@/components/ToolFilter";

export function CategoryFilter({
  title,
  categories,
  value,
  onChange,
  countLabel,
  sortOptions,
  sortValue,
  onSortChange,
  filterLabel = "Kategori",
  allLabel = "Semua Kategori",
}: {
  /** Judul popup, mis. "Filter Kosakata Sastra". */
  title: string;
  categories: string[];
  value: string;
  onChange: (category: string) => void;
  /** Teks jumlah hasil di samping tombol, mis. "48 kata". */
  countLabel?: string;
  /** Urutan masuk popup yang sama sebagai radio "Urutkan". */
  sortOptions?: { value: string; label: string }[];
  sortValue?: string;
  onSortChange?: (sort: string) => void;
  filterLabel?: string;
  allLabel?: string;
}) {
  if (categories.length < 2 && !sortOptions?.length) return null;
  return (
    <ToolFilterBar
      title={title}
      groups={
        categories.length >= 2
          ? [{
              id: "kategori",
              label: filterLabel,
              options: categories.map((cat) => ({
                value: cat,
                label: cat,
              })),
              value,
              onChange,
              allLabel,
            }]
          : []
      }
      sort={
        sortOptions?.length && onSortChange
          ? {
              options: sortOptions,
              value: sortValue ?? sortOptions[0].value,
              onChange: onSortChange,
            }
          : undefined
      }
      countLabel={countLabel}
    />
  );
}
