// Admin console on phones (re-audit Melfisa 91a1212): console
// tables were clipped at 390px (columns squeezed, action buttons
// off-screen under overflow-x: clip) and several console lists
// rendered unbounded, making pages very long. Guards:
// 1. Every console <table> opts into .aks-admin-table (stacked
//    ruled rows under 640px, data-label = column header) inside
//    AdminTableWrap (controlled horizontal scroll safety net).
// 2. globals.css carries the stack rules.
// 3. Long console lists slice + AdminShowMore, and the shared
//    hook starts phones at 10 rows.
// Run: node --test lib/adminConsoleMobile.test.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

const root = new URL("..", import.meta.url).pathname;
const read = (rel: string) => readFileSync(join(root, rel), "utf8");
const globals = read("app/globals.css");

const TABLE_FILES = [
  "components/AdminDashboardClient.tsx",
  "components/AdminDynamicSections.tsx",
  "components/AdminUserDetailPanel.tsx",
];

test("every console table stacks on phones inside a scroll wrap", () => {
  for (const file of TABLE_FILES) {
    const src = read(file);
    const tables = [...src.matchAll(/<table className="([^"]*)"/g)];
    assert.ok(tables.length > 0, `${file}: no tables found`);
    for (const [, cls] of tables) {
      assert.ok(
        cls.includes("aks-admin-table"),
        `${file}: table "${cls}" does not stack on phones`,
      );
    }
    const wraps = (src.match(/<AdminTableWrap/g) ?? []).length;
    assert.ok(
      wraps >= tables.length,
      `${file}: ${tables.length} tables but ${wraps} AdminTableWrap`,
    );
    // Stacked cells keep their column header as data-label.
    assert.ok(
      (src.match(/data-label=/g) ?? []).length >= tables.length,
      `${file}: stacked cells missing data-label`,
    );
  }
});

test("globals.css stacks .aks-admin-table under 640px only", () => {
  const media = globals.match(
    /@media \(max-width: 639px\) \{([\s\S]*?)\n  \}\n  \/\* Definition-list/,
  );
  assert.ok(media, "phone stack media block not found");
  const block = media[1];
  assert.match(block, /\.aks-admin-table td\[data-label\]::before/);
  assert.match(block, /content: attr\(data-label\)/);
  assert.match(block, /\.aks-admin-table thead/);
  assert.match(block, /display: block/);
});

test("long console lists are bounded with show-more", () => {
  const expectations: [string, string[]][] = [
    [
      "components/AdminOperationsClient.tsx",
      [
        "disputes.slice(0, disputePages.visible)",
        "contractDisputes.slice(0, contractDisputePages.visible)",
        "holdGroups.slice(0, holdPages.visible)",
        "reports.slice(0, reportPages.visible)",
      ],
    ],
    [
      "components/AdminUserDetailPanel.tsx",
      [
        "detail.signals.slice(0, signalPages.visible)",
        "detail.relatedAccounts.slice(0, relatedPages.visible)",
        "detail.sessions.slice(0, sessionPages.visible)",
        "detail.flags.slice(0, flagPages.visible)",
      ],
    ],
    [
      "components/AdminDynamicSections.tsx",
      [
        "visibleFacets",
        ".slice(0, facetPages.visible)",
        "signals.slice(0, pages.visible)",
        "items.slice(0, moderationPages.visible)",
        "admins.slice(0, adminPages.visible)",
      ],
    ],
    [
      "components/PlagiarismAdminSection.tsx",
      [
        "cases.slice(0, pages.visible)",
        "evidence.notes.slice(0, notePages.visible)",
        "evidence.pairs.slice(0, pairPages.visible)",
        "excerpts.slice(0, pages.visible)",
      ],
    ],
    [
      "components/AdminDashboardClient.tsx",
      [
        "events.slice(0, eventPages.visible)",
      ],
    ],
    // Panel aktif: daftar label+aksi scroll di dalam box-nya,
    // baris dibatasi slice + tombol tampil berikutnya.
    ["components/AdminList.tsx", ["filtered.slice(0, visible)", "max-h-[420px]", "overflow-auto"]],
    [
      "components/AdminMonitoringSection.tsx",
      ["summary.queue.slice(0, queuePages.visible)"],
    ],
  ];
  for (const [file, needles] of expectations) {
    const src = read(file);
    for (const needle of needles) {
      assert.ok(src.includes(needle), `${file}: missing bounded ${needle}`);
    }
    if (file !== "components/AdminList.tsx") {
      assert.ok(src.includes("AdminShowMore"), `${file}: no AdminShowMore`);
    }
  }
  // No unbounded render of the known long collections remains.
  const unbounded: [string, RegExp][] = [
    ["components/AdminOperationsClient.tsx", /\{disputes\.map\(|\{contractDisputes\.map\(|\{holdGroups\.map\(/],
    ["components/AdminUserDetailPanel.tsx", /\{detail\.(signals|relatedAccounts|sessions|flags)\.map\(/],
    ["components/PlagiarismAdminSection.tsx", /\{evidence\.(notes|pairs)\.map\(|\{pair\.excerpts\.map\(/],
  ];
  for (const [file, pattern] of unbounded) {
    assert.doesNotMatch(read(file), pattern, `${file}: unbounded list`);
  }
});

test("shared show-more hook starts phones at 10 rows", () => {
  const ui = read("components/AdminUi.tsx");
  assert.match(ui, /Math\.min\(pageSize, 10\)/);
  assert.match(ui, /matchMedia\("\(max-width: 639px\)"\)/);
  // Controlled scroll wrapper is the table safety net.
  assert.match(ui, /overflow-x-auto overscroll-x-contain/);
});

test("payout/koin mati: panel + api stub kosong", () => {
  assert.ok(read("components/PayoutPanel.tsx").includes("export {};"));
  assert.ok(read("lib/payoutApi.ts").includes("export {};"));
  assert.ok(read("app/coins/page.tsx").includes("notFound()"));
});

test("anti-abuse flags: phone accordion + actions wrap in viewport", () => {
  const whole = read("components/AdminDynamicSections.tsx");
  const src = whole.slice(whole.indexOf("export function AntiAbuseSection"));
  // One flag's evidence open at a time on phones, collapsed default.
  assert.ok(src.includes("expandedFlagId"), "no accordion state");
  assert.ok(
    src.includes('expanded ? "block" : "hidden sm:block"'),
    "flag detail not collapsed by default on phones",
  );
  assert.ok(src.includes("aria-expanded={expanded}"), "no accordion toggle");
  // Actions: full-width wrap, 2-per-row basis on phones — never the
  // old shrink-0 row that pushed throttle/ban off the 390px screen.
  assert.ok(
    src.includes("mt-4 flex w-full flex-wrap gap-1.5"),
    "action row does not wrap full-width on phones",
  );
  // Evidence-first: actions render after the evidence detail,
  // never in the collapsed header (Ban before proof on phones).
  assert.ok(
    src.indexOf("AbuseFlagExplain") < src.indexOf("abuseBan"),
    "ban action precedes evidence",
  );
  assert.ok(
    src.includes("basis-[calc(50%-0.1875rem)]"),
    "action buttons have no phone basis",
  );
  assert.ok(
    !src.includes('className="flex shrink-0 flex-wrap gap-1"'),
    "old off-screen action row still present",
  );
  // Header is a name, never a raw UUID fallback.
  assert.ok(src.includes("flagDisplayName(flag.displayName"), "header name");
  assert.ok(
    !src.includes("flag.displayName || flag.email || flag.userId"),
    "UUID header fallback still present",
  );
  // Badge dedupe: the one nav (AdminShell) must not fetch the
  // queue for counts; AppShell has no admin nav/badges at all.
  const ui = read("components/AdminUi.tsx");
  assert.ok(!ui.includes("adminAbuseQueue"), "badge still fetches queue");
  assert.ok(ui.includes("computeAdminBadges"), "badge dedupe not wired");
  const shell = read("components/AppShell.tsx");
  assert.ok(!shell.includes("computeAdminBadges"), "duplicate badge fetch");
  assert.ok(!shell.includes("AdminIconRail"), "icon rail still present");
});

test("moderasi novel + tabel admin HP: judul tidak menyusut, aksi baris sendiri", () => {
  const mod = read("components/AdminNovelModeration.tsx");
  assert.ok(
    mod.includes("grid grid-cols-[40px_minmax(0,1fr)]"),
    "baris moderasi HP bukan grid cover+judul",
  );
  assert.ok(
    mod.includes("col-span-2 flex shrink-0 flex-wrap items-center gap-1 pl-[52px]"),
    "aksi moderasi tidak turun baris sendiri di HP",
  );
  for (const file of ["components/AdminList.tsx", "components/AdminMateriList.tsx"]) {
    const src = read(file);
    assert.ok(src.includes("aks-admin-table"), `${file} tabel tidak stacking HP`);
    assert.ok(src.includes('data-label="Aksi"'), `${file} sel aksi tanpa label HP`);
    assert.ok(!src.includes('className="whitespace-nowrap px-3.5'), `${file} aksi nowrap HP`);
  }
  const ops = read("components/AdminOperationsClient.tsx");
  assert.ok(
    ops.includes("min-w-0 basis-full sm:flex-1 sm:basis-auto"),
    "baris operasi judul tidak full-row di HP",
  );
});

test("label Studio dari lapisan AKSPEN, bukan draf pribadi", () => {
  const writer = read("components/WriterStudio.tsx");
  assert.ok(!writer.includes("bab draf pribadi"), "header Karya masih draf pribadi");
  assert.ok(writer.includes("chapterBreakdownLabel"), "rincian bab terbit/draf tidak ada");
  assert.ok(writer.includes("Terbit ke Member"), "badge publikasi tidak ada");
  assert.ok(!writer.includes('"Draf pribadi"'), "badge bab modal masih draf pribadi hardcode");
  const novels = read("components/StudioNovelsClient.tsx");
  assert.ok(!novels.includes("bab draf pribadi"), "daftar karya masih draf pribadi");
});
