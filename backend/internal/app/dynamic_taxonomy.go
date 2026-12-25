package app

// Dynamic taxonomy (Maulana 2026-12-15): facets and tags — genre
// included — are database rows managed by admin+super_admin from
// the dashboard. Catalogue filters, publish forms, and genre
// validation all read the same tables; nothing is hardcoded.
// Deleting a tag that novels use is refused (409 tag_in_use);
// deactivating hides it from pickers/filters while existing novels
// keep it. System facets (genre/theme/...) can be renamed or
// deactivated but not deleted.

import (
	"context"
	"errors"
	"net/http"
	"strings"
	"unicode/utf8"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
)

type taxonomyTag struct {
	ID         string `json:"id"`
	Slug       string `json:"slug"`
	Facet      string `json:"facet"`
	LabelID    string `json:"label_id"`
	LabelEN    string `json:"label_en"`
	SortOrder  int    `json:"sort_order"`
	IsActive   bool   `json:"is_active"`
	UsageCount int64  `json:"usage_count"`
}

type taxonomyFacet struct {
	Slug      string        `json:"slug"`
	LabelID   string        `json:"label_id"`
	LabelEN   string        `json:"label_en"`
	SortOrder int           `json:"sort_order"`
	IsActive  bool          `json:"is_active"`
	IsSystem  bool          `json:"is_system"`
	Tags      []taxonomyTag `json:"tags"`
}

// listTaxonomy: GET /admin/taxonomy (admin + super_admin).
func (s *server) listTaxonomy(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if !requireStaffAction(w, u, actionTaxonomyManage) {
		return
	}
	ctx := r.Context()
	facets := []taxonomyFacet{}
	bySlug := map[string]*taxonomyFacet{}
	rows, err := s.pool.Query(ctx,
		`SELECT slug, label_id, label_en, sort_order, is_active, is_system
		   FROM taxonomy_facets ORDER BY sort_order, slug`)
	if err != nil {
		s.serverError(w, err)
		return
	}
	for rows.Next() {
		var f taxonomyFacet
		if err := rows.Scan(&f.Slug, &f.LabelID, &f.LabelEN,
			&f.SortOrder, &f.IsActive, &f.IsSystem); err != nil {
			rows.Close()
			s.serverError(w, err)
			return
		}
		f.Tags = []taxonomyTag{}
		facets = append(facets, f)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		s.serverError(w, err)
		return
	}
	for i := range facets {
		bySlug[facets[i].Slug] = &facets[i]
	}
	tagRows, err := s.pool.Query(ctx,
		`SELECT t.id::text, t.slug, t.facet, t.label_id, t.label_en,
		        t.sort_order, t.is_active,
		        (SELECT COUNT(*) FROM novel_tags nt WHERE nt.tag_id = t.id)
		        + CASE WHEN t.facet = 'genre'
		               THEN (SELECT COUNT(*) FROM novels n WHERE n.genre = t.slug)
		               ELSE 0 END
		   FROM tags t ORDER BY t.sort_order, t.slug`)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer tagRows.Close()
	for tagRows.Next() {
		var t taxonomyTag
		if err := tagRows.Scan(&t.ID, &t.Slug, &t.Facet, &t.LabelID,
			&t.LabelEN, &t.SortOrder, &t.IsActive, &t.UsageCount); err != nil {
			s.serverError(w, err)
			return
		}
		if f := bySlug[t.Facet]; f != nil {
			f.Tags = append(f.Tags, t)
		}
	}
	if err := tagRows.Err(); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"facets": facets})
}

func validTaxonomyLabel(v string) bool {
	n := utf8.RuneCountInString(v)
	return n >= 1 && n <= 80
}

type facetBody struct {
	Slug      *string `json:"slug"`
	LabelID   *string `json:"label_id"`
	LabelEN   *string `json:"label_en"`
	SortOrder *int    `json:"sort_order"`
	IsActive  *bool   `json:"is_active"`
}

var facetSlugRe = slugRe // facets accept the same slug shape

// createFacet: POST /admin/taxonomy/facets.
func (s *server) createFacet(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if !requireStaffAction(w, u, actionTaxonomyManage) {
		return
	}
	var body facetBody
	if !decodeStrict(w, r, &body, 4096, false) {
		return
	}
	if body.Slug == nil || body.LabelID == nil || body.LabelEN == nil {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}
	slug := strings.ToLower(strings.TrimSpace(*body.Slug))
	slug = strings.ReplaceAll(slug, "-", "_")
	labelID := strings.TrimSpace(*body.LabelID)
	labelEN := strings.TrimSpace(*body.LabelEN)
	sortOrder := 500
	if body.SortOrder != nil {
		sortOrder = *body.SortOrder
	}
	if len(slug) < 2 || len(slug) > 40 || !facetSlugRe.MatchString(strings.ReplaceAll(slug, "_", "-")) ||
		!validTaxonomyLabel(labelID) || !validTaxonomyLabel(labelEN) ||
		sortOrder < -1000 || sortOrder > 10000 {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}
	ctx := r.Context()
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer func() { _ = tx.Rollback(ctx) }()
	if _, err := tx.Exec(ctx,
		`INSERT INTO taxonomy_facets (slug, label_id, label_en, sort_order)
		 VALUES ($1,$2,$3,$4)`, slug, labelID, labelEN, sortOrder); err != nil {
		var pgErr *pgconn.PgError
		if errors.As(err, &pgErr) && pgErr.Code == "23505" {
			writeError(w, http.StatusConflict, "facet_exists")
			return
		}
		s.serverError(w, err)
		return
	}
	if err := auditAdminTx(ctx, tx, u.ID, "taxonomy.facet_create",
		"taxonomy_facet", slug, map[string]any{
			"label_id": labelID, "label_en": labelEN}); err != nil {
		s.serverError(w, err)
		return
	}
	if err := tx.Commit(ctx); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"facet": taxonomyFacet{
		Slug: slug, LabelID: labelID, LabelEN: labelEN,
		SortOrder: sortOrder, IsActive: true, Tags: []taxonomyTag{},
	}})
}

// patchFacet: PATCH /admin/taxonomy/facets/{slug}.
func (s *server) patchFacet(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if !requireStaffAction(w, u, actionTaxonomyManage) {
		return
	}
	slug := chi.URLParam(r, "slug")
	var body facetBody
	if !decodeStrict(w, r, &body, 4096, false) {
		return
	}
	ctx := r.Context()
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer func() { _ = tx.Rollback(ctx) }()
	var f taxonomyFacet
	err = tx.QueryRow(ctx,
		`SELECT slug, label_id, label_en, sort_order, is_active, is_system
		   FROM taxonomy_facets WHERE slug = $1 FOR UPDATE`, slug).
		Scan(&f.Slug, &f.LabelID, &f.LabelEN, &f.SortOrder, &f.IsActive, &f.IsSystem)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "facet_not_found")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	if body.LabelID != nil {
		f.LabelID = strings.TrimSpace(*body.LabelID)
	}
	if body.LabelEN != nil {
		f.LabelEN = strings.TrimSpace(*body.LabelEN)
	}
	if body.SortOrder != nil {
		f.SortOrder = *body.SortOrder
	}
	if body.IsActive != nil {
		f.IsActive = *body.IsActive
	}
	if !validTaxonomyLabel(f.LabelID) || !validTaxonomyLabel(f.LabelEN) ||
		f.SortOrder < -1000 || f.SortOrder > 10000 {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}
	if _, err := tx.Exec(ctx,
		`UPDATE taxonomy_facets SET label_id=$2, label_en=$3,
		   sort_order=$4, is_active=$5, updated_at=now() WHERE slug=$1`,
		slug, f.LabelID, f.LabelEN, f.SortOrder, f.IsActive); err != nil {
		s.serverError(w, err)
		return
	}
	if err := auditAdminTx(ctx, tx, u.ID, "taxonomy.facet_update",
		"taxonomy_facet", slug, map[string]any{
			"label_id": f.LabelID, "label_en": f.LabelEN,
			"is_active": f.IsActive}); err != nil {
		s.serverError(w, err)
		return
	}
	if err := tx.Commit(ctx); err != nil {
		s.serverError(w, err)
		return
	}
	f.Tags = []taxonomyTag{}
	writeJSON(w, http.StatusOK, map[string]any{"facet": f})
}

// deleteFacet: DELETE /admin/taxonomy/facets/{slug}. System facets
// and facets still holding tags are refused.
func (s *server) deleteFacet(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if !requireStaffAction(w, u, actionTaxonomyManage) {
		return
	}
	slug := chi.URLParam(r, "slug")
	ctx := r.Context()
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer func() { _ = tx.Rollback(ctx) }()
	var isSystem bool
	var tagCount int
	err = tx.QueryRow(ctx,
		`SELECT is_system, (SELECT COUNT(*) FROM tags WHERE facet = $1)
		   FROM taxonomy_facets WHERE slug = $1 FOR UPDATE`, slug).
		Scan(&isSystem, &tagCount)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "facet_not_found")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	if isSystem {
		writeError(w, http.StatusConflict, "facet_is_system")
		return
	}
	if tagCount > 0 {
		writeError(w, http.StatusConflict, "facet_has_tags")
		return
	}
	if _, err := tx.Exec(ctx,
		`DELETE FROM taxonomy_facets WHERE slug = $1`, slug); err != nil {
		s.serverError(w, err)
		return
	}
	if err := auditAdminTx(ctx, tx, u.ID, "taxonomy.facet_delete",
		"taxonomy_facet", slug, map[string]any{}); err != nil {
		s.serverError(w, err)
		return
	}
	if err := tx.Commit(ctx); err != nil {
		s.serverError(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

type tagBody struct {
	Facet     *string `json:"facet"`
	Slug      *string `json:"slug"`
	LabelID   *string `json:"label_id"`
	LabelEN   *string `json:"label_en"`
	SortOrder *int    `json:"sort_order"`
	IsActive  *bool   `json:"is_active"`
}

// createTag: POST /admin/taxonomy/tags.
func (s *server) createTag(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if !requireStaffAction(w, u, actionTaxonomyManage) {
		return
	}
	var body tagBody
	if !decodeStrict(w, r, &body, 4096, false) {
		return
	}
	if body.Facet == nil || body.Slug == nil || body.LabelID == nil || body.LabelEN == nil {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}
	facet := strings.ToLower(strings.TrimSpace(*body.Facet))
	slug := strings.ToLower(strings.TrimSpace(*body.Slug))
	labelID := strings.TrimSpace(*body.LabelID)
	labelEN := strings.TrimSpace(*body.LabelEN)
	sortOrder := 500
	if body.SortOrder != nil {
		sortOrder = *body.SortOrder
	}
	if !slugRe.MatchString(slug) || len(slug) > 60 ||
		!validTaxonomyLabel(labelID) || !validTaxonomyLabel(labelEN) ||
		sortOrder < -1000 || sortOrder > 10000 {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}
	ctx := r.Context()
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer func() { _ = tx.Rollback(ctx) }()
	var facetOK bool
	if err := tx.QueryRow(ctx,
		`SELECT EXISTS (SELECT 1 FROM taxonomy_facets WHERE slug = $1)`,
		facet).Scan(&facetOK); err != nil {
		s.serverError(w, err)
		return
	}
	if !facetOK {
		writeError(w, http.StatusBadRequest, "facet_not_found")
		return
	}
	var t taxonomyTag
	err = tx.QueryRow(ctx,
		`INSERT INTO tags (slug, facet, label_id, label_en, sort_order)
		 VALUES ($1,$2,$3,$4,$5)
		 RETURNING id::text, slug, facet, label_id, label_en, sort_order, is_active`,
		slug, facet, labelID, labelEN, sortOrder).
		Scan(&t.ID, &t.Slug, &t.Facet, &t.LabelID, &t.LabelEN, &t.SortOrder, &t.IsActive)
	if err != nil {
		var pgErr *pgconn.PgError
		if errors.As(err, &pgErr) && pgErr.Code == "23505" {
			writeError(w, http.StatusConflict, "tag_exists")
			return
		}
		s.serverError(w, err)
		return
	}
	if err := auditAdminTx(ctx, tx, u.ID, "taxonomy.tag_create",
		"tag", t.ID, map[string]any{
			"slug": slug, "facet": facet,
			"label_id": labelID, "label_en": labelEN}); err != nil {
		s.serverError(w, err)
		return
	}
	if err := tx.Commit(ctx); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"tag": t})
}

// patchTag: PATCH /admin/taxonomy/tags/{id}. Slug/facet are
// immutable (novels reference them); labels/order/active change.
func (s *server) patchTag(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if !requireStaffAction(w, u, actionTaxonomyManage) {
		return
	}
	id := chi.URLParam(r, "id")
	if !uuidRe.MatchString(id) {
		writeError(w, http.StatusNotFound, "tag_not_found")
		return
	}
	var body tagBody
	if !decodeStrict(w, r, &body, 4096, false) {
		return
	}
	ctx := r.Context()
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer func() { _ = tx.Rollback(ctx) }()
	var t taxonomyTag
	err = tx.QueryRow(ctx,
		`SELECT id::text, slug, facet, label_id, label_en, sort_order, is_active
		   FROM tags WHERE id = $1 FOR UPDATE`, id).
		Scan(&t.ID, &t.Slug, &t.Facet, &t.LabelID, &t.LabelEN, &t.SortOrder, &t.IsActive)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "tag_not_found")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	if body.LabelID != nil {
		t.LabelID = strings.TrimSpace(*body.LabelID)
	}
	if body.LabelEN != nil {
		t.LabelEN = strings.TrimSpace(*body.LabelEN)
	}
	if body.SortOrder != nil {
		t.SortOrder = *body.SortOrder
	}
	if body.IsActive != nil {
		t.IsActive = *body.IsActive
	}
	if !validTaxonomyLabel(t.LabelID) || !validTaxonomyLabel(t.LabelEN) ||
		t.SortOrder < -1000 || t.SortOrder > 10000 {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}
	if _, err := tx.Exec(ctx,
		`UPDATE tags SET label_id=$2, label_en=$3, sort_order=$4,
		   is_active=$5, updated_at=now() WHERE id=$1`,
		id, t.LabelID, t.LabelEN, t.SortOrder, t.IsActive); err != nil {
		s.serverError(w, err)
		return
	}
	if err := auditAdminTx(ctx, tx, u.ID, "taxonomy.tag_update",
		"tag", id, map[string]any{
			"slug": t.Slug, "facet": t.Facet,
			"label_id": t.LabelID, "label_en": t.LabelEN,
			"is_active": t.IsActive}); err != nil {
		s.serverError(w, err)
		return
	}
	if err := tx.Commit(ctx); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"tag": t})
}

// deleteTag: DELETE /admin/taxonomy/tags/{id}. Refused while any
// novel uses it (novel_tags, or novels.genre for the genre facet) —
// deactivate instead so existing books keep their category.
func (s *server) deleteTag(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if !requireStaffAction(w, u, actionTaxonomyManage) {
		return
	}
	id := chi.URLParam(r, "id")
	if !uuidRe.MatchString(id) {
		writeError(w, http.StatusNotFound, "tag_not_found")
		return
	}
	ctx := r.Context()
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer func() { _ = tx.Rollback(ctx) }()
	var slug, facet string
	var usage int64
	err = tx.QueryRow(ctx,
		`SELECT slug, facet,
		        (SELECT COUNT(*) FROM novel_tags WHERE tag_id = tags.id)
		        + CASE WHEN facet = 'genre'
		               THEN (SELECT COUNT(*) FROM novels WHERE genre = tags.slug)
		               ELSE 0 END
		   FROM tags WHERE id = $1 FOR UPDATE`, id).Scan(&slug, &facet, &usage)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "tag_not_found")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	if usage > 0 {
		writeErrorFields(w, http.StatusConflict, "tag_in_use",
			map[string]any{"usage_count": usage})
		return
	}
	if _, err := tx.Exec(ctx, `DELETE FROM tags WHERE id = $1`, id); err != nil {
		s.serverError(w, err)
		return
	}
	if err := auditAdminTx(ctx, tx, u.ID, "taxonomy.tag_delete",
		"tag", id, map[string]any{"slug": slug, "facet": facet}); err != nil {
		s.serverError(w, err)
		return
	}
	if err := tx.Commit(ctx); err != nil {
		s.serverError(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// genreExists reports whether slug is an active genre tag. Falls
// back to the legacy canonical list if the taxonomy tables are not
// migrated yet, so novel creation never breaks on a stale DB.
func (s *server) genreExists(ctx context.Context, slug string) bool {
	var ok bool
	err := s.pool.QueryRow(ctx,
		`SELECT EXISTS (SELECT 1 FROM tags t
		                 JOIN taxonomy_facets f ON f.slug = t.facet
		                 WHERE t.facet = 'genre' AND t.slug = $1
		                   AND t.is_active AND f.is_active)`, slug).Scan(&ok)
	if err != nil {
		return genres[slug]
	}
	return ok
}
