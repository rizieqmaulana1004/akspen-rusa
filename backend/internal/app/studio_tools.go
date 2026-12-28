package app

// Studio perfection APIs (Maulana, 2026-12-13; migration 000017):
// chapter version history + restore, autosave conflict detection
// (base_updated_at on editChapter, marketplace.go), manuscript
// export, find & replace, chapter reorder, bulk chapter actions,
// writing stats, and the author comments inbox.
//
// Authz: author-owner only, EXCEPT version history READ (list/get),
// which the actively contracted editor/translator may also see
// (party-only, same access as suggestions) so they can tell what
// changed under their suggestions. Restore, export, reorder,
// bulk-publish, and the inbox stay author-only; staff get no special
// pass either. A novel that exists but is not yours is 403, an
// unknown slug 404 (same convention as studioNovel).

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"regexp"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
)

// dbExec is satisfied by both *pgxpool.Pool and pgx.Tx, so snapshot /
// stats helpers run inside the caller's transaction when there is one.
type dbExec interface {
	Exec(ctx context.Context, sql string, args ...any) (pgconn.CommandTag, error)
	Query(ctx context.Context, sql string, args ...any) (pgx.Rows, error)
	QueryRow(ctx context.Context, sql string, args ...any) pgx.Row
}

const (
	// chapterVersionCap bounds history per chapter; older snapshots
	// are pruned on every insert.
	chapterVersionCap = 50
	// autosaveVersionInterval is the minimum age of the newest
	// version before a plain chapter save snapshots again.
	autosaveVersionInterval = 10 * time.Minute
)

// snapshotChapterVersion stores one (title, body) snapshot and prunes
// history to the newest chapterVersionCap rows. Callers pass the
// transaction that performs the chapter write so a version can never
// exist for a save that rolled back (or vice versa).
func snapshotChapterVersion(ctx context.Context, q dbExec,
	chapterID, title, body, source, userID string) error {
	if _, err := q.Exec(ctx,
		`INSERT INTO chapter_versions
		   (chapter_id, title, body, word_count, source, created_by)
		 VALUES ($1, $2, $3, $4, $5, $6)`,
		chapterID, title, body, countChapterWords(body), source, userID); err != nil {
		return err
	}
	_, err := q.Exec(ctx,
		`DELETE FROM chapter_versions
		  WHERE chapter_id = $1
		    AND seq NOT IN (SELECT seq FROM chapter_versions
		                     WHERE chapter_id = $1
		                     ORDER BY seq DESC LIMIT $2)`,
		chapterID, chapterVersionCap)
	return err
}

// maybeAutosaveSnapshot snapshots the just-saved state (source
// 'autosave') when the chapter has no version yet or its newest
// version is older than autosaveVersionInterval. Publish/restore
// snapshots are unconditional and call snapshotChapterVersion
// directly.
func maybeAutosaveSnapshot(ctx context.Context, q dbExec,
	chapterID, title, body, userID string) error {
	var last *time.Time
	if err := q.QueryRow(ctx,
		`SELECT MAX(created_at) FROM chapter_versions WHERE chapter_id = $1`,
		chapterID).Scan(&last); err != nil {
		return err
	}
	if last != nil && time.Since(*last) < autosaveVersionInterval {
		return nil
	}
	return snapshotChapterVersion(ctx, q, chapterID, title, body, "autosave", userID)
}

// recordWritingWords credits today's writing total (UTC day) with a
// word delta from a chapter save. Non-positive deltas are ignored:
// deleting words never makes a day (or a streak) go backwards. The
// saver is credited, so an editor's edits count toward the editor.
func recordWritingWords(ctx context.Context, q dbExec, userID string, delta int) error {
	if delta <= 0 {
		return nil
	}
	day := time.Now().UTC().Format("2006-01-02")
	_, err := q.Exec(ctx,
		`INSERT INTO writing_days (user_id, day, words) VALUES ($1, $2, $3)
		 ON CONFLICT (user_id, day)
		 DO UPDATE SET words = writing_days.words + EXCLUDED.words`,
		userID, day, delta)
	return err
}

// authorNovelOnly resolves a slug and enforces author-owner access.
// Writes the error and returns ok=false when denied.
func (s *server) authorNovelOnly(w http.ResponseWriter, r *http.Request, u user, slug string) (novelID, title, authorName string, ok bool) {
	var authorID string
	err := s.pool.QueryRow(r.Context(),
		`SELECT n.id::text, n.author_id::text, n.title, usr.display_name
		   FROM novels n JOIN users usr ON usr.id = n.author_id
		  WHERE n.slug = $1 AND n.deleted_at IS NULL`, slug).
		Scan(&novelID, &authorID, &title, &authorName)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "novel_not_found")
		return "", "", "", false
	}
	if err != nil {
		s.serverError(w, err)
		return "", "", "", false
	}
	if authorID != u.ID {
		writeError(w, http.StatusForbidden, "forbidden")
		return "", "", "", false
	}
	return novelID, title, authorName, true
}

// --- Chapter versions -------------------------------------------------------
//
// Route note: the chapter segment reuses the {number} wildcard name
// (chi panics on two wildcard names at one position, and
// GET/PATCH/DELETE /chapters/{number} already exist), but the value
// on version routes is the chapter UUID, per the API contract:
// /author/novels/{slug}/chapters/{chapterId}/versions.

type chapterVersionMeta struct {
	ID        string    `json:"id"`
	Title     string    `json:"title"`
	WordCount int       `json:"word_count"`
	Source    string    `json:"source"`
	CreatedAt time.Time `json:"created_at"`
}

// authorChapterOnly resolves slug + chapter UUID under author-owner
// access. A chapter id from another novel is a clean 404.
func (s *server) authorChapterOnly(w http.ResponseWriter, r *http.Request, u user) (novelID, chapterID string, ok bool) {
	novelID, _, _, ok = s.authorNovelOnly(w, r, u, chi.URLParam(r, "slug"))
	if !ok {
		return "", "", false
	}
	chapterID = chi.URLParam(r, "number") // chapter UUID, see route note
	if !uuidRe.MatchString(chapterID) {
		writeError(w, http.StatusNotFound, "chapter_not_found")
		return "", "", false
	}
	var exists bool
	err := s.pool.QueryRow(r.Context(),
		`SELECT EXISTS (SELECT 1 FROM chapters WHERE id = $1 AND novel_id = $2)`,
		chapterID, novelID).Scan(&exists)
	if err != nil {
		s.serverError(w, err)
		return "", "", false
	}
	if !exists {
		writeError(w, http.StatusNotFound, "chapter_not_found")
		return "", "", false
	}
	return novelID, chapterID, true
}

// listChapterVersions: GET .../chapters/{id}/versions, newest first,
// metadata only (no bodies — fetch one version for its body).
func (s *server) listChapterVersions(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	acc, ok := s.suggestionNovel(w, r, u, chi.URLParam(r, "slug"))
	if !ok {
		return
	}
	chapterID, _, _, ok := s.suggestionChapter(w, r, acc.novelID)
	if !ok {
		return
	}
	rows, err := s.pool.Query(r.Context(),
		`SELECT id::text, title, word_count, source, created_at
		   FROM chapter_versions WHERE chapter_id = $1
		  ORDER BY seq DESC LIMIT $2`, chapterID, chapterVersionCap)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer rows.Close()
	versions := []chapterVersionMeta{}
	for rows.Next() {
		var v chapterVersionMeta
		if err := rows.Scan(&v.ID, &v.Title, &v.WordCount, &v.Source,
			&v.CreatedAt); err != nil {
			s.serverError(w, err)
			return
		}
		versions = append(versions, v)
	}
	if err := rows.Err(); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"versions": versions})
}

type chapterVersion struct {
	chapterVersionMeta
	ChapterID string `json:"chapter_id"`
	Body      string `json:"body"`
}

// getChapterVersion: GET .../chapters/{id}/versions/{vid} with body.
func (s *server) getChapterVersion(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	acc, ok := s.suggestionNovel(w, r, u, chi.URLParam(r, "slug"))
	if !ok {
		return
	}
	chapterID, _, _, ok := s.suggestionChapter(w, r, acc.novelID)
	if !ok {
		return
	}
	vid := chi.URLParam(r, "vid")
	if !uuidRe.MatchString(vid) {
		writeError(w, http.StatusNotFound, "version_not_found")
		return
	}
	var v chapterVersion
	err := s.pool.QueryRow(r.Context(),
		`SELECT id::text, title, word_count, source, created_at,
		        chapter_id::text, body
		   FROM chapter_versions WHERE id = $1 AND chapter_id = $2`,
		vid, chapterID).
		Scan(&v.ID, &v.Title, &v.WordCount, &v.Source, &v.CreatedAt,
			&v.ChapterID, &v.Body)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "version_not_found")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"version": v})
}

// restoreChapterVersion: POST .../chapters/{id}/versions/{vid}/restore.
// The current state is snapshotted first (source 'restore'), so a
// restore is itself undoable, then title/body/word_count are replaced
// with the version's. Publish/lock/schedule state is untouched.
func (s *server) restoreChapterVersion(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	novelID, chapterID, ok := s.authorChapterOnly(w, r, u)
	if !ok {
		return
	}
	var body struct{}
	if !decodeStrict(w, r, &body, 1024, true) {
		return
	}
	vid := chi.URLParam(r, "vid")
	if !uuidRe.MatchString(vid) {
		writeError(w, http.StatusNotFound, "version_not_found")
		return
	}
	tx, err := s.pool.Begin(r.Context())
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer tx.Rollback(r.Context())
	var curTitle, curBody string
	var curPublished bool
	err = tx.QueryRow(r.Context(),
		`SELECT title, body, is_published FROM chapters WHERE id = $1 FOR UPDATE`,
		chapterID).Scan(&curTitle, &curBody, &curPublished)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "chapter_not_found")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	var verTitle, verBody string
	err = tx.QueryRow(r.Context(),
		`SELECT title, body FROM chapter_versions
		  WHERE id = $1 AND chapter_id = $2`, vid, chapterID).
		Scan(&verTitle, &verBody)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "version_not_found")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	if curPublished && strings.TrimSpace(verTitle) == "" {
		writeError(w, http.StatusBadRequest, "title_required")
		return
	}
	if !chapterImagesWithinLimit(verBody) {
		writeError(w, http.StatusBadRequest, "too_many_chapter_images")
		return
	}
	// Published chapters (live or scheduled) keep the 700-word
	// floor through a restore; restoring a short draft version
	// onto a live chapter is rejected, drafts may restore short.
	if words, min, ok := s.publishedChapterEditWordsOK(curPublished, curBody, verBody); !ok {
		writeChapterTooShort(w, words, min)
		return
	}
	if curPublished && chapterBodyEmptied(curBody, verBody) {
		var hasUnlocks bool
		if err := tx.QueryRow(r.Context(),
			`SELECT EXISTS (SELECT 1 FROM chapter_unlocks
			                 WHERE chapter_id = $1)`, chapterID).
			Scan(&hasUnlocks); err != nil {
			s.serverError(w, err)
			return
		}
		if hasUnlocks {
			writeError(w, http.StatusConflict, "chapter_has_unlocks")
			return
		}
		if strings.TrimSpace(verBody) == "" {
			writeError(w, http.StatusBadRequest, "body_required")
			return
		}
	}
	if err := snapshotChapterVersion(r.Context(), tx, chapterID,
		curTitle, curBody, "restore", u.ID); err != nil {
		s.serverError(w, err)
		return
	}
	chapter, err := scanChapterMeta(tx.QueryRow(r.Context(),
		`UPDATE chapters
		    SET title = $2, body = $3, word_count = $4, updated_at = now()
		  WHERE id = $1 RETURNING `+chapterMetaCols,
		chapterID, verTitle, verBody, countChapterWords(verBody)))
	if err != nil {
		s.serverError(w, err)
		return
	}
	if err := recordWritingWords(r.Context(), tx, u.ID,
		countChapterWords(verBody)-countChapterWords(curBody)); err != nil {
		s.serverError(w, err)
		return
	}
	// Restore versi = edit bab: aktivitas terakhir naik, dan
	// versi kosong yang menimpa bab terbit terakhir ikut
	// meng-unpublish novel AKSPEN-nya.
	if err := touchNovelTx(r.Context(), tx, novelID); err != nil {
		s.serverError(w, err)
		return
	}
	if err := akspenUnpublishIfNoVisibleChaptersTx(r.Context(), tx, novelID); err != nil {
		s.serverError(w, err)
		return
	}
	if err := tx.Commit(r.Context()); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"chapter": studioChapter{chapterMeta: chapter, Body: verBody},
	})
}

// --- Manuscript export ------------------------------------------------------

// bibleTokenAnyRe captures id + optional display name of a bible token.
var bibleTokenAnyRe = regexp.MustCompile(`\[\[bible:([^\]|]+)(?:\|([^\]]+))?\]\]`)

// --- Export block parsing ----------------------------------------------------
//
// Stored chapter bodies are line-based: prose paragraphs, markdown
// headings/quotes/dividers, alignment markers, and one-line text
// boxes (::status:: {…}). Export parses them into structured
// blocks so every format keeps boxes as cards instead of melting
// them into the surrounding paragraph.

var (
	mdHeadingRe  = regexp.MustCompile(`^#{1,6}\s+(.*)$`)
	mdQuoteRe    = regexp.MustCompile(`^>\s?(.*)$`)
	mdBoldRe     = regexp.MustCompile(`(\*\*|__)(.+?)(\*\*|__)`)
	mdItalicRe   = regexp.MustCompile(`\*([^*]+)\*`)
	mdCodeRe     = regexp.MustCompile("`([^`]+)`")
	mdLinkRe     = regexp.MustCompile(`!?\[([^\]]*)\]\([^)]*\)`)
	alignMarkRe  = regexp.MustCompile(`^::align-(left|center|right|justify)::[ \t]*`)
	centerMarkRe = regexp.MustCompile(`^::center::[ \t]*`)
)

// cleanExportInline resolves bible tokens and (unless markdown is
// kept for .md) strips the light inline markdown the editor emits.
func cleanExportInline(text string, bibleNames map[string]string, markdown bool) string {
	text = bibleTokenAnyRe.ReplaceAllStringFunc(text, func(tok string) string {
		m := bibleTokenAnyRe.FindStringSubmatch(tok)
		if m[2] != "" {
			return m[2]
		}
		return bibleNames[m[1]]
	})
	if !markdown {
		text = mdLinkRe.ReplaceAllString(text, "$1")
		text = mdBoldRe.ReplaceAllString(text, "$2")
		text = mdItalicRe.ReplaceAllString(text, "$1")
		text = mdCodeRe.ReplaceAllString(text, "$1")
	}
	return strings.TrimSpace(text)
}

func payloadString(payload map[string]any, keys ...string) string {
	for _, key := range keys {
		if v, ok := payload[key].(string); ok {
			return strings.TrimSpace(v)
		}
	}
	return ""
}

func payloadNumber(payload map[string]any, keys ...string) (float64, bool) {
	for _, key := range keys {
		if v, ok := payload[key].(float64); ok {
			return v, true
		}
	}
	return 0, false
}

func formatExportNumber(f float64) string {
	return strconv.FormatFloat(f, 'f', -1, 64)
}

// parseExportBox parses one text-box line into a structured block.
// ok=false when the payload is not a box the frontend would render.
func parseExportBox(line string, bibleNames map[string]string, markdown bool) (exportBlock, bool) {
	match := textBoxLineRe.FindStringSubmatch(strings.TrimSpace(line))
	if match == nil {
		return exportBlock{}, false
	}
	var payload map[string]any
	if err := json.Unmarshal([]byte(match[2]), &payload); err != nil {
		return exportBlock{}, false
	}
	kind := map[string]string{
		"chat": "chat", "dokumen": "document", "document": "document",
		"sistem": "system", "system": "system",
		"catatan": "note", "note": "note", "status": "status",
	}[match[1]]
	block := exportBlock{Kind: kind}
	// Penampilan pilihan penulis (allowlist, cermin textBoxStyle.ts).
	if c := payloadString(payload, "c", "color"); exportPalettes[c].Accent != "" {
		block.Color = c
	}
	if tc := payloadString(payload, "tc", "textColor"); exportPalettes[tc].Accent != "" {
		block.TextColor = tc
	}
	switch v := payloadString(payload, "m", "model", "variant"); v {
	case "plain", "lined", "card", "dark":
		block.Variant = v
	}
	switch a := payloadString(payload, "a"); a {
	case "l", "left":
		block.Align = "left"
	case "c", "center":
		block.Align = "center"
	case "r", "right":
		block.Align = "right"
	case "j", "justify":
		block.Align = "justify"
	}
	clean := func(s string) string { return cleanExportInline(s, bibleNames, markdown) }

	switch kind {
	case "status":
		rawStats, ok := payload["s"].([]any)
		if !ok {
			rawStats, ok = payload["stats"].([]any)
		}
		if !ok {
			return exportBlock{}, false
		}
		if len(rawStats) > 30 {
			rawStats = rawStats[:30]
		}
		for _, raw := range rawStats {
			stat, ok := raw.(map[string]any)
			if !ok {
				continue
			}
			label := payloadString(stat, "k", "label")
			value, ok := payloadNumber(stat, "v", "value")
			if label == "" || !ok {
				continue
			}
			row := exportStat{Label: clean(label), Display: formatExportNumber(value)}
			if max, ok := payloadNumber(stat, "m", "max"); ok && max > 0 {
				row.Display += "/" + formatExportNumber(max)
				row.Percent = value / max * 100
				row.HasBar = true
			}
			block.Stats = append(block.Stats, row)
		}
		block.Name = clean(payloadString(payload, "n", "name"))
		block.Subtitle = clean(payloadString(payload, "t", "title"))
		if level, ok := payloadNumber(payload, "lv", "level"); ok {
			if level < 0 {
				level = 0
			}
			if level > 999999 {
				level = 999999
			}
			block.Level = "Lv. " + formatExportNumber(float64(int64(level)))
		}
		if block.Name == "" && len(block.Stats) == 0 {
			return exportBlock{}, false
		}
		return block, true

	case "chat":
		rawBubbles, ok := payload["b"].([]any)
		if !ok {
			return exportBlock{}, false
		}
		for _, raw := range rawBubbles {
			bubble, ok := raw.(map[string]any)
			if !ok {
				continue
			}
			from := clean(payloadString(bubble, "f"))
			text := clean(payloadString(bubble, "t"))
			if from == "" && text == "" {
				continue
			}
			side := "left"
			switch payloadString(bubble, "s") {
			case "r", "right":
				side = "right"
			case "c", "center":
				side = "center"
			}
			block.Bubbles = append(block.Bubbles,
				exportBubble{From: from, Side: side, Text: text})
		}
		if len(block.Bubbles) == 0 {
			return exportBlock{}, false
		}
		return block, true

	default:
		block.Title = clean(payloadString(payload, "t"))
		if rawLines, ok := payload["l"].([]any); ok {
			for _, raw := range rawLines {
				if text, ok := raw.(string); ok && strings.TrimSpace(text) != "" {
					block.Lines = append(block.Lines, clean(text))
				}
			}
		}
		if block.Title == "" && len(block.Lines) == 0 {
			return exportBlock{}, false
		}
		return block, true
	}
}

// parseExportBlocks parses a stored chapter body into structured
// export blocks. Consecutive prose lines join into one paragraph;
// boxes, headings, quotes, and dividers always stand alone.
func parseExportBlocks(body string, bibleNames map[string]string, markdown bool) []exportBlock {
	var blocks []exportBlock
	var para []string
	paraAlign := ""
	flush := func() {
		if len(para) > 0 {
			text := cleanExportInline(strings.Join(para, " "), bibleNames, markdown)
			if text != "" {
				blocks = append(blocks, exportBlock{
					Kind: "paragraph", Text: text, Align: paraAlign})
			}
			para = nil
			paraAlign = ""
		}
	}
	for _, rawLine := range strings.Split(strings.ReplaceAll(body, "\r\n", "\n"), "\n") {
		line := strings.TrimSpace(rawLine)
		if line == "" {
			flush()
			continue
		}
		if isTextBoxLine(line) {
			flush()
			if box, ok := parseExportBox(line, bibleNames, markdown); ok {
				blocks = append(blocks, box)
			} else if plain, ok := textBoxPlainText(line); ok && strings.TrimSpace(plain) != "" {
				blocks = append(blocks, exportBlock{Kind: "paragraph",
					Text: cleanExportInline(plain, bibleNames, markdown)})
			}
			continue
		}
		align := ""
		if m := alignMarkRe.FindStringSubmatch(line); m != nil {
			align = m[1]
			line = strings.TrimSpace(alignMarkRe.ReplaceAllString(line, ""))
		} else if centerMarkRe.MatchString(line) {
			align = "center"
			line = strings.TrimSpace(centerMarkRe.ReplaceAllString(line, ""))
		}
		switch {
		case chapterImageLineRe.MatchString(line):
			// Blok gambar bab host media kita. Gambar markdown
			// host lain tidak jadi blok image (tetap paragraf
			// keterangan seperti sebelumnya): export tidak
			// hotlink/fetch host bebas.
			flush()
			m := chapterImageLineRe.FindStringSubmatch(line)
			blocks = append(blocks, exportBlock{Kind: "image", Align: align,
				Text:          cleanExportInline(m[1], bibleNames, markdown),
				ImageURL:      m[2],
				ImageTitle:    m[3],
				ImageWidthPct: chapterImageWidthPct(m[3])})
		case line == "***" || line == "---" || line == "___" || line == "❦":
			flush()
			blocks = append(blocks, exportBlock{Kind: "divider"})
		case mdHeadingRe.MatchString(line):
			flush()
			text := mdHeadingRe.FindStringSubmatch(line)[1]
			blocks = append(blocks, exportBlock{Kind: "heading", Align: align,
				Text: cleanExportInline(text, bibleNames, markdown)})
		case mdQuoteRe.MatchString(line):
			flush()
			text := mdQuoteRe.FindStringSubmatch(line)[1]
			blocks = append(blocks, exportBlock{Kind: "quote", Align: align,
				Text: cleanExportInline(text, bibleNames, markdown)})
		default:
			if align != "" && len(para) > 0 {
				flush()
			}
			if align != "" {
				paraAlign = align
			}
			para = append(para, line)
		}
	}
	flush()
	return blocks
}

// renderExportBoxPlain renders a box for TXT (berbingkai) / MD
// (blockquote) so it stays a visible card, never merged prose.
func renderExportBoxPlain(b exportBlock, markdown bool) string {
	var lines []string
	switch b.Kind {
	case "status":
		head := b.Name
		if head == "" {
			head = boxLabel("status")
		}
		if b.Level != "" {
			head += "  " + b.Level
		}
		if markdown {
			head = "**" + head + "**"
		}
		lines = append(lines, head)
		if b.Subtitle != "" {
			lines = append(lines, b.Subtitle)
		}
		labelW := 0
		for _, st := range b.Stats {
			if w := utf8.RuneCountInString(st.Label); w > labelW {
				labelW = w
			}
		}
		for _, st := range b.Stats {
			label := st.Label + strings.Repeat(" ", labelW-utf8.RuneCountInString(st.Label))
			if st.HasBar {
				filled := int(st.Percent/10 + 0.5)
				if filled < 0 {
					filled = 0
				}
				if filled > 10 {
					filled = 10
				}
				bar := strings.Repeat("█", filled) + strings.Repeat("░", 10-filled)
				lines = append(lines, fmt.Sprintf("%s  %s  %s", label, bar, st.Display))
			} else {
				lines = append(lines, fmt.Sprintf("%s  %s", label, st.Display))
			}
		}
	case "chat":
		for _, bubble := range b.Bubbles {
			text := bubble.Text
			if bubble.From != "" {
				if markdown {
					text = "**" + bubble.From + ":** " + text
				} else {
					text = bubble.From + ": " + text
				}
			}
			if bubble.Side == "right" && !markdown {
				text = "    " + text
			}
			lines = append(lines, text)
		}
	default:
		title := strings.TrimSpace(b.Title)
		if title == "" {
			title = boxLabel(b.Kind)
		}
		if markdown {
			title = "**" + title + "**"
		}
		lines = append(lines, title)
		lines = append(lines, b.Lines...)
	}

	if markdown {
		for i, line := range lines {
			lines[i] = "> " + line
		}
		return strings.Join(lines, "\n")
	}
	// TXT: bingkai selebar isi terpanjang (maks 72), baris panjang
	// dilipat di dalam bingkai.
	const maxInner = 68
	var wrapped []string
	for _, line := range lines {
		wrapped = append(wrapped, wrapPlainLine(line, maxInner)...)
	}
	width := 0
	for _, line := range wrapped {
		if w := utf8.RuneCountInString(line); w > width {
			width = w
		}
	}
	var s strings.Builder
	s.WriteString("┌" + strings.Repeat("─", width+2) + "┐\n")
	for _, line := range wrapped {
		s.WriteString("│ " + line +
			strings.Repeat(" ", width-utf8.RuneCountInString(line)) + " │\n")
	}
	s.WriteString("└" + strings.Repeat("─", width+2) + "┘")
	return s.String()
}

// wrapPlainLine wraps text to maxRunes on word boundaries,
// preserving leading indent of the first line.
func wrapPlainLine(s string, maxRunes int) []string {
	if utf8.RuneCountInString(s) <= maxRunes {
		return []string{s}
	}
	indent := s[:len(s)-len(strings.TrimLeft(s, " "))]
	words := strings.Fields(s)
	if len(words) == 0 {
		return []string{""}
	}
	var lines []string
	cur := indent
	for _, word := range words {
		if strings.TrimSpace(cur) == "" {
			cur += word
		} else if utf8.RuneCountInString(cur)+1+utf8.RuneCountInString(word) <= maxRunes {
			cur += " " + word
		} else {
			lines = append(lines, cur)
			cur = word
		}
	}
	lines = append(lines, cur)
	return lines
}

// plainChapterBody renders a stored body for TXT/MD export:
// blocks separated by blank lines, boxes as framed cards.
func plainChapterBody(body string, bibleNames map[string]string, markdown bool) string {
	blocks := parseExportBlocks(body, bibleNames, markdown)
	parts := make([]string, 0, len(blocks))
	for _, b := range blocks {
		switch {
		case b.isBox():
			parts = append(parts, renderExportBoxPlain(b, markdown))
		case b.Kind == "heading":
			if markdown {
				parts = append(parts, "### "+b.Text)
			} else {
				parts = append(parts, strings.ToUpper(b.Text))
			}
		case b.Kind == "quote":
			if markdown {
				parts = append(parts, "> "+b.Text)
			} else {
				parts = append(parts, "    "+b.Text)
			}
		case b.Kind == "divider":
			parts = append(parts, "* * *")
		case b.Kind == "image":
			if markdown {
				mdImage := "![" + b.Text + "](" + b.ImageURL
				if b.ImageTitle != "" {
					mdImage += ` "` + b.ImageTitle + `"`
				}
				parts = append(parts, mdImage+")")
			} else {
				parts = append(parts, exportImagePlaceholder(b))
			}
		default:
			parts = append(parts, b.Text)
		}
	}
	return strings.Join(parts, "\n\n")
}

// exportChapterHeading builds a clean chapter heading: placeholder
// titles ("Tanpa Judul", "Judul bab…") collapse to just "Bab 1",
// drafts are marked in Indonesian.
func exportChapterHeading(label string, number int, title string, published bool) string {
	label = strings.TrimSpace(label)
	if label == "" {
		label = "Bab"
	}
	title = strings.Join(strings.Fields(title), " ")
	switch strings.ToLower(strings.Trim(title, ".… ")) {
	case "", "tanpa judul", "untitled", "judul bab", "judul":
		title = ""
	}
	heading := fmt.Sprintf("%s %d", label, number)
	if title != "" {
		heading += " — " + title
	}
	if !published {
		heading += " (Draf)"
	}
	return heading
}

// exportManuscript: GET /author/novels/{slug}/export?format=
// pdf|docx|txt|md|epub (default txt; "doc" alias lama = docx).
// Studio Sastra pribadi:
// export file adalah cara membagikan karya, bukan publish.
// All chapters in display order, drafts included and marked
// "(Draf)"; a legacy pending edit exports its newest text.
// Kotak teks diekspor sebagai kartu bergaya di semua format.
func (s *server) exportManuscript(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	slug := chi.URLParam(r, "slug")
	novelID, title, authorName, ok := s.authorNovelOnly(w, r, u, slug)
	if !ok {
		return
	}
	format := strings.ToLower(strings.TrimSpace(
		strings.TrimPrefix(r.URL.Query().Get("format"), ".")))
	switch format {
	case "", "txt", "text", "plain":
		format = "txt"
	case "md", "markdown":
		format = "md"
	case "pdf", "epub":
		// dibangun di manuscript_export.go (stdlib saja)
	case "doc", "docx":
		format = "docx"
	default:
		writeError(w, http.StatusBadRequest, "invalid_format")
		return
	}
	markdown := format == "md"

	bibleNames := map[string]string{}
	nameRows, err := s.pool.Query(r.Context(),
		`SELECT id::text, name FROM bible_entries WHERE novel_id = $1`, novelID)
	if err != nil {
		s.serverError(w, err)
		return
	}
	for nameRows.Next() {
		var id, name string
		if err := nameRows.Scan(&id, &name); err != nil {
			nameRows.Close()
			s.serverError(w, err)
			return
		}
		bibleNames[id] = name
	}
	nameRows.Close()
	if err := nameRows.Err(); err != nil {
		s.serverError(w, err)
		return
	}

	rows, err := s.pool.Query(r.Context(),
		`SELECT c.number, c.chapter_label,
		        COALESCE(p.title, c.title), COALESCE(p.body, c.body),
		        c.is_published
		   FROM chapters c
		   LEFT JOIN chapter_pending_edits p ON p.chapter_id = c.id
		  WHERE c.novel_id = $1
		  ORDER BY c.sort_order ASC, c.number ASC`, novelID)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer rows.Close()
	type exportChapter struct {
		number    int
		label     string
		title     string
		body      string
		published bool
	}
	var chapters []exportChapter
	for rows.Next() {
		var c exportChapter
		if err := rows.Scan(&c.number, &c.label, &c.title, &c.body,
			&c.published); err != nil {
			s.serverError(w, err)
			return
		}
		chapters = append(chapters, c)
	}
	if err := rows.Err(); err != nil {
		s.serverError(w, err)
		return
	}

	if format == "pdf" || format == "docx" || format == "epub" {
		data := make([]exportChapterData, 0, len(chapters))
		for _, c := range chapters {
			data = append(data, exportChapterData{
				Heading: exportChapterHeading(c.label, c.number, c.title, c.published),
				Blocks:  parseExportBlocks(c.body, bibleNames, false),
			})
		}
		if format == "pdf" || format == "docx" {
			// Sematkan gambar bab (fetch hanya host media
			// kita, terbatas; gagal = placeholder teks).
			s.attachExportChapterImages(r.Context(), data)
		}
		var payload []byte
		contentType := ""
		switch format {
		case "pdf":
			payload = buildManuscriptPDF(title, authorName, data)
			contentType = "application/pdf"
		case "docx":
			var err error
			payload, err = buildManuscriptDOCX(title, authorName, data)
			if err != nil {
				s.serverError(w, err)
				return
			}
			contentType = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
		case "epub":
			var err error
			payload, err = buildManuscriptEPUB(title, authorName, novelID, data)
			if err != nil {
				s.serverError(w, err)
				return
			}
			contentType = "application/epub+zip"
		}
		w.Header().Set("Content-Type", contentType)
		w.Header().Set("Content-Disposition",
			fmt.Sprintf(`attachment; filename="%s.%s"`, slug, format))
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("Content-Length", strconv.Itoa(len(payload)))
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write(payload)
		return
	}

	if strings.TrimSpace(title) == "" {
		title = "Tanpa Judul"
	}
	var b strings.Builder
	if markdown {
		fmt.Fprintf(&b, "# %s\n", title)
		if strings.TrimSpace(authorName) != "" {
			fmt.Fprintf(&b, "\noleh %s\n", authorName)
		}
	} else {
		fmt.Fprintf(&b, "%s\n%s\n", strings.ToUpper(title),
			strings.Repeat("=", utf8.RuneCountInString(title)))
		if strings.TrimSpace(authorName) != "" {
			fmt.Fprintf(&b, "oleh %s\n", authorName)
		}
	}
	for _, c := range chapters {
		heading := exportChapterHeading(c.label, c.number, c.title, c.published)
		if markdown {
			fmt.Fprintf(&b, "\n## %s\n\n", heading)
		} else {
			fmt.Fprintf(&b, "\n%s\n%s\n\n", heading,
				strings.Repeat("-", utf8.RuneCountInString(heading)))
		}
		body := plainChapterBody(c.body, bibleNames, markdown)
		if body == "" {
			body = "(bab kosong)"
		}
		b.WriteString(body)
		b.WriteString("\n")
	}

	contentType := "text/plain; charset=utf-8"
	if markdown {
		contentType = "text/markdown; charset=utf-8"
	}
	w.Header().Set("Content-Type", contentType)
	w.Header().Set("Content-Disposition",
		fmt.Sprintf(`attachment; filename="%s.%s"`, slug, format))
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("Content-Length", strconv.Itoa(b.Len()))
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write([]byte(b.String()))
}

// --- Find & replace ---------------------------------------------------------

// findReplaceBody counts/replaces exact (case-sensitive) occurrences
// of find in a chapter body, skipping bible tokens and text-box
// lines entirely: a match that would touch those segments is not
// counted and never rewritten, so tokens/payloads cannot corrupt.
func findReplaceBody(body, find, replace string) (string, int) {
	lines := strings.Split(body, "\n")
	total := 0
	for i, line := range lines {
		if isTextBoxLine(line) {
			continue
		}
		var out strings.Builder
		last := 0
		for _, loc := range bibleTokenAnyRe.FindAllStringIndex(line, -1) {
			seg := line[last:loc[0]]
			total += strings.Count(seg, find)
			out.WriteString(strings.ReplaceAll(seg, find, replace))
			out.WriteString(line[loc[0]:loc[1]]) // token untouched
			last = loc[1]
		}
		seg := line[last:]
		total += strings.Count(seg, find)
		out.WriteString(strings.ReplaceAll(seg, find, replace))
		lines[i] = out.String()
	}
	return strings.Join(lines, "\n"), total
}

type findReplaceBodyReq struct {
	Find    string `json:"find"`
	Replace string `json:"replace"`
	DryRun  bool   `json:"dry_run"`
	// The chapter currently open in the editor, whose latest text
	// may not be autosaved yet. When present the sweep runs over
	// THIS text for that chapter (instead of the stale DB row, or
	// in addition when it is a brand-new unsaved chapter), so
	// find & replace never misses — or clobbers — the open page.
	// The replaced current body is returned for the editor to
	// adopt; a brand-new chapter is NOT created by the sweep.
	CurrentChapterNumber *int    `json:"current_chapter_number"`
	CurrentTitle         *string `json:"current_title"`
	CurrentBody          *string `json:"current_body"`
}

// findReplace: POST /author/novels/{slug}/find-replace. dry_run only
// counts; a real run rewrites every affected chapter in one
// transaction, snapshotting each chapter's pre-image first (source
// 'autosave') so the sweep is undoable via version restore.
func (s *server) findReplace(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	novelID, _, _, ok := s.authorNovelOnly(w, r, u, chi.URLParam(r, "slug"))
	if !ok {
		return
	}
	var body findReplaceBodyReq
	// 512KB like chapter saves: current_body alone may be 200k
	// runes, so the old 8KB cap made find & replace fail on any
	// real open chapter.
	if !decodeStrict(w, r, &body, 512*1024, false) {
		return
	}
	if body.Find == "" || utf8.RuneCountInString(body.Find) > 500 ||
		utf8.RuneCountInString(body.Replace) > 500 ||
		(body.CurrentBody != nil &&
			utf8.RuneCountInString(*body.CurrentBody) > 200000) ||
		(body.CurrentChapterNumber != nil &&
			(*body.CurrentChapterNumber < 1 ||
				*body.CurrentChapterNumber > 100000)) {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}

	tx, err := s.pool.Begin(r.Context())
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer tx.Rollback(r.Context())
	// Lock the novel's chapters so a concurrent autosave cannot be
	// silently overwritten by the sweep (and vice versa).
	rows, err := tx.Query(r.Context(),
		`SELECT id::text, number, title, body, is_published,
		        EXISTS (SELECT 1 FROM chapter_unlocks cu
		                 WHERE cu.chapter_id = chapters.id)
		   FROM chapters
		  WHERE novel_id = $1 ORDER BY sort_order ASC, number ASC
		  FOR UPDATE`, novelID)
	if err != nil {
		s.serverError(w, err)
		return
	}
	type frChapter struct {
		id, title, body    string
		number             int
		published, unlocks bool
	}
	var chapters []frChapter
	for rows.Next() {
		var c frChapter
		if err := rows.Scan(&c.id, &c.number, &c.title, &c.body,
			&c.published, &c.unlocks); err != nil {
			rows.Close()
			s.serverError(w, err)
			return
		}
		chapters = append(chapters, c)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		s.serverError(w, err)
		return
	}

	// Overlay the open chapter's unsaved text (see request type).
	currentIsNew := false
	if body.CurrentBody != nil && body.CurrentChapterNumber != nil {
		found := false
		for i := range chapters {
			if chapters[i].number == *body.CurrentChapterNumber {
				chapters[i].body = sanitizeChapterBody(*body.CurrentBody)
				if body.CurrentTitle != nil {
					chapters[i].title = stripChapterTitlePrefix(*body.CurrentTitle)
				}
				found = true
				break
			}
		}
		if !found {
			currentIsNew = true
			title := ""
			if body.CurrentTitle != nil {
				title = stripChapterTitlePrefix(*body.CurrentTitle)
			}
			chapters = append(chapters, frChapter{
				id: "", number: *body.CurrentChapterNumber,
				title: title, body: sanitizeChapterBody(*body.CurrentBody),
			})
		}
	}

	type frHit struct {
		ID     string `json:"id"`
		Number int    `json:"number"`
		Title  string `json:"title"`
		Count  int    `json:"count"`
	}
	hits := []frHit{}
	total := 0
	written := 0
	var currentReplaced *string
	currentMatches := 0
	for _, c := range chapters {
		newBody, count := findReplaceBody(c.body, body.Find, body.Replace)
		if count == 0 {
			continue
		}
		hits = append(hits, frHit{ID: c.id, Number: c.number,
			Title: c.title, Count: count})
		total += count
		if body.CurrentChapterNumber != nil &&
			c.number == *body.CurrentChapterNumber {
			replaced := sanitizeChapterBody(newBody)
			currentReplaced = &replaced
			currentMatches = count
		}
		if body.DryRun || c.id == "" {
			// Dry run never writes; a brand-new open chapter has no
			// row yet — the editor adopts current_body_replaced
			// and its next autosave creates the draft.
			continue
		}
		// The replacement text is author input like any save: strip
		// raw HTML it may have introduced.
		newBody = sanitizeChapterBody(newBody)
		if utf8.RuneCountInString(newBody) > 200000 {
			writeError(w, http.StatusBadRequest, "invalid_body")
			return
		}
		if !chapterImagesWithinLimit(newBody) {
			writeError(w, http.StatusBadRequest, "too_many_chapter_images")
			return
		}
		// The sweep must not empty a live chapter — least of all
		// one readers paid to unlock (chapter_has_unlocks; the
		// shared chapterBodyEmptied also catches shrink-to-stub).
		if c.published && chapterBodyEmptied(c.body, newBody) {
			if c.unlocks {
				writeError(w, http.StatusConflict, "chapter_has_unlocks")
				return
			}
			if strings.TrimSpace(newBody) == "" {
				writeError(w, http.StatusBadRequest, "body_required")
				return
			}
		}
		// Published chapters (live or scheduled) keep the word
		// floor through the sweep; the whole sweep rolls back.
		// Draft chapters in the same sweep may stay short.
		if words, min, ok := s.publishedChapterEditWordsOK(c.published, c.body, newBody); !ok {
			writeChapterTooShort(w, words, min)
			return
		}
		if err := snapshotChapterVersion(r.Context(), tx, c.id,
			c.title, c.body, "autosave", u.ID); err != nil {
			s.serverError(w, err)
			return
		}
		if _, err := tx.Exec(r.Context(),
			`UPDATE chapters SET body = $2, word_count = $3, updated_at = now()
			  WHERE id = $1`,
			c.id, newBody, countChapterWords(newBody)); err != nil {
			s.serverError(w, err)
			return
		}
		written++
	}
	if written > 0 {
		// Sweep yang benar-benar menulis = edit bab: aktivitas
		// terakhir naik (dry-run tidak), dan mengosongkan bab
		// terbit terakhir ikut meng-unpublish novelnya.
		if err := touchNovelTx(r.Context(), tx, novelID); err != nil {
			s.serverError(w, err)
			return
		}
		if err := akspenUnpublishIfNoVisibleChaptersTx(r.Context(), tx, novelID); err != nil {
			s.serverError(w, err)
			return
		}
	}
	if err := tx.Commit(r.Context()); err != nil {
		s.serverError(w, err)
		return
	}
	resp := map[string]any{
		"dry_run":           body.DryRun,
		"total_occurrences": total,
		"chapters_affected": len(hits),
		"chapters_scanned":  len(chapters),
		"chapters":          hits,
	}
	if body.CurrentBody != nil && body.CurrentChapterNumber != nil {
		resp["current_chapter_number"] = *body.CurrentChapterNumber
		resp["current_matches"] = currentMatches
		resp["current_is_new"] = currentIsNew
		if currentReplaced != nil {
			resp["current_body_replaced"] = *currentReplaced
		} else {
			// No matches in the open page: echo it back unchanged
			// so the editor can adopt unconditionally.
			resp["current_body_replaced"] = sanitizeChapterBody(*body.CurrentBody)
		}
	}
	writeJSON(w, http.StatusOK, resp)
}

// --- Chapter reorder & bulk actions -----------------------------------------

// validateChapterIDs checks a client id list: 1..1000 entries, all
// UUIDs, no duplicates. Membership in the novel is checked by the
// caller against locked rows.
func validateChapterIDs(ids []string) bool {
	if len(ids) < 1 || len(ids) > 1000 {
		return false
	}
	seen := map[string]bool{}
	for _, id := range ids {
		if !uuidRe.MatchString(id) || seen[id] {
			return false
		}
		seen[id] = true
	}
	return true
}

type reorderChaptersBody struct {
	IDs []string `json:"ids"`
}

// reorderChapters: POST /author/novels/{slug}/chapters/reorder.
// The listed chapters take the front in the given order; any
// unlisted chapters follow in their current order, so a full-list
// reorder (the normal drag-and-drop case) and a partial one both
// end with a dense 1..N sort_order. Chapter numbers never change.
func (s *server) reorderChapters(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	novelID, _, _, ok := s.authorNovelOnly(w, r, u, chi.URLParam(r, "slug"))
	if !ok {
		return
	}
	var body reorderChaptersBody
	if !decodeStrict(w, r, &body, 65536, false) {
		return
	}
	if !validateChapterIDs(body.IDs) {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}
	tx, err := s.pool.Begin(r.Context())
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer tx.Rollback(r.Context())
	rows, err := tx.Query(r.Context(),
		`SELECT id::text FROM chapters WHERE novel_id = $1
		  ORDER BY sort_order ASC, number ASC FOR UPDATE`, novelID)
	if err != nil {
		s.serverError(w, err)
		return
	}
	var current []string
	for rows.Next() {
		var id string
		if err := rows.Scan(&id); err != nil {
			rows.Close()
			s.serverError(w, err)
			return
		}
		current = append(current, id)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		s.serverError(w, err)
		return
	}
	owned := map[string]bool{}
	for _, id := range current {
		owned[id] = true
	}
	listed := map[string]bool{}
	for _, id := range body.IDs {
		if !owned[id] {
			writeError(w, http.StatusBadRequest, "invalid_body")
			return
		}
		listed[id] = true
	}
	ordered := append([]string{}, body.IDs...)
	for _, id := range current {
		if !listed[id] {
			ordered = append(ordered, id)
		}
	}
	for i, id := range ordered {
		if _, err := tx.Exec(r.Context(),
			`UPDATE chapters SET sort_order = $2 WHERE id = $1`,
			id, i+1); err != nil {
			s.serverError(w, err)
			return
		}
	}
	if err := touchNovelTx(r.Context(), tx, novelID); err != nil {
		s.serverError(w, err)
		return
	}
	if err := tx.Commit(r.Context()); err != nil {
		s.serverError(w, err)
		return
	}
	s.writeAuthorChapterList(w, r, novelID)
}

// writeAuthorChapterList responds with the studio chapter list shape
// ({"chapters": [...]}) in display order.
func (s *server) writeAuthorChapterList(w http.ResponseWriter, r *http.Request, novelID string) {
	rows, err := s.pool.Query(r.Context(),
		`SELECT `+chapterMetaCols+` FROM chapters
		  WHERE novel_id = $1 ORDER BY sort_order ASC, number ASC`, novelID)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer rows.Close()
	chapters := []chapterMeta{}
	for rows.Next() {
		c, err := scanChapterMeta(rows)
		if err != nil {
			s.serverError(w, err)
			return
		}
		chapters = append(chapters, c)
	}
	if err := rows.Err(); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"chapters": chapters})
}

type bulkChaptersBody struct {
	IDs         []string   `json:"ids"`
	Action      string     `json:"action"`
	ScheduledAt *time.Time `json:"scheduled_at"`
}

// bulkChapters: POST /author/novels/{slug}/chapters/bulk with
// action publish | draft | schedule. All-or-nothing: every id must
// belong to the novel, publish/schedule respect the fanfic-license
// gate and the locked-price rule, and schedule requires a future
// scheduled_at (rejected for the other actions). Chapters that
// transition to published/scheduled get a 'publish' version snapshot.
func (s *server) bulkChapters(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	novelID, _, _, ok := s.authorNovelOnly(w, r, u, chi.URLParam(r, "slug"))
	if !ok {
		return
	}
	var body bulkChaptersBody
	if !decodeStrict(w, r, &body, 65536, false) {
		return
	}
	body.Action = strings.ToLower(strings.TrimSpace(body.Action))
	// Studio Nulis pribadi: bulk publish/schedule ditolak;
	// hanya "draft" (jadikan draf pribadi) yang boleh.
	if body.Action == "publish" || body.Action == "schedule" {
		rejectPrivatePublish(w)
		return
	}
	if !validateChapterIDs(body.IDs) {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}
	switch body.Action {
	case "publish", "draft":
		if body.ScheduledAt != nil {
			writeError(w, http.StatusBadRequest, "invalid_body")
			return
		}
	case "schedule":
		if body.ScheduledAt == nil || !body.ScheduledAt.After(time.Now()) {
			writeError(w, http.StatusBadRequest, "invalid_body")
			return
		}
		if body.ScheduledAt.After(time.Now().Add(maxScheduleAhead)) {
			writeError(w, http.StatusBadRequest, "invalid_schedule")
			return
		}
	default:
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}
	tx, err := s.pool.Begin(r.Context())
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer tx.Rollback(r.Context())
	if body.Action != "draft" {
		var novelTakedown bool
		if err := tx.QueryRow(r.Context(),
			`SELECT takedown_at IS NOT NULL FROM novels WHERE id = $1`,
			novelID).Scan(&novelTakedown); err != nil {
			s.serverError(w, err)
			return
		}
		if novelTakedown {
			writeError(w, http.StatusForbidden, "novel_taken_down")
			return
		}
	}
	// Atomic fanfic publish gate inside the tx (license accepted +
	// original at 20 published chapters), under the novel row lock.
	if body.Action != "draft" {
		gate, err := fanficPublishGateTx(r.Context(), tx, novelID)
		if err != nil {
			s.serverError(w, err)
			return
		}
		if gate != fanficGateOK {
			writeFanficGateError(w, gate)
			return
		}
	}
	rows, err := tx.Query(r.Context(),
		`SELECT id::text, title, body, is_published, is_locked, unlock_cost_coins,
		        scheduled_at, is_quarantined,
		        moderation_hidden_at IS NOT NULL,
		        EXISTS (SELECT 1 FROM chapter_unlocks cu
		                 WHERE cu.chapter_id = chapters.id)
		   FROM chapters WHERE novel_id = $1 AND id = ANY($2::uuid[])
		  FOR UPDATE`, novelID, body.IDs)
	if err != nil {
		s.serverError(w, err)
		return
	}
	type bulkRow struct {
		id, title, body      string
		published, locked    bool
		cost                 int
		scheduledAt          *time.Time
		quarantined, unlocks bool
		moderationHidden     bool
	}
	var targets []bulkRow
	for rows.Next() {
		var t bulkRow
		if err := rows.Scan(&t.id, &t.title, &t.body, &t.published,
			&t.locked, &t.cost, &t.scheduledAt, &t.quarantined,
			&t.moderationHidden, &t.unlocks); err != nil {
			rows.Close()
			s.serverError(w, err)
			return
		}
		targets = append(targets, t)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		s.serverError(w, err)
		return
	}
	if len(targets) != len(body.IDs) {
		// Some id is not a chapter of this novel: reject the batch.
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}
	// Purchased/quarantine guards (all-or-nothing like the rest):
	// a chapter readers paid for cannot be bulk-unpublished or
	// bulk-scheduled back into the future (chapter_has_unlocks);
	// a quarantined translation draft cannot be bulk-published or
	// scheduled (only milestone acceptance publishes it).
	now := time.Now()
	for _, t := range targets {
		live := t.published &&
			(t.scheduledAt == nil || !t.scheduledAt.After(now))
		if t.unlocks && live && body.Action != "publish" {
			writeError(w, http.StatusConflict, "chapter_has_unlocks")
			return
		}
		if t.quarantined && body.Action != "draft" {
			writeError(w, http.StatusConflict, "chapter_quarantined")
			return
		}
		// A moderation-taken-down chapter stays down until staff
		// restore it; bulk publish/schedule must not resurrect it.
		if t.moderationHidden && body.Action != "draft" {
			writeError(w, http.StatusForbidden, "chapter_taken_down")
			return
		}
	}
	if body.Action != "draft" {
		for _, t := range targets {
			if strings.TrimSpace(t.title) == "" {
				writeError(w, http.StatusBadRequest, "title_required")
				return
			}
			if strings.TrimSpace(t.body) == "" {
				writeError(w, http.StatusBadRequest, "body_required")
				return
			}
			// Publish/schedule word floor (700 words). Bulk
			// publish of an already-live chapter is a no-op for
			// its body/state, so a legacy short live chapter is
			// not pulled back by it; bulk schedule moves even a
			// live chapter into a future go-live, so it is gated
			// like any other schedule.
			live := t.published &&
				(t.scheduledAt == nil || !t.scheduledAt.After(now))
			if !live || body.Action == "schedule" {
				if words, ok := chapterPublishWordsOK(t.body,
					s.minChapterPublishWords()); !ok {
					writeChapterTooShort(w, words,
						s.minChapterPublishWords())
					return
				}
			}
			// AKSPEN: harga warisan tidak memblokir terbit;
			// UPDATE di bawah menormalkan kunci+harga ke 0.
		}
	}

	var update string
	var args []any
	switch body.Action {
	case "publish":
		// Go live now: published_at is now unless the chapter was
		// already live (keep its original go-live moment).
		update = `UPDATE chapters
		     SET is_published = true,
		         is_locked = false, unlock_cost_coins = 0,
		         published_at = CASE
		           WHEN is_published
		                AND (scheduled_at IS NULL OR scheduled_at <= now())
		                AND published_at IS NOT NULL
		                AND published_at <= now()
		           THEN published_at ELSE now() END,
		         scheduled_at = NULL, updated_at = now()
		   WHERE novel_id = $1 AND id = ANY($2::uuid[])`
		args = []any{novelID, body.IDs}
	case "draft":
		update = `UPDATE chapters
		     SET is_published = false, published_at = NULL,
		         scheduled_at = NULL, updated_at = now()
		   WHERE novel_id = $1 AND id = ANY($2::uuid[])`
		args = []any{novelID, body.IDs}
	case "schedule":
		// published_at = go-live moment = scheduled_at.
		update = `UPDATE chapters
		     SET is_published = true,
		         is_locked = false, unlock_cost_coins = 0,
		         published_at = $3,
		         scheduled_at = $3, updated_at = now()
		   WHERE novel_id = $1 AND id = ANY($2::uuid[])`
		args = []any{novelID, body.IDs, *body.ScheduledAt}
	}
	if _, err := tx.Exec(r.Context(), update, args...); err != nil {
		s.serverError(w, err)
		return
	}
	// Bulk bab (termasuk jadikan draf) = aktivitas terakhir karya.
	if _, err := tx.Exec(r.Context(),
		`UPDATE novels SET is_public = false, updated_at = now()
		  WHERE id = $1`, novelID); err != nil {
		s.serverError(w, err)
		return
	}
	if body.Action != "draft" {
		for _, t := range targets {
			if t.published {
				continue
			}
			if err := snapshotChapterVersion(r.Context(), tx, t.id,
				t.title, t.body, "publish", u.ID); err != nil {
				s.serverError(w, err)
				return
			}
		}
		if _, err := tx.Exec(r.Context(),
			`UPDATE novels SET is_public = true, updated_at = now() WHERE id = $1 AND takedown_at IS NULL`,
			novelID); err != nil {
			s.serverError(w, err)
			return
		}
	}
	if err := tx.Commit(r.Context()); err != nil {
		s.serverError(w, err)
		return
	}
	if body.Action == "publish" {
		// Only chapters that were not already live are a publish
		// event; notifyChapterPublished also dedups per reader.
		for _, t := range targets {
			wasLive := t.published &&
				(t.scheduledAt == nil || !t.scheduledAt.After(now))
			if !wasLive {
				s.notifyChapterPublished(r.Context(), t.id, u.ID, u.DisplayName)
			}
		}
	}
	s.writeAuthorChapterList(w, r, novelID)
}

// --- Writing stats ------------------------------------------------------------

// streakDays counts consecutive writing days (words > 0) ending
// today, or yesterday when today has no words yet (the streak is
// not broken until a full day is missed). days must be sorted
// newest-first, UTC dates at midnight.
func streakDays(days []time.Time, today time.Time) int {
	if len(days) == 0 {
		return 0
	}
	expected := today
	if !days[0].Equal(today) {
		if !days[0].Equal(today.AddDate(0, 0, -1)) {
			return 0
		}
		expected = days[0]
	}
	streak := 0
	for _, d := range days {
		if !d.Equal(expected) {
			break
		}
		streak++
		expected = expected.AddDate(0, 0, -1)
	}
	return streak
}

// longestStreakDays is the longest run of consecutive writing days
// in a newest-first day list.
func longestStreakDays(days []time.Time) int {
	longest, run := 0, 0
	for i, d := range days {
		if i > 0 && days[i-1].Equal(d.AddDate(0, 0, 1)) {
			run++
		} else {
			run = 1
		}
		if run > longest {
			longest = run
		}
	}
	return longest
}

// authorStats: GET /author/stats — words_today + streak_days from
// writing_days (UTC days), total_words + per-novel totals from the
// manuscripts themselves (chapters.word_count over the author's
// novels, drafts included), so per-novel sums to the total.
func (s *server) authorStats(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	today := time.Now().UTC().Truncate(24 * time.Hour)

	var wordsToday int64
	if err := s.pool.QueryRow(r.Context(),
		`SELECT COALESCE((SELECT words FROM writing_days
		                   WHERE user_id = $1 AND day = $2), 0)`,
		u.ID, today.Format("2006-01-02")).Scan(&wordsToday); err != nil {
		s.serverError(w, err)
		return
	}

	dayRows, err := s.pool.Query(r.Context(),
		`SELECT day FROM writing_days
		  WHERE user_id = $1 AND words > 0 AND day <= $2
		  ORDER BY day DESC LIMIT 400`,
		u.ID, today.Format("2006-01-02"))
	if err != nil {
		s.serverError(w, err)
		return
	}
	var days []time.Time
	for dayRows.Next() {
		var d time.Time
		if err := dayRows.Scan(&d); err != nil {
			dayRows.Close()
			s.serverError(w, err)
			return
		}
		days = append(days, time.Date(d.Year(), d.Month(), d.Day(),
			0, 0, 0, 0, time.UTC))
	}
	dayRows.Close()
	if err := dayRows.Err(); err != nil {
		s.serverError(w, err)
		return
	}

	type novelWords struct {
		Slug       string `json:"slug"`
		Title      string `json:"title"`
		TotalWords int64  `json:"total_words"`
		Chapters   int64  `json:"chapters"`
	}
	novelRows, err := s.pool.Query(r.Context(),
		`SELECT n.slug, n.title,
		        COALESCE(SUM(c.word_count), 0), COUNT(c.id)
		   FROM novels n
		   LEFT JOIN chapters c ON c.novel_id = n.id
		  WHERE n.author_id = $1
		  GROUP BY n.id, n.slug, n.title, n.updated_at
		  ORDER BY n.updated_at DESC`, u.ID)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer novelRows.Close()
	novels := []novelWords{}
	var totalWords int64
	for novelRows.Next() {
		var nw novelWords
		if err := novelRows.Scan(&nw.Slug, &nw.Title, &nw.TotalWords,
			&nw.Chapters); err != nil {
			s.serverError(w, err)
			return
		}
		totalWords += nw.TotalWords
		novels = append(novels, nw)
	}
	if err := novelRows.Err(); err != nil {
		s.serverError(w, err)
		return
	}

	// Headline counters the Studio dashboard renders. earnings_coins
	// uses the canonical earnings definition (escrow_release +
	// revenue_share + retainer credits) so every Studio surface
	// shows the same number; previously these fields were missing
	// and the UI silently rendered zeros.
	var totalNovels, totalChapters, publishedChapters, draftChapters,
		scheduledChapters, totalReads, earningsCoins int64
	if err := s.pool.QueryRow(r.Context(),
		`SELECT (SELECT COUNT(*) FROM novels WHERE author_id = $1),
		        (SELECT COUNT(*) FROM chapters c JOIN novels n
		           ON n.id = c.novel_id WHERE n.author_id = $1),
		        (SELECT COUNT(*) FROM chapters c JOIN novels n
		           ON n.id = c.novel_id
		          WHERE n.author_id = $1 AND c.is_published
		            AND (c.scheduled_at IS NULL OR c.scheduled_at <= now())),
		        (SELECT COUNT(*) FROM chapters c JOIN novels n
		           ON n.id = c.novel_id
		          WHERE n.author_id = $1 AND NOT c.is_published),
		        (SELECT COUNT(*) FROM chapters c JOIN novels n
		           ON n.id = c.novel_id
		          WHERE n.author_id = $1 AND c.is_published
		            AND c.scheduled_at > now()),
		        (SELECT COALESCE(SUM(reads_count), 0) FROM novels
		          WHERE author_id = $1),
		        (SELECT COALESCE(SUM(amount), 0) FROM coin_ledger
		          WHERE user_id = $1 AND amount > 0 AND kind IN
		            ('escrow_release', 'revenue_share', 'retainer'))`,
		u.ID).Scan(&totalNovels, &totalChapters, &publishedChapters,
		&draftChapters, &scheduledChapters, &totalReads, &earningsCoins); err != nil {
		s.serverError(w, err)
		return
	}
	// Last-30-days writing series for the dashboard chart.
	daily := []map[string]any{}
	dailyRows, err := s.pool.Query(r.Context(),
		`SELECT day, words FROM writing_days
		  WHERE user_id = $1 AND day > $2::date - 30 AND day <= $2::date
		  ORDER BY day ASC`, u.ID, today.Format("2006-01-02"))
	if err != nil {
		s.serverError(w, err)
		return
	}
	for dailyRows.Next() {
		var day time.Time
		var words int64
		if err := dailyRows.Scan(&day, &words); err != nil {
			dailyRows.Close()
			s.serverError(w, err)
			return
		}
		daily = append(daily, map[string]any{
			"date": day.Format("2006-01-02"), "words": words,
		})
	}
	dailyRows.Close()
	if err := dailyRows.Err(); err != nil {
		s.serverError(w, err)
		return
	}

	writeJSON(w, http.StatusOK, map[string]any{"stats": map[string]any{
		"words_today":        wordsToday,
		"streak_days":        streakDays(days, today),
		"current_streak":     streakDays(days, today),
		"longest_streak":     longestStreakDays(days),
		"total_words":        totalWords,
		"total_novels":       totalNovels,
		"total_chapters":     totalChapters,
		"published_chapters": publishedChapters,
		"draft_chapters":     draftChapters,
		"scheduled_chapters": scheduledChapters,
		"total_reads":        totalReads,
		"earnings_coins":     earningsCoins,
		"daily":              daily,
		"novels":             novels,
	}})
}

// --- Author comments inbox ----------------------------------------------------

type inboxComment struct {
	commentJSON
	Replies []commentJSON   `json:"replies"`
	Novel   inboxNovelRef   `json:"novel"`
	Chapter inboxChapterRef `json:"chapter"`
	Unread  bool            `json:"unread"`
	ReadAt  *time.Time      `json:"read_at"`
}

type inboxNovelRef struct {
	// ID is the public URL key (/novel/<id>/chapter/...).
	ID    string `json:"id"`
	Slug  string `json:"slug"`
	Title string `json:"title"`
}

type inboxChapterRef struct {
	ID     string `json:"id"`
	Number int    `json:"number"`
	Title  string `json:"title"`
	Label  string `json:"chapter_label"`
}

// authorComments: GET /author/comments — comments on the author's
// novels (their own replies excluded), newest first, with novel /
// chapter context and unread state. ?unread=1 filters to unread,
// ?limit= caps the page (default 100, max 200).
func (s *server) authorComments(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	q := r.URL.Query()
	unreadOnly := false
	switch q.Get("unread") {
	case "", "0", "false":
	case "1", "true":
		unreadOnly = true
	default:
		writeError(w, http.StatusBadRequest, "invalid_query")
		return
	}
	limit := 100
	if v := q.Get("limit"); v != "" {
		n, err := strconv.Atoi(v)
		if err != nil || n < 1 || n > 200 {
			writeError(w, http.StatusBadRequest, "invalid_query")
			return
		}
		limit = n
	}
	rows, err := s.pool.Query(r.Context(),
		`SELECT c.id::text, c.chapter_id::text, c.parent_id::text, c.paragraph_index,
		        c.body, c.user_id::text, cu.display_name,
		        c.created_at, c.updated_at,
		        n.id::text, n.slug, n.title,
		        ch.number, ch.title, ch.chapter_label,
		        rd.read_at
		   FROM comments c
		   JOIN users cu ON cu.id = c.user_id
		   JOIN chapters ch ON ch.id = c.chapter_id
		   JOIN novels n ON n.id = ch.novel_id
		   LEFT JOIN author_comment_reads rd
		     ON rd.comment_id = c.id AND rd.user_id = $1
		  WHERE n.author_id = $1 AND c.user_id <> $1
		    AND c.hidden_at IS NULL
		    AND (NOT $2 OR rd.read_at IS NULL)
		  ORDER BY c.created_at DESC, c.id DESC
		  LIMIT $3`, u.ID, unreadOnly, limit)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer rows.Close()
	comments := []inboxComment{}
	unreadCount := 0
	for rows.Next() {
		var ic inboxComment
		if err := rows.Scan(&ic.ID, &ic.ChapterID, &ic.ParentID, &ic.ParagraphIndex,
			&ic.Body, &ic.Author.ID, &ic.Author.DisplayName,
			&ic.CreatedAt, &ic.UpdatedAt,
			&ic.Novel.ID, &ic.Novel.Slug, &ic.Novel.Title,
			&ic.Chapter.Number, &ic.Chapter.Title, &ic.Chapter.Label,
			&ic.ReadAt); err != nil {
			s.serverError(w, err)
			return
		}
		ic.Chapter.ID = ic.ChapterID
		ic.Unread = ic.ReadAt == nil
		if ic.Unread {
			unreadCount++
		}
		comments = append(comments, ic)
	}
	if err := rows.Err(); err != nil {
		s.serverError(w, err)
		return
	}
	// unread_count is the GLOBAL unread total (the badge number),
	// not the page tally — with more unread than the page limit
	// the two differ.
	var totalUnread int64
	if err := s.pool.QueryRow(r.Context(),
		`SELECT COUNT(*) FROM comments c
		   JOIN chapters ch ON ch.id = c.chapter_id
		   JOIN novels n ON n.id = ch.novel_id
		   LEFT JOIN author_comment_reads rd
		     ON rd.comment_id = c.id AND rd.user_id = $1
		  WHERE n.author_id = $1 AND c.user_id <> $1
		    AND c.hidden_at IS NULL
		    AND rd.read_at IS NULL`, u.ID).Scan(&totalUnread); err != nil {
		s.serverError(w, err)
		return
	}
	_ = unreadCount
	// Attach replies (including the author's own) so the replier
	// sees their reply under the original in the inbox.
	if len(comments) > 0 {
		ids := make([]string, len(comments))
		byID := map[string]int{}
		for i, c := range comments {
			ids[i] = c.ID
			byID[c.ID] = i
			comments[i].Replies = []commentJSON{}
		}
		rrows, rerr := s.pool.Query(r.Context(),
			`SELECT `+commentCols+`
			   FROM comments c JOIN users u ON u.id = c.user_id
			  WHERE c.parent_id = ANY($1) AND c.hidden_at IS NULL
			  ORDER BY c.created_at ASC, c.id ASC`, ids)
		if rerr == nil {
			for rrows.Next() {
				rc, serr := scanComment(rrows)
				if serr != nil || rc.ParentID == nil {
					continue
				}
				if ix, ok := byID[*rc.ParentID]; ok {
					comments[ix].Replies = append(comments[ix].Replies, rc)
				}
			}
			rrows.Close()
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"comments": comments, "unread_count": totalUnread,
	})
}

// inboxCommentTarget resolves a comment id that sits on one of the
// author's novels. Anything else (unknown id, someone else's novel)
// is a clean 404 so the inbox never leaks other books' comments.
func (s *server) inboxCommentTarget(w http.ResponseWriter, r *http.Request, u user) (commentID, chapterID string, paragraphIndex *int, chapterLive bool, ok bool) {
	commentID = chi.URLParam(r, "id")
	if !uuidRe.MatchString(commentID) {
		writeError(w, http.StatusNotFound, "comment_not_found")
		return "", "", nil, false, false
	}
	err := s.pool.QueryRow(r.Context(),
		`SELECT c.chapter_id::text, c.paragraph_index,
		        ch.is_published
		          AND (ch.scheduled_at IS NULL OR ch.scheduled_at <= now())
		          AND (n.is_public AND (n.fanfic_of_novel_id IS NULL
		               OR n.fanfic_status = 'accepted'))
		   FROM comments c
		   JOIN chapters ch ON ch.id = c.chapter_id
		   JOIN novels n ON n.id = ch.novel_id
		  WHERE c.id = $1 AND n.author_id = $2
		    AND c.hidden_at IS NULL`, commentID, u.ID).
		Scan(&chapterID, &paragraphIndex, &chapterLive)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "comment_not_found")
		return "", "", nil, false, false
	}
	if err != nil {
		s.serverError(w, err)
		return "", "", nil, false, false
	}
	return commentID, chapterID, paragraphIndex, chapterLive, true
}

type replyCommentBody struct {
	Body string `json:"body"`
}

// replyToComment: POST /author/comments/{id}/reply — creates a
// threaded reply (parent_id) as the author on the same chapter and
// paragraph anchor, marks the original read, and notifies the
// original commenter.
func (s *server) replyToComment(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	commentID, chapterID, paragraphIndex, chapterLive, ok := s.inboxCommentTarget(w, r, u)
	if !ok {
		return
	}
	// Reply access mirrors reader comment access: no replies land
	// on chapters readers cannot see (unpublished, future-scheduled,
	// or an unaccepted fanfic) — they would surface later out of
	// context or leak into a hidden book.
	if !chapterLive {
		writeError(w, http.StatusNotFound, "chapter_not_found")
		return
	}
	var body replyCommentBody
	if !decodeStrict(w, r, &body, 8192, false) {
		return
	}
	body.Body = strings.TrimSpace(body.Body)
	if n := utf8.RuneCountInString(body.Body); n < 1 || n > 1000 {
		writeError(w, http.StatusBadRequest, "invalid_comment")
		return
	}
	tx, err := s.pool.Begin(r.Context())
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer tx.Rollback(r.Context())
	c, err := scanComment(tx.QueryRow(r.Context(),
		`INSERT INTO comments (chapter_id, user_id, paragraph_index, body, parent_id)
		 VALUES ($1, $2, $3, $4, $5)
		 RETURNING id::text, chapter_id::text, parent_id::text, paragraph_index, body,
		           user_id::text, $6, created_at, updated_at`,
		chapterID, u.ID, paragraphIndex, body.Body, commentID, u.DisplayName))
	if err != nil {
		s.serverError(w, err)
		return
	}
	if _, err := tx.Exec(r.Context(),
		`INSERT INTO author_comment_reads (user_id, comment_id)
		 VALUES ($1, $2) ON CONFLICT (user_id, comment_id) DO NOTHING`,
		u.ID, commentID); err != nil {
		s.serverError(w, err)
		return
	}
	if err := tx.Commit(r.Context()); err != nil {
		s.serverError(w, err)
		return
	}
	var parentAuthorID string
	if err := s.pool.QueryRow(r.Context(),
		`SELECT user_id::text FROM comments WHERE id = $1`,
		commentID).Scan(&parentAuthorID); err == nil && parentAuthorID != u.ID {
		s.notifyCommentReply(r.Context(), c.ID, parentAuthorID, u)
	}
	writeJSON(w, http.StatusCreated, map[string]any{"comment": c})
}

// markCommentRead: POST /author/comments/{id}/read — idempotent.
func (s *server) markCommentRead(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	commentID, _, _, _, ok := s.inboxCommentTarget(w, r, u)
	if !ok {
		return
	}
	var body struct{}
	if !decodeStrict(w, r, &body, 1024, true) {
		return
	}
	var readAt time.Time
	err := s.pool.QueryRow(r.Context(),
		`INSERT INTO author_comment_reads (user_id, comment_id)
		 VALUES ($1, $2)
		 ON CONFLICT (user_id, comment_id)
		 DO UPDATE SET read_at = author_comment_reads.read_at
		 RETURNING read_at`, u.ID, commentID).Scan(&readAt)
	if err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"ok": true, "read_at": readAt,
	})
}
