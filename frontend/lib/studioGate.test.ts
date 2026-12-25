// Unit tests for lib/studioGate.ts — run: node --test lib/studioGate.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  hasAnyStudioRole,
  studioActivationHref,
  studioGateDecision,
  studioRoleFromActivateParam,
  studioRolesOf,
  studioGateCacheFresh,
  studioRouteRequirement,
} from "./studioGate.ts";

test("reader without creator roles is sent to the gateway from every role studio", () => {
  for (const path of [
    "/studio/writer",
    "/studio/editor",
    "/studio/translator",
    "/studio/illustrator",
    "/studio/voice",
    "/studio/novels",
    "/studio/novels/some-slug",
    "/studio/write/some-slug/1",
  ]) {
    assert.equal(studioGateDecision(["reader"], path).kind, "redirect-gateway", path);
    assert.equal(studioGateDecision([], path).kind, "redirect-gateway", path);
    assert.equal(studioGateDecision(undefined, path).kind, "redirect-gateway", path);
  }
  // The gateway itself stays reachable: it renders the explanation.
  assert.deepEqual(studioGateDecision(["reader"], "/studio"), { kind: "allow" });
  // Creating the first novel is the writer activation path.
  assert.deepEqual(studioGateDecision(["reader"], "/studio/novels/new"), { kind: "allow" });
  // Outside Studio the gate never interferes.
  assert.deepEqual(studioGateDecision(["reader"], "/"), { kind: "allow" });
  assert.deepEqual(studioGateDecision(["reader"], "/marketplace"), { kind: "allow" });
});

test("roles are taken as-is: another creator role does not make a writer", () => {
  // Editor without works: roles say reader+editor, no author.
  assert.deepEqual(studioRolesOf(["reader", "editor"]), ["editor"]);
  assert.deepEqual(studioGateDecision(["reader", "editor"], "/studio/editor"), { kind: "allow" });
  assert.deepEqual(studioGateDecision(["reader", "editor"], "/studio/writer"), {
    kind: "redirect-gateway",
    role: "writer",
  });
  assert.deepEqual(studioGateDecision(["reader", "voice_over"], "/studio/voice"), { kind: "allow" });
  assert.equal(hasAnyStudioRole(["reader"]), false);
  assert.equal(hasAnyStudioRole(["reader", "illustrator"]), true);
});

test("multi-role accounts pass every studio they hold", () => {
  const roles = ["author", "editor", "translator", "illustrator", "voice_over"];
  for (const path of [
    "/studio",
    "/studio/writer",
    "/studio/editor",
    "/studio/translator",
    "/studio/illustrator",
    "/studio/voice",
    "/studio/novels",
    "/studio/write/x/new",
  ]) {
    assert.deepEqual(studioGateDecision(roles, path), { kind: "allow" }, path);
  }
});

test("route requirements map each studio area", () => {
  assert.equal(studioRouteRequirement("/studio"), "hub");
  assert.equal(studioRouteRequirement("/studio/writer"), "writer");
  assert.equal(studioRouteRequirement("/studio/novels/new"), null);
  assert.equal(studioRouteRequirement("/studio/novels/abc"), "writer");
  assert.equal(studioRouteRequirement("/studio/write/abc/2/preview"), "write");
  // Ruang tamu editor hidup di path write yang sama: editor kontrak
  // boleh masuk, peran lain tetap ke gerbang.
  assert.deepEqual(studioGateDecision(["reader", "editor"], "/studio/write/abc/2"), { kind: "allow" });
  assert.deepEqual(studioGateDecision(["author"], "/studio/write/abc/2"), { kind: "allow" });
  assert.equal(studioGateDecision(["translator"], "/studio/write/abc/2").kind, "redirect-gateway");
  assert.equal(studioRouteRequirement("/jelajahi"), null);
});

test("activation hrefs point at activation, not the gated dashboard", () => {
  assert.equal(studioActivationHref("writer"), "/studio/novels/new");
  assert.equal(
    studioActivationHref("editor"),
    "/pengaturan?activate=editor#profil-kreator",
  );
  assert.equal(
    studioActivationHref("voice"),
    "/pengaturan?activate=voice_over#profil-kreator",
  );
  assert.equal(studioRoleFromActivateParam("editor"), "editor");
  assert.equal(studioRoleFromActivateParam("voice"), "voice");
  assert.equal(studioRoleFromActivateParam("voice_over"), "voice");
  assert.equal(studioRoleFromActivateParam("author"), null);
  assert.equal(studioRoleFromActivateParam(null), null);
});

test("fresh creator (creator, no role yet) onboards via gateway + first novel", () => {
  // Derived "creator" is not Penulis: writer studio bounces to
  // the gateway, creating the first novel stays open.
  assert.equal(studioGateDecision(["creator"], "/studio/writer").kind, "redirect-gateway");
  assert.deepEqual(studioGateDecision(["creator"], "/studio"), { kind: "allow" });
  assert.deepEqual(studioGateDecision(["creator"], "/studio/novels/new"), { kind: "allow" });
  assert.deepEqual(studioRolesOf(["creator"]), []);
});

test("gate /me cache is per-account and short-lived", () => {
  const entry = { userId: "u1", roles: ["editor"], fetchedAt: 1_000 };
  assert.equal(studioGateCacheFresh(entry, "u1", 1_000), true);
  assert.equal(studioGateCacheFresh(entry, "u1", 15_999), true);
  assert.equal(studioGateCacheFresh(entry, "u1", 16_000), false);
  assert.equal(studioGateCacheFresh(entry, "u2", 1_000), false);
  assert.equal(studioGateCacheFresh(null, "u1", 1_000), false);
});
