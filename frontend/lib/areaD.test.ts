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

test("derived creator role reaches the client; admin select edits stored role", () => {
  const api = read("lib/api.ts");
  assert.ok(api.includes('| "creator"'), "Role includes creator");
  assert.ok(api.includes("storedRole: toRole(api.stored_role ?? api.role)"));
  const page = read("app/admin/users/page.tsx");
  assert.ok(page.includes("value={target.storedRole}"), "select = stored role");
  assert.ok(!page.includes("value={target.role}"), "derived role is display-only");
  assert.ok(read("components/AdminUi.tsx").includes('case "creator":'));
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

test("VO selected-text card has safe padding for Kirim buttons", () => {
  const room = read("components/VoiceRecordingRoom.tsx");
  assert.ok(room.includes('className="h-[19rem] lg:h-64"'), "spacer under fixed card");
  assert.ok(room.includes("h-11 w-11 shrink-0"), "close target 44px");
});

test("illustrator/VO queues dedupe latest work and cap with see-all", () => {
  for (const file of [
    "components/StudioIllustratorClient.tsx",
    "components/StudioVoiceClient.tsx",
  ]) {
    const src = read(file);
    assert.ok(src.includes("queueRest"), `${file}: latest excluded`);
    assert.ok(src.includes("queueExpanded"), `${file}: see-all toggle`);
    assert.ok(src.includes("slice(0, 5)"), `${file}: home cap`);
    assert.ok(src.includes("slice(0, 8)"), `${file}: full queue cap`);
  }
});

test("settings anchor has one scroll offset, retried instant scroll", () => {
  const globals = read("app/globals.css");
  assert.ok(!/\[id\] \{\s*scroll-margin-top/.test(globals), "no double offset");
  const settings = read("components/PengaturanClient.tsx");
  assert.ok(!settings.includes('className="scroll-mt-24 border-t'));
  assert.ok(settings.includes("[80, 450, 1100]"), "re-anchor after layout settles");
});

test("gallery chips form one tidy row on small phones", () => {
  const panels = read("components/StudioRolePanels.tsx");
  assert.ok(panels.includes("grid grid-cols-4 gap-1.5 sm:flex"));
  assert.ok(panels.includes("grid grid-cols-3 gap-1.5 sm:flex"));
  assert.ok(!panels.includes("visOf(item.visibility).hint}</p>"), "no repeated hint per item");
});

test("editor done column fits its 44px button", () => {
  const queue = read("components/EditorQueue.tsx");
  assert.ok(queue.includes('w-[72px]'), "column widened");
  assert.ok(!queue.includes("[&_td:last-child]:pr-5"), "no padding eating the button");
  assert.ok(queue.includes("h-11 w-11"), "button stays 44px");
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
