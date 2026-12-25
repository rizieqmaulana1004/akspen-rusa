// Materi AKSPEN RUSA model novel: isi artikel admin (body teks
// polos, paragraf dipisah baris kosong) dipetakan jadi daftar
// "bagian" seperti daftar bab novel. Admin tidak perlu mengubah
// cara menulis: heading markdown (# / ## / ###) atau baris
// **tebal** sendirian jadi judul bagian; tanpa heading, paragraf
// dikelompokkan jadi bagian-bagian baca yang judulnya diambil
// dari kalimat pembuka paragraf pertama. Gambar sisipan ditulis
// markdown ![keterangan](url) pada barisnya sendiri (upload dari
// Studio Materi atau URL) dan dirender reader di antara paragraf.

/** Satu blok isi bagian: paragraf teks atau gambar sisipan. */
export type MateriBlock =
  | { type: "text"; text: string }
  | { type: "image"; url: string; alt: string };

export interface MateriSection {
  /** Nomor bagian, mulai 1. */
  number: number;
  title: string;
  blocks: MateriBlock[];
  /** Paragraf teks saja (tanpa gambar), untuk hitungan/judul. */
  paragraphs: string[];
  wordCount: number;
}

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

/** Judul bagian dari satu baris, atau null bila baris isi biasa. */
function headingTitle(line: string): string | null {
  const trimmed = line.trim();
  const heading = HEADING_RE.exec(trimmed);
  if (heading) return heading[1].trim();
  const bold = BOLD_LINE_RE.exec(trimmed);
  // Baris **tebal** pendek sendirian = judul; kalimat tebal
  // panjang tetap isi.
  if (bold && bold[1].trim().length <= 80) return bold[1].trim();
  return null;
}

/** Judul turunan dari kalimat pertama paragraf pembuka. */
function derivedTitle(paragraph: string, fallback: string): string {
  const plain = paragraph
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/\*([^*]+)\*/g, "$1")
    .trim();
  const firstSentence = plain.split(/(?<=[.!?])\s+/)[0]?.trim() ?? "";
  const title = firstSentence.replace(/[.!?]+$/, "").trim();
  if (!title) return fallback;
  if (title.length <= 64) return title;
  const cut = title.slice(0, 64);
  const lastSpace = cut.lastIndexOf(" ");
  return `${(lastSpace > 24 ? cut.slice(0, lastSpace) : cut).trim()}…`;
}

interface RawSection {
  title: string | null;
  blocks: MateriBlock[];
}

function textBlocks(section: RawSection): string[] {
  return section.blocks
    .filter((b): b is Extract<MateriBlock, { type: "text" }> => b.type === "text")
    .map((b) => b.text);
}

function sectionWords(section: RawSection): number {
  return textBlocks(section).reduce((sum, p) => sum + countWords(p), 0);
}

function pushBlock(raw: RawSection[], block: MateriBlock) {
  if (raw.length === 0) raw.push({ title: null, blocks: [] });
  raw[raw.length - 1].blocks.push(block);
}

/** Pecah satu blok teks jadi blok paragraf/gambar per baris gambar. */
function pushContent(raw: RawSection[], content: string) {
  let buffer: string[] = [];
  const flush = () => {
    const text = buffer.join("\n").trim();
    if (text) pushBlock(raw, { type: "text", text });
    buffer = [];
  };
  for (const line of content.split("\n")) {
    const image = parseMateriImageLine(line);
    if (image) {
      flush();
      pushBlock(raw, image);
    } else {
      buffer.push(line);
    }
  }
  flush();
}

/**
 * Pecah body artikel jadi bagian-bagian baca.
 *
 * - Ada heading: satu bagian per heading; isi sebelum heading
 *   pertama jadi "Pengantar".
 * - Tanpa heading dan paragraf sedikit (<= 8): satu paragraf
 *   satu bagian, judul dari kalimat pembukanya (pola materi
 *   seed: tiap paragraf satu poin, terakhir latihan). Gambar
 *   sisipan menempel pada bagian paragraf sebelumnya (atau
 *   bagian pertama bila gambar membuka isi).
 * - Tanpa heading dan paragraf banyak: kelompokkan sampai
 *   sekitar 400 kata per bagian.
 * - Bagian berheading yang sangat panjang (> 900 kata) dipecah
 *   lagi per kelompok paragraf, judul lanjutannya diberi
 *   penanda (2), (3), dst.
 */
export function splitMateriSections(
  body: string | null | undefined,
): MateriSection[] {
  const text = (body ?? "").replace(/\r\n?/g, "\n").trim();
  if (!text) return [];

  const blocks = text
    .split(/\n{2,}/)
    .map((b) => b.trim())
    .filter(Boolean);

  // Blok bisa berisi heading + isi dalam satu blok (heading di
  // baris pertama tanpa baris kosong sesudahnya).
  const raw: RawSection[] = [];
  let sawHeading = false;
  for (const block of blocks) {
    const lines = block.split("\n");
    const firstTitle = headingTitle(lines[0]);
    if (firstTitle !== null && lines.length > 1) {
      sawHeading = true;
      raw.push({ title: firstTitle, blocks: [] });
      const rest = lines.slice(1).join("\n").trim();
      if (rest) pushContent(raw, rest);
      continue;
    }
    if (firstTitle !== null) {
      sawHeading = true;
      raw.push({ title: firstTitle, blocks: [] });
      continue;
    }
    pushContent(raw, block);
  }

  const filled = raw.filter((s) => s.blocks.length > 0);
  if (filled.length === 0) return [];

  let grouped: RawSection[];
  if (sawHeading) {
    grouped = filled;
  } else if (textBlocks(filled[0]).length <= 8) {
    // Satu paragraf satu bagian; gambar menempel ke bagian
    // paragraf sebelumnya, gambar pembuka ke bagian pertama.
    grouped = [];
    let pendingImages: MateriBlock[] = [];
    for (const block of filled[0].blocks) {
      if (block.type === "image") {
        if (grouped.length > 0) grouped[grouped.length - 1].blocks.push(block);
        else pendingImages.push(block);
        continue;
      }
      grouped.push({ title: null, blocks: [...pendingImages, block] });
      pendingImages = [];
    }
    if (grouped.length === 0 && pendingImages.length > 0) {
      grouped.push({ title: null, blocks: pendingImages });
    }
  } else {
    grouped = [];
    let current: RawSection = { title: null, blocks: [] };
    let words = 0;
    for (const block of filled[0].blocks) {
      current.blocks.push(block);
      if (block.type === "text") words += countWords(block.text);
      if (words >= 400) {
        grouped.push(current);
        current = { title: null, blocks: [] };
        words = 0;
      }
    }
    if (current.blocks.length > 0) grouped.push(current);
  }

  // Pecah bagian berheading yang kepanjangan supaya satu bagian
  // tetap nyaman dibaca sekali duduk.
  const split: RawSection[] = [];
  for (const section of grouped) {
    const words = sectionWords(section);
    if (!section.title || words <= 900 || textBlocks(section).length < 2) {
      split.push(section);
      continue;
    }
    let part = 1;
    let current: RawSection = { title: section.title, blocks: [] };
    let currentWords = 0;
    for (const block of section.blocks) {
      current.blocks.push(block);
      if (block.type === "text") currentWords += countWords(block.text);
      if (currentWords >= 600) {
        split.push(current);
        part += 1;
        current = {
          title: `${section.title} (${part})`,
          blocks: [],
        };
        currentWords = 0;
      }
    }
    if (current.blocks.length > 0) split.push(current);
  }

  return split.map((section, index) => {
    const paragraphs = textBlocks(section);
    return {
      number: index + 1,
      title:
        section.title ??
        (sawHeading
          ? "Pengantar"
          : derivedTitle(paragraphs[0] ?? "", `Bagian ${index + 1}`)),
      blocks: section.blocks,
      paragraphs,
      wordCount: sectionWords(section),
    };
  });
}

export function materiTotalWords(sections: MateriSection[]): number {
  return sections.reduce((sum, s) => sum + s.wordCount, 0);
}

/** Label daftar bagian ala bab: "Bagian 1 - Judul". */
export function formatBagianTitle(section: MateriSection): string {
  return `Bagian ${section.number} - ${section.title}`;
}
