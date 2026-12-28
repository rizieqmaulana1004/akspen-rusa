// Materi AKSPEN RUSA: satu artikel utuh (Rizieq, 2026-12-25:
// "halaman baca materi jangan di pisah pisah bagian kek bab
// gitulah. bikin kek artikel aja"). Body teks polos admin
// dirender berurutan: paragraf, subjudul (heading markdown
// # / ## / ### atau baris **tebal** pendek sendirian), dan
// gambar sisipan markdown ![keterangan](url) di barisnya
// sendiri. Ukuran tampil gambar = persen lebar teks di title
// markdown, sama persis bab novel: ![keterangan](url "65%")
// (10-100, slider manual di editor; preset hanya shortcut).
// Tanpa title = 100% (gambar materi lama tampil full width,
// tampilannya tidak berubah — beda dari bab yang default 85%).
// Tidak ada pemisahan bagian/bab di sisi pembaca maupun
// editor Studio Materi: editornya tersegmentasi teks/gambar
// (splitMateriEditorSegments di bawah) supaya gambar tampil
// inline beneran, bukan markdown/URL mentah.

import {
  CHAPTER_IMAGE_SIZE_MAX,
  CHAPTER_IMAGE_SIZE_MIN,
} from "./chapterImage.ts";

/** Ukuran tampil gambar materi: persen lebar kolom teks. */
export const MATERI_IMAGE_SIZE_MIN = CHAPTER_IMAGE_SIZE_MIN;
export const MATERI_IMAGE_SIZE_MAX = CHAPTER_IMAGE_SIZE_MAX;
/** Tanpa title persen = full width, seperti tampilan lama. */
export const MATERI_IMAGE_SIZE_DEFAULT = 100;

/** Clamp ukuran ke 10-100 (bulat); bukan angka -> default 100. */
export function clampMateriImageSize(value: number): number {
  if (!Number.isFinite(value)) return MATERI_IMAGE_SIZE_DEFAULT;
  return Math.min(
    MATERI_IMAGE_SIZE_MAX,
    Math.max(MATERI_IMAGE_SIZE_MIN, Math.round(value)),
  );
}

/** Satu blok isi artikel: subjudul, paragraf, atau gambar. */
export type MateriBlock =
  | { type: "heading"; text: string }
  | { type: "text"; text: string }
  | { type: "list"; items: string[]; ordered: boolean }
  | { type: "quote"; text: string }
  | { type: "image"; url: string; alt: string; sizePercent: number };

/** Penulis materi selalu admin; API tidak menyimpan nama penulis. */
export const MATERI_AUTHOR = "Admin AKSPEN RUSA";

export function countWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).length;
}

const HEADING_RE = /^#{1,3}\s+(.+)$/;
const BOLD_LINE_RE = /^\*\*(.+)\*\*$/;
// Title persen opsional persis pola bab: "65%". Title bentuk
// lain bukan gambar (tetap teks literal), URL tidak dilonggarkan.
const IMAGE_LINE_RE = /^!\[([^\]]*)\]\(([^)\s]+)(?:\s+"(\d{1,3})%")?\)$/;
const IMAGE_INLINE_RE = /!\[([^\]]*)\]\(([^)\s]+)(?:\s+"(\d{1,3})%")?\)/g;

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
  return {
    type: "image",
    alt: match[1].trim(),
    url: match[2],
    sizePercent:
      match[3] === undefined
        ? MATERI_IMAGE_SIZE_DEFAULT
        : clampMateriImageSize(Number.parseInt(match[3], 10)),
  };
}

/**
 * Baris tersimpan untuk gambar materi. Ukuran 100 ditulis
 * tanpa title: identik format lama sebelum fitur ukuran ada.
 * Alt dibersihkan dari kurung siku/baris baru supaya barisnya
 * selalu terbaca balik sebagai gambar yang sama.
 */
export function materiImageLine(
  alt: string,
  url: string,
  sizePercent: number = MATERI_IMAGE_SIZE_DEFAULT,
): string {
  const cleanAlt = alt
    .replace(/[\[\]\r\n]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const size = clampMateriImageSize(sizePercent);
  const title = size === MATERI_IMAGE_SIZE_DEFAULT ? "" : ` "${size}%"`;
  return `![${cleanAlt}](${url.trim()}${title})`;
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
          sizePercent:
            match[3] === undefined
              ? MATERI_IMAGE_SIZE_DEFAULT
              : clampMateriImageSize(Number.parseInt(match[3], 10)),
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
  return mergeSplitWordAroundImage(blocks);
}

/**
 * Gambar sisipan yang disisipkan admin di tengah kata
 * ("Batas pen" + gambar + "getahuan…") memotong kata jadi dua
 * paragraf. Bila teks sebelum gambar berakhir huruf dan teks
 * sesudahnya mulai huruf kecil (lanjutan kata/kalimat yang
 * sama), gabungkan jadi satu paragraf utuh dan gambar pindah
 * sesudahnya: kata tidak kepotong, gambar tetap tampil.
 */
function mergeSplitWordAroundImage(blocks: MateriBlock[]): MateriBlock[] {
  const out: MateriBlock[] = [];
  for (let i = 0; i < blocks.length; i++) {
    const prev = out[out.length - 1];
    const cur = blocks[i];
    const next = blocks[i + 1];
    if (
      prev?.type === "text" &&
      cur.type === "image" &&
      next?.type === "text" &&
      /[\p{L}]$/u.test(prev.text.trim()) &&
      /^[\p{Ll}]/u.test(next.text.trim())
    ) {
      const before = prev.text.trimEnd();
      const after = next.text.trimStart();
      // Tanpa spasi bila memang satu kata terbelah; kalimat
      // yang berlanjut sesudah tanda baca tetap berjarak.
      const joined = /[.!?…:;,]$/.test(before)
        ? `${before} ${after}`
        : `${before}${after}`;
      out[out.length - 1] = { type: "text", text: joined };
      out.push(cur);
      i++; // teks sesudah gambar sudah tergabung
      continue;
    }
    out.push(cur);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Editor Studio Materi tersegmentasi: body dipecah potongan teks
// dan blok gambar supaya gambar tampil inline beneran di editor
// (figure bisa diklik buat scale), bukan markdown/URL mentah —
// konsisten editor bab novel. draft.body tetap sumber kebenaran:
// segmen selalu diturunkan dari body dan setiap edit segmen
// digabung balik jadi body markdown yang sama formatnya.
//
// Potongan teks menyimpan slice body apa adanya (termasuk baris
// kosong pemisah di tepinya), jadi gabung-balik identik untuk
// isi tanpa gambar dan stabil untuk isi bergambar: mengetik
// Enter di tepi segmen tidak ditelan normalisasi. Gambar yang
// jadi segmen persis gambar yang dirender parseMateriArticle
// (baris sendiri, atau nempel di baris paragraf biasa); gambar
// di dalam heading/daftar/kutipan tetap teks literal seperti
// di halaman baca, URL tidak aman juga tetap teks.

export type MateriEditorSegment =
  | { type: "text"; text: string }
  | { type: "image"; url: string; alt: string; sizePercent: number };

export function splitMateriEditorSegments(
  body: string,
): MateriEditorSegment[] {
  const normalized = body.replace(/\r\n?/g, "\n");
  const spans: {
    start: number;
    end: number;
    url: string;
    alt: string;
    sizePercent: number;
  }[] = [];
  let lineStart = 0;
  for (const rawLine of normalized.split("\n")) {
    const line = rawLine.trim();
    if (line) {
      const own = parseMateriImageLine(line);
      if (own?.type === "image") {
        const start = lineStart + rawLine.indexOf(line);
        spans.push({
          start,
          end: start + line.length,
          url: own.url,
          alt: own.alt,
          sizePercent: own.sizePercent,
        });
      } else if (
        !/^[-*]\s+/.test(line) &&
        !/^\d+[.)]\s+/.test(line) &&
        !line.startsWith("> ") &&
        headingTitle(line) === null
      ) {
        for (const match of rawLine.matchAll(IMAGE_INLINE_RE)) {
          if (!isSafeMateriImageUrl(match[2])) continue;
          spans.push({
            start: lineStart + match.index,
            end: lineStart + match.index + match[0].length,
            url: match[2],
            alt: match[1].trim(),
            sizePercent:
              match[3] === undefined
                ? MATERI_IMAGE_SIZE_DEFAULT
                : clampMateriImageSize(Number.parseInt(match[3], 10)),
          });
        }
      }
    }
    lineStart += rawLine.length + 1;
  }
  // Tanpa gambar: satu segmen teks utuh, body apa adanya.
  if (spans.length === 0) return [{ type: "text", text: body }];
  const segments: MateriEditorSegment[] = [];
  let cursor = 0;
  for (const span of spans) {
    segments.push({ type: "text", text: normalized.slice(cursor, span.start) });
    segments.push({
      type: "image",
      url: span.url,
      alt: span.alt,
      sizePercent: span.sizePercent,
    });
    cursor = span.end;
  }
  segments.push({ type: "text", text: normalized.slice(cursor) });
  return segments;
}

/** Segmen -> body markdown tersimpan (kebalikan split di atas). */
export function joinMateriEditorSegments(
  segments: MateriEditorSegment[],
): string {
  return segments
    .map((segment) =>
      segment.type === "text"
        ? segment.text
        : materiImageLine(segment.alt, segment.url, segment.sizePercent),
    )
    .join("");
}

/** Ubah ukuran satu segmen gambar; segmen lain tidak disentuh. */
export function setMateriEditorSegmentSize(
  segments: MateriEditorSegment[],
  index: number,
  sizePercent: number,
): MateriEditorSegment[] {
  return segments.map((segment, i) =>
    i === index && segment.type === "image"
      ? { ...segment, sizePercent: clampMateriImageSize(sizePercent) }
      : segment,
  );
}

/**
 * Hapus satu segmen gambar: teks tetangganya digabung dengan
 * pemisah paragraf wajar (baris kosong berlebih di bekas
 * gambar diringkas, kata yang tadinya terbelah gambar menyatu
 * lagi), isi lain tidak berubah.
 */
export function removeMateriEditorSegment(
  segments: MateriEditorSegment[],
  index: number,
): MateriEditorSegment[] {
  const target = segments[index];
  if (!target || target.type !== "image") return segments;
  const left = segments[index - 1];
  const right = segments[index + 1];
  const leftText = left?.type === "text" ? left.text : "";
  const rightText = right?.type === "text" ? right.text : "";
  let merged: string;
  if (!leftText.trim()) {
    merged = rightText.replace(/^\n+/, "");
  } else if (!rightText.trim()) {
    merged = leftText.replace(/\n+$/, "");
  } else if (/\n[ \t]*$/.test(leftText) || /^[ \t]*\n/.test(rightText)) {
    merged =
      leftText.replace(/[ \t]*\n[ \t\n]*$/, "\n\n") +
      rightText.replace(/^[ \t\n]*\n[ \t]*/, "");
  } else if (/[ \t]$/.test(leftText) || /^[ \t]/.test(rightText)) {
    merged = `${leftText.replace(/[ \t]+$/, "")} ${rightText.replace(/^[ \t]+/, "")}`;
  } else {
    merged = leftText + rightText;
  }
  return [
    ...segments.slice(0, Math.max(0, index - 1)),
    { type: "text", text: merged },
    ...segments.slice(index + 2),
  ];
}

/**
 * Sisip gambar hasil unggah ke body di posisi kursor. Kursor
 * di tengah kata: sisipan digeser ke akhir paragraf supaya
 * kata tidak terbelah gambar. Mengembalikan body baru +
 * indeks segmen gambarnya (buat langsung terpilih/panel
 * ukuran terbuka di editor).
 */
export function insertMateriImage(
  body: string,
  url: string,
  at: number,
): { body: string; segmentIndex: number } {
  let pos = Math.min(Math.max(at, 0), body.length);
  const before = body[pos - 1] ?? "";
  const after = body[pos] ?? "";
  if (before && after && !/\s/.test(before) && !/\s/.test(after)) {
    const paragraphEnd = body.indexOf("\n\n", pos);
    pos = paragraphEnd === -1 ? body.length : paragraphEnd;
  }
  const next = `${body.slice(0, pos)}\n\n${materiImageLine("Gambar materi", url)}\n\n${body.slice(pos)}`;
  const segments = splitMateriEditorSegments(next);
  let offset = 0;
  let segmentIndex = -1;
  segments.forEach((segment, i) => {
    const length =
      segment.type === "text"
        ? segment.text.length
        : materiImageLine(segment.alt, segment.url, segment.sizePercent)
            .length;
    if (
      segmentIndex === -1 &&
      segment.type === "image" &&
      segment.url === url &&
      offset >= pos
    ) {
      segmentIndex = i;
    }
    offset += length;
  });
  return { body: next, segmentIndex };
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

/**
 * Kata dari body mentah, dihitung lewat blok artikel yang sama
 * dengan halaman detail/baca (penanda markdown, gambar, dan
 * daftar tidak ikut terhitung): durasi kartu, detail, dan baca
 * selalu sama karena satu jalur hitung.
 */
export function materiBodyWordCount(body: string | null | undefined): number {
  if (!body) return 0;
  // Markdown gambar bukan kata isi, URL apa pun: gambar URL
  // tidak aman memang tidak dirender (tetap teks literal di
  // artikel), tapi sintaks ![alt](url)-nya tidak boleh ikut
  // menggelembungkan durasi baca.
  return materiWordCount(
    parseMateriArticle(body.replace(IMAGE_INLINE_RE, "")),
  );
}

/**
 * Kelompok chip klasifikasi detail materi: Tipe, Tema, Level,
 * Kata Kunci. Nilai yang sama (tanpa peduli huruf besar/kecil)
 * hanya tampil sekali, di kelompok pertamanya; semua chip
 * menuju satu jalur Filter /materi.
 */
export interface MateriChipGroup {
  label: string;
  chips: { label: string; href: string }[];
}

export function materiClassificationGroups(m: {
  typeLabel?: string | null;
  theme?: string | null;
  level?: string | null;
  keywords?: string[] | null;
}): MateriChipGroup[] {
  const seen = new Set<string>();
  const take = (value: string | null | undefined): string | null => {
    const label = (value ?? "").trim();
    if (!label) return null;
    const key = label.toLocaleLowerCase("id");
    if (seen.has(key)) return null;
    seen.add(key);
    return label;
  };
  const groups: MateriChipGroup[] = [];
  const add = (label: string, param: string, values: (string | null | undefined)[]) => {
    const chips = values
      .map(take)
      .filter((v): v is string => v !== null)
      .map((v) => ({ label: v, href: `/materi?${param}=${encodeURIComponent(v)}` }));
    if (chips.length > 0) groups.push({ label, chips });
  };
  add("Tipe", "tipe", [m.typeLabel]);
  add("Tema", "tema", [m.theme]);
  add("Level", "level", [m.level]);
  add("Kata Kunci", "q", m.keywords ?? []);
  return groups;
}
