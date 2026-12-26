// Unit tests for lib/authRedirect.ts — run: node --test lib/authRedirect.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { postLoginDestination } from "./authRedirect.ts";

test("staff land on Beranda like members, next is ignored", () => {
  for (const role of ["admin", "super_admin"]) {
    assert.equal(postLoginDestination(role, "/novel/jane-eyre/chapter/1"), "/");
    assert.equal(postLoginDestination(role, "/"), "/");
    assert.equal(postLoginDestination(role, "/admin"), "/");
  }
});

test("ordinary users always land on Beranda, next is ignored", () => {
  assert.equal(
    postLoginDestination("reader", "/novel/jane-eyre/chapter/1"),
    "/",
  );
  assert.equal(postLoginDestination("author", "/studio"), "/");
  assert.equal(postLoginDestination(undefined, "/"), "/");
  assert.equal(postLoginDestination(null, "/library"), "/");
});

test("must_change_password mendarat di form kata sandi Pengaturan", () => {
  assert.equal(postLoginDestination("reader", "/", true), "/pengaturan#kata-sandi");
  assert.equal(postLoginDestination("admin", "/admin", true), "/pengaturan#kata-sandi");
  assert.equal(postLoginDestination("reader", "/", false), "/");
});
