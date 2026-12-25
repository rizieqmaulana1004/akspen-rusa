// frontend/lib/autoPair.ts — pure auto-pair decision logic for the
// writing editor: typing ( [ { " ' inserts the closing pair with the
// caret inside, typing the closing char overtypes the auto-closed
// one, Backspace between a pair deletes both, and typing a bracket
// or quote with a selection wraps it. Kept DOM-free so it is unit
// tested (lib/autoPair.test.ts, `node --test lib/autoPair.test.ts`).

export type AutoPairAction =
  | { kind: "insert-pair"; open: string; close: string }
  | { kind: "wrap"; open: string; close: string }
  | { kind: "overtype" }
  | { kind: "delete-pair" }
  | { kind: "none" };

const BRACKETS: Record<string, string> = { "(": ")", "[": "]", "{": "}" };
const CLOSERS = new Set([")", "]", "}"]);

function quotePair(key: string, smartQuotes: boolean): { open: string; close: string } {
  if (key === '"') return smartQuotes ? { open: "“", close: "”" } : { open: '"', close: '"' };
  return smartQuotes ? { open: "‘", close: "’" } : { open: "'", close: "'" };
}

const PAIR_OF: Record<string, string> = {
  "(": ")",
  "[": "]",
  "{": "}",
  '"': '"',
  "'": "'",
  "“": "”",
  "‘": "’",
};

export function autoPairDecision(input: {
  key: string;
  /** Character immediately before the caret, "" at block start. */
  before: string;
  /** Character immediately after the caret, "" at block end. */
  after: string;
  hasSelection: boolean;
  smartQuotes: boolean;
  /** An opening quote earlier in the block has no closing pair yet. */
  unmatchedQuote?: boolean;
}): AutoPairAction {
  const { key, before, after, hasSelection, smartQuotes, unmatchedQuote } = input;

  if (key === "Backspace") {
    if (!hasSelection && before && PAIR_OF[before] === after) {
      return { kind: "delete-pair" };
    }
    return { kind: "none" };
  }

  const isBracketOpen = key in BRACKETS;
  const isQuote = key === '"' || key === "'";
  if (!isBracketOpen && !isQuote && !CLOSERS.has(key)) return { kind: "none" };

  // Wrap the selection.
  if (hasSelection && (isBracketOpen || isQuote)) {
    if (isBracketOpen) return { kind: "wrap", open: key, close: BRACKETS[key] };
    const pair = quotePair(key, smartQuotes);
    return { kind: "wrap", open: pair.open, close: pair.close };
  }
  if (hasSelection) return { kind: "none" };

  // Overtype an auto-closed bracket/quote instead of doubling it.
  if (CLOSERS.has(key) && after === key) return { kind: "overtype" };
  if (isQuote) {
    const pair = quotePair(key, smartQuotes);
    // Typing the closing quote where the auto-paired closer already
    // sits — after dialogue punctuation (," .") or a letter — moves
    // past it instead of inserting a nested pair. (Previously this
    // only overtyped when the opener was immediately before the
    // caret, so closing dialogue inserted a fresh pair and the
    // dialogue-tag suggestions never saw the ," sequence.)
    // Any closer variant of this quote family counts, even when the
    // existing closer came from the other smart-quotes setting
    // (straight key over a smart ”, or vice versa).
    const closers = key === '"' ? ['"', "”"] : ["'", "’"];
    if (
      closers.includes(after) &&
      (before === pair.open ||
        before === key ||
        /[,.!?…—–)\]}\p{L}\p{N}]/u.test(before))
    ) {
      return { kind: "overtype" };
    }
    // Apostrophe inside a word (don't) or closing quote after text:
    // let the normal input + smart-quotes conversion handle it.
    if (/[\p{L}\p{N}]/u.test(before)) return { kind: "none" };
    // Closing dialogue quote: ," ." !" ?" — and interrupted
    // dialogue ending in an em/en dash or a closing bracket
    // (“Pergi—" / “(pergi)") — with an unmatched opener earlier in
    // the block: insert a single quote, no pair, so the
    // dialogue-tag suggestions can trigger right after.
    if (unmatchedQuote && /[,.!?…—–)\]}]/.test(before)) {
      return { kind: "none" };
    }
    return { kind: "insert-pair", open: pair.open, close: pair.close };
  }

  if (isBracketOpen) {
    return { kind: "insert-pair", open: key, close: BRACKETS[key] };
  }
  return { kind: "none" };
}
