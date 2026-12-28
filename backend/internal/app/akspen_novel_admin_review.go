package app

// Penilaian admin untuk novel member AKSPEN RUSA (000128): satu
// penilaian per novel berupa rubrik aspek + kekuatan/masalah/
// saran. Draf (published=false) hanya terlihat admin lewat
// endpoint di file ini; yang published tampil di kartu novel
// (akspenNovelCard.admin_review) untuk semua pembaca.
//
// Izin: content_moderation ATAU analysis_manage (moderator konten
// dan penilai analisis sama-sama boleh menilai novel). Mutasi
// tercatat auditStaff di server.go.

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

const (
	akspenNovelAdminReviewMaxAspects   = 10
	akspenNovelAdminReviewMaxAspectLen = 80
	akspenNovelAdminReviewMaxScore     = 100
	akspenNovelAdminReviewMaxTextRunes = 2000
)

type akspenNovelAdminReviewItem struct {
	Aspect string `json:"aspect"`
	Score  int    `json:"score"`
	Max    int    `json:"max"`
}

// akspenNovelAdminReview adalah bentuk respons penilaian, sama
// untuk kartu novel (hanya bila published) dan endpoint admin
// (termasuk draf). ReviewerName kosong bila penilai sudah
// terhapus (reviewer_id SET NULL).
type akspenNovelAdminReview struct {
	Rubric       []akspenNovelAdminReviewItem `json:"rubric"`
	Total        int                          `json:"total"`
	MaxTotal     int                          `json:"max_total"`
	Strengths    string                       `json:"strengths"`
	Problems     string                       `json:"problems"`
	Suggestions  string                       `json:"suggestions"`
	ReviewerName string                       `json:"reviewer_name"`
	Published    bool                         `json:"published"`
	UpdatedAt    time.Time                    `json:"updated_at"`
}

// finalize mengisi total/max_total dari rubrik; rubrik kosong
// (penilaian teks saja) menghasilkan 0/0 dan rubric [] (bukan
// null) supaya frontend tidak perlu membedakan.
func (rev *akspenNovelAdminReview) finalize() {
	if rev.Rubric == nil {
		rev.Rubric = []akspenNovelAdminReviewItem{}
	}
	rev.Total, rev.MaxTotal = 0, 0
	for _, item := range rev.Rubric {
		rev.Total += item.Score
		rev.MaxTotal += item.Max
	}
}

type akspenNovelAdminReviewBody struct {
	Rubric      []akspenNovelAdminReviewItem `json:"rubric"`
	Strengths   string                       `json:"strengths"`
	Problems    string                       `json:"problems"`
	Suggestions string                       `json:"suggestions"`
	Published   bool                         `json:"published"`
}

// validateAkspenNovelAdminReview menormalisasi spasi dan
// mengembalikan kode error ("" = sah). Rubrik boleh kosong
// (penilaian teks saja / draf kosong), terisi maksimal 10 aspek;
// score 0..max, max 1..100. Teks tiap bagian maksimal 2000
// rune. Published wajib ada isi: minimal rubrik terisi atau
// salah satu teks terisi, supaya pembaca tidak melihat penilaian
// terbit yang kosong.
func validateAkspenNovelAdminReview(body *akspenNovelAdminReviewBody) string {
	if body.Rubric == nil {
		body.Rubric = []akspenNovelAdminReviewItem{}
	}
	if len(body.Rubric) > akspenNovelAdminReviewMaxAspects {
		return "invalid_admin_review_rubric"
	}
	for i := range body.Rubric {
		item := &body.Rubric[i]
		item.Aspect = strings.TrimSpace(item.Aspect)
		if item.Aspect == "" ||
			utf8.RuneCountInString(item.Aspect) > akspenNovelAdminReviewMaxAspectLen ||
			item.Max < 1 || item.Max > akspenNovelAdminReviewMaxScore ||
			item.Score < 0 || item.Score > item.Max {
			return "invalid_admin_review_rubric"
		}
	}
	body.Strengths = strings.TrimSpace(body.Strengths)
	body.Problems = strings.TrimSpace(body.Problems)
	body.Suggestions = strings.TrimSpace(body.Suggestions)
	for _, text := range []string{body.Strengths, body.Problems,
		body.Suggestions} {
		if utf8.RuneCountInString(text) > akspenNovelAdminReviewMaxTextRunes {
			return "invalid_admin_review_text"
		}
	}
	if body.Published && len(body.Rubric) == 0 &&
		body.Strengths == "" && body.Problems == "" &&
		body.Suggestions == "" {
		return "admin_review_empty"
	}
	return ""
}

// akspenNovelAdminReviewGate: izin content_moderation ATAU
// analysis_manage + novel harus ada, tidak terhapus, bukan
// dev seed. Novel taken_down/unpublished tetap boleh dinilai
// (penilaian draf bisa disiapkan sebelum novel tampil lagi).
func (s *server) akspenNovelAdminReviewGate(w http.ResponseWriter, r *http.Request) (user, akspenNovelRow, bool) {
	viewer, _ := userFromContext(r.Context())
	if !requireAnyStaffAction(w, viewer,
		actionContentModeration, actionAnalysisManage) {
		return viewer, akspenNovelRow{}, false
	}
	row, found, err := s.loadAkspenNovel(r, chi.URLParam(r, "slug"))
	if err != nil {
		s.serverError(w, err)
		return viewer, row, false
	}
	if !found || row.Deleted || row.DevSeed {
		writeError(w, http.StatusNotFound, "novel_not_found")
		return viewer, row, false
	}
	return viewer, row, true
}

// loadAkspenNovelAdminReview mengambil penilaian (termasuk draf)
// untuk endpoint admin; nil,nil bila belum pernah dinilai.
func (s *server) loadAkspenNovelAdminReview(r *http.Request, novelID string) (*akspenNovelAdminReview, error) {
	var rev akspenNovelAdminReview
	var rubricJSON []byte
	err := s.pool.QueryRow(r.Context(), `
		SELECT ar.rubric, ar.strengths, ar.problems, ar.suggestions,
		       COALESCE(ru.display_name, ''), ar.published, ar.updated_at
		  FROM akspen_novel_admin_reviews ar
		  LEFT JOIN users ru ON ru.id = ar.reviewer_id
		 WHERE ar.novel_id = $1`, novelID).Scan(
		&rubricJSON, &rev.Strengths, &rev.Problems, &rev.Suggestions,
		&rev.ReviewerName, &rev.Published, &rev.UpdatedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	_ = json.Unmarshal(rubricJSON, &rev.Rubric)
	rev.finalize()
	return &rev, nil
}

// GET /admin/akspen-novels/{slug}/admin-review — penilaian
// termasuk draf, atau admin_review null bila belum ada.
func (s *server) adminGetAkspenNovelAdminReview(w http.ResponseWriter, r *http.Request) {
	_, row, ok := s.akspenNovelAdminReviewGate(w, r)
	if !ok {
		return
	}
	rev, err := s.loadAkspenNovelAdminReview(r, row.ID)
	if err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"admin_review": rev})
}

// PUT /admin/akspen-novels/{slug}/admin-review — upsert penilaian
// (satu per novel, penilai terakhir yang tercatat). Penulis
// dinotifikasi saat penilaian menjadi published (transisi dari
// belum ada/draf ke published; mengedit penilaian yang sudah
// published tidak menotifikasi ulang).
func (s *server) adminPutAkspenNovelAdminReview(w http.ResponseWriter, r *http.Request) {
	viewer, row, ok := s.akspenNovelAdminReviewGate(w, r)
	if !ok {
		return
	}
	var body akspenNovelAdminReviewBody
	if !decodeStrict(w, r, &body, 65536, false) {
		return
	}
	if code := validateAkspenNovelAdminReview(&body); code != "" {
		writeError(w, http.StatusBadRequest, code)
		return
	}
	rubricJSON, err := json.Marshal(body.Rubric)
	if err != nil {
		s.serverError(w, err)
		return
	}
	var rev akspenNovelAdminReview
	var storedRubric []byte
	var wasPublished bool
	// prev dibaca dalam statement yang sama supaya keputusan
	// notifikasi tidak balapan dengan upsert lain.
	err = s.pool.QueryRow(r.Context(), `
		WITH prev AS (
		  SELECT published FROM akspen_novel_admin_reviews
		   WHERE novel_id = $1
		), up AS (
		  INSERT INTO akspen_novel_admin_reviews
		    (novel_id, reviewer_id, rubric, strengths, problems,
		     suggestions, published)
		  VALUES ($1, $2, $3, $4, $5, $6, $7)
		  ON CONFLICT (novel_id) DO UPDATE
		     SET reviewer_id = EXCLUDED.reviewer_id,
		         rubric = EXCLUDED.rubric,
		         strengths = EXCLUDED.strengths,
		         problems = EXCLUDED.problems,
		         suggestions = EXCLUDED.suggestions,
		         published = EXCLUDED.published,
		         updated_at = now()
		  RETURNING rubric, strengths, problems, suggestions,
		            reviewer_id, published, updated_at
		)
		SELECT up.rubric, up.strengths, up.problems, up.suggestions,
		       COALESCE(ru.display_name, ''), up.published,
		       up.updated_at,
		       COALESCE((SELECT published FROM prev), false)
		  FROM up
		  LEFT JOIN users ru ON ru.id = up.reviewer_id`,
		row.ID, viewer.ID, rubricJSON, body.Strengths, body.Problems,
		body.Suggestions, body.Published).Scan(
		&storedRubric, &rev.Strengths, &rev.Problems, &rev.Suggestions,
		&rev.ReviewerName, &rev.Published, &rev.UpdatedAt, &wasPublished)
	if err != nil {
		s.serverError(w, err)
		return
	}
	_ = json.Unmarshal(storedRubric, &rev.Rubric)
	rev.finalize()
	if rev.Published && !wasPublished {
		s.notify(r.Context(), row.AuthorID, viewer.ID,
			"akspen_novel_admin_review", "analisis", "/novel/"+row.Slug,
			map[string]any{
				"novel_title": row.Title, "novel_slug": row.Slug,
			})
	}
	writeJSON(w, http.StatusOK, map[string]any{"admin_review": &rev})
}

// DELETE /admin/akspen-novels/{slug}/admin-review — hapus
// penilaian (draf maupun published). Idempoten: belum ada
// penilaian tetap 200 dengan admin_review null.
func (s *server) adminDeleteAkspenNovelAdminReview(w http.ResponseWriter, r *http.Request) {
	_, row, ok := s.akspenNovelAdminReviewGate(w, r)
	if !ok {
		return
	}
	if _, err := s.pool.Exec(r.Context(), `
		DELETE FROM akspen_novel_admin_reviews WHERE novel_id = $1`,
		row.ID); err != nil {
		s.serverError(w, err)
		return
	}
	var rev *akspenNovelAdminReview
	writeJSON(w, http.StatusOK, map[string]any{"admin_review": rev})
}
