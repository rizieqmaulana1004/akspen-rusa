// Token bot Rinara-MD (panel Super User): lihat/salin/ganti/
// generate. Token hanya datang dari GET/PUT admin super_admin;
// file ini cuma normalisasi + validasi bentuk.

export const BOT_TOKEN_ADMIN_PATH = "/api/v1/admin/akspen-bot-token";

export interface AkspenBotToken {
  configured: boolean;
  source: "panel" | "env" | "";
  token: string;
}

export function normalizeAkspenBotToken(
  raw: unknown,
): AkspenBotToken | null {
  if (!raw || typeof raw !== "object") return null;
  const d = raw as Record<string, unknown>;
  if (typeof d.configured !== "boolean" || typeof d.token !== "string") {
    return null;
  }
  const source =
    d.source === "panel" || d.source === "env" ? d.source : "";
  return { configured: d.configured, source, token: d.token };
}

/** Sama persis validasi backend validBotToken. */
export function validateBotTokenInput(token: string): string {
  const t = token.trim();
  if (t.length < 16 || t.length > 128) {
    return "Token harus 16–128 karakter.";
  }
  if (/[^\x21-\x7e]/.test(t) || t.startsWith("enc:v1:")) {
    return "Token hanya boleh huruf, angka, dan tanda baca tanpa spasi.";
  }
  return "";
}

export function maskBotToken(token: string): string {
  if (!token) return "Belum ada token";
  return "•".repeat(Math.min(token.length, 32));
}

/** Baris env siap tempel di PowerShell folder bot. */
export function botTokenEnvLine(token: string): string {
  return `$env:AKSPEN_BOT_TOKEN="${token}"`;
}
