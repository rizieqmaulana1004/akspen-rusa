package app

// Kerangka tools bersama + SRS lanjutan + admin dataset
// (000123, audit Nabila/Mel):
//
//   GET    /akspen-srs-settings           batas harian member
//   PUT    /akspen-srs-settings           {daily_new_limit,
//                                          daily_review_limit}
//   POST   /akspen-flashcards/import      {cards:[...]} maks 500,
//                                          duplikat dilewati
//   GET    /akspen-flashcards/export      {cards:[...]} semua kartu
//   GET    /akspen-tool-favorites         {slugs:[...]}
//   PUT    /akspen-tool-favorites/{slug}  favoritkan (idempoten)
//   DELETE /akspen-tool-favorites/{slug}
//   GET    /akspen-tool-saves             hasil tersimpan member
//   POST   /akspen-tool-saves             simpan satu hasil
//   POST   /akspen-tool-saves/claim       klaim hasil tamu
//                                          (localStorage) sesudah login
//   DELETE /akspen-tool-saves/{id}
//   GET    /akspen-feature-flags          publik {flags:{k:bool}}
//   GET    /admin/akspen-feature-flags    admin berizin materi
//   PUT    /admin/akspen-feature-flags/{key} {enabled, description?}
//   POST   /admin/akspen-glossary/import  {kind, dry_run, terms:[...]}
//                                          validasi per baris; apply =
//                                          snapshot dulu buat rollback
//   GET    /admin/akspen-dataset-snapshots?kind=
//   POST   /admin/akspen-dataset-snapshots/{id}/rollback
//   GET    /author/studio-trash           sampah bab penulis
//   POST   /author/studio-trash/{id}/restore  pulihkan jadi draf
//   DELETE /author/studio-trash/{id}      hapus permanen
//
// Semua baris member hanya milik sendiri (404 buat orang lain).
// Dataset impor: provenance source+license per record wajib
// ikut; lisensi NC ditolak validasi (hindari NC).

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"regexp"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"
)

var toolSlugRe = regexp.MustCompile(`^[a-z0-9][a-z0-9-]{0,79}$`)

// ---- SRS settings + batas harian ---------------------------------

type srsSettings struct {
	DailyNewLimit    int `json:"daily_new_limit"`
	DailyReviewLimit int `json:"daily_review_limit"`
}

func scanSrsDaily(ctx context.Context, q interface {
	QueryRow(context.Context, string, ...any) pgx.Row
}, userID string) (srsSettings, int, int) {
	settings := srsSettings{DailyNewLimit: 20, DailyReviewLimit: 200}
	_ = q.QueryRow(ctx,
		`SELECT daily_new_limit, daily_review_limit
		   FROM akspen_srs_settings WHERE user_id = $1`,
		userID).Scan(&settings.DailyNewLimit, &settings.DailyReviewLimit)
	var usedNew, usedReview int
	// Hari dihitung zona Asia/Jakarta, sama seperti kuota AI.
	_ = q.QueryRow(ctx,
		`SELECT COUNT(*) FILTER (WHERE was_new),
		        COUNT(*) FILTER (WHERE NOT was_new)
		   FROM akspen_flashcard_reviews
		  WHERE user_id = $1
		    AND (reviewed_at AT TIME ZONE 'Asia/Jakarta')::date
		        = (now() AT TIME ZONE 'Asia/Jakarta')::date`,
		userID).Scan(&usedNew, &usedReview)
	return settings, usedNew, usedReview
}

func (s *server) srsDailyState(ctx context.Context,
	userID string) (srsSettings, int, int) {
	return scanSrsDaily(ctx, s.pool, userID)
}

func (s *server) srsDailyStateTx(ctx context.Context, tx pgx.Tx,
	userID string) (srsSettings, int, int) {
	return scanSrsDaily(ctx, tx, userID)
}

func (s *server) getSrsSettings(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	settings, usedNew, usedReview := s.srsDailyState(r.Context(), u.ID)
	writeJSON(w, http.StatusOK, map[string]any{
		"settings": settings,
		"daily": map[string]any{
			"new_used": usedNew, "review_used": usedReview,
			"new_remaining": srsDailyRemaining(
				settings.DailyNewLimit, usedNew),
			"review_remaining": srsDailyRemaining(
				settings.DailyReviewLimit, usedReview),
		},
	})
}

func (s *server) putSrsSettings(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	var body srsSettings
	if !decodeStrict(w, r, &body, 4<<10, false) {
		return
	}
	if body.DailyNewLimit < 0 || body.DailyNewLimit > 500 ||
		body.DailyReviewLimit < 0 || body.DailyReviewLimit > 2000 {
		writeError(w, http.StatusBadRequest, "invalid_srs_settings")
		return
	}
	if _, err := s.pool.Exec(r.Context(),
		`INSERT INTO akspen_srs_settings
		   (user_id, daily_new_limit, daily_review_limit, updated_at)
		 VALUES ($1,$2,$3,now())
		 ON CONFLICT (user_id) DO UPDATE
		   SET daily_new_limit = EXCLUDED.daily_new_limit,
		       daily_review_limit = EXCLUDED.daily_review_limit,
		       updated_at = now()`,
		u.ID, body.DailyNewLimit, body.DailyReviewLimit); err != nil {
		s.serverError(w, err)
		return
	}
	s.getSrsSettings(w, r)
}

// ---- Flashcard impor/ekspor ---------------------------------------

// parseFlashcardImport memvalidasi daftar kartu impor; murni
// supaya bisa diuji. Baris tidak sah dilaporkan per indeks,
// baris sah tetap bisa diimpor (duplikat dilewati handler).
func parseFlashcardImport(
	bodies []akspenFlashcardBody) ([]akspenFlashcardInput, []map[string]any) {
	inputs := []akspenFlashcardInput{}
	errs := []map[string]any{}
	for i, body := range bodies {
		in := akspenFlashcardInput{
			Language: body.Language, Word: body.Word,
			Meaning: body.Meaning, Example: body.Example,
			Note: body.Note, Source: body.Source,
			Deck: body.Deck, CardType: body.CardType,
		}
		if in.Source == "" {
			in.Source = "manual"
		}
		if code := validateAkspenFlashcardInput(&in); code != "" {
			errs = append(errs, map[string]any{
				"index": i, "code": code, "word": body.Word})
			continue
		}
		inputs = append(inputs, in)
	}
	return inputs, errs
}

func (s *server) importAkspenFlashcards(
	w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	var body struct {
		Cards []akspenFlashcardBody `json:"cards"`
	}
	if !decodeStrict(w, r, &body, 512<<10, false) {
		return
	}
	if len(body.Cards) == 0 || len(body.Cards) > 500 {
		writeError(w, http.StatusBadRequest, "invalid_import_size")
		return
	}
	inputs, errs := parseFlashcardImport(body.Cards)
	ctx := r.Context()
	imported, skipped := 0, 0
	for _, in := range inputs {
		tag, err := s.pool.Exec(ctx,
			`INSERT INTO akspen_flashcards
			   (user_id, language, word, meaning, example, note,
			    source, deck, card_type)
			 VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
			 ON CONFLICT (user_id, language, lower(btrim(word)))
			 DO NOTHING`,
			u.ID, in.Language, in.Word, in.Meaning, in.Example,
			in.Note, in.Source, in.Deck, in.CardType)
		if err != nil {
			s.serverError(w, err)
			return
		}
		if tag.RowsAffected() == 0 {
			skipped++
		} else {
			imported++
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"imported": imported, "skipped_duplicates": skipped,
		"errors": errs,
	})
}

func (s *server) exportAkspenFlashcards(
	w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	rows, err := s.pool.Query(r.Context(),
		`SELECT language, word, meaning, example, note, source,
		        deck, card_type
		   FROM akspen_flashcards WHERE user_id = $1
		  ORDER BY deck, lower(word) LIMIT 2000`, u.ID)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer rows.Close()
	cards := []akspenFlashcardBody{}
	for rows.Next() {
		var c akspenFlashcardBody
		if err := rows.Scan(&c.Language, &c.Word, &c.Meaning,
			&c.Example, &c.Note, &c.Source, &c.Deck,
			&c.CardType); err != nil {
			s.serverError(w, err)
			return
		}
		cards = append(cards, c)
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"format": "akspen-flashcards-v1", "cards": cards,
	})
}

// ---- Favorit + simpan hasil tools ---------------------------------

func (s *server) listToolFavorites(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	rows, err := s.pool.Query(r.Context(),
		`SELECT tool_slug FROM akspen_tool_favorites
		  WHERE user_id = $1 ORDER BY created_at, tool_slug`, u.ID)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer rows.Close()
	slugs := []string{}
	for rows.Next() {
		var slug string
		if err := rows.Scan(&slug); err == nil {
			slugs = append(slugs, slug)
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{"slugs": slugs})
}

func (s *server) putToolFavorite(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	slug := chi.URLParam(r, "slug")
	if !toolSlugRe.MatchString(slug) {
		writeError(w, http.StatusBadRequest, "invalid_tool_slug")
		return
	}
	if _, err := s.pool.Exec(r.Context(),
		`INSERT INTO akspen_tool_favorites (user_id, tool_slug)
		 VALUES ($1,$2) ON CONFLICT DO NOTHING`, u.ID, slug); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "slug": slug})
}

func (s *server) deleteToolFavorite(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	slug := chi.URLParam(r, "slug")
	if _, err := s.pool.Exec(r.Context(),
		`DELETE FROM akspen_tool_favorites
		  WHERE user_id = $1 AND tool_slug = $2`, u.ID, slug); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "slug": slug})
}

type toolSaveBody struct {
	ToolSlug   string `json:"tool_slug"`
	Title      string `json:"title"`
	InputText  string `json:"input_text"`
	ResultText string `json:"result_text"`
}

func validateToolSave(b *toolSaveBody) string {
	b.ToolSlug = strings.TrimSpace(b.ToolSlug)
	b.Title = strings.TrimSpace(b.Title)
	if !toolSlugRe.MatchString(b.ToolSlug) {
		return "invalid_tool_slug"
	}
	if utf8.RuneCountInString(b.Title) > 200 ||
		utf8.RuneCountInString(b.InputText) > 20000 ||
		strings.TrimSpace(b.ResultText) == "" ||
		utf8.RuneCountInString(b.ResultText) > 20000 {
		return "invalid_tool_save"
	}
	return ""
}

func (s *server) insertToolSave(ctx context.Context, userID string,
	b toolSaveBody) (string, error) {
	var id string
	err := s.pool.QueryRow(ctx,
		`INSERT INTO akspen_tool_saves
		   (user_id, tool_slug, title, input_text, result_text)
		 VALUES ($1,$2,$3,$4,$5) RETURNING id::text`,
		userID, b.ToolSlug, b.Title, b.InputText,
		b.ResultText).Scan(&id)
	return id, err
}

func (s *server) createToolSave(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	var body toolSaveBody
	if !decodeStrict(w, r, &body, 128<<10, false) {
		return
	}
	if code := validateToolSave(&body); code != "" {
		writeError(w, http.StatusBadRequest, code)
		return
	}
	id, err := s.insertToolSave(r.Context(), u.ID, body)
	if err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"id": id})
}

// Klaim hasil tamu: hasil tools yang disimpan tamu di
// localStorage dikirim sekali sesudah login; yang tidak sah
// dilewati, sisanya masuk akun. Maks 50 per klaim.
func (s *server) claimToolSaves(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	var body struct {
		Saves []toolSaveBody `json:"saves"`
	}
	if !decodeStrict(w, r, &body, 512<<10, false) {
		return
	}
	if len(body.Saves) > 50 {
		writeError(w, http.StatusBadRequest, "invalid_claim_size")
		return
	}
	claimed, skipped := 0, 0
	for _, save := range body.Saves {
		if validateToolSave(&save) != "" {
			skipped++
			continue
		}
		if _, err := s.insertToolSave(r.Context(), u.ID, save); err != nil {
			s.serverError(w, err)
			return
		}
		claimed++
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"claimed": claimed, "skipped": skipped})
}

func (s *server) listToolSaves(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	rows, err := s.pool.Query(r.Context(),
		`SELECT id::text, tool_slug, title, input_text, result_text,
		        created_at
		   FROM akspen_tool_saves WHERE user_id = $1
		  ORDER BY created_at DESC, id DESC LIMIT 100`, u.ID)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer rows.Close()
	saves := []map[string]any{}
	for rows.Next() {
		var id, slug, title, input, result string
		var created time.Time
		if err := rows.Scan(&id, &slug, &title, &input, &result,
			&created); err != nil {
			s.serverError(w, err)
			return
		}
		saves = append(saves, map[string]any{
			"id": id, "tool_slug": slug, "title": title,
			"input_text": input, "result_text": result,
			"created_at": created,
		})
	}
	writeJSON(w, http.StatusOK, map[string]any{"saves": saves})
}

func (s *server) deleteToolSave(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	id := chi.URLParam(r, "id")
	if !uuidRe.MatchString(id) {
		writeError(w, http.StatusNotFound, "tool_save_not_found")
		return
	}
	tag, err := s.pool.Exec(r.Context(),
		`DELETE FROM akspen_tool_saves WHERE id = $1 AND user_id = $2`,
		id, u.ID)
	if err != nil {
		s.serverError(w, err)
		return
	}
	if tag.RowsAffected() == 0 {
		writeError(w, http.StatusNotFound, "tool_save_not_found")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

// ---- Feature flags --------------------------------------------------

func (s *server) listFeatureFlags(w http.ResponseWriter, r *http.Request) {
	rows, err := s.pool.Query(r.Context(),
		`SELECT key, enabled FROM akspen_feature_flags ORDER BY key`)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer rows.Close()
	flags := map[string]bool{}
	for rows.Next() {
		var key string
		var enabled bool
		if err := rows.Scan(&key, &enabled); err == nil {
			flags[key] = enabled
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{"flags": flags})
}

func (s *server) adminListFeatureFlags(
	w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if !requireStaffAction(w, u, actionToolsManage) {
		return
	}
	rows, err := s.pool.Query(r.Context(),
		`SELECT key, enabled, description, updated_at
		   FROM akspen_feature_flags ORDER BY key`)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer rows.Close()
	flags := []map[string]any{}
	for rows.Next() {
		var key, desc string
		var enabled bool
		var updated time.Time
		if err := rows.Scan(&key, &enabled, &desc, &updated); err != nil {
			s.serverError(w, err)
			return
		}
		flags = append(flags, map[string]any{
			"key": key, "enabled": enabled, "description": desc,
			"updated_at": updated,
		})
	}
	writeJSON(w, http.StatusOK, map[string]any{"flags": flags})
}

var featureFlagKeyRe = regexp.MustCompile(`^[a-z][a-z0-9_]{0,79}$`)

func (s *server) adminPutFeatureFlag(
	w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if !requireStaffAction(w, u, actionToolsManage) {
		return
	}
	key := chi.URLParam(r, "key")
	var body struct {
		Enabled     *bool  `json:"enabled"`
		Description string `json:"description"`
	}
	if !decodeStrict(w, r, &body, 4<<10, false) {
		return
	}
	if !featureFlagKeyRe.MatchString(key) || body.Enabled == nil ||
		utf8.RuneCountInString(body.Description) > 300 {
		writeError(w, http.StatusBadRequest, "invalid_feature_flag")
		return
	}
	if _, err := s.pool.Exec(r.Context(),
		`INSERT INTO akspen_feature_flags
		   (key, enabled, description, updated_by, updated_at)
		 VALUES ($1,$2,$3,$4,now())
		 ON CONFLICT (key) DO UPDATE
		   SET enabled = EXCLUDED.enabled,
		       description = CASE WHEN EXCLUDED.description = ''
		         THEN akspen_feature_flags.description
		         ELSE EXCLUDED.description END,
		       updated_by = EXCLUDED.updated_by,
		       updated_at = now()`,
		key, *body.Enabled, strings.TrimSpace(body.Description),
		u.ID); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"key": key, "enabled": *body.Enabled})
}

// ---- Admin dataset impor + snapshot rollback -----------------------

type glossaryImportTerm struct {
	Term       string `json:"term"`
	Category   string `json:"category"`
	Definition string `json:"definition"`
	Example    string `json:"example"`
	SortOrder  int    `json:"sort_order"`
	SourceID   string `json:"source_id"`
	Source     string `json:"source"`
	License    string `json:"license"`
}

// licenseIsNC: lisensi NonCommercial ditolak impor (hindari NC:
// Leipzig ambigu, Kateglo, UD GUM, EtymDB versi NC).
func licenseIsNC(license string) bool {
	l := strings.ToLower(license)
	return strings.Contains(l, "by-nc") ||
		strings.Contains(l, "noncommercial") ||
		strings.Contains(l, "non-commercial") ||
		strings.Contains(l, "-nc-") ||
		strings.HasSuffix(l, " nc")
}

func validateGlossaryImport(kind string,
	terms []glossaryImportTerm) ([]akspenGlossaryTerm, []map[string]any) {
	valid := []akspenGlossaryTerm{}
	errs := []map[string]any{}
	seen := map[string]bool{}
	for i, t := range terms {
		term := akspenGlossaryTerm{
			Term: t.Term, Category: t.Category,
			Definition: t.Definition, Example: t.Example,
			SortOrder: t.SortOrder, Kind: kind,
			SourceID: strings.TrimSpace(t.SourceID),
			Source:   strings.TrimSpace(t.Source),
			License:  strings.TrimSpace(t.License),
		}
		if term.License == "" {
			term.License = "Ringkasan sendiri AKSPEN RUSA"
		}
		code := validateAkspenGlossaryTerm(&term)
		if code == "" && licenseIsNC(term.License) {
			code = "license_nc_forbidden"
		}
		if code == "" &&
			(utf8.RuneCountInString(term.Source) > 300 ||
				utf8.RuneCountInString(term.License) > 300) {
			code = "invalid_provenance"
		}
		if code == "" && seen[term.Slug] {
			code = "duplicate_in_import"
		}
		if code != "" {
			errs = append(errs, map[string]any{
				"index": i, "code": code, "term": t.Term})
			continue
		}
		seen[term.Slug] = true
		valid = append(valid, term)
	}
	return valid, errs
}

func (s *server) snapshotGlossary(ctx context.Context, tx pgx.Tx,
	kind, label, userID string) (string, error) {
	rows, err := tx.Query(ctx,
		`SELECT term, category, definition, example, sort_order,
		        source, license
		   FROM akspen_glossary_terms WHERE kind = $1
		  ORDER BY sort_order, lower(term)`, kind)
	if err != nil {
		return "", err
	}
	defer rows.Close()
	payload := []glossaryImportTerm{}
	for rows.Next() {
		var t glossaryImportTerm
		if err := rows.Scan(&t.Term, &t.Category, &t.Definition,
			&t.Example, &t.SortOrder, &t.SourceID, &t.Source, &t.License); err != nil {
			return "", err
		}
		payload = append(payload, t)
	}
	if err := rows.Err(); err != nil {
		return "", err
	}
	raw, err := json.Marshal(payload)
	if err != nil {
		return "", err
	}
	var id string
	err = tx.QueryRow(ctx,
		`INSERT INTO akspen_dataset_snapshots
		   (kind, label, payload, created_by)
		 VALUES ($1,$2,$3::jsonb,$4) RETURNING id::text`,
		kind, label, string(raw), userID).Scan(&id)
	return id, err
}

func (s *server) adminImportGlossary(
	w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if !requireStaffAction(w, u, actionDatasetManage) {
		return
	}
	var body struct {
		Kind   string               `json:"kind"`
		DryRun bool                 `json:"dry_run"`
		Terms  []glossaryImportTerm `json:"terms"`
	}
	if !decodeStrict(w, r, &body, 1<<20, false) {
		return
	}
	kind := strings.TrimSpace(body.Kind)
	if kind != "istilah" && kind != "sastra" && kind != "ungkapan" {
		writeError(w, http.StatusBadRequest, "invalid_kind")
		return
	}
	if len(body.Terms) == 0 || len(body.Terms) > 1000 {
		writeError(w, http.StatusBadRequest, "invalid_import_size")
		return
	}
	valid, errs := validateGlossaryImport(kind, body.Terms)
	if body.DryRun {
		writeJSON(w, http.StatusOK, map[string]any{
			"dry_run": true, "valid": len(valid), "errors": errs})
		return
	}
	if len(errs) > 0 {
		// Apply all-or-nothing: dataset tidak setengah masuk.
		writeErrorFields(w, http.StatusBadRequest,
			"import_validation_failed",
			map[string]any{"errors": errs})
		return
	}
	ctx := r.Context()
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer func() { _ = tx.Rollback(ctx) }()
	snapshotID, err := s.snapshotGlossary(ctx, tx, kind,
		"sebelum impor", u.ID)
	if err != nil {
		s.serverError(w, err)
		return
	}
	for _, term := range valid {
		if _, err := tx.Exec(ctx,
			`INSERT INTO akspen_glossary_terms
			   (term, slug, category, definition, example,
			    sort_order, kind, source_id, source, license)
			 VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
			 ON CONFLICT (kind, slug) DO UPDATE
			   SET term = EXCLUDED.term,
			       category = EXCLUDED.category,
			       definition = EXCLUDED.definition,
			       example = EXCLUDED.example,
			       sort_order = EXCLUDED.sort_order,
			       source_id = EXCLUDED.source_id,
			       source = EXCLUDED.source,
			       license = EXCLUDED.license,
			       updated_at = now()`,
			term.Term, term.Slug, term.Category, term.Definition,
			term.Example, term.SortOrder, kind, term.SourceID, term.Source,
			term.License); err != nil {
			// Slug unik mungkin global, bukan per kind: coba
			// update baris slug yang sama di kind ini saja.
			if _, uerr := tx.Exec(ctx,
				`UPDATE akspen_glossary_terms
				    SET term = $3, category = $4,
				        definition = $5, example = $6,
				        sort_order = $7, source_id = $8, source = $9,
				        license = $10, updated_at = now()
				  WHERE kind = $1 AND slug = $2`,
				kind, term.Slug, term.Term, term.Category,
				term.Definition, term.Example, term.SortOrder,
				term.SourceID, term.Source, term.License); uerr != nil {
				s.serverError(w, err)
				return
			}
		}
	}
	if err := auditAdminTx(ctx, tx, u.ID,
		"akspen_glossary.import", "akspen_glossary", kind,
		map[string]any{"terms": len(valid),
			"snapshot_id": snapshotID}); err != nil {
		s.serverError(w, err)
		return
	}
	if err := tx.Commit(ctx); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"imported": len(valid), "snapshot_id": snapshotID,
		"errors": errs,
	})
}

func (s *server) adminListDatasetSnapshots(
	w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if !requireStaffAction(w, u, actionDatasetManage) {
		return
	}
	kind := strings.TrimSpace(r.URL.Query().Get("kind"))
	rows, err := s.pool.Query(r.Context(),
		`SELECT id::text, kind, label,
		        jsonb_array_length(payload), created_at
		   FROM akspen_dataset_snapshots
		  WHERE ($1 = '' OR kind = $1)
		  ORDER BY created_at DESC, id DESC LIMIT 50`, kind)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer rows.Close()
	snapshots := []map[string]any{}
	for rows.Next() {
		var id, k, label string
		var n int
		var created time.Time
		if err := rows.Scan(&id, &k, &label, &n, &created); err != nil {
			s.serverError(w, err)
			return
		}
		snapshots = append(snapshots, map[string]any{
			"id": id, "kind": k, "label": label, "terms": n,
			"created_at": created,
		})
	}
	writeJSON(w, http.StatusOK, map[string]any{"snapshots": snapshots})
}

func (s *server) adminRollbackDatasetSnapshot(
	w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if !requireStaffAction(w, u, actionDatasetManage) {
		return
	}
	id := chi.URLParam(r, "id")
	if !uuidRe.MatchString(id) {
		writeError(w, http.StatusNotFound, "snapshot_not_found")
		return
	}
	ctx := r.Context()
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer func() { _ = tx.Rollback(ctx) }()
	var kind string
	var raw []byte
	err = tx.QueryRow(ctx,
		`SELECT kind, payload FROM akspen_dataset_snapshots
		  WHERE id = $1 FOR UPDATE`, id).Scan(&kind, &raw)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "snapshot_not_found")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	var terms []glossaryImportTerm
	if err := json.Unmarshal(raw, &terms); err != nil {
		s.serverError(w, err)
		return
	}
	// Snapshot keadaan sekarang dulu, rollback bisa dibatalkan.
	if _, err := s.snapshotGlossary(ctx, tx, kind,
		"sebelum rollback", u.ID); err != nil {
		s.serverError(w, err)
		return
	}
	if _, err := tx.Exec(ctx,
		`DELETE FROM akspen_glossary_terms WHERE kind = $1`,
		kind); err != nil {
		s.serverError(w, err)
		return
	}
	valid, _ := validateGlossaryImport(kind, terms)
	for _, term := range valid {
		if _, err := tx.Exec(ctx,
			`INSERT INTO akspen_glossary_terms
			   (term, slug, category, definition, example,
			    sort_order, kind, source_id, source, license)
			 VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
			term.Term, term.Slug, term.Category, term.Definition,
			term.Example, term.SortOrder, kind, term.SourceID, term.Source,
			term.License); err != nil {
			s.serverError(w, err)
			return
		}
	}
	if err := auditAdminTx(ctx, tx, u.ID,
		"akspen_glossary.rollback", "akspen_glossary", kind,
		map[string]any{"snapshot_id": id,
			"terms": len(valid)}); err != nil {
		s.serverError(w, err)
		return
	}
	if err := tx.Commit(ctx); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"ok": true, "kind": kind, "terms": len(valid)})
}

// ---- Sampah Studio Sastra -------------------------------------------

func (s *server) listStudioTrash(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	rows, err := s.pool.Query(r.Context(),
		`SELECT id::text, novel_slug, novel_title, chapter_number,
		        title, left(body, 300), deleted_at
		   FROM akspen_studio_trash WHERE user_id = $1
		  ORDER BY deleted_at DESC, id DESC LIMIT 100`, u.ID)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer rows.Close()
	items := []map[string]any{}
	for rows.Next() {
		var id, slug, novelTitle, title, preview string
		var number int
		var deleted time.Time
		if err := rows.Scan(&id, &slug, &novelTitle, &number,
			&title, &preview, &deleted); err != nil {
			s.serverError(w, err)
			return
		}
		items = append(items, map[string]any{
			"id": id, "novel_slug": slug, "novel_title": novelTitle,
			"chapter_number": number, "title": title,
			"preview": preview, "deleted_at": deleted,
		})
	}
	writeJSON(w, http.StatusOK, map[string]any{"items": items})
}

func (s *server) restoreStudioTrash(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	id := chi.URLParam(r, "id")
	if !uuidRe.MatchString(id) {
		writeError(w, http.StatusNotFound, "trash_not_found")
		return
	}
	ctx := r.Context()
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer func() { _ = tx.Rollback(ctx) }()
	var slug, title, body string
	err = tx.QueryRow(ctx,
		`SELECT novel_slug, title, body FROM akspen_studio_trash
		  WHERE id = $1 AND user_id = $2 FOR UPDATE`,
		id, u.ID).Scan(&slug, &title, &body)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "trash_not_found")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	var novelID string
	err = tx.QueryRow(ctx,
		`SELECT id::text FROM novels
		  WHERE slug = $1 AND author_id = $2`, slug, u.ID).Scan(&novelID)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusConflict, "trash_novel_gone")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	if title == "" {
		title = "Bab pulihan"
	}
	if !chapterImagesWithinLimit(body) {
		writeError(w, http.StatusBadRequest, "too_many_chapter_images")
		return
	}
	// Pulih sebagai draf pribadi di nomor terakhir + 1, tidak
	// pernah langsung terbit (Studio Sastra pribadi).
	var number int
	if err := tx.QueryRow(ctx,
		`INSERT INTO chapters
		   (novel_id, number, title, body, is_published, word_count)
		 VALUES ($1,
		   (SELECT COALESCE(MAX(number), 0) + 1 FROM chapters
		     WHERE novel_id = $1),
		   $2, $3, false, $4)
		 RETURNING number`,
		novelID, title, body,
		len(strings.Fields(body))).Scan(&number); err != nil {
		s.serverError(w, err)
		return
	}
	if _, err := tx.Exec(ctx,
		`DELETE FROM akspen_studio_trash WHERE id = $1`, id); err != nil {
		s.serverError(w, err)
		return
	}
	if err := tx.Commit(ctx); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"ok": true, "novel_slug": slug, "chapter_number": number})
}

func (s *server) deleteStudioTrash(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	id := chi.URLParam(r, "id")
	if !uuidRe.MatchString(id) {
		writeError(w, http.StatusNotFound, "trash_not_found")
		return
	}
	tag, err := s.pool.Exec(r.Context(),
		`DELETE FROM akspen_studio_trash
		  WHERE id = $1 AND user_id = $2`, id, u.ID)
	if err != nil {
		s.serverError(w, err)
		return
	}
	if tag.RowsAffected() == 0 {
		writeError(w, http.StatusNotFound, "trash_not_found")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

// ---- Kill switch per dataset/sumber --------------------------------
//
// Keputusan Rizieq: dataset lisensi ambigu dipakai dulu; kalau
// pemilik minta copot, admin menyalakan kill switch sumber itu
// dan backend berhenti menyajikannya (bukan tombol pajangan):
//   - kbbi-lokal: /kbbi, /kbbi/autocomplete, /kbbi/list -> 503
//     (entri custom admin tetap jalan, itu sumber lain).
//   - english-dict / open-english-wordnet: /english-dict -> 503.
//   - glossary: baris ber-source_id terbunuh disaring dari list.
//   - tools entries: hasil panel/lokal ber-source_id terbunuh
//     disaring; kill panel-dataset mematikan proxy panel.
// Batas jujur: dataset yang sudah terunduh member / cache
// browser / subset frontend statis tidak bisa ditarik kembali;
// kill switch menghentikan penyajian dari server mulai saat itu.

func killFlagKey(sourceID string) string {
	return "kill_" + strings.ReplaceAll(sourceID, "-", "_")
}

func (s *server) killedSources(ctx context.Context) map[string]bool {
	killed := map[string]bool{}
	if s.pool == nil {
		return killed
	}
	rows, err := s.pool.Query(ctx,
		`SELECT key FROM akspen_feature_flags
		  WHERE enabled AND key LIKE 'kill\_%'`)
	if err != nil {
		return killed
	}
	defer rows.Close()
	for rows.Next() {
		var key string
		if rows.Scan(&key) == nil {
			killed[strings.ReplaceAll(
				strings.TrimPrefix(key, "kill_"), "_", "-")] = true
		}
	}
	return killed
}

func (s *server) sourceKilled(ctx context.Context, sourceID string) bool {
	if s.pool == nil {
		return false
	}
	var enabled bool
	err := s.pool.QueryRow(ctx,
		`SELECT enabled FROM akspen_feature_flags WHERE key = $1`,
		killFlagKey(sourceID)).Scan(&enabled)
	return err == nil && enabled
}

func writeDatasetDisabled(w http.ResponseWriter, sourceID string) {
	writeErrorFields(w, http.StatusServiceUnavailable,
		"dataset_disabled",
		map[string]any{"source_id": sourceID})
}

func (s *server) listKilledSources(w http.ResponseWriter, r *http.Request) {
	killed := s.killedSources(r.Context())
	ids := []string{}
	for id := range killed {
		ids = append(ids, id)
	}
	writeJSON(w, http.StatusOK, map[string]any{"killed": ids})
}

func (s *server) adminPutSourceKillSwitch(
	w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if !requireStaffAction(w, u, actionDatasetManage) {
		return
	}
	sourceID := chi.URLParam(r, "sourceId")
	var body struct {
		Killed *bool `json:"killed"`
	}
	if !decodeStrict(w, r, &body, 4<<10, false) {
		return
	}
	if !toolSlugRe.MatchString(sourceID) || body.Killed == nil {
		writeError(w, http.StatusBadRequest, "invalid_kill_switch")
		return
	}
	if _, err := s.pool.Exec(r.Context(),
		`INSERT INTO akspen_feature_flags
		   (key, enabled, description, updated_by, updated_at)
		 VALUES ($1,$2,$3,$4,now())
		 ON CONFLICT (key) DO UPDATE
		   SET enabled = EXCLUDED.enabled,
		       updated_by = EXCLUDED.updated_by,
		       updated_at = now()`,
		killFlagKey(sourceID), *body.Killed,
		"Kill switch dataset/sumber "+sourceID, u.ID); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"source_id": sourceID, "killed": *body.Killed})
}
