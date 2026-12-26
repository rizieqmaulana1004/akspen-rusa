package app

// AKSPEN RUSA Tools Bahasa Asing tahap 1 (000121): flashcard
// SRS pribadi + catatan kosakata pribadi member. Jadwal ulasan
// SM-2 sederhana dihitung server (client hanya mengirim nilai
// ingatan 0-5), jadi due queue tidak bisa dimanipulasi dari
// browser. Semua endpoint member login (requireAuth di
// server.go) dan hanya menyentuh baris milik sendiri: kartu/
// catatan orang lain menjawab 404, bukan 403, supaya
// keberadaannya tidak bocor. Mutasi diaudit ke admin_audit_log
// dalam transaksi yang sama (tanpa isi kata/catatan member).
//
// Kontrak API (semua di bawah /api/v1):
//   POST   /akspen-flashcards            201 {card}
//          {language, word, meaning, example?, note?, source?}
//          409 flashcard_exists bila kata+ bahasa sama sudah ada,
//          409 flashcard_limit_reached bila kuota kartu penuh.
//   GET    /akspen-flashcards?language=&q=&due=1&limit=
//          {cards:[...], due_count, total}; due=1 hanya yang
//          jatuh tempo, urut due_at terawal (antrean ulasan).
//   PATCH  /akspen-flashcards/{id}       {language?, word?,
//          meaning?, example?, note?} -> {card}
//   DELETE /akspen-flashcards/{id}       {ok:true}
//   POST   /akspen-flashcards/{id}/review {grade:0..5} -> {card}
//   POST   /akspen-vocab-notes           201 {note}
//          {language?, title, body?}
//   GET    /akspen-vocab-notes?language=&q= {notes:[...]}
//   PATCH  /akspen-vocab-notes/{id}      {language?, title?, body?}
//   DELETE /akspen-vocab-notes/{id}      {ok:true}

import (
	"context"
	"errors"
	"math"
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

const (
	akspenFlashcardMaxPerUser = 2000
	akspenVocabNoteMaxPerUser = 500
	akspenFlashcardListMax    = 200
)

var akspenLanguageRe = regexp.MustCompile(
	`^[a-z]{2,3}(-[A-Za-z]{2,4})?$`)

var akspenFlashcardSources = map[string]bool{
	"manual": true, "kamus": true, "fonetik": true,
	"konjugasi": true,
}

type akspenFlashcard struct {
	ID             string     `json:"id"`
	Language       string     `json:"language"`
	Word           string     `json:"word"`
	Meaning        string     `json:"meaning"`
	Example        string     `json:"example"`
	Note           string     `json:"note"`
	Source         string     `json:"source"`
	Deck           string     `json:"deck"`
	CardType       string     `json:"card_type"`
	Repetitions    int        `json:"repetitions"`
	EaseFactor     float64    `json:"ease_factor"`
	IntervalDays   int        `json:"interval_days"`
	Lapses         int        `json:"lapses"`
	DueAt          time.Time  `json:"due_at"`
	LastReviewedAt *time.Time `json:"last_reviewed_at"`
	CreatedAt      time.Time  `json:"created_at"`
	UpdatedAt      time.Time  `json:"updated_at"`
}

type akspenVocabNote struct {
	ID        string    `json:"id"`
	Language  string    `json:"language"`
	Title     string    `json:"title"`
	Body      string    `json:"body"`
	CreatedAt time.Time `json:"created_at"`
	UpdatedAt time.Time `json:"updated_at"`
}

// ---- Validasi + SM-2 murni (diuji unit) -------------------------------

type akspenFlashcardInput struct {
	Language string
	Word     string
	Meaning  string
	Example  string
	Note     string
	Source   string
	Deck     string
	CardType string
}

func validateAkspenFlashcardInput(in *akspenFlashcardInput) string {
	in.Language = strings.TrimSpace(in.Language)
	if in.Language == "" {
		in.Language = "en"
	}
	if !akspenLanguageRe.MatchString(in.Language) {
		return "invalid_language"
	}
	in.Word = strings.TrimSpace(in.Word)
	if in.Word == "" || utf8.RuneCountInString(in.Word) > 120 {
		return "invalid_word"
	}
	in.Meaning = strings.TrimSpace(in.Meaning)
	if in.Meaning == "" || utf8.RuneCountInString(in.Meaning) > 500 {
		return "invalid_meaning"
	}
	in.Example = strings.TrimSpace(in.Example)
	if utf8.RuneCountInString(in.Example) > 500 {
		return "invalid_example"
	}
	in.Note = strings.TrimSpace(in.Note)
	if utf8.RuneCountInString(in.Note) > 1000 {
		return "invalid_note"
	}
	in.Source = strings.TrimSpace(in.Source)
	if in.Source == "" {
		in.Source = "manual"
	}
	if !akspenFlashcardSources[in.Source] {
		return "invalid_source"
	}
	in.Deck = strings.TrimSpace(in.Deck)
	if in.Deck == "" {
		in.Deck = "Umum"
	}
	if utf8.RuneCountInString(in.Deck) > 80 {
		return "invalid_deck"
	}
	in.CardType = strings.TrimSpace(in.CardType)
	if in.CardType == "" {
		in.CardType = "basic"
	}
	if in.CardType != "basic" && in.CardType != "cloze" {
		return "invalid_card_type"
	}
	// Cloze: bagian rumpang ditandai {{...}} di kata/contoh,
	// mis. "Ibu pergi ke {{pasar}}." Tanpa penanda = bukan cloze.
	if in.CardType == "cloze" &&
		!strings.Contains(in.Word+in.Example, "{{") {
		return "invalid_cloze"
	}
	return ""
}

// clozePrompt menyembunyikan {{...}} jadi [...] buat sisi
// depan kartu cloze; clozeAnswer membuka penandanya.
func clozePrompt(text string) string {
	for {
		i := strings.Index(text, "{{")
		j := strings.Index(text, "}}")
		if i < 0 || j < i {
			return text
		}
		text = text[:i] + "[...]" + text[j+2:]
	}
}

func clozeAnswer(text string) string {
	text = strings.ReplaceAll(text, "{{", "")
	return strings.ReplaceAll(text, "}}", "")
}

// srsDailyRemaining: sisa jatah hari ini (0 = batas tercapai,
// limit 0 di settings berarti tanpa batas? Tidak: 0 = tidak
// ada kartu baru/ulasan hari ini, pilihan sadar member).
func srsDailyRemaining(limit, usedToday int) int {
	if limit-usedToday < 0 {
		return 0
	}
	return limit - usedToday
}

func validateAkspenVocabNoteInput(language, title, body *string) string {
	*language = strings.TrimSpace(*language)
	if *language == "" {
		*language = "en"
	}
	if !akspenLanguageRe.MatchString(*language) {
		return "invalid_language"
	}
	*title = strings.TrimSpace(*title)
	if *title == "" || utf8.RuneCountInString(*title) > 160 {
		return "invalid_title"
	}
	*body = strings.TrimSpace(*body)
	if utf8.RuneCountInString(*body) > 5000 {
		return "invalid_body"
	}
	return ""
}

// akspenSM2State keadaan jadwal satu kartu sesudah ulasan.
type akspenSM2State struct {
	Repetitions  int
	EaseFactor   float64
	IntervalDays int
	Lapses       int
}

// akspenSM2Review menerapkan SM-2 klasik: grade < 3 = lupa
// (repetitions reset, ulas lagi besok, lapses naik), grade
// >= 3 jedanya 1 hari -> 6 hari -> interval x ease factor.
// Ease factor selalu diperbarui, dibatasi 1.3..2.8.
func akspenSM2Review(cur akspenSM2State, grade int) akspenSM2State {
	if grade < 0 {
		grade = 0
	}
	if grade > 5 {
		grade = 5
	}
	next := cur
	diff := float64(5 - grade)
	next.EaseFactor = cur.EaseFactor +
		(0.1 - diff*(0.08+diff*0.02))
	if next.EaseFactor < 1.3 {
		next.EaseFactor = 1.3
	}
	if next.EaseFactor > 2.8 {
		next.EaseFactor = 2.8
	}
	// Dua desimal saja: nilai float panjang tidak berguna di UI
	// dan bikin perbandingan test rapuh.
	next.EaseFactor = math.Round(next.EaseFactor*100) / 100
	if grade < 3 {
		next.Repetitions = 0
		next.IntervalDays = 1
		next.Lapses = cur.Lapses + 1
		return next
	}
	switch cur.Repetitions {
	case 0:
		next.IntervalDays = 1
	case 1:
		next.IntervalDays = 6
	default:
		next.IntervalDays = int(math.Round(
			float64(cur.IntervalDays) * next.EaseFactor))
		if next.IntervalDays < 1 {
			next.IntervalDays = 1
		}
	}
	next.Repetitions = cur.Repetitions + 1
	return next
}

// ---- Query helpers -----------------------------------------------------

const akspenFlashcardCols = `
	id::text, language, word, meaning, example, note, source,
	deck, card_type,
	repetitions, ease_factor, interval_days, lapses, due_at,
	last_reviewed_at, created_at, updated_at`

func scanAkspenFlashcard(row akspenAnalysisScanner) (akspenFlashcard, error) {
	var card akspenFlashcard
	err := row.Scan(&card.ID, &card.Language, &card.Word,
		&card.Meaning, &card.Example, &card.Note, &card.Source,
		&card.Deck, &card.CardType,
		&card.Repetitions, &card.EaseFactor, &card.IntervalDays,
		&card.Lapses, &card.DueAt, &card.LastReviewedAt,
		&card.CreatedAt, &card.UpdatedAt)
	return card, err
}

const akspenVocabNoteCols = `
	id::text, language, title, body, created_at, updated_at`

func scanAkspenVocabNote(row akspenAnalysisScanner) (akspenVocabNote, error) {
	var note akspenVocabNote
	err := row.Scan(&note.ID, &note.Language, &note.Title,
		&note.Body, &note.CreatedAt, &note.UpdatedAt)
	return note, err
}

func akspenIsUniqueViolation(err error) bool {
	var pgErr *pgconn.PgError
	return errors.As(err, &pgErr) && pgErr.Code == "23505"
}

// flashcardIDParam: id bukan uuid = 404 (bukan 400), sama
// seperti pengajuan analisis: tidak membedakan "tidak ada"
// dari "bukan milikmu".
func flashcardIDParam(w http.ResponseWriter, r *http.Request,
	code string) (string, bool) {
	id := chi.URLParam(r, "id")
	if !uuidRe.MatchString(id) {
		writeError(w, http.StatusNotFound, code)
		return "", false
	}
	return id, true
}

// ---- Flashcard ----------------------------------------------------------

type akspenFlashcardBody struct {
	Language string `json:"language"`
	Word     string `json:"word"`
	Meaning  string `json:"meaning"`
	Example  string `json:"example"`
	Note     string `json:"note"`
	Source   string `json:"source"`
	Deck     string `json:"deck"`
	CardType string `json:"card_type"`
}

// POST /akspen-flashcards
func (s *server) createAkspenFlashcard(w http.ResponseWriter,
	r *http.Request) {
	u, _ := userFromContext(r.Context())
	var body akspenFlashcardBody
	if !decodeStrict(w, r, &body, 32<<10, false) {
		return
	}
	in := akspenFlashcardInput{
		Language: body.Language, Word: body.Word,
		Meaning: body.Meaning, Example: body.Example,
		Note: body.Note, Source: body.Source,
		Deck: body.Deck, CardType: body.CardType,
	}
	if code := validateAkspenFlashcardInput(&in); code != "" {
		writeError(w, http.StatusBadRequest, code)
		return
	}
	ctx := r.Context()
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer func() { _ = tx.Rollback(ctx) }()
	// Kunci baris pemilik supaya hitungan kuota tidak balapan.
	var locked string
	if err := tx.QueryRow(ctx,
		`SELECT id::text FROM users WHERE id = $1 FOR UPDATE`,
		u.ID).Scan(&locked); err != nil {
		s.serverError(w, err)
		return
	}
	var total int
	if err := tx.QueryRow(ctx,
		`SELECT COUNT(*) FROM akspen_flashcards WHERE user_id = $1`,
		u.ID).Scan(&total); err != nil {
		s.serverError(w, err)
		return
	}
	if total >= akspenFlashcardMaxPerUser {
		writeErrorFields(w, http.StatusConflict,
			"flashcard_limit_reached",
			map[string]any{"max_cards": akspenFlashcardMaxPerUser})
		return
	}
	card, err := scanAkspenFlashcard(tx.QueryRow(ctx,
		`INSERT INTO akspen_flashcards
		   (user_id, language, word, meaning, example, note, source,
		    deck, card_type)
		 VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
		 RETURNING `+akspenFlashcardCols,
		u.ID, in.Language, in.Word, in.Meaning, in.Example,
		in.Note, in.Source, in.Deck, in.CardType))
	if akspenIsUniqueViolation(err) {
		writeError(w, http.StatusConflict, "flashcard_exists")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	if err := auditAdminTx(ctx, tx, u.ID, "akspen_flashcard.create",
		"akspen_flashcard", card.ID, map[string]any{
			"language": in.Language, "source": in.Source,
		}); err != nil {
		s.serverError(w, err)
		return
	}
	if err := tx.Commit(ctx); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"card": card})
}

// GET /akspen-flashcards?language=&q=&due=1&limit=
func (s *server) listAkspenFlashcards(w http.ResponseWriter,
	r *http.Request) {
	u, _ := userFromContext(r.Context())
	q := r.URL.Query()
	language := strings.TrimSpace(q.Get("language"))
	if language != "" && !akspenLanguageRe.MatchString(language) {
		writeError(w, http.StatusBadRequest, "invalid_language")
		return
	}
	search := strings.TrimSpace(q.Get("q"))
	if utf8.RuneCountInString(search) > 120 {
		writeError(w, http.StatusBadRequest, "invalid_q")
		return
	}
	deck := strings.TrimSpace(q.Get("deck"))
	if utf8.RuneCountInString(deck) > 80 {
		writeError(w, http.StatusBadRequest, "invalid_deck")
		return
	}
	dueOnly := q.Get("due") == "1" || q.Get("due") == "true"
	limit := 100
	if raw := q.Get("limit"); raw != "" {
		n, err := strconv.Atoi(raw)
		if err != nil || n < 1 {
			writeError(w, http.StatusBadRequest, "invalid_limit")
			return
		}
		limit = n
		if limit > akspenFlashcardListMax {
			limit = akspenFlashcardListMax
		}
	}
	ctx := r.Context()
	var total, dueCount int
	if err := s.pool.QueryRow(ctx,
		`SELECT COUNT(*),
		        COUNT(*) FILTER (WHERE due_at <= now())
		   FROM akspen_flashcards WHERE user_id = $1`,
		u.ID).Scan(&total, &dueCount); err != nil {
		s.serverError(w, err)
		return
	}
	order := "created_at DESC, id DESC"
	if dueOnly {
		order = "due_at ASC, id ASC"
	}
	rows, err := s.pool.Query(ctx,
		`SELECT `+akspenFlashcardCols+`
		   FROM akspen_flashcards
		  WHERE user_id = $1
		    AND ($2 = '' OR language = $2)
		    AND ($3 = '' OR word ILIKE '%' || $3 || '%'
		         OR meaning ILIKE '%' || $3 || '%')
		    AND (NOT $4 OR due_at <= now())
		    AND ($6 = '' OR deck = $6)
		  ORDER BY `+order+`
		  LIMIT $5`,
		u.ID, language, search, dueOnly, limit, deck)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer rows.Close()
	cards := []akspenFlashcard{}
	for rows.Next() {
		card, err := scanAkspenFlashcard(rows)
		if err != nil {
			s.serverError(w, err)
			return
		}
		cards = append(cards, card)
	}
	if err := rows.Err(); err != nil {
		s.serverError(w, err)
		return
	}
	// Deck + jatah harian ikut respons supaya UI tidak perlu
	// request tambahan buat filter deck/batas harian.
	decks := []map[string]any{}
	if drows, derr := s.pool.Query(ctx,
		`SELECT deck, COUNT(*),
		        COUNT(*) FILTER (WHERE due_at <= now())
		   FROM akspen_flashcards WHERE user_id = $1
		  GROUP BY deck ORDER BY deck`, u.ID); derr == nil {
		defer drows.Close()
		for drows.Next() {
			var name string
			var n, due int
			if drows.Scan(&name, &n, &due) == nil {
				decks = append(decks, map[string]any{
					"name": name, "total": n, "due": due})
			}
		}
	}
	settings, usedNew, usedReview := s.srsDailyState(ctx, u.ID)
	writeJSON(w, http.StatusOK, map[string]any{
		"cards": cards, "due_count": dueCount, "total": total,
		"decks": decks,
		"daily": map[string]any{
			"new_limit":     settings.DailyNewLimit,
			"review_limit":  settings.DailyReviewLimit,
			"new_used":      usedNew,
			"review_used":   usedReview,
			"new_remaining": srsDailyRemaining(settings.DailyNewLimit, usedNew),
			"review_remaining": srsDailyRemaining(
				settings.DailyReviewLimit, usedReview),
		},
	})
}

// loadOwnFlashcard membaca kartu milik sendiri di dalam tx
// (FOR UPDATE) untuk PATCH/review/hapus.
func loadOwnFlashcardTx(ctx context.Context, tx pgx.Tx,
	userID, id string) (akspenFlashcard, error) {
	return scanAkspenFlashcard(tx.QueryRow(ctx,
		`SELECT `+akspenFlashcardCols+`
		   FROM akspen_flashcards
		  WHERE id = $1 AND user_id = $2 FOR UPDATE`, id, userID))
}

// PATCH /akspen-flashcards/{id}
func (s *server) updateAkspenFlashcard(w http.ResponseWriter,
	r *http.Request) {
	u, _ := userFromContext(r.Context())
	id, ok := flashcardIDParam(w, r, "flashcard_not_found")
	if !ok {
		return
	}
	var body struct {
		Language optional[string] `json:"language"`
		Word     optional[string] `json:"word"`
		Meaning  optional[string] `json:"meaning"`
		Example  optional[string] `json:"example"`
		Note     optional[string] `json:"note"`
		Deck     optional[string] `json:"deck"`
		CardType optional[string] `json:"card_type"`
	}
	if !decodeStrict(w, r, &body, 32<<10, false) {
		return
	}
	ctx := r.Context()
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer func() { _ = tx.Rollback(ctx) }()
	card, err := loadOwnFlashcardTx(ctx, tx, u.ID, id)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "flashcard_not_found")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	in := akspenFlashcardInput{
		Language: card.Language, Word: card.Word,
		Meaning: card.Meaning, Example: card.Example,
		Note: card.Note, Source: card.Source,
		Deck: card.Deck, CardType: card.CardType,
	}
	apply := func(o optional[string], dst *string) bool {
		if !o.Set {
			return true
		}
		if o.Value == nil {
			return false
		}
		*dst = *o.Value
		return true
	}
	if !apply(body.Language, &in.Language) ||
		!apply(body.Word, &in.Word) ||
		!apply(body.Meaning, &in.Meaning) ||
		!apply(body.Example, &in.Example) ||
		!apply(body.Note, &in.Note) ||
		!apply(body.Deck, &in.Deck) ||
		!apply(body.CardType, &in.CardType) {
		writeError(w, http.StatusBadRequest, "invalid_flashcard")
		return
	}
	if code := validateAkspenFlashcardInput(&in); code != "" {
		writeError(w, http.StatusBadRequest, code)
		return
	}
	updated, err := scanAkspenFlashcard(tx.QueryRow(ctx,
		`UPDATE akspen_flashcards
		    SET language = $3, word = $4, meaning = $5,
		        example = $6, note = $7, deck = $8,
		        card_type = $9, updated_at = now()
		  WHERE id = $1 AND user_id = $2
		  RETURNING `+akspenFlashcardCols,
		id, u.ID, in.Language, in.Word, in.Meaning, in.Example,
		in.Note, in.Deck, in.CardType))
	if akspenIsUniqueViolation(err) {
		writeError(w, http.StatusConflict, "flashcard_exists")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	if err := auditAdminTx(ctx, tx, u.ID, "akspen_flashcard.update",
		"akspen_flashcard", id, map[string]any{
			"language": in.Language,
		}); err != nil {
		s.serverError(w, err)
		return
	}
	if err := tx.Commit(ctx); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"card": updated})
}

// DELETE /akspen-flashcards/{id}
func (s *server) deleteAkspenFlashcard(w http.ResponseWriter,
	r *http.Request) {
	u, _ := userFromContext(r.Context())
	id, ok := flashcardIDParam(w, r, "flashcard_not_found")
	if !ok {
		return
	}
	ctx := r.Context()
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer func() { _ = tx.Rollback(ctx) }()
	tag, err := tx.Exec(ctx,
		`DELETE FROM akspen_flashcards
		  WHERE id = $1 AND user_id = $2`, id, u.ID)
	if err != nil {
		s.serverError(w, err)
		return
	}
	if tag.RowsAffected() == 0 {
		writeError(w, http.StatusNotFound, "flashcard_not_found")
		return
	}
	if err := auditAdminTx(ctx, tx, u.ID, "akspen_flashcard.delete",
		"akspen_flashcard", id, map[string]any{}); err != nil {
		s.serverError(w, err)
		return
	}
	if err := tx.Commit(ctx); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

// POST /akspen-flashcards/{id}/review {grade:0..5}
func (s *server) reviewAkspenFlashcard(w http.ResponseWriter,
	r *http.Request) {
	u, _ := userFromContext(r.Context())
	id, ok := flashcardIDParam(w, r, "flashcard_not_found")
	if !ok {
		return
	}
	var body struct {
		Grade *int `json:"grade"`
	}
	if !decodeStrict(w, r, &body, 4<<10, false) {
		return
	}
	if body.Grade == nil || *body.Grade < 0 || *body.Grade > 5 {
		writeError(w, http.StatusBadRequest, "invalid_grade")
		return
	}
	ctx := r.Context()
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer func() { _ = tx.Rollback(ctx) }()
	card, err := loadOwnFlashcardTx(ctx, tx, u.ID, id)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "flashcard_not_found")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	// Batas harian: kartu baru (belum pernah diulas) memakai
	// jatah new, sisanya jatah review. Tercapai = 429 jelas,
	// jadwal kartu tidak berubah.
	wasNew := card.LastReviewedAt == nil
	settings, usedNew, usedReview := s.srsDailyStateTx(ctx, tx, u.ID)
	if wasNew && srsDailyRemaining(settings.DailyNewLimit, usedNew) == 0 {
		writeError(w, http.StatusTooManyRequests, "srs_daily_new_limit")
		return
	}
	if !wasNew &&
		srsDailyRemaining(settings.DailyReviewLimit, usedReview) == 0 {
		writeError(w, http.StatusTooManyRequests, "srs_daily_review_limit")
		return
	}
	next := akspenSM2Review(akspenSM2State{
		Repetitions: card.Repetitions, EaseFactor: card.EaseFactor,
		IntervalDays: card.IntervalDays, Lapses: card.Lapses,
	}, *body.Grade)
	updated, err := scanAkspenFlashcard(tx.QueryRow(ctx,
		`UPDATE akspen_flashcards
		    SET repetitions = $3, ease_factor = $4,
		        interval_days = $5, lapses = $6,
		        due_at = now() + ($5 || ' days')::interval,
		        last_reviewed_at = now(), updated_at = now()
		  WHERE id = $1 AND user_id = $2
		  RETURNING `+akspenFlashcardCols,
		id, u.ID, next.Repetitions, next.EaseFactor,
		next.IntervalDays, next.Lapses))
	if err != nil {
		s.serverError(w, err)
		return
	}
	if _, err := tx.Exec(ctx,
		`INSERT INTO akspen_flashcard_reviews
		   (user_id, card_id, grade, was_new)
		 VALUES ($1,$2,$3,$4)`,
		u.ID, id, *body.Grade, wasNew); err != nil {
		s.serverError(w, err)
		return
	}
	if err := auditAdminTx(ctx, tx, u.ID, "akspen_flashcard.review",
		"akspen_flashcard", id, map[string]any{
			"grade": *body.Grade, "interval_days": next.IntervalDays,
		}); err != nil {
		s.serverError(w, err)
		return
	}
	if err := tx.Commit(ctx); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"card": updated})
}

// ---- Catatan kosakata ---------------------------------------------------

// POST /akspen-vocab-notes
func (s *server) createAkspenVocabNote(w http.ResponseWriter,
	r *http.Request) {
	u, _ := userFromContext(r.Context())
	var body struct {
		Language string `json:"language"`
		Title    string `json:"title"`
		Body     string `json:"body"`
	}
	if !decodeStrict(w, r, &body, 64<<10, false) {
		return
	}
	if code := validateAkspenVocabNoteInput(
		&body.Language, &body.Title, &body.Body); code != "" {
		writeError(w, http.StatusBadRequest, code)
		return
	}
	ctx := r.Context()
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer func() { _ = tx.Rollback(ctx) }()
	var locked string
	if err := tx.QueryRow(ctx,
		`SELECT id::text FROM users WHERE id = $1 FOR UPDATE`,
		u.ID).Scan(&locked); err != nil {
		s.serverError(w, err)
		return
	}
	var total int
	if err := tx.QueryRow(ctx,
		`SELECT COUNT(*) FROM akspen_vocab_notes WHERE user_id = $1`,
		u.ID).Scan(&total); err != nil {
		s.serverError(w, err)
		return
	}
	if total >= akspenVocabNoteMaxPerUser {
		writeErrorFields(w, http.StatusConflict,
			"vocab_note_limit_reached",
			map[string]any{"max_notes": akspenVocabNoteMaxPerUser})
		return
	}
	note, err := scanAkspenVocabNote(tx.QueryRow(ctx,
		`INSERT INTO akspen_vocab_notes (user_id, language, title, body)
		 VALUES ($1,$2,$3,$4)
		 RETURNING `+akspenVocabNoteCols,
		u.ID, body.Language, body.Title, body.Body))
	if err != nil {
		s.serverError(w, err)
		return
	}
	if err := auditAdminTx(ctx, tx, u.ID, "akspen_vocab_note.create",
		"akspen_vocab_note", note.ID, map[string]any{
			"language": body.Language,
		}); err != nil {
		s.serverError(w, err)
		return
	}
	if err := tx.Commit(ctx); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"note": note})
}

// GET /akspen-vocab-notes?language=&q=
func (s *server) listAkspenVocabNotes(w http.ResponseWriter,
	r *http.Request) {
	u, _ := userFromContext(r.Context())
	q := r.URL.Query()
	language := strings.TrimSpace(q.Get("language"))
	if language != "" && !akspenLanguageRe.MatchString(language) {
		writeError(w, http.StatusBadRequest, "invalid_language")
		return
	}
	search := strings.TrimSpace(q.Get("q"))
	if utf8.RuneCountInString(search) > 120 {
		writeError(w, http.StatusBadRequest, "invalid_q")
		return
	}
	rows, err := s.pool.Query(r.Context(),
		`SELECT `+akspenVocabNoteCols+`
		   FROM akspen_vocab_notes
		  WHERE user_id = $1
		    AND ($2 = '' OR language = $2)
		    AND ($3 = '' OR title ILIKE '%' || $3 || '%'
		         OR body ILIKE '%' || $3 || '%')
		  ORDER BY created_at DESC, id DESC
		  LIMIT 200`,
		u.ID, language, search)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer rows.Close()
	notes := []akspenVocabNote{}
	for rows.Next() {
		note, err := scanAkspenVocabNote(rows)
		if err != nil {
			s.serverError(w, err)
			return
		}
		notes = append(notes, note)
	}
	if err := rows.Err(); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"notes": notes})
}

// PATCH /akspen-vocab-notes/{id}
func (s *server) updateAkspenVocabNote(w http.ResponseWriter,
	r *http.Request) {
	u, _ := userFromContext(r.Context())
	id, ok := flashcardIDParam(w, r, "vocab_note_not_found")
	if !ok {
		return
	}
	var body struct {
		Language optional[string] `json:"language"`
		Title    optional[string] `json:"title"`
		Body     optional[string] `json:"body"`
	}
	if !decodeStrict(w, r, &body, 64<<10, false) {
		return
	}
	ctx := r.Context()
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer func() { _ = tx.Rollback(ctx) }()
	note, err := scanAkspenVocabNote(tx.QueryRow(ctx,
		`SELECT `+akspenVocabNoteCols+`
		   FROM akspen_vocab_notes
		  WHERE id = $1 AND user_id = $2 FOR UPDATE`, id, u.ID))
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "vocab_note_not_found")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	language, title, noteBody := note.Language, note.Title, note.Body
	apply := func(o optional[string], dst *string) bool {
		if !o.Set {
			return true
		}
		if o.Value == nil {
			return false
		}
		*dst = *o.Value
		return true
	}
	if !apply(body.Language, &language) ||
		!apply(body.Title, &title) ||
		!apply(body.Body, &noteBody) {
		writeError(w, http.StatusBadRequest, "invalid_vocab_note")
		return
	}
	if code := validateAkspenVocabNoteInput(
		&language, &title, &noteBody); code != "" {
		writeError(w, http.StatusBadRequest, code)
		return
	}
	updated, err := scanAkspenVocabNote(tx.QueryRow(ctx,
		`UPDATE akspen_vocab_notes
		    SET language = $3, title = $4, body = $5,
		        updated_at = now()
		  WHERE id = $1 AND user_id = $2
		  RETURNING `+akspenVocabNoteCols,
		id, u.ID, language, title, noteBody))
	if err != nil {
		s.serverError(w, err)
		return
	}
	if err := auditAdminTx(ctx, tx, u.ID, "akspen_vocab_note.update",
		"akspen_vocab_note", id, map[string]any{
			"language": language,
		}); err != nil {
		s.serverError(w, err)
		return
	}
	if err := tx.Commit(ctx); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"note": updated})
}

// DELETE /akspen-vocab-notes/{id}
func (s *server) deleteAkspenVocabNote(w http.ResponseWriter,
	r *http.Request) {
	u, _ := userFromContext(r.Context())
	id, ok := flashcardIDParam(w, r, "vocab_note_not_found")
	if !ok {
		return
	}
	ctx := r.Context()
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer func() { _ = tx.Rollback(ctx) }()
	tag, err := tx.Exec(ctx,
		`DELETE FROM akspen_vocab_notes
		  WHERE id = $1 AND user_id = $2`, id, u.ID)
	if err != nil {
		s.serverError(w, err)
		return
	}
	if tag.RowsAffected() == 0 {
		writeError(w, http.StatusNotFound, "vocab_note_not_found")
		return
	}
	if err := auditAdminTx(ctx, tx, u.ID, "akspen_vocab_note.delete",
		"akspen_vocab_note", id, map[string]any{}); err != nil {
		s.serverError(w, err)
		return
	}
	if err := tx.Commit(ctx); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}
