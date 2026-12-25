"use client";

// Popup card hasil kamus (Rizieq 2026-12-26): hasil cek kata
// tampil sebagai popup card biar halaman tetap rapih, daftar
// kata tetap di halaman. Pola sama buat KBBI, Tesaurus, Kamus
// Istilah, dan Kosakata Sastra.

import type { ReactNode } from "react";
import { ModalShell } from "@/components/ModalShell";

export function DictionaryPopup({
  eyebrow,
  title,
  onClose,
  children,
}: {
  eyebrow: string;
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  return (
    <ModalShell
      label={`${eyebrow}: ${title}`}
      onClose={onClose}
      closeOnBack
      frosted
      aboveFloatingNav
      panelClassName="max-w-lg"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-ice-deep dark:text-ice-bright">
            {eyebrow}
          </p>
          <h3 className="mt-1 break-words font-reader text-[26px] font-bold leading-tight text-ink dark:text-white">
            {title}
          </h3>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Tutup"
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-ink/[0.06] text-lg font-bold text-ink/70 transition hover:bg-ink/[0.1] dark:bg-white/[0.08] dark:text-white/70 dark:hover:bg-white/[0.14]"
        >
          ×
        </button>
      </div>
      <div className="mt-3">{children}</div>
      <button type="button" onClick={onClose} className="aks-btn-secondary mt-5 w-full">
        Tutup
      </button>
    </ModalShell>
  );
}
