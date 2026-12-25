// Judul tab server-side, Bahasa Indonesia saja (Rizieq,
// 2026-12-25). Route pages memanggil
// `export const generateMetadata = () => pageTitle("tabLogin")`.
// serverLanguage/serverDict dipertahankan sebagai shim agar
// pemakai lama tidak berubah; hasilnya selalu Indonesia, cookie
// dan Accept-Language bahasa lama diabaikan.

import { dictionaries, type Dict, type UiLanguage } from "./dictionaries";

/** Bahasa UI server: selalu "id". */
export async function serverLanguage(): Promise<UiLanguage> {
  return "id";
}

/** Dictionary Indonesia (server components). */
export async function serverDict(): Promise<Dict> {
  return dictionaries.id;
}

export async function pageTitle(key: keyof Dict) {
  const t = await serverDict();
  return { title: `${t[key]} — AKSPEN RUSA` };
}
