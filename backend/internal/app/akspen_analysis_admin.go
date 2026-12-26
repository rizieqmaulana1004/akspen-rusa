package app

// AKSPEN RUSA Analisis Admin (000120): member mengajukan
// analisis tulisan (bab/dialog/narasi) ke AI, admin, atau
// keduanya; admin menilai antrean dengan rubrik per aspek,
// kekuatan/masalah/saran, dan komentar per kutipan.
//
// Kontrak API (semua di bawah /api/v1):
//   POST /akspen-analysis-requests            member, 201 {request}
//        {kind:bab|dialog|narasi, mode:ai|admin|both, title,
//         work_title, chapter_title, text, note, ai_result}
//        mode ai saja tidak masuk antrean admin: tersimpan
//        sebagai riwayat status selesai (ai_result wajib).
//        mode admin/both status menunggu (ai_result hanya
//        untuk both; mode admin ai_result harus kosong).
//        Anti-spam: maks 3 status menunggu per user
//        (409 analysis_queue_full).
//   GET  /akspen-analysis-requests?status=    member, milik sendiri
//        {requests:[...]} terbaru dulu, tanpa field text.
//   GET  /akspen-analysis-requests/{id}       pemilik / admin berizin
//        {request} lengkap; member lain 404 (privasi).
//   POST /akspen-analysis-requests/{id}/reassess  pemilik, 201
//        Penilaian ulang: baris baru parent_id={id}, field
//        yang dikirim menimpa induk (text boleh revisi baru),
//        sisanya mewarisi induk; ai_result tidak diwarisi.
//        Induk harus selesai/ditolak (409 invalid_state).
//   GET  /admin/akspen-analysis-requests?status=menunggu|dinilai|
//        selesai|ditolak|all                  admin berizin
//        Default menunggu; menunggu/dinilai urut FIFO,
//        sisanya terbaru dulu. Tanpa field text.
//   GET  /admin/akspen-analysis-requests/{id} admin berizin
//   PATCH /admin/akspen-analysis-requests/{id} admin berizin
//        {status?, rubric?:[{aspect,score,max}], strengths?,
//         problems?, suggestions?,
//         section_comments?:[{quote,comment}], publish?}
//        publish=false/omitted: simpan draf, member belum
//        melihat hasil admin (rubric/kekuatan/masalah/saran/
//        komentar disembunyikan dari respons member).
//        publish=true: status selesai, hasil terlihat member,
//        notifikasi analysis_reviewed. status ditolak: hasil/
//        alasan terlihat member + notifikasi
//        analysis_rejected. status selesai tanpa publish
//        hanya sah bila hasil sudah terbit (edit hasil terbit);
//        menarik hasil terbit lewat status dinilai/menunggu.
// Guard admin: izin granular analysis_manage (Super User +
// Admin Utama selalu, Admin biasa hanya bila diberi izin).
// Semua mutasi dicatat ke admin_audit_log dalam transaksi yang
// sama (tanpa isi teks member di details).

import (
	"context"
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
	akspenAnalysisMaxTextRunes     = 30000
	akspenAnalysisMinTextRunes     = 50
	akspenAnalysisMaxAIResultRunes = 20000
	akspenAnalysisMaxPending       = 3
)

type akspenAnalysisRubricScore struct {
	Aspect string `json:"aspect"`
	Score  int    `json:"score"`
	Max    int    `json:"max"`
}

type akspenAnalysisSectionComment struct {
	Quote   string `json:"quote"`
	Comment string `json:"comment"`
}

type akspenAnalysisRequest struct {
	ID              string                         `json:"id"`
	UserID          string                         `json:"user_id"`
	ParentID        *string                        `json:"parent_id"`
	Kind            string                         `json:"kind"`
	Mode            string                         `json:"mode"`
	Title           string                         `json:"title"`
	WorkTitle       string                         `json:"work_title"`
	ChapterTitle    string                         `json:"chapter_title"`
	Text            string                         `json:"text,omitempty"`
	Note            string                         `json:"note"`
	AIResult        string                         `json:"ai_result"`
	Status          string                         `json:"status"`
	Rubric          []akspenAnalysisRubricScore    `json:"rubric"`
	TotalScore      *int                           `json:"total_score"`
	MaxScore        *int                           `json:"max_score"`
	Strengths       string                         `json:"strengths"`
	Problems        string                         `json:"problems"`
	Suggestions     string                         `json:"suggestions"`
	SectionComments []akspenAnalysisSectionComment `json:"section_comments"`
	AdminPublished  bool                           `json:"admin_published"`
	ReviewerID      *string                        `json:"reviewer_id"`
	ReviewedAt      *time.Time                     `json:"reviewed_at"`
	PublishedAt     *time.Time                     `json:"published_at"`
	CreatedAt       time.Time                      `json:"created_at"`
	UpdatedAt       time.Time                      `json:"updated_at"`
	// User hanya pada respons admin.
	User *struct {
		ID          string  `json:"id"`
		DisplayName string  `json:"display_name"`
		Username    *string `json:"username"`
	} `json:"user,omitempty"`
}

// finalize mengisi total/max dari rubrik yang terlihat; rubrik
// kosong (belum dinilai / draf disembunyikan) -> null, bukan 0.
func (req *akspenAnalysisRequest) finalize() {
	if req.Rubric == nil {
		req.Rubric = []akspenAnalysisRubricScore{}
	}
	if req.SectionComments == nil {
		req.SectionComments = []akspenAnalysisSectionComment{}
	}
	req.TotalScore, req.MaxScore = nil, nil
	if len(req.Rubric) > 0 {
		total, max := 0, 0
		for _, item := range req.Rubric {
			total += item.Score
			max += item.Max
		}
		req.TotalScore, req.MaxScore = &total, &max
	}
}

// memberView menyembunyikan draf hasil admin dari pemilik:
// selama belum diterbitkan member hanya melihat statusnya
// (menunggu/dinilai), bukan rubrik/catatan/komentar admin.
func (req *akspenAnalysisRequest) memberView() {
	req.User = nil
	if !req.AdminPublished {
		req.Rubric = []akspenAnalysisRubricScore{}
		req.Strengths, req.Problems, req.Suggestions = "", "", ""
		req.SectionComments = []akspenAnalysisSectionComment{}
		req.ReviewerID, req.ReviewedAt, req.PublishedAt = nil, nil, nil
	}
	req.finalize()
}

// ---- Validasi murni (diuji unit) ---------------------------------------

type akspenAnalysisInput struct {
	Kind         string
	Mode         string
	Title        string
	WorkTitle    string
	ChapterTitle string
	Text         string
	Note         string
	AIResult     string
}

var akspenAnalysisKindLabels = map[string]string{
	"bab": "Analisis Bab", "dialog": "Analisis Dialog",
	"narasi": "Analisis Narasi",
}

// validateAkspenAnalysisInput menormalisasi spasi dan
// mengembalikan kode error ("" = sah). Judul kosong diisi dari
// judul bab/karya/jenis analisis supaya riwayat selalu punya
// label.
func validateAkspenAnalysisInput(in *akspenAnalysisInput) string {
	in.Kind = strings.TrimSpace(in.Kind)
	if _, ok := akspenAnalysisKindLabels[in.Kind]; !ok {
		return "invalid_kind"
	}
	in.Mode = strings.TrimSpace(in.Mode)
	switch in.Mode {
	case "ai", "admin", "both":
	default:
		return "invalid_mode"
	}
	in.Title = strings.TrimSpace(in.Title)
	in.WorkTitle = strings.TrimSpace(in.WorkTitle)
	in.ChapterTitle = strings.TrimSpace(in.ChapterTitle)
	for _, title := range []string{in.Title, in.WorkTitle, in.ChapterTitle} {
		if utf8.RuneCountInString(title) > 200 {
			return "invalid_analysis_title"
		}
	}
	if in.Title == "" {
		in.Title = in.ChapterTitle
	}
	if in.Title == "" {
		in.Title = in.WorkTitle
	}
	if in.Title == "" {
		in.Title = akspenAnalysisKindLabels[in.Kind]
	}
	in.Text = strings.TrimSpace(in.Text)
	if n := utf8.RuneCountInString(in.Text); n < akspenAnalysisMinTextRunes ||
		n > akspenAnalysisMaxTextRunes {
		return "invalid_analysis_text"
	}
	in.Note = strings.TrimSpace(in.Note)
	if utf8.RuneCountInString(in.Note) > 1000 {
		return "invalid_analysis_note"
	}
	in.AIResult = strings.TrimSpace(in.AIResult)
	if utf8.RuneCountInString(in.AIResult) > akspenAnalysisMaxAIResultRunes {
		return "invalid_ai_result"
	}
	// Mode ai saja adalah riwayat hasil AI: tanpa hasil tidak
	// ada yang disimpan. Mode admin murni tidak membawa hasil
	// AI (pakai both bila keduanya).
	if in.Mode == "ai" && in.AIResult == "" {
		return "invalid_ai_result"
	}
	if in.Mode == "admin" && in.AIResult != "" {
		return "invalid_ai_result"
	}
	return ""
}

func validateAkspenAnalysisRubric(rubric []akspenAnalysisRubricScore) string {
	if len(rubric) > 20 {
		return "invalid_analysis_rubric"
	}
	seen := map[string]bool{}
	for i := range rubric {
		item := &rubric[i]
		item.Aspect = strings.TrimSpace(item.Aspect)
		if item.Aspect == "" || utf8.RuneCountInString(item.Aspect) > 80 ||
			item.Max < 1 || item.Max > 1000 ||
			item.Score < 0 || item.Score > item.Max {
			return "invalid_analysis_rubric"
		}
		key := strings.ToLower(item.Aspect)
		if seen[key] {
			return "invalid_analysis_rubric"
		}
		seen[key] = true
	}
	return ""
}

func validateAkspenAnalysisSectionComments(
	comments []akspenAnalysisSectionComment) string {
	if len(comments) > 50 {
		return "invalid_section_comments"
	}
	for i := range comments {
		item := &comments[i]
		item.Quote = strings.TrimSpace(item.Quote)
		item.Comment = strings.TrimSpace(item.Comment)
		if item.Quote == "" || utf8.RuneCountInString(item.Quote) > 500 ||
			item.Comment == "" || utf8.RuneCountInString(item.Comment) > 2000 {
			return "invalid_section_comments"
		}
	}
	return ""
}

// akspenAnalysisResultComplete: hasil admin cukup berisi untuk
// diterbitkan/ditolak (minimal satu bagian terisi), supaya
// member tidak menerima status terminal tanpa isi apa pun.
func akspenAnalysisResultComplete(rubric []akspenAnalysisRubricScore,
	strengths, problems, suggestions string,
	comments []akspenAnalysisSectionComment) bool {
	return len(rubric) > 0 || len(comments) > 0 ||
		strings.TrimSpace(strengths) != "" ||
		strings.TrimSpace(problems) != "" ||
		strings.TrimSpace(suggestions) != ""
}

// akspenAnalysisPatchPlan memutuskan status efektif, keterbitan
// hasil, dan notifikasi member dari PATCH admin. requested ""
// = status tidak dikirim; publish nil = tidak dikirim.
// Mengembalikan kode error ("" = sah).
func akspenAnalysisPatchPlan(mode, currentStatus string,
	currentPublished bool, requested string, publish *bool,
) (status string, published bool, notifyKind, code string) {
	if mode == "ai" {
		// Riwayat AI saja tidak pernah masuk antrean admin.
		return "", false, "", "invalid_state"
	}
	switch requested {
	case "", "menunggu", "dinilai", "selesai", "ditolak":
	default:
		return "", false, "", "invalid_status"
	}
	if publish != nil && *publish {
		if requested != "" && requested != "selesai" {
			return "", false, "", "invalid_status"
		}
		notify := "analysis_reviewed"
		if currentPublished && currentStatus == "selesai" {
			notify = "" // edit hasil yang sudah terbit
		}
		return "selesai", true, notify, ""
	}
	switch requested {
	case "":
		// Simpan draf / edit tanpa mengubah status.
		return currentStatus, currentPublished, "", ""
	case "ditolak":
		// Penolakan + alasannya terlihat member.
		notify := "analysis_rejected"
		if currentStatus == "ditolak" {
			notify = ""
		}
		return "ditolak", true, notify, ""
	case "selesai":
		// Selesai wajib lewat publish=true, kecuali mengedit
		// hasil yang memang sudah terbit.
		if !currentPublished {
			return "", false, "", "invalid_status"
		}
		return "selesai", true, "", ""
	default: // menunggu | dinilai: (kembali) antrean, draf tertutup
		return requested, false, "", ""
	}
}

// ---- Query helpers ------------------------------------------------------

const akspenAnalysisCols = `
	ar.id::text, ar.user_id::text, ar.parent_id::text,
	ar.kind, ar.mode, ar.title, ar.work_title, ar.chapter_title,
	ar.body_text, ar.note, ar.ai_result, ar.status,
	ar.rubric, ar.strengths, ar.problems, ar.suggestions,
	ar.section_comments, ar.admin_published,
	ar.reviewer_id::text, ar.reviewed_at, ar.published_at,
	ar.created_at, ar.updated_at,
	u.id::text, u.display_name, u.username`

const akspenAnalysisFrom = `
	FROM akspen_analysis_requests ar
	JOIN users u ON u.id = ar.user_id`

type akspenAnalysisScanner interface {
	Scan(dest ...any) error
}

func scanAkspenAnalysisRequest(row akspenAnalysisScanner,
	includeText bool) (akspenAnalysisRequest, error) {
	var req akspenAnalysisRequest
	var rubricRaw, commentsRaw []byte
	var userID, displayName string
	var username *string
	err := row.Scan(&req.ID, &req.UserID, &req.ParentID,
		&req.Kind, &req.Mode, &req.Title, &req.WorkTitle,
		&req.ChapterTitle, &req.Text, &req.Note, &req.AIResult,
		&req.Status, &rubricRaw, &req.Strengths, &req.Problems,
		&req.Suggestions, &commentsRaw, &req.AdminPublished,
		&req.ReviewerID, &req.ReviewedAt, &req.PublishedAt,
		&req.CreatedAt, &req.UpdatedAt,
		&userID, &displayName, &username)
	if err != nil {
		return req, err
	}
	if len(rubricRaw) > 0 {
		_ = json.Unmarshal(rubricRaw, &req.Rubric)
	}
	if len(commentsRaw) > 0 {
		_ = json.Unmarshal(commentsRaw, &req.SectionComments)
	}
	if !includeText {
		req.Text = ""
	}
	req.User = &struct {
		ID          string  `json:"id"`
		DisplayName string  `json:"display_name"`
		Username    *string `json:"username"`
	}{ID: userID, DisplayName: displayName, Username: username}
	req.finalize()
	return req, nil
}

func (s *server) loadAkspenAnalysisRequest(ctx context.Context,
	q akspenExamQuerier, id string) (akspenAnalysisRequest, error) {
	return scanAkspenAnalysisRequest(q.QueryRow(ctx,
		`SELECT `+akspenAnalysisCols+akspenAnalysisFrom+`
		  WHERE ar.id = $1`, id), true)
}

// ---- Member -------------------------------------------------------------

type akspenAnalysisCreateBody struct {
	Kind         string `json:"kind"`
	Mode         string `json:"mode"`
	Title        string `json:"title"`
	WorkTitle    string `json:"work_title"`
	ChapterTitle string `json:"chapter_title"`
	Text         string `json:"text"`
	Note         string `json:"note"`
	AIResult     string `json:"ai_result"`
}

// insertAkspenAnalysisRequest menyimpan satu pengajuan (baru
// atau penilaian ulang) dalam transaksi: kunci baris user
// supaya hitungan anti-spam menunggu tidak balapan, audit log
// di transaksi yang sama, notifikasi staff sesudah commit
// untuk yang masuk antrean. Menulis respons sendiri.
func (s *server) insertAkspenAnalysisRequest(w http.ResponseWriter,
	r *http.Request, u user, in akspenAnalysisInput,
	parentID *string) {
	ctx := r.Context()
	status := "menunggu"
	if in.Mode == "ai" {
		status = "selesai"
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer func() { _ = tx.Rollback(ctx) }()
	// Kunci baris pemilik: dua submit bersamaan tidak bisa
	// sama-sama lolos dari batas 3 menunggu.
	var locked string
	if err := tx.QueryRow(ctx,
		`SELECT id::text FROM users WHERE id = $1 FOR UPDATE`,
		u.ID).Scan(&locked); err != nil {
		s.serverError(w, err)
		return
	}
	if status == "menunggu" {
		var pending int
		if err := tx.QueryRow(ctx,
			`SELECT COUNT(*) FROM akspen_analysis_requests
			  WHERE user_id = $1 AND status = 'menunggu'`,
			u.ID).Scan(&pending); err != nil {
			s.serverError(w, err)
			return
		}
		if pending >= akspenAnalysisMaxPending {
			writeErrorFields(w, http.StatusConflict,
				"analysis_queue_full",
				map[string]any{"pending": pending,
					"max_pending": akspenAnalysisMaxPending})
			return
		}
	}
	var id string
	if err := tx.QueryRow(ctx,
		`INSERT INTO akspen_analysis_requests
		   (user_id, parent_id, kind, mode, title, work_title,
		    chapter_title, body_text, note, ai_result, status)
		 VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
		 RETURNING id::text`,
		u.ID, parentID, in.Kind, in.Mode, in.Title, in.WorkTitle,
		in.ChapterTitle, in.Text, in.Note, in.AIResult,
		status).Scan(&id); err != nil {
		s.serverError(w, err)
		return
	}
	action := "akspen_analysis.create"
	if parentID != nil {
		action = "akspen_analysis.reassess"
	}
	details := map[string]any{
		"kind": in.Kind, "mode": in.Mode, "status": status,
	}
	if parentID != nil {
		details["parent_id"] = *parentID
	}
	if err := auditAdminTx(ctx, tx, u.ID, action,
		"akspen_analysis_request", id, details); err != nil {
		s.serverError(w, err)
		return
	}
	req, err := s.loadAkspenAnalysisRequest(ctx, tx, id)
	if err != nil {
		s.serverError(w, err)
		return
	}
	if err := tx.Commit(ctx); err != nil {
		s.serverError(w, err)
		return
	}
	if status == "menunggu" {
		s.notifyAkspenStaff(ctx, u.ID, "analysis_submitted",
			"analisis", "/admin", map[string]any{
				"actor_name": u.DisplayName, "title": in.Title,
				"kind": in.Kind, "mode": in.Mode,
				"request_id": id,
			})
	}
	req.memberView()
	writeJSON(w, http.StatusCreated, map[string]any{"request": req})
}

// POST /akspen-analysis-requests
func (s *server) createAkspenAnalysisRequest(w http.ResponseWriter,
	r *http.Request) {
	u, _ := userFromContext(r.Context())
	var body akspenAnalysisCreateBody
	if !decodeStrict(w, r, &body, 512<<10, false) {
		return
	}
	in := akspenAnalysisInput{
		Kind: body.Kind, Mode: body.Mode, Title: body.Title,
		WorkTitle: body.WorkTitle, ChapterTitle: body.ChapterTitle,
		Text: body.Text, Note: body.Note, AIResult: body.AIResult,
	}
	if code := validateAkspenAnalysisInput(&in); code != "" {
		writeError(w, http.StatusBadRequest, code)
		return
	}
	s.insertAkspenAnalysisRequest(w, r, u, in, nil)
}

// GET /akspen-analysis-requests?status= — milik sendiri saja.
func (s *server) listAkspenAnalysisRequests(w http.ResponseWriter,
	r *http.Request) {
	u, _ := userFromContext(r.Context())
	status := strings.TrimSpace(r.URL.Query().Get("status"))
	switch status {
	case "", "all", "menunggu", "dinilai", "selesai", "ditolak":
	default:
		writeError(w, http.StatusBadRequest, "invalid_status")
		return
	}
	rows, err := s.pool.Query(r.Context(),
		`SELECT `+akspenAnalysisCols+akspenAnalysisFrom+`
		  WHERE ar.user_id = $1
		    AND ($2 = '' OR $2 = 'all' OR ar.status = $2)
		  ORDER BY ar.created_at DESC, ar.id DESC
		  LIMIT 100`, u.ID, status)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer rows.Close()
	requests := []akspenAnalysisRequest{}
	for rows.Next() {
		req, err := scanAkspenAnalysisRequest(rows, false)
		if err != nil {
			s.serverError(w, err)
			return
		}
		req.memberView()
		requests = append(requests, req)
	}
	if err := rows.Err(); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"requests": requests})
}

// GET /akspen-analysis-requests/{id} — pemilik (draf admin
// disembunyikan) atau admin berizin analysis_manage (lengkap).
// Member lain 404: keberadaan pengajuan orang lain tidak
// dibocorkan.
func (s *server) getAkspenAnalysisRequest(w http.ResponseWriter,
	r *http.Request) {
	u, _ := userFromContext(r.Context())
	id := chi.URLParam(r, "id")
	if !uuidRe.MatchString(id) {
		writeError(w, http.StatusNotFound, "analysis_not_found")
		return
	}
	req, err := s.loadAkspenAnalysisRequest(r.Context(), s.pool, id)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "analysis_not_found")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	switch {
	case req.UserID == u.ID:
		req.memberView()
	case userCan(u, actionAnalysisManage):
		// tampilan admin lengkap
	default:
		writeError(w, http.StatusNotFound, "analysis_not_found")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"request": req})
}

// POST /akspen-analysis-requests/{id}/reassess — penilaian
// ulang oleh pemilik. Semua field opsional; yang dikirim
// menimpa induk, sisanya mewarisi induk, kecuali ai_result
// yang tidak pernah diwarisi (hasil lama tidak menempel ke
// teks revisi).
func (s *server) reassessAkspenAnalysisRequest(w http.ResponseWriter,
	r *http.Request) {
	u, _ := userFromContext(r.Context())
	id := chi.URLParam(r, "id")
	if !uuidRe.MatchString(id) {
		writeError(w, http.StatusNotFound, "analysis_not_found")
		return
	}
	var body struct {
		Kind         optional[string] `json:"kind"`
		Mode         optional[string] `json:"mode"`
		Title        optional[string] `json:"title"`
		WorkTitle    optional[string] `json:"work_title"`
		ChapterTitle optional[string] `json:"chapter_title"`
		Text         optional[string] `json:"text"`
		Note         optional[string] `json:"note"`
		AIResult     optional[string] `json:"ai_result"`
	}
	if !decodeStrict(w, r, &body, 512<<10, true) {
		return
	}
	parent, err := s.loadAkspenAnalysisRequest(r.Context(), s.pool, id)
	if errors.Is(err, pgx.ErrNoRows) || (err == nil && parent.UserID != u.ID) {
		writeError(w, http.StatusNotFound, "analysis_not_found")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	if parent.Status != "selesai" && parent.Status != "ditolak" {
		writeError(w, http.StatusConflict, "invalid_state")
		return
	}
	in := akspenAnalysisInput{
		Kind: parent.Kind, Mode: parent.Mode, Title: parent.Title,
		WorkTitle: parent.WorkTitle, ChapterTitle: parent.ChapterTitle,
		Text: parent.Text, Note: parent.Note,
	}
	apply := func(opt optional[string], dst *string) bool {
		if !opt.Set {
			return true
		}
		if opt.Value == nil {
			return false
		}
		*dst = *opt.Value
		return true
	}
	if !apply(body.Kind, &in.Kind) || !apply(body.Mode, &in.Mode) ||
		!apply(body.Title, &in.Title) ||
		!apply(body.WorkTitle, &in.WorkTitle) ||
		!apply(body.ChapterTitle, &in.ChapterTitle) ||
		!apply(body.Text, &in.Text) || !apply(body.Note, &in.Note) ||
		!apply(body.AIResult, &in.AIResult) {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}
	if code := validateAkspenAnalysisInput(&in); code != "" {
		writeError(w, http.StatusBadRequest, code)
		return
	}
	s.insertAkspenAnalysisRequest(w, r, u, in, &id)
}

// ---- Admin --------------------------------------------------------------

// GET /admin/akspen-analysis-requests?status= (default menunggu)
func (s *server) adminListAkspenAnalysisRequests(w http.ResponseWriter,
	r *http.Request) {
	u, _ := userFromContext(r.Context())
	if !requireStaffAction(w, u, actionAnalysisManage) {
		return
	}
	status := strings.TrimSpace(r.URL.Query().Get("status"))
	if status == "" {
		status = "menunggu"
	}
	switch status {
	case "menunggu", "dinilai", "selesai", "ditolak", "all":
	default:
		writeError(w, http.StatusBadRequest, "invalid_status")
		return
	}
	order := "ar.created_at DESC, ar.id DESC"
	if status == "menunggu" || status == "dinilai" {
		order = "ar.created_at ASC, ar.id ASC" // antrean FIFO
	}
	rows, err := s.pool.Query(r.Context(),
		`SELECT `+akspenAnalysisCols+akspenAnalysisFrom+`
		  WHERE ($1 = 'all' OR ar.status = $1)
		  ORDER BY `+order+` LIMIT 200`, status)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer rows.Close()
	requests := []akspenAnalysisRequest{}
	for rows.Next() {
		req, err := scanAkspenAnalysisRequest(rows, false)
		if err != nil {
			s.serverError(w, err)
			return
		}
		requests = append(requests, req)
	}
	if err := rows.Err(); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"requests": requests})
}

// GET /admin/akspen-analysis-requests/{id}
func (s *server) adminGetAkspenAnalysisRequest(w http.ResponseWriter,
	r *http.Request) {
	u, _ := userFromContext(r.Context())
	if !requireStaffAction(w, u, actionAnalysisManage) {
		return
	}
	id := chi.URLParam(r, "id")
	if !uuidRe.MatchString(id) {
		writeError(w, http.StatusNotFound, "analysis_not_found")
		return
	}
	req, err := s.loadAkspenAnalysisRequest(r.Context(), s.pool, id)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "analysis_not_found")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"request": req})
}

// PATCH /admin/akspen-analysis-requests/{id} — simpan draf /
// terbitkan / tolak (lihat akspenAnalysisPatchPlan).
func (s *server) adminPatchAkspenAnalysisRequest(w http.ResponseWriter,
	r *http.Request) {
	u, _ := userFromContext(r.Context())
	if !requireStaffAction(w, u, actionAnalysisManage) {
		return
	}
	id := chi.URLParam(r, "id")
	if !uuidRe.MatchString(id) {
		writeError(w, http.StatusNotFound, "analysis_not_found")
		return
	}
	var body struct {
		Status          optional[string]                         `json:"status"`
		Rubric          optional[[]akspenAnalysisRubricScore]    `json:"rubric"`
		Strengths       optional[string]                         `json:"strengths"`
		Problems        optional[string]                         `json:"problems"`
		Suggestions     optional[string]                         `json:"suggestions"`
		SectionComments optional[[]akspenAnalysisSectionComment] `json:"section_comments"`
		Publish         optional[bool]                           `json:"publish"`
	}
	if !decodeStrict(w, r, &body, 256<<10, false) {
		return
	}
	// Field yang dikirim divalidasi sebelum menyentuh DB;
	// null eksplisit pada field non-nullable = invalid_body.
	requestedStatus := ""
	if body.Status.Set {
		if body.Status.Value == nil {
			writeError(w, http.StatusBadRequest, "invalid_body")
			return
		}
		requestedStatus = strings.TrimSpace(*body.Status.Value)
	}
	var publish *bool
	if body.Publish.Set {
		if body.Publish.Value == nil {
			writeError(w, http.StatusBadRequest, "invalid_body")
			return
		}
		publish = body.Publish.Value
	}
	if body.Rubric.Set {
		if body.Rubric.Value == nil {
			writeError(w, http.StatusBadRequest, "invalid_body")
			return
		}
		if code := validateAkspenAnalysisRubric(*body.Rubric.Value); code != "" {
			writeError(w, http.StatusBadRequest, code)
			return
		}
	}
	if body.SectionComments.Set {
		if body.SectionComments.Value == nil {
			writeError(w, http.StatusBadRequest, "invalid_body")
			return
		}
		if code := validateAkspenAnalysisSectionComments(
			*body.SectionComments.Value); code != "" {
			writeError(w, http.StatusBadRequest, code)
			return
		}
	}
	for _, opt := range []optional[string]{
		body.Strengths, body.Problems, body.Suggestions,
	} {
		if opt.Set && (opt.Value == nil ||
			utf8.RuneCountInString(strings.TrimSpace(*opt.Value)) > 5000) {
			writeError(w, http.StatusBadRequest, "invalid_analysis_result")
			return
		}
	}

	ctx := r.Context()
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer func() { _ = tx.Rollback(ctx) }()
	// Kunci barisnya dulu (load biasa tidak mengunci), baru
	// baca keadaan terkini untuk rencana transisi.
	var locked string
	err = tx.QueryRow(ctx,
		`SELECT id::text FROM akspen_analysis_requests
		  WHERE id = $1 FOR UPDATE`, id).Scan(&locked)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "analysis_not_found")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	current, err := s.loadAkspenAnalysisRequest(ctx, tx, id)
	if err != nil {
		s.serverError(w, err)
		return
	}
	status, published, notifyKind, code := akspenAnalysisPatchPlan(
		current.Mode, current.Status, current.AdminPublished,
		requestedStatus, publish)
	if code != "" {
		httpStatus := http.StatusBadRequest
		if code == "invalid_state" {
			httpStatus = http.StatusConflict
		}
		writeError(w, httpStatus, code)
		return
	}
	// Gabung hasil admin: field yang dikirim menimpa, sisanya
	// tetap (draf yang disimpan bertahap tidak hilang).
	rubric := current.Rubric
	if body.Rubric.Set {
		rubric = *body.Rubric.Value
	}
	if rubric == nil {
		rubric = []akspenAnalysisRubricScore{}
	}
	comments := current.SectionComments
	if body.SectionComments.Set {
		comments = *body.SectionComments.Value
	}
	if comments == nil {
		comments = []akspenAnalysisSectionComment{}
	}
	strengths, problems, suggestions := current.Strengths,
		current.Problems, current.Suggestions
	if body.Strengths.Set {
		strengths = strings.TrimSpace(*body.Strengths.Value)
	}
	if body.Problems.Set {
		problems = strings.TrimSpace(*body.Problems.Value)
	}
	if body.Suggestions.Set {
		suggestions = strings.TrimSpace(*body.Suggestions.Value)
	}
	// Status terminal yang terlihat member wajib berisi hasil
	// atau alasan; draf menunggu/dinilai boleh masih kosong.
	if published && !akspenAnalysisResultComplete(rubric, strengths,
		problems, suggestions, comments) {
		writeError(w, http.StatusBadRequest, "invalid_analysis_result")
		return
	}
	rubricJSON, _ := json.Marshal(rubric)
	commentsJSON, _ := json.Marshal(comments)
	if _, err := tx.Exec(ctx,
		`UPDATE akspen_analysis_requests SET
		   status = $2, rubric = $3, strengths = $4,
		   problems = $5, suggestions = $6,
		   section_comments = $7, admin_published = $8,
		   reviewer_id = CASE WHEN $2 = 'menunggu'
		                      THEN NULL ELSE $9::uuid END,
		   reviewed_at = CASE WHEN $2 = 'menunggu'
		                      THEN NULL ELSE now() END,
		   published_at = CASE
		     WHEN NOT $8 THEN NULL
		     WHEN admin_published AND published_at IS NOT NULL
		       THEN published_at
		     ELSE now() END,
		   updated_at = now()
		 WHERE id = $1`,
		id, status, rubricJSON, strengths, problems, suggestions,
		commentsJSON, published, u.ID); err != nil {
		s.serverError(w, err)
		return
	}
	action := "akspen_analysis.review"
	if notifyKind == "analysis_reviewed" {
		action = "akspen_analysis.publish"
	} else if notifyKind == "analysis_rejected" {
		action = "akspen_analysis.reject"
	}
	if err := auditAdminTx(ctx, tx, u.ID, action,
		"akspen_analysis_request", id, map[string]any{
			"from_status": current.Status, "status": status,
			"published": published, "user_id": current.UserID,
		}); err != nil {
		s.serverError(w, err)
		return
	}
	updated, err := s.loadAkspenAnalysisRequest(ctx, tx, id)
	if err != nil {
		s.serverError(w, err)
		return
	}
	if err := tx.Commit(ctx); err != nil {
		s.serverError(w, err)
		return
	}
	if notifyKind != "" {
		s.notify(ctx, current.UserID, u.ID, notifyKind, "analisis",
			"/tools", map[string]any{
				"actor_name": u.DisplayName, "title": current.Title,
				"kind": current.Kind, "status": status,
				"request_id": id,
			})
	}
	writeJSON(w, http.StatusOK, map[string]any{"request": updated})
}
