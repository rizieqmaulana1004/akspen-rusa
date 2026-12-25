// Unit tests for lib/mobileNav.ts — run: node --test lib/mobileNav.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { isReaderChapterPath, shouldShowMobileBottomNav } from "./mobileNav.ts";

test("main destinations show the bottom nav for ordinary accounts", () => {
  for (const path of ["/", "/komunitas", "/acara", "/marketplace", "/novel/slug", "/library", "/coins"]) {
    assert.equal(shouldShowMobileBottomNav(path, false), true, path);
  }
});

test("staff never get the ordinary bottom nav (console-only)", () => {
  for (const path of ["/", "/komunitas", "/admin", "/pengaturan"]) {
    assert.equal(shouldShowMobileBottomNav(path, true), false, path);
  }
});

test("admin routes hide it even before the session resolves", () => {
  assert.equal(shouldShowMobileBottomNav("/admin", false), false);
  assert.equal(shouldShowMobileBottomNav("/admin/users", false), false);
});

test("reader chapters keep their own sticky bar, no double bar", () => {
  assert.equal(shouldShowMobileBottomNav("/novel/abc/chapter/3", false), false);
  assert.equal(isReaderChapterPath("/novel/abc/chapter/3"), true);
  assert.equal(isReaderChapterPath("/novel/abc"), false);
  assert.equal(isReaderChapterPath("/novel/abc/chapter"), false);
});

test("whole Studio area hides the reader bottom nav (gateway included)", () => {
  for (const path of [
    "/studio",
    "/studio/novels",
    "/studio/novels/new",
    "/studio/writer",
    "/studio/editor",
    "/studio/translator",
    "/studio/illustrator",
    "/studio/voice",
  ]) {
    assert.equal(shouldShowMobileBottomNav(path, false), false, path);
  }
});

test("chat and auth screens stay focused without the bar", () => {
  assert.equal(shouldShowMobileBottomNav("/chat", false), false);
  assert.equal(shouldShowMobileBottomNav("/login", false), false);
  assert.equal(shouldShowMobileBottomNav("/register", false), false);
  assert.equal(shouldShowMobileBottomNav(null, false), false);
  assert.equal(shouldShowMobileBottomNav(undefined, false), false);
});

test("phone nav: bottom bar only, no hamburger/sidebar, full logo, sink/rise, keyboard-safe", () => {
  // Maulana, 2026-12-17: bottom bar fixed as THE phone nav;
  // sidebar/hamburger removed so the full logo fits; bar sinks
  // on scroll down, rises on scroll up or bottom-edge swipe, and
  // never rides up with the keyboard.
  const shell = readFileSync(
    new URL("../components/AppShell.tsx", import.meta.url),
    "utf8",
  );
  assert.ok(!shell.includes("toggleSidebar"), "no hamburger toggle");
  assert.ok(!shell.includes("aks-drawer-panel"), "no sidebar drawer");
  assert.ok(
    shell.includes('<LogoWordmark className="text-[13px] sm:text-[16px] lg:text-[20px]"'),
    "full AKSPEN RUSA wordmark on phones, shrunk so profile fits",
  );
  assert.ok(shell.includes("delta > 8) setVisible(false)"), "sinks on scroll down");
  assert.ok(shell.includes("delta < -8) setVisible(true)"), "rises on scroll up");
  assert.ok(
    shell.includes("touch.clientY > window.innerHeight - 56"),
    "bottom-edge swipe shows the bar",
  );
  assert.ok(
    shell.includes("window.visualViewport"),
    "keyboard offset tracked so the bar stays pinned",
  );
});
