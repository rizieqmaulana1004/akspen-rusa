// Admin console consolidation (audit UI konsistensi 2026-12-16):
// one nav (desktop collapse 240<->64, phone bottom bar + labelled
// sheet, no icon rail, no duplicate drawer menu), real routes
// /admin/<section>, dashboard = work inbox, one canonical
// monitoring queue, list-detail/form-sheet, evidence-first
// anti-abuse, users features visible on phones, staff member
// surface + AdminGuard preserved.
// Run: node --test lib/adminConsoleNav.test.ts
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

const root = new URL("..", import.meta.url).pathname;
const read = (rel: string) => readFileSync(join(root, rel), "utf8");

test("one nav: desktop collapse, phone bottom bar + sheet, no rail", () => {
  const ui = read("components/AdminUi.tsx");
  assert.ok(ui.includes('"w-12 overflow-hidden px-1.5"'), "tight icon-only column, no spill over footer");
  assert.ok(ui.includes("ADMIN_GROUP_ICONS"), "icon-only category accordion icons");
  assert.ok(ui.includes("!min-h-7 h-7"), "28px icon rows fit one screen");
  assert.ok(ui.includes('"w-60 overflow-y-auto'), "expanded column");
  assert.ok(ui.includes("AdminNavGroups"), "category accordion");
  assert.ok(ui.includes("setOpenGroup(open ? null : group.key)"), "one group open");
  assert.ok(!ui.includes('t["admx.navCollapse"]'), "no close-arrow toggle at all");
  assert.ok(ui.includes('document.addEventListener("pointerdown"'), "outside click collapses sidebar");
  assert.ok(ui.includes("onExpandGroup"), "category icon reopens sidebar");
  assert.ok(ui.includes("novelovia-admin-nav-collapsed"), "collapse persisted");
  assert.ok(ui.includes("grid grid-cols-4"), "phone bottom bar of 4");
  assert.ok(ui.includes("max-h-[85dvh]"), "labelled bottom sheet");
  assert.ok(ui.includes("safe-area-inset-bottom"), "bottom bar safe area");
  const shell = read("components/AppShell.tsx");
  assert.ok(!shell.includes("AdminIconRail"), "rail removed");
  assert.ok(!shell.includes("w-[52px]"), "no 52px rail reservation");
  assert.ok(!shell.includes("adminNavGroups"), "no duplicate drawer menu");
  assert.ok(!shell.includes("isStaff"), "no staff-only shell branch");
});

test("panel aktif hanya /admin; section lama 404/redirect", () => {
  const page = read("app/admin/page.tsx");
  assert.ok(page.includes("AdminBankData"), "panel AKSPEN di /admin");
  assert.ok(page.includes("AdminGuard"), "/admin ter-guard staff");
  for (const route of [
    "app/admin/[section]/page.tsx",
    "app/admin/users/page.tsx",
    "app/admin/hero/page.tsx",
    "app/admin/moderation/page.tsx",
    "app/admin/plagiarism/page.tsx",
  ]) {
    assert.ok(read(route).includes("notFound()"), `${route} 404`);
  }
  assert.ok(
    read("app/admin/operations/page.tsx").includes('redirect("/admin")'),
    "bookmark operations lama ke panel aktif",
  );
});

test("dashboard is a work inbox, overview merged, no link grid", () => {
  const dash = read("components/AdminDashboardClient.tsx");
  assert.ok(dash.includes("inboxQueueTitle"), "waiting queue first");
  assert.ok(dash.includes('variant="inbox"'), "monitoring top items");
  assert.ok(dash.includes("overviewCounters"), "overview counters merged");
  assert.ok(!dash.includes("linksTitle"), "shortcut link grid removed");
  assert.ok(dash.includes('section === "monitoring"'), "monitoring route");
});

test("one canonical monitoring queue", () => {
  const mon = read("components/AdminMonitoringSection.tsx");
  assert.ok(mon.includes('variant = "full"'));
  assert.ok(mon.includes('href="/admin/monitoring"'), "inbox links canonical");
  const ops = read("components/AdminOperationsClient.tsx");
  assert.ok(!ops.includes("adminListAbuseFlags"), "duplicate flag list gone");
  assert.ok(ops.includes('href="/admin/monitoring"'));
  const plag = read("components/PlagiarismAdminSection.tsx");
  assert.ok(!plag.includes("monitorTrend"), "duplicate trend gone");
  assert.ok(plag.includes('href="/admin/monitoring"'));
  const ui = read("components/AdminUi.tsx");
  assert.ok(ui.includes('item("monitoring"'), "monitoring in nav");
  assert.ok(!ui.includes('item("overview"'), "overview nav merged");
});

test("list-detail / form sheet / sticky toolbar pattern", () => {
  const ui = read("components/AdminUi.tsx");
  assert.ok(ui.includes("export function AdminSheet"));
  assert.ok(ui.includes("export function AdminToolbar"));
  assert.ok(ui.includes("sticky top-[72px]"), "toolbar sticky below floating pill");
  // Panel aktif memakai sheet untuk edit/tambah + edit akun.
  const bank = read("components/AdminBankData.tsx");
  assert.ok(bank.includes("<AdminSheet"), "form sheet panel aktif");
  assert.ok(bank.includes('title="Edit Akun"'), "edit akun di sheet");
  const dash = read("components/AdminDashboardClient.tsx");
  assert.ok(dash.includes("AdminSheet") && dash.includes("AdminToolbar"));
});

test("evidence-first anti-abuse; users lama 404", () => {
  const dyn = read("components/AdminDynamicSections.tsx");
  const anti = dyn.slice(dyn.indexOf("export function AntiAbuseSection"));
  assert.ok(
    anti.indexOf("AbuseFlagExplain") < anti.indexOf("abuseBan"),
    "evidence before ban",
  );
  assert.ok(anti.includes("onReviewed"), "reviewed action preserved");
  assert.ok(read("app/admin/users/page.tsx").includes("notFound()"));
});

test("staff are members; /admin stays staff-only", () => {
  const shell = read("components/AppShell.tsx");
  // Menu Admin hanya di menu profil staff, bukan nav utama.
  assert.ok(shell.includes("isAdminRole(user.role)"), "admin entry gate");
  assert.ok(shell.includes('href="/admin"'), "admin menu entry");
  assert.ok(!shell.includes("staff-redirect"), "no staff redirect");
  assert.ok(!shell.includes("staffNotice"), "no staff redirect banner");
  const ui = read("components/AdminUi.tsx");
  assert.ok(ui.includes("AdminGuard"), "console guard");
  assert.ok(ui.includes("isOwner"), "owner-only nav entries");
});
