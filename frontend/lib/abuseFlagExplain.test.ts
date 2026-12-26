// Run: node --test lib/abuseFlagExplain.test.ts
import assert from "node:assert/strict";
import test from "node:test";
import {
  deviceDetailRows,
  explainAbuseFlag,
  flagDisplayName,
  signalTypeLabel,
  toDeviceDetail,
} from "./abuseFlagExplain.ts";

test("multi_account shared IP reads as human Indonesian, no JSON/UUID", () => {
  const ex = explainAbuseFlag(
    "multi_account",
    JSON.stringify({
      detector: "shared_signals",
      shared_signals: { ip: 6 },
      related_user_ids: ["74174ab0-dd0a-4125-858f-a77f020a2d05"],
    }),
    45,
    "id",
  );
  assert.equal(ex.label, "Akun ganda");
  assert.ok(ex.lines.some((l) => l.includes("6 akun berbagi IP yang sama")));
  assert.equal(ex.severity, "low");
  assert.ok(ex.recommendation.includes("satu rumah/kampus/kantor"));
  assert.deepEqual(ex.relatedIds, ["74174ab0-dd0a-4125-858f-a77f020a2d05"]);
  assert.ok(!JSON.stringify(ex.lines).includes("74174ab0"));
});

test("every known reason gets an Indonesian label + severity + recommendation", () => {
  for (const reason of [
    "multi_account","device_sharing","identity_match","account_cluster",
    "coin_farming","referral_farming","behavior","impossible_reading",
    "scraper_bot","bot_activity","like_manipulation","rating_manipulation",
    "plagiarism",
  ]) {
    const ex = explainAbuseFlag(reason, "{}", 85, "id");
    assert.ok(!ex.label.includes("_"), reason);
    assert.equal(ex.severityLabel, "Tinggi");
    assert.ok(ex.recommendation.startsWith("Saran:"));
    assert.ok(ex.lines.length > 0);
  }
});

test("scraper / farming / plagiarism evidence numbers are explained", () => {
  const scraper = explainAbuseFlag("scraper_bot",
    JSON.stringify({ detector: "chapter_access_velocity", distinct_chapters_1h: 150, hits_1h: 200, bot_ua_hits: 90, ip_hash: "abc" }), 95, "id");
  assert.ok(scraper.lines.some((l) => l.includes("150 bab berbeda")));
  assert.ok(!scraper.lines.join(" ").includes("abc"));
  const farm = explainAbuseFlag("coin_farming",
    JSON.stringify({ detector: "event_claim_device_chain", cluster_accounts: 4, cluster_reward_coins: 300 }), 75, "id");
  assert.ok(farm.lines.some((l) => l.includes("4 akun dalam satu kelompok")));
  assert.ok(!farm.lines.join(" ").includes("300"), "angka koin hadiah tidak ditampilkan");
  const plag = explainAbuseFlag("plagiarism",
    JSON.stringify({ detector: "shingle_similarity", similarity: 0.82, source_novel: "asli", source_chapter: 3 }), 90, "id");
  assert.ok(plag.lines.some((l) => l.includes("82%")));
});

test("toDeviceDetail maps staff device detail", () => {
  const d = toDeviceDetail({ raw_available: true, ip: "203.0.113.7", device: "SM-A145F (HP)", browser: "Chrome 131", user_agent: "Mozilla/5.0", fingerprint: "fp123" });
  assert.equal(d?.ip, "203.0.113.7");
  assert.equal(d?.device, "SM-A145F (HP)");
  assert.equal(toDeviceDetail(null), null);
});

test("signal labels are human Indonesian, not half-English keys", () => {
  assert.equal(signalTypeLabel("pen_name", "id"), "Nama pena (hash)");
  assert.equal(
    signalTypeLabel("ip_ua", "id"),
    "IP + browser/perangkat yang sama",
  );
  assert.equal(signalTypeLabel("email_alias", "id"), "Alias email (hash)");
  assert.equal(signalTypeLabel("user_agent", "id"), "Browser (user-agent)");
  assert.equal(signalTypeLabel("pen_name", "en"), "Pen name (hash)");
});

test("flag header name never falls back to a raw UUID", () => {
  const uuid = "74174ab0-dd0a-4125-858f-a77f020a2d05";
  assert.equal(flagDisplayName("Sari", "sari@example.com", "id"), "Sari");
  assert.equal(flagDisplayName(uuid, "sari@example.com", "id"), "sari@example.com");
  assert.equal(flagDisplayName("", "", "id"), "Pengguna tanpa nama");
  assert.equal(flagDisplayName(uuid, "", "en"), "Unnamed user");
});

test("hash-only device detail is honest, never claims bot", () => {
  const rows = deviceDetailRows(
    {
      rawAvailable: false,
      ip: "",
      ipHashPrefix: "abc123",
      country: "",
      vpnSuspected: false,
      userAgent: "",
      device: "",
      // Even if a stale backend sends the old bot label with no UA:
      browser: "Bot / alat otomatis",
      os: "",
      adblockSuspected: false,
      fingerprint: "",
      fingerprintHashPrefix: "def456",
    },
    "id",
  );
  const text = rows.map(([k, v]) => `${k}: ${v}`).join("\n");
  assert.ok(!text.includes("Bot"), text);
  assert.ok(text.includes("Perangkat: tidak tersimpan mentah (hanya hash)"), text);
  assert.ok(text.includes("IP: tidak tersimpan mentah (hash abc123…)"), text);
});

test("real stored bot UA still shows as bot device", () => {
  const rows = deviceDetailRows(
    {
      rawAvailable: true,
      ip: "203.0.113.7",
      ipHashPrefix: "abc123",
      country: "ID",
      vpnSuspected: false,
      userAgent: "curl/8.0",
      device: "",
      browser: "Bot / alat otomatis",
      os: "",
      adblockSuspected: false,
      fingerprint: "",
      fingerprintHashPrefix: "",
    },
    "id",
  );
  assert.ok(rows.some(([k, v]) => k === "Perangkat" && v.includes("Bot")));
  assert.ok(rows.some(([k, v]) => k === "IP" && v.includes("203.0.113.7")));
});

test("tuba flag: Indonesian label, ratio evidence humanized, no auto-ban", () => {
  const partner = "74174ab0-dd0a-4125-858f-a77f020a2d05";
  for (const reason of ["reciprocal_reading", "tuba", "tukar_baca"]) {
    const ex = explainAbuseFlag(
      reason,
      JSON.stringify({
        detector: "reciprocal_reading",
        reciprocal_ratio: 0.87,
        reads_given: 42,
        reads_received: 40,
        partner_count: 3,
        window_days: 14,
        partner_user_ids: [partner],
      }),
      70,
      "id",
    );
    assert.equal(ex.label, "Tukar baca antar penulis (tuba)", reason);
    assert.ok(ex.lines.some((l) => l.includes("Pola tukar baca")), reason);
    assert.ok(ex.lines.some((l) => l.includes("Rasio tukar baca 87%")), reason);
    assert.ok(
      ex.lines.some((l) => l.includes("42 kali") && l.includes("40 kali")),
      reason,
    );
    assert.ok(ex.lines.some((l) => l.includes("3 pasangan tukar baca")), reason);
    assert.ok(ex.lines.some((l) => l.includes("14 hari")), reason);
    assert.ok(ex.recommendation.includes("Jangan memblokir akun secara otomatis"), reason);
    assert.deepEqual(ex.relatedIds, [partner], reason);
    assert.ok(!JSON.stringify(ex.lines).includes(partner), reason);
  }
  // Percent-shaped ratio + mutual counts also read humanly.
  const pct = explainAbuseFlag(
    "reciprocal_reading",
    JSON.stringify({ reciprocal_percent: 92, mutual_reads: 55, total_reads: 60 }),
    85,
    "id",
  );
  assert.ok(pct.lines.some((l) => l.includes("Rasio tukar baca 92%")));
  assert.ok(pct.lines.some((l) => l.includes("55 bacaan timbal-balik") && l.includes("60")));
  // EN stays English.
  const en = explainAbuseFlag(
    "reciprocal_reading",
    JSON.stringify({ reciprocal_ratio: 0.5 }),
    60,
    "en",
  );
  assert.equal(en.label, "Reciprocal reading between authors");
  assert.ok(en.lines.some((l) => l.includes("Reciprocity ratio 50%")));
  assert.ok(en.recommendation.includes("Never auto-ban"));
});
