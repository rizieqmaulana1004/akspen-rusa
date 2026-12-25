// Tolerant readers for API payloads whose exact shape is still
// settling on the backend (coins/admin/studio-role batch). Every
// helper degrades to an honest empty/zero instead of throwing, so a
// missing or renamed field renders as "no data" rather than a crash.
// Pure module (no imports) so node --test can cover it directly.

export type ApiRecord = Record<string, unknown>;

export function asRecord(value: unknown): ApiRecord {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as ApiRecord)
    : {};
}

/** First present string among `keys` (numbers stringify, e.g. ids). */
export function pickString(row: ApiRecord, ...keys: string[]): string {
  for (const key of keys) {
    const value = row[key];
    if (typeof value === "string" && value) return value;
    if (typeof value === "number" && Number.isFinite(value)) return String(value);
  }
  return "";
}

/** First finite number among `keys`; numeric strings count too. */
export function pickNumber(row: ApiRecord, ...keys: string[]): number {
  for (const key of keys) {
    const value = row[key];
    if (typeof value === "number" && Number.isFinite(value)) return value;
    if (typeof value === "string" && value.trim() !== "") {
      const parsed = Number(value);
      if (Number.isFinite(parsed)) return parsed;
    }
  }
  return 0;
}

export function pickBool(row: ApiRecord, ...keys: string[]): boolean {
  for (const key of keys) {
    if (typeof row[key] === "boolean") return row[key] as boolean;
  }
  return false;
}

/**
 * Rows from a list payload: accepts a bare array, or an object whose
 * first matching key holds the array ({orders: [...]}, {items: [...]}).
 */
export function pickRows(data: unknown, ...keys: string[]): ApiRecord[] {
  if (Array.isArray(data)) return data.map(asRecord);
  const record = asRecord(data);
  for (const key of keys) {
    const value = record[key];
    if (Array.isArray(value)) return value.map(asRecord);
  }
  return [];
}

/** Nested object under the first matching key, else the payload itself. */
export function pickObject(data: unknown, ...keys: string[]): ApiRecord {
  const record = asRecord(data);
  for (const key of keys) {
    const value = record[key];
    if (value && typeof value === "object" && !Array.isArray(value)) {
      return value as ApiRecord;
    }
  }
  return record;
}

/**
 * Numeric stats as [key, value] pairs for generic stat grids. Nested
 * one level ({stats: {...}} or a flat bag); non-numeric values are
 * skipped so the grid never renders "[object Object]".
 */
export function numericStats(data: unknown): [string, number][] {
  const bag = pickObject(data, "stats", "totals", "summary");
  const pairs: [string, number][] = [];
  for (const [key, value] of Object.entries(bag)) {
    if (typeof value === "number" && Number.isFinite(value)) {
      pairs.push([key, value]);
    }
  }
  return pairs;
}

// Token-level ID translations for raw API keys, so a stat the
// dictionary does not know yet (e.g. "warmup_minutes") still reads
// Indonesian in the ID UI instead of leaking English ("Warmup
// minutes"). Unknown tokens pass through unchanged.
const KEY_TOKEN_ID: Record<string, string> = {
  warmup: "pemanasan",
  minutes: "menit",
  minute: "menit",
  hours: "jam",
  recorded: "terekam",
  coins: "koin",
  earned: "diperoleh",
  earnings: "penghasilan",
  contracts: "kontrak",
  active: "aktif",
  completed: "selesai",
  chapters: "bab",
  words: "kata",
  sessions: "sesi",
  projects: "proyek",
  jobs: "pekerjaan",
  bids: "tawaran",
  reviews: "ulasan",
  suggestions: "saran",
  notes: "catatan",
  pending: "menunggu",
  items: "item",
  portfolio: "portofolio",
  glossary: "glosarium",
  terms: "istilah",
  held: "ditahan",
  released: "cair",
  followers: "pengikut",
  days: "hari",
  current: "saat ini",
  longest: "terpanjang",
  average: "rata-rata",
  translated: "diterjemahkan",
  edited: "diedit",
  delivered: "terkirim",
  accepted: "diterima",
  rejected: "ditolak",
  open: "terbuka",
  closed: "ditutup",
  review: "tinjauan",
  queue: "antrean",
  work: "kerja",
  voice: "suara",
  covers: "cover",
  illustrations: "ilustrasi",
  manuscripts: "naskah",
  pages: "halaman",
  characters: "tokoh",
  reading: "membaca",
  listening: "mendengarkan",
  uploads: "unggahan",
  likes: "suka",
  comments: "komentar",
  views: "tayangan",
  readers: "pembaca",
  writers: "penulis",
  novels: "novel",
  sales: "penjualan",
  revenue: "pendapatan",
  refunds: "pengembalian dana",
  orders: "pesanan",
  events: "acara",
  claims: "klaim",
  bonuses: "bonus",
  free: "gratis",
  paid: "berbayar",
  total: "total",
  streak: "beruntun",
  created: "dibuat",
  orphaned: "terlepas",
  acceptance: "tingkat penerimaan",
  rate: "",
  percent: "persen",
  milestones: "tahap",
  milestone: "tahap",
  drafts: "draf",
  draft: "draf",
  entries: "entri",
  termbase: "glosarium istilah",
  consistency: "konsistensi",
  used: "terpakai",
  cancelled: "dibatalkan",
  canceled: "dibatalkan",
  disputed: "disengketakan",
  count: "jumlah",
  revision: "revisi",
  revisions: "revisi",
  pronunciation: "pengucapan",
  following: "mengikuti",
  checkin: "absen",
  library: "perpustakaan",
  chapter: "bab",
  headline: "judul profil",
  translator: "penerjemah",
  deadline: "tenggat",
  job: "pekerjaan",
  deliveries: "pengiriman",
  delivery: "pengiriman",
  started: "dimulai",
  submitted: "terkirim",
  approved: "disetujui",
  declined: "ditolak",
  resolved: "selesai",
  escalated: "dieskalasi",
  refunded: "dikembalikan",
  daily: "harian",
  weekly: "mingguan",
  login: "masuk",
  referral: "undangan",
  purchase: "pembelian",
  unlock: "buka bab",
  comment: "komentar",
  suggestion: "saran",
  contract: "kontrak",
  payment: "pembayaran",
  payout: "penarikan",
  document: "dokumen",
  outline: "kerangka",
  character: "tokoh",
  note: "catatan",
  conflict: "konflik",
  structure: "struktur",
  event: "acara",
  new: "baru",
  update: "pembaruan",
  updated: "diperbarui",
  bid: "tawaran",
  application: "lamaran",
  invite: "undangan",
  warning: "peringatan",
  suspended: "ditangguhkan",
  takedown: "diturunkan",
  plagiarism: "plagiarisme",
  audiobook: "buku audio",
  cover: "sampul",
  reward: "hadiah",
  bonus: "bonus",
  target: "target",
  progress: "kemajuan",
  complete: "selesai",
  failed: "gagal",
  success: "berhasil",
  taxonomy: "kategori",
  facet: "faset",
  tag: "tag",
  create: "buat",
  delete: "hapus",
  hero: "hero",
  slide: "slide",
  role: "peran",
  change: "ubah",
  adjust: "sesuaikan",
  dispute: "sengketa",
  holds: "tahanan",
  release: "lepas",
  resolve: "selesaikan",
  integrations: "integrasi",
  test: "uji",
  permissions: "izin",
  remove: "hapus",
  scan: "pindai",
  clawback: "tarik kembali",
  abuse: "penyalahgunaan",
  flag: "tanda",
  moderation: "moderasi",
  hide: "sembunyikan",
  destination: "tujuan",
  reveal: "ungkap",
  settings: "pengaturan",
  case: "kasus",
  process: "proses",
  studio: "studio",
  ledger: "buku besar",
  read: "baca",
  patch: "ubah",
  move: "pindah",
  user: "pengguna",
  admin: "admin",
  report: "laporan",
  order: "pesanan",
  coin: "koin",
  retainer: "retainer",
  partner: "mitra",
  reviewed: "ditinjau",
  confirmed: "terkonfirmasi",
  dismissed: "diabaikan",
  inactive: "nonaktif",
  live: "tayang",
  taken: "diturunkan",
  down: "",
  restore: "pulihkan",
  shadow: "bayangan",
  banned: "diblokir",
  throttle: "dibatasi",
  device: "perangkat",
  shared: "berbagi",
  velocity: "kecepatan",
  farming: "ternak koin",
  scraper: "pengikis",
  bot: "bot",
  signal: "sinyal",
  risk: "risiko",
  score: "skor",
};

/**
 * "coins_earned" -> "Coins earned" (en) / "Koin diperoleh" (id)
 * for stat labels without a dict key.
 */
export function humanizeKey(key: string, lang: "id" | "en" = "en"): string {
  const tokens = key
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .split(/[_\s.-]+/)
    .filter(Boolean)
    .map((token) => token.toLowerCase());
  if (tokens.length === 0) return key;
  const words = tokens
    .map((token) => (lang === "id" ? (KEY_TOKEN_ID[token] ?? token) : token))
    .filter(Boolean)
    .join(" ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** Rupiah price, e.g. 49000 -> "Rp49.000" (id) / "IDR 49,000" (en). */
export function formatIdr(amount: number, lang: "id" | "en"): string {
  const formatted = new Intl.NumberFormat(lang === "id" ? "id-ID" : "en-US", {
    maximumFractionDigits: 0,
  }).format(amount);
  return lang === "id" ? `Rp${formatted}` : `IDR ${formatted}`;
}
