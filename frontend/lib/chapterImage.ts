// frontend/lib/chapterImage.ts — gambar dalam bab AKSPEN
// (upload penulis ke Cloudflare R2 lewat backend, 2026-12-28).
//
// Format tersimpan: satu baris blok tersendiri
//   ![caption](https://media.akspenrusa.my.id/chapters/<32hex>.webp)
//   ![caption](https://media.akspenrusa.my.id/chapters/<32hex>.webp "65%")
// Ukuran tampil = persen lebar teks di title markdown
// (10-100, slider manual di editor; preset Kecil 40 / Sedang
// 65 / Besar 85 / Penuh 100 hanya shortcut). Tanpa title =
// 85% (default "besar", lebar teks nyaman) — baris lama tanpa
// ukuran tetap sah. Persen di luar 10-100 di-clamp ke batas
// terdekat; title bentuk lain bukan baris gambar.
// Caption boleh kosong: ![](url). HANYA host + path persis itu
// yang diakui gambar; URL host lain / bentuk lain tetap teks
// biasa (anti hotlink + anti XSS: tidak ada URL bebas yang
// pernah jadi <img src>). Parser bloknya di lib/formatChapter.tsx,
// DOM editor di lib/writeEditor.ts; modul ini murni supaya
// kontraknya teruji node --test (lib/chapterImage.test.ts).
//
// Kontrak backend (dikerjakan paralel, jangan diubah sepihak):
// - POST /api/v1/author/chapter-image-upload, multipart field
//   "image" -> 201 {image_url}; belum dikonfigurasi -> 503
//   code image_storage_not_configured; input maks 8MB; hasil
//   WebP terkompres; maks 10 gambar/bab (server 400
//   too_many_chapter_images saat bab disimpan).
// - GET/PUT /api/v1/admin/akspen-r2-config (super_admin saja).

export const CHAPTER_IMAGE_PUBLIC_BASE_URL =
  "https://media.akspenrusa.my.id";
export const CHAPTER_IMAGE_MAX_BYTES = 8 * 1024 * 1024;
export const CHAPTER_IMAGE_MAX_PER_CHAPTER = 10;
export const CHAPTER_IMAGE_ACCEPT =
  "image/jpeg,image/png,image/webp";
export const CHAPTER_IMAGE_CAPTION_MAX = 200;
/** Ukuran tampil gambar: persen lebar kolom teks. */
export const CHAPTER_IMAGE_SIZE_MIN = 10;
export const CHAPTER_IMAGE_SIZE_MAX = 100;
export const CHAPTER_IMAGE_SIZE_DEFAULT = 85;
export const CHAPTER_IMAGE_SIZE_PRESETS = [
  { label: "Kecil", percent: 40 },
  { label: "Sedang", percent: 65 },
  { label: "Besar", percent: 85 },
  { label: "Penuh", percent: 100 },
] as const;

/** Clamp ukuran ke 10-100 (bulat); bukan angka -> default 85. */
export function clampChapterImageSize(value: number): number {
  if (!Number.isFinite(value)) return CHAPTER_IMAGE_SIZE_DEFAULT;
  return Math.min(
    CHAPTER_IMAGE_SIZE_MAX,
    Math.max(CHAPTER_IMAGE_SIZE_MIN, Math.round(value)),
  );
}

const CHAPTER_IMAGE_TYPES: readonly string[] = [
  "image/jpeg",
  "image/png",
  "image/webp",
];

/**
 * Baris gambar yang sah, persis: caption tanpa kurung siku
 * (boleh kosong), URL https host media AKSPEN, path
 * /chapters/<32 hex kecil>.webp, tanpa query/fragment/ekstra.
 * Apa pun di luar itu bukan gambar.
 */
export const CHAPTER_IMAGE_LINE_RE =
  /^!\[([^\[\]]*)\]\((https:\/\/media\.akspenrusa\.my\.id\/chapters\/[0-9a-f]{32}\.webp)(?:\s+"(\d{1,3})%")?\)$/;

export interface ChapterImageRef {
  imageUrl: string;
  caption: string;
  /** Persen lebar teks 10-100; tanpa title di baris = 85. */
  sizePercent: number;
}

/** Parse satu baris tersimpan; null bila bukan baris gambar sah. */
export function parseChapterImageLine(
  line: string,
): ChapterImageRef | null {
  const match = CHAPTER_IMAGE_LINE_RE.exec(line.trim());
  if (!match) return null;
  return {
    caption: match[1].trim(),
    imageUrl: match[2],
    sizePercent:
      match[3] === undefined
        ? CHAPTER_IMAGE_SIZE_DEFAULT
        : clampChapterImageSize(Number.parseInt(match[3], 10)),
  };
}

export function isChapterImageLine(line: string): boolean {
  return CHAPTER_IMAGE_LINE_RE.test(line.trim());
}

/** URL hasil upload sah dipakai sebagai gambar bab? */
export function isChapterImageUrl(url: string): boolean {
  return parseChapterImageLine(`![](${url.trim()})`) !== null;
}

/** Caption aman disimpan: satu baris, tanpa kurung siku. */
export function sanitizeChapterImageCaption(caption: string): string {
  return caption
    .replace(/[\[\]\r\n]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, CHAPTER_IMAGE_CAPTION_MAX)
    .trim();
}

/**
 * Baris tersimpan untuk gambar. Caption kosong -> ![](url)
 * (keputusan konsisten parser+render: tanpa caption tidak ada
 * figcaption, alt jatuh ke "Gambar dalam cerita").
 * Null bila URL bukan URL gambar bab yang sah — pemanggil
 * tidak boleh menyisipkan apa pun ke bab dalam kasus itu.
 */
export function chapterImageLine(
  imageUrl: string,
  caption = "",
  sizePercent: number = CHAPTER_IMAGE_SIZE_DEFAULT,
): string | null {
  const url = imageUrl.trim();
  if (!isChapterImageUrl(url)) return null;
  const size = clampChapterImageSize(sizePercent);
  // Default 85 ditulis tanpa title: baris tetap bersih dan
  // identik dengan format sebelum fitur ukuran ada.
  const title =
    size === CHAPTER_IMAGE_SIZE_DEFAULT ? "" : ` "${size}%"`;
  return `![${sanitizeChapterImageCaption(caption)}](${url}${title})`;
}

/** Jumlah gambar sah dalam body bab (satu baris = satu gambar). */
export function countChapterImages(body: string): number {
  let count = 0;
  for (const line of body.split("\n")) {
    if (isChapterImageLine(line)) count += 1;
  }
  return count;
}

/**
 * Validasi klien sebelum upload. Pesan Indonesian siap tampil,
 * null = boleh jalan. `currentCount` = gambar yang sudah ada
 * di bab aktif.
 */
export function validateChapterImageFile(
  file: { size: number; type: string },
  currentCount: number,
): string | null {
  if (currentCount >= CHAPTER_IMAGE_MAX_PER_CHAPTER) {
    return `Bab ini sudah punya ${CHAPTER_IMAGE_MAX_PER_CHAPTER} gambar, batas maksimal per bab. Hapus salah satu dulu kalau mau mengganti.`;
  }
  if (!CHAPTER_IMAGE_TYPES.includes(file.type)) {
    return "Format gambar harus JPG, PNG, atau WebP.";
  }
  if (file.size <= 0) {
    return "File gambar kosong atau rusak. Pilih gambar lain.";
  }
  if (file.size > CHAPTER_IMAGE_MAX_BYTES) {
    return "Gambar terlalu besar. Maksimal 8 MB per gambar.";
  }
  return null;
}

export interface ChapterImageErrorLike {
  status?: number;
  code?: string;
  message?: string;
}

/**
 * Pesan Indonesian untuk error penyimpanan gambar (R2) dari
 * backend, atau null bila errornya bukan urusan penyimpanan.
 * Dipakai semua UI upload (cover/avatar/hero/pengumuman/
 * materi/post/gambar bab) + ApiError terpusat: pesan backend
 * mentah — yang bisa membawa URL endpoint R2 — tidak pernah
 * diteruskan ke layar.
 * - 502 image_storage_failed: R2 terkonfigurasi tapi gagal
 *   menyimpan (key salah, bucket/domain bermasalah, jaringan).
 * - 503 image_storage_not_configured: keys belum diisi admin.
 */
export function imageStorageErrorMessage(err: unknown): string | null {
  const e = (err && typeof err === "object" ? err : {}) as {
    status?: unknown;
    code?: unknown;
    data?: unknown;
  };
  const data =
    e.data && typeof e.data === "object"
      ? (e.data as Record<string, unknown>)
      : {};
  const code =
    typeof e.code === "string"
      ? e.code
      : typeof data.error === "string"
        ? data.error
        : "";
  if (code === "image_storage_failed") {
    return "Penyimpanan gambar lagi bermasalah, gambar belum tersimpan. Coba lagi sebentar; kalau tetap gagal, hubungi admin AKSPEN.";
  }
  if (code === "image_storage_not_configured") {
    return "Penyimpanan gambar belum dikonfigurasi admin. Hubungi admin AKSPEN.";
  }
  return null;
}

/**
 * Pesan error upload yang jelas untuk penulis. 503 dari
 * backend = penyimpanan belum dikonfigurasi admin (timeout
 * klien juga 503 tapi code "timeout", itu bukan ini).
 */
export function chapterImageUploadErrorMessage(
  err: ChapterImageErrorLike,
): string {
  const storage = imageStorageErrorMessage(err);
  if (storage) return storage;
  if (err.status === 503 && err.code !== "timeout") {
    return "Penyimpanan gambar belum dikonfigurasi admin. Hubungi admin AKSPEN.";
  }
  if (err.code === "too_many_chapter_images") {
    return `Bab ini sudah punya ${CHAPTER_IMAGE_MAX_PER_CHAPTER} gambar, batas maksimal per bab. Hapus salah satu dulu kalau mau mengganti.`;
  }
  if (
    err.status === 413 ||
    err.code === "image_too_large" ||
    err.code === "file_too_large" ||
    err.code === "payload_too_large"
  ) {
    return "Gambar terlalu besar. Maksimal 8 MB per gambar.";
  }
  if (
    err.status === 415 ||
    err.code === "unsupported_image_type" ||
    err.code === "invalid_image"
  ) {
    return "Format gambar harus JPG, PNG, atau WebP.";
  }
  if (err.status === 401 || err.status === 403) {
    return "Sesi berakhir. Masuk lagi, lalu coba unggah gambarnya.";
  }
  if (err.code === "timeout") {
    return "Unggahan terlalu lama. Periksa koneksi, lalu coba lagi.";
  }
  const message = (err.message ?? "").trim();
  // Pesan backend Indonesian diteruskan; code mesin mentah dan
  // pesan yang membawa URL mentah (endpoint penyimpanan) tidak.
  if (
    message &&
    !/^[a-z0-9_]+$/.test(message) &&
    !/https?:\/\//i.test(message)
  ) {
    return message;
  }
  return "Gambar gagal diunggah. Coba lagi.";
}

// ---------------------------------------------------------------------------
// Konfigurasi R2 panel admin (super_admin)
// ---------------------------------------------------------------------------

export const R2_DEFAULT_BUCKET = "akspen";
export const R2_DEFAULT_PUBLIC_BASE_URL = CHAPTER_IMAGE_PUBLIC_BASE_URL;

export interface AkspenR2Config {
  accountId: string;
  bucket: string;
  publicBaseUrl: string;
  accessKeyConfigured: boolean;
  secretKeyConfigured: boolean;
  configured: boolean;
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object"
    ? (value as Record<string, unknown>)
    : {};
}

function asString(value: unknown): string {
  return typeof value === "string" ? value : "";
}

/**
 * Respons GET/PUT config -> bentuk form. Null bila respons
 * tidak membawa field config sama sekali (form tidak boleh
 * dibuka menimpa konfigurasi asli dengan default, pola
 * Konfigurasi AI). Bucket/domain kosong di server ditampilkan
 * sebagai default yang memang dipakai.
 */
export function normalizeAkspenR2Config(
  raw: unknown,
): AkspenR2Config | null {
  const root = asRecord(raw);
  // Sebagian endpoint membungkus {config: {...}}; terima dua-duanya.
  const data =
    root.config && typeof root.config === "object"
      ? asRecord(root.config)
      : root;
  const known = [
    "account_id",
    "bucket",
    "public_base_url",
    "access_key_configured",
    "secret_key_configured",
    "configured",
  ];
  if (!known.some((key) => key in data)) return null;
  const accessKeyConfigured = data.access_key_configured === true;
  const secretKeyConfigured = data.secret_key_configured === true;
  const accountId = asString(data.account_id).trim();
  return {
    accountId,
    bucket: asString(data.bucket).trim() || R2_DEFAULT_BUCKET,
    publicBaseUrl:
      asString(data.public_base_url).trim() ||
      R2_DEFAULT_PUBLIC_BASE_URL,
    accessKeyConfigured,
    secretKeyConfigured,
    configured:
      typeof data.configured === "boolean"
        ? data.configured
        : Boolean(
            accountId && accessKeyConfigured && secretKeyConfigured,
          ),
  };
}

export interface AkspenR2ConfigInput {
  accountId: string;
  bucket: string;
  publicBaseUrl: string;
  /** Write-only: kosong = pertahankan key lama. */
  accessKeyId: string;
  secretAccessKey: string;
  clearKeys?: boolean;
}

/** Body PUT persis kontrak backend. */
export function buildAkspenR2ConfigPayload(
  input: AkspenR2ConfigInput,
): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    account_id: input.accountId.trim(),
    bucket: input.bucket.trim() || R2_DEFAULT_BUCKET,
    public_base_url:
      input.publicBaseUrl.trim().replace(/\/+$/, "") ||
      R2_DEFAULT_PUBLIC_BASE_URL,
    access_key_id: input.accessKeyId.trim(),
    secret_access_key: input.secretAccessKey.trim(),
  };
  if (input.clearKeys) payload.clear_keys = true;
  return payload;
}

/**
 * Validasi form config sebelum PUT. Pesan Indonesian, null =
 * boleh simpan. Key baru boleh kosong (pertahankan lama /
 * belum diisi); yang wajib masuk akal hanya field tampil.
 */
export function validateAkspenR2ConfigInput(
  input: AkspenR2ConfigInput,
): string | null {
  if (!input.accountId.trim()) {
    return "Account ID Cloudflare wajib diisi.";
  }
  if (/\s/.test(input.accountId.trim())) {
    return "Account ID tidak boleh mengandung spasi.";
  }
  const bucket = input.bucket.trim();
  if (bucket && !/^[a-z0-9][a-z0-9.-]*[a-z0-9]$/.test(bucket)) {
    return "Nama bucket hanya huruf kecil, angka, titik, dan tanda hubung.";
  }
  const base = input.publicBaseUrl.trim();
  if (base && !/^https:\/\/[^\s/]+(?:\/[^\s]*)?$/.test(base)) {
    return "Domain publik harus diawali https:// dan tanpa spasi.";
  }
  return null;
}

// ---------------------------------------------------------------------------
// Migrasi gambar lama ke R2 (panel admin, super_admin)
// ---------------------------------------------------------------------------
//
// Kontrak backend (dikerjakan paralel, jangan diubah sepihak):
// - GET /api/v1/admin/akspen-r2-migrate
//     -> {configured, local_refs}
// - POST /api/v1/admin/akspen-r2-migrate {dry_run: boolean}
//     -> {dry_run, scanned, copied, updated, skipped, failed}
// - Belum terkonfigurasi -> 503 image_storage_not_configured.
// Migrasi aman: file disalin ke R2 + diverifikasi dulu, baru
// referensi di database diganti; file lokal lama tidak dihapus.
// Backend memproses maks 50 referensi per POST, jadi panel
// mengulang POST {dry_run:false} per batch sampai GET
// local_refs = 0 (dry-run tetap sekali POST).

export interface AkspenR2MigrateStatus {
  configured: boolean;
  /** Referensi gambar lokal (/uploads/...) yang masih tersisa. */
  localRefs: number;
}

export interface AkspenR2MigrateReport {
  dryRun: boolean;
  scanned: number;
  copied: number;
  updated: number;
  skipped: number;
  failed: number;
  /** Alasan gagal aman tampil dari backend, mis. r2_accessdenied. */
  error?: string;
}

function asCount(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0
    ? Math.floor(value)
    : 0;
}

/** Respons GET status migrasi; null bila bentuknya asing. */
export function normalizeAkspenR2MigrateStatus(
  raw: unknown,
): AkspenR2MigrateStatus | null {
  const data = asRecord(raw);
  if (!("configured" in data) && !("local_refs" in data)) return null;
  return {
    configured: data.configured === true,
    localRefs: asCount(data.local_refs),
  };
}

/**
 * Batas aman loop migrasi per klik: 100 batch x maks 50
 * referensi = 5.000 referensi. Lewat itu panel berhenti dan
 * admin menekan Migrasi Sekarang lagi untuk melanjutkan,
 * supaya loop tidak pernah jalan tanpa ujung.
 */
export const AKSPEN_R2_MIGRATE_MAX_BATCHES = 100;

/** Akumulasi laporan antar-batch migrasi (semua angka dijumlah). */
export function addAkspenR2MigrateReport(
  total: AkspenR2MigrateReport | null,
  batch: AkspenR2MigrateReport,
): AkspenR2MigrateReport {
  if (!total) return { ...batch };
  return {
    dryRun: batch.dryRun,
    scanned: total.scanned + batch.scanned,
    copied: total.copied + batch.copied,
    updated: total.updated + batch.updated,
    skipped: total.skipped + batch.skipped,
    failed: total.failed + batch.failed,
    error: total.error || batch.error,
  };
}

export type AkspenR2MigrateLoopStep =
  | "selesai"
  | "lanjut"
  | "berhenti-tanpa-salinan"
  | "batas-batch";

/**
 * Keputusan sesudah satu batch migrasi beneran:
 * - localRefs 0 = selesai, semua sudah R2 (menang atas
 *   copied 0, mis. memang tidak ada sisa sejak awal).
 * - batch copied 0 tapi sisa masih ada = referensi tersisa
 *   kemungkinan gagal permanen; berhenti, jangan loop terus.
 * - batch ke-100 tercapai = berhenti di batas aman.
 * - selain itu lanjut batch berikutnya.
 */
export function akspenR2MigrateLoopStep(input: {
  batchCopied: number;
  localRefs: number;
  batchesRun: number;
  maxBatches?: number;
}): AkspenR2MigrateLoopStep {
  if (input.localRefs <= 0) return "selesai";
  if (input.batchCopied <= 0) return "berhenti-tanpa-salinan";
  if (input.batchesRun >= (input.maxBatches ?? AKSPEN_R2_MIGRATE_MAX_BATCHES)) {
    return "batas-batch";
  }
  return "lanjut";
}

/** Respons POST migrasi (dry-run / jalan); null bila asing. */
export function normalizeAkspenR2MigrateReport(
  raw: unknown,
): AkspenR2MigrateReport | null {
  const data = asRecord(raw);
  const known = ["dry_run", "scanned", "copied", "updated", "skipped", "failed"];
  if (!known.some((key) => key in data)) return null;
  return {
    dryRun: data.dry_run === true,
    scanned: asCount(data.scanned),
    copied: asCount(data.copied),
    updated: asCount(data.updated),
    skipped: asCount(data.skipped),
    failed: asCount(data.failed),
    error: typeof data.error === "string" ? data.error : undefined,
  };
}

/**
 * Pesan error migrasi yang jelas untuk admin. 503 = keys R2
 * belum diisi; pesan backend mentah/URL tidak diteruskan.
 */
export function akspenR2MigrateErrorMessage(err: unknown): string {
  const storage = imageStorageErrorMessage(err);
  if (storage) {
    return storage.startsWith("Penyimpanan gambar belum dikonfigurasi")
      ? "Penyimpanan gambar belum terkonfigurasi. Isi Account ID, Access Key, dan Secret R2 dulu, lalu coba lagi."
      : "Migrasi gambar gagal di penyimpanan R2. Periksa key, bucket, dan domain publik, lalu coba lagi.";
  }
  const e = (err && typeof err === "object" ? err : {}) as {
    status?: unknown;
  };
  if (e.status === 401 || e.status === 403) {
    return "Migrasi gambar hanya untuk Super User.";
  }
  return "Migrasi gambar belum bisa dijalankan. Coba lagi sebentar.";
}
