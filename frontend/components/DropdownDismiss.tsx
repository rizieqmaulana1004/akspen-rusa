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
      // Semua dropdown state: klik di luar menu + tombol pemicu
      // = auto hide (Escape yang sama kayak tombol tutup).
      if (target && !target.closest('[role="menu"], .aks-dropdown, .aks-popover, [aria-haspopup="menu"], [aria-expanded="true"]')) {
        document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      }
    }
    function onKeyDown(e: KeyboardEvent) {
      if (e.key !== "Escape") return;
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
