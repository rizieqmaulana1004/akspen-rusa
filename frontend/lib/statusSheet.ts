// frontend/lib/statusSheet.ts — status-sheet text box (LitRPG /
// game-system novels): a character stat card stored as ONE line, same
// convention as lib/textBoxes.ts (marker + compact JSON, one paragraph
// chunk so paragraph-comment indexes stay stable):
//
//   ::status:: {"n":"Raka","lv":12,"t":"Ksatria Api","s":[
//     {"k":"HP","v":80,"m":100},{"k":"MP","v":35,"m":50},
//     {"k":"STR","v":45},{"k":"AGI","v":38}]}
//
// Long keys (name/level/title/stats:[{label,value,max}]) parse too;
// serialization always emits the compact form. Parsing is defensive:
// caps + clamps, malformed payloads return null (plain paragraph).
//
// WIRING NOTE for the parent (this file deliberately does not edit
// textBoxes/editor/reader): add "status" to the text-box kind union /
// MARKERS in lib/textBoxes.ts, route parse via parseStatusSheetLine,
// serialize via serializeStatusSheet, insert via statusSheetTemplate,
// plain text via statusSheetPlainText, and render bars from
// statusSheetRenderData (percent is pre-clamped 0..100, null = no bar).

export interface StatusStat {
  label: string;
  value: number;
  /** Bar maximum; omit/null for a plain number stat (STR 45). */
  max?: number | null;
}

export interface StatusSheet {
  name: string;
  /** Character level; null when the sheet has none. */
  level: number | null;
  /** Class/title line ("Ksatria Api"); "" when absent. */
  title: string;
  stats: StatusStat[];
}

export interface StatusSheetRenderRow {
  label: string;
  value: number;
  max: number | null;
  /** "80/100" or "45". */
  display: string;
  /** Bar fill 0..100 (clamped), null when the stat has no max. */
  percent: number | null;
}

export interface StatusSheetRenderData {
  name: string;
  level: number | null;
  /** "Lv. 12" or null. */
  levelLabel: string | null;
  title: string;
  rows: StatusSheetRenderRow[];
}

export const STATUS_SHEET_MARKER = "status";

const MAX_STATS = 30;
const MAX_NAME_CHARS = 80;
const MAX_TITLE_CHARS = 120;
const MAX_LABEL_CHARS = 40;
const MAX_LEVEL = 999_999;

const STATUS_LINE_RE = /^::status::\s*(\{.*\})\s*$/;

/** True when the line carries the ::status:: marker (valid or not). */
export function isStatusSheetLine(line: string): boolean {
  return /^::status::/.test(line.trim());
}

function cleanString(value: unknown, max: number): string {
  return typeof value === "string" ? value.slice(0, max) : "";
}

function cleanNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function parseStat(raw: unknown): StatusStat | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const data = raw as Record<string, unknown>;
  const label = cleanString(data.k ?? data.label, MAX_LABEL_CHARS).trim();
  const value = cleanNumber(data.v ?? data.value);
  if (!label || value === null) return null;
  const max = cleanNumber(data.m ?? data.max);
  return { label, value, max: max !== null && max > 0 ? max : null };
}

/** Parse one stored line into a status sheet, or null when not a sheet. */
export function parseStatusSheetLine(line: string): StatusSheet | null {
  const match = line.trim().match(STATUS_LINE_RE);
  if (!match) return null;
  let payload: unknown;
  try {
    payload = JSON.parse(match[1]);
  } catch {
    return null;
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return null;
  }
  const data = payload as Record<string, unknown>;
  const name = cleanString(data.n ?? data.name, MAX_NAME_CHARS).trim();
  const rawStats = data.s ?? data.stats;
  if (!Array.isArray(rawStats)) return null;
  const stats = rawStats
    .slice(0, MAX_STATS)
    .map(parseStat)
    .filter((s): s is StatusStat => s !== null);
  if (!name && stats.length === 0) return null;
  const rawLevel = cleanNumber(data.lv ?? data.level);
  const level =
    rawLevel === null
      ? null
      : Math.min(MAX_LEVEL, Math.max(0, Math.floor(rawLevel)));
  return {
    name,
    level,
    title: cleanString(data.t ?? data.title, MAX_TITLE_CHARS).trim(),
    stats,
  };
}

/** Serialize a status sheet to its one stored line. `alignCode`
 * ("l"|"c"|"r"|"j") stores a per-box alignment override in "a";
 * `lookFields` carries the appearance fields ("c"/"m",
 * lib/textBoxStyle.ts) when the author customized the box. */
export function serializeStatusSheet(
  sheet: StatusSheet,
  alignCode?: string,
  lookFields?: Record<string, string>,
): string {
  const payload: Record<string, unknown> = { n: sheet.name };
  if (alignCode) payload.a = alignCode;
  if (lookFields) Object.assign(payload, lookFields);
  if (sheet.level !== null && sheet.level !== undefined) {
    payload.lv = Math.min(MAX_LEVEL, Math.max(0, Math.floor(sheet.level)));
  }
  if (sheet.title.trim()) payload.t = sheet.title;
  payload.s = sheet.stats.slice(0, MAX_STATS).map((stat) => {
    const row: Record<string, unknown> = { k: stat.label, v: stat.value };
    if (stat.max !== null && stat.max !== undefined && stat.max > 0) {
      row.m = stat.max;
    }
    return row;
  });
  return `::${STATUS_SHEET_MARKER}:: ${JSON.stringify(payload)}`;
}

/** Starter sheet when an author inserts the template. */
export function statusSheetTemplate(lang: "id" | "en"): StatusSheet {
  return {
    name: lang === "id" ? "Nama Tokoh" : "Character Name",
    level: 1,
    title: lang === "id" ? "Kelas / Gelar" : "Class / Title",
    stats: [
      { label: "HP", value: 100, max: 100 },
      { label: "MP", value: 50, max: 50 },
      { label: "STR", value: 10, max: null },
      { label: "AGI", value: 10, max: null },
      { label: "INT", value: 10, max: null },
    ],
  };
}

/** Render-ready rows: bar percent pre-clamped, display preformatted. */
export function statusSheetRenderData(sheet: StatusSheet): StatusSheetRenderData {
  return {
    name: sheet.name,
    level: sheet.level,
    levelLabel: sheet.level !== null ? `Lv. ${sheet.level}` : null,
    title: sheet.title,
    rows: sheet.stats.map((stat) => {
      const max = stat.max !== null && stat.max !== undefined && stat.max > 0
        ? stat.max
        : null;
      return {
        label: stat.label,
        value: stat.value,
        max,
        display: max !== null ? `${stat.value}/${max}` : `${stat.value}`,
        percent:
          max !== null
            ? Math.min(100, Math.max(0, (stat.value / max) * 100))
            : null,
      };
    }),
  };
}

/** Plain text of a sheet (word counts, comment excerpts, search). */
export function statusSheetPlainText(sheet: StatusSheet): string {
  const head = [sheet.name, sheet.level !== null ? `Lv. ${sheet.level}` : "", sheet.title]
    .filter(Boolean)
    .join(" ");
  const rows = statusSheetRenderData(sheet).rows.map(
    (row) => `${row.label} ${row.display}`,
  );
  return [head, ...rows].filter(Boolean).join(" ");
}

/**
 * Bar fill percent for a status value as typed in the editor
 * ("30/50" → 60). Null when there is no usable maximum (plain
 * number, max 0, or half-typed text), so the bar renders empty.
 * The value is clamped to 0..max: "-5/50" → 0, "80/50" → 100.
 */
export function statusBarPercent(raw: string): number | null {
  const match = raw
    .trim()
    .match(/^(-?[0-9]+(?:[.,][0-9]+)?)\s*\/\s*([0-9]+(?:[.,][0-9]+)?)$/);
  if (!match) return null;
  const value = Number(match[1].replace(",", "."));
  const max = Number(match[2].replace(",", "."));
  if (!Number.isFinite(value) || !Number.isFinite(max) || max <= 0) return null;
  return Math.min(100, Math.max(0, (value / max) * 100));
}
