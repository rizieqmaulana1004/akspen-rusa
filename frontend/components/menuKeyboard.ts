"use client";

// Keyboard menu bersama (menu profil, notifikasi, menu Studio
// Materi): panah/Home/End/PageUp/PageDown pindah antar item
// [data-menu-item], Escape menutup + fokus balik ke tombol
// pemicu, Tab menutup menu lalu fokus lanjut ke elemen
// berikutnya/sebelumnya di luar menu (pola APG menu button).
// Logika indeks murni di lib/menuNav.ts (teruji unit).

import type { KeyboardEvent as ReactKeyboardEvent } from "react";
import { isMenuNavKey, nextMenuIndex } from "@/lib/menuNav";

const ITEM_SELECTOR = "[data-menu-item]:not([disabled])";
const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

function visible(el: HTMLElement): boolean {
  return el.getClientRects().length > 0;
}

export function menuItems(root: HTMLElement | null): HTMLElement[] {
  if (!root) return [];
  return Array.from(root.querySelectorAll<HTMLElement>(ITEM_SELECTOR)).filter(
    visible,
  );
}

export function focusMenuItem(
  root: HTMLElement | null,
  where: "first" | "last",
): boolean {
  const items = menuItems(root);
  const target = where === "first" ? items[0] : items[items.length - 1];
  if (!target) return false;
  target.focus({ preventScroll: true });
  return true;
}

/** Fokus ke elemen focusable berikutnya/sebelumnya setelah
 *  pemicu, di luar panel menu. Balik ke pemicu bila tidak ada. */
function focusOutside(
  trigger: HTMLElement | null,
  root: HTMLElement | null,
  backwards: boolean,
) {
  if (!trigger) return;
  const all = Array.from(
    document.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR),
  ).filter((el) => visible(el) && !(root?.contains(el) ?? false));
  const at = all.indexOf(trigger);
  const next = backwards ? all[at - 1] : all[at + 1];
  (next ?? trigger).focus({ preventScroll: true });
}

export function handleMenuKeyDown(
  e: ReactKeyboardEvent<HTMLElement>,
  root: HTMLElement | null,
  opts: { onClose: () => void; trigger: HTMLElement | null },
): void {
  if (e.key === "Escape") {
    if (!e.nativeEvent.isTrusted) return;
    e.preventDefault();
    e.stopPropagation();
    opts.onClose();
    opts.trigger?.focus({ preventScroll: true });
    return;
  }
  if (e.key === "Tab") {
    // Menu bukan modal: Tab keluar dari menu (dan menutupnya),
    // bukan terjebak berputar di dalam panel.
    e.preventDefault();
    opts.onClose();
    focusOutside(opts.trigger, root, e.shiftKey);
    return;
  }
  if (!isMenuNavKey(e.key)) return;
  const items = menuItems(root);
  if (items.length === 0) return;
  e.preventDefault();
  const current = items.indexOf(document.activeElement as HTMLElement);
  const next =
    current < 0
      ? e.key === "ArrowUp" || e.key === "End" || e.key === "PageUp"
        ? items.length - 1
        : 0
      : nextMenuIndex(current, e.key, items.length);
  items[next]?.focus({ preventScroll: true });
}
