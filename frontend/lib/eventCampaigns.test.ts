// Campaign reusable admin (000079): query audiens, payload
// admin, dan card campaign gaya disetujui Rizieq.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { buildCoinEventsQuery } from "./coinEvents.ts";

const read = (path: string) =>
  readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("query carries audience for reader/creator split", () => {
  const params = new URLSearchParams(
    buildCoinEventsQuery({ audience: "reader", status: "ongoing" }),
  );
  assert.equal(params.get("audience"), "reader");
});

test("admin payload carries campaign config", () => {
  const api = read("lib/adminConsoleApi.ts");
  for (const field of [
    "audience",
    "template",
    "recurrence",
    "max_participants",
    "max_claims",
    "contest_metric",
    "contest_novel_id",
    "winner_count",
  ]) {
    assert.ok(api.includes(`payload.${field}`), field);
  }
  assert.ok(api.includes("adminDeleteCoinEvent"));
  assert.ok(api.includes("adminPayContestWinners"));
  assert.ok(api.includes("RATE_TOGGLE_FIELDS"));
});

test("event page renders approved campaign cards", () => {
  const page = read("components/EventsClient.tsx");
  // Undang Teman: kode putus-putus + Bagikan + teman bergabung.
  assert.ok(page.includes("border-dashed"));
  assert.ok(page.includes('t["ev.share"]'));
  assert.ok(page.includes('t["ev.inviteJoined"]'));
  // Login Harian: grid 7 hari, hari 7 emas, Klaim Hari Ini.
  assert.ok(page.includes("grid-cols-7"));
  assert.ok(page.includes("#f5b301"));
  assert.ok(page.includes('t["ev.claimToday"]'));
  // Kontes Fansart banner blur + Lihat Peringkat + podium.
  assert.ok(page.includes('t["ev.contestFansart"]'));
  assert.ok(page.includes('t["ev.viewRanking"]'));
  assert.ok(page.includes("blur-md"));
  assert.ok(page.includes("contestEntries[1]"));
  // Tantangan Baca baris progres + template A/B/C admin.
  assert.ok(page.includes("progressBar(event)"));
  assert.ok(page.includes('event.template === "banner"'));
  assert.ok(page.includes('event.template === "row"'));
  assert.ok(page.includes('audience: "reader"'));
});

test("admin dashboard can rerun, delete, and pay contest winners", () => {
  const admin = read("components/AdminDashboardClient.tsx");
  for (const key of [
    "admx.eventAudience",
    "admx.eventTemplate",
    "admx.eventRecurrence",
    "admx.eventContestMetric",
    "admx.eventDuplicate",
    "admx.eventDelete",
    "admx.eventPayWinners",
    "admx.rateCheckinEnabled",
    "admx.rateReferralEnabled",
    "admx.rateStreakEnabled",
  ]) {
    assert.ok(admin.includes(key), key);
  }
  for (const type of [
    "streak_days",
    "give_likes",
    "write_comments",
    "post_fanwork",
    "fansart_contest",
  ]) {
    assert.ok(admin.includes(`value="${type}"`), type);
  }
});

test("event desktop grid + pill tab bar, community desktop sidebar", () => {
  const events = read("components/EventsClient.tsx");
  assert.ok(events.includes('variant="pill"'), "pill tab bar A");
  assert.ok(events.includes("md:grid-cols-2 xl:grid-cols-3"), "grid 2/3 kolom");
  assert.ok(events.includes("md:col-span-2 xl:col-span-3"), "banner membentang");
  const tabs = read("components/MarketplaceUi.tsx");
  assert.ok(tabs.includes('variant = "underline"'), "pemakai lain tidak berubah");
  assert.ok(
    tabs.includes("aks-slide-indicator") && tabs.includes("bg-ice-calm") &&
      tabs.includes('isActive\n                  ? "text-white"'),
    "tab aktif ice blue (indikator geser + teks putih)",
  );
  const community = read("components/CommunityClient.tsx");
  assert.ok(community.includes("lg:grid-cols-[minmax(0,1fr)_320px]"), "feed + sidebar");
  assert.ok(community.includes("sticky top-24 hidden"), "sidebar sticky desktop saja");
  assert.ok(community.includes('sort: "popular"'), "novel ramai data asli");
  assert.ok(!community.includes("UnderlineTabs"), "komunitas tanpa tab bar");
});

test("event detail besar + S&K per event admin (000081)", () => {
  const page = read("components/EventsClient.tsx");
  assert.ok(page.includes('panelClassName="max-w-3xl'));
  assert.ok(page.includes("max-sm:h-[96dvh]"));
  assert.ok(page.includes('t["ev.termsTitle"]'));
  assert.ok(page.includes('t["ev.termsGeneral"]'));
  assert.ok(page.includes("eventTerms(detail, lang)"));
  const api = read("lib/adminConsoleApi.ts");
  assert.ok(api.includes("payload.terms_id"));
  assert.ok(api.includes("payload.terms_en"));
  const admin = read("components/AdminDashboardClient.tsx");
  assert.ok(admin.includes('id="event-terms_id"'));
  assert.ok(admin.includes('id="event-terms_en"'));
  const coins = read("lib/coinsApi.ts");
  assert.ok(coins.includes('pickString(row, "terms_id")'));
});
