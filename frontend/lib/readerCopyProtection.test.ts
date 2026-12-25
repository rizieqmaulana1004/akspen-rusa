// Reader anti-copy (Maulana, 2026-12-17): chapter text must not be
// selectable/copyable by casual select-copy — selection off via CSS,
// copy/cut/context menu/drag blocked on the chapter body and author
// note. Paragraph comments must keep working: the comment button
// stays clickable inside the protected area and the comment panel
// renders outside it. Honest limit (documented in ReaderClient):
// screenshot/OCR/devtools/network can still extract delivered text;
// the real protection is the server paywall.
// Run: node --test lib/readerCopyProtection.test.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

const root = new URL("..", import.meta.url).pathname;
const reader = readFileSync(join(root, "components/ReaderClient.tsx"), "utf8");

test("copy, cut, context menu, and drag are blocked on chapter text", () => {
  // Copy trap: blocked, with attribution + watermark appended if
  // a selection somehow reaches the clipboard.
  assert.match(reader, /onCopy: \(event: React\.ClipboardEvent\)/);
  assert.match(reader, /copyAttribution\(input\)/);
  assert.match(reader, /onCut: \(event: React\.ClipboardEvent\)/);
  assert.match(reader, /onContextMenu: \(event: React\.MouseEvent\)/);
  assert.match(reader, /onDragStart: preventChapterCopy/);
  // Keyboard loophole: Ctrl/Cmd+A/C/X blocked in the reader.
  assert.match(reader, /\["a", "c", "x"\]\.includes\(event\.key\.toLowerCase\(\)\)/);
  assert.match(
    reader,
    /function preventChapterCopy\(event: \{ preventDefault: \(\) => void \}\) \{\s*event\.preventDefault\(\);/,
  );
});

test("selection is off on the chapter body and author note", () => {
  // Both protected containers spread the handlers and disable
  // selection + the iOS long-press callout.
  const spreads = reader.match(/\.\.\.makeChapterCopyProtectionProps\(\{/g) ?? [];
  assert.equal(spreads.length, 2);
  const selectNone = reader.match(/className="[^"]*select-none/g) ?? [];
  assert.equal(selectNone.length, 3); // body + author note + chapter title
  const touchCallout = reader.match(/\[-webkit-touch-callout:none\]/g) ?? [];
  assert.equal(touchCallout.length, 3);
});

test("paragraph comments still work inside the protected area", () => {
  // The per-paragraph comment button keeps its click handler and the
  // paragraph tap-to-reveal is untouched by the copy blockers.
  assert.match(reader, /void openParagraphComments\(/);
  assert.match(reader, /setTappedPara\(\(prev\) => \(prev === paraKey \? null : paraKey\)\)/);
  // No blocker swallows clicks.
  assert.doesNotMatch(reader, /onClick: preventChapterCopy/);
  assert.doesNotMatch(reader, /onMouseDown: preventChapterCopy/);
});

test("comment panel and chapter-end comments stay outside protection", () => {
  // Only the body + author note are protected; the comment list
  // section and its form must remain selectable/typeable.
  const commentsSection = reader.indexOf('aria-label={t.commentsTitle}');
  assert.ok(commentsSection > 0);
  const afterComments = reader.slice(commentsSection);
  assert.doesNotMatch(afterComments, /makeChapterCopyProtectionProps/);
});
