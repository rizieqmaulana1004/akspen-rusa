package app

// Kamus Istilah Kepenulisan AKSPEN RUSA (000104): istilah +
// penjelasan singkat + contoh di Tools Belajar, dinamis dari
// server. Admin ke atas
// bisa tambah/edit/hapus dari panel admin.
//
//   GET    /akspen-glossary?q=dialog   publik, cari istilah/isi
//   GET    /admin/akspen-glossary      admin berizin materi
//   POST   /admin/akspen-glossary      {term, category?, definition, example?, sort_order?}
//   PATCH  /admin/akspen-glossary/{id} parsial
//   DELETE /admin/akspen-glossary/{id}

import (
	"errors"
	"net/http"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
)

type akspenGlossaryTerm struct {
	ID         string    `json:"id"`
	Term       string    `json:"term"`
	Slug       string    `json:"slug"`
	Category   string    `json:"category"`
	Definition string    `json:"definition"`
	Example    string    `json:"example"`
	SortOrder  int       `json:"sort_order"`
	Kind       string    `json:"kind"`
	SourceID   string    `json:"source_id"`
	Source     string    `json:"source"`
	License    string    `json:"license"`
	CreatedAt  time.Time `json:"created_at"`
	UpdatedAt  time.Time `json:"updated_at"`
}

const akspenGlossaryCols = `id::text, term, slug, category, definition,
	example, sort_order, created_at, updated_at, kind, source_id, source, license`

func scanAkspenGlossaryTerm(row pgx.Row) (akspenGlossaryTerm, error) {
	var t akspenGlossaryTerm
	err := row.Scan(&t.ID, &t.Term, &t.Slug, &t.Category, &t.Definition,
		&t.Example, &t.SortOrder, &t.CreatedAt, &t.UpdatedAt, &t.Kind,
		&t.SourceID, &t.Source, &t.License)
	return t, err
}

func validateAkspenGlossaryTerm(t *akspenGlossaryTerm) string {
	t.Term = strings.TrimSpace(t.Term)
	t.Category = strings.TrimSpace(t.Category)
	if t.Category == "" {
		t.Category = "Umum"
	}
	t.Definition = strings.TrimSpace(t.Definition)
	t.Example = strings.TrimSpace(t.Example)
	t.Kind = strings.TrimSpace(t.Kind)
	if t.Kind != "sastra" && t.Kind != "ungkapan" {
		t.Kind = "istilah"
	}
	if t.Term == "" || utf8.RuneCountInString(t.Term) > 80 ||
		utf8.RuneCountInString(t.Category) > 60 ||
		t.Definition == "" || utf8.RuneCountInString(t.Definition) > 1000 ||
		utf8.RuneCountInString(t.Example) > 1000 ||
		t.SortOrder < -100000 || t.SortOrder > 100000 {
		return "invalid_glossary_term"
	}
	t.SourceID = strings.TrimSpace(t.SourceID)
	t.Source = strings.TrimSpace(t.Source)
	t.License = strings.TrimSpace(t.License)
	if t.License == "" {
		t.License = "Ringkasan sendiri AKSPEN RUSA"
	}
	if t.SourceID != "" && !toolSlugRe.MatchString(t.SourceID) {
		return "invalid_provenance"
	}
	if utf8.RuneCountInString(t.Source) > 300 ||
		utf8.RuneCountInString(t.License) > 300 {
		return "invalid_provenance"
	}
	t.Slug = akspenSlugify(t.Term)
	if !slugRe.MatchString(t.Slug) || len(t.Slug) > 80 {
		return "invalid_glossary_term"
	}
	return ""
}

func writeAkspenGlossaryConflict(w http.ResponseWriter, err error) bool {
	var pgErr *pgconn.PgError
	if !errors.As(err, &pgErr) || pgErr.Code != "23505" {
		return false
	}
	writeError(w, http.StatusConflict, "glossary_term_taken")
	return true
}

// GET /akspen-glossary?q= — publik; q menyaring istilah,
// kategori, penjelasan, dan contoh (ILIKE, maks 200 baris).
func (s *server) listAkspenGlossary(w http.ResponseWriter, r *http.Request) {
	q := strings.TrimSpace(r.URL.Query().Get("q"))
	kind := strings.TrimSpace(r.URL.Query().Get("kind"))
	if kind != "sastra" && kind != "ungkapan" {
		kind = "istilah"
	}
	if len(q) > 80 {
		q = q[:80]
	}
	rows, err := s.pool.Query(r.Context(),
		`SELECT `+akspenGlossaryCols+` FROM akspen_glossary_terms
		  WHERE kind = $2 AND ($1 = '' OR term ILIKE '%' || $3 || '%' ESCAPE '\'
		     OR category ILIKE '%' || $3 || '%' ESCAPE '\'
		     OR definition ILIKE '%' || $3 || '%' ESCAPE '\'
		     OR example ILIKE '%' || $3 || '%' ESCAPE '\')
		  ORDER BY sort_order, lower(term), id LIMIT 500`,
		q, kind, escapeLikePattern(q))
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer rows.Close()
	killed := s.killedSources(r.Context())
	terms := []akspenGlossaryTerm{}
	for rows.Next() {
		t, err := scanAkspenGlossaryTerm(rows)
		if err != nil {
			s.serverError(w, err)
			return
		}
		if t.SourceID != "" && killed[t.SourceID] {
			continue
		}
		terms = append(terms, t)
	}
	if err := rows.Err(); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"terms": terms})
}

type akspenGlossaryBody struct {
	Term       optional[string] `json:"term"`
	Category   optional[string] `json:"category"`
	Definition optional[string] `json:"definition"`
	Example    optional[string] `json:"example"`
	SortOrder  optional[int]    `json:"sort_order"`
	Kind       optional[string] `json:"kind"`
	SourceID   optional[string] `json:"source_id"`
	Source     optional[string] `json:"source"`
	License    optional[string] `json:"license"`
}

func (b *akspenGlossaryBody) applyTo(t *akspenGlossaryTerm) bool {
	fields := []struct {
		set bool
		val *string
		dst *string
	}{
		{b.Term.Set, b.Term.Value, &t.Term},
		{b.Category.Set, b.Category.Value, &t.Category},
		{b.Definition.Set, b.Definition.Value, &t.Definition},
		{b.Example.Set, b.Example.Value, &t.Example},
		{b.Kind.Set, b.Kind.Value, &t.Kind},
		{b.SourceID.Set, b.SourceID.Value, &t.SourceID},
		{b.Source.Set, b.Source.Value, &t.Source},
		{b.License.Set, b.License.Value, &t.License},
	}
	for _, f := range fields {
		if f.set {
			if f.val == nil {
				return false
			}
			*f.dst = *f.val
		}
	}
	if b.SortOrder.Set {
		if b.SortOrder.Value == nil {
			return false
		}
		t.SortOrder = *b.SortOrder.Value
	}
	return true
}

func (s *server) adminListAkspenGlossary(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if !requireStaffAction(w, u, actionKamusManage) {
		return
	}
	s.listAkspenGlossary(w, r)
}

func (s *server) adminCreateAkspenGlossary(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if !requireStaffAction(w, u, actionKamusManage) {
		return
	}
	var body akspenGlossaryBody
	if !decodeStrict(w, r, &body, 16384, false) {
		return
	}
	t := akspenGlossaryTerm{}
	if !body.applyTo(&t) {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}
	if code := validateAkspenGlossaryTerm(&t); code != "" {
		writeError(w, http.StatusBadRequest, code)
		return
	}
	var sortOrder *int
	if body.SortOrder.Set {
		sortOrder = &t.SortOrder
	}
	created, err := scanAkspenGlossaryTerm(s.pool.QueryRow(r.Context(),
		`INSERT INTO akspen_glossary_terms
		   (term, slug, category, definition, example, sort_order,
		    created_by, updated_by, kind, source_id, source, license)
		 VALUES ($1, $2, $3, $4, $5,
		   COALESCE($6, (SELECT COALESCE(MAX(sort_order), 0) + 10
		                   FROM akspen_glossary_terms)), $7, $7, $8, $9, $10, $11)
		 RETURNING `+akspenGlossaryCols,
		t.Term, t.Slug, t.Category, t.Definition, t.Example, sortOrder, u.ID, t.Kind, t.SourceID, t.Source, t.License))
	if err != nil {
		if writeAkspenGlossaryConflict(w, err) {
			return
		}
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"term": created})
}

func (s *server) adminPatchAkspenGlossary(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if !requireStaffAction(w, u, actionKamusManage) {
		return
	}
	id := chi.URLParam(r, "id")
	if !uuidRe.MatchString(id) {
		writeError(w, http.StatusNotFound, "glossary_term_not_found")
		return
	}
	var body akspenGlossaryBody
	if !decodeStrict(w, r, &body, 16384, false) {
		return
	}
	ctx := r.Context()
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer func() { _ = tx.Rollback(ctx) }()
	t, err := scanAkspenGlossaryTerm(tx.QueryRow(ctx,
		`SELECT `+akspenGlossaryCols+`
		   FROM akspen_glossary_terms WHERE id = $1 FOR UPDATE`, id))
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "glossary_term_not_found")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	if !body.applyTo(&t) {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}
	if code := validateAkspenGlossaryTerm(&t); code != "" {
		writeError(w, http.StatusBadRequest, code)
		return
	}
	updated, err := scanAkspenGlossaryTerm(tx.QueryRow(ctx,
		`UPDATE akspen_glossary_terms
		    SET term = $2, slug = $3, category = $4, definition = $5,
		        example = $6, sort_order = $7, updated_by = $8, kind = $9,
		        source_id = $10, source = $11, license = $12, updated_at = now()
		  WHERE id = $1 RETURNING `+akspenGlossaryCols,
		id, t.Term, t.Slug, t.Category, t.Definition, t.Example,
		t.SortOrder, u.ID, t.Kind, t.SourceID, t.Source, t.License))
	if err != nil {
		if writeAkspenGlossaryConflict(w, err) {
			return
		}
		s.serverError(w, err)
		return
	}
	if err := tx.Commit(ctx); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"term": updated})
}

func (s *server) adminDeleteAkspenGlossary(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if !requireStaffAction(w, u, actionKamusManage) {
		return
	}
	id := chi.URLParam(r, "id")
	if !uuidRe.MatchString(id) {
		writeError(w, http.StatusNotFound, "glossary_term_not_found")
		return
	}
	tag, err := s.pool.Exec(r.Context(),
		`DELETE FROM akspen_glossary_terms WHERE id = $1`, id)
	if err != nil {
		s.serverError(w, err)
		return
	}
	if tag.RowsAffected() == 0 {
		writeError(w, http.StatusNotFound, "glossary_term_not_found")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"deleted": true})
}
