// Voice-studio dictionary access. Keys use the "vstudio." prefix and
// are integrated into lib/dictionaries.ts (ID+EN) by the coordinator;
// until then a missing key renders as its key name (visible, honest)
// instead of blank. Call sites always pass the literal key.
import type { Dict } from "./i18n";

export function vt(t: Dict, key: string): string {
  const value = (t as unknown as Record<string, string>)[key];
  return typeof value === "string" && value ? value : key;
}

export function vtFill(
  t: Dict,
  key: string,
  vars: Record<string, string | number>,
): string {
  let out = vt(t, key);
  for (const [name, value] of Object.entries(vars)) {
    out = out.replaceAll(`{${name}}`, String(value));
  }
  return out;
}
