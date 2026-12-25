package app

import (
	"context"
	"fmt"
	"net/http"
	"regexp"
	"strings"

	"github.com/jackc/pgx/v5"
)

// Novel classification facets. Primary categories (genre, status,
// language, country) are columns on novels; these facets are bilingual
// tags (tags + novel_tags, migration 000006). Facet order here is the
// display order in filter UIs and novel detail pages.
var facetOrder = []string{
	"mc_type", "trope", "theme", "setting", "mood", "ending", "pov",
	"mc_power", "target_reader", "age_rating", "update_frequency",
}

type novelTag struct {
	Slug    string `json:"slug"`
	Facet   string `json:"facet"`
	LabelID string `json:"label_id"`
	LabelEN string `json:"label_en"`
}

// listTags returns the active taxonomy grouped by facet, in facet
// sort order (genre first), tags ordered by sort_order. Public: the
// filter/publish UI needs it pre-login. Facets/tags are DB rows
// managed from the dashboard (000047); deactivated ones are hidden.
func (s *server) listTags(w http.ResponseWriter, r *http.Request) {
	type facetGroup struct {
		Facet   string     `json:"facet"`
		LabelID string     `json:"label_id"`
		LabelEN string     `json:"label_en"`
		Tags    []novelTag `json:"tags"`
	}
	facets := []facetGroup{}
	byFacet := map[string]*facetGroup{}
	rows, err := s.pool.Query(r.Context(),
		`SELECT slug, label_id, label_en FROM taxonomy_facets
		  WHERE is_active ORDER BY sort_order, slug`)
	if err != nil {
		// Pre-000047 database: fall back to the legacy facet list.
		for _, facet := range facetOrder {
			facets = append(facets, facetGroup{Facet: facet, Tags: []novelTag{}})
		}
	} else {
		for rows.Next() {
			var g facetGroup
			if err := rows.Scan(&g.Facet, &g.LabelID, &g.LabelEN); err != nil {
				rows.Close()
				s.serverError(w, err)
				return
			}
			g.Tags = []novelTag{}
			facets = append(facets, g)
		}
		rows.Close()
		if err := rows.Err(); err != nil {
			s.serverError(w, err)
			return
		}
	}
	for i := range facets {
		byFacet[facets[i].Facet] = &facets[i]
	}
	tagRows, err := s.pool.Query(r.Context(),
		`SELECT slug, facet, label_id, label_en FROM tags
		  WHERE is_active ORDER BY sort_order ASC, slug ASC`)
	if err != nil {
		// is_active missing pre-000047: retry without it.
		tagRows, err = s.pool.Query(r.Context(),
			`SELECT slug, facet, label_id, label_en FROM tags
			  ORDER BY sort_order ASC, slug ASC`)
		if err != nil {
			s.serverError(w, err)
			return
		}
	}
	defer tagRows.Close()
	for tagRows.Next() {
		var t novelTag
		if err := tagRows.Scan(&t.Slug, &t.Facet, &t.LabelID, &t.LabelEN); err != nil {
			s.serverError(w, err)
			return
		}
		if g := byFacet[t.Facet]; g != nil {
			g.Tags = append(g.Tags, t)
		}
	}
	if err := tagRows.Err(); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"facets": facets})
}

// normalizeTagSlugs lowercases, trims, dedupes and format-validates a
// client-supplied tag slug list. ok=false means malformed input.
func normalizeTagSlugs(raw []string) (slugs []string, ok bool) {
	if len(raw) > 30 {
		return nil, false
	}
	seen := map[string]bool{}
	for _, item := range raw {
		slug := strings.ToLower(strings.TrimSpace(item))
		if slug == "" || len(slug) > 60 || !slugRe.MatchString(slug) {
			return nil, false
		}
		if !seen[slug] {
			seen[slug] = true
			slugs = append(slugs, slug)
		}
	}
	return slugs, true
}

// validateTagSlugs checks every slug exists in the tags table.
// Returns the unknown slugs (empty when all valid).
func validateTagSlugs(ctx context.Context, q pgxQuerier, slugs []string) ([]string, error) {
	if len(slugs) == 0 {
		return nil, nil
	}
	rows, err := q.Query(ctx,
		`SELECT slug FROM tags WHERE slug = ANY($1)`, slugs)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	found := map[string]bool{}
	for rows.Next() {
		var slug string
		if err := rows.Scan(&slug); err != nil {
			return nil, err
		}
		found[slug] = true
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	var unknown []string
	for _, slug := range slugs {
		if !found[slug] {
			unknown = append(unknown, slug)
		}
	}
	return unknown, nil
}

// pgxQuerier is satisfied by both *pgxpool.Pool and pgx.Tx.
type pgxQuerier interface {
	Query(ctx context.Context, sql string, args ...any) (pgx.Rows, error)
}

// setNovelTags replaces a novel's tag set inside tx. Slugs must already
// be validated. Insert is a single statement joining the tags table.
func setNovelTags(ctx context.Context, tx pgx.Tx, novelID string, slugs []string) error {
	if _, err := tx.Exec(ctx,
		`DELETE FROM novel_tags WHERE novel_id = $1`, novelID); err != nil {
		return err
	}
	if len(slugs) == 0 {
		return nil
	}
	_, err := tx.Exec(ctx,
		`INSERT INTO novel_tags (novel_id, tag_id)
		 SELECT $1, id FROM tags WHERE slug = ANY($2)
		 ON CONFLICT (novel_id, tag_id) DO NOTHING`, novelID, slugs)
	return err
}

var countryRe = regexp.MustCompile(`^[A-Z]{2}$`)

func invalidTagsError(w http.ResponseWriter, unknown []string) {
	writeJSON(w, http.StatusBadRequest, map[string]any{
		"error":        "unknown_tags",
		"unknown_tags": unknown,
		"message":      fmt.Sprintf("Tag tidak dikenal: %s.", strings.Join(unknown, ", ")),
	})
}
