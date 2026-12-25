package app

// Private author document pages (Maulana, 2026-12-13): "+ Tambah"
// opens a blank page, then a popup asks what it becomes — Bab
// (chapter, the only publishable unit), Outline, Struktur Novel, or
// Catatan. The latter three live here: edited on the same studio
// surface as chapters, autosaved the same way, listed in the sidebar
// under Dokumen, and NEVER exposed to readers (no public route reads
// this table).
//
// Authz mirrors Tokoh & Kata (bible.go): owner/staff full CRUD,
// actively contracted editor/translator read-only, everyone else 403.

import (
	"encoding/json"
	"errors"
	"net/http"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"
)

var documentKinds = map[string]bool{
	"outline": true, "structure": true, "notes": true,
}

// normalizeDocumentKind accepts the aliases older/alternate clients
// send (Indonesian labels, format markers) so creating a page never
// fails on spelling alone (P0-5).
func normalizeDocumentKind(raw string) string {
	// Accept the UI labels themselves ("Struktur Konflik", "Catatan")
	// and separator variants: creation must never fail because a
	// client sent the display label instead of the slug.
	k := strings.ToLower(strings.TrimSpace(raw))
	k = strings.NewReplacer("_", "-", " ", "-").Replace(k)
	for strings.Contains(k, "--") {
		k = strings.ReplaceAll(k, "--", "-")
	}
	switch k {
	case "outline", "outline-v1", "kerangka", "kerangka-cerita":
		return "outline"
	case "structure", "structure-v1", "struktur", "struktur-konflik",
		"struktur-novel", "conflict", "conflict-graph", "konflik",
		"conflict-structure", "peta-konflik":
		return "structure"
	case "notes", "note", "catatan", "catatan-harian":
		return "notes"
	default:
		return k
	}
}

// flexibleBody accepts a document body as a JSON string (the normal
// contract) OR as a raw JSON object/array (clients that send the
// structured doc directly instead of stringifying it).
type flexibleBody string

func (b *flexibleBody) UnmarshalJSON(data []byte) error {
	if string(data) == "null" {
		*b = ""
		return nil
	}
	var str string
	if err := json.Unmarshal(data, &str); err == nil {
		*b = flexibleBody(str)
		return nil
	}
	*b = flexibleBody(string(data))
	return nil
}

type novelDocument struct {
	ID        string    `json:"id"`
	NovelID   string    `json:"novel_id"`
	Kind      string    `json:"kind"`
	Title     string    `json:"title"`
	Body      string    `json:"body"`
	CreatedBy string    `json:"created_by"`
	CreatedAt time.Time `json:"created_at"`
	UpdatedAt time.Time `json:"updated_at"`
}

const documentCols = `id::text, novel_id::text, kind, title, body,
	created_by::text, created_at, updated_at`

// List responses omit the body (sidebar only needs title/kind/time).
const documentMetaCols = `id::text, novel_id::text, kind, title, '' AS body,
	created_by::text, created_at, updated_at`

func scanDocument(row pgx.Row) (novelDocument, error) {
	var d novelDocument
	err := row.Scan(&d.ID, &d.NovelID, &d.Kind, &d.Title, &d.Body,
		&d.CreatedBy, &d.CreatedAt, &d.UpdatedAt)
	return d, err
}

func validDocumentFields(kind, title, body string) bool {
	return documentKinds[kind] &&
		utf8.RuneCountInString(title) <= 200 &&
		utf8.RuneCountInString(body) <= 200000
}

// Outline/structure documents carry a structured JSON format
// (frontend/lib/documentFormats.ts), not blank text: the body must be
// a JSON object with the matching format marker, stored verbatim
// (field values render as textarea text, React-escaped). Notes stay
// free text and go through the chapter sanitizer like chapters.
func normalizeDocumentBody(kind, body string) (string, bool) {
	if kind == "notes" {
		return sanitizeChapterBody(body), true
	}
	trimmed := strings.TrimSpace(strings.ReplaceAll(body, "\x00", ""))
	if trimmed == "" {
		return "", true
	}
	want := kind + "-v1" // outline-v1 / structure-v1
	var probe map[string]any
	if err := json.Unmarshal([]byte(trimmed), &probe); err == nil {
		if format, _ := probe["format"].(string); format == want {
			return trimmed, true
		}
		// Right shape, missing/foreign marker: stamp our marker and
		// keep every field (starter graph without "format", legacy
		// beats, outline fields). The frontend parser normalizes
		// the rest, so creation must not fail here (P0-5).
		if kind == "structure" {
			if _, hasGraph := probe["graph"]; hasGraph {
				probe["format"] = want
				out, err := json.Marshal(probe)
				if err == nil {
					return string(out), true
				}
			}
			if nodes, hasNodes := probe["nodes"]; hasNodes {
				out, err := json.Marshal(map[string]any{
					"format": want,
					"graph":  map[string]any{"nodes": nodes, "edges": probe["edges"]},
				})
				if err == nil {
					return string(out), true
				}
			}
		}
		if kind == "outline" {
			probe["format"] = want
			out, err := json.Marshal(probe)
			if err == nil {
				return string(out), true
			}
		}
	}
	// A bare JSON array is a node list for structure pages.
	if kind == "structure" {
		var nodes []any
		if err := json.Unmarshal([]byte(trimmed), &nodes); err == nil {
			out, err := json.Marshal(map[string]any{
				"format": want,
				"graph":  map[string]any{"nodes": nodes, "edges": []any{}},
			})
			if err == nil {
				return string(out), true
			}
		}
	}
	// Free text instead of structured JSON: preserve it inside the
	// structured format (outline premise / one structure node)
	// rather than rejecting the page creation outright.
	if kind == "outline" {
		out, err := json.Marshal(map[string]any{
			"format": want, "premise": trimmed,
		})
		if err == nil {
			return string(out), true
		}
		return "", false
	}
	out, err := json.Marshal(map[string]any{
		"format": want,
		"graph": map[string]any{
			"nodes": []any{map[string]any{
				"id": "n-awal", "type": "event", "title": "",
				"note": trimmed, "x": 40, "y": 40,
			}},
			"edges": []any{},
		},
	})
	if err != nil {
		return "", false
	}
	return string(out), true
}

func (s *server) listDocuments(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	novelID, _, ok := s.bibleNovel(w, r, u, chi.URLParam(r, "slug"))
	if !ok {
		return
	}
	rows, err := s.pool.Query(r.Context(),
		`SELECT `+documentMetaCols+` FROM novel_documents
		  WHERE novel_id = $1
		  ORDER BY kind, updated_at DESC`, novelID)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer rows.Close()
	documents := []novelDocument{}
	for rows.Next() {
		d, err := scanDocument(rows)
		if err != nil {
			s.serverError(w, err)
			return
		}
		documents = append(documents, d)
	}
	if err := rows.Err(); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"documents": documents})
}

func (s *server) getDocument(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	novelID, _, ok := s.bibleNovel(w, r, u, chi.URLParam(r, "slug"))
	if !ok {
		return
	}
	id := chi.URLParam(r, "id")
	if !uuidRe.MatchString(id) {
		writeError(w, http.StatusNotFound, "document_not_found")
		return
	}
	doc, err := scanDocument(s.pool.QueryRow(r.Context(),
		`SELECT `+documentCols+` FROM novel_documents
		  WHERE id = $1 AND novel_id = $2`, id, novelID))
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "document_not_found")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"document": doc})
}

type createDocumentBody struct {
	Kind  string       `json:"kind"`
	Title string       `json:"title"`
	Body  flexibleBody `json:"body"`
}

func (s *server) createDocument(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	var body createDocumentBody
	if !decodeStrict(w, r, &body, 512*1024, false) {
		return
	}
	body.Kind = normalizeDocumentKind(body.Kind)
	body.Title = strings.TrimSpace(body.Title)
	if body.Title == "" {
		// Blank page first: give it the kind's default label so the
		// sidebar never shows an unnamed page.
		switch body.Kind {
		case "outline":
			body.Title = "Outline"
		case "structure":
			body.Title = "Struktur Konflik"
		case "notes":
			body.Title = "Catatan"
		}
	}
	normalized, bodyOK := normalizeDocumentBody(body.Kind, string(body.Body))
	body.Body = flexibleBody(normalized)
	if !bodyOK || !validDocumentFields(body.Kind, body.Title, normalized) {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}
	novelID, ok := s.bibleWriteNovel(w, r, u, chi.URLParam(r, "slug"))
	if !ok {
		return
	}
	doc, err := scanDocument(s.pool.QueryRow(r.Context(),
		`INSERT INTO novel_documents (novel_id, kind, title, body, created_by)
		 VALUES ($1, $2, $3, $4, $5)
		 RETURNING `+documentCols,
		novelID, body.Kind, body.Title, normalized, u.ID))
	if err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"document": doc})
}

type patchDocumentBody struct {
	Kind  optional[string]       `json:"kind"`
	Title optional[string]       `json:"title"`
	Body  optional[flexibleBody] `json:"body"`
}

func (s *server) patchDocument(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	var body patchDocumentBody
	if !decodeStrict(w, r, &body, 512*1024, false) {
		return
	}
	if !body.Kind.Set && !body.Title.Set && !body.Body.Set {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}
	for _, o := range []optional[string]{body.Kind, body.Title} {
		if o.Set && o.Value == nil {
			writeError(w, http.StatusBadRequest, "invalid_body")
			return
		}
	}
	if body.Body.Set && body.Body.Value == nil {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}
	novelID, ok := s.bibleWriteNovel(w, r, u, chi.URLParam(r, "slug"))
	if !ok {
		return
	}
	id := chi.URLParam(r, "id")
	if !uuidRe.MatchString(id) {
		writeError(w, http.StatusNotFound, "document_not_found")
		return
	}
	current, err := scanDocument(s.pool.QueryRow(r.Context(),
		`SELECT `+documentCols+` FROM novel_documents
		  WHERE id = $1 AND novel_id = $2`, id, novelID))
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "document_not_found")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	if body.Kind.Set {
		current.Kind = normalizeDocumentKind(*body.Kind.Value)
	}
	if body.Title.Set {
		current.Title = strings.TrimSpace(*body.Title.Value)
	}
	if body.Body.Set {
		normalized, bodyOK := normalizeDocumentBody(current.Kind, string(*body.Body.Value))
		if !bodyOK {
			writeError(w, http.StatusBadRequest, "invalid_body")
			return
		}
		current.Body = normalized
	} else if body.Kind.Set {
		// Kind changed without a new body: the stored body must fit
		// the new kind's format.
		if _, bodyOK := normalizeDocumentBody(current.Kind, current.Body); !bodyOK {
			writeError(w, http.StatusBadRequest, "invalid_body")
			return
		}
	}
	if !validDocumentFields(current.Kind, current.Title, current.Body) {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}
	doc, err := scanDocument(s.pool.QueryRow(r.Context(),
		`UPDATE novel_documents
		    SET kind = $3, title = $4, body = $5, updated_at = now()
		  WHERE id = $1 AND novel_id = $2
		  RETURNING `+documentCols,
		id, novelID, current.Kind, current.Title, current.Body))
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "document_not_found")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"document": doc})
}

func (s *server) deleteDocument(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	novelID, ok := s.bibleWriteNovel(w, r, u, chi.URLParam(r, "slug"))
	if !ok {
		return
	}
	id := chi.URLParam(r, "id")
	if !uuidRe.MatchString(id) {
		writeError(w, http.StatusNotFound, "document_not_found")
		return
	}
	tag, err := s.pool.Exec(r.Context(),
		`DELETE FROM novel_documents WHERE id = $1 AND novel_id = $2`,
		id, novelID)
	if err != nil {
		s.serverError(w, err)
		return
	}
	if tag.RowsAffected() == 0 {
		writeError(w, http.StatusNotFound, "document_not_found")
		return
	}
	w.WriteHeader(http.StatusNoContent)
}
