// Unit tests for lib/autoPair.ts — run: node --test lib/autoPair.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { autoPairDecision } from "./autoPair.ts";

const base = { before: "", after: "", hasSelection: false, smartQuotes: false };

test("openers insert pair", () => {
  for (const [open, close] of [["(", ")"], ["[", "]"], ["{", "}"]] as const) {
    assert.deepEqual(autoPairDecision({ ...base, key: open }), {
      kind: "insert-pair",
      open,
      close,
    });
  }
});

test("quotes insert pair, smart when enabled", () => {
  assert.deepEqual(autoPairDecision({ ...base, key: '"' }), {
    kind: "insert-pair",
    open: '"',
    close: '"',
  });
  assert.deepEqual(autoPairDecision({ ...base, key: '"', smartQuotes: true }), {
    kind: "insert-pair",
    open: "“",
    close: "”",
  });
  assert.deepEqual(autoPairDecision({ ...base, key: "'", smartQuotes: true }), {
    kind: "insert-pair",
    open: "‘",
    close: "’",
  });
});

test("apostrophe inside word is not paired", () => {
  assert.equal(
    autoPairDecision({ ...base, key: "'", before: "n", smartQuotes: true }).kind,
    "none",
  );
});

test("closing char overtypes auto-closed one", () => {
  assert.equal(autoPairDecision({ ...base, key: ")", before: "(", after: ")" }).kind, "overtype");
  assert.equal(autoPairDecision({ ...base, key: "]", before: "x", after: "]" }).kind, "overtype");
  assert.equal(
    autoPairDecision({ ...base, key: '"', before: "“", after: "”", smartQuotes: true }).kind,
    "overtype",
  );
});

test("backspace between pair deletes both", () => {
  assert.equal(autoPairDecision({ ...base, key: "Backspace", before: "(", after: ")" }).kind, "delete-pair");
  assert.equal(autoPairDecision({ ...base, key: "Backspace", before: "“", after: "”" }).kind, "delete-pair");
  assert.equal(autoPairDecision({ ...base, key: "Backspace", before: "a", after: ")" }).kind, "none");
  assert.equal(
    autoPairDecision({ ...base, key: "Backspace", before: "(", after: ")", hasSelection: true }).kind,
    "none",
  );
});

test("selection wraps", () => {
  assert.deepEqual(autoPairDecision({ ...base, key: "(", hasSelection: true }), {
    kind: "wrap",
    open: "(",
    close: ")",
  });
  assert.deepEqual(
    autoPairDecision({ ...base, key: '"', hasSelection: true, smartQuotes: true }),
    { kind: "wrap", open: "“", close: "”" },
  );
  assert.equal(autoPairDecision({ ...base, key: ")", hasSelection: true }).kind, "none");
});

test("ordinary keys untouched", () => {
  assert.equal(autoPairDecision({ ...base, key: "a" }).kind, "none");
  assert.equal(autoPairDecision({ ...base, key: "Enter" }).kind, "none");
});

test("closing dialogue quote is not paired", () => {
  assert.equal(
    autoPairDecision({ ...base, key: '"', before: ",", unmatchedQuote: true }).kind,
    "none",
  );
  assert.equal(
    autoPairDecision({ ...base, key: '"', before: ",", unmatchedQuote: false }).kind,
    "insert-pair",
  );
});

test("closing dialogue quote overtypes the auto-paired closer", () => {
  // Straight quotes: "Pergi,"| then typing " — caret before the
  // auto-closed quote, comma before the caret.
  assert.equal(
    autoPairDecision({ ...base, key: '"', before: ",", after: '"' }).kind,
    "overtype",
  );
  // Smart quotes: “Pergi,”| then typing " — same, smart closer.
  assert.equal(
    autoPairDecision({
      ...base,
      key: '"',
      before: ",",
      after: "”",
      smartQuotes: true,
    }).kind,
    "overtype",
  );
  assert.equal(
    autoPairDecision({
      ...base,
      key: '"',
      before: ".",
      after: "”",
      smartQuotes: true,
    }).kind,
    "overtype",
  );
  // Closing single quote after a letter overtypes too.
  assert.equal(
    autoPairDecision({ ...base, key: "'", before: "n", after: "’", smartQuotes: true }).kind,
    "overtype",
  );
});

test("dialogue sequence: pair, text, comma, close -> tag context", async () => {
  const { detectDialogueContext } = await import("./dialogueTags.ts");
  // Author types " at paragraph start: pair inserted, caret inside.
  assert.deepEqual(autoPairDecision({ ...base, key: '"' }), {
    kind: "insert-pair",
    open: '"',
    close: '"',
  });
  // Types Pergi, then the closing quote overtypes the pair closer…
  assert.equal(
    autoPairDecision({ ...base, key: '"', before: ",", after: '"' }).kind,
    "overtype",
  );
  // …leaving ," before the caret, which the tag detector must see.
  const ctx = detectDialogueContext('"Pergi,"', "id");
  assert.equal(ctx?.stage, "tag");
  const ctxSmart = detectDialogueContext("“Pergi,”", "id");
  assert.equal(ctxSmart?.stage, "tag");
});

test("closing quote after em dash / bracket closes unmatched dialogue", () => {
  assert.equal(
    autoPairDecision({ ...base, key: '"', before: "—", unmatchedQuote: true }).kind,
    "none",
  );
  assert.equal(
    autoPairDecision({ ...base, key: '"', before: ")", unmatchedQuote: true }).kind,
    "none",
  );
  assert.equal(
    autoPairDecision({ ...base, key: '"', before: "—", unmatchedQuote: false }).kind,
    "insert-pair",
  );
});

test("mixed straight/smart closer overtypes in both directions", () => {
  assert.equal(
    autoPairDecision({ ...base, key: '"', before: "i", after: "”", smartQuotes: false }).kind,
    "overtype",
  );
  assert.equal(
    autoPairDecision({ ...base, key: '"', before: "i", after: '"', smartQuotes: true }).kind,
    "overtype",
  );
  assert.equal(
    autoPairDecision({ ...base, key: "'", before: "n", after: "’", smartQuotes: false }).kind,
    "overtype",
  );
});
