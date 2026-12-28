// Gambar dalam bab (R2): parser ketat host+path, batas
// upload, pemetaan error, config admin, dan wiring
// format/render/editor/admin.
// Run: node --test lib/chapterImage.test.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import {
  addAkspenR2MigrateReport,
  AKSPEN_R2_MIGRATE_MAX_BATCHES,
  akspenR2MigrateErrorMessage,
  akspenR2MigrateLoopStep,
  imageStorageErrorMessage,
  normalizeAkspenR2MigrateReport,
  normalizeAkspenR2MigrateStatus,
  CHAPTER_IMAGE_MAX_BYTES,
  buildAkspenR2ConfigPayload,
  chapterImageLine,
  chapterImageUploadErrorMessage,
  countChapterImages,
  isChapterImageLine,
  isChapterImageUrl,
  normalizeAkspenR2Config,
  parseChapterImageLine,
  sanitizeChapterImageCaption,
  validateAkspenR2ConfigInput,
  validateChapterImageFile,
  clampChapterImageSize,
  CHAPTER_IMAGE_SIZE_DEFAULT,
  CHAPTER_IMAGE_SIZE_PRESETS,
} from "./chapterImage.ts";
import { escapeParagraphSlots, isEscapeBlockKind } from "./editorEscape.ts";
import { defaultAlignForKind } from "./alignment.ts";

const read = (rel: string) =>
  readFileSync(join(import.meta.dirname, "..", rel), "utf8");

const HEX = "0123456789abcdef0123456789abcdef";
const URL_OK = `https://media.akspenrusa.my.id/chapters/${HEX}.webp`;

test("parse baris gambar sah: caption ada dan kosong", () => {
  assert.deepEqual(parseChapterImageLine(`![Senja di pelabuhan](${URL_OK})`), {
    caption: "Senja di pelabuhan",
    imageUrl: URL_OK,
    sizePercent: 85,
  });
  assert.deepEqual(parseChapterImageLine(`![](${URL_OK})`), {
    caption: "",
    imageUrl: URL_OK,
    sizePercent: 85,
  });
  assert.equal(isChapterImageLine(`  ![x](${URL_OK})  `), true);
  assert.equal(isChapterImageUrl(URL_OK), true);
});

test("host/path lain bukan gambar (anti hotlink/XSS)", () => {
  const bukan = [
    `![x](https://evil.example/chapters/${HEX}.webp)`,
    `![x](http://media.akspenrusa.my.id/chapters/${HEX}.webp)`,
    `![x](https://media.akspenrusa.my.id.evil.example/chapters/${HEX}.webp)`,
    `![x](https://media.akspenrusa.my.id/chapters/${HEX}.png)`,
    `![x](https://media.akspenrusa.my.id/chapters/${HEX.slice(1)}.webp)`,
    `![x](https://media.akspenrusa.my.id/chapters/${HEX.toUpperCase()}.webp)`,
    `![x](https://media.akspenrusa.my.id/cover/${HEX}.webp)`,
    `![x](${URL_OK}?v=1)`,
    `![x](${URL_OK}#frag)`,
    `![x](${URL_OK}) teks sesudahnya`,
    `teks ![x](${URL_OK})`,
    `![x](${URL_OK}) ![y](${URL_OK})`,
    `![caption [dalam]](${URL_OK})`,
    `![x](javascript:alert(1))`,
    `![x](data:image/webp;base64,AAAA)`,
    `[x](${URL_OK})`,
  ];
  for (const line of bukan) {
    assert.equal(parseChapterImageLine(line), null, line);
    assert.equal(isChapterImageLine(line), false, line);
  }
});

test("chapterImageLine: caption kosong konsisten, URL asing ditolak", () => {
  assert.equal(chapterImageLine(URL_OK), `![](${URL_OK})`);
  assert.equal(
    chapterImageLine(URL_OK, "  Kapal  berangkat "),
    `![Kapal berangkat](${URL_OK})`,
  );
  assert.equal(chapterImageLine("https://evil.example/x.webp"), null);
  assert.equal(chapterImageLine(""), null);
  // Caption tidak bisa membobol format baris.
  assert.equal(sanitizeChapterImageCaption("a](b) [c]\nd"), "a (b) c d");
  const line = chapterImageLine(URL_OK, "x](${URL_OK})");
  assert.ok(line && isChapterImageLine(line));
});

test("ukuran gambar: title persen, default 85, clamp 10-100", () => {
  assert.equal(CHAPTER_IMAGE_SIZE_DEFAULT, 85);
  assert.deepEqual(
    CHAPTER_IMAGE_SIZE_PRESETS.map((p) => [p.label, p.percent]),
    [["Kecil", 40], ["Sedang", 65], ["Besar", 85], ["Penuh", 100]],
  );
  assert.equal(
    parseChapterImageLine(`![x](${URL_OK} "65%")`)?.sizePercent,
    65,
  );
  assert.equal(
    parseChapterImageLine(`![](${URL_OK} "10%")`)?.sizePercent,
    10,
  );
  assert.equal(
    parseChapterImageLine(`![](${URL_OK} "100%")`)?.sizePercent,
    100,
  );
  // Di luar 10-100: clamp ke batas terdekat, bukan rusak.
  assert.equal(parseChapterImageLine(`![](${URL_OK} "5%")`)?.sizePercent, 10);
  assert.equal(parseChapterImageLine(`![](${URL_OK} "0%")`)?.sizePercent, 10);
  assert.equal(
    parseChapterImageLine(`![](${URL_OK} "150%")`)?.sizePercent,
    100,
  );
  assert.equal(clampChapterImageSize(64.6), 65);
  assert.equal(clampChapterImageSize(Number.NaN), 85);
  // Title bentuk lain bukan baris gambar (tetap teks biasa).
  for (const line of [
    `![x](${URL_OK} "besar")`,
    `![x](${URL_OK} "65")`,
    `![x](${URL_OK} '65%')`,
    `![x](${URL_OK} "65.5%")`,
    `![x](${URL_OK} "-20%")`,
    `![x](${URL_OK} "65%" )`,
  ]) {
    assert.equal(parseChapterImageLine(line), null, line);
  }
  // Encode: default 85 tanpa title (backward-compatible),
  // ukuran lain pakai title persen; round-trip stabil.
  assert.equal(chapterImageLine(URL_OK, "x", 85), `![x](${URL_OK})`);
  assert.equal(
    chapterImageLine(URL_OK, "x", 65),
    `![x](${URL_OK} "65%")`,
  );
  assert.equal(
    chapterImageLine(URL_OK, "", 40),
    `![](${URL_OK} "40%")`,
  );
  assert.equal(
    chapterImageLine(URL_OK, "x", 999),
    `![x](${URL_OK} "100%")`,
  );
  for (const size of [10, 40, 65, 85, 100]) {
    const line = chapterImageLine(URL_OK, "cap", size);
    assert.equal(parseChapterImageLine(line ?? "")?.sizePercent, size);
  }
});

test("countChapterImages hanya menghitung baris gambar sah", () => {
  const body = [
    "Paragraf satu.",
    `![](${URL_OK})`,
    `![dua](${URL_OK})`,
    `![asing](https://evil.example/chapters/${HEX}.webp)`,
    "",
    "***",
  ].join("\n");
  assert.equal(countChapterImages(body), 2);
  assert.equal(countChapterImages(""), 0);
});

test("validasi file: format, 8MB, maks 10 gambar", () => {
  assert.equal(
    validateChapterImageFile({ size: 1024, type: "image/png" }, 0),
    null,
  );
  assert.equal(
    validateChapterImageFile(
      { size: CHAPTER_IMAGE_MAX_BYTES, type: "image/webp" },
      9,
    ),
    null,
  );
  assert.match(
    validateChapterImageFile(
      { size: CHAPTER_IMAGE_MAX_BYTES + 1, type: "image/jpeg" },
      0,
    ) ?? "",
    /8 MB/,
  );
  assert.match(
    validateChapterImageFile({ size: 10, type: "image/gif" }, 0) ?? "",
    /JPG, PNG, atau WebP/,
  );
  assert.match(
    validateChapterImageFile({ size: 10, type: "image/png" }, 10) ?? "",
    /10 gambar/,
  );
  assert.match(
    validateChapterImageFile({ size: 0, type: "image/png" }, 0) ?? "",
    /kosong atau rusak/,
  );
});

test("error upload: 503 belum config, batas, timeout bukan 503 config", () => {
  assert.equal(
    chapterImageUploadErrorMessage({
      status: 503,
      code: "image_storage_not_configured",
    }),
    "Penyimpanan gambar belum dikonfigurasi admin. Hubungi admin AKSPEN.",
  );
  assert.match(
    chapterImageUploadErrorMessage({
      status: 400,
      code: "too_many_chapter_images",
    }),
    /10 gambar/,
  );
  assert.match(
    chapterImageUploadErrorMessage({ status: 413 }),
    /8 MB/,
  );
  // Timeout klien juga 503 tapi code timeout: bukan pesan config.
  assert.match(
    chapterImageUploadErrorMessage({ status: 503, code: "timeout" }),
    /terlalu lama/,
  );
  // Code mesin mentah tidak bocor ke penulis.
  assert.equal(
    chapterImageUploadErrorMessage({ status: 500, code: "internal_error", message: "internal_error" }),
    "Gambar gagal diunggah. Coba lagi.",
  );
});

test("config R2: normalize default, respons kosong ditolak", () => {
  assert.deepEqual(
    normalizeAkspenR2Config({
      account_id: "abc123",
      bucket: "",
      public_base_url: "",
      access_key_configured: true,
      secret_key_configured: false,
      configured: false,
    }),
    {
      accountId: "abc123",
      bucket: "akspen",
      publicBaseUrl: "https://media.akspenrusa.my.id",
      accessKeyConfigured: true,
      secretKeyConfigured: false,
      configured: false,
    },
  );
  // Gagal muat / respons asing: null, form tidak dibuka.
  assert.equal(normalizeAkspenR2Config(null), null);
  assert.equal(normalizeAkspenR2Config({}), null);
  assert.equal(normalizeAkspenR2Config({ error: "nope" }), null);
});

test("config R2: payload PUT persis kontrak, clear_keys opsional", () => {
  assert.deepEqual(
    buildAkspenR2ConfigPayload({
      accountId: " abc ",
      bucket: "akspen",
      publicBaseUrl: "https://media.akspenrusa.my.id/",
      accessKeyId: "",
      secretAccessKey: "",
    }),
    {
      account_id: "abc",
      bucket: "akspen",
      public_base_url: "https://media.akspenrusa.my.id",
      access_key_id: "",
      secret_access_key: "",
    },
  );
  const cleared = buildAkspenR2ConfigPayload({
    accountId: "abc",
    bucket: "",
    publicBaseUrl: "",
    accessKeyId: "",
    secretAccessKey: "",
    clearKeys: true,
  });
  assert.equal(cleared.clear_keys, true);
  assert.equal(cleared.bucket, "akspen");
});

test("config R2: validasi form", () => {
  const ok = {
    accountId: "abc123",
    bucket: "akspen",
    publicBaseUrl: "https://media.akspenrusa.my.id",
    accessKeyId: "",
    secretAccessKey: "",
  };
  assert.equal(validateAkspenR2ConfigInput(ok), null);
  assert.match(
    validateAkspenR2ConfigInput({ ...ok, accountId: " " }) ?? "",
    /Account ID/,
  );
  assert.match(
    validateAkspenR2ConfigInput({ ...ok, bucket: "Bucket Jelek" }) ?? "",
    /bucket/,
  );
  assert.match(
    validateAkspenR2ConfigInput({
      ...ok,
      publicBaseUrl: "http://media.akspenrusa.my.id",
    }) ?? "",
    /https/,
  );
});

test("gambar = escape block editor, rata tengah default", () => {
  assert.equal(isEscapeBlockKind("image"), true);
  assert.deepEqual(escapeParagraphSlots(["image"]), [true, true]);
  assert.deepEqual(
    escapeParagraphSlots(["paragraph", "image", "paragraph"]),
    [false, false, false, false],
  );
  assert.equal(defaultAlignForKind("image"), "center");
});

test("formatChapter: kind image, render figure, strip/count/split aman", () => {
  const src = read("lib/formatChapter.tsx");
  assert.ok(src.includes('| "image"'));
  assert.ok(src.includes("imageUrl?: string"));
  assert.ok(src.includes("caption?: string"));
  assert.ok(src.includes("parseChapterImageLine(trimmed)"));
  // Render: figure + img lazy + caption + alt fallback.
  assert.ok(src.includes('case "image": {'));
  assert.ok(src.includes("<figure"));
  assert.ok(src.includes('loading="lazy"'));
  assert.ok(src.includes('alt={caption || "Gambar dalam cerita"}'));
  assert.ok(src.includes("<figcaption"));
  assert.ok(src.includes("max-w-full"));
  // Render ikut ukuran: figure width persen lebar teks, tengah.
  assert.ok(src.includes("imageSizePercent?: number"));
  assert.ok(src.includes("style={{ width: `${sizePercent}%` }}"));
  // stripMarkup gambar = "" (caption tidak ikut word count).
  assert.ok(src.includes('if (block.kind === "image") return "";'));
  // longestLineLength + splitLongParagraphs tidak memecah gambar.
  assert.ok(src.includes("!isChapterImageLine(line)"));
  assert.ok(src.includes("isTextBoxLine(line) || isChapterImageLine(line)"));
  // shouldIndentParagraph hanya sesudah paragraf: gambar false.
  assert.ok(src.includes('return prev === "paragraph";'));
});

test("writeEditor: round-trip blok gambar utuh, URL asing dibuang", () => {
  const src = read("lib/writeEditor.ts");
  assert.ok(src.includes('data-kind="image"'));
  assert.ok(src.includes("data-image-url="));
  assert.ok(src.includes("data-caption="));
  assert.ok(src.includes('declared === "image"'));
  assert.ok(src.includes("serializeImageBlock"));
  assert.ok(src.includes("chapterImageLine(url, caption, sizePercent)"));
  assert.ok(src.includes("data-size-percent="));
});

test("editor penulis: tombol Gambar, upload kontrak, error jelas", () => {
  const src = read("components/WriteEditorClient.tsx");
  assert.ok(src.includes('"/api/v1/author/chapter-image-upload"'));
  assert.ok(src.includes('form.append("image", file)'));
  assert.ok(src.includes("CHAPTER_IMAGE_ACCEPT"));
  assert.ok(src.includes("validateChapterImageFile("));
  assert.ok(src.includes("countChapterImages(serializeBody())"));
  assert.ok(src.includes("openChapterImagePicker"));
  assert.ok(src.includes("uploadChapterImage"));
  assert.ok(src.includes("imageUploading"));
  assert.ok(src.includes("Gambar dalam bab"));
  // Slash command + menu sisip (jalur HP tanpa nambah bar).
  assert.ok(src.includes('id: "chapterImage"'));
  assert.ok(src.includes('aliases: ["gambar"'));
  // Sisip lalu autosave seperti blok lain.
  assert.ok(src.includes("ensureEscapeAround(figure)"));
  assert.ok(src.includes("chapterImageLine(data.image_url"));
  // Panel ukuran blok aktif: komponen bersama
  // ChapterImageSizePanel (slider 10-100 + preset, sama persis
  // editor Materi) + autosave; mode fokus ikut tampil.
  assert.ok(src.includes("selectedImageSize"));
  assert.ok(src.includes("<ChapterImageSizePanel"));
  assert.ok(src.includes("selectedImageSize !== null && !isStructureDoc"));
  assert.ok(src.includes("applyChapterImageSize"));
  assert.ok(src.includes("selectChapterImage(figure)"));
  // Paste baris gambar jadi figure inline, bukan markdown mentah.
  assert.ok(src.includes("isChapterImageLine(lines[0])"));
  const panel = read("components/ChapterImageSizePanel.tsx");
  assert.ok(panel.includes('type="range"'));
  assert.ok(panel.includes("CHAPTER_IMAGE_SIZE_MIN"));
  assert.ok(panel.includes("CHAPTER_IMAGE_SIZE_MAX"));
  assert.ok(panel.includes("CHAPTER_IMAGE_SIZE_PRESETS"));
  assert.ok(panel.includes("Hapus Gambar"));
  assert.ok(panel.includes("Selesai"));
});

test("reader/preview/moderasi render lewat FormattedParagraph/Block", () => {
  const reader = read("components/AkspenNovel.tsx");
  assert.ok(reader.includes("<FormattedParagraph"));
  assert.ok(reader.includes("shouldIndentParagraph("));
  assert.ok(!reader.includes("indent={i > 0}"));
  const preview = read("components/ChapterPreviewClient.tsx");
  assert.ok(preview.includes("<FormattedBlock"));
  const moderasi = read("components/AdminModerationInspect.tsx");
  assert.ok(moderasi.includes("<FormattedParagraph"));
});

test("panel admin R2: kartu Super User, key write-only, gagal muat aman", () => {
  const src = read("components/AdminR2Config.tsx");
  assert.ok(src.includes("Penyimpanan Gambar (R2)"));
  assert.ok(src.includes('"/api/v1/admin/akspen-r2-config"'));
  assert.ok(src.includes('method: "PUT"'));
  assert.ok(src.includes("Terkonfigurasi"));
  assert.ok(src.includes("Belum terkonfigurasi"));
  assert.ok(src.includes("Sudah terisi — kosongkan bila tidak diganti"));
  assert.ok(src.includes('type="password"'));
  assert.ok(src.includes("clearKeys"));
  assert.ok(src.includes("AdminSheet"));
  // Form tidak dibuka sebelum config termuat.
  assert.ok(src.includes('if (loadState !== "ready" || !config) return;'));
  assert.ok(src.includes("Form tidak dibuka supaya konfigurasi asli tidak tertimpa"));
  // Terpasang di panel khusus Super User.
  const bank = read("components/AdminBankData.tsx");
  assert.ok(bank.includes("<AdminR2Config />"));
  assert.ok(bank.includes('panel === "ai"'));
});

test("error penyimpanan: 502 jelas Indonesian, URL mentah tidak bocor", () => {
  const msg = imageStorageErrorMessage({
    status: 502,
    code: "image_storage_failed",
    message: "PUT https://akspen.r2.cloudflarestorage.com/covers/x gagal",
  });
  assert.match(msg ?? "", /Penyimpanan gambar lagi bermasalah/);
  assert.ok(!(msg ?? "").includes("http"));
  // Bentuk ApiError (code di data.error) juga dikenali.
  assert.match(
    imageStorageErrorMessage({
      status: 502,
      data: { error: "image_storage_failed" },
    }) ?? "",
    /belum tersimpan/,
  );
  assert.match(
    imageStorageErrorMessage({ status: 503, code: "image_storage_not_configured" }) ?? "",
    /belum dikonfigurasi admin/,
  );
  // Error lain bukan urusan penyimpanan.
  assert.equal(imageStorageErrorMessage({ status: 500, code: "internal_error" }), null);
  assert.equal(imageStorageErrorMessage(null), null);
  // Jalur gambar bab ikut pesan yang sama + URL backend dibuang.
  assert.match(
    chapterImageUploadErrorMessage({ status: 502, code: "image_storage_failed" }),
    /Penyimpanan gambar lagi bermasalah/,
  );
  assert.equal(
    chapterImageUploadErrorMessage({
      status: 500,
      message: "gagal ke https://media.akspenrusa.my.id/covers/x.webp",
    }),
    "Gambar gagal diunggah. Coba lagi.",
  );
  // ApiError terpusat mengganti pesan storage (semua UI upload).
  const api = read("lib/api.ts");
  assert.ok(api.includes("imageStorageErrorMessage({ status, data })"));
});

test("migrasi R2: normalize status + laporan kontrak", () => {
  assert.deepEqual(
    normalizeAkspenR2MigrateStatus({ configured: true, local_refs: 17 }),
    { configured: true, localRefs: 17 },
  );
  assert.deepEqual(
    normalizeAkspenR2MigrateStatus({ configured: false, local_refs: 0 }),
    { configured: false, localRefs: 0 },
  );
  assert.equal(normalizeAkspenR2MigrateStatus(null), null);
  assert.equal(normalizeAkspenR2MigrateStatus({ error: "nope" }), null);
  assert.deepEqual(
    normalizeAkspenR2MigrateReport({
      dry_run: true,
      scanned: 20,
      copied: 17,
      updated: 17,
      skipped: 3,
      failed: 0,
    }),
    { dryRun: true, scanned: 20, copied: 17, updated: 17, skipped: 3, failed: 0 },
  );
  // Angka rusak/negatif tidak jadi laporan bohong.
  assert.deepEqual(
    normalizeAkspenR2MigrateReport({ dry_run: false, scanned: -1, failed: "x" }),
    { dryRun: false, scanned: 0, copied: 0, updated: 0, skipped: 0, failed: 0 },
  );
  assert.equal(normalizeAkspenR2MigrateReport({}), null);
  assert.match(
    akspenR2MigrateErrorMessage({ status: 503, code: "image_storage_not_configured" }),
    /Isi Account ID, Access Key, dan Secret R2 dulu/,
  );
  assert.match(
    akspenR2MigrateErrorMessage({ status: 403 }),
    /hanya untuk Super User/,
  );
});

test("migrasi R2 loop batch: akumulasi laporan + keputusan berhenti", () => {
  // Backend maks 50 referensi/POST: laporan antar-batch dijumlah.
  const batch1 = { dryRun: false, scanned: 50, copied: 48, updated: 48, skipped: 1, failed: 1 };
  const batch2 = { dryRun: false, scanned: 12, copied: 10, updated: 10, skipped: 0, failed: 2 };
  const total1 = addAkspenR2MigrateReport(null, batch1);
  assert.deepEqual(total1, batch1);
  assert.deepEqual(addAkspenR2MigrateReport(total1, batch2), {
    dryRun: false,
    scanned: 62,
    copied: 58,
    updated: 58,
    skipped: 1,
    failed: 3,
  });
  // Batas aman loop per klik.
  assert.equal(AKSPEN_R2_MIGRATE_MAX_BATCHES, 100);
  // Sisa 0 = selesai, menang atas copied 0.
  assert.equal(
    akspenR2MigrateLoopStep({ batchCopied: 50, localRefs: 0, batchesRun: 1 }),
    "selesai",
  );
  assert.equal(
    akspenR2MigrateLoopStep({ batchCopied: 0, localRefs: 0, batchesRun: 1 }),
    "selesai",
  );
  // Masih ada sisa + masih menyalin = lanjut batch berikutnya.
  assert.equal(
    akspenR2MigrateLoopStep({ batchCopied: 50, localRefs: 30, batchesRun: 1 }),
    "lanjut",
  );
  // copied 0 tapi sisa masih ada = gagal permanen, berhenti.
  assert.equal(
    akspenR2MigrateLoopStep({ batchCopied: 0, localRefs: 3, batchesRun: 4 }),
    "berhenti-tanpa-salinan",
  );
  // Batch ke-100 = berhenti di batas aman (copied 0 lebih spesifik).
  assert.equal(
    akspenR2MigrateLoopStep({ batchCopied: 50, localRefs: 30, batchesRun: 100 }),
    "batas-batch",
  );
  assert.equal(
    akspenR2MigrateLoopStep({ batchCopied: 0, localRefs: 30, batchesRun: 100 }),
    "berhenti-tanpa-salinan",
  );
});

test("panel admin R2: bagian migrasi gambar lama lengkap", () => {
  const src = read("components/AdminR2Config.tsx");
  assert.ok(src.includes("Migrasi Gambar Lama"));
  assert.ok(src.includes('"/api/v1/admin/akspen-r2-migrate"'));
  // Dry-run tetap sekali POST; migrasi beneran loop
  // POST {dry_run:false} per batch (backend maks 50/POST),
  // GET status sesudah tiap batch, laporan diakumulasi.
  assert.equal(src.split("dry_run: true").length - 1, 1);
  assert.equal(src.split("dry_run: false").length - 1, 1);
  assert.ok(src.includes("batchesRun <= AKSPEN_R2_MIGRATE_MAX_BATCHES"));
  assert.ok(src.includes("addAkspenR2MigrateReport(migrateTotal, batch)"));
  assert.ok(src.includes("fetchMigrateStatus()"));
  assert.ok(src.includes("batchCopied: batch.copied"));
  assert.ok(src.includes("localRefs: status.localRefs"));
  assert.ok(src.includes('step === "lanjut"'));
  assert.ok(src.includes('step === "selesai"'));
  assert.ok(src.includes('step === "berhenti-tanpa-salinan"'));
  assert.ok(src.includes("kemungkinan gagal permanen"));
  assert.ok(src.includes("batas aman ${AKSPEN_R2_MIGRATE_MAX_BATCHES} batch"));
  assert.ok(src.includes("mengulang otomatis per batch sampai habis"));
  assert.ok(src.includes("Cek Dulu"));
  assert.ok(src.includes("Migrasi Sekarang"));
  assert.ok(src.includes("Referensi gambar lokal tersisa:"));
  // Konfirmasi menjelaskan urutan aman + file lama tidak dihapus.
  assert.ok(src.includes("disalin dulu ke R2 dan diverifikasi"));
  assert.ok(src.includes("File lokal lama tidak dihapus"));
  // Laporan hasil lengkap.
  for (const label of ["Dipindai", "Disalin", "Referensi diganti", "Dilewati", "Gagal"]) {
    assert.ok(src.includes(`"${label}"`), label);
  }
  // Belum terkonfigurasi: tombol mati + penjelasan isi keys dulu.
  assert.ok(src.includes("!migrateConfigured"));
  assert.ok(src.includes("Isi keys R2 dulu"));
  assert.ok(src.includes("baru migrasi bisa dijalankan"));
  // Loading bertahan selama loop + anti dobel klik
  // (kunci ref sinkron menutup celah sebelum render/konfirmasi).
  assert.ok(src.includes('migrateBusy === "cek"'));
  assert.ok(src.includes('migrateBusy === "jalan"'));
  assert.ok(src.includes("migrateLockRef.current ||"));
  assert.ok(src.includes("migrateLockRef.current = true"));
  assert.ok(src.includes("migrateLockRef.current = false"));
  assert.ok(src.includes("Melanjutkan batch berikutnya"));
});

test("gambar R2 tampil di semua permukaan: helper + preload + config", () => {
  // Cover novel + hero Beranda memakai srcset varian terpusat.
  const cover = read("components/NovelCover.tsx");
  assert.ok(cover.includes("variantSrcSet(artUrl as string, [400, 800], 1200)"));
  const beranda = read("components/BerandaBelajar.tsx");
  assert.ok(beranda.includes("variantSrcSet(heroImage, [480, 960], 1600)"));
  // Preload pengumuman mengenali URL R2 selain /uploads lama.
  const page = read("app/page.tsx");
  assert.ok(page.includes("media\\\\.akspenrusa\\\\.my\\\\.id"));
  // Optimizer/next-image: host media diizinkan.
  const config = read("next.config.mjs");
  assert.ok(config.includes('hostname: "media.akspenrusa.my.id"'));
  // UI upload existing: pesan storage jelas, alur tidak berubah.
  for (const file of [
    "components/CoverUpload.tsx",
    "components/PengaturanClient.tsx",
    "components/AdminBankData.tsx",
    "components/AdminDashboardClient.tsx",
    "components/AdminMateriList.tsx",
    "components/CommunityClient.tsx",
  ]) {
    assert.ok(read(file).includes("imageStorageErrorMessage("), file);
  }
});
