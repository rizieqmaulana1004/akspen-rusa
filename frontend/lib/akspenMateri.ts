// Materi AKSPEN RUSA: satu artikel utuh (Rizieq, 2026-12-25:
// "halaman baca materi jangan di pisah pisah bagian kek bab
// gitulah. bikin kek artikel aja"). Body teks polos admin
// dirender berurutan: paragraf, subjudul (heading markdown
// # / ## / ### atau baris **tebal** pendek sendirian), dan
// gambar sisipan markdown ![keterangan](url) di barisnya
// sendiri. Tidak ada pemisahan bagian/bab di sisi pembaca
// maupun editor Studio Materi.

/** Satu blok isi artikel: subjudul, paragraf, atau gambar. */
export type MateriBlock =
  | { type: "heading"; text: string }
  | { type: "text"; text: string }
  | { type: "list"; items: string[]; ordered: boolean }
  | { type: "quote"; text: string }
  | { type: "image"; url: string; alt: string };

/** Penulis materi selalu admin; API tidak menyimpan nama penulis. */
export const MATERI_AUTHOR = "Admin AKSPEN RUSA";

export function countWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).length;
}

const HEADING_RE = /^#{1,3}\s+(.+)$/;
const BOLD_LINE_RE = /^\*\*(.+)\*\*$/;
const IMAGE_LINE_RE = /^!\[([^\]]*)\]\(([^)\s]+)\)$/;
const IMAGE_INLINE_RE = /!\[([^\]]*)\]\(([^)\s]+)\)/g;

/** URL gambar yang aman dirender: unggahan sendiri / http(s). */
export function isSafeMateriImageUrl(url: string): boolean {
  return (
    url.startsWith("/uploads/") ||
    url.startsWith("https://") ||
    url.startsWith("http://")
  );
}

/** Blok gambar dari satu baris markdown, atau null. */
export function parseMateriImageLine(line: string): MateriBlock | null {
  const match = IMAGE_LINE_RE.exec(line.trim());
  if (!match || !isSafeMateriImageUrl(match[2])) return null;
  return { type: "image", alt: match[1].trim(), url: match[2] };
}

/** Subjudul dari satu baris, atau null bila baris isi biasa. */
function headingTitle(line: string): string | null {
  const trimmed = line.trim();
  const heading = HEADING_RE.exec(trimmed);
  if (heading) return heading[1].trim();
  const bold = BOLD_LINE_RE.exec(trimmed);
  // Baris **tebal** pendek sendirian = subjudul; kalimat tebal
  // panjang tetap isi.
  if (bold && bold[1].trim().length <= 80) return bold[1].trim();
  return null;
}

/**
 * Urai body materi jadi blok artikel berurutan. Heading lama
 * penanda "bagian" (## Pengantar, dst dari editor lama) tampil
 * sebagai subjudul di dalam artikel, bukan halaman terpisah.
 */
export function parseMateriArticle(
  body: string | null | undefined,
): MateriBlock[] {
  const text = (body ?? "").replace(/\r\n?/g, "\n").trim();
  if (!text) return [];
  const blocks: MateriBlock[] = [];
  let buffer: string[] = [];
  let listItems: string[] = [];
  let listOrdered = false;
  let quoteLines: string[] = [];
  const flush = () => {
    const paragraph = buffer.join("\n").trim();
    if (paragraph) blocks.push({ type: "text", text: paragraph });
    buffer = [];
    if (listItems.length) blocks.push({ type: "list", items: listItems, ordered: listOrdered });
    listItems = [];
    const quote = quoteLines.join("\n").trim();
    if (quote) blocks.push({ type: "quote", text: quote });
    quoteLines = [];
  };
  for (const rawLine of text.split("\n")) {
    const line = rawLine.trim();
    if (!line) {
      flush();
      continue;
    }
    const image = parseMateriImageLine(line);
    if (image) {
      flush();
      blocks.push(image);
      continue;
    }
    const bullet = /^[-*]\s+(.+)$/.exec(line);
    const numbered = /^\d+[.)]\s+(.+)$/.exec(line);
    if (bullet || numbered) {
      const ordered = Boolean(numbered);
      if (buffer.length || quoteLines.length || (listItems.length && listOrdered !== ordered)) flush();
      listOrdered = ordered;
      listItems.push((bullet ?? numbered)![1].trim());
      continue;
    }
    if (line.startsWith("> ")) {
      if (buffer.length || listItems.length) flush();
      quoteLines.push(line.slice(2).trim());
      continue;
    }
    const heading = headingTitle(line);
    if (heading !== null) {
      flush();
      blocks.push({ type: "heading", text: heading });
      continue;
    }
    // Gambar sisipan yang nempel di baris paragraf (disisipkan
    // di tengah kalimat/kata dari editor, atau ada teks sesudah
    // markdown gambar): pecah jadi teks-gambar-teks supaya kata
    // di sekitarnya tidak tertelan markdown mentah dan gambar
    // placeholder tidak memotong kalimat. URL tidak aman tetap
    // teks literal seperti sebelumnya.
    const inlineImages = [...line.matchAll(IMAGE_INLINE_RE)].filter((m) =>
      isSafeMateriImageUrl(m[2]),
    );
    if (inlineImages.length > 0) {
      flush();
      let last = 0;
      for (const match of inlineImages) {
        const before = line.slice(last, match.index).trim();
        if (before) blocks.push({ type: "text", text: before });
        blocks.push({
          type: "image",
          alt: match[1].trim(),
          url: match[2],
        });
        last = match.index + match[0].length;
      }
      const after = line.slice(last).trim();
      if (after) blocks.push({ type: "text", text: after });
      continue;
    }
    buffer.push(rawLine);
  }
  flush();
  return blocks;
}

/** Escape HTML: teks admin tidak pernah jadi markup mentah. */
export function escapeMateriHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

// Format inline toolbar editor: **tebal**, __garis bawah__,
// ~~coret~~, *miring*. Urutan penting: ** dicek sebelum *
// supaya tebal tidak terbaca miring ganda.
const INLINE_MARKERS = [
  { marker: "**", tag: "strong" },
  { marker: "__", tag: "u" },
  { marker: "~~", tag: "s" },
  { marker: "*", tag: "em" },
] as const;

/**
 * Render format inline dari teks yang SUDAH di-escape.
 * Rekursif supaya **tebal *miring*** bersarang jalan; marker
 * tanpa pasangan, isi kosong, atau isi berawal/berakhir spasi
 * (mis. "2 * 3 * 4") dibiarkan literal apa adanya.
 */
function renderInlineEscaped(text: string): string {
  let out = "";
  let i = 0;
  while (i < text.length) {
    let best: { index: number; close: number; marker: string; tag: string } | null =
      null;
    for (const { marker, tag } of INLINE_MARKERS) {
      let from = i;
      while (from < text.length) {
        const index = text.indexOf(marker, from);
        if (index === -1) break;
        // * tunggal bukan bagian dari ** tebal.
        if (marker === "*" && (text[index + 1] === "*" || text[index - 1] === "*")) {
          from = index + 1;
          continue;
        }
        let close = text.indexOf(marker, index + marker.length);
        while (
          marker === "*" &&
          close !== -1 &&
          (text[close + 1] === "*" || text[close - 1] === "*")
        ) {
          close = text.indexOf(marker, close + 1);
        }
        const inner =
          close === -1 ? "" : text.slice(index + marker.length, close);
        if (close === -1 || !inner.trim() || inner !== inner.trim()) {
          from = index + marker.length;
          continue;
        }
        if (
          !best ||
          index < best.index ||
          (index === best.index && marker.length > best.marker.length)
        ) {
          best = { index, close, marker, tag };
        }
        break;
      }
    }
    if (!best) {
      out += text.slice(i);
      break;
    }
    out +=
      text.slice(i, best.index) +
      `<${best.tag}>` +
      renderInlineEscaped(text.slice(best.index + best.marker.length, best.close)) +
      `</${best.tag}>`;
    i = best.close + best.marker.length;
  }
  return out;
}

/**
 * HTML aman untuk satu potong teks artikel (paragraf, subjudul,
 * poin daftar, kutipan): escape HTML dulu, baru parse format
 * inline ** * __ ~~ dan ganti baris tunggal jadi <br>.
 * Aman dipakai dengan dangerouslySetInnerHTML.
 */
export function renderMateriInline(text: string): string {
  return renderInlineEscaped(escapeMateriHtml(text)).replace(/\n/g, "<br>");
}

/** Total kata isi artikel (subjudul ikut, gambar tidak). */
export function materiWordCount(blocks: MateriBlock[]): number {
  return blocks.reduce(
    (sum, block) =>
      block.type === "image"
        ? sum
        : sum + countWords(block.type === "list" ? block.items.join(" ") : block.text),
    0,
  );
}

/** Kecepatan baca belajar yang masuk akal (kata/menit). */
export const MATERI_WORDS_PER_MINUTE = 180;

/**
 * Durasi baca dari jumlah kata, bukan teks bebas admin yang
 * bisa tidak masuk akal (5000 kata "1 menit"). Tanpa kata
 * (isi belum ada) jatuh ke teks admin yang lolos saringan
 * kewajaran, selain itu kosong.
 */
export function materiDurationMinutes(
  words: number,
  fallback = "",
): number | null {
  if (words > 0) return Math.max(1, Math.round(words / MATERI_WORDS_PER_MINUTE));
  const match = /(\d+(?:[.,]\d+)?)\s*(jam|menit|detik)?/i.exec(fallback);
  if (!match) return null;
  const value = Number(match[1].replace(",", "."));
  if (!Number.isFinite(value) || value <= 0) return null;
  const unit = (match[2] ?? "menit").toLowerCase();
  const minutes = unit === "jam" ? value * 60 : unit === "detik" ? value / 60 : value;
  // Di luar 1 menit–4 jam dianggap data rusak, bukan durasi.
  return minutes >= 1 && minutes <= 240 ? Math.round(minutes) : null;
}

export function materiDurationLabel(words: number, fallback = ""): string {
  const minutes = materiDurationMinutes(words, fallback);
  if (minutes === null) return "";
  if (minutes < 60) return `±${minutes} menit`;
  const jam = Math.floor(minutes / 60);
  const sisa = minutes % 60;
  return sisa ? `±${jam} jam ${sisa} menit` : `±${jam} jam`;
}

/** Kata dari body mentah (markdown gambar tidak dihitung). */
export function materiBodyWordCount(body: string | null | undefined): number {
  if (!body) return 0;
  return countWords(body.replace(/!\[[^\]]*\]\([^)]*\)/g, " "));
}
