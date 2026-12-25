package app

// Role workflow completion (migration 000055): the handover loops
// that were missing around the existing marketplace/escrow machinery.
//
//   * Editor: per-chapter review submission -> writer accept/revision
//     (suggestions alone never told the writer "bab ini selesai").
//   * Illustrator: sketch stage with writer approve/revision and a
//     30% escrow tranche on sketch approval; final acceptance (in
//     cover.go) releases the remainder and installs the cover.
//   * Cover/audiobook deals: messages, deadline extensions, official
//     document, and history — parity with marketplace contracts.
//   * Bid/application withdrawal for all three roles.
//   * Structured talent packages + availability shared by the three
//     role profiles.
//
// Money rules are unchanged: every release/refund goes through
// coins.EscrowReleaseTx/EscrowRefundTx in the same transaction as the
// state change, with the contract's fee snapshot, so earned-bucket
// source tracing keeps working.

import (
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"html"
	"net/http"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"

	"novelovia/backend/internal/coins"
)

// --- Talent packages + availability -----------------------------------------

type talentPackage struct {
	Name        string `json:"name"`
	Description string `json:"description"`
	PriceCoins  int    `json:"price_coins"`
	Unit        string `json:"unit"`
}

var talentPackageUnits = map[string]bool{
	"per_chapter": true, "per_1000_words": true, "per_month": true,
	"per_cover": true, "per_project": true, "flat": true,
}

// normalizeTalentPackages validates/trims a package list in place.
// Empty list is fine (rate_note still carries free-text pricing).
func normalizeTalentPackages(pkgs []talentPackage) ([]talentPackage, bool) {
	if pkgs == nil {
		return []talentPackage{}, true
	}
	if len(pkgs) > 5 {
		return nil, false
	}
	out := make([]talentPackage, 0, len(pkgs))
	for _, p := range pkgs {
		p.Name = strings.TrimSpace(p.Name)
		p.Description = strings.TrimSpace(p.Description)
		p.Unit = strings.ToLower(strings.TrimSpace(p.Unit))
		if p.Unit == "" {
			p.Unit = "flat"
		}
		if utf8.RuneCountInString(p.Name) < 1 ||
			utf8.RuneCountInString(p.Name) > 80 ||
			utf8.RuneCountInString(p.Description) > 300 ||
			p.PriceCoins < 1 || p.PriceCoins > 1000000 ||
			!talentPackageUnits[p.Unit] {
			return nil, false
		}
		out = append(out, p)
	}
	return out, true
}

func decodeTalentPackages(raw []byte) []talentPackage {
	pkgs := []talentPackage{}
	if len(raw) > 0 {
		_ = json.Unmarshal(raw, &pkgs)
	}
	if pkgs == nil {
		pkgs = []talentPackage{}
	}
	return pkgs
}

// validAvailability checks the optional available_from (YYYY-MM-DD)
// and weekly_hours fields shared by the role profiles.
func validAvailability(availableFrom *string, weeklyHours *int) bool {
	if availableFrom != nil && *availableFrom != "" {
		if _, err := time.Parse("2006-01-02", *availableFrom); err != nil {
			return false
		}
	}
	if weeklyHours != nil && (*weeklyHours < 1 || *weeklyHours > 168) {
		return false
	}
	return true
}

func availabilityDate(availableFrom *string) *string {
	if availableFrom == nil || *availableFrom == "" {
		return nil
	}
	return availableFrom
}

// --- Editor chapter handover --------------------------------------------------

type editorChapterReview struct {
	ID             string     `json:"id"`
	ChapterNumber  int        `json:"chapter_number"`
	Status         string     `json:"status"`
	Note           string     `json:"note"`
	RevisionReason string     `json:"revision_reason"`
	RevisionCount  int        `json:"revision_count"`
	SubmittedAt    time.Time  `json:"submitted_at"`
	ReviewedAt     *time.Time `json:"reviewed_at"`
}

const editorReviewCols = `id::text, chapter_number, status, note,
	revision_reason, revision_count, submitted_at, reviewed_at`

func scanEditorReview(row pgx.Row) (editorChapterReview, error) {
	var r editorChapterReview
	err := row.Scan(&r.ID, &r.ChapterNumber, &r.Status, &r.Note,
		&r.RevisionReason, &r.RevisionCount, &r.SubmittedAt, &r.ReviewedAt)
	return r, err
}

// listEditorReviews loads a contract's handover rows (used by
// loadContract so the contract page shows progress in one fetch).
func (s *server) listEditorReviews(r *http.Request, contractID string) ([]editorChapterReview, error) {
	rows, err := s.pool.Query(r.Context(),
		`SELECT `+editorReviewCols+` FROM editor_chapter_reviews
		  WHERE contract_id = $1 ORDER BY chapter_number ASC`, contractID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	reviews := []editorChapterReview{}
	for rows.Next() {
		rev, err := scanEditorReview(rows)
		if err != nil {
			return nil, err
		}
		reviews = append(reviews, rev)
	}
	return reviews, rows.Err()
}

// submitEditorReview: POST /marketplace/contracts/{id}/editor-reviews
// The contracted editor marks a chapter as reviewed. The chapter must
// exist on the contracted novel; an accepted chapter is final.
func (s *server) submitEditorReview(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	var body struct {
		ChapterNumber int    `json:"chapter_number"`
		Note          string `json:"note"`
	}
	if !decodeStrict(w, r, &body, 8192, false) {
		return
	}
	body.Note = strings.TrimSpace(body.Note)
	if body.ChapterNumber < 1 || utf8.RuneCountInString(body.Note) > 2000 {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}
	c, ok := s.loadContract(w, r, chi.URLParam(r, "id"))
	if !ok {
		return
	}
	if c.Worker.ID != u.ID || c.Type != "editor" {
		writeError(w, http.StatusForbidden, "forbidden")
		return
	}
	if c.Status != "active" {
		writeError(w, http.StatusConflict, "invalid_state")
		return
	}
	var exists bool
	if err := s.pool.QueryRow(r.Context(),
		`SELECT EXISTS (SELECT 1 FROM chapters
		                 WHERE novel_id = $1 AND number = $2
		                   AND deleted_at IS NULL)`,
		c.Novel.ID, body.ChapterNumber).Scan(&exists); err != nil {
		s.serverError(w, err)
		return
	}
	if !exists {
		writeError(w, http.StatusNotFound, "chapter_not_found")
		return
	}
	// Distinct-chapter cap mirrors the translator milestone rule:
	// progress is accepted/chapters_count, so reviews beyond the
	// contracted count would push it past 100%. Resubmitting an
	// existing chapter stays open.
	var already, distinct int
	if err := s.pool.QueryRow(r.Context(),
		`SELECT COUNT(*) FILTER (WHERE chapter_number = $2), COUNT(*)
		   FROM editor_chapter_reviews WHERE contract_id = $1`,
		c.ID, body.ChapterNumber).Scan(&already, &distinct); err != nil {
		s.serverError(w, err)
		return
	}
	if already == 0 && distinct >= c.ChaptersCount {
		writeError(w, http.StatusConflict, "invalid_state")
		return
	}
	rev, err := scanEditorReview(s.pool.QueryRow(r.Context(), `
		INSERT INTO editor_chapter_reviews (contract_id, chapter_number, note)
		VALUES ($1, $2, $3)
		ON CONFLICT (contract_id, chapter_number) DO UPDATE
		   SET status = 'submitted', note = EXCLUDED.note,
		       revision_reason = '', submitted_at = now(),
		       reviewed_at = NULL, updated_at = now()
		 WHERE editor_chapter_reviews.status <> 'accepted'
		RETURNING `+editorReviewCols, c.ID, body.ChapterNumber, body.Note))
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusConflict, "already_accepted")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	s.notify(r.Context(), c.Writer.ID, u.ID, "editor_review_submitted",
		"contracts", "/contracts/"+c.ID, map[string]any{
			"actor_name": u.DisplayName, "novel_title": c.Novel.Title,
			"chapter_number": body.ChapterNumber,
		})
	writeJSON(w, http.StatusCreated, map[string]any{"review": rev})
}

// reviewEditorChapter: POST
// /marketplace/contracts/{id}/editor-reviews/{reviewId}/review
// Writer accepts the reviewed chapter or sends it back with a reason.
// Revision requests are capped by the contract's revisions_included
// (per chapter pass count), like cover/voice revisions.
func (s *server) reviewEditorChapter(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	var body struct {
		Decision string `json:"decision"`
		Reason   string `json:"reason"`
	}
	if !decodeStrict(w, r, &body, 4096, false) {
		return
	}
	body.Reason = strings.TrimSpace(body.Reason)
	if body.Decision != "accept" && body.Decision != "revision" {
		writeError(w, http.StatusBadRequest, "invalid_decision")
		return
	}
	if body.Decision == "revision" &&
		(utf8.RuneCountInString(body.Reason) < 3 ||
			utf8.RuneCountInString(body.Reason) > 1000) {
		writeError(w, http.StatusBadRequest, "revision_reason_required")
		return
	}
	c, ok := s.loadContract(w, r, chi.URLParam(r, "id"))
	if !ok {
		return
	}
	if c.Writer.ID != u.ID || c.Type != "editor" {
		writeError(w, http.StatusForbidden, "forbidden")
		return
	}
	if c.Status != "active" {
		writeError(w, http.StatusConflict, "invalid_state")
		return
	}
	reviewID := chi.URLParam(r, "reviewId")
	if !uuidRe.MatchString(reviewID) {
		writeError(w, http.StatusNotFound, "review_not_found")
		return
	}
	var rev editorChapterReview
	var err error
	if body.Decision == "accept" {
		rev, err = scanEditorReview(s.pool.QueryRow(r.Context(), `
			UPDATE editor_chapter_reviews
			   SET status = 'accepted', reviewed_at = now(), updated_at = now()
			 WHERE id = $1 AND contract_id = $2 AND status = 'submitted'
			RETURNING `+editorReviewCols, reviewID, c.ID))
	} else {
		rev, err = scanEditorReview(s.pool.QueryRow(r.Context(), `
			UPDATE editor_chapter_reviews
			   SET status = 'revision', revision_reason = $3,
			       revision_count = revision_count + 1,
			       reviewed_at = now(), updated_at = now()
			 WHERE id = $1 AND contract_id = $2 AND status = 'submitted'
			   AND revision_count < $4
			RETURNING `+editorReviewCols,
			reviewID, c.ID, body.Reason, c.RevisionsIncluded))
	}
	if errors.Is(err, pgx.ErrNoRows) {
		// Distinguish "not submitted" from "revisions exhausted" so the
		// writer knows the next step is accept/dispute, not retry.
		var status string
		var count int
		qerr := s.pool.QueryRow(r.Context(),
			`SELECT status, revision_count FROM editor_chapter_reviews
			  WHERE id = $1 AND contract_id = $2`, reviewID, c.ID).
			Scan(&status, &count)
		if errors.Is(qerr, pgx.ErrNoRows) {
			writeError(w, http.StatusNotFound, "review_not_found")
			return
		}
		if qerr == nil && body.Decision == "revision" &&
			status == "submitted" && count >= c.RevisionsIncluded {
			writeError(w, http.StatusConflict, "revisions_exhausted")
			return
		}
		writeError(w, http.StatusConflict, "invalid_state")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	kind := "editor_review_accepted"
	if body.Decision == "revision" {
		kind = "editor_review_revision"
	}
	s.notify(r.Context(), c.Worker.ID, u.ID, kind, "contracts",
		"/contracts/"+c.ID, map[string]any{
			"actor_name": u.DisplayName, "novel_title": c.Novel.Title,
			"chapter_number": rev.ChapterNumber,
		})
	writeJSON(w, http.StatusOK, map[string]any{"review": rev})
}

// --- Cover sketch stage -------------------------------------------------------

// sketchTranchePercent of the held escrow releases on sketch approval.
const sketchTranchePercent = 30

type coverSketch struct {
	Status         string     `json:"status"`
	RevisionReason string     `json:"revision_reason"`
	RevisionCount  int        `json:"revision_count"`
	ReleasedCoins  int64      `json:"released_coins"`
	SubmittedAt    time.Time  `json:"submitted_at"`
	ReviewedAt     *time.Time `json:"reviewed_at"`
	// CoverURL is the illustrator's own sketch file; hidden from the
	// writer, who gets PreviewURL (watermarked) instead.
	CoverURL   *string `json:"cover_url,omitempty"`
	PreviewURL *string `json:"preview_url,omitempty"`
}

// loadCoverSketch returns the sketch row for a contract, redacted for
// the viewer. Nil when no sketch was ever submitted.
func (s *server) loadCoverSketch(r *http.Request, c coverContract, viewerID string) *coverSketch {
	var sk coverSketch
	var coverURL string
	err := s.pool.QueryRow(r.Context(), `
		SELECT cover_url, status, revision_reason, revision_count,
		       released_coins, submitted_at, reviewed_at
		  FROM cover_sketch_deliveries WHERE contract_id = $1`, c.ID).
		Scan(&coverURL, &sk.Status, &sk.RevisionReason, &sk.RevisionCount,
			&sk.ReleasedCoins, &sk.SubmittedAt, &sk.ReviewedAt)
	if err != nil {
		return nil
	}
	if viewerID == c.Illustrator.ID {
		sk.CoverURL = &coverURL
	} else {
		preview := "/api/v1/cover-contracts/" + c.ID + "/preview?stage=sketch"
		sk.PreviewURL = &preview
	}
	return &sk
}

// submitCoverSketch: POST /cover-contracts/{id}/sketch
// Illustrator submits (or resubmits after a revision request) the
// sketch. An approved sketch is final for the stage.
func (s *server) submitCoverSketch(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	var body deliverCoverBody
	if !decodeStrict(w, r, &body, 4096, false) {
		return
	}
	body.CoverURL = strings.TrimSpace(body.CoverURL)
	if !validHTTPSURL(body.CoverURL) && !validCoverURL(body.CoverURL) {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}
	c, ok := s.loadCoverContract(w, r, chi.URLParam(r, "id"))
	if !ok {
		return
	}
	if c.Illustrator.ID != u.ID {
		writeError(w, http.StatusForbidden, "forbidden")
		return
	}
	if c.Status != "active" {
		writeError(w, http.StatusConflict, "invalid_state")
		return
	}
	var status string
	err := s.pool.QueryRow(r.Context(), `
		INSERT INTO cover_sketch_deliveries (contract_id, cover_url)
		VALUES ($1, $2)
		ON CONFLICT (contract_id) DO UPDATE
		   SET cover_url = EXCLUDED.cover_url, status = 'submitted',
		       revision_reason = '', submitted_at = now(),
		       reviewed_at = NULL, updated_at = now()
		 WHERE cover_sketch_deliveries.status <> 'approved'
		RETURNING status`, c.ID, body.CoverURL).Scan(&status)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusConflict, "already_accepted")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	s.notify(r.Context(), c.Writer.ID, u.ID, "cover_sketch_submitted",
		"cover", "/studio/writer?tab=offers&part=cover&contract="+c.ID, map[string]any{
			"actor_name": u.DisplayName, "novel_title": c.Novel.Title,
		})
	updated, ok := s.loadCoverContract(w, r, c.ID)
	if !ok {
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"contract": updated})
}

// reviewCoverSketch: POST /cover-contracts/{id}/sketch/review
// Writer approves (releases the 30% tranche) or requests a revision
// (capped by revisions_included, shared with final-cover revisions).
func (s *server) reviewCoverSketch(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	var body struct {
		Decision string `json:"decision"`
		Reason   string `json:"reason"`
	}
	if !decodeStrict(w, r, &body, 4096, false) {
		return
	}
	body.Reason = strings.TrimSpace(body.Reason)
	if body.Decision != "approve" && body.Decision != "revision" {
		writeError(w, http.StatusBadRequest, "invalid_decision")
		return
	}
	if body.Decision == "revision" &&
		(utf8.RuneCountInString(body.Reason) < 3 ||
			utf8.RuneCountInString(body.Reason) > 1000) {
		writeError(w, http.StatusBadRequest, "revision_reason_required")
		return
	}
	c, ok := s.loadCoverContract(w, r, chi.URLParam(r, "id"))
	if !ok {
		return
	}
	if c.Writer.ID != u.ID {
		writeError(w, http.StatusForbidden, "forbidden")
		return
	}
	ctx := r.Context()
	tx, err := s.sqlDB.BeginTx(ctx, nil)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer func() { _ = tx.Rollback() }()

	var contractStatus string
	var escrowTotal, escrowReleased, escrowRefunded int64
	var feePercent, revisionsIncluded int
	err = tx.QueryRowContext(ctx, `
		SELECT status, escrow_total, escrow_released, escrow_refunded,
		       platform_fee_percent, revisions_included
		  FROM cover_contracts WHERE id = $1 FOR UPDATE`, c.ID).
		Scan(&contractStatus, &escrowTotal, &escrowReleased,
			&escrowRefunded, &feePercent, &revisionsIncluded)
	if err != nil {
		s.serverError(w, err)
		return
	}
	if contractStatus != "active" {
		writeError(w, http.StatusConflict, "invalid_state")
		return
	}
	var sketchStatus string
	var sketchRevisions int
	err = tx.QueryRowContext(ctx, `
		SELECT status, revision_count FROM cover_sketch_deliveries
		 WHERE contract_id = $1 FOR UPDATE`, c.ID).
		Scan(&sketchStatus, &sketchRevisions)
	if errors.Is(err, sql.ErrNoRows) {
		writeError(w, http.StatusNotFound, "sketch_not_found")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	if sketchStatus != "submitted" {
		writeError(w, http.StatusConflict, "invalid_state")
		return
	}

	if body.Decision == "revision" {
		if sketchRevisions+c.RevisionCount >= revisionsIncluded {
			writeError(w, http.StatusConflict, "revisions_exhausted")
			return
		}
		if _, err := tx.ExecContext(ctx, `
			UPDATE cover_sketch_deliveries
			   SET status = 'revision', revision_reason = $2,
			       revision_count = revision_count + 1,
			       reviewed_at = now(), updated_at = now()
			 WHERE contract_id = $1`, c.ID, body.Reason); err != nil {
			s.serverError(w, err)
			return
		}
		if err := tx.Commit(); err != nil {
			s.serverError(w, err)
			return
		}
		s.notify(ctx, c.Illustrator.ID, u.ID, "cover_sketch_revision",
			"cover", "/studio/illustrator", map[string]any{
				"actor_name": u.DisplayName, "novel_title": c.Novel.Title,
			})
		updated, ok := s.loadCoverContract(w, r, c.ID)
		if !ok {
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{"contract": updated})
		return
	}

	// Approve: release the sketch tranche of the still-held escrow.
	held := escrowTotal - escrowReleased - escrowRefunded
	tranche := held * sketchTranchePercent / 100
	if tranche > 0 {
		illustratorAmt, feeAmt := splitFee(tranche, feePercent)
		if err := coins.EscrowReleaseTx(ctx, tx, coins.EscrowRelease{
			RefType: "cover_contract", RefID: c.ID, Gross: tranche,
			WorkerID: c.Illustrator.ID, WorkerAmt: illustratorAmt,
			FeeAmt:    feeAmt,
			WorkerKey: "cover-sketch-release:" + c.ID,
			FeeKey:    "cover-sketch-fee:" + c.ID,
		}); err != nil {
			s.serverError(w, err)
			return
		}
		if _, err := tx.ExecContext(ctx, `
			UPDATE cover_contracts
			   SET escrow_released = escrow_released + $2, updated_at = now()
			 WHERE id = $1`, c.ID, tranche); err != nil {
			s.serverError(w, err)
			return
		}
	}
	if _, err := tx.ExecContext(ctx, `
		UPDATE cover_sketch_deliveries
		   SET status = 'approved', released_coins = $2,
		       reviewed_at = now(), updated_at = now()
		 WHERE contract_id = $1`, c.ID, tranche); err != nil {
		s.serverError(w, err)
		return
	}
	if err := tx.Commit(); err != nil {
		s.serverError(w, err)
		return
	}
	s.notify(ctx, c.Illustrator.ID, u.ID, "cover_sketch_approved",
		"cover", "/studio/illustrator", map[string]any{
			"actor_name": u.DisplayName, "novel_title": c.Novel.Title,
			"amount": tranche,
		})
	updated, ok := s.loadCoverContract(w, r, c.ID)
	if !ok {
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"contract": updated, "released_coins": tranche,
	})
}

// --- Studio deals (cover / audiobook): shared party resolution ---------------

type studioDeal struct {
	RefType    string
	ID         string
	WriterID   string
	WorkerID   string
	WriterName string
	WorkerName string
	NovelTitle string
	Status     string
	DeadlineAt *time.Time
	CreatedAt  time.Time
	// Human-readable terms lines for the official document.
	Terms [][2]string
	Href  string
}

// loadStudioDeal resolves {refType}/{id} to the deal and enforces
// party privacy (admins may read, never act as a party).
func (s *server) loadStudioDeal(w http.ResponseWriter, r *http.Request) (studioDeal, user, bool) {
	u, _ := userFromContext(r.Context())
	refType := chi.URLParam(r, "refType")
	id := chi.URLParam(r, "id")
	var d studioDeal
	d.RefType, d.ID = refType, id
	if refType != "cover_contract" && refType != "audiobook_project" {
		writeError(w, http.StatusBadRequest, "invalid_ref_type")
		return d, u, false
	}
	if !uuidRe.MatchString(id) {
		writeError(w, http.StatusNotFound, "contract_not_found")
		return d, u, false
	}
	var err error
	if refType == "cover_contract" {
		var price int
		var escrowTotal, escrowReleased, escrowRefunded int64
		var fee, revisions, revisionCount int
		err = s.pool.QueryRow(r.Context(), `
			SELECT c.writer_id::text, w.display_name,
			       c.illustrator_id::text, i.display_name,
			       n.title, c.status, c.deadline_at, c.created_at,
			       c.price_coins, c.escrow_total, c.escrow_released,
			       c.escrow_refunded, c.platform_fee_percent,
			       c.revisions_included, c.revision_count
			  FROM cover_contracts c
			  JOIN users w ON w.id = c.writer_id
			  JOIN users i ON i.id = c.illustrator_id
			  JOIN novels n ON n.id = c.novel_id
			 WHERE c.id = $1`, id).
			Scan(&d.WriterID, &d.WriterName, &d.WorkerID, &d.WorkerName,
				&d.NovelTitle, &d.Status, &d.DeadlineAt, &d.CreatedAt,
				&price, &escrowTotal, &escrowReleased, &escrowRefunded,
				&fee, &revisions, &revisionCount)
		if err == nil {
			d.Href = "/studio/writer?tab=offers&part=cover&contract=" + id
			d.Terms = [][2]string{
				{"Jenis kontrak", "Ilustrasi cover"},
				{"Harga total", fmt.Sprintf("%d Koin", price)},
				{"Biaya platform (saat kontrak dibuat)", fmt.Sprintf("%d%%", fee)},
				{"Revisi termasuk / terpakai",
					fmt.Sprintf("%d / %d", revisions, revisionCount)},
				{"Dana tahanan (total / cair / dikembalikan / tertahan)", fmt.Sprintf(
					"%d / %d / %d / %d Koin", escrowTotal, escrowReleased,
					escrowRefunded, escrowTotal-escrowReleased-escrowRefunded)},
			}
		}
	} else {
		var scheme, language string
		var price, share *int
		var chapters, delivered, fee, revisions int
		var escrowTotal, escrowReleased, escrowRefunded int64
		err = s.pool.QueryRow(r.Context(), `
			SELECT p.writer_id::text, w.display_name,
			       p.voice_actor_id::text, v.display_name,
			       n.title, p.status, p.deadline_at, p.created_at,
			       p.scheme, p.price_coins, p.revenue_share_percent,
			       p.chapters_count, p.delivered_chapters, p.language,
			       p.escrow_total, p.escrow_released, p.escrow_refunded,
			       p.platform_fee_percent, p.revisions_included
			  FROM audiobook_projects p
			  JOIN users w ON w.id = p.writer_id
			  JOIN users v ON v.id = p.voice_actor_id
			  JOIN novels n ON n.id = p.novel_id
			 WHERE p.id = $1`, id).
			Scan(&d.WriterID, &d.WriterName, &d.WorkerID, &d.WorkerName,
				&d.NovelTitle, &d.Status, &d.DeadlineAt, &d.CreatedAt,
				&scheme, &price, &share, &chapters, &delivered, &language,
				&escrowTotal, &escrowReleased, &escrowRefunded,
				&fee, &revisions)
		if err == nil {
			d.Href = "/studio/writer?tab=offers&part=audio&project=" + id
			priceText, shareText := "-", "-"
			if price != nil {
				priceText = fmt.Sprintf("%d Koin", *price)
			}
			if share != nil {
				shareText = fmt.Sprintf("%d%%", *share)
			}
			d.Terms = [][2]string{
				{"Jenis kontrak", "Sulih suara audiobook"},
				{"Skema pembayaran", contractSchemeLabelID(scheme)},
				{"Harga total", priceText},
				{"Bagi hasil Kreator", shareText},
				{"Bahasa", language},
				{"Jumlah Bab / terkirim",
					fmt.Sprintf("%d / %d", chapters, delivered)},
				{"Biaya platform (saat kontrak dibuat)", fmt.Sprintf("%d%%", fee)},
				{"Revisi termasuk per Bab", fmt.Sprintf("%d", revisions)},
				{"Dana tahanan (total / cair / dikembalikan / tertahan)", fmt.Sprintf(
					"%d / %d / %d / %d Koin", escrowTotal, escrowReleased,
					escrowRefunded, escrowTotal-escrowReleased-escrowRefunded)},
			}
		}
	}
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "contract_not_found")
		return d, u, false
	}
	if err != nil {
		s.serverError(w, err)
		return d, u, false
	}
	if d.WriterID != u.ID && d.WorkerID != u.ID && !isAdmin(u) {
		writeError(w, http.StatusForbidden, "forbidden")
		return d, u, false
	}
	return d, u, true
}

func (d studioDeal) counterparty(actorID string) string {
	if actorID == d.WriterID {
		return d.WorkerID
	}
	return d.WriterID
}

// hrefFor: the writer decides cover/audio deals in Studio
// Penulis tab Penawaran; the worker keeps their role studio.
// d.Href carries the writer destination.
func (d studioDeal) hrefFor(userID string) string {
	if userID == d.WriterID {
		return d.Href
	}
	if d.RefType == "cover_contract" {
		return "/studio/illustrator"
	}
	return "/studio/voice"
}

func (d studioDeal) category() string {
	if d.RefType == "cover_contract" {
		return "cover"
	}
	return "audiobook"
}

// listStudioDealMessages: GET /studio-deals/{refType}/{id}/messages
func (s *server) listStudioDealMessages(w http.ResponseWriter, r *http.Request) {
	d, _, ok := s.loadStudioDeal(w, r)
	if !ok {
		return
	}
	rows, err := s.pool.Query(r.Context(), `
		SELECT m.id::text, m.sender_id::text, u.display_name, m.body,
		       m.created_at
		  FROM studio_deal_messages m
		  JOIN users u ON u.id = m.sender_id
		 WHERE m.ref_type = $1 AND m.ref_id = $2
		 ORDER BY m.created_at DESC, m.id DESC LIMIT 500`, d.RefType, d.ID)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer rows.Close()
	messages := []contractMessage{}
	for rows.Next() {
		var m contractMessage
		if err := rows.Scan(&m.ID, &m.SenderID, &m.SenderName, &m.Body,
			&m.CreatedAt); err != nil {
			s.serverError(w, err)
			return
		}
		messages = append(messages, m)
	}
	if err := rows.Err(); err != nil {
		s.serverError(w, err)
		return
	}
	// Newest 500, presented chronologically: the old ASC+LIMIT
	// silently hid every message after the 500th.
	for i, j := 0, len(messages)-1; i < j; i, j = i+1, j-1 {
		messages[i], messages[j] = messages[j], messages[i]
	}
	writeJSON(w, http.StatusOK, map[string]any{"messages": messages})
}

// sendStudioDealMessage: POST /studio-deals/{refType}/{id}/messages
func (s *server) sendStudioDealMessage(w http.ResponseWriter, r *http.Request) {
	d, u, ok := s.loadStudioDeal(w, r)
	if !ok {
		return
	}
	if d.WriterID != u.ID && d.WorkerID != u.ID {
		writeError(w, http.StatusForbidden, "forbidden")
		return
	}
	var body struct {
		Body string `json:"body"`
	}
	if !decodeStrict(w, r, &body, 8192, false) {
		return
	}
	body.Body = strings.TrimSpace(body.Body)
	if n := utf8.RuneCountInString(body.Body); n < 1 || n > 4000 {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}
	var m contractMessage
	err := s.pool.QueryRow(r.Context(), `
		INSERT INTO studio_deal_messages (ref_type, ref_id, sender_id, body)
		VALUES ($1, $2, $3, $4)
		RETURNING id::text, sender_id::text, body, created_at`,
		d.RefType, d.ID, u.ID, body.Body).
		Scan(&m.ID, &m.SenderID, &m.Body, &m.CreatedAt)
	if err != nil {
		s.serverError(w, err)
		return
	}
	m.SenderName = u.DisplayName
	s.notify(r.Context(), d.counterparty(u.ID), u.ID, "contract_message",
		d.category(), d.hrefFor(d.counterparty(u.ID)), map[string]any{
			"actor_name": u.DisplayName, "novel_title": d.NovelTitle,
		})
	writeJSON(w, http.StatusCreated, map[string]any{"message": m})
}

// --- Studio deal deadline extensions ------------------------------------------

type studioExtension struct {
	ID          string     `json:"id"`
	RequestedBy string     `json:"requested_by"`
	Days        int        `json:"days"`
	Reason      string     `json:"reason"`
	Status      string     `json:"status"`
	CreatedAt   time.Time  `json:"created_at"`
	DecidedAt   *time.Time `json:"decided_at"`
}

const studioExtensionCols = `id::text, requested_by::text, days, reason,
	status, created_at, decided_at`

func scanStudioExtension(row pgx.Row) (studioExtension, error) {
	var e studioExtension
	err := row.Scan(&e.ID, &e.RequestedBy, &e.Days, &e.Reason,
		&e.Status, &e.CreatedAt, &e.DecidedAt)
	return e, err
}

// listStudioExtensions: GET /studio-deals/{refType}/{id}/deadline-extensions
func (s *server) listStudioExtensions(w http.ResponseWriter, r *http.Request) {
	d, _, ok := s.loadStudioDeal(w, r)
	if !ok {
		return
	}
	rows, err := s.pool.Query(r.Context(),
		`SELECT `+studioExtensionCols+` FROM studio_deadline_extensions
		  WHERE ref_type = $1 AND ref_id = $2
		  ORDER BY created_at DESC LIMIT 50`, d.RefType, d.ID)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer rows.Close()
	extensions := []studioExtension{}
	for rows.Next() {
		e, err := scanStudioExtension(rows)
		if err != nil {
			s.serverError(w, err)
			return
		}
		extensions = append(extensions, e)
	}
	if err := rows.Err(); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"extensions": extensions, "deadline_at": d.DeadlineAt,
	})
}

// requestStudioExtension: POST /studio-deals/{refType}/{id}/deadline-extension
func (s *server) requestStudioExtension(w http.ResponseWriter, r *http.Request) {
	d, u, ok := s.loadStudioDeal(w, r)
	if !ok {
		return
	}
	if d.WriterID != u.ID && d.WorkerID != u.ID {
		writeError(w, http.StatusForbidden, "forbidden")
		return
	}
	if d.Status != "active" && d.Status != "delivered" {
		writeError(w, http.StatusConflict, "invalid_state")
		return
	}
	var body struct {
		Days   int    `json:"days"`
		Reason string `json:"reason"`
	}
	if !decodeStrict(w, r, &body, 4096, false) {
		return
	}
	body.Reason = strings.TrimSpace(body.Reason)
	if body.Days < 1 || body.Days > 180 ||
		utf8.RuneCountInString(body.Reason) < 3 ||
		utf8.RuneCountInString(body.Reason) > 1000 {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}
	e, err := scanStudioExtension(s.pool.QueryRow(r.Context(), `
		INSERT INTO studio_deadline_extensions
		  (ref_type, ref_id, requested_by, days, reason)
		VALUES ($1, $2, $3, $4, $5)
		RETURNING `+studioExtensionCols,
		d.RefType, d.ID, u.ID, body.Days, body.Reason))
	if isUniqueViolation(err) {
		writeError(w, http.StatusConflict, "extension_pending")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	s.notify(r.Context(), d.counterparty(u.ID), u.ID, "contract_extension",
		d.category(), d.hrefFor(d.counterparty(u.ID)), map[string]any{
			"actor_name": u.DisplayName, "novel_title": d.NovelTitle,
		})
	writeJSON(w, http.StatusCreated, map[string]any{"extension": e})
}

// decideStudioExtension: POST
// /studio-deals/{refType}/{id}/deadline-extension/{eid}/approve|reject
// Only the counterparty of the requester decides; approval moves the
// deal deadline out by the requested days (from the current deadline,
// or from now when none/past).
func (s *server) decideStudioExtension(w http.ResponseWriter, r *http.Request) {
	d, u, ok := s.loadStudioDeal(w, r)
	if !ok {
		return
	}
	var body struct{}
	if !decodeStrict(w, r, &body, 1024, true) {
		return
	}
	approve := strings.HasSuffix(r.URL.Path, "/approve")
	eid := chi.URLParam(r, "eid")
	if !uuidRe.MatchString(eid) {
		writeError(w, http.StatusNotFound, "extension_not_found")
		return
	}
	ctx := r.Context()
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer tx.Rollback(ctx)
	var requestedBy, status string
	var days int
	err = tx.QueryRow(ctx, `
		SELECT requested_by::text, days, status
		  FROM studio_deadline_extensions
		 WHERE id = $1 AND ref_type = $2 AND ref_id = $3 FOR UPDATE`,
		eid, d.RefType, d.ID).Scan(&requestedBy, &days, &status)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "extension_not_found")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	if requestedBy == u.ID || (d.WriterID != u.ID && d.WorkerID != u.ID) {
		writeError(w, http.StatusForbidden, "forbidden")
		return
	}
	if status != "pending" {
		writeError(w, http.StatusConflict, "invalid_state")
		return
	}
	newStatus := "rejected"
	if approve {
		newStatus = "approved"
	}
	if _, err := tx.Exec(ctx, `
		UPDATE studio_deadline_extensions
		   SET status = $2, decided_by = $3, decided_at = now()
		 WHERE id = $1`, eid, newStatus, u.ID); err != nil {
		s.serverError(w, err)
		return
	}
	if approve {
		table := "cover_contracts"
		if d.RefType == "audiobook_project" {
			table = "audiobook_projects"
		}
		if _, err := tx.Exec(ctx, `
			UPDATE `+table+`
			   SET deadline_at = GREATEST(COALESCE(deadline_at, now()), now())
			                     + make_interval(days => $2),
			       updated_at = now()
			 WHERE id = $1`, d.ID, days); err != nil {
			s.serverError(w, err)
			return
		}
	}
	if err := tx.Commit(ctx); err != nil {
		s.serverError(w, err)
		return
	}
	s.notify(ctx, requestedBy, u.ID, "contract_extension_decided",
		d.category(), d.hrefFor(requestedBy), map[string]any{
			"actor_name": u.DisplayName, "novel_title": d.NovelTitle,
		})
	writeJSON(w, http.StatusOK, map[string]any{"status": newStatus})
}

// studioDealDocument: GET /studio-deals/{refType}/{id}/document
// Printable official document, same shape as the marketplace one.
func (s *server) studioDealDocument(w http.ResponseWriter, r *http.Request) {
	d, _, ok := s.loadStudioDeal(w, r)
	if !ok {
		return
	}
	deadline := "-"
	if d.DeadlineAt != nil {
		deadline = formatDateTimeID(*d.DeadlineAt)
	}
	var terms strings.Builder
	for _, term := range d.Terms {
		fmt.Fprintf(&terms, "<tr><td>%s</td><td>%s</td></tr>",
			html.EscapeString(term[0]), html.EscapeString(term[1]))
	}
	doc := fmt.Sprintf(`<!DOCTYPE html>
<html lang="id"><head><meta charset="utf-8">
<title>Dokumen Kontrak AKSPEN RUSA %s</title>
<style>body{font-family:Georgia,serif;max-width:760px;margin:40px auto;color:#1c2733;line-height:1.6;padding:0 20px}
h1{font-size:24px;border-bottom:3px solid #38b6e3;padding-bottom:10px}
table{width:100%%;border-collapse:collapse;margin:16px 0}
td,th{border:1px solid #cfdde6;padding:8px 10px;text-align:left;font-size:14px}
td:first-child{width:280px;color:#4a5a68}
.small{font-size:12px;color:#6a7a88}
@media print{body{margin:0}}</style></head><body>
<h1>Dokumen Kontrak AKSPEN RUSA</h1>
<p class="small">Nomor kontrak: %s · Diterbitkan %s · Status: %s</p>
<table>
<tr><td>Pihak pertama (Penulis)</td><td>%s</td></tr>
<tr><td>Pihak kedua (Kreator)</td><td>%s</td></tr>
<tr><td>Novel</td><td>%s</td></tr>
%s
<tr><td>Tenggat waktu</td><td>%s</td></tr>
<tr><td>Dimulai</td><td>%s</td></tr>
</table>
<p>Dokumen ini diterbitkan otomatis dari data kontrak AKSPEN RUSA dan
menjadi ringkasan resmi kesepakatan kedua pihak di platform. Ketentuan
dana tahanan, sengketa, dan pembatalan mengikuti Syarat Layanan AKSPEN RUSA
yang berlaku saat kontrak dibuat.</p>
<p class="small">AKSPEN RUSA · Dokumen elektronik — tidak memerlukan tanda tangan basah.</p>
</body></html>`,
		html.EscapeString(d.ID), html.EscapeString(d.ID),
		formatDateTimeID(time.Now()),
		html.EscapeString(contractStatusLabelID(d.Status)),
		html.EscapeString(d.WriterName), html.EscapeString(d.WorkerName),
		html.EscapeString(d.NovelTitle), terms.String(), deadline,
		formatDateTimeID(d.CreatedAt))
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	w.Header().Set("Content-Disposition",
		fmt.Sprintf("attachment; filename=\"kontrak-akspen-rusa-%s.html\"", d.ID[:8]))
	_, _ = w.Write([]byte(doc))
}

// studioDealHistory: GET /studio-deals/{refType}/{id}/history
func (s *server) studioDealHistory(w http.ResponseWriter, r *http.Request) {
	d, _, ok := s.loadStudioDeal(w, r)
	if !ok {
		return
	}
	events := []contractHistoryEvent{
		{At: d.CreatedAt, Kind: "created", Detail: "Kontrak dibuat"},
	}
	rows, err := s.pool.Query(r.Context(), `
		SELECT created_at, kind, amount FROM coin_ledger
		 WHERE ref_type = $1 AND ref_id = $2
		 ORDER BY created_at ASC LIMIT 200`, d.RefType, d.ID)
	if err == nil {
		defer rows.Close()
		for rows.Next() {
			var at time.Time
			var kind string
			var amount int64
			if rows.Scan(&at, &kind, &amount) == nil {
				a := amount
				events = append(events, contractHistoryEvent{
					At: at, Kind: "payment_" + kind,
					Detail: ledgerKindLabelID(kind), Amount: &a,
				})
			}
		}
	}
	extRows, err := s.pool.Query(r.Context(), `
		SELECT created_at, days, status, decided_at
		  FROM studio_deadline_extensions
		 WHERE ref_type = $1 AND ref_id = $2`, d.RefType, d.ID)
	if err == nil {
		defer extRows.Close()
		for extRows.Next() {
			var at time.Time
			var days int
			var status string
			var decidedAt *time.Time
			if extRows.Scan(&at, &days, &status, &decidedAt) == nil {
				events = append(events, contractHistoryEvent{
					At: at, Kind: "deadline_extension_requested",
					Detail: fmt.Sprintf("Perpanjangan tenggat %d hari diminta", days),
				})
				if decidedAt != nil {
					events = append(events, contractHistoryEvent{
						At: *decidedAt, Kind: "deadline_extension_" + status,
						Detail: fmt.Sprintf("Perpanjangan tenggat %d hari: %s", days, contractStatusLabelID(status)),
					})
				}
			}
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{"events": events})
}

// --- Bid / application withdrawal ----------------------------------------------

// withdrawOwnBid flips the caller's pending bid/application to
// withdrawn. table is always a literal from this file.
func (s *server) withdrawOwnBid(w http.ResponseWriter, r *http.Request, table, ownerCol, jobCol string) {
	u, _ := userFromContext(r.Context())
	var body struct{}
	if !decodeStrict(w, r, &body, 1024, true) {
		return
	}
	bidID := chi.URLParam(r, "bidId")
	if bidID == "" {
		bidID = chi.URLParam(r, "appId")
	}
	if !uuidRe.MatchString(bidID) || !uuidRe.MatchString(chi.URLParam(r, "id")) {
		writeError(w, http.StatusNotFound, "bid_not_found")
		return
	}
	tag, err := s.pool.Exec(r.Context(),
		`UPDATE `+table+` SET status = 'withdrawn', updated_at = now()
		  WHERE id = $1 AND `+jobCol+` = $2 AND `+ownerCol+` = $3
		    AND status = 'pending'`,
		bidID, chi.URLParam(r, "id"), u.ID)
	if err != nil {
		s.serverError(w, err)
		return
	}
	if tag.RowsAffected() == 0 {
		writeError(w, http.StatusConflict, "invalid_state")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"status": "withdrawn"})
}

func (s *server) withdrawJobBid(w http.ResponseWriter, r *http.Request) {
	s.withdrawOwnBid(w, r, "job_bids", "bidder_id", "job_id")
}

func (s *server) withdrawCoverBid(w http.ResponseWriter, r *http.Request) {
	s.withdrawOwnBid(w, r, "cover_bids", "bidder_id", "job_id")
}

func (s *server) withdrawAudiobookApplication(w http.ResponseWriter, r *http.Request) {
	s.withdrawOwnBid(w, r, "audiobook_applications", "applicant_id", "job_id")
}
