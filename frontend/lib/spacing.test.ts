// Spacing regression lint (Melfisa re-audit): joined words like
// "olehDev Tan", "Baca Sekarang→", "©2026Novelovia",
// "yourNovelovia", "Marketplace→", "Novelovia.Seluruh…" came from
// JSX text/expression adjacency, where whitespace at expression
// boundaries (or inside flex containers) is dropped from
// textContent even though the visual gap looks fine. Joined copy
// must be ONE template string (or an explicit {" "} / leading-space
// glyph) so the space is part of the text node itself.
// Run: node --test lib/spacing.test.ts
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

const root = new URL("..", import.meta.url).pathname;

function tsxFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return tsxFiles(path);
    return name.endsWith(".tsx") ? [path] : [];
  });
}

// Every surface counts, ReaderClient included (it was excluded
// while another fix stream owned it; its adjacency is clean now).
const files = [...tsxFiles(join(root, "app")), ...tsxFiles(join(root, "components"))];

const BAD: { name: string; re: RegExp }[] = [
  // {t.by}{" "} / {t.by} <span> — byline joins (use `${t.by} ${name}`)
  { name: "byline adjacency", re: /\{t\.by\}(\{" "\}|\s*<)/ },
  // {t.readNow} → — label + arrow as separate JSX children
  { name: "label-arrow adjacency", re: /\{[^{}]+\} →(?=\s*\n|\s*<\/)/ },
  // {"© "}{year} — copyright joins
  { name: "copyright adjacency", re: /\{"© ?"\}\{/ },
  // {`© ${year} Novelovia. `} + next expression on the following
  // line — the footer must be one template string.
  { name: "footer split template", re: /Novelovia\. `\}\s*\n\s*\{/ },
  // Separator/arrow glyph spans glued to the preceding word:
  // <span>·</span> / <span>→</span> / <span>↓</span> render as
  // "Fantasy·Romance" / "Marketplace→" in textContent. The glyph
  // must carry its space: {" · "} / {" →"} / {" ↓"}.
  { name: "glyph span without leading space", re: />[·→↓↑]</ },
  // Arrow alone on its own JSX line inside a span (same join).
  { name: "arrow-only JSX line", re: /^\s*→\s*$/m },
  // Batch D leftovers: "Penulis:Audit Author·3bab" (label-colon +
  // separator + number-unit split across JSX children) and
  // "Semuajenis"-style joins. Joined copy must be ONE template
  // string everywhere, not just catalog/marketplace surfaces.
  { name: "separator-space adjacency", re: /·\{" "\}/ },
  { name: "colon-space adjacency", re: /:\{" "\}/ },
  { name: "number-unit adjacency", re: /\} \{t\.(coins|chapters|words)\}/ },
  { name: "label-colon adjacency", re: /^\s*\{t\.[A-Za-z]+\}: \{/m },
  // {expr}{expr} on one line in JSX text (attributes use = first)
  // {expr}{expr} with no explicit {" "} between them
  { name: "expression-expression adjacency", re: /^\s*\{(?!"[^"]*"\})[^{}]+\}\{(?!" "\})[^{}]+\}\s*$/m },
  // Stray closing brace inside a template literal: `${n} ${t.coins}}`
  // renders "15 koin}". The interpolation already closed; a second }
  // before the backtick is always literal garbage in copy.
  { name: "stray brace in template", re: /\}\}`/ },
];

test("no JSX word-join adjacency patterns in app/components", () => {
  const hits: string[] = [];
  for (const file of files) {
    const src = readFileSync(file, "utf8");
    for (const { name, re } of BAD) {
      const m = src.match(re);
      if (m) hits.push(`${file.replace(root, "")}: ${name}: ${m[0].trim()}`);
    }
  }
  assert.deepEqual(hits, []);
});

test("i18n copy never glues a word onto Novelovia", () => {
  const src = readFileSync(join(root, "lib/dictionaries.ts"), "utf8");
  const glued = src.match(/[a-z]Novelovia/g) ?? [];
  assert.deepEqual(glued, []);
  // The exact strings behind "yourNovelovia" / "toNovelovia".
  assert.ok(src.includes('"Create your Novelovia account"'));
  assert.ok(src.includes('"Log in to Novelovia"'));
});

// Audit 2026-12-14 (worker C): "10koin" / "1.000koin" (reader
// paywall), "Indonesia→ Inggris·3bab" (marketplace job card),
// "Misteri·Bahasa Indonesia" (hero/detail meta), "olehDev Nguyen"
// (byline), "Sedang Populer10 novel" (section heading) all came
// from the same family: a number/unit or separator split across
// JSX children. Joined copy in these surfaces must be ONE template
// string. Scoped to the catalog/marketplace/detail/reader files
// so other surfaces can adopt it file by file.
const JOINED_COPY_FILES = [
  "components/FilterBar.tsx",
  "components/HomeClient.tsx",
  "components/HeroCarousel.tsx",
  "components/ReaderClient.tsx",
  "components/NovelCover.tsx",
  "components/SearchCard.tsx",
  "components/MarketplaceClient.tsx",
  "components/TalentSearch.tsx",
  "components/NovelDetailClient.tsx",
];

const JOINED_COPY_BAD: { name: string; re: RegExp }[] = [
  // {cost} {t.coins} / {count} {t.chapters} / {words} {t.words}
  { name: "number-unit adjacency", re: /\} \{t\.(coins|chapters|words)\}/ },
  // {genre} ·{" "} next-line {language} — separator split from its words
  { name: "separator adjacency", re: /\} ·\{|·\{" "\}\s*$/m },
  // {`${t.by} `}<span>{name}</span> — byline split from the name
  { name: "byline-element adjacency", re: /\{`\$\{t\.by\} `\}</ },
];

test("catalog/marketplace/detail/reader copy is joined in one template", () => {
  const hits: string[] = [];
  for (const rel of JOINED_COPY_FILES) {
    const src = readFileSync(join(root, rel), "utf8");
    for (const { name, re } of JOINED_COPY_BAD) {
      const m = src.match(re);
      if (m) hits.push(`${rel}: ${name}: ${m[0].trim()}`);
    }
  }
  assert.deepEqual(hits, []);
});

test("writing-tools label is spelled Alat Tulis / Writing Tools", () => {
  const dict = readFileSync(join(root, "lib/dictionaries.ts"), "utf8");
  assert.ok(!dict.includes("Tulls"));
  assert.ok(dict.includes('fixWritingTools: "Alat Tulis"'));
  assert.ok(dict.includes('fixWritingTools: "Writing Tools"'));
  const editor = readFileSync(
    join(root, "components/WriteEditorClient.tsx"),
    "utf8",
  );
  assert.ok(!editor.includes("Tulls"));
  assert.ok(editor.includes("t.fixWritingTools"));
});

test("homepage filter dialog portals above the catalog cards", () => {
  // Regression: the filter panel was an absolutely-positioned
  // popover inside the browse section and the "Sedang Populer"
  // cards painted over it, so genre buttons were unclickable.
  // It must render through ModalShell (portal to body).
  const src = readFileSync(join(root, "components/FilterBar.tsx"), "utf8");
  assert.ok(src.includes("<ModalShell"));
  assert.ok(!src.includes("sm:absolute"));
});

// ---------------------------------------------------------------------------
// Melfisa audit #2+#4 (2026-12-16): the joined-word family kept
// resurfacing in new shapes — "BacaSekarang→", "olehGustave
// Flaubert", "Belumadarating", "TambahkeLibrary", "20bab",
// "10koin", "Statistikharini", "15Desember 2026" — plus English
// labels leaking into the ID UI (Library, Chapter, EVENT,
// Check-in/Streak, Earnings, Headline, Termbase,
// "SARAN CREATED/ORPHANED/ACCEPTANCE RATE PERCENT",
// Studio Translator, chip "mc badass"). The regex list above only
// catches shapes someone already named; the AST guard below catches
// the classes: JSX text+expression, expression+text,
// expression+expression adjacency (newline whitespace between JSX
// children is dropped), {" "} space expressions, flex-gap meta
// rows whose gap never reaches textContent, and templates that
// glue a word onto an interpolation. Joined copy must be ONE
// template string (a trailing/leading space inside the template
// counts — it is part of the text node).
//
// Files owned by a parallel fix stream are excluded from the AST
// guard only; drop them from the list as that stream lands.
import ts from "typescript";

const AST_EXCLUDED = new Set([
  "ReaderClient.tsx",
  "StudioHubClient.tsx",
  "PayoutPanel.tsx",
  "NovelCover.tsx",
  "NovelCard.tsx",
  "FilterBar.tsx",
]);

const astFiles = files.filter(
  (file) => !AST_EXCLUDED.has(file.split("/").pop() ?? ""),
);

function parseTsx(file: string) {
  const src = readFileSync(file, "utf8");
  return {
    src,
    sf: ts.createSourceFile(
      file,
      src,
      ts.ScriptTarget.Latest,
      true,
      ts.ScriptKind.TSX,
    ),
  };
}

const WORD_CHAR = /[A-Za-z0-9À-ÖØ-öø-ÿ]/; // × ÷ excluded

test("no JSX text/expression adjacency that drops the space (AST)", () => {
  const hits: string[] = [];
  for (const file of astFiles) {
    const { sf } = parseTsx(file);
    const rel = file.replace(root, "");
    const lineOf = (node: ts.Node) =>
      sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
    const visit = (node: ts.Node): void => {
      if (ts.isJsxElement(node) || ts.isJsxFragment(node)) {
        const kids = node.children;
        for (let i = 0; i < kids.length; i++) {
          const kid = kids[i];
          // {" "} — a bare space expression is dropped inside flex
          // containers and is never the joined-copy fix.
          if (
            ts.isJsxExpression(kid) &&
            kid.expression &&
            ts.isStringLiteral(kid.expression) &&
            kid.expression.text === " "
          ) {
            hits.push(`${rel}:${lineOf(kid)} space-expression {" "}`);
          }
          if (i + 1 >= kids.length) continue;
          const a = kids[i];
          const b = kids[i + 1];
          const aText = ts.isJsxText(a) && a.text.trim() ? a.text : null;
          const bText = ts.isJsxText(b) && b.text.trim() ? b.text : null;
          const aExpr =
            ts.isJsxExpression(a) && a.expression ? a.expression : null;
          const bExpr =
            ts.isJsxExpression(b) && b.expression ? b.expression : null;
          // text + {expr}: "Escrow: {held}" / "Bab {n}" split nodes.
          if (aText && bExpr && WORD_CHAR.test(aText.slice(-1))) {
            hits.push(
              `${rel}:${lineOf(a)} text+expr ${JSON.stringify(aText.trim().slice(-30))} + {${bExpr.getText(sf).slice(0, 40)}}`,
            );
          }
          // {expr} + text: "{count} bab" / "{label} →" split nodes.
          // A template ending in a space already carries the space.
          if (aExpr && bText && WORD_CHAR.test(bText.trimStart().slice(0, 1))) {
            const at = aExpr.getText(sf);
            if (!/ [`'"]$/.test(at)) {
              hits.push(
                `${rel}:${lineOf(a)} expr+text {${at.slice(0, 40)}} + ${JSON.stringify(bText.trim().slice(0, 30))}`,
              );
            }
          }
          // {expr} {expr} / {expr}\n{expr}: newline whitespace is
          // dropped, same-line space vanishes in flex textContent.
          // Conditionals (&&, ternary JSX) and separator strings
          // (" · ") are not copy joins.
          if (aExpr && bExpr) {
            const at = aExpr.getText(sf);
            const bt = bExpr.getText(sf);
            const conditional = (s: string) =>
              /&&/.test(s) || /^\s*</.test(s) || /\?\s*\(?\s*</.test(s);
            const separator = (s: string) =>
              /^[`'"]\s*[·—–\-/|:→↓↑×%()[\]]*\s*[`'"]$/.test(s.trim());
            const spacedTemplate = (s: string) => / [`'"]$/.test(s);
            const leadingSpaced = (s: string) => /^[`'"] /.test(s.trim());
            if (
              !conditional(at) &&
              !conditional(bt) &&
              !separator(at) &&
              !separator(bt) &&
              !spacedTemplate(at) &&
              !leadingSpaced(bt)
            ) {
              hits.push(
                `${rel}:${lineOf(a)} expr+expr {${at.slice(0, 40)}} {${bt.slice(0, 40)}}`,
              );
            }
          }
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(sf);
  }
  assert.deepEqual(hits, []);
});

test("flex meta rows carry their space in the text node (AST)", () => {
  // <p className="flex gap-2"><span>Label</span><span>{value}</span></p>
  // reads "LabelValue" in textContent: the gap is visual only.
  // The first text-bearing child must end its template with a
  // space (or be a separator) so the join survives extraction.
  const hits: string[] = [];
  for (const file of astFiles) {
    const { sf } = parseTsx(file);
    const rel = file.replace(root, "");
    const visit = (node: ts.Node): void => {
      if (ts.isJsxElement(node)) {
        const tag = node.openingElement.tagName.getText(sf);
        const cls =
          node.openingElement.attributes.properties
            .find((attr) => attr.name?.text === "className")
            ?.initializer?.getText(sf) ?? "";
        if (
          /^(p|span|li|dd|dt)$/.test(tag) &&
          /\bflex\b/.test(cls) &&
          !/flex-col/.test(cls)
        ) {
          const kids = node.children.filter(
            (c) => !(ts.isJsxText(c) && !c.text.trim()),
          );
          const hasLayoutChild = kids.some((c) => {
            if (ts.isJsxElement(c) || ts.isJsxSelfClosingElement(c)) {
              const t = (ts.isJsxElement(c) ? c.openingElement : c).tagName.getText(sf);
              return !/^(span|strong|em|b|i)$/.test(t);
            }
            return false;
          });
          const textKids = kids.filter((c) => {
            if (ts.isJsxText(c)) return !!c.text.trim();
            if (ts.isJsxExpression(c)) {
              return (
                !!c.expression && !/&&/.test(c.expression.getText(sf))
              );
            }
            return c.getText(sf).replace(/<[^>]+>/g, "").trim().length > 0;
          });
          // Stacked block lines (title over meta), button rows, and
          // icon-stat rows are layout, not an inline meta join:
          // their children are separate lines/actions, so a glued
          // textContent reading is not copy anyone sees joined.
          const stackedOrActions = textKids.some((c) =>
            /\b(block|line-clamp-\d|truncate)\b/.test(c.getText(sf)) ||
            /\b(detailButton|claimButton|joinButton)\(/.test(c.getText(sf)),
          );
          if (!hasLayoutChild && !stackedOrActions && textKids.length >= 2) {
            const first = textKids[0].getText(sf);
            const second = textKids[1].getText(sf);
            const carriesSpace =
              / [`'"]\}/.test(first) || // {`${label} `}
              /["'`] · ["'`]/.test(first) || // separator child
              /["'`] · ["'`]/.test(second) || // "Label · value" split
              /·/.test(first) ||
              /\.icon\b/.test(first) || // icon + value, no copy join
              /^[<\s\w"={}.-]*[◉♥★]/.test(first) || // glyph stat row
              /aria-hidden/.test(first); // decorative bar/number + value
            if (!carriesSpace) {
              const line =
                sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
              hits.push(
                `${rel}:${line} flex-meta ${textKids
                  .map((k) => k.getText(sf).replace(/\s+/g, " ").slice(0, 40))
                  .join(" || ")}`,
              );
            }
          }
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(sf);
  }
  assert.deepEqual(hits, []);
});

test("copy templates never glue a word onto an interpolation", () => {
  // `${count}bab`, `${day}${month}`, `oleh${name}` — a template
  // that interpolates copy (t./L(/s2() or a unit word) must put a
  // space or separator between the interpolation and the word.
  // Class names, URLs, and CSS units (${n}px, ${n}ms) are exempt.
  const hits: string[] = [];
  const glued =
    /\$\{[^}]*\}(bab|koin|kata|hari|bulan|tahun|novel|pembaca|suka|ulasan|chapters?|coins?|words?|days?)\b/;
  for (const file of astFiles) {
    const src = readFileSync(file, "utf8");
    for (const match of src.matchAll(/`[^`\n]*`/g)) {
      const tpl = match[0];
      if (glued.test(tpl) && !/className|href|src=/.test(tpl)) {
        hits.push(`${file.replace(root, "")}: ${tpl.slice(0, 80)}`);
      }
    }
  }
  assert.deepEqual(hits, []);
});

test("ID dictionary carries no leaked English labels (audit #4)", () => {
  const dict = readFileSync(join(root, "lib/dictionaries.ts"), "utf8");
  const idHalf = dict.slice(0, dict.indexOf("const en: Dict"));
  const values = [...idHalf.matchAll(/:\s*"((?:[^"\\]|\\.)*)",/g)].map(
    (m) => m[1],
  );
  const leaked =
    /\b(Library|Chapter|Check-in|Streak|Earnings|Headline|Termbase|Translator|orphaned|pending|Deadline|unlock)\b/;
  // "Event" is the chosen Indonesian term (2026-12-17), including
  // inside longer strings, so it is not a leaked English label.
  const hits = values.filter((v) => leaked.test(v));
  assert.deepEqual(hits, []);
  // The exact audit strings, now Indonesian.
  for (const expected of [
    'addToLibrary: "Tambah ke Perpustakaan"',
    '"cn.tabEvents": "Event"',
    '"cn.tabStreak": "Hari Beruntun"',
    '"tstudio.title": "Studio Penerjemah"',
    '"srole.statSuggestionsCreated": "Saran dibuat"',
    '"srole.statSuggestionsOrphaned": "Saran terlepas"',
    '"srole.statAcceptanceRate": "Tingkat penerimaan (%)"',
  ]) {
    assert.ok(idHalf.includes(expected), expected);
  }
  // EN stays paired for the new stat keys.
  const enHalf = dict.slice(dict.indexOf("const en: Dict"));
  for (const expected of [
    '"srole.statSuggestionsCreated": "Suggestions created"',
    '"srole.statAcceptanceRate": "Acceptance rate (%)"',
  ]) {
    assert.ok(enHalf.includes(expected), expected);
  }
});

test("hardcoded ID copy carries no leaked English labels (audit #4)", () => {
  // L("id", "en") / s2("key", "id", "en") / lang === "id" ? "id"
  // first arguments must not carry the audit's English labels.
  const leaked =
    /\b(Library|Check-in|Streak|Earnings|Headline|Termbase|Studio Translator|orphaned|pending)\b/;
  const hits: string[] = [];
  for (const file of astFiles) {
    const src = readFileSync(file, "utf8");
    const rel = file.replace(root, "");
    for (const m of src.matchAll(/\bL\(\s*"((?:[^"\\]|\\.)*)"\s*,/g)) {
      if (leaked.test(m[1])) hits.push(`${rel}: L(${JSON.stringify(m[1].slice(0, 60))})`);
    }
    for (const m of src.matchAll(/\bs2\(\s*"[^"]*"\s*,\s*"((?:[^"\\]|\\.)*)"\s*,/g)) {
      if (leaked.test(m[1])) hits.push(`${rel}: s2(${JSON.stringify(m[1].slice(0, 60))})`);
    }
    for (const m of src.matchAll(/lang === "id"\s*\?\s*"((?:[^"\\]|\\.)*)"/g)) {
      if (leaked.test(m[1])) hits.push(`${rel}: id?${JSON.stringify(m[1].slice(0, 60))}`);
    }
  }
  assert.deepEqual(hits, []);
  // Tag fallback labels + popular-search chip are Indonesian in ID.
  const tags = readFileSync(join(root, "lib/tags.ts"), "utf8");
  assert.ok(tags.includes('labelId: "Sangar"'));
  assert.ok(!tags.includes('labelId: "Badass"'));
  const search = readFileSync(join(root, "components/SearchCard.tsx"), "utf8");
  assert.ok(search.includes('"mc badass": "tokoh utama sangar"'));
});
