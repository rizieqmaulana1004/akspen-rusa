// Unit tests for lib/statusSheet.ts —
// run: node --test lib/statusSheet.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  isStatusSheetLine,
  parseStatusSheetLine,
  serializeStatusSheet,
  statusSheetPlainText,
  statusSheetRenderData,
  statusBarPercent,
  statusSheetTemplate,
  type StatusSheet,
} from "./statusSheet.ts";

const sheet: StatusSheet = {
  name: "Raka",
  level: 12,
  title: "Ksatria Api",
  stats: [
    { label: "HP", value: 80, max: 100 },
    { label: "MP", value: 35, max: 50 },
    { label: "STR", value: 45, max: null },
  ],
};

test("roundtrip: one line, compact keys", () => {
  const line = serializeStatusSheet(sheet);
  assert.ok(line.startsWith("::status:: "));
  assert.equal(line.includes("\n"), false);
  assert.deepEqual(parseStatusSheetLine(line), sheet);
  assert.equal(isStatusSheetLine(line), true);
  assert.equal(isStatusSheetLine("Paragraf biasa"), false);
});

test("long keys parse, serialize compact", () => {
  const parsed = parseStatusSheetLine(
    '::status:: {"name":"Sinta","level":5,"title":"Penyihir","stats":[{"label":"HP","value":40,"max":60}]}',
  );
  assert.deepEqual(parsed, {
    name: "Sinta",
    level: 5,
    title: "Penyihir",
    stats: [{ label: "HP", value: 40, max: 60 }],
  });
  assert.ok(serializeStatusSheet(parsed!).includes('"n":"Sinta"'));
});

test("malformed payloads return null", () => {
  assert.equal(parseStatusSheetLine("::status:: bukan json"), null);
  assert.equal(parseStatusSheetLine('::status:: {"n":"X"}'), null);
  assert.equal(parseStatusSheetLine('::status:: {"s":[]}'), null);
  assert.equal(parseStatusSheetLine('::sistem:: {"t":"x","l":["y"]}'), null);
  assert.equal(parseStatusSheetLine("teks ::status:: {}"), null);
});

test("defensive: bad stats dropped, level clamped, caps applied", () => {
  const parsed = parseStatusSheetLine(
    '::status:: {"n":"Raka","lv":-3,"s":[{"k":"HP","v":10,"m":0},{"k":"","v":5},{"k":"STR","v":"kuat"},{"k":"AGI","v":7}]}',
  );
  assert.equal(parsed?.level, 0);
  assert.deepEqual(parsed?.stats, [
    { label: "HP", value: 10, max: null },
    { label: "AGI", value: 7, max: null },
  ]);
});

test("render data: percent clamped, display formatted", () => {
  const data = statusSheetRenderData({
    ...sheet,
    stats: [
      { label: "HP", value: 120, max: 100 },
      { label: "MP", value: -5, max: 50 },
      { label: "STR", value: 45, max: null },
    ],
  });
  assert.equal(data.levelLabel, "Lv. 12");
  assert.deepEqual(
    data.rows.map((r) => [r.display, r.percent]),
    [
      ["120/100", 100],
      ["-5/50", 0],
      ["45", null],
    ],
  );
});

test("template + plain text", () => {
  const id = statusSheetTemplate("id");
  assert.equal(id.level, 1);
  assert.ok(id.stats.some((s) => s.label === "HP" && s.max === 100));
  assert.deepEqual(parseStatusSheetLine(serializeStatusSheet(id)), id);
  assert.ok(statusSheetPlainText(sheet).includes("Raka Lv. 12"));
  assert.ok(statusSheetPlainText(sheet).includes("HP 80/100"));
});

test("bar percent follows value/maximum as edited, clamped 0..max", () => {
  assert.equal(statusBarPercent("100/100"), 100);
  assert.equal(statusBarPercent("30/50"), 60);
  assert.equal(statusBarPercent("0/50"), 0);
  assert.equal(statusBarPercent(" 25 / 50 "), 50);
  assert.equal(statusBarPercent("2,5/10"), 25);
  assert.equal(statusBarPercent("80/50"), 100);
  assert.equal(statusBarPercent("-5/50"), 0);
  assert.equal(statusBarPercent("45"), null);
  assert.equal(statusBarPercent("30/0"), null);
  assert.equal(statusBarPercent("30/"), null);
  assert.equal(statusBarPercent(""), null);
});
