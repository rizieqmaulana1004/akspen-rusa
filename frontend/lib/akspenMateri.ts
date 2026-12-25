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
    buffer.push(rawLine);
  }
  flush();
  return blocks;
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
