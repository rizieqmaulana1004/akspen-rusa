// Global-shell audit fixes (2026-12-24): Studio role gate wiring,
// staff Pengaturan, avatar, dead code, pill keyboard, hero anchor.
// Run: node --test lib/globalShellAudit.test.ts
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";

const read = (path: string) =>
  readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("AppShell enforces the Studio role gate with fresh /me roles", () => {
  const shell = read("components/AppShell.tsx");
  assert.ok(shell.includes("studioGateDecision(gateRoles, internalPathname)"));
  assert.ok(shell.includes("fetchMe()"), "gate waits for fresh roles");
  assert.ok(
    shell.includes("creatorHrefForHost(`/studio?gate=${studioGate.role}`)"),
    "wrong role lands on the gateway with an explanation",
  );
  assert.ok(shell.includes("studioGatePending"), "no dashboard flash while checking");
});

test("shell shows the uploaded avatar, initial only as fallback", () => {
  const shell = read("components/AppShell.tsx");
  assert.ok(shell.includes("function ShellAvatar"));
  assert.ok(shell.includes("resolveCoverUrl(avatarUrl)"));
  // Button + both dropdown variants.
  assert.equal(shell.split("<ShellAvatar").length - 1, 3);
});

test("gateway: explanation without a creator role, no triple nav", () => {
  const hub = read("components/StudioHubClient.tsx");
  assert.ok(hub.includes("showGatewayExplanation"));
  assert.ok(hub.includes("hubCreatorPathBody"));
  assert.ok(hub.includes("studioActivationHref(role.section)"));
  // Sidebar no longer duplicates role doors / Pekerjaan / Tarik:
  // Tarik appears once (earnings card), sidebar keeps Kontrak +
  // Penghasilan, Studio is a non-action current marker when open.
  assert.equal(hub.split("hubWithdraw").length - 1, 1);
  const sidebar = hub.slice(
    hub.indexOf("Desktop sidebar accordion"),
    hub.indexOf("{/* A: greeting */}"),
  );
  assert.ok(!sidebar.includes("activeRoles.map"), "no role doors in sidebar");
  assert.ok(!sidebar.includes("navMarketplace"), "no Pekerjaan in sidebar");
  assert.ok(sidebar.includes('aria-current="page"'));
  assert.ok(sidebar.includes("hubSidebarOpen ? ("), "open = marker, closed = expand");
  // First-work card only for an actual writer.
  assert.ok(hub.includes("activeSections.writer ? ("));
});

test("Pengaturan: staff see no creator forms or avatar/banner", () => {
  const settings = read("components/PengaturanClient.tsx");
  assert.ok(settings.includes("isAdminRole(user.role)"));
  assert.ok(
    settings.includes('{!isAdminRole(user.role) && (\n      <Section\n        id="profil-kreator"'),
  );
  const roles = read("components/RoleProfileSettings.tsx");
  assert.ok(!roles.includes("EditorPortfolioSettings"), "localStorage duplicate gone");
  assert.ok(!roles.includes("localStorage."), "one server source of truth");
  assert.ok(roles.includes("studioRoleFromActivateParam"));
  assert.ok(roles.includes("visible.includes(\"editor\")"), "only owned/activating forms");
  const worker = read("components/WorkerProfileForm.tsx");
  assert.ok(worker.includes("!existed && !hasContent"), "empty save does not activate");
  assert.ok(!worker.includes("Profil Publik"), "no duplicate profile heading");
});

test("dead code gone, hero anchor real, pill leaves tab order", () => {
  assert.equal(
    existsSync(new URL("../components/StudioShell.tsx", import.meta.url)),
    false,
    "StudioShell.tsx deleted",
  );
  const coins = read("components/CoinsClient.tsx");
  assert.ok(!coins.includes("isEvents"), "events variant deleted");
  assert.ok(coins.includes("LEGACY_EVENT_SECTIONS"), "legacy links still redirect");
  const hero = read("components/HeroCarousel.tsx");
  assert.ok(hero.includes('"/panduan/studio#terbit"'));
  assert.ok(!hero.includes('"/panduan#terbit"'));
  const pill = read("components/StudioFloatingNav.tsx");
  assert.ok(pill.includes("inert={!visible}"), "hidden pill not tabbable");
  const frame = read("components/CreatorStudioFrame.tsx");
  assert.ok(!frame.includes("-mr-2"), "chevron not pushed out of the frame");
});
