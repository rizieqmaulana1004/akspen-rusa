// Anti-abuse client signals: fingerprint input is deterministic and
// coarse, the hash is SHA-256 hex, and the adblock bait check only
// fires when the bait is actually hidden.
// Run: node --test lib/deviceSignals.test.ts
import assert from "node:assert/strict";
import test from "node:test";
import {
  buildFingerprintInput,
  isBaitHidden,
  resolveDeviceId,
  sha256Hex,
} from "./deviceSignals.ts";

const SIGNALS = {
  platform: "Win32",
  language: "id-ID",
  timezone: "Asia/Jakarta",
  screen: "1920x1080",
  hardwareConcurrency: 8,
};

test("fingerprint input joins the stable signals deterministically", () => {
  assert.equal(
    buildFingerprintInput(SIGNALS),
    "Win32|id-ID|Asia/Jakarta|1920x1080|8",
  );
  assert.equal(buildFingerprintInput(SIGNALS), buildFingerprintInput({ ...SIGNALS }));
  assert.notEqual(
    buildFingerprintInput(SIGNALS),
    buildFingerprintInput({ ...SIGNALS, screen: "1366x768" }),
  );
});

test("sha256Hex returns a 64-char lowercase hex digest", async () => {
  const hash = await sha256Hex(buildFingerprintInput(SIGNALS));
  assert.match(hash ?? "", /^[a-f0-9]{64}$/);
  assert.equal(hash, await sha256Hex(buildFingerprintInput(SIGNALS)));
});

test("bait check: visible bait is not flagged, hidden bait is", () => {
  assert.equal(
    isBaitHidden({
      offsetHeight: 10,
      offsetWidth: 10,
      display: "block",
      visibility: "visible",
    }),
    false,
  );
  assert.equal(
    isBaitHidden({
      offsetHeight: 0,
      offsetWidth: 0,
      display: "none",
      visibility: "visible",
    }),
    true,
  );
  assert.equal(
    isBaitHidden({
      offsetHeight: 10,
      offsetWidth: 10,
      display: "block",
      visibility: "hidden",
    }),
    true,
  );
});

test("device id: domain cookie wins so root and studio share one id", () => {
  const cookie = "aaaaaaaa-1111-2222-3333-444444444444";
  const stored = "bbbbbbbb-1111-2222-3333-444444444444";
  assert.equal(resolveDeviceId(cookie, stored, () => "generated-id-0000"), cookie);
  // No cookie yet: the old per-origin localStorage id migrates.
  assert.equal(resolveDeviceId(null, stored, () => "generated-id-0000"), stored);
  // Garbage in both stores: generate fresh.
  assert.equal(
    resolveDeviceId("x", "y", () => "generated-id-0000"),
    "generated-id-0000",
  );
});
