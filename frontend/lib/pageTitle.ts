// Server-side tab titles in the saved UI language. Route pages call
// `export const generateMetadata = () => pageTitle("tabLogin")` so
// the first paint already carries the right language instead of an
// Indonesian static title that client effects later overwrite.

import { cookies, headers } from "next/headers";
import { detectLanguageFromHeader } from "./deviceLanguage";
import { dictionaries, type Dict, type UiLanguage } from "./dictionaries";
import { isLocale, LANG_COOKIE, LOCALE_HEADER } from "./locale";

/**
 * UI language for server rendering: the URL locale prefix wins
 * (middleware passes it as LOCALE_HEADER — /en/... renders
 * English even with an "id" cookie); then the manual choice
 * saved in the cookie; otherwise the device's own language
 * (Accept-Language) is the default (Maulana, 2026-12-17).
 */
export async function serverLanguage(): Promise<UiLanguage> {
  const requestHeaders = await headers();
  const fromUrl = requestHeaders.get(LOCALE_HEADER);
  if (isLocale(fromUrl)) return fromUrl;
  const value = (await cookies()).get(LANG_COOKIE)?.value;
  if (isLocale(value)) return value;
  return detectLanguageFromHeader(requestHeaders.get("accept-language"));
}

/** Dictionary for the resolved UI language (server components). */
export async function serverDict(): Promise<Dict> {
  return dictionaries[await serverLanguage()];
}

export async function pageTitle(key: keyof Dict) {
  const t = await serverDict();
  return { title: `${t[key]} — Novelovia` };
}
