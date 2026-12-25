// Unit tests for lib/textBoxStyle.ts —
// run: node --test lib/textBoxStyle.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  TEXT_BOX_COLORS,
  TEXT_BOX_COLOR_LABELS,
  TEXT_BOX_COLOR_SWATCHES,
  TEXT_BOX_VARIANTS,
  TEXT_BOX_VARIANT_LABELS,
  isTextBoxColor,
  isTextBoxVariant,
  textBoxAppearanceFields,
  textBoxAppearanceFromPayload,
} from "./textBoxStyle.ts";

test("curated palette and models are fully labelled ID/EN", () => {
  assert.deepEqual([...TEXT_BOX_COLORS], [
    "ice",
    "graphite",
    "sand",
    "sage",
    "rose",
    "plum",
  ]);
  assert.deepEqual([...TEXT_BOX_VARIANTS], ["plain", "lined", "card", "dark"]);
  for (const color of TEXT_BOX_COLORS) {
    assert.ok(TEXT_BOX_COLOR_LABELS[color].id);
    assert.ok(TEXT_BOX_COLOR_LABELS[color].en);
    assert.match(TEXT_BOX_COLOR_SWATCHES[color], /^#[0-9a-f]{6}$/);
  }
  for (const variant of TEXT_BOX_VARIANTS) {
    assert.ok(TEXT_BOX_VARIANT_LABELS[variant].id);
    assert.ok(TEXT_BOX_VARIANT_LABELS[variant].en);
  }
});

test("appearance parses from payload, off-palette values dropped", () => {
  assert.deepEqual(
    textBoxAppearanceFromPayload({ c: "sand", tc: "plum", m: "dark" }),
    { color: "sand", textColor: "plum", variant: "dark" },
  );
  assert.deepEqual(textBoxAppearanceFromPayload({ textColor: "rose" }), {
    textColor: "rose",
  });
  assert.deepEqual(
    textBoxAppearanceFromPayload({ color: "sage", model: "lined" }),
    { color: "sage", variant: "lined" },
  );
  // Raw colours / CSS / junk can never ride into rendering.
  assert.deepEqual(
    textBoxAppearanceFromPayload({ c: "#ff0000", tc: "red", m: "url(evil)" }),
    {},
  );
  assert.deepEqual(textBoxAppearanceFromPayload({ c: 42, m: null }), {});
  assert.deepEqual(textBoxAppearanceFromPayload({}), {});
  assert.equal(isTextBoxColor("rose"), true);
  assert.equal(isTextBoxColor("red"), false);
  assert.equal(isTextBoxVariant("plain"), true);
  assert.equal(isTextBoxVariant("glass"), false);
});

test("stored fields omit the default colour, keep a chosen model", () => {
  assert.deepEqual(textBoxAppearanceFields({}), {});
  assert.deepEqual(textBoxAppearanceFields({ color: "ice" }), {});
  assert.deepEqual(textBoxAppearanceFields({ color: "plum" }), { c: "plum" });
  assert.deepEqual(textBoxAppearanceFields({ variant: "card" }), {
    m: "card",
  });
  assert.deepEqual(
    textBoxAppearanceFields({ color: "graphite", variant: "plain" }),
    { c: "graphite", m: "plain" },
  );
  // Text colour is stored whenever chosen (no default to omit).
  assert.deepEqual(textBoxAppearanceFields({ textColor: "ice" }), {
    tc: "ice",
  });
  assert.deepEqual(
    textBoxAppearanceFields({ color: "sand", textColor: "plum" }),
    { c: "sand", tc: "plum" },
  );
});
