// Regression: batch perbaikan 3 halaman (Maulana, 2026-12-17).
// Komunitas tanpa headline/pencarian + ikon saja; Event hanya
// tab Sedang Berlangsung/Mendatang/Berakhir dengan card banner +
// Detail/Bergabung; Pekerjaan (bukan Pasar Kerja) dengan card
// dan modal detail berisi Lamar/Rekrut. Ikon filter/search ada
// di ujung kanan navbar tab dan aktif untuk tab yang dibuka
// saja (Pekerjaan + Event), state tiap tab terpisah.
// Run: node --test lib/batchPages.test.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { buildCoinEventsQuery } from "./coinEvents.ts";
import { toCommunityPost } from "./posts.ts";

const read = (path: string) =>
  readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("komunitas: no headline, no feed search, icon-only composer", () => {
  const community = read("components/CommunityClient.tsx");
  assert.ok(!community.includes('t["post.title"]'), "headline gone");
  assert.ok(!community.includes('t["post.subtitle"]'), "subtitle gone");
  assert.ok(!community.includes("post.searchPlaceholder"), "search gone");
  assert.ok(community.includes('aria-label={t["post.addImage"]}'));
  assert.ok(community.includes('aria-label={t["post.attachNovel"]}'));
  assert.ok(!community.includes('{t["post.addImage"]}</span>'));
  assert.ok(!community.includes('{t["post.attachNovel"]}</span>'));
});

test("post card: icon-only like/comment/share with real counts", () => {
  const card = read("components/PostCard.tsx");
  assert.ok(!card.includes('{t["post.like"]}</span>'));
  assert.ok(!card.includes('{t["post.comment"]}</span>'));
  assert.ok(!card.includes('{t["post.share"]}</span>'));
  assert.ok(card.includes("post.likeCount"));
  assert.ok(card.includes("post.commentCount"));
  assert.ok(card.includes("post.shareCount"));
  assert.ok(card.includes("sharePostApi"), "share counted server-side");
  const post = toCommunityPost({ id: "p1", share_count: 7 });
  assert.equal(post?.shareCount, 7);
});

test("event page: two tabs (Berlangsung/Mendatang), banner card, detail + join, no check-in UI", () => {
  const page = read("app/acara/page.tsx");
  assert.ok(page.includes("EventsClient"));
  assert.ok(!page.includes('variant="events"'));
  const events = read("components/EventsClient.tsx");
  for (const key of ["ev.tabOngoing", "ev.tabUpcoming"]) {
    assert.ok(events.includes(key), key);
  }
  assert.ok(events.includes("bannerUrl"), "banner on card");
  assert.ok(events.includes("participantsCount"), "participant count");
  assert.ok(events.includes('t["ev.detail"]'));
  assert.ok(events.includes("joinCoinEvent"));
  // AKSPEN: Event tetap, tapi tanpa klaim hadiah koin — detail
  // modal hanya progres + S&K + Bergabung (joinButton(detail)).
  assert.ok(!events.includes("claimCoinEvent"), "no coin claim in detail modal");
  assert.ok(events.includes("joinButton(detail)"), "join stays in detail modal");
  assert.ok(events.includes('t["ev.termsTitle"]'), "terms stay in detail modal");
  for (const banned of ["cn.tabStreak", "cn.tabReferral", "cn.checkInTitle", "ev.subtitle", "cn.balance"]) {
    assert.ok(!events.toLowerCase().includes(banned.toLowerCase()), banned);
  }
  assert.ok(!events.includes("ev.tabEnded"), "no Berakhir tab (Maulana, 2026-12-17)");
});

test("pekerjaan/marketplace: closed in AKSPEN, no doors anywhere", () => {
  // Member = Pembaca + Penulis only; no Editor/Translator/
  // Ilustrator/Voice Over/Partner marketplace jobs.
  const shell = read("components/AppShell.tsx");
  assert.ok(!shell.includes('creatorHrefForHost("/marketplace")'), "no Pekerjaan door");
  assert.ok(!shell.includes('href: "/jobs"'), "no Jobs nav");
  assert.ok(!shell.includes('"/contracts"'), "no Kontrak nav");
  for (const route of [
    "app/marketplace/page.tsx",
    "app/marketplace/new/page.tsx",
    "app/contracts/page.tsx",
  ]) {
    assert.ok(read(route).includes("notFound()"), `${route} closed`);
  }
});

test("navbar trailing icons: right end of tab bar, active tab only", () => {
  const ui = read("components/MarketplaceUi.tsx");
  assert.ok(ui.includes("trailing"), "UnderlineTabs trailing prop");
  assert.ok(ui.includes("TabToolbarIcons"), "shared tab toolbar icons");
  assert.ok(ui.includes("shrink-0"), "icons never squeezed out on phones");
  assert.ok(ui.includes("min-w-0 flex-1"), "tab row shrinks/scrolls instead");
  // Contract detail keeps the plain tab bar (no trailing icons).
  const contract = read("components/ContractDetailClient.tsx");
  assert.ok(!contract.includes("trailing"), "contract tabs unchanged");

  const market = read("components/MarketplaceClient.tsx");
  assert.ok(market.includes("trailing={"), "icons in the tab navbar");
  assert.ok(
    market.includes('tab === "lowongan" ? filterOpen : talentFilterOpen'),
    "filter icon controls the active tab",
  );
  assert.ok(
    market.includes('tab === "lowongan" ? searchOpen : talentSearchOpen'),
    "search icon controls the active tab",
  );
  assert.ok(
    market.includes('tab === "lowongan" ? hasFilters : talentHasFilters'),
    "indicator dot follows the active tab",
  );
  assert.ok(
    !market.includes("Toolbar ikon saja: filter di pojok kiri"),
    "separate toolbar row gone",
  );
  const talent = read("components/TalentSearch.tsx");
  assert.ok(talent.includes("onHasFiltersChange"), "talent reports filter state");
  assert.ok(
    !talent.includes("Toolbar ikon saja: filter kiri"),
    "talent toolbar row gone",
  );
});

test("event: navbar icons with per-tab search/filter state", () => {
  const events = read("components/EventsClient.tsx");
  assert.ok(events.includes("trailing={"), "icons in the tab navbar");
  assert.ok(events.includes("Record<EventTab, EventTabState>"), "per-tab state");
  assert.ok(events.includes('t["ev.filter"]'));
  assert.ok(events.includes('t["ev.search"]'));
  assert.ok(events.includes("q: state.q"), "search via q parameter");
  assert.ok(events.includes("category: state.category"), "category filter");
  assert.ok(events.includes("genre: state.genre"), "genre filter");
  assert.ok(events.includes('t["ev.filterCategory"]'));
  assert.ok(events.includes('t["ev.filterGenre"]'));
  assert.ok(events.includes('t["cn.eventsNoMatch"]'), "honest filtered empty state");
  assert.ok(events.includes('t["ev.resetFilters"]'), "clear filters action");
  assert.match(
    buildCoinEventsQuery({ status: "ongoing", q: "lomba", category: "koin", genre: "fantasi" }),
    /q=lomba.*category=koin.*genre=fantasi.*status=ongoing/,
  );
});
