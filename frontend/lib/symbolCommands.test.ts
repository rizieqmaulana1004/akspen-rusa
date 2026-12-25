// Unit tests for lib/symbolCommands.ts —
// run: node --test lib/symbolCommands.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  FORMAT_COMMANDS,
  SLASH_COMMANDS,
  detectSymbolTrigger,
  filterCommands,
  tildeCommands,
  tildeInsertText,
  wordBefore,
} from "./symbolCommands.ts";

test("slash trigger at block start and after space", () => {
  assert.deepEqual(detectSymbolTrigger("/"), { kind: "slash", query: "", start: 0 });
  assert.deepEqual(detectSymbolTrigger("Halo /ter"), {
    kind: "slash",
    query: "ter",
    start: 5,
  });
  assert.deepEqual(detectSymbolTrigger('(" /bab-baru'), {
    kind: "slash",
    query: "bab-baru",
    start: 3,
  });
});

test("slash inside a word stays literal (dan/atau)", () => {
  assert.equal(detectSymbolTrigger("dan/atau"), null);
  assert.equal(detectSymbolTrigger("tanggal 12/13"), null);
});

test("space after trigger cancels, char stays literal", () => {
  assert.equal(detectSymbolTrigger("/ "), null);
  assert.equal(detectSymbolTrigger("~ "), null);
  assert.equal(detectSymbolTrigger("kata` "), null);
});

test("tilde trigger needs a word boundary", () => {
  assert.deepEqual(detectSymbolTrigger("~ta"), { kind: "tilde", query: "ta", start: 0 });
  assert.deepEqual(detectSymbolTrigger("Halo ~dialog"), {
    kind: "tilde",
    query: "dialog",
    start: 5,
  });
  assert.equal(detectSymbolTrigger("kira~5"), null);
});

test("backtick after a word formats that word", () => {
  assert.deepEqual(detectSymbolTrigger("penting`"), {
    kind: "format",
    query: "",
    start: 7,
  });
  assert.deepEqual(detectSymbolTrigger("penting`teb"), {
    kind: "format",
    query: "teb",
    start: 7,
  });
  assert.deepEqual(detectSymbolTrigger("`"), { kind: "format", query: "", start: 0 });
});

test("double backtick stays literal", () => {
  assert.equal(detectSymbolTrigger("``"), null);
  assert.equal(detectSymbolTrigger("kata``"), null);
});

test("mention still detected and wins", () => {
  assert.deepEqual(detectSymbolTrigger("@ra"), {
    kind: "mention",
    query: "ra",
    start: 0,
  });
  assert.deepEqual(detectSymbolTrigger("Halo @Raka"), {
    kind: "mention",
    query: "Raka",
    start: 5,
  });
});

test("markdown autoformat chars do not trigger menus", () => {
  assert.equal(detectSymbolTrigger("#"), null);
  assert.equal(detectSymbolTrigger("## Judul"), null);
  assert.equal(detectSymbolTrigger("> kutipan"), null);
  assert.equal(detectSymbolTrigger("***"), null);
  assert.equal(detectSymbolTrigger("**tebal**"), null);
});

test("wordBefore finds the word to format", () => {
  assert.deepEqual(wordBefore("sangat penting", 14), { word: "penting", start: 7 });
  assert.equal(wordBefore("halo ", 5), null);
  assert.equal(wordBefore("", 0), null);
});

test("slash catalog covers every editor action", () => {
  const ids = SLASH_COMMANDS.map((c) => c.id);
  for (const id of [
    "bold", "italic", "underline", "strike", "heading", "quote",
    "divider", "save", "publish",
    "preview", "focus", "newChapter",
    "character", "term", "bible", "help",
  ]) {
    assert.ok(ids.includes(id), `missing /${id}`);
  }
});

test("filterCommands: prefix first, both languages", () => {
  assert.equal(filterCommands(SLASH_COMMANDS, "ter")[0].id, "publish");
  assert.equal(filterCommands(SLASH_COMMANDS, "pub")[0].id, "publish");
  assert.equal(filterCommands(FORMAT_COMMANDS, "cor")[0].id, "strike");
  assert.equal(filterCommands(FORMAT_COMMANDS, "").length, 4);
  assert.equal(filterCommands(SLASH_COMMANDS, "zzz").length, 0);
});

test("tilde catalog: dialogue, tags, punctuation, breaks", () => {
  const id = tildeCommands(["kata", "tanya", "teriak"]);
  assert.equal(id[0].id, "dialogue");
  assert.ok(id.some((c) => c.id === "tag:tanya"));
  assert.ok(id.some((c) => c.id === "tag:teriak"));
  assert.ok(id.some((c) => c.id === "emdash"));
  assert.ok(id.some((c) => c.id === "ellipsis"));
  assert.ok(id.some((c) => c.id === "divider"));
  const en = tildeCommands(["said", "asked"]);
  assert.ok(en.some((c) => c.id === "tag:asked"));
});

test("tildeInsertText", () => {
  assert.equal(tildeInsertText("dialogue", false), '""');
  assert.equal(tildeInsertText("dialogue", true), "“”");
  assert.equal(tildeInsertText("tag:tanya", false), "tanya ");
  assert.equal(tildeInsertText("emdash", false), "—");
  assert.equal(tildeInsertText("ellipsis", false), "…");
  assert.equal(tildeInsertText("divider", false), null);
});

test("tilde catalog groups are labeled sections, tags grouped together", () => {
  const cmds = tildeCommands(["kata", "tanya", "sindir", "bujuk"]);
  assert.equal(cmds[0].group, "dialog");
  assert.ok(cmds.filter((c) => c.group === "tag").length === 4);
  assert.ok(cmds.every((c) => c.group));
  const insert = cmds.filter((c) => c.group === "insert").map((c) => c.id);
  assert.deepEqual(insert, ["emdash", "ellipsis", "divider", "ornament"]);
  assert.ok(cmds.find((c) => c.id === "emdash")?.descKey);
});

test("slash and format catalogs all carry a group", () => {
  assert.ok(SLASH_COMMANDS.every((c) => c.group));
  assert.ok(FORMAT_COMMANDS.every((c) => c.group === "format"));
});

test("alias hint follows UI language", async () => {
  const { aliasHint } = await import("./symbolCommands.ts");
  const bold = SLASH_COMMANDS.find((c) => c.id === "bold")!;
  assert.equal(aliasHint(bold, "id"), "tebal");
  assert.equal(aliasHint(bold, "en"), "bold");
});

test("every slash/format/tilde label+desc key exists in both i18n dicts", async () => {
  // Regression: wrHelpTitle was missing, so the help command fell
  // back to its first alias in both languages. Labels must resolve
  // through i18n (garis bawah/coret/urungkan/ulangi in ID,
  // underline/strikethrough/undo/redo in EN), never a raw alias.
  const { readFileSync } = await import("node:fs");
  const src = readFileSync(new URL("./dictionaries.ts", import.meta.url), "utf8");
  const [idDict, enDict] = src.split("\nconst en: Dict = {");
  const cmds = [
    ...SLASH_COMMANDS,
    ...FORMAT_COMMANDS,
    ...tildeCommands(["tanya"]),
  ];
  for (const cmd of cmds) {
    for (const key of [cmd.labelKey, cmd.descKey]) {
      if (!key || key.startsWith("tag:") || key.startsWith("lit:")) continue;
      assert.ok(
        new RegExp(`^\\s*${key}:`, "m").test(idDict),
        `${cmd.id}: ${key} missing from ID dict`,
      );
      assert.ok(
        new RegExp(`^\\s*${key}:`, "m").test(enDict),
        `${cmd.id}: ${key} missing from EN dict`,
      );
    }
    // ID alias first, so ID filtering (garis-bawah, coret, …) works.
    assert.ok(cmd.aliases.length > 0, `${cmd.id} has no alias`);
  }
});
