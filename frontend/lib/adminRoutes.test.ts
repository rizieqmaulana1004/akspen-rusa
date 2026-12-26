// Canonical admin routes + legacy ?section= redirects.
// Run: node --test lib/adminRoutes.test.ts
import assert from "node:assert/strict";
import test from "node:test";
import {
  ADMIN_SECTIONS,
  adminSectionHref,
  isAdminSection,
  legacyAdminRedirect,
} from "./adminRoutes.ts";

test("every section has a real /admin/<section> route except inbox", () => {
  for (const section of ADMIN_SECTIONS) {
    assert.equal(
      adminSectionHref(section),
      section === "dashboard" ? "/admin" : `/admin/${section}`,
    );
    assert.ok(isAdminSection(section));
  }
  assert.ok(!isAdminSection("overview"), "overview merged into inbox");
  assert.ok(!isAdminSection("operations"));
});

test("legacy dashboard ?section= redirects to the real route", () => {
  assert.equal(
    legacyAdminRedirect("/admin", "?section=anti-abuse"),
    "/admin/anti-abuse",
  );
  // Event/koin dihapus total: section lamanya ke panel aktif.
  assert.equal(legacyAdminRedirect("/admin", "?section=coin-events"), "/admin");
  assert.equal(legacyAdminRedirect("/admin", "?section=events"), "/admin");
  assert.equal(legacyAdminRedirect("/admin", "?section=users"), "/admin/users");
});

test("legacy operations ?section= redirects to the real route", () => {
  assert.equal(
    legacyAdminRedirect("/admin/operations", "?section=reports"),
    "/admin/reports",
  );
  assert.equal(
    legacyAdminRedirect("/admin/operations", "?section=audit"),
    "/admin/audit",
  );
  assert.equal(legacyAdminRedirect("/admin/operations", ""), "/admin");
});

test("overview merges into the inbox, params survive", () => {
  assert.equal(
    legacyAdminRedirect("/admin/operations", "?section=overview"),
    "/admin",
  );
  assert.equal(
    legacyAdminRedirect("/admin", "?section=overview&staff_redirect=1"),
    "/admin?staff_redirect=1",
  );
  assert.equal(
    legacyAdminRedirect("/admin", "?section=monitoring&x=1"),
    "/admin/monitoring?x=1",
  );
});

test("canonical and non-admin URLs are left alone", () => {
  assert.equal(legacyAdminRedirect("/admin", ""), null);
  assert.equal(legacyAdminRedirect("/admin", "?staff_redirect=1"), null);
  assert.equal(legacyAdminRedirect("/admin/users", "?section=reports"), null);
  assert.equal(legacyAdminRedirect("/", "?section=reports"), null);
  assert.equal(
    legacyAdminRedirect("/admin", "?section=bogus"),
    "/admin",
    "unknown legacy section lands on inbox",
  );
});
