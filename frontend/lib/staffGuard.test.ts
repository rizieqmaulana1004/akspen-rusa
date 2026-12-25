// Unit tests for lib/staffGuard.ts — run: node --test lib/staffGuard.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  isGuestProtectedPath,
  isStaffOrdinaryPath,
  routeGuardAction,
} from "./staffGuard.ts";

test("staff are redirected from the whole ordinary surface", () => {
  for (const path of [
    "/",
    "/novel/jane-eyre",
    "/library",
    "/coins",
    "/coins/checkout/abc",
    "/acara",
    "/acara/123",
    "/komunitas",
    "/chat",
    "/jelajahi",
    "/studio",
    "/studio/editor",
    "/studio/write/x/1",
    "/marketplace",
    "/marketplace/jobs/123",
    "/contracts",
    "/contracts/123",
    "/users/123",
    "/lists/abc",
    "/pengaturan/klaim-plagiarisme",
  ]) {
    assert.equal(isStaffOrdinaryPath(path), true, path);
    assert.deepEqual(routeGuardAction("admin", path), {
      kind: "staff-redirect",
      to: "/admin?staff_redirect=1",
    });
    assert.equal(routeGuardAction("super_admin", path)?.kind, "staff-redirect");
  }
});

test("reader chapter keeps its honest staff card (no redirect)", () => {
  assert.equal(isStaffOrdinaryPath("/novel/jane-eyre/chapter/1"), false);
  assert.equal(routeGuardAction("admin", "/novel/jane-eyre/chapter/1"), null);
});

test("staff keep console, settings, help and auth routes", () => {
  for (const path of [
    "/admin",
    "/admin/users",
    "/pengaturan",
    "/panduan",
    "/panduan/studio",
    "/legal",
    "/offline",
    "/legal/terms",
    "/docs",
    "/login",
    "/register",
  ]) {
    assert.equal(routeGuardAction("admin", path), null, path);
  }
});

test("guests on protected routes redirect to login with next", () => {
  for (const path of [
    "/library",
    "/coins",
    "/acara/123",
    "/contracts",
    "/studio",
    "/studio/voice",
    "/pengaturan",
    "/marketplace/new",
    "/marketplace/jobs/123",
  ]) {
    assert.equal(isGuestProtectedPath(path), true, path);
    assert.deepEqual(routeGuardAction(null, path), {
      kind: "guest-redirect",
      to: `/login?next=${encodeURIComponent(path)}`,
    });
  }
  assert.deepEqual(routeGuardAction(undefined, "/coins", "?section=orders"), {
    kind: "guest-redirect",
    to: "/login?next=%2Fcoins%3Fsection%3Dorders",
  });
});

test("Event landing stays open; all of Studio redirects guests to login", () => {
  assert.equal(isGuestProtectedPath("/acara"), false);
  assert.equal(routeGuardAction(null, "/acara"), null);
  // Gateway included (audit 2026-12-24): one answer for /studio*.
  assert.equal(isGuestProtectedPath("/studio"), true);
  assert.deepEqual(routeGuardAction(null, "/studio"), {
    kind: "guest-redirect",
    to: "/login?next=%2Fstudio",
  });
});

test("public routes stay open to guests and ordinary users", () => {
  for (const path of [
    "/",
    "/novel/jane-eyre",
    "/novel/jane-eyre/chapter/1",
    "/marketplace",
    "/lists/abc",
    "/komunitas",
    "/users/123",
    "/panduan",
    "/login",
  ]) {
    assert.equal(routeGuardAction(null, path), null, `guest ${path}`);
  }
  for (const path of ["/", "/library", "/coins", "/studio", "/marketplace"]) {
    assert.equal(routeGuardAction("reader", path), null, `reader ${path}`);
    assert.equal(routeGuardAction("author", path), null, `author ${path}`);
  }
});
