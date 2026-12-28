// Full motion system (Rizieq, 2026-12-20: full animasi halus ala
// iPhone di seluruh web). Locks the shared pieces so a later edit
// cannot quietly drop the spring, the sliding tab indicator, the
// accordion/toast/sheet animations, or the reduced-motion guard.
// Run: node --test lib/motionSystem.test.ts

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const root = join(import.meta.dirname, "..");
const read = (p: string) => readFileSync(join(root, p), "utf8");
const css = read("app/globals.css");

test("motion tokens: one iOS spring + one ease-out", () => {
  assert.ok(css.includes("--aks-spring: cubic-bezier(0.32, 0.72, 0, 1)"));
  assert.ok(css.includes("--aks-ease-out: cubic-bezier(0.22, 1, 0.36, 1)"));
});

test("menus, sheets, toasts, accordion, stagger all animate", () => {
  for (const cls of [
    ".aks-menu-out",
    ".aks-sheet-in",
    ".aks-slide-left-in",
    ".aks-slide-right-in",
    ".aks-toast",
    ".aks-toast-centered",
    ".aks-slide-indicator",
    ".aks-accordion[data-open]",
    ".aks-panel-in",
    ".aks-progress-fill",
    ".aks-modal-out",
  ]) {
    assert.ok(css.includes(cls), `missing ${cls}`);
  }
  // Role-based coverage: menus without an aks-* class still pop.
  assert.ok(css.includes('[role="menu"]:not(.aks-dropdown)'));
  assert.ok(css.includes("details[open] > *:not(summary)"));
  // Stagger cascades on mount, not only inside scroll Reveal.
  assert.ok(css.includes(".aks-stagger > * {"));
  // Press feedback uses independent scale so translate utilities
  // (centred toasts, sink/rise bars) never jump.
  assert.ok(css.includes("scale: 0.97"));
});

test("reduced motion stills the whole system", () => {
  const block = css.slice(css.indexOf("@media (prefers-reduced-motion: reduce)"));
  for (const cls of [
    ".aks-sheet-in",
    ".aks-toast-centered",
    ".aks-slide-indicator",
    ".aks-menu-out",
    ".aks-modal-out",
    ".aks-stagger > *",
    '[role="menu"] > *',
  ]) {
    assert.ok(block.includes(cls), `reduced-motion missing ${cls}`);
  }
  assert.ok(block.includes("animation: none"));
  assert.ok(block.includes("transition: none"));
});

test("sliding indicator hook measures and springs", () => {
  const hook = read("components/SlidingIndicator.ts");
  assert.ok(hook.includes("useSlidingIndicator"));
  assert.ok(hook.includes("offsetLeft"));
  assert.ok(hook.includes("ResizeObserver"));
  // First paint places without flying in from the corner.
  assert.ok(hook.includes('transition: ready ? undefined : "none"'));
});

test("shared tabs use the sliding indicator; coins tabs mati", () => {
  const tabs = read("components/MarketplaceUi.tsx");
  assert.ok(tabs.includes("useSlidingIndicator"));
  assert.ok(tabs.includes("aks-slide-indicator"));
  assert.ok(read("components/CoinsClient.tsx").includes("export {};"));
});

test("primitives: drawer direction, popover exit, accordion", () => {
  const ui = read("components/UiPrimitives.tsx");
  assert.ok(ui.includes("aks-sheet-in"));
  assert.ok(ui.includes("aks-slide-left-in"));
  assert.ok(ui.includes("aks-slide-right-in"));
  assert.ok(ui.includes("aks-menu-out"));
  assert.ok(ui.includes("export function AccordionPanel"));
  assert.ok(ui.includes("inert={!open}"));
});

test("confirm dialog animates out before resolving", () => {
  const confirm = read("components/ConfirmDialog.tsx");
  assert.ok(confirm.includes("closing={closing}"));
  const shell = read("components/ModalShell.tsx");
  assert.ok(shell.includes("aks-modal-out"));
});

test("accordion surfaces use AccordionPanel", () => {
  assert.ok(read("components/LegalPage.tsx").includes("<AccordionPanel"));
  assert.ok(read("components/StudioUi.tsx").includes("<AccordionPanel"));
});

test("previously unanimated surfaces got their classes", () => {
  assert.ok(read("components/ChatClient.tsx").includes("aks-dropdown absolute right-0 top-full"));
  // Report sekarang dialog ModalShell (animasi modal bersama).
  assert.ok(read("components/ReportButton.tsx").includes("<ModalShell"));
  assert.ok(read("components/AdminUi.tsx").includes("aks-sheet-in absolute inset-x-0 bottom-0"));
  // Toast tengah tetap hidup di editor konflik; reader AKSPEN
  // tidak lagi punya toast aksi koin (unlock/gift dicabut).
  assert.ok(read("components/ConflictGraphEditor.tsx").includes("aks-toast-centered"));
  assert.ok(!read("components/ReaderClient.tsx").includes("aks-toast"));
  assert.ok(read("components/NovelCard.tsx").includes("aks-novel-card"));
  assert.ok(read("components/CommunityClient.tsx").includes("aks-stagger space-y-4"));
  assert.ok(read("components/LibraryClient.tsx").includes("aks-stagger grid"));
});

test("profile menu surface is 90% + blur, no darker variant", () => {
  // Rizieq, 2026-12-28: menu profil opacity 90% sama kayak
  // modal/dropdown lain (sebelumnya 70%). Varian darker /95
  // dicabut total.
  const shell = read("components/AppShell.tsx");
  assert.ok(!shell.includes("aks-dropdown-darker"));
  assert.ok(!shell.includes("bg-white/95 dark:border-white/15 dark:bg-graphite/95"));
  assert.ok(shell.includes("<AnchoredPanel"));
  const panel = read("components/AnchoredPanel.tsx");
  assert.ok(panel.includes("border-ink/10 bg-white/90"));
  assert.ok(panel.includes("dark:border-white/10 dark:bg-graphite-surface/90"));
  assert.ok(panel.includes("createPortal"));
  assert.ok(shell.includes("bg-ice-calmHover/70"));
  // Aturan pusat mengunci semua permukaan popup bersama di 90%,
  // blur 64px + wash (audit 2026-12-27: 20px masih tembus bentuk).
  assert.ok(css.includes("background-color: rgb(255 255 255 / 0.9) !important"));
  assert.ok(css.includes("background-color: rgb(24 28 36 / 0.9) !important"));
  assert.ok(css.includes("backdrop-filter: blur(64px) saturate(1.6) brightness(1.12) !important"));
  assert.ok(css.includes("backdrop-filter: blur(64px) saturate(1.3) brightness(0.58) !important"));
});
