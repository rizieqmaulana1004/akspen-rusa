// Unit tests for lib/textBoxes.ts —
// run: node --test lib/textBoxes.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  isTextBoxLine,
  parseTextBoxLine,
  serializeTextBox,
  textBoxPlainText,
  textBoxTemplate,
  type TextBox,
} from "./textBoxes.ts";

test("chat roundtrip: bubbles, sender, sides", () => {
  const box: TextBox = {
    kind: "chat",
    bubbles: [
      { from: "Raka", side: "left", text: "Halo, sudah sampai?" },
      { from: "Sinta", side: "right", text: "Sudah! **Cepat** ke sini." },
      { from: "", side: "left", text: "…" },
    ],
  };
  const line = serializeTextBox(box);
  assert.ok(line.startsWith("::chat:: "));
  assert.equal(line.includes("\n"), false);
  assert.deepEqual(parseTextBoxLine(line), box);
});

test("document/system/note roundtrip with canonical markers", () => {
  for (const [kind, marker] of [
    ["document", "::dokumen::"],
    ["system", "::sistem::"],
    ["note", "::catatan::"],
  ] as const) {
    const box: TextBox = { kind, title: "Judul", lines: ["Baris satu", "Baris *dua*"] };
    const line = serializeTextBox(box);
    assert.ok(line.startsWith(`${marker} `), line);
    assert.deepEqual(parseTextBoxLine(line), box);
  }
});

test("english marker aliases parse, serialize canonical", () => {
  const parsed = parseTextBoxLine('::document:: {"t":"Contract","l":["Clause 1"]}');
  assert.deepEqual(parsed, { kind: "document", title: "Contract", lines: ["Clause 1"] });
  assert.ok(serializeTextBox(parsed!).startsWith("::dokumen::"));
  assert.equal(parseTextBoxLine('::system:: {"t":"Quest","l":["Done"]}').kind, "system");
  assert.equal(parseTextBoxLine('::note:: {"t":"Diary","l":["Today"]}').kind, "note");
});

test("special characters survive JSON payload", () => {
  const box: TextBox = {
    kind: "chat",
    bubbles: [{ from: 'Raka "Si Cepat"', side: "left", text: "Harga: 1|2 ;; 50% — “oke” \\o/" }],
  };
  assert.deepEqual(parseTextBoxLine(serializeTextBox(box)), box);
});

test("malformed payloads fall back to null (plain paragraph)", () => {
  assert.equal(parseTextBoxLine("::chat:: bukan json"), null);
  assert.equal(parseTextBoxLine('::chat:: {"b":"nope"}'), null);
  assert.equal(parseTextBoxLine('::chat:: {"b":[]}'), null);
  assert.equal(parseTextBoxLine('::dokumen:: {"t":"","l":[]}'), null);
  assert.equal(parseTextBoxLine('::asing:: {"t":"x","l":["y"]}'), null);
  assert.equal(parseTextBoxLine("Paragraf biasa ::chat:: di tengah"), null);
  assert.equal(parseTextBoxLine("::center:: tengah"), null);
});

test("defensive parse drops junk fields and caps counts", () => {
  const parsed = parseTextBoxLine(
    '::chat:: {"b":[{"f":"Raka","s":"right","t":"Hai","x":1},{"f":5,"t":null},42,{"f":"","t":""}],"evil":"<script>"}',
  );
  assert.deepEqual(parsed, {
    kind: "chat",
    bubbles: [{ from: "Raka", side: "right", text: "Hai" }],
  });
  const many = JSON.stringify({
    l: Array.from({ length: 150 }, (_, i) => `baris ${i}`),
    t: "x".repeat(500),
  });
  const capped = parseTextBoxLine(`::catatan:: ${many}`);
  assert.equal(capped?.kind, "note");
  if (capped?.kind === "note") {
    assert.equal(capped.lines.length, 100);
    assert.equal(capped.title.length, 200);
  }
});

test("chat bubble center placement round-trips, old sides unchanged", () => {
  const box = {
    kind: "chat" as const,
    bubbles: [
      { from: "Raka", side: "left" as const, text: "kiri" },
      { from: "", side: "center" as const, text: "tengah" },
      { from: "Sinta", side: "right" as const, text: "kanan" },
    ],
  };
  assert.deepEqual(parseTextBoxLine(serializeTextBox(box)), box);
  assert.equal(
    parseTextBoxLine('::chat:: {"b":[{"f":"","s":"c","t":"x"}]}')?.kind,
    "chat",
  );
});

test("isTextBoxLine recognizes markers only at line start", () => {
  assert.equal(isTextBoxLine('::chat:: {"b":[]}'), true);
  assert.equal(isTextBoxLine('  ::sistem:: {"t":"x","l":[]}'), true);
  assert.equal(isTextBoxLine("::center:: halo"), false);
  assert.equal(isTextBoxLine("halo ::chat::"), false);
});

test("templates are bilingual and parse back", () => {
  for (const kind of ["chat", "document", "system", "note"] as const) {
    for (const lang of ["id", "en"] as const) {
      const box = textBoxTemplate(kind, lang);
      assert.deepEqual(parseTextBoxLine(serializeTextBox(box)), box);
    }
  }
  const chat = textBoxTemplate("chat", "id");
  assert.equal(chat.kind, "chat");
  if (chat.kind === "chat") {
    assert.deepEqual(
      chat.bubbles.map((b) => b.side),
      ["left", "right"],
    );
  }
});

test("plain text for word counts and excerpts", () => {
  assert.equal(
    textBoxPlainText({
      kind: "chat",
      bubbles: [
        { from: "Raka", side: "left", text: "Halo dunia" },
        { from: "", side: "right", text: "Hai" },
      ],
    }),
    "Raka: Halo dunia Hai",
  );
  assert.equal(
    textBoxPlainText({ kind: "system", title: "Level Naik", lines: ["Kamu level 5"] }),
    "Level Naik Kamu level 5",
  );
});

test("status sheet roundtrip through text-box line", () => {
  const box = textBoxTemplate("status", "id");
  assert.equal(box.kind, "status");
  const line = serializeTextBox(box);
  assert.ok(line.startsWith("::status:: "));
  assert.equal(isTextBoxLine(line), true);
  const parsed = parseTextBoxLine(line);
  assert.deepEqual(parsed, box);
  assert.ok(textBoxPlainText(box).includes("HP"));
  const custom = parseTextBoxLine(
    '::status:: {"n":"Raka","lv":12,"t":"Ksatria Api","s":[{"k":"HP","v":80,"m":100},{"k":"STR","v":45}]}',
  );
  assert.equal(custom?.kind, "status");
  if (custom?.kind === "status") {
    assert.equal(custom.sheet.name, "Raka");
    assert.equal(custom.sheet.stats[0].max, 100);
    assert.equal(custom.sheet.stats[1].max, null);
  }
  assert.equal(parseTextBoxLine("::status:: {bukan json}"), null);
});

test("colour/text-colour/model appearance roundtrips for every kind", () => {
  const boxes: TextBox[] = [
    {
      kind: "chat",
      color: "sage",
      textColor: "plum",
      variant: "lined",
      bubbles: [{ from: "Raka", side: "right", text: "Hai" }],
    },
    {
      kind: "document",
      color: "sand",
      textColor: "graphite",
      variant: "card",
      title: "Kontrak",
      lines: ["Pasal 1"],
    },
    {
      kind: "system",
      color: "plum",
      textColor: "ice",
      variant: "dark",
      title: "Notifikasi Sistem",
      lines: ["Level naik!"],
    },
    {
      kind: "note",
      color: "rose",
      textColor: "sage",
      variant: "plain",
      title: "Catatan",
      lines: ["Hari ini…"],
    },
    {
      kind: "status",
      color: "graphite",
      textColor: "sand",
      variant: "dark",
      sheet: {
        name: "Raka",
        level: 12,
        title: "Ksatria Api",
        stats: [{ label: "HP", value: 80, max: 100 }],
      },
    },
  ];
  for (const box of boxes) {
    const line = serializeTextBox(box);
    assert.equal(line.includes("\n"), false);
    assert.deepEqual(parseTextBoxLine(line), box, line);
  }
  // Appearance fields sit in the payload next to alignment.
  const line = serializeTextBox({
    kind: "system",
    align: "left",
    color: "sand",
    variant: "dark",
    title: "Sistem",
    lines: ["Quest selesai"],
  });
  assert.ok(line.includes('"a":"l"'), line);
  assert.ok(line.includes('"c":"sand"'), line);
  assert.ok(line.includes('"m":"dark"'), line);
});

test("untouched boxes store no appearance fields (legacy bytes)", () => {
  const line = serializeTextBox({
    kind: "system",
    title: "Notifikasi Sistem",
    lines: ["Halo"],
  });
  assert.equal(
    line,
    '::sistem:: {"t":"Notifikasi Sistem","l":["Halo"]}',
  );
  // Default colour alone also stores nothing; junk is dropped.
  assert.deepEqual(
    parseTextBoxLine('::sistem:: {"c":"#f00","m":"glass","t":"S","l":["x"]}'),
    { kind: "system", title: "S", lines: ["x"] },
  );
  assert.deepEqual(
    parseTextBoxLine('::status:: {"c":"sand","m":"lined","n":"Raka","s":[]}'),
    {
      kind: "status",
      color: "sand",
      variant: "lined",
      sheet: { name: "Raka", level: null, title: "", stats: [] },
    },
  );
});
