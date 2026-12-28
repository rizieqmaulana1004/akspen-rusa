package app

import (
	"errors"
	"fmt"
	"net/http"
	"strings"
	"unicode/utf8"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"
)

// shareCard is the creator-customised "Bagikan Novel" card (000060):
// headline + quote text over a theme/layout pair the frontend
// renders. It rides on every novel payload as "share_card" (detail,
// catalogue list, author novels, library, public profile). Empty
// headline/quote = not customised yet; theme/layout always carry
// their defaults ('ice' / 'classic').
type shareCard struct {
	Headline string `json:"headline"`
	Quote    string `json:"quote"`
	Theme    string `json:"theme"`
	Layout   string `json:"layout"`
}

// Closed enums, mirrored by the novels.share_theme / share_layout
// CHECK constraints (000060). The handler validates first so the
// client gets a specific 400 instead of a database error.
var (
	shareCardThemes  = map[string]bool{"ice": true, "graphite": true, "paper": true, "rose": true}
	shareCardLayouts = map[string]bool{"classic": true, "bold": true, "minimal": true}
)

const (
	maxShareHeadlineRunes = 80
	maxShareQuoteRunes    = 200
)

type patchShareCardBody struct {
	Headline *string `json:"headline"`
	Quote    *string `json:"quote"`
	Theme    *string `json:"theme"`
	Layout   *string `json:"layout"`
}

// patchShareCard: PATCH /author/novels/{slug}/share-card — the novel's
// owner customises their share card. Partial: only provided fields
// change, an explicit "" clears headline/quote. Authorisation and
// response shape follow patchNovel exactly (owner, or admin; 404
// novel_not_found, 403 forbidden; 200 {"novel": ...} with the updated
// share_card inside). Staff authors edit their own card like any
// member; an admin may also moderate another author's card.
func (s *server) patchShareCard(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	slug := chi.URLParam(r, "slug")
	var body patchShareCardBody
	if !decodeStrict(w, r, &body, 16384, false) {
		return
	}
	var novelID, authorID string
	err := s.pool.QueryRow(r.Context(),
		`SELECT id::text, author_id::text FROM novels
		  WHERE slug = $1 AND deleted_at IS NULL`, slug).
		Scan(&novelID, &authorID)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "novel_not_found")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	if authorID != u.ID && !isAdmin(u) {
		writeError(w, http.StatusForbidden, "forbidden")
		return
	}

	var sets []string
	var args []any
	add := func(col string, val any) {
		args = append(args, val)
		sets = append(sets, fmt.Sprintf("%s = $%d", col, len(args)))
	}
	if body.Headline != nil {
		headline := strings.TrimSpace(*body.Headline)
		if n := utf8.RuneCountInString(headline); n > maxShareHeadlineRunes {
			writeErrorFields(w, http.StatusBadRequest, "share_headline_too_long", map[string]any{
				"length":     n,
				"max_length": maxShareHeadlineRunes,
			})
			return
		}
		add("share_headline", headline)
	}
	if body.Quote != nil {
		quote := strings.TrimSpace(*body.Quote)
		if n := utf8.RuneCountInString(quote); n > maxShareQuoteRunes {
			writeErrorFields(w, http.StatusBadRequest, "share_quote_too_long", map[string]any{
				"length":     n,
				"max_length": maxShareQuoteRunes,
			})
			return
		}
		add("share_quote", quote)
	}
	if body.Theme != nil {
		theme := strings.ToLower(strings.TrimSpace(*body.Theme))
		if !shareCardThemes[theme] {
			writeError(w, http.StatusBadRequest, "invalid_share_theme")
			return
		}
		add("share_theme", theme)
	}
	if body.Layout != nil {
		layout := strings.ToLower(strings.TrimSpace(*body.Layout))
		if !shareCardLayouts[layout] {
			writeError(w, http.StatusBadRequest, "invalid_share_layout")
			return
		}
		add("share_layout", layout)
	}
	if len(sets) == 0 {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}

	args = append(args, novelID)
	query := fmt.Sprintf(
		`UPDATE novels SET %s, updated_at = now() WHERE id = $%d`,
		strings.Join(sets, ", "), len(args))
	if _, err := s.pool.Exec(r.Context(), query, args...); err != nil {
		s.serverError(w, err)
		return
	}
	n, err := s.novelBySlug(r, slug)
	if err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"novel": n})
}
