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

test("reader without the writer role is sent to the gateway from Studio Penulis", () => {
  for (const path of [
    "/studio/writer",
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
  // Removed worker studios: the route itself 404s (page calls
  // notFound()); the gate must not redirect them to the gateway
  // or explain an activation path that no longer exists.
  for (const path of [
    "/studio/editor",
    "/studio/translator",
    "/studio/illustrator",
    "/studio/voice",
  ]) {
    assert.equal(studioRouteRequirement(path), null, path);
    assert.deepEqual(studioGateDecision(["reader"], path), { kind: "allow" }, path);
    assert.deepEqual(studioGateDecision(["editor"], path), { kind: "allow" }, path);
  }
});

test("inherited worker roles never count as a studio role", () => {
  // AKSPEN keeps only Studio Penulis: editor/translator/
  // illustrator/voice_over in the /me payload open nothing.
  assert.deepEqual(studioRolesOf(["reader", "editor"]), []);
  assert.deepEqual(
    studioRolesOf(["author", "editor", "translator", "illustrator", "voice_over"]),
    ["writer"],
  );
  assert.deepEqual(studioGateDecision(["reader", "editor"], "/studio/writer"), {
    kind: "redirect-gateway",
    role: "writer",
  });
  assert.equal(hasAnyStudioRole(["reader"]), false);
  assert.equal(hasAnyStudioRole(["reader", "illustrator"]), false);
  assert.equal(hasAnyStudioRole(["author"]), true);
});

test("author passes Studio Penulis surfaces", () => {
  const roles = ["author", "editor", "translator", "illustrator", "voice_over"];
  for (const path of [
    "/studio",
    "/studio/writer",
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
  // No contracted-editor guest room in AKSPEN: write is the
  // author's room only, worker roles bounce to the gateway.
  assert.equal(
    studioGateDecision(["reader", "editor"], "/studio/write/abc/2").kind,
    "redirect-gateway",
  );
  assert.deepEqual(studioGateDecision(["author"], "/studio/write/abc/2"), { kind: "allow" });
  assert.equal(studioGateDecision(["translator"], "/studio/write/abc/2").kind, "redirect-gateway");
  assert.equal(studioRouteRequirement("/jelajahi"), null);
});

test("only the writer role has an activation path", () => {
  assert.equal(studioActivationHref("writer"), "/studio/novels/new");
  // Removed worker roles: no Profil Kreator form to activate in.
  assert.equal(studioActivationHref("editor"), "/studio");
  assert.equal(studioActivationHref("voice"), "/studio");
  assert.equal(studioRoleFromActivateParam("editor"), null);
  assert.equal(studioRoleFromActivateParam("voice"), null);
  assert.equal(studioRoleFromActivateParam("voice_over"), null);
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
