// frontend/lib/textBoxStyle.ts — author-customizable text-box
// appearance (Maulana, 2026-12-15): every boxed template (chat,
// system notification, document, note, status sheet) can carry an
// accent/background colour and a model/style, chosen from a curated
// elegant palette (never a rainbow picker) so boxes can match a
// story's mood without breaking the platform's flat, professional
// look.
//
// Storage: optional fields in the box JSON payload
// (lib/textBoxes.ts) — "c" box colour, "tc" text colour,
// "m" model — e.g.
//   ::sistem:: {"c":"sand","tc":"plum","m":"dark","t":"…","l":["…"]}
// Absent fields = the classic ice-blue kind look, so old chapters
// render byte-identically. Unknown values are dropped on parse
// (allowlist only; authors can never inject raw colours/CSS).
//
// Rendering: editor and reader both stamp data-box-color /
// data-box-text-color / data-box-variant on the .nv-box element; app/globals.css maps
// them to --box-* custom properties, so what the author picks in
// the editor is exactly what readers see (light + dark mode).
//
// Pure functions, unit tested in lib/textBoxStyle.test.ts.

export type TextBoxColor =
  | "ice"
  | "graphite"
  | "sand"
  | "sage"
  | "rose"
  | "plum";

export type TextBoxVariant = "plain" | "lined" | "card" | "dark";

export interface TextBoxAppearance {
  color?: TextBoxColor;
  /** Author-chosen text colour; absent = classic per-kind text. */
  textColor?: TextBoxColor;
  variant?: TextBoxVariant;
}

export const TEXT_BOX_COLORS: readonly TextBoxColor[] = [
  "ice",
  "graphite",
  "sand",
  "sage",
  "rose",
  "plum",
];

export const TEXT_BOX_VARIANTS: readonly TextBoxVariant[] = [
  "plain",
  "lined",
  "card",
  "dark",
];

/** What an untouched box looks like (nothing stored). */
export const DEFAULT_TEXT_BOX_COLOR: TextBoxColor = "ice";
export const DEFAULT_TEXT_BOX_VARIANT: TextBoxVariant = "card";

export const TEXT_BOX_COLOR_LABELS: Record<
  TextBoxColor,
  { id: string; en: string }
> = {
  ice: { id: "Es", en: "Ice" },
  graphite: { id: "Grafit", en: "Graphite" },
  sand: { id: "Pasir", en: "Sand" },
  sage: { id: "Sage", en: "Sage" },
  rose: { id: "Mawar", en: "Rose" },
  plum: { id: "Plum", en: "Plum" },
};

export const TEXT_BOX_VARIANT_LABELS: Record<
  TextBoxVariant,
  { id: string; en: string }
> = {
  plain: { id: "Polos", en: "Plain" },
  lined: { id: "Bergaris", en: "Lined" },
  card: { id: "Kartu", en: "Card" },
  dark: { id: "Gelap", en: "Dark" },
};

/**
 * Swatch shown in the editor style bar. Mirrors --box-accent in
 * app/globals.css; keep the two in sync when retuning the palette.
 */
export const TEXT_BOX_COLOR_SWATCHES: Record<TextBoxColor, string> = {
  ice: "#38bdf8",
  graphite: "#64748b",
  sand: "#c8a165",
  sage: "#7d9b76",
  rose: "#c98a94",
  plum: "#9a7bb8",
};

export function isTextBoxColor(value: unknown): value is TextBoxColor {
  return (
    typeof value === "string" &&
    (TEXT_BOX_COLORS as readonly string[]).includes(value)
  );
}

export function isTextBoxVariant(value: unknown): value is TextBoxVariant {
  return (
    typeof value === "string" &&
    (TEXT_BOX_VARIANTS as readonly string[]).includes(value)
  );
}

/**
 * Appearance from a parsed box payload ("c"/"tc"/"m", long aliases
 * "color"/"textColor"/"model" accepted). Off-palette is dropped.
 */
export function textBoxAppearanceFromPayload(
  data: Record<string, unknown>,
): TextBoxAppearance {
  const appearance: TextBoxAppearance = {};
  const color = data.c ?? data.color;
  const textColor = data.tc ?? data.textColor;
  const variant = data.m ?? data.model ?? data.variant;
  if (isTextBoxColor(color)) appearance.color = color;
  if (isTextBoxColor(textColor)) appearance.textColor = textColor;
  if (isTextBoxVariant(variant)) appearance.variant = variant;
  return appearance;
}

/**
 * Payload fields to store for an appearance. The default colour is
 * omitted (absent already renders ice); a chosen model is always
 * stored, because "card" deliberately differs from the legacy
 * per-kind look (dashed note, formal document, …).
 */
export function textBoxAppearanceFields(
  appearance: TextBoxAppearance,
): { c?: TextBoxColor; tc?: TextBoxColor; m?: TextBoxVariant } {
  const fields: { c?: TextBoxColor; tc?: TextBoxColor; m?: TextBoxVariant } = {};
  if (appearance.color && appearance.color !== DEFAULT_TEXT_BOX_COLOR) {
    fields.c = appearance.color;
  }
  if (appearance.textColor) fields.tc = appearance.textColor;
  if (appearance.variant) fields.m = appearance.variant;
  return fields;
}
