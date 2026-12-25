import assert from "node:assert/strict";
import test from "node:test";
import { prefCookieDomain } from "./prefCookie.ts";

test("pref cookie is domain-wide across root and studio", () => {
  assert.equal(prefCookieDomain("dunianaskah.my.id"), ".dunianaskah.my.id");
  assert.equal(
    prefCookieDomain("studio.dunianaskah.my.id"),
    ".dunianaskah.my.id",
  );
  assert.equal(prefCookieDomain("www.novelovia.com"), ".novelovia.com");
  assert.equal(prefCookieDomain("studio.novelovia.com"), ".novelovia.com");
  assert.equal(prefCookieDomain("localhost"), "localhost");
  assert.equal(prefCookieDomain("studio.localhost"), "localhost");
  assert.equal(prefCookieDomain("192.168.1.10"), null);
  assert.equal(prefCookieDomain("intranet"), null);
});
