// Mobile layout guards (Melfisa HP audit, head 69572c8, 390x844).
//
// Root causes pinned here so the class cannot regress silently:
// 1. Overflow: `grid lg:grid-cols-[220px_1fr]` has one implicit
//    column on phones; implicit tracks size to max-content, so the
//    role-studio nav row stretched the column to 486-959px and every
//    action button landed off-screen (overflow-x: clip hid it).
//    globals.css gives .grid a minmax(0,1fr) base column and lets
//    grid items shrink; utilities still override.
// 2. Glued/split words: "Belumada rating", "AbsenHarian",
//    "15Des2026,19.20" are single text nodes — the space exists in
//    the DOM but Plus Jakarta's narrow space (plus negative heading
//    tracking) reads as glued; conversely uppercase labels at
//    tracking >= 0.1em split into fake words ("RAT ING",
//    "MARKET PLACE"). Body word-spacing + calmer label tracking.
// 3. Touch targets under 40px were systematic in the shared button
//    sizing system itself (secondary/ghost 38, small/pill 34).
// Run: node --test lib/mobileLayout.test.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { likeRatingOf } from "./mock.ts";

const root = new URL("..", import.meta.url).pathname;
const read = (rel: string) => readFileSync(join(root, rel), "utf8");
const globals = read("app/globals.css");

// Surfaces this audit owned: layout shell, role studios, coins
// referral, hero/detail/cover. (Editor/reader/admin have their own
// streams; the shared globals rules above cover them at the root.)
const FOCUS = [
  "components/AppShell.tsx",
  "components/CoinsClient.tsx",
  "components/HeroCarousel.tsx",
  "components/NovelDetailClient.tsx",
  "components/NovelCover.tsx",
  "components/StudioRolePanels.tsx",
  "components/EditorStudioClient.tsx",
  "components/StudioVoiceClient.tsx",
  "components/StudioIllustratorClient.tsx",
  "components/TranslatorWorkbench.tsx",
  "components/SuggestionModePanel.tsx",
  "components/EditorWorkspace.tsx",
  "components/ThemeToggle.tsx",
  "components/LegalPage.tsx",
  "components/ReportButton.tsx",
  "components/PlagiarismClaim.tsx",
];

test("grid base column cannot size to max-content (role-studio overflow)", () => {
  assert.match(globals, /\.grid\s*\{\s*grid-template-columns:\s*minmax\(0,\s*1fr\);/);
  assert.match(globals, /\.grid > \*\s*\{\s*min-width:\s*0;/);
  // StudioShell (2026-12-16) is deleted (audit 2026-12-24, no
  // caller left): role studios use the floating frame below.
  // Writer studio left StudioShell 2026-12-17 (Maulana: tab
  // navbar Beranda|Karya|Statistik, no sidebar/drawer); Editor,
  // Illustrator, and Voice followed 2026-12-21
  // (Antrean|Ruang Kerja|+|Statistik|Penawaran; translator
  // disamakan 2026-12-23, Ilustrator/VO diklasifikasi 2026-12-24).
  const writerHub = read("components/StudioHubClient.tsx");
  assert.ok(writerHub.includes("<WriterStudio"), "writer uses tab studio");
  assert.ok(
    read("components/EditorStudioClient.tsx").includes("<EditorStudioFrame"),
    "editor/translator use floating frame",
  );
  for (const file of [
    "components/StudioVoiceClient.tsx",
    "components/StudioIllustratorClient.tsx",
  ]) {
    const src = read(file);
    assert.ok(src.includes("<CreatorStudioFrame"), `${file}: must use CreatorStudioFrame`);
    assert.ok(!src.includes("<StudioShell"), `${file}: no sidebar shell`);
    assert.ok(
      !src.includes("overflow-x-auto pb-1 lg:flex-col"),
      `${file}: role nav strip must be gone`,
    );
  }
});

test("word spacing root fix present; label tracking stays calm", () => {
  // Re-audits 2026-12-16: 0.03em and then 0.09em both still read
  // glued ("AbsenHarian", "TerbitkanSekarang") — Jakarta's space
  // advance is 0.17em (measured from the shipped woff2) against
  // a wide 0.572em 'a'. Body correction is 0.13em (effective
  // 0.30em space), stated on form controls too so UA/preflight
  // font resets cannot drop it; Newsreader text (0.229em space)
  // opts back down to 0.01em.
  assert.match(globals, /word-spacing:\s*0\.13em;/);
  assert.match(
    globals,
    /button,\s*input,\s*select,\s*textarea,\s*label \{\s*word-spacing:\s*0\.13em;/,
  );
  assert.match(globals, /\.font-reader,[\s\S]*?word-spacing:\s*0\.01em;/);
  // Touch floor: coarse pointers never render a button/select/
  // tab/text input under 44px, whatever utility it carries.
  assert.match(globals, /@media \(pointer: coarse\) \{[\s\S]*?min-height:\s*44px !important;/);
  // Remainder: standalone links and 20px checkboxes.
  assert.match(globals, /a\[href\]:not\(\.aks-btn-primary\)[\s\S]*?min-height:\s*44px !important;/);
  assert.match(globals, /input\[type="checkbox"\],[\s\S]*?width:\s*24px !important;/);
  assert.match(globals, /label:has\(> input\[type="checkbox"\]\)[\s\S]*?min-height:\s*44px !important;/);
  for (const cls of ["aks-kicker", "aks-stat-label"]) {
    const m = globals.match(
      new RegExp(`\\.${cls} \\{[^}]*tracking-\\[([0-9.]+)em\\]`),
    );
    assert.ok(m, `${cls} tracking not found`);
    assert.ok(Number(m[1]) <= 0.04, `${cls} tracking ${m[1]}em splits words`);
  }
  // No wide-tracking uppercase labels in the audited surfaces
  // (cover imprint at 0.14em/9px is the one deliberate exception).
  for (const file of FOCUS) {
    const src = read(file);
    const wide = [...src.matchAll(/tracking-\[(0\.\d+)em\]/g)]
      .map((m) => Number(m[1]))
      .filter((v) => v >= 0.16);
    assert.deepEqual(wide, [], `${file}: tracking ${wide} splits words`);
    assert.ok(!/tracking-(widest|wider)/.test(src), `${file}: tracking-widest`);
  }
});

test("shared button system and audited surfaces keep >=44px targets", () => {
  for (const cls of [
    "aks-btn-primary",
    "aks-btn-secondary",
    "aks-btn-ghost",
    "aks-btn-danger",
    "aks-btn-sm",
    "aks-pill",
  ]) {
    const m = globals.match(
      new RegExp(`\\.${cls} \\{[^}]*min-h-\\[(\\d+)px\\]`),
    );
    assert.ok(m, `${cls} min-h not found`);
    assert.ok(Number(m[1]) >= 44, `${cls} is ${m[1]}px`);
  }
  for (const file of FOCUS) {
    const small = [...read(file).matchAll(/min-h-\[(\d+)px\]/g)]
      .map((m) => Number(m[1]))
      .filter((v) => v >= 28 && v < 44); // badges (18px) are not targets
    assert.deepEqual(small, [], `${file}: min-h ${small} under 44px`);
  }
});

test("hero novel slide: banner blur cover + cover utuh, Baca + Detail", () => {
  const hero = read("components/HeroCarousel.tsx");
  assert.ok(hero.includes("h-[320px]"), "hero slides share one fixed frame height");
  // Rizieq, 2026-12-20: banner landscape = cover itu sendiri
  // di-fill lalu diblur + digelapkan; cover asli UTUH portrait
  // kiri (fit contain, tidak kepotong), konsisten detail anime.
  assert.ok(
    hero.includes("scale-125 object-cover blur-2xl"),
    "hero banner is own cover filled + blurred",
  );
  assert.ok(hero.includes('fit="contain"'), "hero cover shown whole, not cropped");
  assert.ok(hero.includes("lg:w-[200px]"), "desktop hero cover bigger, still whole");
  assert.ok(hero.includes("metaCompact"), "phone rating/suka/bab beside cover");
  assert.ok(hero.includes("bg-ice-calmHover"), "typographic/broken cover falls back to safe solid ground");
  assert.ok(hero.includes("Tanpa indikator titik slide"), "no slide dots/arrows, hero stays clean");
  assert.ok(hero.includes("bg-graphite/65"), "flat scrim keeps hero text readable");
  assert.ok(hero.includes("t.viewDetail"), "novel hero has a Detail button");
  assert.ok(hero.includes("t.readNow"), "novel hero has a Baca button");
  assert.ok(
    hero.includes("/chapter/${bacaChapter}"),
    "Baca goes to the chapter route (login gate for guests)",
  );
  assert.ok(
    hero.includes("line-clamp-2 break-words font-reader text-[22px]"),
    "hero novel title max 2 lines at every size, ellipsis beyond",
  );
  assert.ok(!hero.includes("line-clamp-3 break-words font-reader"), "no 3-line hero title");
  assert.ok(
    !hero.includes("NovelActionBar"),
    "no library/like/menu actions on the novel hero slide",
  );
  const detail = read("components/NovelDetailClient.tsx");
  // Anime detail header (Rizieq, 2026-12-20): backdrop = the
  // novel's own cover blurred + darkened, cover itself UTUH
  // portrait left (fit contain, never fill/crop), genre/title/
  // author/rating beside it; stats + buttons rata halaman below.
  assert.ok(detail.includes("blur-2xl") && detail.includes("bg-graphite/65"), "detail backdrop is own cover blurred + darkened flat");
  assert.ok(detail.includes('fit="contain"'), "detail cover shown whole, not cropped");
  assert.ok(detail.includes("isTypographicCover") && detail.includes("bg-ice-calmHover"), "typographic/broken cover falls back to safe solid ground");
  assert.ok(detail.includes("bare"), "detail cover has no title overlay");
  assert.ok(detail.includes("t.startReading"), "big Mulai Baca button");
  assert.ok(detail.includes("t.continueReadingLong"), "Lanjutkan Baca when already reading");
  assert.ok(detail.includes("ShareNovelButton") && detail.includes("iconOnly"), "share icon button in the read row");
  assert.ok(!detail.includes("<LikeButton") && !detail.includes("CommentIcon"), "no like/comment buttons on detail");
  assert.ok(detail.includes("withIcon"), "report carries the red ! icon");
  assert.ok(detail.includes("{t.by}"), "oleh + pen name beside cover");
  assert.ok(detail.includes("onDark"), "report form readable on dark header backdrop");
  // AKSPEN: ⋯ pojok kanan atas hanya Tambah ke Koleksi +
  // Laporkan; Buat Fanfic/Penawaran jasa dicabut.
  assert.ok(detail.includes("absolute right-3 top-3"), "⋯ menu top-right of header");
  assert.ok(!detail.includes("t.fanficCreate"), "no Buat Fanfic in menu");
  assert.ok(!detail.includes("t.offerMenu"), "no Penawaran in menu");
  assert.ok(!detail.includes("ServiceOfferDialog"), "no service offer dialog");
  assert.ok(detail.includes("Tambah ke Koleksi"), "menu has Tambah ke Koleksi");
  assert.ok(detail.includes("menuItem"), "Laporkan inside menu");
  assert.ok(!detail.includes("justify-end gap-1 border-t border-white/15"), "old ⋯/Laporkan bottom bar gone");
  assert.ok(detail.includes("rounded-full bg-ice-calm"), "rating badge beside title block");
  assert.ok(detail.includes("t.readersLabel") && detail.includes("t.likesLabel") && detail.includes("t.statusLabel"), "labeled stats Suka/Pembaca/Bab/Status");
  assert.ok(detail.includes("grid w-full grid-cols-4"), "stats one row rata halaman phone + desktop");
  assert.equal((detail.match(/className="min-w-0 text-center"/g) || []).length, 4, "four stats centered in their columns");
  // Desktop mockup: stats+buttons inside header right of the
  // bigger cover; phone below header; body two columns desktop
  // (sinopsis+tag kiri, daftar bab kanan), one column phone.
  assert.ok(detail.includes("w-[118px]") && detail.includes("min-[400px]:w-[132px]"), "phone cover big like approved mockup");
  assert.ok(detail.includes("lg:w-[240px]"), "desktop cover bigger, still whole");
  assert.ok(detail.includes("hidden lg:block") && detail.includes("renderActions(true)"), "desktop buttons inside header right of cover");
  assert.ok(detail.includes("lg:hidden") && detail.includes("renderActions(false)"), "phone buttons below header");
  assert.equal((detail.match(/renderStats\(true\)/g) || []).length, 1, "stats once, in header bottom bar");
  assert.ok(detail.includes("lg:grid lg:grid-cols-2 lg:gap-x-14"), "desktop body two columns rata halaman");
  assert.ok(detail.includes("readLater"), "Baca Nanti button beside read button");
  assert.ok(
    detail.includes('h-[52px] min-w-0 flex-[1.15] items-center justify-center whitespace-nowrap'),
    "phone read button only slightly wider than Baca Nanti, label never wraps",
  );
  assert.ok(
    detail.includes('min-[480px]:flex-[2]'),
    "wider screens restore the primary 2:1 share",
  );
  assert.ok(
    detail.includes('h-[52px] gap-1.5 whitespace-nowrap'),
    "Baca Nanti same height, label never wraps",
  );
  assert.ok(
    !detail.includes('[&_svg]:hidden') && detail.includes('[&_svg]:h-[18px]'),
    "Baca Nanti bookmark icon always visible, never squeezed out",
  );
  assert.ok(
    detail.includes('h-[52px] w-12 shrink-0 min-[360px]:w-[52px]'),
    "share button square with the 52px row",
  );
  assert.ok(!detail.includes("PlagiarismClaim"), "claim links removed from detail");
  assert.ok(detail.includes("/jelajahi?genre="), "genre chip filters Jelajahi");
  assert.ok(detail.includes("/jelajahi?tags="), "tag chips filter Jelajahi");
  assert.ok(
    detail.includes('className="mt-4 flex w-full flex-wrap gap-2"') &&
      detail.includes("flex-auto items-center justify-center"),
    "classification chips grow to fill each row full width, not bunched left",
  );
  // Chapter list (Rizieq): no row numbers, 10/page phone, 20/page
  // desktop two columns column-major, pagination centered below.
  assert.ok(detail.includes("isDesktop ? 20 : 10"), "chapter page size 20 desktop / 10 phone");
  assert.ok(detail.includes("visibleChapters.slice(0, 10)") && detail.includes("visibleChapters.slice(10, 20)"), "desktop chapters 20 stacked in right column");
  assert.ok(detail.includes("table-fixed") && detail.includes("<colgroup>"), "chapter list is a fixed-layout table with fixed columns");
  assert.ok(detail.includes("justify-center") && detail.includes("paginationWindow"), "chapter pagination centered at bottom");
  assert.ok(!detail.includes("w-10 shrink-0 text-center font-reader"), "no chapter row numbers");
});

test("zero rating means no rating, never 0,0", () => {
  assert.equal(likeRatingOf({ likeRating: 0, ratingPercent: 0 }), null);
  assert.equal(likeRatingOf({ likeRating: null, ratingPercent: null }), null);
  assert.equal(likeRatingOf({ likeRating: 4.6, ratingPercent: null }), 4.6);
  assert.equal(likeRatingOf({ likeRating: null, ratingPercent: 92 }), 4.6);
});

test("cover type scales with cover width; hero chip present", () => {
  const cover = read("components/NovelCover.tsx");
  assert.ok(cover.includes("cqw"), "cover title must be container-relative");
  assert.ok(!/tracking-\[0\.0[7-9]em\]/.test(cover), "cover meta tracking splits");
  const hero = read("components/HeroCarousel.tsx");
  assert.ok(hero.includes("t.heroKicker"), "editor's-pick chip on novel hero");
  // Filter result count ("22 novel") never truncates; sort shrinks.
  const filter = read("components/FilterBar.tsx");
  assert.ok(filter.includes("shrink-0 whitespace-nowrap tabular-nums"));
});

test("marketplace/gift closed in AKSPEN; reader bar stays; ID labels", () => {
  // AKSPEN: marketplace/Pekerjaan dan gift koin dicabut. Rute
  // marketplace melayani 404 bermerek, shell tidak punya pintu
  // Pekerjaan/Koin, dan reader/detail/profil tidak merender
  // tombol hadiah.
  const mpRoute = read("app/marketplace/page.tsx");
  assert.ok(mpRoute.includes("notFound()"), "marketplace route closed");
  const shell = read("components/AppShell.tsx");
  assert.ok(!shell.includes('creatorHrefForHost("/marketplace")'), "no Pekerjaan door");
  assert.ok(!shell.includes('href="/coins"'), "no Koin door");
  const readerBar = read("components/ReaderClient.tsx");
  assert.ok(readerBar.includes("Floating reader bar"), "reader floating bar");
  assert.ok(readerBar.includes("Bab Berikutnya ›") && readerBar.includes("goNextChapter"), "reader varian C tombol bab berikutnya");
  assert.ok(readerBar.includes('"Selesai"'), "bab terakhir tombol selesai");
  assert.ok(!readerBar.includes("· ${scrollPercent}%"), "reader tanpa persen");
  assert.ok(readerBar.includes("Kenyamanan membaca"), "sheet kenyamanan");
  assert.ok(!readerBar.includes("GiftButton"), "no gift in reader");
  assert.ok(!read("components/NovelDetailClient.tsx").includes("GiftButton"), "no gift on detail");
  assert.ok(!read("components/PublicProfileClient.tsx").includes("GiftButton"), "no gift on profile");
  const dict = read("lib/dictionaries.ts");
  const idHalf = dict.slice(0, dict.indexOf("const en"));
  for (const bad of ["Tarif & Fee", "Budget (koin)", "check-in dulu"]) {
    assert.ok(!idHalf.includes(bad), `ID dictionary still has ${bad}`);
  }
});

test("editor queue table + translator panes + voice upload preview (HP 390)", () => {
  // Editor queue: compact table, row click opens review, no stacked
  // Buku/Selesai/Buka buttons (Rizieq, 2026-12-22).
  const queue = read("components/EditorQueue.tsx");
  assert.ok(queue.includes("<table"));
  assert.ok(queue.includes("table-fixed"));
  assert.ok(queue.includes("onClick={open}"));
  assert.ok(!queue.includes('t["estudio.queueBook"]'));
  assert.ok(!queue.includes('t["estudio.queueOpen"]'));
  // Rows stay one short line (Rizieq, 2026-12-22: "masih
  // kepanjangan"): title truncates, status is a short badge,
  // deadline is date-only, Selesai is a small icon button.
  assert.ok(queue.includes('className="truncate text-[13px]'));
  assert.ok(queue.includes('L("Baru", "New")'));
  assert.ok(!queue.includes('t["estudio.stateOpen"]'));
  assert.ok(queue.includes("h-11 w-11 items-center justify-center rounded-full"));
  // The second Editor queue (Ruang Kerja panel) follows the same
  // concise-table rule, not the old stacked list.
  const panels = read("components/StudioRolePanels.tsx");
  assert.ok(panels.includes('lang === "id" ? "Pekerjaan" : "Work"'));
  assert.ok(panels.includes("w-full table-fixed border-collapse"));
  // Submitted working copy stays honest (no flip back to unsent).
  const workspace = read("components/EditorWorkspace.tsx");
  assert.ok(workspace.includes("unsentChangedParagraphs"));
  assert.ok(workspace.includes("Sudah terkirim sebagai saran"));
  // Translator: one pane at a time on phones, capped QA, <700 warning.
  const wb = read("components/TranslatorWorkbench.tsx");
  assert.ok(wb.includes('pane === "source" ? "" : "hidden lg:block"'));
  assert.ok(wb.includes('pane === "target" ? "" : "hidden lg:block"'));
  assert.ok(wb.includes("summarizeQaList(qa.missingNumbers)"));
  assert.ok(wb.includes("belowFloor"));
  // invalid_state is a state conflict, not form validation.
  const mpUi = read("components/MarketplaceUi.tsx");
  assert.ok(mpUi.includes('case "invalid_state":'));
  assert.ok(mpUi.includes("t.errInvalidState"));
  // Voice: upload stages a preview, never sends on file pick;
  // accept confirms; play label says play, not "read now".
  const room = read("components/VoiceRecordingRoom.tsx");
  assert.ok(room.includes("stageUpload(file)"));
  assert.ok(!room.includes("void sendUpload(file)"));
  assert.ok(room.includes("Belum terkirim. Dengarkan dulu"));
  const deliveries = read("components/VoiceDeliveries.tsx");
  assert.ok(deliveries.includes("▶ Putar Audio"));
  assert.ok(!deliveries.includes("t.readNow"));
  assert.ok(deliveries.includes('decision === "accept"'));
  // Contoh suara profil VO pindah ke Pengaturan Profil (2026-12-24).
  const voice = read("components/RoleProfileSettings.tsx");
  assert.ok(voice.includes("pendingSample"));
  assert.ok(voice.includes("Belum terpasang. Dengarkan dulu"));
  assert.ok(!read("components/StudioVoiceClient.tsx").includes("pendingSample"));
  // Webm Infinity duration is fixed by seeking, not displayed.
  const player = read("components/VoiceAudioPlayer.tsx");
  assert.ok(player.includes("Number.MAX_SAFE_INTEGER"));
});

test("navbar: Beranda/Materi/Tools/Studio Sastra/Event", () => {
  // AKSPEN RUSA menu utama (desktop inline + phone bottom bar):
  // Beranda, Materi, Novel Member, Event. Studio di menu profil;
  // Komunitas/Perpustakaan/Pekerjaan/Kontrak bukan menu utama.
  const shell = read("components/AppShell.tsx");
  const navModel = shell.slice(
    shell.indexOf("function useNavItems"),
    shell.indexOf("const navLinkClass"),
  );
  assert.ok(navModel.includes('hrefFor("/")'), "Beranda in main nav");
  assert.ok(navModel.includes("t.navHome"), "Beranda label in main nav");
  assert.ok(navModel.includes('hrefFor("/materi")'), "Materi in main nav");
  assert.ok(navModel.includes("t.navMateri"), "Materi label in main nav");
  assert.ok(!navModel.includes('hrefFor("/jelajahi")'), "katalog Novel Member tidak ada");
  assert.ok(navModel.includes('hrefFor("/tools")'), "Tools Belajar in main nav");
  assert.ok(navModel.includes('hrefFor("/studio/writer")'), "Studio Sastra in main nav");
  assert.ok(navModel.includes("t.navStudioNulis"), "Studio Sastra label in main nav");
  assert.ok(
    navModel.includes('hrefFor("/acara")'),
    "Event in main nav (guest sees gate explanation)",
  );
  assert.ok(navModel.includes("t.navEvent"), "Event label in main nav");
  assert.ok(!navModel.includes('"/komunitas"'), "Komunitas out of main nav");
  assert.ok(!navModel.includes('"/library"'), "Perpustakaan out of main nav");
  assert.ok(!navModel.includes('href: "/studio"'), "Studio out of root main nav");
  assert.ok(!navModel.includes('"/jobs"'), "no Pekerjaan short URL");
  assert.ok(!navModel.includes('"/contracts"'), "no Kontrak nav");
  assert.ok(!navModel.includes('"/marketplace"'), "Pekerjaan out of main nav");
  // Studio host: menu yang sama, link kembali ke root domain.
  assert.ok(navModel.includes("onStudioHost ? rootHref"), "studio host links to root");
  // Phone bottom bar variant A (Rizieq, 2026-12-20): floating
  // pill, active menu icon + label in a filled ice pill, the
  // rest icon-only with 44px targets.
  assert.ok(
    shell.includes("inset-x-3 bottom-[calc(0.75rem+env(safe-area-inset-bottom))]"),
    "bottom nav floating pill inset",
  );
  assert.ok(
    shell.includes("rounded-full border border-ink/10 bg-white/95 shadow-lift"),
    "bottom nav pill surface",
  );
  assert.ok(
    shell.includes('"shrink-0 bg-ice-calm px-3.5 text-white dark:bg-ice-calmDark"'),
    "active menu filled ice pill with label",
  );
  assert.ok(
    shell.includes('"min-w-[44px] flex-1'),
    "inactive menus icon-only, 44px target",
  );
  assert.ok(
    shell.includes("{item.active && ("),
    "label renders only for the active menu",
  );
  // Profile card variant B (Rizieq, 2026-12-20): dark
  // ice-blurred header, framed avatar, white name, and the
  // real Karya/Suka/Pengikut stats bar from user.stats (/me
  // enriches it; never invented numbers).
  assert.ok(
    shell.includes("rounded-xl bg-ice-calmHover") &&
      shell.includes("bg-ice/40 blur-2xl") &&
      shell.includes("h-14 w-14") &&
      shell.includes("ring-white/70"),
    "profile card blur header missing",
  );
  assert.ok(
    shell.includes("user.stats.novels") &&
      shell.includes("user.stats.likes") &&
      shell.includes("user.stats.followers") &&
      shell.includes("grid-cols-3"),
    "profile card real stats bar missing",
  );
  assert.ok(
    shell.includes("flex min-h-[44px] w-full items-center gap-2.5"),
    "profile menu items keep 44px touch targets",
  );
  // AKSPEN tanpa koin: tidak ada item Koin di menu profil maupun
  // pill koin di navbar ukuran apa pun.
  assert.ok(!shell.includes('href="/coins"'), "no profile menu Koin item");
  assert.ok(!shell.includes("t.navCoins"), "no Koin label in shell");
  // Studio in the profile menu, with icon, for every signed-in
  // account (the menu itself never renders for guests; staff
  // write like members).
  assert.match(
    shell,
    /href=\{creatorHrefForHost\("\/studio"\)\} onClick=\{\(\) => setOpenMenu\(null\)\} className=\{menuItemClass\}>\s*<NavIcon path=\{ICONS\.studio\} \/>\s*\{t\.navStudio\}/,
    "profile menu Studio item missing",
  );
  // Pekerjaan left the profile menu (Rizieq, 2026-12-20) — it
  // moves into Studio; order Koin, Pesan, Studio, Kontrak,
  // Bantuan & Panduan, Pengaturan, Keluar.
  assert.ok(
    !shell.includes('creatorHrefForHost("/marketplace")'),
    "profile menu Pekerjaan item still present",
  );
  // Header banner/avatar klik ke profil; menu Profil saya
  // dihapus, Pengaturan paling bawah di atas Keluar (Rizieq,
  // 2026-12-20).
  assert.ok(
    shell.includes("href={rootHref(profileHref(user.username, user.id))}") &&
      shell.includes('aria-label={t.hubMyProfile}'),
    "profile header link missing",
  );
  assert.ok(
    !shell.includes("<NavIcon path={ICONS.user} />"),
    "Profil saya menu item removed",
  );
  assert.ok(
    shell.indexOf('href="/panduan"') < shell.indexOf('href="/pengaturan"') &&
      shell.indexOf('href="/pengaturan"') < shell.indexOf("{t.logout}"),
    "Pengaturan sits above Keluar",
  );
  // Perpustakaan bukan menu utama AKSPEN dan tidak diduplikasi
  // sebagai item menu profil.
  assert.ok(
    !shell.includes('href="/library"'),
    "Perpustakaan not duplicated in profile menu",
  );
  // Footer varian A minimal (Rizieq, 2026-12-20): satu baris
  // Tentang/Panduan/Hubungi kami/Studio/Legal, tanpa kolom
  // sitemap dan tanpa deretan link legal terpisah.
  assert.ok(
    shell.includes('href: "/panduan#tentang"'),
    "footer Tentang link missing",
  );
  assert.ok(
    shell.includes('{ href: "/panduan", label: t.navGuide }'),
    "footer Panduan link missing",
  );
  assert.ok(
    shell.includes('href: "/panduan#hubungi-kami"'),
    "footer Hubungi kami link missing",
  );
  assert.ok(
    shell.includes('{ href: "/materi", label: t.navMateri }'),
    "footer Materi link missing",
  );
  assert.ok(
    shell.includes('{ href: "/jelajahi", label: t.navNovelMember }'),
    "footer Novel Member link missing",
  );
  assert.ok(
    shell.includes('{ href: "/legal", label: "Legal" }'),
    "footer single Legal link missing",
  );
  assert.ok(
    !shell.includes('<LegalLinks className="mt-1" />'),
    "footer legal link row removed",
  );
  assert.ok(
    shell.includes('{ href: "/acara", label: t.navEvent }'),
    "footer Event link follows main menu",
  );
  assert.ok(
    !shell.includes('{ href: "/studio", label: t.navStudio }'),
    "footer has no Studio sitemap link",
  );
});

test("hero never renders an empty black frame; top bar fits phones", () => {
  const hero = read("components/HeroCarousel.tsx");
  assert.ok(
    hero.includes("isUsableHeroPromoSlide"),
    "carousel skips incomplete slides",
  );
  const home = read("components/HomeClient.tsx");
  assert.ok(home.includes("usableHeroPromoSlides"), "home filters hero promos");
  // AKSPEN: tidak ada fallback promo bawaan (promo lama
  // mengiklankan koin/marketplace). Hero hanya dirender bila ada
  // slide yang bisa tampil; kosong = tidak ada frame hitam.
  assert.ok(
    !home.includes("heroSlides.push(...PROMO_SLIDES)"),
    "no built-in promo fallback",
  );
  assert.ok(
    home.includes("heroSlides.length > 0 && <HeroCarousel"),
    "hero renders only with usable slides",
  );
  assert.ok(
    home.includes("monetizationHref"),
    "monetization promo slides filtered out",
  );
  const cover = read("components/NovelCover.tsx");
  assert.ok(
    cover.includes("backdrop ? VARIANTS[0]"),
    "hero backdrop uses the ice ground, not graphite under the scrim",
  );
  // Top bar variant D (Rizieq, 2026-12-20): floating pill —
  // phones logo + search + bell + avatar; desktop same pill at
  // content width with the text menu centered, no bottom bar
  // on PC, and no coin pill in the navbar on any size (Koin
  // lives in the profile menu).
  const shell = read("components/AppShell.tsx");
  assert.ok(
    shell.includes("mx-2 mt-2 flex h-14 min-w-0 items-center gap-0.5 rounded-full"),
    "phone top bar floating pill",
  );
  assert.ok(
    shell.includes('"lg:mx-4 xl:mx-auto lg:max-w-7xl"'),
    "desktop top bar floating pill at content width",
  );
  assert.ok(
    shell.includes("hidden flex-1 items-center justify-center gap-0.5 lg:flex"),
    "desktop text menu centered in the pill",
  );
  assert.ok(
    !shell.includes("yourBalance") && !shell.includes("aks-coin-pop"),
    "no coin pill in the navbar, desktop included",
  );
  assert.equal(
    shell.split('href="/coins"').length - 1,
    0,
    "no /coins link anywhere in the shell (AKSPEN tanpa koin)",
  );
  assert.ok(
    !shell.includes("ChatBadgeLink") && !shell.includes('href="/chat"'),
    "fitur Pesan dihapus total: tidak ada ikon/menu chat di shell",
  );
  // No 400px size jump: it overflowed 412-427px phones and
  // clipped the avatar; compact sizes hold until sm.
  assert.ok(!shell.includes("min-[400px]"), "top bar has no 400px enlargement");
  // Navbar tenggelam/muncul (Rizieq, 2026-12-20): scroll turun
  // slide keluar ke atas, scroll naik muncul dari atas, paling
  // atas selalu tampil, panel terbuka mengunci, reduced-motion
  // dihormati (motion-safe).
  assert.ok(shell.includes('translateY(-110%)'), "header slides out upward on scroll down");
  assert.ok(shell.includes("if (y < 80) setHeaderVisible(true)"), "header always visible at top");
  assert.ok(shell.includes("headerLocked = openMenu !== null || searchOpen || notifOpen"), "open panels lock header visible");
  assert.ok(shell.includes("motion-safe:transition-transform"), "header transition respects reduced motion");
  const heroSrc = read("components/HeroCarousel.tsx");
  assert.ok(heroSrc.includes("heroCoverUrl(coverUrl)"), "hero excludes typographic cover text");
  // Profile banner (Rizieq, 2026-12-20): public profile header
  // banner + owner edit affordance, dropdown card banner ground
  // blurred/darkened, settings upload with preview + size guide.
  const pubProfile = read("components/PublicProfileClient.tsx");
  assert.ok(pubProfile.includes("profile.bannerUrl"), "public profile renders banner");
  assert.ok(pubProfile.includes('href="/pengaturan"'), "ubah profil leads to settings incl banner");
  assert.ok(shell.includes("user.bannerUrl"), "dropdown card uses banner ground");
  assert.ok(shell.includes("bg-graphite/60"), "dropdown banner darkened for readability");
  const settings = read("components/PengaturanClient.tsx");
  assert.ok(settings.includes('"/api/v1/me/banner"'), "settings uploads banner");
  assert.ok(settings.includes("1920x480"), "banner size guide shown");
  assert.ok(settings.includes("bannerDraft"), "banner preview before save");
  // Public profile variant A: Pesan icon-only on HP (44px, full
  // aria-label); Ikuti labelled. Hadiah/gift dicabut di AKSPEN.
  // Own profile aligned to variant A mockup: ⋯ top-right of
  // banner (banner editing lives inside Ubah profil/Pengaturan,
  // no separate menu item), 68px overlapping avatar, self
  // actions Ubah profil + Buka Studio even flex-1 row.
  assert.ok(pubProfile.includes("absolute right-3 top-3"), "banner menu top-right");
  assert.ok(pubProfile.includes("bannerMenuOpen"), "banner menu state");
  assert.ok(pubProfile.includes('aria-haspopup="menu"'), "banner menu aria");
  assert.ok(!pubProfile.includes('"Ubah banner"'), "no ubah banner menu item");
  assert.ok(settings.includes("settings-phone"), "phone field in ubah profil");
  assert.ok(settings.includes("phone_number"), "phone saved via profile patch");
  assert.ok(settings.includes("Username tidak bisa diganti"), "username locked note");
  // Other people's profile: same banner ⋯, menu holds Laporkan
  // profil (user report into the moderation queue).
  assert.ok(pubProfile.includes('targetType="user"'), "profile report target");
  assert.ok(pubProfile.includes("t.reportProfile"), "laporkan profil label");
  assert.ok(pubProfile.includes("t.deleteAccount"), "menu hapus akun");
  assert.ok(pubProfile.includes("deleteMyAccount"), "hapus akun wired");
  assert.ok(!pubProfile.includes('"Ganti banner"'), "no banner text on banner");
  assert.ok(pubProfile.includes("-mt-[34px] ml-1 h-[68px] w-[68px]"), "68px overlapping avatar");
  assert.ok(pubProfile.includes('className="aks-btn-primary min-w-0 flex-1"'), "edit profile even row");
  assert.ok(pubProfile.includes('className="aks-btn-secondary min-w-0 flex-1"'), "open studio even row");
  assert.ok(pubProfile.includes("aspect-[15/4]"), "banner ratio mockup A");
  assert.ok(!pubProfile.includes("GiftButton"), "no gift button on profile");
  assert.ok(!pubProfile.includes('t["chat.message"]'), "tidak ada tombol pesan di profil");
  assert.ok(pubProfile.includes("order-1 min-w-0 flex-1"), "follow primary labelled row");
  // AKSPEN: profil hanya Pembaca/Penulis — tidak ada kartu peran
  // worker (Editor/Translator/Ilustrator/VO), paket talenta, atau
  // tombol hadiah di profil publik.
  assert.ok(!pubProfile.includes("HIREABLE"), "no hireable worker roles");
  assert.ok(!pubProfile.includes("TalentPackagesEditor"), "no talent packages");
  assert.ok(!pubProfile.includes("GiftButton"), "no gift on profile");
  // Dropdown profile stats bar (Karya|Suka|Pengikut, real /me stats).
  assert.ok(shell.includes("user.stats.novels"), "dropdown stats novels");
  assert.ok(shell.includes("user.stats.likes"), "dropdown stats likes");
  assert.ok(shell.includes("user.stats.followers"), "dropdown stats followers");
  assert.ok(!shell.includes("ChatBadgeLink"), "tidak ada ikon chat di navbar");
});
