// Studio Editor mode tamu (Rizieq, 2026-12-20): Beranda antrean/
// kontrak aktif/hasil saran/pendapatan bulan ini, Pekerjaan,
// Statistik berdasarkan waktu, Analisis berdasarkan karya;
// editor cuma lihat + sarankan ubah/komentar, server menolak
// autosave langsung. Kerangka disamakan Studio Penulis
// (2026-12-21): tab pill Beranda|Pekerjaan|Statistik rata halaman
// (Pekerjaan menggantikan tab Karya: Terima Job Baru + Studio
// Kerja, tanpa Buat Novel/Fanfic/Import/Export), tanpa sidebar
// dobel/header besar bertombol.
// Run: node --test lib/editorStudioGuest.test.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

const root = new URL("..", import.meta.url).pathname;
const studio = readFileSync(
  join(root, "components/EditorStudioClient.tsx"),
  "utf8",
);
const writeEditor = readFileSync(
  join(root, "components/WriteEditorClient.tsx"),
  "utf8",
);
const backend = readFileSync(
  join(root, "../backend/internal/app/marketplace.go"),
  "utf8",
);

test("beranda editor = susunan penulis: pekerjaan terakhir, analisis, statistik", () => {
  // Rizieq, 2026-12-21: Beranda sekilas klik ke source, urutan
  // Pekerjaan Terakhir, Analisis Pendapatan, Statistik
  // Pendapatan, Analisis Tawaran, Statistik Tawaran. Tanpa kartu
  // ringkasan/pill dobel, tanpa label Mode tamu.
  assert.ok(studio.includes("CreatorHomeSections"), "shared home sections");
  assert.ok(studio.includes("StudioContinueCard"), "kartu lanjut bersama");
  assert.ok(studio.includes('L("Lanjutkan Pekerjaan Terakhir"'), "label kartu kreator");
  assert.ok(studio.includes('L("Total Kontrak"'), "statistik total kontrak");
  assert.ok(studio.includes('L("Rating Pekerjaan"'), "statistik rating pekerjaan");
  assert.ok(studio.includes("monthEarnings"), "month earnings from series");
  assert.ok(!studio.includes('L("Mode tamu"'), "no guest badge in studio");
  assert.ok(!studio.includes("Tandai teks · saran · komentar"));
  assert.ok(
    !studio.includes("flex-[1.35]"),
    "pill Naskah Kontrak/Pekerjaan/Kontrak dobel dihapus",
  );
  const frame = readFileSync(
    join(root, "components/CreatorStudioFrame.tsx"),
    "utf8",
  );
  const order = [
    "Analisis Pendapatan",
    "Statistik Pendapatan",
    "Analisis Tawaran & Job",
    "Statistik Tawaran & Penerimaan Job",
  ].map((label) => frame.indexOf(`title={L("${label}"`));
  assert.ok(order.every((i) => i >= 0), "all home sections present");
  assert.deepEqual([...order].sort((a, b) => a - b), order, "home order");
});

test("pekerjaan editor: section bertumpuk, tanpa chip nav kedua", () => {
  // Rizieq, 2026-12-21: chip Naskah Kontrak/Antrean/Menunggu
  // Tinjauan dihapus, isinya langsung section rapi rata halaman:
  // Naskah Kontrak, Antrean, Menunggu Tinjauan, Ruang Kerja,
  // Lowongan & Kontrak. Profil di Pengaturan (2026-12-24).
  assert.ok(studio.includes("const inWork = topTab"));
  assert.ok(!studio.includes('L("Bagian pekerjaan"'), "no second chip nav");
  assert.ok(!studio.includes("editor-queue-tab-books"), "no books chip");
  assert.ok(!studio.includes("editor-queue-tab-queue"), "no queue chip");
  assert.ok(!studio.includes("editor-queue-tab-awaiting"), "no awaiting chip");
  for (const label of [
    'title={L("Naskah Kontrak"',
    'title={L("Antrean"',
    'title={L("Menunggu Tinjauan"',
    'L("Ruang Kerja", "Workspace")',
    'L("Lowongan & Kontrak", "Jobs & Contracts")',
  ]) {
    assert.ok(studio.includes(label), `section ${label}`);
  }
  const order = [
    'title={L("Naskah Kontrak"',
    'title={L("Antrean"',
    'title={L("Menunggu Tinjauan"',
    'id="editor-section-workspace"',
    'L("Lowongan & Kontrak", "Jobs & Contracts")',
  ].map((label) => studio.indexOf(label));
  assert.ok(order.every((i) => i >= 0), "all work sections present");
  assert.deepEqual([...order].sort((a, b) => a - b), order, "work order");
  // Semua panel antrean tampil sekaligus di tab Pekerjaan.
  assert.ok(!studio.includes("StudioSubTabs"), "tanpa sub-tab");
  assert.ok(!studio.includes("StudioTabPanel"), "panel bertumpuk");
});

test("statistik editor: pendapatan + tawaran job, tanpa pembaca", () => {
  // Statistik berdasarkan waktu, Analisis berdasarkan karya —
  // isinya cuma pendapatan + tawaran/penerimaan job (2026-12-21).
  for (const label of [
    "Statistik Pendapatan",
    "Statistik Tawaran & Penerimaan Job",
    "Analisis Pendapatan",
    "Analisis Tawaran & Job",
    "Tingkat penerimaan",
    "Kontrak aktif",
    "Kontrak selesai",
    "Menunggu keputusan",
  ]) {
    assert.ok(studio.includes(label), `statistik shows ${label}`);
  }
  // Copy ringkas (Rizieq, 2026-12-21): label pendek + angka,
  // tanpa paragraf penjelasan.
  assert.ok(studio.includes("30 hari terakhir"));
  assert.ok(studio.includes("Per karya"));
  assert.ok(!studio.includes("Statistik berdasarkan waktu:"));
  assert.ok(!studio.includes("Analisis berdasarkan karya:"));
  assert.ok(studio.includes("series30"), "30-day earnings bars");
  assert.ok(studio.includes("jobSeries30"), "30-day job offer bars");
  assert.ok(studio.includes("jobByWork"), "per-work job analysis");
  assert.ok(studio.includes("Pendapatan dari karya ini"));
  assert.ok(studio.includes('L("Statistik Pendapatan"'));
  assert.ok(studio.includes('L("Analisis Pendapatan"'));
  assert.ok(!studio.includes("StudioSubTabs"), "Statistik/Analisis bertumpuk");
  assert.ok(
    !studio.includes('L("Statistik Pembaca"'),
    "no reader statistics for editors",
  );
  assert.ok(
    !studio.includes('L("Kemajuan tinjauan"'),
    "suggestion progress out of Statistik",
  );
});

test("guest editor cannot autosave directly, server enforced", () => {
  assert.ok(backend.includes("editor_suggestion_only"));
  assert.ok(writeEditor.includes('"guest"'), "writing editor guest guard");
  assert.ok(writeEditor.includes("Mode tamu"), "guest room banner/badge");
  // Label tamu hanya di ruang review, bukan permukaan Studio.
  assert.ok(!studio.includes("Mode tamu · saran + komentar"));
});

test("editor masuk ruang editor penulis sebagai tamu, bukan ditolak", () => {
  // Studio Editor pintu masuknya ke ruang editor penulis.
  assert.ok(studio.includes("guestRoomHref"), "guest room link helper");
  assert.ok(studio.includes("/studio/write/"), "writer editor route");
  assert.ok(studio.includes("Masuk Ruang Editor"), "enter-room action");
  assert.ok(
    studio.includes('b.role === "editor" ? openGuestRoom(b, c)'),
    "antrean editor masuk ruang tamu",
  );
  // Ruang tamu: banner + stabilo/komentar/saran, tanpa permukaan edit.
  assert.ok(writeEditor.includes("guestChapter"), "guest chapter loaded");
  assert.ok(writeEditor.includes("Mode tamu"), "guest badge/banner");
  assert.ok(
    writeEditor.includes("Mode tamu · saran + komentar"),
    "short guest label, no instruction paragraph",
  );
  assert.ok(
    !writeEditor.includes("Tandai teks buat komentar"),
    "no long guest instruction banner",
  );
  assert.ok(
    writeEditor.includes("isNovelAuthor={false}"),
    "guest cannot accept/reject own suggestions",
  );
  assert.ok(
    writeEditor.includes('fresh.access === "editor_guest"'),
    "refetch stays guest-scoped (live body, never pending draft)",
  );
  assert.ok(writeEditor.includes("GuestEditorRoom"), "guest room component");
});

test("ruang tamu: sidebar Detail/Outline/Struktur/Bab, review full layar", () => {
  // Sidebar mirip studio penulis (Rizieq, 2026-12-21): Detail
  // Novel, Outline, Struktur Konflik, daftar Bab; saran/komentar
  // di area review full layar, HP sidebar jadi drawer geser.
  for (const label of [
    "Detail Novel",
    "Outline",
    "Struktur Konflik",
    "Saran & Komentar",
    "Mode tamu",
    "Pilih bab.",
  ]) {
    assert.ok(writeEditor.includes(label), `sidebar shows ${label}`);
  }
  assert.ok(writeEditor.includes("aks-drawer-panel"), "drawer sidebar");
  assert.ok(writeEditor.includes("aks-drawer-backdrop"), "drawer backdrop");
  assert.ok(
    writeEditor.includes('matchMedia("(min-width: 1024px)")'),
    "desktop static sidebar, HP drawer",
  );
  assert.ok(writeEditor.includes("lg:static"), "desktop sidebar in layout");
  assert.ok(writeEditor.includes("fetchGuestNovelDetail"), "detail novel tamu");
  assert.ok(writeEditor.includes("fetchDocuments"), "outline/struktur list");
  assert.ok(writeEditor.includes("PinnedOutline"), "outline read-only");
  assert.ok(writeEditor.includes("PinnedGraph"), "struktur read-only");
  const guestRoom = writeEditor.slice(
    writeEditor.indexOf("function GuestEditorRoom"),
    writeEditor.indexOf("export function WriteEditorClient"),
  );
  for (const banned of [
    "patchDocument",
    "createDocument",
    "deleteDocument",
    "patchChapter",
    "deleteChapter",
    "contentEditable",
  ]) {
    assert.ok(!guestRoom.includes(banned), `guest room has no ${banned}`);
  }
  const suggestionPanel = readFileSync(
    join(root, "components/SuggestionModePanel.tsx"),
    "utf8",
  );
  assert.ok(suggestionPanel.includes("wide"), "wide review panel");
  assert.ok(writeEditor.includes("wide\n"), "guest review is wide");
  // Backend: detail tamu studio-scoped, bukan rute publik.
  const studioBackend = readFileSync(
    join(root, "../backend/internal/app/studio.go"),
    "utf8",
  );
  const serverBackend = readFileSync(
    join(root, "../backend/internal/app/server.go"),
    "utf8",
  );
  assert.ok(studioBackend.includes("guestNovelDetail"));
  assert.ok(
    studioBackend.includes("s.studioNovel(w, r, u, slug)"),
    "guest detail uses studio authz",
  );
  assert.ok(serverBackend.includes("/author/novels/{slug}/guest-detail"));
});

test("kerangka editor = penulis: tab pill rata halaman, tanpa sidebar/header rame", () => {
  assert.ok(studio.includes("EditorStudioFrame"), "editor frame component");
  assert.ok(!studio.includes("editorFrame"), "translator same frame as editor");
  assert.ok(studio.includes('translator={roleFilter === "translator"}'));
  assert.ok(studio.includes("StudioFloatingNav"), "floating pill like writer");
  assert.ok(!studio.includes("<UnderlineTabs"), "navtab atas dibuang");
  assert.ok(studio.includes('"Antrean"'), "Antrean tab Editor");
  assert.ok(studio.includes('"Ruang Kerja"'), "Ruang Kerja tab Editor");
  assert.ok(studio.includes('key: "work"'), "work top tab key");
  assert.ok(!studio.includes('key: "manuscripts"'), "no Naskah top tab");
  assert.ok(studio.includes("t.wr2TabStats"), "Statistik tab");
  assert.ok(
    studio.includes("lg:max-w-none"),
    "same content column as writer studio",
  );
  assert.ok(!studio.includes("StudioShell"), "no old shell for translator");
  assert.ok(
    !studio.includes('label: L("Buka Antrean"'),
    "rame button row trimmed",
  );
});

test("section lama tetap kejangkau dari tiga tab", () => {
  for (const dest of [
    'setSection("workspace")',
    'setSection("earnings")',
  ]) {
    assert.ok(studio.includes(dest), `reachable: ${dest}`);
  }
  assert.ok(!studio.includes('L("Studio Kerja"'), "no duplicate Studio Kerja button");
  assert.ok(!studio.includes("WorkerProfileForm"), "profil pindah ke Pengaturan");
  assert.ok(studio.includes("/pengaturan#profil-kreator"), "deep link profil ke Pengaturan");
  assert.ok(studio.includes("Ruang Kerja"), "workspace reachable");
  assert.ok(studio.includes("Naskah Kontrak"), "contract manuscripts reachable");
  assert.ok(studio.includes("Lowongan & Kontrak"), "jobs/contracts reachable");
});

test("tab Pekerjaan: Terima Job Baru di + pill, Studio Kerja di halaman", () => {
  // Rizieq 2026-12-21/23: jangan dobel tombol pill di isi halaman.
  assert.ok(studio.includes('centerLabel={lang === "id" ? "Terima Job Baru" : "Take a New Job"}'), "+ pill terima job");
  assert.ok(
    studio.includes('"/marketplace?type=translation"') &&
      studio.includes('"/marketplace?type=editor"'),
    "new job -> listings terfilter peran",
  );
  // Satu-satunya di isi halaman: tombol kartu Lanjutkan
  // Pekerjaan Terakhir saat belum ada pekerjaan (empty state).
  assert.equal(studio.split('L("Terima Job Baru", "Take a New Job")').length - 1, 1);
  assert.ok(!studio.includes('L("Studio Kerja", "Work Studio")'), "Ruang Kerja di floating");
  assert.ok(
    studio.includes('setSection("workspace")'),
    "Studio Kerja -> ruang kerja editor tamu",
  );
  for (const banned of [
    'L("Buat Novel',
    'L("Buat Fanfic"',
    'L("Import',
    'L("Export',
    'L("Impor',
    'L("Ekspor',
    "wr2CreateNovel",
    "wr2CreateFanfic",
    "wr2Import",
    "wr2Export",
    "ImportManuscriptModal",
    "downloadNovelExport",
  ]) {
    assert.ok(!studio.includes(banned), `editor surface has no ${banned}`);
  }
});

test("navbar ruang tamu: Riwayat ganti Kembali + Mode tamu, daftar di drawer kanan", () => {
  // Rizieq, 2026-12-21: tombol Kembali + label Mode tamu di navbar
  // dihapus, diganti tombol Riwayat. Tab Menunggu/Semua/Komentar/
  // Selesai + daftar komentar/saran pindah dari bawah teks ke
  // sidebar kanan yang dibuka Riwayat; review teks full layar.
  const guestRoom = writeEditor.slice(
    writeEditor.indexOf("function GuestEditorRoom"),
    writeEditor.indexOf("export function WriteEditorClient"),
  );
  const header = guestRoom.slice(
    guestRoom.indexOf("<header"),
    guestRoom.indexOf("</header>"),
  );
  assert.ok(!header.includes('L("Kembali"'), "no back button in guest navbar");
  assert.ok(
    !header.includes('L("Mode tamu"'),
    "no guest label in guest navbar",
  );
  assert.ok(header.includes('L("Riwayat", "History")'), "Riwayat button");
  assert.ok(header.includes("ICON.history"), "history icon");
  assert.ok(header.includes("setHistoryOpen"), "Riwayat toggles drawer");
  // Sidebar kiri existing tetap: Detail/Outline/Struktur/Bab +
  // pintu pulang Studio Editor di footer sidebar.
  for (const label of ["Detail Novel", "Outline", "Struktur Konflik", "Bab"]) {
    assert.ok(guestRoom.includes(label), `left sidebar keeps ${label}`);
  }
  assert.ok(
    guestRoom.includes('href="/studio/editor"'),
    "back to Studio Editor via sidebar footer",
  );
  assert.ok(guestRoom.includes("historyDrawer"), "list in right drawer");
  assert.ok(
    guestRoom.includes("onHistoryOpenChange={setHistoryOpen}"),
    "navbar controls the drawer",
  );
  const panel = readFileSync(
    join(root, "components/SuggestionModePanel.tsx"),
    "utf8",
  );
  assert.ok(panel.includes("historyDrawer"), "panel drawer mode");
  assert.ok(panel.includes("aks-drawer-panel-right"), "right slide-over");
  assert.ok(panel.includes("aks-drawer-backdrop"), "drawer backdrop");
  assert.ok(
    panel.includes('L("Riwayat", "History")'),
    "drawer titled Riwayat",
  );
  // Tab filter tetap hidup — sekarang di dalam drawer.
  for (const tab of ['"pending"', '"all"', '"comment"', '"done"']) {
    assert.ok(panel.includes(tab), `filter tab ${tab} kept`);
  }
  assert.ok(panel.includes('L("Menunggu", "Pending")'));
  assert.ok(panel.includes('L("Semua", "All")'));
  assert.ok(panel.includes('L("Komentar", "Comments")'));
  assert.ok(panel.includes('L("Selesai", "Done")'));
  // Klik kartu lompat ke teks; HP drawer nutup biar teks kelihatan.
  assert.ok(panel.includes("selectAndScrollHighlight(sg.id)"));
  assert.ok(
    panel.includes('window.matchMedia("(min-width: 1024px)")'),
    "phone closes drawer on jump, desktop panel stays",
  );
  // Klik highlight membuka drawer ke kartunya.
  assert.ok(panel.includes("onHistoryOpenChange?.(true)"));
});

test("editor batalkan komentar/saran sendiri yang menunggu dari Riwayat", () => {
  // Rizieq, 2026-12-21: komentar editor di sidebar Riwayat harus
  // bisa dibatalkan. Tombol Batalkan ringkas hanya di kartu milik
  // sendiri yang masih menunggu (bukan penulis, bukan kartu orang),
  // konfirmasi dulu, lalu DELETE proposer-only di server.
  const panel = readFileSync(
    join(root, "components/SuggestionModePanel.tsx"),
    "utf8",
  );
  const api = readFileSync(join(root, "lib/api.ts"), "utf8");
  assert.ok(panel.includes('L("Batalkan", "Cancel")'), "Batalkan button");
  assert.ok(
    panel.includes("sg.authorId === currentUserId"),
    "button only on own card",
  );
  assert.ok(
    panel.includes('sg.status === "pending" && !isNovelAuthor'),
    "button only while pending, never for the author surface",
  );
  assert.ok(panel.includes("cancelOwn(sg)"), "button wires cancelOwn");
  assert.ok(panel.includes("useConfirm"), "confirm dialog, not window.confirm");
  assert.ok(
    panel.includes('L("Batalkan komentar?", "Cancel this comment?")'),
    "confirm title for comments",
  );
  assert.ok(
    panel.includes('L("Batalkan saran?", "Cancel this suggestion?")'),
    "confirm title for suggestions",
  );
  assert.ok(panel.includes("destructive: true"), "destructive confirm");
  assert.ok(
    panel.includes("cancelSuggestion(sg.id)"),
    "calls the cancel endpoint",
  );
  assert.ok(
    panel.includes("prev.filter((row) => row.id !== sg.id)"),
    "card removed after cancel",
  );
  assert.ok(
    api.includes("export async function cancelSuggestion"),
    "api client exports cancelSuggestion",
  );
  assert.ok(
    api.includes("`/api/v1/author/suggestions/${encodeURIComponent(suggestionId)}`"),
    "DELETE suggestion route",
  );
  assert.ok(api.includes('{ method: "DELETE" }'), "DELETE method");
});

test("sidebar ruang tamu nempel atas full height", () => {
  // Rizieq, 2026-12-21: sidebar terlalu turun — naikkan nempel
  // atas, full height dari atas, spacing atas ringkas. Header
  // hanya di atas kolom kanan, bukan di atas sidebar.
  const guestRoom = writeEditor.slice(
    writeEditor.indexOf("function GuestEditorRoom"),
    writeEditor.indexOf("export function WriteEditorClient"),
  );
  assert.ok(
    guestRoom.includes('className="aks-page-in relative flex h-dvh'),
    "root row, sidebar owns full height",
  );
  assert.ok(
    guestRoom.includes("absolute inset-y-0 left-0 z-50 flex h-full"),
    "sidebar flush top, full height",
  );
  assert.ok(!guestRoom.includes("lg:m-3"), "no floating top margin");
  assert.ok(guestRoom.includes("px-5 pt-3"), "compact top spacing");
  assert.ok(
    guestRoom.indexOf("<aside") < guestRoom.indexOf("<header"),
    "sidebar before header column",
  );
});

test("editor komentar cover/sinopsis/judul/struktur/outline/detail", () => {
  // Rizieq, 2026-12-21: bukan cuma bab — komentar per target,
  // penulis balas di manager, editor tidak edit langsung, authz
  // kontrak aktif server-side. Ruang tamu klik target/node buka
  // modal (bukan form bertumpuk), panel bertumpuk cuma di manager.
  const guestRoom = writeEditor.slice(
    writeEditor.indexOf("function GuestEditorRoom"),
    writeEditor.indexOf("export function WriteEditorClient"),
  );
  assert.ok(
    guestRoom.includes("NovelTargetCommentModal"),
    "guest click-target modal",
  );
  assert.ok(
    !guestRoom.includes("<NovelTargetComments"),
    "no stacked comment forms in guest room",
  );
  for (const target of [
    'openComment("title"',
    'openComment("cover"',
    'openComment("synopsis"',
    'openComment("tag"',
    'openComment("detail"',
    'openComment("outline", context)',
    'openComment("structure", {',
    'openComment("notes"',
    'openComment("character"',
  ]) {
    assert.ok(guestRoom.includes(target), `click target ${target}`);
  }
  const panel = readFileSync(
    join(root, "components/NovelTargetComments.tsx"),
    "utf8",
  );
  for (const target of [
    "title",
    "cover",
    "synopsis",
    "tag",
    "detail",
    "outline",
    "structure",
    "notes",
    "character",
  ]) {
    assert.ok(panel.includes(`${target}:`), `target label ${target}`);
  }
  assert.ok(panel.includes("ModalShell"), "modal shell, full animation");
  // Struktur Konflik tamu = graph unlimited penulis, read-only:
  // pan/zoom/pinch/fit hidup, Simpul/Rapikan/edit panel mati,
  // klik node/edge buka modal komentar.
  assert.ok(guestRoom.includes("ConflictGraphEditor"), "graph canvas");
  assert.ok(guestRoom.includes("readOnly"), "graph read-only");
  assert.ok(guestRoom.includes("onNodeClick={(node) =>"), "node click modal");
  assert.ok(guestRoom.includes("onEdgeClick={(edge) =>"), "edge click modal");
  const graph = readFileSync(
    join(root, "components/ConflictGraphEditor.tsx"),
    "utf8",
  );
  assert.ok(graph.includes("readOnly = false"), "readOnly prop");
  assert.ok(graph.includes("{!readOnly && ("), "add/tidy hidden read-only");
  assert.ok(graph.includes("tapNodeId"), "tap vs pan drag");
  assert.ok(graph.includes("zoomGraphViewAt"), "unlimited zoom kept");
  assert.ok(panel.includes("contextKey"), "node/tag context stored");
  assert.ok(panel.includes("createTargetComment"));
  assert.ok(panel.includes("replyToTargetComment"));
  const manager = readFileSync(
    join(root, "components/StudioNovelManagerClient.tsx"),
    "utf8",
  );
  // AKSPEN has no Editor role: the manager carries no Komentar
  // Editor reply surface anymore (guest room component remains
  // in the tree unused; write route answers not-found for
  // editor_guest access).
  assert.ok(!manager.includes("Komentar Editor"), "no editor comments surface");
  assert.ok(!manager.includes('id="komentar-editor"'), "no editor anchor");
  assert.ok(!manager.includes("NovelTargetComments"));
  const api = readFileSync(join(root, "lib/api.ts"), "utf8");
  assert.ok(api.includes("/target-comments"), "target comments API");
  const backendComments = readFileSync(
    join(root, "../backend/internal/app/novel_target_comments.go"),
    "utf8",
  );
  assert.ok(
    backendComments.includes("type = 'editor' AND status = 'active'"),
    "active editor contract authz",
  );
  const migration = readFileSync(
    join(root, "../backend/migrations/000083_novel_target_comments.up.sql"),
    "utf8",
  );
  assert.ok(migration.includes("novel_target_comments"), "migration 000083");
  for (const target of [
    "'cover'",
    "'synopsis'",
    "'title'",
    "'structure'",
    "'outline'",
    "'detail'",
  ]) {
    assert.ok(migration.includes(target), `migration target ${target}`);
  }
  const migration86 = readFileSync(
    join(root, "../backend/migrations/000086_target_comment_tag_context.up.sql"),
    "utf8",
  );
  for (const target of ["'tag'", "'notes'", "'character'"]) {
    assert.ok(migration86.includes(target), `migration 000086 target ${target}`);
  }
  assert.ok(migration86.includes("context_key"), "context key column");
  assert.ok(migration86.includes("context_label"), "context label column");
});

test("sidebar ruang tamu: Catatan + Tokoh & Kata read-only klik modal", () => {
  // Rizieq, 2026-12-21: sidebar editor penulis ada Bab, Outline,
  // Struktur Konflik, Catatan, Tokoh, Tokoh & Kata — ruang tamu
  // harusnya ada karakter juga. Catatan + Tokoh & Kata read-only,
  // klik entri/node buka modal komentar, tanpa permukaan edit.
  const guestRoom = writeEditor.slice(
    writeEditor.indexOf("function GuestEditorRoom"),
    writeEditor.indexOf("export function WriteEditorClient"),
  );
  assert.ok(guestRoom.includes('"notes"'), "notes section");
  assert.ok(guestRoom.includes('"bible"'), "bible section");
  assert.ok(guestRoom.includes("t.wrDocNotes"), "Catatan nav label");
  assert.ok(guestRoom.includes("t.wrBible"), "Tokoh & Kata nav label");
  assert.ok(guestRoom.includes("fetchBible(slug)"), "bible read");
  assert.ok(guestRoom.includes("bibleSection"), "bible renderer");
  assert.ok(guestRoom.includes("plainGuestText"), "notes plain render");
  assert.ok(
    guestRoom.includes("onNodeClick={(context) => openComment(\"outline\", context)}"),
    "outline node click modal",
  );
  assert.ok(writeEditor.includes("onNodeClick"), "pinned node click prop");
  for (const banned of [
    "createBibleEntry",
    "patchBibleEntry",
    "deleteBibleEntry",
    "createDocument",
    "patchDocument",
    "deleteDocument",
  ]) {
    assert.ok(!guestRoom.includes(banned), `guest room has no ${banned}`);
  }
});

test("satu sumber data penulis-editor, live tanpa reload", () => {
  // Rizieq, 2026-12-21: bab/outline/struktur/tokoh/catatan/detail
  // punya penulis sama editor — satu sumber data server yang sama,
  // editor lihat live, komentar/saran nyambung ke penulis, bukan
  // halaman terpisah.
  const guestRoom = writeEditor.slice(
    writeEditor.indexOf("function GuestEditorRoom"),
    writeEditor.indexOf("export function WriteEditorClient"),
  );
  // Sumber yang sama: endpoint studio penulis, bukan salinan tamu.
  assert.ok(guestRoom.includes("fetchGuestNovelDetail(slug)"), "detail server");
  assert.ok(guestRoom.includes("fetchDocuments(slug)"), "dokumen server");
  assert.ok(guestRoom.includes("fetchDocument(slug, doc.id)"), "isi dokumen");
  assert.ok(guestRoom.includes("fetchBible(slug)"), "tokoh server");
  assert.ok(guestRoom.includes("fetchStudioChapters(slug)"), "bab server");
  assert.ok(
    guestRoom.includes('c.access === "editor_guest"'),
    "daftar bab kontrak dari server",
  );
  // Live: poll + fokus + buka section narik versi penulis terbaru.
  assert.ok(guestRoom.includes("refreshLive"), "live refresh");
  assert.ok(guestRoom.includes("setInterval(refreshLive, 30000)"), "poll 30s");
  assert.ok(guestRoom.includes("refreshDocBodies"), "isi dokumen live");
  assert.ok(guestRoom.includes("liveChapters"), "daftar bab live");
  // Komentar target: utas sama modal editor <-> manager penulis,
  // poll diam biar balasan nyambung tanpa reload.
  const panel = readFileSync(
    join(root, "components/NovelTargetComments.tsx"),
    "utf8",
  );
  assert.ok(panel.includes("setInterval(refresh, 15000)"), "komentar live");
  // Saran bab: keputusan/balasan penulis + teks live nyambung.
  const suggestions = readFileSync(
    join(root, "components/SuggestionModePanel.tsx"),
    "utf8",
  );
  assert.ok(
    suggestions.includes("setInterval(refresh, 20000)"),
    "saran live",
  );
  assert.ok(suggestions.includes("draftOpenRef"), "teks tidak lompat");
});

test("klik kartu buku langsung masuk ruang tamu, kartu ringkas", () => {
  // Rizieq, 2026-12-21: review buku ribet — klik kartu buku
  // kontrak langsung masuk bab antrean/pertama, tanpa pilih-pilih.
  assert.ok(studio.includes("guestRoomEntryChapter"), "entry chapter helper");
  assert.ok(studio.includes("contractBookCard"), "shared compact book card");
  assert.ok(studio.includes("Klik buku = langsung masuk"));
  assert.ok(studio.includes('L("Masuk Ruang Editor", "Enter Editor Room")} · ${L("Bab"'));
  assert.ok(
    studio.includes("href={guestRoomHref(b, chapter)}"),
    "editor card links straight into the guest room",
  );
  assert.ok(studio.includes("openBook(match)"), "analisis tawaran direct");
  // Kartu ringkas: tanpa detail escrow/terms verbose di kartu buku.
  const card = studio.slice(
    studio.indexOf("const contractBookCard"),
    studio.indexOf("const openSuggestionMode"),
  );
  assert.ok(!card.includes("escrow"), "no escrow detail on book card");
  assert.ok(!card.includes("termsLine"), "no terms line on book card");
  assert.ok(!card.includes("revisionsUsed"), "no revision detail on book card");
});

test("blok teks: pilih tipe kesalahan dulu, warna penanda per tipe", () => {
  // Rizieq, 2026-12-21: selesai blok teks tampil dialog tipe
  // kesalahan dulu (Typo kuning, Kurang Tepat biru, Hapus merah),
  // setelah pilih baru form komentar/pengganti. Tipe tersimpan
  // server-side; penulis lihat label+warna saat accept/reject.
  const panel = readFileSync(
    join(root, "components/SuggestionModePanel.tsx"),
    "utf8",
  );
  const api = readFileSync(join(root, "lib/api.ts"), "utf8");
  assert.ok(panel.includes("draftErrorType"), "type picked before form");
  assert.ok(panel.includes('L("Tipe kesalahan", "Error type")'));
  assert.ok(panel.includes('label: { id: "Typo", en: "Typo" }'));
  assert.ok(
    panel.includes('label: { id: "Kurang Tepat", en: "Inaccurate" }'),
  );
  assert.ok(panel.includes('label: { id: "Hapus", en: "Delete" }'));
  // Warna: typo kuning, kurang tepat biru (ice), hapus merah.
  assert.ok(panel.includes('dot: "bg-[#eab308]"'), "typo yellow dot");
  assert.ok(panel.includes('dot: "bg-ice-calm"'), "inaccurate blue dot");
  assert.ok(panel.includes('dot: "bg-danger"'), "delete red dot");
  assert.ok(panel.includes("ERROR_TYPE_META[errorType].highlight"));
  assert.ok(panel.includes("ERROR_TYPE_META[errorType].chip"));
  assert.ok(panel.includes('L("Ganti tipe", "Change type")'));
  assert.ok(panel.includes('L("Usulkan Hapus", "Propose Delete")'));
  assert.ok(panel.includes("errorType: draftErrorType"), "type sent to server");
  assert.ok(
    !panel.includes('["suggestion", L("Pengganti", "Replacement")]'),
    "old Pengganti/Komentar tabs gone",
  );
  assert.ok(api.includes("SuggestionErrorType"), "api error type");
  assert.ok(api.includes("error_type: input.errorType"), "api sends error_type");
  const migration = readFileSync(
    join(root, "../backend/migrations/000084_suggestion_error_type.up.sql"),
    "utf8",
  );
  for (const value of ["'typo'", "'inaccurate'", "'delete'"]) {
    assert.ok(migration.includes(value), `migration error type ${value}`);
  }
});

test("ruang tamu: floating Find + bab sebelum/selanjutnya, tanpa strip Mode Saran", () => {
  // Rizieq, 2026-12-21: floating button pill blur isinya Find
  // teks, Bab Sebelumnya, Bab Selanjutnya. Strip "Mode Saran ·
  // Bab … / N menunggu" di bawah navbar dihapus di ruang tamu.
  // Tombol Riwayat ikon saja transparan, badge tetap.
  const guestRoom = writeEditor.slice(
    writeEditor.indexOf("function GuestEditorRoom"),
    writeEditor.indexOf("export function WriteEditorClient"),
  );
  const header = guestRoom.slice(
    guestRoom.indexOf("<header"),
    guestRoom.indexOf("</header>"),
  );
  assert.ok(header.includes("bg-transparent"), "Riwayat transparent");
  assert.ok(
    header.includes('aria-label={L("Riwayat", "History")}'),
    "Riwayat icon-only with aria label",
  );
  assert.ok(!header.includes("bg-ice-soft px-3.5"), "no filled Riwayat pill");
  assert.ok(header.includes("historyPending"), "pending badge stays");
  assert.ok(header.includes("absolute -right-0.5 -top-0.5"), "badge on icon");
  // Prev/next walk the contract list, disabled at the ends.
  assert.ok(guestRoom.includes("previousGuestChapter"));
  assert.ok(guestRoom.includes("nextGuestChapter"));
  assert.ok(guestRoom.includes("goToGuestChapter(previousGuestChapter)"));
  assert.ok(guestRoom.includes("goToGuestChapter(nextGuestChapter)"));
  assert.ok(guestRoom.includes("onPreviousChapter={"));
  assert.ok(guestRoom.includes("onNextChapter={"));

  const panel = readFileSync(
    join(root, "components/SuggestionModePanel.tsx"),
    "utf8",
  );
  // Strip Mode Saran hanya untuk permukaan penulis/penerjemah.
  assert.ok(panel.includes("{!historyDrawer && ("), "guest strip removed");
  assert.ok(panel.includes('L("Mode Saran", "Suggestion Mode")'));
  // Floating pill blur + Find bar.
  assert.ok(panel.includes('L("Find teks", "Find text")'));
  assert.ok(panel.includes('L("Bab Sebelumnya", "Previous Chapter")'));
  assert.ok(panel.includes('L("Bab Selanjutnya", "Next Chapter")'));
  assert.ok(panel.includes("backdrop-blur-xl"), "pill blur");
  assert.ok(panel.includes("rounded-full"), "pill shape");
  assert.ok(panel.includes("findChapterMatches"), "find matching wired");
  assert.ok(panel.includes("data-find-index"), "find highlights rendered");
  assert.ok(panel.includes("stepFindIndex"), "result stepping wraps");
  assert.ok(panel.includes("scrollIntoView"), "jump to active result");
  assert.ok(panel.includes('e.key === "Enter"'), "Enter next result");
  assert.ok(panel.includes("activeFind + 1"), "result counter");
  assert.ok(panel.includes("disabled={!onPreviousChapter}"));
  assert.ok(panel.includes("disabled={!onNextChapter}"));
});

test("seleksi saran bebas: kata/kalimat/paragraf/lintas paragraf + tab Riwayat ikon", () => {
  // Rizieq, 2026-12-21: "ini cuma bisa perkata ya? gakbisa per
  // kalimat atau paragraf?" — long-press HP memilih satu kata lalu
  // popup langsung kebuka. Sekarang touch menampilkan pill "Buat
  // saran" dulu (handle bebas ditarik), blok lintas paragraf
  // diterima, dan dialog punya cakupan Pilihan/Kalimat/Paragraf.
  const panel = readFileSync(
    join(root, "components/SuggestionModePanel.tsx"),
    "utf8",
  );
  assert.ok(panel.includes("buildSelectionSpan"), "free-form span builder");
  assert.ok(panel.includes("expandSelectionSpan"), "scope expansion");
  assert.ok(panel.includes('L("Buat saran", "Make suggestion")'), "touch pill");
  assert.ok(panel.includes("onPointerUp={onTextPointerUp}"), "pointer capture");
  assert.ok(!panel.includes("onTouchEnd={captureSelection}"), "no instant touch popup");
  assert.ok(!panel.includes("Pilih dalam satu paragraf"), "cross-paragraph allowed");
  assert.ok(panel.includes('L("Kalimat", "Sentence")'), "sentence scope");
  assert.ok(panel.includes('L("Paragraf", "Paragraph")'), "paragraph scope");
  // Dialog tipe kesalahan tetap.
  assert.ok(panel.includes('L("Tipe kesalahan", "Error type")'));
  // Tab Riwayat seperti bottom bar HP: ikon saja, label hanya di
  // pill terpilih, angka menunggu jadi badge di ikon.
  assert.ok(panel.includes("{active && <span"), "label only when selected");
  assert.ok(panel.includes("counts.pending > 99"), "pending badge");
  assert.ok(!panel.includes('`${L("Menunggu", "Pending")} (${counts.pending})`'), "no count in tab label");
});

test("Ruang Kerja tanpa navtab, isi bertumpuk; Antrean kolom kanan bernapas", () => {
  assert.ok(!studio.includes("idPrefix=\"editor-workspace\"\n                label"), "no workspace navtab");
  assert.ok(!studio.includes("idPrefix=\"editor-tools\"\n                label"), "no tools navtab");
  assert.ok(!studio.includes("StudioSubTabs"), "tanpa navtab Ruang Kerja");
  const queue = readFileSync(join(root, "components/EditorQueue.tsx"), "utf8");
  assert.ok(queue.includes("w-[11%] px-1 pr-3"), "Rev column breathing room");
  // Area D: pr-5 on the last cell starved the 44px Selesai
  // button (72px column - 20px padding); cell padding is pr-4.
  assert.ok(queue.includes('className="w-[72px] px-2 py-2"'), "done column fits button");
  assert.ok(!queue.includes("[&_td:last-child]:pr-5"), "no padding eating button");
});
