// frontend/lib/watermark.ts — invisible per-reader watermark.
//
// The server issues a 16-hex-char token per (reader, chapter).
// It is encoded as zero-width characters (U+200B = 0, U+200C = 1)
// behind a word-joiner marker and embedded between paragraphs in
// an aria-hidden, visually-hidden span. Reading, find-in-page,
// paragraph comments, TTS, and screen readers never see it; text
// lifted from the DOM (copy/scrape) carries it, and staff can
// decode + look the token up (GET /admin/abuse/watermark/{token}).
//
// Honest limits: OCR, screenshots, retyping, or stripping
// zero-width characters removes it. This is tracing deterrence,
// not absolute anti-scrape protection.

const ZERO = "\u200B"; // zero width space
const ONE = "\u200C"; // zero width non-joiner
const MARKER = "\u2060\u2060"; // word joiner x2

/** Encode a 16-hex token as invisible zero-width text. */
export function encodeWatermark(token: string): string {
  if (!/^[a-f0-9]{16}$/.test(token)) return "";
  let bits = "";
  for (const ch of token) {
    bits += parseInt(ch, 16).toString(2).padStart(4, "0");
  }
  return MARKER + [...bits].map((b) => (b === "1" ? ONE : ZERO)).join("");
}

/** Recover the token from copied/scraped text, or null. */
export function decodeWatermark(text: string): string | null {
  const at = text.indexOf(MARKER);
  if (at < 0) return null;
  const payload = text.slice(at + MARKER.length, at + MARKER.length + 64);
  if (payload.length < 64) return null;
  let bits = "";
  for (const ch of payload) {
    if (ch === ONE) bits += "1";
    else if (ch === ZERO) bits += "0";
    else return null;
  }
  let token = "";
  for (let i = 0; i < 64; i += 4) {
    token += parseInt(bits.slice(i, i + 4), 2).toString(16);
  }
  return token;
}

/**
 * Attribution appended by the copy trap when a selection somehow
 * reaches the clipboard despite copy protection.
 */
export function copyAttribution(input: {
  novelTitle: string;
  /** Public URL key (novel ID); slug URLs no longer resolve. */
  novelId: string;
  watermark?: string;
}): string {
  const lines = [
    "",
    `— ${input.novelTitle}, dibaca di Novelovia (novelovia.com/novel/${input.novelId})`,
  ];
  if (input.watermark) {
    lines.push(encodeWatermark(input.watermark));
  }
  return lines.join("\n");
}

function hashSeed(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function splitPhraseChunks(text: string): string[] {
  const tokens = text.split(/(\s+)/).filter((t) => t.length > 0);
  const chunks: string[] = [];
  let seed = hashSeed(text);
  const next = () => {
    seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
    return seed;
  };
  let current = "";
  let words = 0;
  let target = 2 + (next() % 3);
  for (const token of tokens) {
    current += token;
    if (!/^\s+$/.test(token)) {
      words += 1;
      if (words >= target) {
        chunks.push(current);
        current = "";
        words = 0;
        target = 2 + (next() % 3);
      }
    }
  }
  if (current) chunks.push(current);
  return chunks;
}

