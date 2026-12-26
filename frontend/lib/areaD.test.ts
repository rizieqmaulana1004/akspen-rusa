// Area D (audit ulang global/backend sisa, 2026-12-24): pin the
// code-level fixes that cannot be eyeballed here — derived
// creator role, gate cache, staff guard holes, stale fanshub
// hrefs, negative chart, VO card safe padding, queue caps,
// settings anchor, gallery chips, Editor done column, 44px
// targets, tab scroll reset, flat gate earnings card.
// Run: node --test lib/areaD.test.ts
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

const root = new URL("..", import.meta.url).pathname;
const read = (rel: string) => readFileSync(join(root, rel), "utf8");

test("derived creator role reaches the client; admin users lama 404", () => {
  const api = read("lib/api.ts");
  assert.ok(api.includes("storedRole: toRole(api.stored_role ?? api.role)"));
  assert.ok(read("app/admin/users/page.tsx").includes("notFound()"));
  // Edit akun panel aktif memakai peran AKSPEN tersimpan.
  const bank = read("components/AdminBankData.tsx");
  assert.ok(bank.includes("peranAkspen"), "peran AKSPEN di panel member");
});

test("gate /me is cached + deduped, deny refetches", () => {
  const shell = read("components/AppShell.tsx");
  assert.ok(shell.includes("studioGateCacheFresh(cached, gateUserId"));
  assert.ok(shell.includes("gateInFlightRef"), "in-flight dedupe");
  assert.ok(
    shell.includes('studioGateDecision(cached!.roles, internalPathname).kind === "allow"'),
    "only a granting cache decides without /me",
  );
});

test("fanshub is gone from Pesan and dead panel deleted", () => {
  assert.equal(existsSync(join(root, "components/FanshubPanel.tsx")), false);
  const chat = read("components/ChatClient.tsx");
  assert.ok(!chat.includes("FanshubPanel"));
  assert.ok(!read("lib/authorQueue.ts").includes('href: "/studio/writer?section=queue'));
});

test("VO mati: ruang rekaman stub, studio voice 404", () => {
  assert.ok(read("components/VoiceRecordingRoom.tsx").includes("export {};"));
  assert.ok(read("app/studio/voice/page.tsx").includes("notFound()"));
});

test("antrean ilustrator/VO mati: klien stub", () => {
  for (const file of [
    "components/StudioIllustratorClient.tsx",
    "components/StudioVoiceClient.tsx",
  ]) {
    assert.ok(read(file).includes("export {};"), `${file} stub`);
  }
});

test("settings anchor has one scroll offset, retried instant scroll", () => {
  const globals = read("app/globals.css");
  assert.ok(!/\[id\] \{\s*scroll-margin-top/.test(globals), "no double offset");
  const settings = read("components/PengaturanClient.tsx");
  assert.ok(!settings.includes('className="scroll-mt-24 border-t'));
  assert.ok(settings.includes("[80, 450, 1100]"), "re-anchor after layout settles");
});

test("galeri role mati: StudioRolePanels stub", () => {
  assert.ok(read("components/StudioRolePanels.tsx").includes("export {};"));
});

test("antrean editor mati: EditorQueue stub, studio editor 404", () => {
  assert.ok(read("components/EditorQueue.tsx").includes("export {};"));
  assert.ok(read("app/studio/editor/page.tsx").includes("notFound()"));
});

test("no 40px touch targets remain in components", () => {
  for (const file of [
    "components/AppShell.tsx",
    "components/NotificationBell.tsx",
    "components/StudioRolePanels.tsx",
    "components/PengaturanClient.tsx",
  ]) {
    assert.ok(!read(file).includes("min-h-[40px]"), file);
  }
  assert.ok(!read("app/globals.css").includes("min-h-[40px]"));
});

test("studio tab switch resets scroll; gate has no earnings/coin card", () => {
  const nav = read("components/StudioFloatingNav.tsx");
  assert.ok(nav.includes('window.scrollTo({ top: 0, behavior: "auto" })'));
  const hub = read("components/StudioHubClient.tsx");
  assert.ok(!hub.includes("bg-[#1b425f]"), "no navy card");
  assert.ok(hub.includes("bg-ice-soft"), "flat ice light");
  // AKSPEN tanpa monetisasi: gerbang Studio tidak lagi membawa
  // kartu penghasilan/Tarik/saldo koin (dulu formatSignedCoins).
  assert.ok(!hub.includes("formatSignedCoins"), "no signed coin label");
  assert.ok(!hub.includes("hubWithdraw"), "no Tarik on the gate");
  assert.ok(!hub.includes("payout.available"), "no withdrawable balance");
  assert.ok(!hub.includes("/coins?section=payout"), "no payout door");
});
