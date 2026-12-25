// Human explanation of a coin-abuse flag for staff: Indonesian
// label, plain-language signal lines, severity, and a recommended
// next step. Raw detector JSON / UUIDs never reach the admin UI —
// related accounts are rendered by name by the caller.

export type AbuseLang = "id" | "en";

export interface AbuseExplanation {
  label: string;
  lines: string[];
  severity: "high" | "medium" | "low";
  severityLabel: string;
  recommendation: string;
  relatedIds: string[];
}

const REASON_LABELS: Record<string, [string, string]> = {
  multi_account: ["Akun ganda", "Multiple accounts"],
  device_sharing: ["Perangkat dipakai banyak akun", "Device shared by many accounts"],
  identity_match: ["Identitas mirip/terkait", "Matching identity"],
  account_cluster: ["Pembuatan akun bergerombol", "Burst of new accounts"],
  coin_farming: ["Nuyul koin", "Coin farming"],
  referral_farming: ["Nuyul undangan teman", "Referral farming"],
  behavior: ["Pola hadiah mencurigakan", "Suspicious reward pattern"],
  impossible_reading: ["Kecepatan baca tidak wajar", "Impossible reading speed"],
  scraper_bot: ["Bot pengambil isi (scraper)", "Scraper bot"],
  bot_activity: ["Aktivitas bot", "Bot activity"],
  like_manipulation: ["Manipulasi suka", "Like manipulation"],
  rating_manipulation: ["Manipulasi rating", "Rating manipulation"],
  plagiarism: ["Dugaan plagiarisme", "Suspected plagiarism"],
  // Tukar baca antar penulis ("tuba"): authors reciprocally
  // reading/unlocking each other's work to farm stats/rewards.
  reciprocal_reading: ["Tukar baca antar penulis (tuba)", "Reciprocal reading between authors"],
  tuba: ["Tukar baca antar penulis (tuba)", "Reciprocal reading between authors"],
  tukar_baca: ["Tukar baca antar penulis (tuba)", "Reciprocal reading between authors"],
  mutual_reading: ["Tukar baca antar penulis (tuba)", "Reciprocal reading between authors"],
  read_exchange: ["Tukar baca antar penulis (tuba)", "Reciprocal reading between authors"],
  shared_device: ["Perangkat bersama", "Shared device"],
  shared_ip: ["IP bersama", "Shared IP"],
  community_spam_signal: ["Sinyal spam/phishing Komunitas", "Community spam/phishing signal"],
  fansart_gift_related_accounts: ["Gift fansart antar akun terkait", "Fansart gift between related accounts"],
};

const SIGNAL_LABELS: Record<string, [string, string]> = {
  ip: ["IP yang sama", "the same IP address"],
  ip_ua: ["IP + perangkat/browser yang sama", "the same IP + browser/device"],
  device: ["perangkat yang sama", "the same device"],
  device_id: ["perangkat yang sama", "the same device"],
  user_agent: ["browser/perangkat sejenis", "the same browser/device type"],
  payout_destination: ["tujuan penarikan yang sama", "the same payout destination"],
  payment_account: ["akun pembayaran yang sama", "the same payment account"],
  email_alias: ["alias email yang sama", "the same email alias"],
};

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuidLike(value: string): boolean {
  return UUID_RE.test(value.trim());
}

/**
 * Header name for a flagged account: a real name, else the email,
 * else an honest placeholder — never a raw UUID (some test/bot
 * accounts literally carry a UUID as display_name).
 */
export function flagDisplayName(
  displayName: string,
  email: string,
  lang: AbuseLang,
): string {
  const name = displayName.trim();
  if (name && !isUuidLike(name)) return name;
  if (email.trim()) return email.trim();
  return lang === "en" ? "Unnamed user" : "Pengguna tanpa nama";
}

const SIGNAL_TYPE_LABELS: Record<string, [string, string]> = {
  ip: ["Alamat IP", "IP address"],
  ip_ua: ["IP + browser/perangkat yang sama", "Same IP + browser/device"],
  user_agent: ["Browser (user-agent)", "Browser (user-agent)"],
  device: ["Fingerprint perangkat", "Device fingerprint"],
  device_id: ["ID perangkat (hash)", "Device ID (hash)"],
  email_alias: ["Alias email (hash)", "Email alias (hash)"],
  pen_name: ["Nama pena (hash)", "Pen name (hash)"],
  payout_destination: ["Tujuan penarikan (hash)", "Payout destination (hash)"],
  payment_account: ["Akun pembayaran (hash)", "Payment account (hash)"],
};

/** Human label for a user_signals type ("pen_name" -> "Nama pena (hash)"). */
export function signalTypeLabel(type: string, lang: AbuseLang): string {
  const pair = SIGNAL_TYPE_LABELS[type.trim().toLowerCase()];
  if (pair) return lang === "id" ? pair[0] : pair[1];
  const words = type.replace(/_/g, " ").trim();
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : type;
}

function num(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}
function str(v: unknown): string {
  return typeof v === "string" ? v : "";
}
function fmt(n: number, lang: AbuseLang): string {
  return new Intl.NumberFormat(lang === "id" ? "id-ID" : "en-US").format(n);
}

export function parseEvidence(evidence: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(evidence) as unknown;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

export function relatedIdsFromEvidence(ev: Record<string, unknown>): string[] {
  const ids = new Set<string>();
  for (const key of [
    "related_user_ids", "cluster_likers", "cluster_raters", "cluster_unlockers",
    // Tuba: the reciprocal-reading partners.
    "partner_user_ids", "reciprocal_partner_ids", "partner_ids",
    "counterpart_user_ids", "exchange_partner_ids",
  ]) {
    const v = ev[key];
    if (Array.isArray(v)) {
      for (const item of v) if (typeof item === "string" && UUID_RE.test(item)) ids.add(item);
    }
  }
  for (const key of ["partner_user_id", "counterpart_user_id", "other_user_id", "exchange_partner_id"]) {
    const v = ev[key];
    if (typeof v === "string" && UUID_RE.test(v)) ids.add(v);
  }
  return [...ids];
}

function signalPhrase(kind: string, lang: AbuseLang): string {
  const pair = SIGNAL_LABELS[kind];
  if (pair) return lang === "id" ? pair[0] : pair[1];
  return kind.replace(/_/g, " ");
}

export function explainAbuseFlag(
  reason: string,
  evidence: string,
  riskScore: number,
  lang: AbuseLang,
): AbuseExplanation {
  const id = lang === "id";
  const ev = parseEvidence(evidence);
  const key = reason.trim().toLowerCase();
  const labelPair = REASON_LABELS[key];
  const label = labelPair
    ? id ? labelPair[0] : labelPair[1]
    : reason.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()) || (id ? "Flag penyalahgunaan" : "Abuse flag");

  const lines: string[] = [];
  const add = (idText: string, enText: string) => lines.push(id ? idText : enText);

  // Shared signals: {"ip": 6} -> "6 akun berbagi IP yang sama."
  const shared = ev.shared_signals;
  if (shared && typeof shared === "object" && !Array.isArray(shared)) {
    for (const [kind, count] of Object.entries(shared as Record<string, unknown>)) {
      const n = num(count);
      if (n !== null && n >= 2) {
        add(
          `${fmt(n, lang)} akun berbagi ${signalPhrase(kind, lang)}.`,
          `${fmt(n, lang)} accounts share ${signalPhrase(kind, lang)}.`,
        );
      }
    }
  }
  const sharedSignal = str(ev.shared_signal);
  if (sharedSignal) {
    add(
      `Sinyal bersama: ${signalPhrase(sharedSignal, lang)}.`,
      `Shared signal: ${signalPhrase(sharedSignal, lang)}.`,
    );
  }

  const detector = str(ev.detector);
  const n = (k: string) => num(ev[k]);
  const novel = str(ev.novel_slug) || str(ev.accused_novel);

  if (detector === "similar_pen_name") {
    const d = n("name_distance");
    add(
      `Nama pena sangat mirip dengan akun lain di perangkat yang sama${d !== null ? ` (beda ${fmt(d, lang)} huruf)` : ""}.`,
      `Pen name is very similar to another account on the same device${d !== null ? ` (${fmt(d, lang)} letters apart)` : ""}.`,
    );
  }
  if (n("referees_sharing") !== null)
    add(`${fmt(n("referees_sharing")!, lang)} teman undangan berbagi perangkat/IP dengan pengundang.`,
        `${fmt(n("referees_sharing")!, lang)} invited friends share a device/IP with the inviter.`);
  if (n("referees_7d") !== null)
    add(`${fmt(n("referees_7d")!, lang)} undangan berhasil dalam 7 hari${n("referees_24h") !== null ? `, ${fmt(n("referees_24h")!, lang)} di antaranya dalam 24 jam terakhir` : ""}.`,
        `${fmt(n("referees_7d")!, lang)} successful invites in 7 days${n("referees_24h") !== null ? `, ${fmt(n("referees_24h")!, lang)} of them in the last 24 hours` : ""}.`);
  if (n("days_at_cap") !== null)
    add(`Hadiah baca mentok batas harian selama ${fmt(n("days_at_cap")!, lang)} hari dalam 14 hari terakhir.`,
        `Reading rewards hit the daily cap on ${fmt(n("days_at_cap")!, lang)} days in the last 14 days.`);
  if (n("distinct_chapters_1h") !== null)
    add(`Membuka ${fmt(n("distinct_chapters_1h")!, lang)} bab berbeda dalam 1 jam${n("hits_1h") !== null ? ` (${fmt(n("hits_1h")!, lang)} akses)` : ""} — jauh di atas pola baca normal.`,
        `Opened ${fmt(n("distinct_chapters_1h")!, lang)} different chapters in 1 hour${n("hits_1h") !== null ? ` (${fmt(n("hits_1h")!, lang)} accesses)` : ""} — far above normal reading.`);
  if (n("accesses_6h") !== null)
    add(`${fmt(n("accesses_6h")!, lang)} akses bab dalam 6 jam${n("distinct_chapters") !== null ? ` ke ${fmt(n("distinct_chapters")!, lang)} bab berbeda` : ""}${n("sequential_steps") !== null ? `, ${fmt(n("sequential_steps")!, lang)} langkah berurutan seperti mesin` : ""}.`,
        `${fmt(n("accesses_6h")!, lang)} chapter accesses in 6 hours${n("distinct_chapters") !== null ? ` across ${fmt(n("distinct_chapters")!, lang)} chapters` : ""}${n("sequential_steps") !== null ? `, ${fmt(n("sequential_steps")!, lang)} machine-like sequential steps` : ""}.`);
  if (n("median_gap_seconds") !== null && n("median_gap_seconds")! > 0)
    add(`Jeda median antar-akses hanya ${fmt(n("median_gap_seconds")!, lang)} detik.`,
        `Median gap between accesses is only ${fmt(n("median_gap_seconds")!, lang)} seconds.`);
  const botHits = n("bot_ua_hits") ?? n("bot_ua_hits_24h");
  if (botHits !== null && botHits > 0)
    add(`${fmt(botHits, lang)} akses memakai identitas browser bot.`,
        `${fmt(botHits, lang)} accesses used a bot browser identity.`);
  if (detector === "honeypot")
    add("Mengakses tautan jebakan anti-scraper yang tersembunyi dari pembaca biasa.",
        "Accessed the hidden anti-scraper honeypot link.");
  if (n("fast_sessions_7d") !== null)
    add(`${fmt(n("fast_sessions_7d")!, lang)} sesi baca berhadiah terlalu cepat dalam 7 hari${n("max_wpm") !== null ? ` (tercepat ${fmt(n("max_wpm")!, lang)} kata/menit)` : ""}.`,
        `${fmt(n("fast_sessions_7d")!, lang)} rewarded reading sessions were impossibly fast in 7 days${n("max_wpm") !== null ? ` (fastest ${fmt(n("max_wpm")!, lang)} words/minute)` : ""}.`);
  if (n("parallel_session_pairs_7d") !== null && n("parallel_session_pairs_7d")! > 0)
    add(`${fmt(n("parallel_session_pairs_7d")!, lang)} pasang sesi baca berjalan bersamaan.`,
        `${fmt(n("parallel_session_pairs_7d")!, lang)} pairs of reading sessions ran in parallel.`);
  if (n("likes_1h") !== null || n("likes_24h") !== null)
    add(`Memberi ${fmt(n("likes_24h") ?? 0, lang)} suka dalam 24 jam${n("likes_1h") !== null ? ` (${fmt(n("likes_1h")!, lang)} dalam 1 jam)` : ""}.`,
        `Gave ${fmt(n("likes_24h") ?? 0, lang)} likes in 24 hours${n("likes_1h") !== null ? ` (${fmt(n("likes_1h")!, lang)} in 1 hour)` : ""}.`);
  if (n("new_account_likes") !== null)
    add(`Novel${novel ? ` “${novel}”` : ""} menerima ${fmt(n("likes_24h") ?? 0, lang)} suka dalam 24 jam, ${fmt(n("new_account_likes")!, lang)} dari akun baru.`,
        `Novel${novel ? ` “${novel}”` : ""} received ${fmt(n("likes_24h") ?? 0, lang)} likes in 24 hours, ${fmt(n("new_account_likes")!, lang)} from new accounts.`);
  if (n("new_account_reads") !== null)
    add(`Novel${novel ? ` “${novel}”` : ""} dibaca ${fmt(n("reads_24h") ?? 0, lang)} kali dalam 24 jam, ${fmt(n("new_account_reads")!, lang)} dari akun baru.`,
        `Novel${novel ? ` “${novel}”` : ""} was read ${fmt(n("reads_24h") ?? 0, lang)} times in 24 hours, ${fmt(n("new_account_reads")!, lang)} by new accounts.`);
  if (detector === "self_like_cluster")
    add(`Suka pada novel${novel ? ` “${novel}”` : ""} datang dari akun-akun yang berbagi sinyal dengan penulis.`,
        `Likes on novel${novel ? ` “${novel}”` : ""} came from accounts sharing signals with the author.`);
  if (detector === "shared_signal_five_star")
    add("Rating bintang 5 datang dari akun-akun yang berbagi sinyal yang sama.",
        "Five-star ratings came from accounts sharing the same signal.");
  if (n("cluster_accounts") !== null)
    add(`${fmt(n("cluster_accounts")!, lang)} akun dalam satu kelompok perangkat${n("cluster_reward_coins") !== null ? ` mengumpulkan ${fmt(n("cluster_reward_coins")!, lang)} koin hadiah acara` : ""}.`,
        `${fmt(n("cluster_accounts")!, lang)} accounts in one device cluster${n("cluster_reward_coins") !== null ? ` collected ${fmt(n("cluster_reward_coins")!, lang)} event reward coins` : ""}.`);
  if (n("cluster_unlocks") !== null)
    add(`Bab novel${novel ? ` “${novel}”` : ""} dibuka ${fmt(n("cluster_unlocks")!, lang)} kali oleh akun-akun satu kelompok terkait.`,
        `Chapters of novel${novel ? ` “${novel}”` : ""} were unlocked ${fmt(n("cluster_unlocks")!, lang)} times by related cluster accounts.`);
  if (n("cluster_accounts_24h") !== null)
    add(`${fmt(n("cluster_accounts_24h")!, lang)} akun baru dibuat dalam 24 jam dari sinyal yang sama.`,
        `${fmt(n("cluster_accounts_24h")!, lang)} new accounts were created within 24 hours from the same signal.`);
  if (n("similarity") !== null)
    add(`Kemiripan teks ${fmt(Math.round(n("similarity")! * 100), lang)}% dengan bab karya penulis lain${str(ev.source_novel) ? ` (“${str(ev.source_novel)}”${n("source_chapter") !== null ? ` bab ${fmt(n("source_chapter")!, lang)}` : ""})` : ""}.`,
        `Text similarity ${fmt(Math.round(n("similarity")! * 100), lang)}% with another author's chapter${str(ev.source_novel) ? ` (“${str(ev.source_novel)}”${n("source_chapter") !== null ? ` chapter ${fmt(n("source_chapter")!, lang)}` : ""})` : ""}.`);
  if (detector === "user_report")
    add("Dilaporkan pengguna sebagai dugaan plagiarisme; periksa laporan dan isi karyanya.",
        "Reported by a user as suspected plagiarism; check the report and the work.");
  // --- Tukar baca (tuba): reciprocal reading between authors.
  // Evidence carries a reciprocity ratio plus given/received
  // counts; render both in plain language. The ratio may arrive
  // as a 0–1 share or a percent — normalize to a percent.
  const isTuba =
    key === "reciprocal_reading" || key === "tuba" ||
    key === "tukar_baca" || key === "mutual_reading" ||
    key === "read_exchange" ||
    detector === "reciprocal_reading" || detector === "tuba" ||
    detector === "tukar_baca" || detector === "mutual_reading";
  if (isTuba) {
    add(
      "Pola tukar baca: akun ini dan penulis lain saling membaca/membuka karya satu sama lain jauh lebih sering daripada pembaca biasa.",
      "Reciprocal-reading pattern: this account and other authors read/unlock each other's work far more than ordinary readers do.",
    );
    const ratio =
      n("reciprocal_ratio") ?? n("reciprocity_ratio") ??
      n("reciprocal_share") ?? n("mutual_ratio") ??
      n("exchange_ratio") ?? n("ratio") ??
      n("reciprocal_percent") ?? n("reciprocity_percent");
    if (ratio !== null && ratio > 0) {
      const percent = ratio <= 1 ? ratio * 100 : ratio;
      if (percent <= 100) {
        add(
          `Rasio tukar baca ${fmt(Math.round(percent), lang)}% — sebesar itu porsi bacaan yang bersifat timbal-balik dengan pasangan tukar bacanya.`,
          `Reciprocity ratio ${fmt(Math.round(percent), lang)}% — that share of the reading is reciprocal with the exchange partner(s).`,
        );
      } else {
        add(
          `Rasio tukar baca ${fmt(Math.round(ratio * 10) / 10, lang)} : 1 dibanding bacaan dari pembaca di luar pasangan tukar baca.`,
          `Reciprocal reading ratio ${fmt(Math.round(ratio * 10) / 10, lang)} : 1 versus reading from outside the exchange pair.`,
        );
      }
    }
    const given =
      n("reads_given") ?? n("chapters_read_of_partner") ??
      n("given_reads") ?? n("outgoing_reads") ?? n("unlocks_given");
    const received =
      n("reads_received") ?? n("partner_reads") ??
      n("received_reads") ?? n("incoming_reads") ?? n("unlocks_received");
    if (given !== null || received !== null) {
      add(
        `Dalam jendela deteksi: membaca/membuka karya pasangan ${fmt(given ?? 0, lang)} kali, dibaca/dibuka pasangan ${fmt(received ?? 0, lang)} kali.`,
        `In the detection window: read/unlocked the partner's work ${fmt(given ?? 0, lang)} times, was read/unlocked by the partner ${fmt(received ?? 0, lang)} times.`,
      );
    }
    const mutual =
      n("mutual_reads") ?? n("reciprocal_reads") ?? n("exchange_reads");
    if (mutual !== null)
      add(
        `${fmt(mutual, lang)} bacaan timbal-balik terdeteksi${n("total_reads") !== null ? ` dari total ${fmt(n("total_reads")!, lang)} bacaan` : ""}.`,
        `${fmt(mutual, lang)} reciprocal reads detected${n("total_reads") !== null ? ` out of ${fmt(n("total_reads")!, lang)} total reads` : ""}.`,
      );
    const partners =
      n("partner_count") ?? n("partners") ?? n("reciprocal_partners") ??
      n("reciprocal_pairs");
    if (partners !== null && partners > 0)
      add(
        `Terhubung dengan ${fmt(partners, lang)} pasangan tukar baca.`,
        `Linked to ${fmt(partners, lang)} reciprocal-reading partner(s).`,
      );
    // Backend evidence (abuse_reciprocal.go): reader/income mix.
    if (n("unique_readers") !== null)
      add(
        `${fmt(n("creator_readers") ?? 0, lang)} dari ${fmt(n("unique_readers")!, lang)} pembaca unik adalah akun kreator (${fmt(Math.round(n("creator_reader_percent") ?? 0), lang)}%).`,
        `${fmt(n("creator_readers") ?? 0, lang)} of ${fmt(n("unique_readers")!, lang)} unique readers are creator accounts (${fmt(Math.round(n("creator_reader_percent") ?? 0), lang)}%).`,
      );
    if (n("unlock_coins_total") !== null && n("unlock_coins_total")! > 0)
      add(
        `Penghasilan dari buka bab ${fmt(n("unlock_coins_from_creators") ?? 0, lang)} dari ${fmt(n("unlock_coins_total")!, lang)} koin berasal dari kreator (${fmt(Math.round(n("creator_income_percent") ?? 0), lang)}%).`,
        `${fmt(n("unlock_coins_from_creators") ?? 0, lang)} of ${fmt(n("unlock_coins_total")!, lang)} unlock coins came from creators (${fmt(Math.round(n("creator_income_percent") ?? 0), lang)}%).`,
      );
    const novels = Array.isArray(ev.novels) ? ev.novels : [];
    for (const nv of novels.slice(0, 3)) {
      if (!nv || typeof nv !== "object") continue;
      const rec = nv as Record<string, unknown>;
      const slug = typeof rec.novel_slug === "string" ? rec.novel_slug : "";
      const readers = typeof rec.unique_readers === "number" ? rec.unique_readers : null;
      const creators = typeof rec.creator_readers === "number" ? rec.creator_readers : null;
      const pct = typeof rec.creator_reader_percent === "number" ? rec.creator_reader_percent : null;
      if (slug && readers !== null)
        add(
          `Novel “${slug}”: ${fmt(creators ?? 0, lang)}/${fmt(readers, lang)} pembaca kreator (${fmt(Math.round(pct ?? 0), lang)}%).`,
          `Novel “${slug}”: ${fmt(creators ?? 0, lang)}/${fmt(readers, lang)} creator readers (${fmt(Math.round(pct ?? 0), lang)}%).`,
        );
    }
    const windowDays = n("window_days") ?? n("days");
    if (windowDays !== null && windowDays > 0)
      add(
        `Pola diamati selama ${fmt(windowDays, lang)} hari terakhir.`,
        `Pattern observed over the last ${fmt(windowDays, lang)} days.`,
      );
  }
  if (n("account_age_days") !== null && lines.length > 0)
    add(`Umur akun saat terdeteksi: ${fmt(n("account_age_days")!, lang)} hari.`,
        `Account age when detected: ${fmt(n("account_age_days")!, lang)} days.`);

  if (lines.length === 0) {
    // Free-text evidence (not JSON / no known keys): show it only if
    // it is not raw JSON or a bare UUID.
    const raw = evidence.trim();
    if (raw && raw !== "{}" && !raw.startsWith("{") && !UUID_RE.test(raw)) lines.push(raw);
    else add("Sistem mendeteksi pola ini otomatis; periksa akun terkait dan riwayat koinnya sebelum memutuskan.",
             "Detected automatically; check related accounts and coin history before deciding.");
  }

  const severity = riskScore >= 80 ? "high" : riskScore >= 50 ? "medium" : "low";
  const severityLabel = id
    ? severity === "high" ? "Tinggi" : severity === "medium" ? "Sedang" : "Rendah"
    : severity === "high" ? "High" : severity === "medium" ? "Medium" : "Low";

  const weakSharedOnly =
    key === "multi_account" &&
    shared && typeof shared === "object" &&
    Object.keys(shared as object).every((k) => k === "ip" || k === "ip_ua" || k === "user_agent");
  const recommendation = isTuba
    ? id
      ? "Saran: rasio ini bukti pola, bukan vonis — periksa akun pasangan tukar baca dan riwayat koin dan buka babnya. Tegur atau konfirmasi flag bila terbukti rekayasa; abaikan bila ini komunitas baca yang wajar. Jangan memblokir akun secara otomatis hanya dari rasio tukar baca."
      : "Suggestion: this ratio is pattern evidence, not a verdict — check the reciprocal-reading partner account(s) and their coin/unlock history. Warn or confirm the flag if it is engineered; dismiss if it is a genuine reading community. Never auto-ban on the reciprocity ratio alone."
    : weakSharedOnly
    ? id
      ? "Saran: IP bersama saja bisa berarti satu rumah/kampus/kantor — tandai ditinjau atau abaikan bila tidak ada pola nuyul lain; konfirmasi hanya bila akun terkait juga farming."
      : "Suggestion: a shared IP alone can mean one home/campus/office — mark reviewed or dismiss if there is no other farming pattern; confirm only if related accounts also farm."
    : severity === "high"
      ? id
        ? "Saran: periksa akun terkait, lalu konfirmasi untuk menahan hadiah koin gratis; pertimbangkan throttle/suspensi bila pola berlanjut."
        : "Suggestion: check related accounts, then confirm to hold free-coin rewards; consider throttle/suspension if it continues."
      : severity === "medium"
        ? id
          ? "Saran: periksa akun terkait dan riwayat koin; konfirmasi bila terbukti satu orang, abaikan bila wajar (mis. keluarga satu perangkat)."
          : "Suggestion: check related accounts and coin history; confirm if clearly one person, dismiss if legitimate (e.g. family sharing a device)."
        : id
          ? "Saran: sinyal lemah — tandai ditinjau atau abaikan kecuali ada flag lain pada akun yang sama."
          : "Suggestion: weak signal — mark reviewed or dismiss unless the same account has other flags.";

  return { label, lines, severity, severityLabel, recommendation, relatedIds: relatedIdsFromEvidence(ev) };
}

export interface DeviceDetail {
  rawAvailable: boolean;
  ip: string;
  ipHashPrefix: string;
  country: string;
  vpnSuspected: boolean;
  userAgent: string;
  device: string;
  browser: string;
  os: string;
  adblockSuspected: boolean;
  fingerprint: string;
  fingerprintHashPrefix: string;
}

export function toDeviceDetail(raw: unknown): DeviceDetail | null {
  if (!raw || typeof raw !== "object") return null;
  const d = raw as Record<string, unknown>;
  const s = (k: string) => (typeof d[k] === "string" ? (d[k] as string) : "");
  return {
    rawAvailable: d.raw_available === true,
    ip: s("ip"), ipHashPrefix: s("ip_hash_prefix"), country: s("country"),
    vpnSuspected: d.vpn_suspected === true,
    userAgent: s("user_agent"), device: s("device"), browser: s("browser"),
    os: s("os"), adblockSuspected: d.adblock_suspected === true,
    fingerprint: s("fingerprint"),
    fingerprintHashPrefix: s("fingerprint_hash_prefix"),
  };
}

/**
 * Staff-only IP/device rows. Hash-only detail (older flags, raw
 * never stored) must say so plainly — in particular it must never
 * claim "Perangkat: Bot/alat otomatis" just because no user-agent
 * was stored. A bot label only appears with a real stored UA.
 */
export function deviceDetailRows(
  detail: DeviceDetail,
  lang: AbuseLang,
): [string, string][] {
  const en = lang === "en";
  const rows: [string, string][] = [];
  if (detail.ip)
    rows.push([
      "IP",
      detail.ip +
        (detail.country ? ` (${detail.country})` : "") +
        (detail.vpnSuspected
          ? en
            ? " · VPN suspected"
            : " · diduga VPN"
          : ""),
    ]);
  else if (detail.ipHashPrefix)
    rows.push([
      "IP",
      en
        ? `not stored raw (hash ${detail.ipHashPrefix}…)`
        : `tidak tersimpan mentah (hash ${detail.ipHashPrefix}…)`,
    ]);
  if (detail.userAgent) {
    const deviceLine = [
      detail.device,
      detail.browser,
      detail.os && detail.os !== detail.device ? detail.os : "",
    ]
      .filter(Boolean)
      .join(" · ");
    if (deviceLine)
      rows.push([
        en ? "Device" : "Perangkat",
        deviceLine +
          (detail.adblockSuspected
            ? en
              ? " · adblock suspected"
              : " · diduga adblock"
            : ""),
      ]);
    rows.push(["User-agent", detail.userAgent]);
  } else if (detail.ipHashPrefix || detail.fingerprintHashPrefix || !detail.rawAvailable) {
    // Signals exist but the raw UA does not: say that, don't guess.
    rows.push([
      en ? "Device" : "Perangkat",
      en
        ? "not stored raw (hash only) — device/browser unknown"
        : "tidak tersimpan mentah (hanya hash) — perangkat/browser tidak diketahui",
    ]);
  }
  if (detail.fingerprint) rows.push(["Fingerprint", detail.fingerprint]);
  else if (detail.fingerprintHashPrefix)
    rows.push([
      "Fingerprint",
      en
        ? `hash only (${detail.fingerprintHashPrefix}…)`
        : `hanya hash (${detail.fingerprintHashPrefix}…)`,
    ]);
  return rows;
}
