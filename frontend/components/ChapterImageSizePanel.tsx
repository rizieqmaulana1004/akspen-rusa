"use client";

// Panel ukuran gambar bersama: dipakai editor bab novel
// (WriteEditorClient) dan editor Studio Materi
// (StudioMateriClient) supaya tampilannya konsisten persis —
// slider manual 10-100% lebar teks + angka persen + preset
// shortcut Kecil 40 / Sedang 65 / Besar 85 / Penuh 100 +
// Hapus Gambar + Selesai. Posisi panel (fixed di atas toolbar
// masing-masing editor) ditentukan pemanggil lewat className;
// isi dan gayanya satu komponen ini saja, jangan diduplikasi.

import type { CSSProperties } from "react";
import {
  CHAPTER_IMAGE_SIZE_MAX,
  CHAPTER_IMAGE_SIZE_MIN,
  CHAPTER_IMAGE_SIZE_PRESETS,
} from "@/lib/chapterImage";

export function ChapterImageSizePanel({
  sizePercent,
  lang = "id",
  onChange,
  onDelete,
  onDone,
  className = "",
  style,
}: {
  sizePercent: number;
  lang?: "id" | "en";
  onChange: (percent: number) => void;
  onDelete: () => void;
  onDone: () => void;
  className?: string;
  style?: CSSProperties;
}) {
  return (
    <div
      role="group"
      aria-label={lang === "id" ? "Ukuran gambar" : "Image size"}
      style={style}
      className={`aks-popover aks-menu-panel rounded-[20px] border border-ice-deep/15 bg-white p-3 shadow-lift backdrop-blur transition-transform duration-150 dark:border-white/10 dark:bg-graphite-surface ${className}`}
    >
      <div className="flex items-center gap-3">
        <span className="shrink-0 text-sm font-bold text-ink dark:text-white">
          {lang === "id" ? "Ukuran gambar" : "Image size"}
        </span>
        <span className="flex-1" />
        <span className="shrink-0 rounded-full bg-ice-soft px-2.5 py-1 text-[13px] font-extrabold tabular-nums text-ice-deep dark:bg-ice/15 dark:text-ice-bright">
          {sizePercent}%
        </span>
      </div>
      <input
        type="range"
        min={CHAPTER_IMAGE_SIZE_MIN}
        max={CHAPTER_IMAGE_SIZE_MAX}
        step={1}
        value={sizePercent}
        aria-label={
          lang === "id"
            ? "Ukuran gambar, persen lebar teks"
            : "Image size, percent of text width"
        }
        onChange={(e) => onChange(Number(e.target.value))}
        className="mt-3 min-h-[44px] w-full accent-[#0a2a5e] dark:accent-[#a9c6f2]"
      />
      <div className="flex flex-wrap gap-1.5">
        {CHAPTER_IMAGE_SIZE_PRESETS.map((preset) => (
          <button
            key={preset.label}
            type="button"
            aria-pressed={sizePercent === preset.percent}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => onChange(preset.percent)}
            className={`min-h-[44px] flex-1 rounded-full border px-2 text-[13px] font-bold transition active:scale-95 ${
              sizePercent === preset.percent
                ? "border-ice-deep bg-ice-soft text-ice-deep dark:border-ice-bright dark:bg-ice/15 dark:text-ice-bright"
                : "border-ice-deep/20 text-ink/70 dark:border-white/15 dark:text-white/70"
            }`}
          >
            {lang === "id"
              ? preset.label
              : preset.label === "Kecil"
                ? "Small"
                : preset.label === "Sedang"
                  ? "Medium"
                  : preset.label === "Besar"
                    ? "Large"
                    : "Full"}
          </button>
        ))}
      </div>
      <div className="mt-2 flex gap-1.5">
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={onDelete}
          className="min-h-[44px] flex-1 rounded-full px-3 text-[13px] font-bold text-danger transition hover:bg-danger-soft active:scale-95 dark:text-danger-bright dark:hover:bg-danger/15"
        >
          {lang === "id" ? "Hapus Gambar" : "Delete Image"}
        </button>
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={onDone}
          className="aks-btn-primary min-h-[44px] flex-1 shadow-lift"
        >
          {lang === "id" ? "Selesai" : "Done"}
        </button>
      </div>
    </div>
  );
}
