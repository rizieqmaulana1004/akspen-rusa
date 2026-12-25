import { test } from "node:test";
import assert from "node:assert/strict";
import { profileHref } from "./profileHref.ts";

test("profileHref uses /@username", () => {
  assert.equal(profileHref("raka_baca", "u1"), "/@raka_baca");
  assert.equal(profileHref("@raka_baca"), "/@raka_baca");
  assert.equal(profileHref(null, "u1"), "/users/u1");
  assert.equal(profileHref("", null), "#");
});
