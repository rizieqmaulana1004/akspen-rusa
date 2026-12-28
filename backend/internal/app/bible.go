package app

// Tokoh & Kata: the author's private notebook for a novel — only
// characters and frequently used words/terms (Maulana, 2026-12-13;
// legacy setting/lore/item/faction entries read back as terms),
// referenced from chapter bodies as [[bible:<uuid>|Name]] tokens.
//
// Authz: the novel owner or staff get full CRUD. A worker holding an
// ACTIVE editor or translation contract on the novel — as the source
// novel (novel_id) or as the translated novel (translated_novel_id) —
// may READ the bible (they need the lore to edit/translate) but every
// write is 403. Everyone else is 403; an unknown novel/entry is 404.
// Note the contracts table spells the translator type 'translation'.

import (
	"errors"
	"net/http"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"
)

var bibleKinds = map[string]bool{"character": true, "term": true}

// normalizeBibleKind maps legacy kinds (setting/lore/item/faction,
// pre-000015 rows or old clients) to "term" so nothing is lost when
// @ was narrowed to characters + frequent words. Unknown kinds pass
// through unchanged and fail validation.
func normalizeBibleKind(kind string) string {
	switch kind {
	case "setting", "lore", "item", "faction":
		return "term"
	}
	return kind
}

type bibleEntry struct {
	ID        string    `json:"id"`
	NovelID   string    `json:"novel_id"`
	Kind      string    `json:"kind"`
	Name      string    `json:"name"`
	Summary   string    `json:"summary"`
	Details   string    `json:"details"`
	CreatedBy string    `json:"created_by"`
	CreatedAt time.Time `json:"created_at"`
	UpdatedAt time.Time `json:"updated_at"`
}

const bibleEntryCols = `id::text, novel_id::text, kind, name, summary,
	details, created_by::text, created_at, updated_at`

func scanBibleEntry(row pgx.Row) (bibleEntry, error) {
	var e bibleEntry
	err := row.Scan(&e.ID, &e.NovelID, &e.Kind, &e.Name, &e.Summary,
		&e.Details, &e.CreatedBy, &e.CreatedAt, &e.UpdatedAt)
	e.Kind = normalizeBibleKind(e.Kind)
	return e, err
}

// bibleNovel resolves the novel slug and the caller's bible access:
// canWrite for owner/staff, read-only for an actively contracted editor
// or translator. Writes the error and returns ok=false when denied.
func (s *server) bibleNovel(w http.ResponseWriter, r *http.Request, u user, slug string) (novelID string, canWrite, ok bool) {
	var authorID string
	err := s.pool.QueryRow(r.Context(),
		`SELECT id::text, author_id::text FROM novels
		  WHERE slug = $1 AND deleted_at IS NULL`, slug).
		Scan(&novelID, &authorID)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "novel_not_found")
		return "", false, false
	}
	if err != nil {
		s.serverError(w, err)
		return "", false, false
	}
	if authorID == u.ID || isAdmin(u) {
		return novelID, true, true
	}
	var contracted bool
	err = s.pool.QueryRow(r.Context(),
		`SELECT EXISTS (SELECT 1 FROM contracts
		                 WHERE (novel_id = $1 OR translated_novel_id = $1)
		                   AND worker_id = $2 AND status = 'active'
		                   AND type IN ('editor', 'translation'))`,
		novelID, u.ID).Scan(&contracted)
	if err != nil {
		s.serverError(w, err)
		return "", false, false
	}
	if !contracted {
		writeError(w, http.StatusForbidden, "forbidden")
		return "", false, false
	}
	return novelID, false, true
}

// bibleWriteNovel is bibleNovel plus the write gate: contracted
// editors/translators get 403 on every mutation.
func (s *server) bibleWriteNovel(w http.ResponseWriter, r *http.Request, u user, slug string) (string, bool) {
	novelID, canWrite, ok := s.bibleNovel(w, r, u, slug)
	if !ok {
		return "", false
	}
	if !canWrite {
		writeError(w, http.StatusForbidden, "forbidden")
		return "", false
	}
	return novelID, true
}

func validBibleFields(kind, name, summary, details string) bool {
	return bibleKinds[kind] &&
		utf8.RuneCountInString(name) >= 1 &&
		utf8.RuneCountInString(name) <= 120 &&
		utf8.RuneCountInString(summary) <= 500 &&
		utf8.RuneCountInString(details) <= 10000
}

// GET /author/novels/{slug}/bible — Tokoh & Kata satu karya.
// Query opsional: ?kind=character|term, ?q=teks (cari nama/
// ringkasan, untuk autocomplete @), ?limit=1..200 (default tanpa
// batas, perilaku lama). Tanpa query = semua entri seperti dulu.
func (s *server) listBibleEntries(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	kind := strings.ToLower(strings.TrimSpace(r.URL.Query().Get("kind")))
	if kind != "" {
		kind = normalizeBibleKind(kind)
		if !bibleKinds[kind] {
			writeError(w, http.StatusBadRequest, "invalid_kind")
			return
		}
	}
	search := strings.TrimSpace(r.URL.Query().Get("q"))
	if utf8.RuneCountInString(search) > 100 {
		writeError(w, http.StatusBadRequest, "invalid_q")
		return
	}
	limit := 0
	if raw := r.URL.Query().Get("limit"); raw != "" {
		parsed, err := strconv.Atoi(raw)
		if err != nil || parsed < 1 {
			writeError(w, http.StatusBadRequest, "invalid_limit")
			return
		}
		limit = parsed
		if limit > 200 {
			limit = 200
		}
	}
	novelID, _, ok := s.bibleNovel(w, r, u, chi.URLParam(r, "slug"))
	if !ok {
		return
	}
	likeSearch := strings.NewReplacer(`\`, `\\`, `%`, `\%`, `_`, `\_`).Replace(search)
	rows, err := s.pool.Query(r.Context(),
		`SELECT `+bibleEntryCols+` FROM bible_entries
		  WHERE novel_id = $1
		    AND ($2 = '' OR kind = $2)
		    AND ($3 = '' OR name ILIKE '%' || $3 || '%'
		         OR summary ILIKE '%' || $3 || '%')
		  ORDER BY kind, lower(name), created_at
		  LIMIT NULLIF($4, 0)`, novelID, kind, likeSearch, limit)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer rows.Close()
	entries := []bibleEntry{}
	for rows.Next() {
		e, err := scanBibleEntry(rows)
		if err != nil {
			s.serverError(w, err)
			return
		}
		entries = append(entries, e)
	}
	if err := rows.Err(); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"entries": entries})
}

type createBibleEntryBody struct {
	Kind    string `json:"kind"`
	Name    string `json:"name"`
	Summary string `json:"summary"`
	Details string `json:"details"`
}

func (s *server) createBibleEntry(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	var body createBibleEntryBody
	if !decodeStrict(w, r, &body, 65536, false) {
		return
	}
	body.Kind = normalizeBibleKind(strings.ToLower(strings.TrimSpace(body.Kind)))
	body.Name = strings.TrimSpace(body.Name)
	body.Summary = strings.TrimSpace(body.Summary)
	body.Details = strings.TrimSpace(body.Details)
	if !validBibleFields(body.Kind, body.Name, body.Summary, body.Details) {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}
	novelID, ok := s.bibleWriteNovel(w, r, u, chi.URLParam(r, "slug"))
	if !ok {
		return
	}
	entry, err := scanBibleEntry(s.pool.QueryRow(r.Context(),
		`INSERT INTO bible_entries
		   (novel_id, kind, name, summary, details, created_by)
		 VALUES ($1, $2, $3, $4, $5, $6)
		 RETURNING `+bibleEntryCols,
		novelID, body.Kind, body.Name, body.Summary, body.Details, u.ID))
	if err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"entry": entry})
}

// patchBibleEntryBody: optional[T] (admin.go) so an explicit null is
// rejected instead of being mistaken for "field omitted".
type patchBibleEntryBody struct {
	Kind    optional[string] `json:"kind"`
	Name    optional[string] `json:"name"`
	Summary optional[string] `json:"summary"`
	Details optional[string] `json:"details"`
}

func (s *server) patchBibleEntry(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	var body patchBibleEntryBody
	if !decodeStrict(w, r, &body, 65536, false) {
		return
	}
	if !body.Kind.Set && !body.Name.Set && !body.Summary.Set && !body.Details.Set {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}
	for _, o := range []optional[string]{body.Kind, body.Name, body.Summary, body.Details} {
		if o.Set && o.Value == nil {
			writeError(w, http.StatusBadRequest, "invalid_body")
			return
		}
	}
	novelID, ok := s.bibleWriteNovel(w, r, u, chi.URLParam(r, "slug"))
	if !ok {
		return
	}
	id := chi.URLParam(r, "id")
	if !uuidRe.MatchString(id) {
		writeError(w, http.StatusNotFound, "bible_entry_not_found")
		return
	}
	current, err := scanBibleEntry(s.pool.QueryRow(r.Context(),
		`SELECT `+bibleEntryCols+` FROM bible_entries
		  WHERE id = $1 AND novel_id = $2`, id, novelID))
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "bible_entry_not_found")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	if body.Kind.Set {
		current.Kind = normalizeBibleKind(strings.ToLower(strings.TrimSpace(*body.Kind.Value)))
	}
	if body.Name.Set {
		current.Name = strings.TrimSpace(*body.Name.Value)
	}
	if body.Summary.Set {
		current.Summary = strings.TrimSpace(*body.Summary.Value)
	}
	if body.Details.Set {
		current.Details = strings.TrimSpace(*body.Details.Value)
	}
	if !validBibleFields(current.Kind, current.Name, current.Summary, current.Details) {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}
	entry, err := scanBibleEntry(s.pool.QueryRow(r.Context(),
		`UPDATE bible_entries
		    SET kind = $3, name = $4, summary = $5, details = $6,
		        updated_at = now()
		  WHERE id = $1 AND novel_id = $2
		  RETURNING `+bibleEntryCols,
		id, novelID, current.Kind, current.Name, current.Summary, current.Details))
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "bible_entry_not_found")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"entry": entry})
}

func (s *server) deleteBibleEntry(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	novelID, ok := s.bibleWriteNovel(w, r, u, chi.URLParam(r, "slug"))
	if !ok {
		return
	}
	id := chi.URLParam(r, "id")
	if !uuidRe.MatchString(id) {
		writeError(w, http.StatusNotFound, "bible_entry_not_found")
		return
	}
	tag, err := s.pool.Exec(r.Context(),
		`DELETE FROM bible_entries WHERE id = $1 AND novel_id = $2`,
		id, novelID)
	if err != nil {
		s.serverError(w, err)
		return
	}
	if tag.RowsAffected() == 0 {
		writeError(w, http.StatusNotFound, "bible_entry_not_found")
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// --- Tokoh per karya (000131) ----------------------------------------
//
// Daftar tokoh satu karya = bible_entries kind='character' yang
// sama persis dengan Tokoh & Kata: tidak ada tabel baru, data
// tokoh lama langsung tampil di sini dan sebaliknya, token
// [[bible:<id>|<nama>]] di isi bab tetap menunjuk baris yang sama.
// Endpoint khusus tokoh supaya Worldbuilding Studio + autocomplete
// @ di editor bab tidak perlu menyaring kind sendiri. Authz dan
// validasi sama dengan bible (owner/staff tulis, editor/translator
// kontrak aktif baca saja, orang lain 403). Entri kind='term'
// tidak pernah tampil/terubah lewat sini (404 character_not_found).

// characterJSON adalah bibleEntry tokoh + token mention siap
// sisip untuk autocomplete @.
type characterJSON struct {
	bibleEntry
	Mention string `json:"mention"`
}

func toCharacterJSON(e bibleEntry) characterJSON {
	// Nama token tidak boleh memecah format [[bible:id|nama]].
	name := strings.NewReplacer("|", " ", "[", " ", "]", " ").Replace(e.Name)
	return characterJSON{
		bibleEntry: e,
		Mention:    "[[bible:" + e.ID + "|" + strings.TrimSpace(name) + "]]",
	}
}

// GET /author/novels/{slug}/characters — daftar tokoh karya,
// urut nama. Query opsional ?q=teks (cari nama/ringkasan, buat
// autocomplete @) dan ?limit=1..200 (default semua; autocomplete
// biasanya limit=20).
func (s *server) listCharacters(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	search := strings.TrimSpace(r.URL.Query().Get("q"))
	if utf8.RuneCountInString(search) > 100 {
		writeError(w, http.StatusBadRequest, "invalid_q")
		return
	}
	limit := 0
	if raw := r.URL.Query().Get("limit"); raw != "" {
		parsed, err := strconv.Atoi(raw)
		if err != nil || parsed < 1 {
			writeError(w, http.StatusBadRequest, "invalid_limit")
			return
		}
		limit = parsed
		if limit > 200 {
			limit = 200
		}
	}
	novelID, _, ok := s.bibleNovel(w, r, u, chi.URLParam(r, "slug"))
	if !ok {
		return
	}
	likeSearch := strings.NewReplacer(`\`, `\\`, `%`, `\%`, `_`, `\_`).Replace(search)
	rows, err := s.pool.Query(r.Context(),
		`SELECT `+bibleEntryCols+` FROM bible_entries
		  WHERE novel_id = $1 AND kind = 'character'
		    AND ($2 = '' OR name ILIKE '%' || $2 || '%'
		         OR summary ILIKE '%' || $2 || '%')
		  ORDER BY lower(name), created_at
		  LIMIT NULLIF($3, 0)`, novelID, likeSearch, limit)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer rows.Close()
	characters := []characterJSON{}
	for rows.Next() {
		e, err := scanBibleEntry(rows)
		if err != nil {
			s.serverError(w, err)
			return
		}
		characters = append(characters, toCharacterJSON(e))
	}
	if err := rows.Err(); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"characters": characters})
}

// loadCharacter mengambil satu tokoh karya; entri term/karya lain
// menjawab 404 character_not_found.
func (s *server) loadCharacter(w http.ResponseWriter, r *http.Request, novelID, id string) (bibleEntry, bool) {
	if !uuidRe.MatchString(id) {
		writeError(w, http.StatusNotFound, "character_not_found")
		return bibleEntry{}, false
	}
	entry, err := scanBibleEntry(s.pool.QueryRow(r.Context(),
		`SELECT `+bibleEntryCols+` FROM bible_entries
		  WHERE id = $1 AND novel_id = $2 AND kind = 'character'`,
		id, novelID))
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "character_not_found")
		return bibleEntry{}, false
	}
	if err != nil {
		s.serverError(w, err)
		return bibleEntry{}, false
	}
	return entry, true
}

// GET /author/novels/{slug}/characters/{id}
func (s *server) getCharacter(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	novelID, _, ok := s.bibleNovel(w, r, u, chi.URLParam(r, "slug"))
	if !ok {
		return
	}
	entry, ok := s.loadCharacter(w, r, novelID, chi.URLParam(r, "id"))
	if !ok {
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"character": toCharacterJSON(entry),
	})
}

type createCharacterBody struct {
	Name    string `json:"name"`
	Summary string `json:"summary"`
	Details string `json:"details"`
}

// POST /author/novels/{slug}/characters {name, summary?, details?}
// Nama wajib 1..120, summary <=500, details <=10000 (sama bible).
// Nama sama boleh (data lama pun boleh dobel; tidak ada unik baru).
func (s *server) createCharacter(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	var body createCharacterBody
	if !decodeStrict(w, r, &body, 65536, false) {
		return
	}
	body.Name = strings.TrimSpace(body.Name)
	body.Summary = strings.TrimSpace(body.Summary)
	body.Details = strings.TrimSpace(body.Details)
	if !validBibleFields("character", body.Name, body.Summary, body.Details) {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}
	novelID, ok := s.bibleWriteNovel(w, r, u, chi.URLParam(r, "slug"))
	if !ok {
		return
	}
	entry, err := scanBibleEntry(s.pool.QueryRow(r.Context(),
		`INSERT INTO bible_entries
		   (novel_id, kind, name, summary, details, created_by)
		 VALUES ($1, 'character', $2, $3, $4, $5)
		 RETURNING `+bibleEntryCols,
		novelID, body.Name, body.Summary, body.Details, u.ID))
	if err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{
		"character": toCharacterJSON(entry),
	})
}

type patchCharacterBody struct {
	Name    optional[string] `json:"name"`
	Summary optional[string] `json:"summary"`
	Details optional[string] `json:"details"`
}

// PATCH /author/novels/{slug}/characters/{id} — edit sebagian
// field; kind tidak bisa diubah lewat sini (tokoh tetap tokoh).
func (s *server) patchCharacter(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	var body patchCharacterBody
	if !decodeStrict(w, r, &body, 65536, false) {
		return
	}
	if !body.Name.Set && !body.Summary.Set && !body.Details.Set {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}
	for _, o := range []optional[string]{body.Name, body.Summary, body.Details} {
		if o.Set && o.Value == nil {
			writeError(w, http.StatusBadRequest, "invalid_body")
			return
		}
	}
	novelID, ok := s.bibleWriteNovel(w, r, u, chi.URLParam(r, "slug"))
	if !ok {
		return
	}
	current, ok := s.loadCharacter(w, r, novelID, chi.URLParam(r, "id"))
	if !ok {
		return
	}
	if body.Name.Set {
		current.Name = strings.TrimSpace(*body.Name.Value)
	}
	if body.Summary.Set {
		current.Summary = strings.TrimSpace(*body.Summary.Value)
	}
	if body.Details.Set {
		current.Details = strings.TrimSpace(*body.Details.Value)
	}
	if !validBibleFields("character", current.Name, current.Summary, current.Details) {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}
	entry, err := scanBibleEntry(s.pool.QueryRow(r.Context(),
		`UPDATE bible_entries
		    SET name = $3, summary = $4, details = $5,
		        updated_at = now()
		  WHERE id = $1 AND novel_id = $2 AND kind = 'character'
		  RETURNING `+bibleEntryCols,
		current.ID, novelID, current.Name, current.Summary, current.Details))
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "character_not_found")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"character": toCharacterJSON(entry),
	})
}

// DELETE /author/novels/{slug}/characters/{id} — hapus tokoh.
// Token mention lama di isi bab jadi yatim (frontend menampilkannya
// sebagai teks biasa, sama seperti hapus lewat Tokoh & Kata).
func (s *server) deleteCharacter(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	novelID, ok := s.bibleWriteNovel(w, r, u, chi.URLParam(r, "slug"))
	if !ok {
		return
	}
	id := chi.URLParam(r, "id")
	if !uuidRe.MatchString(id) {
		writeError(w, http.StatusNotFound, "character_not_found")
		return
	}
	tag, err := s.pool.Exec(r.Context(),
		`DELETE FROM bible_entries
		  WHERE id = $1 AND novel_id = $2 AND kind = 'character'`,
		id, novelID)
	if err != nil {
		s.serverError(w, err)
		return
	}
	if tag.RowsAffected() == 0 {
		writeError(w, http.StatusNotFound, "character_not_found")
		return
	}
	w.WriteHeader(http.StatusNoContent)
}
