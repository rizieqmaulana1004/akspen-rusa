"use client";

// Global dismiss for lightweight dropdowns built on <details>:
// any <details data-dropdown> closes when the user taps/clicks
// outside it or presses Escape (Maulana, 2026-12-15 — "pokoknya
// kalo kek gini tuh harus otomatis ketutup kalo klik di luar card").
// State-driven dropdowns/dialogs (AppShell menus, notification bell,
// search, ModalShell, quick view, filter) already handle this
// themselves; this covers the native-details menus that cannot.
// Inline disclosure <details> without data-dropdown (accordions)
// are left alone.
//
// JANGAN sintesis Escape dari pointerdown di sini. Versi lama
// menembak KeyboardEvent Escape sintetis tiap tap di luar
// [role=menu]/.aks-dropdown/.aks-popover/pemicu aria — padahal
// popup card (role=dialog), sidebar/drawer, dan dropdown tanpa
// role menu semuanya mendengarkan Escape buat menutup. Akibatnya
// tap DI DALAM popup/sidebar menutupnya di pointerdown, lalu
// click sesudahnya membuka lagi / item-nya hilang: semua
// permukaan kedip-kedip ilang-ilangan di HP (Rizieq,
// 2026-12-26). Auto-hide klik-luar adalah tanggung jawab tiap
// permukaan state (handler pointerdown/mousedown dengan ref
// pemicu+panel, atau tombol backdrop), bukan event palsu global.

import { useEffect } from "react";

export function DropdownDismiss() {
  useEffect(() => {
    function onPointerDown(e: PointerEvent) {
      const target = e.target as HTMLElement | null;
      document
        .querySelectorAll<HTMLDetailsElement>("details[data-dropdown][open]")
        .forEach((details) => {
          if (!target || !details.contains(target)) {
            details.removeAttribute("open");
          }
        });
    }
    function onKeyDown(e: KeyboardEvent) {
      if (e.key !== "Escape" || !e.isTrusted) return;
      document
        .querySelectorAll<HTMLDetailsElement>("details[data-dropdown][open]")
        .forEach((details) => details.removeAttribute("open"));
    }
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, []);
  return null;
}
