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
  // Button + one dropdown header for everyone (staff included).
  assert.equal(shell.split("<ShellAvatar").length - 1, 2);
});

test("gateway: explanation without a creator role, no triple nav", () => {
  const hub = read("components/StudioHubClient.tsx");
  assert.ok(hub.includes("showGatewayExplanation"));
  // Copy gerbang singkat (bukan hubCreatorPathBody lama yang
  // menyebut peran kreator lain): penjelasan pribadi + hint
  // aktivasi tetap ada di gerbang.
  assert.ok(!hub.includes("hubCreatorPathBody"));
  // Karya mulai pribadi, bisa diterbitkan ke member (2026-12-28).
  assert.ok(hub.includes("karya mulai sebagai pribadi, lalu"));
  assert.ok(hub.includes("role.activateHint"));
  assert.ok(hub.includes("studioActivationHref(role.section)"));
  // Sidebar no longer duplicates role doors / Pekerjaan. AKSPEN
  // tanpa monetisasi: Tarik/penghasilan tidak ada sama sekali di
  // gerbang; Studio is a non-action current marker when open.
  assert.equal(hub.split("hubWithdraw").length - 1, 0);
  assert.ok(!hub.includes("payout.available"), "no withdrawable on gate");
  const sidebar = hub.slice(
    hub.indexOf("Desktop sidebar accordion"),
    hub.indexOf("{/* A: greeting */}"),
  );
  assert.ok(!sidebar.includes("activeRoles.map"), "no role doors in sidebar");
  assert.ok(!sidebar.includes("navMarketplace"), "no Pekerjaan in sidebar");
  assert.ok(sidebar.includes('aria-current="page"'));
  assert.ok(sidebar.includes("hubSidebarOpen ? ("), "open = marker, closed = expand");
  // Buku yang terbit / performa hanya untuk Penulis aktif.
  assert.ok(hub.includes("active: activeSections.writer"));
  assert.ok(hub.includes("if (activeSections.writer) {"), "published books gated on writer");
});

test("Pengaturan: no creator-profile forms for anyone (AKSPEN)", () => {
  const settings = read("components/PengaturanClient.tsx");
  // Staff edit banner/avatar like members: no staff gate.
  assert.ok(!settings.includes("isAdminRole(user.role)"));
  // Editor/Translator/Ilustrator/Voice Over profiles are gone:
  // member is Pembaca + Penulis only.
  assert.ok(!settings.includes('id="profil-kreator"'), "no Profil Kreator section");
  assert.ok(!settings.includes("RoleProfileSettings"), "no creator profile forms");
  assert.ok(!settings.includes("Profil Kreator"), "no creator profile label");
});

test("dead code gone, hero anchor real, pill leaves tab order", () => {
  assert.equal(
    existsSync(new URL("../components/StudioShell.tsx", import.meta.url)),
    false,
    "StudioShell.tsx deleted",
  );
  const coins = read("components/CoinsClient.tsx");
  assert.ok(coins.includes("export {};"), "CoinsClient stub kosong");
  assert.ok(read("app/acara/page.tsx").includes('redirect("/materi")'), "legacy event ke Materi");
  const hero = read("components/HeroCarousel.tsx");
  assert.ok(hero.includes('href: "/materi"'), "hero CTA materi nyata");
  assert.ok(!hero.includes("#terbit"), "anchor terbit novel hilang");
  const pill = read("components/StudioFloatingNav.tsx");
  assert.ok(pill.includes("inert={!visible}"), "hidden pill not tabbable");
  assert.ok(read("components/CreatorStudioFrame.tsx").includes("export {};"), "frame role creator stub");
});
