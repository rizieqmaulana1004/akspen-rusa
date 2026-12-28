// HP defects from Maulana's screenshots (2026-12-16):
// 1. Reader: novel/chapter title squeezed into a narrow vertical
//    column beside the chapter text. The header must stack —
//    title full-width above the text, controls in their own row —
//    never a flex row where the title is the only shrinkable item
//    between the chapter-list pill and the font-size control.
// 2. Editor ⋯ menu covered by Struktur Konflik chrome: the menu
//    lives in the header's stacking context (was z-30), while the
//    graph tools are z-30 later in the DOM and the floating
//    pinned-doc (Outline) button is z-40, so both painted over
//    the open menu. Header is z-[45] (drawers z-50+ still above),
//    the menu is capped to the phone viewport, and the pinned
//    button is normal menu-item size, not a 48px/70vw pill.
// 3. Struktur Konflik full-screen (2026-12-16): no headbar, word
//    bar, badge or big title in flow — canvas edge-to-edge with
//    floating pills (daftar bab/judul/tersimpan/⋯) on top and one
//    bottom-center graph toolbar, none overlapping.
// Run: node --test lib/readerEditorMobile.test.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

const root = new URL("..", import.meta.url).pathname;
const read = (rel: string) => readFileSync(join(root, rel), "utf8");
const reader = read("components/ReaderClient.tsx");
const preview = read("components/ChapterPreviewClient.tsx");
const editor = read("components/WriteEditorClient.tsx");
const graph = read("components/ConflictGraphEditor.tsx");

test("reader has no top header; floating bar + progress line", () => {
  // Rizieq 2026-12-18: bagian atas reader dihapus, kontrol pindah
  // ke floating bar (Daftar Bab/Pengaturan Baca/Like/Komen),
  // garis progres tipis di paling bawah tanpa persen.
  assert.ok(!reader.includes('<header className="w-full min-w-0">'));
  assert.ok(reader.includes("Floating reader bar"));
  assert.ok(reader.includes('"Pengaturan Baca" : "Reading Settings"'));
  assert.ok(!reader.includes("· ${scrollPercent}%"), "tanpa persen");
  // Chapter heading + segment still state full width explicitly.
  assert.ok(reader.includes("block w-full min-w-0 select-none break-words px-1 text-center"));
  assert.ok(reader.includes('className="w-full min-w-0"\n            aria-label={formatChapterTitle('));
  // Preview page (reader-like) titles likewise.
  assert.ok(preview.includes("aks-kicker block w-full min-w-0 break-words text-center"));
  assert.ok(preview.includes("block w-full min-w-0 break-words px-1 text-center font-reader"));
});

test("preview: satu pintu Kembali ke Studio di header pill blur, tanpa dobel di bawah", () => {
  // Rizieq 2026-12-20: tombol Kembali ke Editor dobel (atas+bawah)
  // dihapus, pakai yang atas saja labelnya Kembali ke Studio.
  assert.equal(preview.split("t.wrBackToStudio").length - 1, 1);
  assert.ok(!preview.includes("wrBackToEditor"));
  assert.ok(preview.includes("const studioHref = `/studio/novels/${slug}`"));
  assert.ok(preview.includes("rounded-full border border-ink/10 bg-white/80"));
  assert.ok(preview.includes("backdrop-blur-xl"));
  assert.ok(preview.includes("aks-badge max-w-[55vw] shrink-0 truncate !rounded-full !px-2.5 !py-1"));
  // Badge status lapisan AKSPEN, bukan draf pribadi hardcode.
  assert.ok(preview.includes("fetchAkspenNovelDetail"), "status dari detail penulis");
  assert.ok(preview.includes('"Terbit"') && preview.includes('"Terjadwal"') && preview.includes('"Draf"'), "badge Terbit/Terjadwal/Draf");
  assert.ok(!preview.includes("Draf pribadi"), "tidak ada badge draf pribadi");
  assert.ok(preview.includes('className="aks-page-in mx-auto w-full max-w-[760px]'));
  assert.ok(!preview.includes("mt-14 flex flex-wrap"), "baris aksi bawah dobel hilang");
});
test("editor header stacking outranks graph toolbar and floating pin button", () => {
  assert.ok(
    editor.includes(
      '"relative z-[45] mx-2 mt-2 flex h-12 shrink-0 items-center gap-1.5 rounded-full border',
    ),
    "header (menu's stacking context) must be z-[45]",
  );
  // The things it must beat, pinned so a bump there reopens this:
  assert.ok(
    graph.includes("left-1/2 z-30 flex w-[min(430px,calc(100%-16px))]"),
    "graph floating toolbar z-30",
  );
  assert.ok(editor.includes("fixed right-4 z-40 inline-flex min-h-[44px]"), "pin button z-40");
  // Drawers stay above the header menu.
  assert.ok(editor.includes("fixed inset-0 z-50 ${sidebarOpen"));
});

test("editor ⋯ menu fits the phone viewport", () => {
  assert.ok(
    editor.includes(
      "fixed inset-x-3 z-50 w-auto max-w-[calc(100vw-24px)] overflow-y-auto overscroll-contain",
    ),
  );
  assert.ok(editor.includes('"top-[52px] max-h-[calc(100dvh-64px)]"'));
});

test("Struktur Konflik is full-screen: no headbar/word bar/badge, floating controls only", () => {
  // Headbar becomes a pointer-events-none overlay of pills; the
  // canvas is never shrunk by chrome in flow.
  assert.ok(
    editor.includes(
      '"pointer-events-none absolute inset-x-0 top-0 z-[45] flex items-start gap-1.5 px-2 pt-[max(0.5rem,env(safe-area-inset-top))]',
    ),
    "structure header must float, not take layout space",
  );
  assert.ok(
    !editor.includes('isStructureDoc ? "px-4 pt-3 sm:px-5"'),
    "badge/big-title block above the canvas must not come back",
  );
  assert.ok(
    editor.includes("{isStructureDoc ? null : pageKind !== \"chapter\" ? ("),
    "structure heading block removed (compact floating title instead)",
  );
  assert.ok(
    editor.includes("{!isStructureDoc && !focusMode && (\n      <div className=\"z-20 mx-3 mt-1.5 flex shrink-0"),
    "0-kata word bar hidden on Struktur Konflik",
  );
  // Canvas edge-to-edge; tools in one bottom-center floating bar.
  assert.ok(graph.includes('className="absolute inset-0 overflow-hidden'));
  assert.ok(
    graph.includes(
      "absolute bottom-[calc(1.5rem+env(safe-area-inset-bottom))] left-1/2 z-30",
    ),
  );
  assert.ok(
    !graph.includes("w-16 shrink-0 flex-col"),
    "solid side rail must not come back",
  );
  // Node panel + connect hint clear the floating top row/toolbar.
  assert.ok(graph.includes("max-sm:bottom-[calc(6.5rem+env(safe-area-inset-bottom))]"));
  assert.ok(
    graph.includes(
      "top-[calc(3.625rem+env(safe-area-inset-top))] z-40 max-w-[min(calc(100%-24px)",
    ),
  );
  // Node edit panel opens only on double click/tap (Rizieq
  // 2026-12-18): a single tap selects/highlights, so drawing a
  // line from a node's border is not blocked by the panel.
  assert.ok(graph.includes("const [editingNodeId, setEditingNodeId]"));
  assert.ok(graph.includes("{!readOnly && editingNode && ("));
  assert.ok(!graph.includes("{selectedNode && ("));
  assert.ok(
    graph.includes("last.id === drag.id") &&
      graph.includes("now - last.time <= 400"),
    "double tap detection on the same node",
  );
  // Border grab (draw line) closes any open panel.
  assert.ok(
    graph.includes(
      "Grabbing the border to draw a line closes any open edit",
    ),
  );
  // Floating toolbar (Rizieq 2026-12-18): a plain click/tap on
  // empty canvas brings it back; panning, moving a node, drawing
  // or editing a line, pinch and wheel zoom hide it. Hidden =
  // faded/slid down, inert and pointer-events-none so it never
  // blocks the canvas; transition is smooth (motion-safe).
  assert.ok(graph.includes("const [toolbarVisible, setToolbarVisible] = useState(true);"));
  assert.ok(
    graph.includes(
      'if (drag?.kind === "pan" && e.type === "pointerup" && !drag.moved) {\n      setToolbarVisible(true);',
    ),
    "empty-canvas click shows the toolbar",
  );
  assert.ok(
    graph.split("setToolbarVisible(false)").length - 1 >= 6,
    "pan/node-move/connect/edge/pinch/wheel hide the toolbar",
  );
  assert.ok(graph.includes("inert={!toolbarVisible}"));
  assert.ok(
    graph.includes(
      'toolbarVisible ? "opacity-100" : "pointer-events-none opacity-0"',
    ),
  );
  assert.ok(graph.includes("motion-safe:transition-[opacity,transform]"));
  // Autosave pill stays visible on HP in structure mode.
  assert.ok(
    editor.includes(
      "min-h-[44px] max-w-[148px] rounded-full px-3 sm:max-w-[190px] ${floatPill}",
    ),
  );
});

test("pinned Outline button is normal menu-item size, not a huge pill", () => {
  assert.ok(
    editor.includes(
      "min-h-[44px] max-w-[min(60vw,220px)] items-center gap-1.5 rounded-full bg-ice-calm px-3.5 text-sm",
    ),
  );
  assert.ok(editor.includes("[&_svg]:h-[18px] [&_svg]:w-[18px]"));
  assert.ok(
    !editor.includes("min-h-[48px] max-w-[70vw]"),
    "oversized floating pill must not come back",
  );
  // Struktur canvas: above the bottom graph toolbar, not on it.
  assert.ok(
    editor.includes("bottom-[calc(6rem+env(safe-area-inset-bottom))]"),
  );
});

test("editor top bar has no Tersimpan time; under-title status keeps it", () => {
  // Rizieq 2026-12-18: tersimpan di atas hapus, di bawah bab biarin.
  assert.ok(editor.includes("const topSaveStatusText ="));
  assert.ok(editor.includes("{topSaveStatusText && ("));
  assert.ok(!editor.includes('"Tersimpan otomatis"'));
  // Saving/unsaved/failed still surface in the top bar.
  assert.ok(
    editor.includes(
      'saveStatus === "saving" || saveStatus === "dirty" || saveStatus === "error"',
    ),
  );
  // Under the chapter title the full status (incl. Tersimpan HH.MM
  // via saveStatusText) still renders with the word count.
  assert.ok(editor.includes("{saveStatusText}\n                {saveStatusText ? \" · \" : \"\"}"));
});

test("drawer Alat Tulis + Novel Ini pinned bottom, expand upward", () => {
  // Rizieq 2026-12-18: dropdown tertutup posisinya di bawah, di
  // atas tombol kembali; dibuka dia naik. Chapter list keeps its
  // own scroll area above the pinned bottom groups.
  // Anchor at the writer drawer itself — the guest editor room
  // sidebar (2026-12-21) also uses aks-drawer-panel, earlier in file.
  const panelAt = editor.indexOf(
    "aks-drawer-panel absolute",
    editor.indexOf("Overlay chapter sidebar"),
  );
  const scrollAt = editor.indexOf("data-drawer-scroll", panelAt);
  const bottomAt = editor.indexOf("data-drawer-bottom-groups", panelAt);
  // Chapter order scrolls in its OWN container (Rizieq 2026-12-18):
  // panel is a fixed-height flex column with overflow hidden, the
  // chapter area is the only flex-1 min-h-0 overflow-y-auto block
  // with overscroll containment, and header/footer chrome is
  // shrink-0 outside it — hundreds of chapters never move them.
  assert.ok(
    editor.includes(
      'className="aks-drawer-panel absolute inset-y-2 left-2 flex h-auto max-h-[calc(100dvh-1rem)] w-[320px] max-w-[calc(100vw-1rem)] flex-col overflow-hidden rounded-[28px]',
    ),
    "drawer panel fixed flex column, no page scroll",
  );
  assert.ok(
    editor.includes(
      'data-drawer-scroll onScroll={() => setChapterMenu(null)} className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-contain',
    ),
    "chapter list own scroll container with overscroll containment",
  );
  const logoAt = editor.indexOf('<Logo markClassName="h-7 w-7"', panelAt);
  const addAt = editor.indexOf("onClick={openNewPagePicker}", panelAt);
  assert.ok(logoAt > -1 && logoAt < scrollAt, "logo above scroll container");
  assert.ok(addAt > -1 && addAt < scrollAt, "+ Tambah above scroll container");
  assert.ok(
    editor.includes(
      'className="flex shrink-0 items-center gap-2 border-t border-ink/[0.06] bg-transparent px-3 py-2 backdrop-blur',
    ),
    "back + gear footer shrink-0 below scroll container",
  );
  const toolsAt = editor.indexOf("title={t.fixWritingTools}");
  const backAt = editor.indexOf("← {t.navStudio}");
  assert.ok(scrollAt > -1 && bottomAt > scrollAt, "bottom groups after chapter scroll area");
  assert.ok(toolsAt > bottomAt && backAt > toolsAt, "Alat Tulis above back link");
  // Bottom groups are outside the chapter scroll container and
  // shrink-0, so closed headers stick above the back link.
  assert.ok(
    editor.includes(
      'className="shrink-0 border-t border-ink/[0.06] bg-transparent px-3 py-1.5 backdrop-blur',
    ),
  );
  // Open content expands upward with internal scroll, capped so
  // header/+Tambah/back stay on screen even on short viewports.
  assert.equal(
    editor.split("max-h-[max(0px,min(40dvh,calc(100dvh_-_26rem)))]").length - 1,
    1,
  );
  // Chapter list shows directly: no "Bab & Dokumen" section
  // header/toggle (Rizieq corrected 2026-12-18 — the logo stays,
  // the section header goes).
  assert.ok(!editor.includes("chaptersGroupOpen"), "no Bab & Dokumen toggle state");
  assert.ok(!editor.includes("drawerChaptersDocs"), "no Bab & Dokumen header");
  assert.ok(editor.includes("const [drawerBottomGroup, setDrawerBottomGroup]"));
  // Rizieq 2026-12-18: gear Pengaturan beside the back-to-Studio
  // link opens writing-comfort settings (focus mode, font size,
  // spacing, column, tint), NOT chapter settings. The Pengaturan
  // Bab panel is deleted entirely (price/schedule duplicate the
  // Terbitkan Bab dialog); smart quotes moved into comfort.
  // Drawer logo headline stays with close button top-right,
  // novel title below.
  const gearAt = editor.indexOf("<RailIcon path={ICON.gear} />");
  assert.ok(gearAt > backAt, "gear Pengaturan beside back link");
  assert.ok(
    editor.slice(Math.max(0, gearAt - 800), gearAt + 200).includes(
      'onClick={() => openToolsPanel("comfort")}',
    ),
    "gear opens comfort panel",
  );
  assert.ok(
    !editor.includes('rightPanel === "settings"') &&
      !editor.includes("wrSettingsTitle") &&
      !editor.includes('openToolsPanel("settings")'),
    "Pengaturan Bab panel and entries deleted",
  );
  const comfortAt = editor.indexOf('rightPanel === "comfort" && (');
  const smartAt = editor.indexOf("{t.wrSmartQuotes}");
  assert.ok(
    comfortAt > -1 && smartAt > comfortAt,
    "smart quotes toggle inside comfort panel",
  );
  // Smart quotes default ON; only a saved boolean preference
  // (including off) overrides it.
  assert.ok(
    editor.includes("const [smartQuotes, setSmartQuotes] = useState(true);"),
    "smart quotes default on",
  );
  assert.ok(
    editor.includes('if (typeof prefs.smartQuotes === "boolean")'),
    "saved smart-quotes choice respected, empty prefs keep default",
  );
  assert.ok(
    editor.includes("checked={focusMode}") &&
      editor.includes("{t.wrFocusDesc}"),
    "focus mode toggle inside comfort panel",
  );
  const drawerAt = editor.indexOf("aks-drawer-panel absolute inset-y-2 left-2");
  const drawerHead = editor.slice(drawerAt, drawerAt + 1400);
  assert.ok(drawerHead.includes("<Logo "), "logo headline back in drawer");
  assert.ok(drawerHead.includes("justify-between"), "logo left, close right");
  assert.ok(drawerHead.includes("{novelTitle}"), "novel title stays");
});

test("phone toolbar one row of seven: Dialog Tokoh Kotak Urung format Rata Ulang, no Cmd", () => {
  const editor = read("components/WriteEditorClient.tsx");
  const rowAt = editor.indexOf("One row of seven");
  assert.ok(rowAt > -1, "one-row marker");
  const row = editor.slice(rowAt, rowAt + 4000);
  const undoAt = row.indexOf("aria-label={t.wrUndo}");
  const fmtAt = row.indexOf("onClick={cycleInlineFormat}");
  const alignAt = row.indexOf("onClick={cycleAlign}");
  const redoAt = row.indexOf("aria-label={t.wrRedo}");
  assert.ok(undoAt > -1 && undoAt < fmtAt, "Urung left of format");
  assert.ok(fmtAt < alignAt, "format then Rata in centre");
  assert.ok(alignAt < redoAt, "Ulang rightmost");
  assert.ok(
    editor.includes('"grid grid-cols-7 gap-0.5"'),
    "toolbar one row, seven equal columns, roomier at 320px",
  );
  assert.ok(!editor.includes('short: "Cmd"'), "Cmd button removed from bar, / still typed");
  assert.ok(!editor.includes('"grid grid-cols-4 gap-1"'), "two-row toolbar gone");
  assert.ok(
    !editor.includes('short: "Format"'),
    "no duplicate Format button in top row",
  );
});

test("floating editor toolbar sinks on scroll, rises on empty tap", () => {
  const editor = read("components/WriteEditorClient.tsx");
  assert.ok(editor.includes("nextToolbarVisibility({"), "scroll drives visibility");
  assert.ok(editor.includes("boxSelected: selectedBox !== null"), "box toolbar stays");
  assert.ok(editor.includes("if (keyboardInset > 0) setToolbarVisible(true)"), "keyboard brings it back");
  assert.ok(editor.includes("target === editorRef.current"), "empty-area tap shows it");
  assert.ok(editor.includes("inert={!(toolbarVisible || selectedBox)}"), "hidden toolbar not clickable");
  assert.ok(editor.includes('"pointer-events-none opacity-0"'), "hidden state inert visually");
});

test("terbitkan bab AKSPEN: dialog Terbitkan/Jadwalkan, pending Simpan Perubahan", () => {
  const editor = read("components/WriteEditorClient.tsx");
  const at = editor.indexOf("void publishChanges()}");
  assert.ok(at > -1, "publish pending present");
  const btn = editor.slice(Math.max(0, at - 400), at + 600);
  assert.ok(btn.includes("min-h-[44px]"), "target sentuh 44px");
  assert.ok(editor.includes('"Simpan Perubahan"'), "banner pending jujur");
  assert.ok(!editor.includes("Simpan sebagai draf pribadi"), "tidak janji draf perubahan");
  // Dialog Terbitkan Bab lapisan AKSPEN, tanpa harga/koin.
  assert.ok(editor.includes('"Terbitkan Sekarang"'), "terbitkan sekarang");
  assert.ok(editor.includes('"Jadwalkan terbit (WIB)"'), "jadwal WIB");
  assert.ok(editor.includes("scheduleAkspenNovelChapter"), "API jadwal");
  assert.ok(editor.includes("cancelAkspenNovelChapterSchedule"), "API batal jadwal");
  assert.ok(editor.includes("fetchAkspenNovelDetail"), "status dari detail penulis");
  assert.ok(!editor.includes("Draf pribadi"), "tidak ada hardcode draf pribadi");
  assert.ok(!editor.includes("✓ Pribadi"), "tombol header bukan Pribadi");
});

test("removed editor features stay gone: scene goal, reader comments, sprint, quick jump", () => {
  const editor = read("components/WriteEditorClient.tsx");
  for (const gone of [
    "Tujuan Adegan",
    "SceneGoalCard",
    "sceneGoal",
    "Komentar Pembaca",
    "quickComments",
    "CommentsInbox",
    "Sprint Menulis",
    "SprintTimer",
    "sprintTitle",
    "quickJump",
    "QuickJump",
    "Lompat cepat",
    "Ctrl+P",
  ]) {
    assert.ok(!editor.includes(gone), `editor no longer references ${gone}`);
  }
  // Fanshub/reader comments live outside the editor; insights panel stays.
  assert.ok(editor.includes('openToolsPanel("insights")'), "Wawasan Penulis stays");
  assert.ok(editor.includes('openToolsPanel("versions")'), "Riwayat Versi stays");
});

test("drawer novel title not cramped against logo", () => {
  const editor = read("components/WriteEditorClient.tsx");
  assert.ok(
    editor.includes('truncate px-5 pt-4 text-[15px] font-semibold leading-snug'),
    "16px gap between logo row and novel title",
  );
});

test("editor polish A+B+C: pill blur toolbar, drawer, focus chrome", () => {
  const editor = read("components/WriteEditorClient.tsx");
  // A floating pill blur: desktop rail + mobile symbol bar + header.
  assert.ok(editor.includes("rounded-full border border-ice-deep/10 bg-white/85"), "desktop rail floating pill");
  assert.ok(editor.includes("inset-x-2 bottom-[calc(0.75rem+env(safe-area-inset-bottom))]"), "mobile bar floating inset");
  assert.ok(editor.includes("rounded-[24px] border border-ice-deep/15 bg-white/85"), "mobile bar pill blur");
  assert.ok(editor.includes("bg-white/85 px-2 shadow-[0_12px_32px_-16px"), "header blur");
  // B drawer: blur backdrop, rounded on phone, attached desktop.
  assert.ok(editor.includes("bg-navy-deeper/50 backdrop-blur-sm"), "drawer backdrop blur");
  assert.ok(editor.includes("rounded-[28px] border border-ink/[0.06] bg-white/90"), "drawer floating blur phone");
  assert.ok(editor.includes("lg:w-[340px]"), "drawer floating card desktop");
  assert.ok(editor.includes("mx-2 mt-2 flex min-h-[52px]"), "header floating pill");
  assert.ok(editor.includes("aks-drawer-panel-right absolute inset-y-2 right-2"), "right panel floating");
  assert.ok(!editor.includes("rounded-[10px]"), "no square chrome radius left");
  // C focus: tap/mouse reveals floating chrome, auto-hides.
  assert.ok(editor.includes('window.addEventListener("mousemove", reveal)'), "focus mouse reveal");
  assert.ok(editor.includes('window.addEventListener("touchstart", reveal'), "focus tap reveal");
  assert.ok(editor.includes("{focusMode && focusChrome && ("), "focus floating pill");
  assert.ok(editor.includes("setFocusMode(false)"), "focus exit in pill");
});

test("editor header one line on phones: icon, truncated title, status, compact pill", () => {
  const editor = read("components/WriteEditorClient.tsx");
  assert.ok(editor.includes("aria-label={t.wrOpenChapterList}"), "Daftar bab ikon + aria-label");
  assert.ok(editor.includes('className="flex min-w-0 flex-1 items-center gap-1.5"'), "title + status share one line");
  assert.ok(editor.includes("max-[360px]:hidden"), "status pill drops on narrowest phones");
  assert.ok(editor.includes("publishButtonLabel"), "tombol Terbitkan/✓ Terbit/Terjadwal");
  // Word bar ringkas: jumlah kata + status AKSPEN bab aktif.
  assert.ok(editor.includes("akspenStatusLabel(activePubStatus, lang)"), "word bar status AKSPEN");
  assert.ok(!editor.includes("· Draf pribadi"), "word bar bukan draf pribadi");
  assert.ok(!editor.includes("t.pubMinWords\n"), "long minimum sentence gone from word bar");
});

test("struktur konflik + dokumen pribadi tema pill blur", () => {
  const graph = read("components/ConflictGraphEditor.tsx");
  const editor = read("components/WriteEditorClient.tsx");
  const docs = read("components/StructuredDocEditor.tsx");
  // Toolbar bawah pill blur, tombol ringkas.
  assert.ok(graph.includes("rounded-full border border-ice-deep/15 bg-white/85 p-1 shadow-lift backdrop-blur"), "graph toolbar pill blur");
  assert.ok(graph.includes("h-[54px] min-w-0 flex-1 basis-0"), "graph tools equal columns one row");
  assert.ok(graph.includes('className="flex h-[18px] shrink-0 items-center justify-center"'), "fixed icon slot aligns labels");
  assert.ok(graph.includes("h-[13px] w-full whitespace-nowrap text-center"), "fixed label line");
  assert.ok(graph.includes('label="1:1"'), "zoom percent over 1:1 label aligned");
  const dict = read("lib/dictionaries.ts");
  assert.ok(dict.includes('wrGraphAddNode: "Simpul"'), "Simpul label without +");
  assert.ok(!dict.includes('wrGraphAddNode: "+'), "no + in Simpul/Node label");
  // Node kartu membulat garis tipis bayangan halus.
  assert.ok(graph.includes("rx={16}"), "node rounded card");
  assert.ok(graph.includes('filter="url(#nv-node-shadow)"'), "node soft shadow");
  assert.ok(graph.includes("selected || connectSource || connectTarget ? 2 : 1"), "thin node stroke");
  // Panel + hint blur membulat.
  assert.ok(graph.includes("rounded-[24px] border border-ice-deep/15 bg-white/90"), "node panel blur");
  assert.ok(graph.includes("rounded-full border border-ice-deep/15 bg-white/90 px-4 py-2"), "connect hint pill blur");
  assert.ok(!graph.includes("rounded-lg"), "no square graph chrome");
  // Header struktur: judul + status pill.
  assert.ok(editor.includes("flex-1 rounded-full px-4"), "structure title pill");
  assert.ok(editor.includes("rounded-full px-3 sm:max-w-[190px]"), "structure save pill");
  // Outline/Tokoh/dll: section kartu membulat, field membulat.
  assert.ok(docs.includes("rounded-[24px] border border-ice-deep/10"), "doc section card");
  assert.ok(docs.includes("rounded-[20px] border border-ice-deep/10"), "doc item card");
  assert.ok(!docs.includes("rounded-lg"), "no square doc chrome");
});

test("sidebar elegan + animasi halus ala iPhone", () => {
  const editor = read("components/WriteEditorClient.tsx");
  const css = read("app/globals.css");
  // Sidebar: panel blur membulat, pemilih pill, + Tambah pill ringkas.
  assert.ok(editor.includes("bg-white/90 text-ink shadow-lift backdrop-blur-xl"), "drawer blur panel");
  assert.ok(editor.includes("min-h-[44px] w-full rounded-full border border-transparent bg-ink/[0.04]"), "novel picker pill");
  assert.ok(editor.includes("min-h-[42px] w-full items-center justify-center gap-1.5 rounded-full bg-ice-calm"), "+ Tambah pill ringkas");
  // Badge status pill lembut, baris bab membulat.
  assert.ok(editor.includes("aks-badge shrink-0 !rounded-full !px-2 !py-[3px]"), "status badge pill");
  assert.ok(editor.includes("bg-success/10 text-success"), "published badge soft");
  // Alat Tulis/Novel Ini: accordion smooth + item ikon+label.
  assert.ok(editor.includes("aks-accordion grid transition-[grid-template-rows,opacity]"), "accordion smooth");
  assert.ok(editor.includes("grid-rows-[1fr] opacity-100"), "accordion open state");
  assert.ok(editor.includes("icon={<RailIcon path={ICON.bible} />}"), "tool row icon");
  assert.ok(editor.includes("h-8 w-8 shrink-0 items-center justify-center rounded-full bg-ice-soft/70"), "tool icon chip");
  // Animasi: drawer geser+fade spring iOS, popover/dialog scale+fade.
  assert.ok(css.includes("transform: translateX(-108%) scale(0.99)"), "drawer slide+scale");
  assert.ok(css.includes("cubic-bezier(0.32, 0.72, 0, 1)"), "iOS spring easing");
  assert.ok(css.includes("transform: translateY(4px) scale(0.96)"), "popover scale+fade");
  assert.ok(css.includes("transform: translateY(14px) scale(0.96)"), "dialog rise+scale");
  assert.ok(editor.includes("aks-editor-toolbar"), "toolbar sink/rise smooth");
  // Reduced motion mematikan semuanya.
  assert.ok(css.includes(".aks-accordion,\n    .aks-editor-toolbar,"), "reduced motion accordion+toolbar");
});

test("perubahan tersimpan: badge + Simpan/Buang Perubahan (000082)", () => {
  // Bab terbit lapisan AKSPEN: perubahan tersimpan langsung
  // terlihat pembaca, banner tidak menjanjikan draf perubahan.
  assert.ok(editor.includes('"Ada perubahan tersimpan"'));
  assert.ok(editor.includes("perubahan yang tersimpan langsung terlihat pembaca"));
  assert.ok(editor.includes('"Simpan Perubahan"'));
  assert.ok(!editor.includes('"Perubahan ini hanya terlihat olehmu."'));
  assert.ok(editor.includes('"Buang Perubahan"'));
  assert.ok(editor.includes("saveNow({ manual: true })"), "simpan perubahan manual");
  assert.ok(editor.includes("discardPendingEdit(slug, number)"));
  assert.ok(editor.includes("setHasPendingEdit(saved.hasPendingEdit)"));
  assert.ok(editor.includes("chapter.hasPendingEdit"));
  const studio = read("lib/studio.ts");
  assert.ok(studio.includes("has_pending_edit"));
  assert.ok(studio.includes("/pending-edit/publish"));
  assert.ok(studio.includes('method: "DELETE"'));
});
