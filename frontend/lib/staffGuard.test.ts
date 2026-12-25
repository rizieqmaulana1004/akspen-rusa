// Unit tests for lib/staffGuard.ts — run: node --test lib/staffGuard.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { isGuestProtectedPath, routeGuardAction } from "./staffGuard.ts";

test("staff pass the whole ordinary surface like members", () => {
  for (const path of [
    "/",
    "/novel/jane-eyre",
    "/novel/jane-eyre/chapter/1",
    "/library",
    "/acara",
    "/komunitas",
    "/chat",
    "/jelajahi",
    "/studio",
    "/studio/writer",
    "/users/123",
    "/lists/abc",
    "/pengaturan/klaim-plagiarisme",
    "/admin",
    "/admin/users",
    "/pengaturan",
    "/panduan",
    "/legal",
    "/login",
    "/register",
  ]) {
    assert.equal(routeGuardAction("admin", path), null, `admin ${path}`);
    assert.equal(
      routeGuardAction("super_admin", path),
      null,
      `super_admin ${path}`,
    );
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
