// Unit tests for lib/authRedirect.ts — run: node --test lib/authRedirect.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { postLoginDestination } from "./authRedirect.ts";

test("staff always land in the admin console, next is ignored", () => {
  for (const role of ["admin", "super_admin"]) {
    assert.equal(
      postLoginDestination(role, "/novel/jane-eyre/chapter/1"),
      "/admin",
    );
    assert.equal(postLoginDestination(role, "/"), "/admin");
    assert.equal(postLoginDestination(role, "/admin?section=users"), "/admin");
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
