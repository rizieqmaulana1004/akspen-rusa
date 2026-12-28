package app

// Interaksi member pada novel terbit AKSPEN (000127): like,
// bookmark, rating bintang 1-5, komentar per bab. Memakai tabel
// yang sudah ada — novel_likes (000013), library_entries (000001),
// comments (000011) — rating saja yang tabel baru
// (akspen_novel_ratings). Semua wajib login; menambah interaksi
// hanya pada novel yang sedang published, melepasnya (unlike/
// unbookmark/hapus rating) selalu boleh supaya member bisa
// membersihkan jejaknya walau novel sudah ditarik penulis.

import (
	"errors"
	"math"
	"net/http"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"
)

// --- Like -------------------------------------------------------------
//
// Kontrak kode error untuk frontend: like/rating karya sendiri
// ditolak 403 {"error":"own_novel"} (bukan 500/409), supaya UI
// bisa menampilkan pesan halus ("tidak bisa menyukai karya
// sendiri") tanpa menganggapnya kegagalan jaringan. Like/unlike
// dan rating/hapus-rating idempoten: mengulang aksi yang sama
// menjawab 200 dengan count yang sama, tidak pernah dobel.

func (s *server) likeAkspenNovel(w http.ResponseWriter, r *http.Request) {
	s.setAkspenNovelLike(w, r, true)
}

func (s *server) unlikeAkspenNovel(w http.ResponseWriter, r *http.Request) {
	s.setAkspenNovelLike(w, r, false)
}

func (s *server) setAkspenNovelLike(w http.ResponseWriter, r *http.Request, like bool) {
	viewer, _ := userFromContext(r.Context())
	var row akspenNovelRow
	var ok bool
	if like {
		row, ok = s.akspenNovelForInteraction(w, r)
	} else {
		var found bool
		var err error
		row, found, err = s.loadAkspenNovel(r, chi.URLParam(r, "slug"))
		if err != nil {
			s.serverError(w, err)
			return
		}
		if !found {
			writeError(w, http.StatusNotFound, "novel_not_found")
			return
		}
		ok = true
	}
	if !ok {
		return
	}
	if like && viewer.ID == row.AuthorID {
		writeError(w, http.StatusForbidden, "own_novel")
		return
	}
	var err error
	if like {
		_, err = s.pool.Exec(r.Context(), `
			INSERT INTO novel_likes (user_id, novel_id) VALUES ($1, $2)
			ON CONFLICT (user_id, novel_id) DO NOTHING`, viewer.ID, row.ID)
	} else {
		_, err = s.pool.Exec(r.Context(), `
			DELETE FROM novel_likes WHERE user_id = $1 AND novel_id = $2`,
			viewer.ID, row.ID)
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	var count int64
	if err := s.pool.QueryRow(r.Context(),
		`SELECT COUNT(*) FROM novel_likes WHERE novel_id = $1`,
		row.ID).Scan(&count); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"likes_count": count, "liked_by_me": like,
	})
}

// --- Bookmark ---------------------------------------------------------

func (s *server) bookmarkAkspenNovel(w http.ResponseWriter, r *http.Request) {
	s.setAkspenNovelBookmark(w, r, true)
}

func (s *server) unbookmarkAkspenNovel(w http.ResponseWriter, r *http.Request) {
	s.setAkspenNovelBookmark(w, r, false)
}

func (s *server) setAkspenNovelBookmark(w http.ResponseWriter, r *http.Request, save bool) {
	viewer, _ := userFromContext(r.Context())
	var row akspenNovelRow
	if save {
		var ok bool
		row, ok = s.akspenNovelForInteraction(w, r)
		if !ok {
			return
		}
	} else {
		var found bool
		var err error
		row, found, err = s.loadAkspenNovel(r, chi.URLParam(r, "slug"))
		if err != nil {
			s.serverError(w, err)
			return
		}
		if !found {
			writeError(w, http.StatusNotFound, "novel_not_found")
			return
		}
	}
	var err error
	if save {
		_, err = s.pool.Exec(r.Context(), `
			INSERT INTO library_entries (user_id, novel_id) VALUES ($1, $2)
			ON CONFLICT (user_id, novel_id) DO NOTHING`, viewer.ID, row.ID)
	} else {
		_, err = s.pool.Exec(r.Context(), `
			DELETE FROM library_entries WHERE user_id = $1 AND novel_id = $2`,
			viewer.ID, row.ID)
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"bookmarked": save})
}

// --- Rating 1-5 -------------------------------------------------------

// validAkspenRating: murni, untuk unit test.
func validAkspenRating(rating int) bool { return rating >= 1 && rating <= 5 }

// PUT /akspen-novels/{slug}/rating {rating: 1..5} — satu rating per
// member, PUT ulang mengubahnya. Novel sendiri tidak bisa dirating.
func (s *server) putAkspenNovelRating(w http.ResponseWriter, r *http.Request) {
	viewer, _ := userFromContext(r.Context())
	row, ok := s.akspenNovelForInteraction(w, r)
	if !ok {
		return
	}
	var body struct {
		Rating int `json:"rating"`
	}
	if !decodeStrict(w, r, &body, 1024, false) {
		return
	}
	if !validAkspenRating(body.Rating) {
		writeError(w, http.StatusBadRequest, "invalid_rating")
		return
	}
	if viewer.ID == row.AuthorID {
		writeError(w, http.StatusForbidden, "own_novel")
		return
	}
	if _, err := s.pool.Exec(r.Context(), `
		INSERT INTO akspen_novel_ratings (user_id, novel_id, rating)
		VALUES ($1, $2, $3)
		ON CONFLICT (user_id, novel_id) DO UPDATE
		   SET rating = EXCLUDED.rating, updated_at = now()`,
		viewer.ID, row.ID, body.Rating); err != nil {
		s.serverError(w, err)
		return
	}
	s.writeAkspenRatingState(w, r, row.ID, &body.Rating)
}

// DELETE /akspen-novels/{slug}/rating — hapus rating sendiri,
// idempoten, boleh walau novel sudah tidak published.
func (s *server) deleteAkspenNovelRating(w http.ResponseWriter, r *http.Request) {
	viewer, _ := userFromContext(r.Context())
	row, found, err := s.loadAkspenNovel(r, chi.URLParam(r, "slug"))
	if err != nil {
		s.serverError(w, err)
		return
	}
	if !found {
		writeError(w, http.StatusNotFound, "novel_not_found")
		return
	}
	if _, err := s.pool.Exec(r.Context(), `
		DELETE FROM akspen_novel_ratings
		 WHERE user_id = $1 AND novel_id = $2`, viewer.ID, row.ID); err != nil {
		s.serverError(w, err)
		return
	}
	s.writeAkspenRatingState(w, r, row.ID, nil)
}

func (s *server) writeAkspenRatingState(w http.ResponseWriter, r *http.Request, novelID string, mine *int) {
	var avg *float64
	var count int64
	if err := s.pool.QueryRow(r.Context(), `
		SELECT AVG(rating)::float8, COUNT(*)
		  FROM akspen_novel_ratings WHERE novel_id = $1`,
		novelID).Scan(&avg, &count); err != nil {
		s.serverError(w, err)
		return
	}
	if avg != nil {
		rounded := math.Round(*avg*100) / 100
		avg = &rounded
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"rating_avg": avg, "rating_count": count, "my_rating": mine,
	})
}

// --- Komentar per bab -------------------------------------------------

type akspenChapterComment struct {
	ID        string    `json:"id"`
	ParentID  *string   `json:"parent_id"`
	Body      string    `json:"body"`
	CreatedAt time.Time `json:"created_at"`
	Mine      bool      `json:"mine"`
	Author    struct {
		ID          string  `json:"id"`
		DisplayName string  `json:"display_name"`
		Username    *string `json:"username"`
		AvatarURL   *string `json:"avatar_url"`
		Role        string  `json:"role"`
	} `json:"author"`
	Replies []akspenChapterComment `json:"replies"`
}

const akspenChapterCommentCols = `cm.id::text, cm.parent_id::text, cm.body,
	cm.created_at, u.id::text, u.display_name, u.username::text,
	u.avatar_url, u.role`

func scanAkspenChapterComment(row pgx.Row, viewerID string) (akspenChapterComment, error) {
	var c akspenChapterComment
	err := row.Scan(&c.ID, &c.ParentID, &c.Body, &c.CreatedAt,
		&c.Author.ID, &c.Author.DisplayName, &c.Author.Username,
		&c.Author.AvatarURL, &c.Author.Role)
	c.Mine = viewerID != "" && viewerID == c.Author.ID
	c.Replies = []akspenChapterComment{}
	return c, err
}

// akspenChapterForComments memuat bab terbit yang boleh dikomentari
// (novel published + bab published). Penulis/staff pratinjau juga
// boleh membaca/menulis komentar di bab terbit karyanya.
func (s *server) akspenChapterForComments(w http.ResponseWriter, r *http.Request) (akspenNovelRow, string, int, bool) {
	number, err := strconv.Atoi(chi.URLParam(r, "number"))
	if err != nil || number < 1 {
		writeError(w, http.StatusNotFound, "chapter_not_found")
		return akspenNovelRow{}, "", 0, false
	}
	row, ok := s.akspenNovelForViewer(w, r)
	if !ok {
		return row, "", 0, false
	}
	var chapterID string
	err = s.pool.QueryRow(r.Context(), `
		SELECT c.id::text FROM chapters c
		  JOIN akspen_chapter_publications cp ON cp.chapter_id = c.id
		 WHERE c.novel_id = $1 AND c.number = $2
		   AND `+akspenVisibleChapter, row.ID, number).Scan(&chapterID)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "chapter_not_found")
		return row, "", 0, false
	}
	if err != nil {
		s.serverError(w, err)
		return row, "", 0, false
	}
	return row, chapterID, number, true
}

// GET /akspen-novels/{slug}/chapters/{number}/comments — pohon
// komentar satu tingkat, induk terlama dulu (maks 500 baris
// dikembalikan; total adalah jumlah tampil sebenarnya, sama
// dengan comments_count bab ini di detail). Komentar yang tampil
// persis akspenVisibleComment: balasan dari induk yang
// disembunyikan/dihapus penulisnya tidak ikut tampil/terhitung.
func (s *server) listAkspenChapterComments(w http.ResponseWriter, r *http.Request) {
	_, chapterID, _, ok := s.akspenChapterForComments(w, r)
	if !ok {
		return
	}
	viewer, _ := userFromContext(r.Context())
	var total int64
	if err := s.pool.QueryRow(r.Context(), `
		SELECT COUNT(*) FROM comments cm
		 WHERE cm.chapter_id = $1 AND `+akspenVisibleComment,
		chapterID).Scan(&total); err != nil {
		s.serverError(w, err)
		return
	}
	rows, err := s.pool.Query(r.Context(), `
		SELECT `+akspenChapterCommentCols+`
		  FROM comments cm
		  JOIN users u ON u.id = cm.user_id
		 WHERE cm.chapter_id = $1 AND `+akspenVisibleComment+`
		 ORDER BY cm.created_at ASC, cm.id ASC LIMIT 500`, chapterID)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer rows.Close()
	flat := []akspenChapterComment{}
	for rows.Next() {
		c, err := scanAkspenChapterComment(rows, viewer.ID)
		if err != nil {
			s.serverError(w, err)
			return
		}
		flat = append(flat, c)
	}
	if err := rows.Err(); err != nil {
		s.serverError(w, err)
		return
	}
	byID := map[string]int{}
	roots := []akspenChapterComment{}
	for _, c := range flat {
		if c.ParentID == nil {
			byID[c.ID] = len(roots)
			roots = append(roots, c)
		}
	}
	for _, c := range flat {
		if c.ParentID != nil {
			if i, ok := byID[*c.ParentID]; ok {
				roots[i].Replies = append(roots[i].Replies, c)
			}
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"comments": roots, "total": total})
}

// POST /akspen-novels/{slug}/chapters/{number}/comments
// {body, parent_id?} — member berkomentar/membalas (satu tingkat).
func (s *server) createAkspenChapterComment(w http.ResponseWriter, r *http.Request) {
	viewer, _ := userFromContext(r.Context())
	row, chapterID, number, ok := s.akspenChapterForComments(w, r)
	if !ok {
		return
	}
	var body struct {
		Body     string  `json:"body"`
		ParentID *string `json:"parent_id"`
	}
	if !decodeStrict(w, r, &body, 8192, false) {
		return
	}
	text := strings.TrimSpace(body.Body)
	if n := utf8.RuneCountInString(text); n < 1 || n > 1000 {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}
	var parentID *string
	var parentAuthor string
	if body.ParentID != nil && strings.TrimSpace(*body.ParentID) != "" {
		pid := strings.TrimSpace(*body.ParentID)
		if !uuidRe.MatchString(pid) {
			writeError(w, http.StatusBadRequest, "invalid_parent")
			return
		}
		err := s.pool.QueryRow(r.Context(), `
			SELECT user_id::text FROM comments
			 WHERE id = $1 AND chapter_id = $2
			   AND parent_id IS NULL AND hidden_at IS NULL`,
			pid, chapterID).Scan(&parentAuthor)
		if errors.Is(err, pgx.ErrNoRows) {
			writeError(w, http.StatusBadRequest, "invalid_parent")
			return
		}
		if err != nil {
			s.serverError(w, err)
			return
		}
		parentID = &pid
	}
	var id string
	if err := s.pool.QueryRow(r.Context(), `
		INSERT INTO comments (chapter_id, user_id, parent_id, body)
		VALUES ($1, $2, $3, $4) RETURNING id::text`,
		chapterID, viewer.ID, parentID, text).Scan(&id); err != nil {
		s.serverError(w, err)
		return
	}
	recipient, kind := row.AuthorID, "akspen_novel_comment"
	if parentID != nil {
		recipient, kind = parentAuthor, "akspen_novel_comment_reply"
	}
	s.notify(r.Context(), recipient, viewer.ID, kind, "comments",
		"/novel/"+row.Slug, map[string]any{
			"actor_name": viewer.DisplayName, "novel_title": row.Title,
			"novel_slug": row.Slug, "chapter_number": number,
		})
	comment, err := scanAkspenChapterComment(s.pool.QueryRow(r.Context(), `
		SELECT `+akspenChapterCommentCols+`
		  FROM comments cm JOIN users u ON u.id = cm.user_id
		 WHERE cm.id = $1`, id), viewer.ID)
	if err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"comment": comment})
}

// DELETE /akspen-novels/{slug}/chapters/{number}/comments/{commentId}
// — pemilik komentar atau staff content_moderation. Tetap boleh
// walau novel/bab sudah ditarik (membersihkan/moderasi). Hapus
// induk ikut menghapus balasannya (FK ON DELETE CASCADE), dan
// comments_count langsung turun sejumlah itu karena dihitung
// dari baris komentar, bukan counter tersimpan.
func (s *server) deleteAkspenChapterComment(w http.ResponseWriter, r *http.Request) {
	viewer, _ := userFromContext(r.Context())
	number, err := strconv.Atoi(chi.URLParam(r, "number"))
	if err != nil || number < 1 {
		writeError(w, http.StatusNotFound, "chapter_not_found")
		return
	}
	row, found, err := s.loadAkspenNovel(r, chi.URLParam(r, "slug"))
	if err != nil {
		s.serverError(w, err)
		return
	}
	if !found {
		writeError(w, http.StatusNotFound, "novel_not_found")
		return
	}
	commentID := chi.URLParam(r, "commentId")
	if !uuidRe.MatchString(commentID) {
		writeError(w, http.StatusNotFound, "comment_not_found")
		return
	}
	var authorID string
	err = s.pool.QueryRow(r.Context(), `
		SELECT cm.user_id::text FROM comments cm
		  JOIN chapters c ON c.id = cm.chapter_id
		 WHERE cm.id = $1 AND c.novel_id = $2 AND c.number = $3`,
		commentID, row.ID, number).Scan(&authorID)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "comment_not_found")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	if viewer.ID != authorID && !userCan(viewer, actionContentModeration) {
		writeError(w, http.StatusForbidden, "forbidden")
		return
	}
	if _, err := s.pool.Exec(r.Context(),
		`DELETE FROM comments WHERE id = $1`, commentID); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"deleted": true})
}
