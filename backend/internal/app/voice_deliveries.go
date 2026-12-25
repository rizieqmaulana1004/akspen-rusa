package app

// Audiobook chapter deliveries (migration 000031): the voice actor
// uploads one audio file per chapter; the writer listens (party-only
// streaming with range support) and accepts or requests revision
// with a reason. Accepting releases that chapter's escrow share
// (worker + platform fee snapshot) in the same transaction.
// Audio files are paid deliverables: random names on disk, never a
// public URL — bytes are served only to project parties.

import (
	"bytes"
	"crypto/rand"
	"database/sql"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"

	"novelovia/backend/internal/coins"
)

const maxAudioBytes = 50 << 20 // 50MB per chapter

var audioNameRe = regexp.MustCompile(`^[a-f0-9]{32}\.(mp3|m4a|wav|ogg|webm|aac|amr)$`)

// Stored extension is decided by magic bytes, cross-checked with
// the client filename — never by http.DetectContentType strings:
// Go sniffs Ogg as application/ogg (not audio/ogg) and WAV as
// audio/wave (not audio/wav), so the old string checks rejected
// every real .ogg/.wav upload, including Firefox-Android
// MediaRecorder takes (audio/ogg;codecs=opus). M4A/MP4 brands
// sniff as video/mp4 or application/octet-stream depending on the
// ftyp brand, which also let arbitrary binaries renamed .m4a pass;
// the ftyp box check below is both wider (Safari/HP brands) and
// stricter (real container required).
// isWebmOpus sniffs a browser MediaRecorder take: EBML magic,
// DocType "webm" (rejects Matroska .mkv renamed to .webm), and an
// Opus codec id in the track header. All three must appear in the
// header region; the client filename/content-type alone never pass.
func isWebmOpus(data []byte) bool {
	if len(data) < 4 || !bytes.Equal(data[:4], []byte{0x1a, 0x45, 0xdf, 0xa3}) {
		return false
	}
	head := data
	if len(head) > 64<<10 {
		head = head[:64<<10]
	}
	return bytes.Contains(head, []byte("webm")) &&
		bytes.Contains(head, []byte("A_OPUS"))
}

// audioContentType maps a stored extension to the served type.
// Explicit (not ServeContent's guess) so .webm voice takes stream
// as audio/webm; codecs=opus, never video/webm.
func audioContentType(name string) string {
	switch strings.ToLower(filepath.Ext(name)) {
	case ".mp3":
		return "audio/mpeg"
	case ".m4a":
		return "audio/mp4"
	case ".wav":
		return "audio/wav"
	case ".ogg":
		return "audio/ogg"
	case ".webm":
		return "audio/webm; codecs=opus"
	case ".aac":
		return "audio/aac"
	case ".amr":
		return "audio/amr"
	}
	return "application/octet-stream"
}

// audioTransferWindow bounds one audio upload/playback request.
// The server-wide Read/WriteTimeout is 60s and the handler context
// was 60s too: a chapter take (MBs) over a phone uplink / home
// tunnel, or streaming it back on a slow connection, was cut
// mid-flight even though the size cap allows 50MiB. Audio handlers
// extend their own connection deadlines (ResponseController) and
// requestTimeoutForPath grants the same window, so the global
// slowloris-tight defaults stay for everything else.
const audioTransferWindow = 15 * time.Minute

func extendAudioDeadlines(w http.ResponseWriter) {
	rc := http.NewResponseController(w)
	deadline := time.Now().Add(audioTransferWindow)
	// Best-effort: httptest recorders and exotic wrappers may not
	// support deadlines; the request then keeps server defaults.
	_ = rc.SetReadDeadline(deadline)
	_ = rc.SetWriteDeadline(deadline)
}

func hasPrefixBytes(data, prefix []byte) bool {
	return len(data) >= len(prefix) && bytes.Equal(data[:len(prefix)], prefix)
}

// isFtypContainer: ISO-BMFF (MP4/M4A/3GP) — box size then "ftyp"
// at offset 4. Safari MediaRecorder (audio/mp4), Android recorder
// apps (.m4a/.mp4/.3gp) all start this way whatever the brand.
func isFtypContainer(data []byte) bool {
	return len(data) >= 12 && string(data[4:8]) == "ftyp"
}

func isOggAudio(data []byte) bool {
	if !hasPrefixBytes(data, []byte("OggS")) {
		return false
	}
	head := data
	if len(head) > 64<<10 {
		head = head[:64<<10]
	}
	// Opus (Firefox/WhatsApp .opus) or Vorbis identification header;
	// a bare Ogg container (e.g. Theora video) does not pass.
	return bytes.Contains(head, []byte("OpusHead")) ||
		bytes.Contains(head, []byte("\x01vorbis"))
}

func isMp3(data []byte) bool {
	if hasPrefixBytes(data, []byte("ID3")) {
		return true
	}
	// MPEG audio frame sync: 11 sync bits, layer bits non-zero.
	return len(data) >= 2 && data[0] == 0xff && data[1]&0xe0 == 0xe0 &&
		data[1]&0x06 != 0
}

func isAdtsAac(data []byte) bool {
	// ADTS syncword 0xFFF with layer bits always 00 (unlike MP3).
	return len(data) >= 2 && data[0] == 0xff && data[1]&0xf6 == 0xf0
}

// audioExtension validates magic bytes against the filename family
// and returns the stored extension. contentType (the sniffed or
// client-declared type) is deliberately not trusted — see above.
func audioExtension(data []byte, _ string, filename string) (string, bool) {
	lower := strings.ToLower(filename)
	switch {
	case strings.HasSuffix(lower, ".webm") && isWebmOpus(data):
		return ".webm", true
	case strings.HasSuffix(lower, ".mp3") && isMp3(data):
		return ".mp3", true
	case strings.HasSuffix(lower, ".wav") &&
		hasPrefixBytes(data, []byte("RIFF")) &&
		len(data) >= 12 && string(data[8:12]) == "WAVE":
		return ".wav", true
	case (strings.HasSuffix(lower, ".ogg") ||
		strings.HasSuffix(lower, ".opus")) && isOggAudio(data):
		return ".ogg", true
	case (strings.HasSuffix(lower, ".m4a") ||
		strings.HasSuffix(lower, ".mp4") ||
		strings.HasSuffix(lower, ".3gp") ||
		strings.HasSuffix(lower, ".3ga")) && isFtypContainer(data):
		return ".m4a", true
	case strings.HasSuffix(lower, ".aac") && isAdtsAac(data):
		return ".aac", true
	case strings.HasSuffix(lower, ".amr") &&
		(hasPrefixBytes(data, []byte("#!AMR\n")) ||
			hasPrefixBytes(data, []byte("#!AMR-WB\n"))):
		return ".amr", true
	}
	return "", false
}

func (s *server) audioDir() string {
	dir := s.cfg.UploadDir
	if dir == "" {
		dir = "uploads"
	}
	return filepath.Join(dir, "audio")
}

type audioDelivery struct {
	ID              string     `json:"id"`
	ChapterNumber   int        `json:"chapter_number"`
	DurationSeconds int        `json:"duration_seconds"`
	Status          string     `json:"status"`
	RevisionReason  string     `json:"revision_reason"`
	RevisionCount   int        `json:"revision_count"`
	ReleasedCoins   int64      `json:"released_coins"`
	SubmittedAt     time.Time  `json:"submitted_at"`
	ReviewedAt      *time.Time `json:"reviewed_at"`
}

func (s *server) audioProjectParty(w http.ResponseWriter, r *http.Request) (audiobookProject, user, bool) {
	u, _ := userFromContext(r.Context())
	p, ok := s.loadAudiobookProject(w, r, chi.URLParam(r, "id"))
	if !ok {
		return p, u, false
	}
	if p.Writer.ID != u.ID && p.VoiceActor.ID != u.ID && !isAdmin(u) {
		writeError(w, http.StatusForbidden, "forbidden")
		return p, u, false
	}
	return p, u, true
}

// listAudioDeliveries: GET /audiobook/projects/{id}/deliveries
func (s *server) listAudioDeliveries(w http.ResponseWriter, r *http.Request) {
	p, _, ok := s.audioProjectParty(w, r)
	if !ok {
		return
	}
	rows, err := s.pool.Query(r.Context(), `
		SELECT id::text, chapter_number, duration_seconds, status,
		       revision_reason, revision_count, released_coins,
		       submitted_at, reviewed_at
		  FROM audiobook_deliveries
		 WHERE project_id = $1
		 ORDER BY chapter_number ASC`, p.ID)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer rows.Close()
	deliveries := []audioDelivery{}
	for rows.Next() {
		var d audioDelivery
		if err := rows.Scan(&d.ID, &d.ChapterNumber, &d.DurationSeconds,
			&d.Status, &d.RevisionReason, &d.RevisionCount,
			&d.ReleasedCoins, &d.SubmittedAt, &d.ReviewedAt); err != nil {
			s.serverError(w, err)
			return
		}
		deliveries = append(deliveries, d)
	}
	if err := rows.Err(); err != nil {
		s.serverError(w, err)
		return
	}
	// Recording-room meta (deadline, pronunciation notes, revision
	// terms) rides along so the voice studio needs no extra call;
	// party check above already gates it.
	var deadlineAt *time.Time
	var pronunciation string
	var revisionsIncluded int
	_ = s.pool.QueryRow(r.Context(), `
		SELECT deadline_at, pronunciation_notes, revisions_included
		  FROM audiobook_projects WHERE id = $1`, p.ID).
		Scan(&deadlineAt, &pronunciation, &revisionsIncluded)
	writeJSON(w, http.StatusOK, map[string]any{
		"deliveries":          deliveries,
		"deadline_at":         deadlineAt,
		"pronunciation_notes": pronunciation,
		"revisions_included":  revisionsIncluded,
	})
}

// uploadAudioDelivery: POST /audiobook/projects/{id}/deliveries
// multipart: audio file, chapter_number, duration_seconds.
func (s *server) uploadAudioDelivery(w http.ResponseWriter, r *http.Request) {
	p, u, ok := s.audioProjectParty(w, r)
	if !ok {
		return
	}
	if p.VoiceActor.ID != u.ID {
		writeError(w, http.StatusForbidden, "forbidden")
		return
	}
	if p.Status != "active" {
		writeError(w, http.StatusConflict, "invalid_state")
		return
	}
	extendAudioDeadlines(w)
	r.Body = http.MaxBytesReader(w, r.Body, maxAudioBytes+(1<<20))
	if err := r.ParseMultipartForm(8 << 20); err != nil {
		writeError(w, http.StatusBadRequest, "invalid_upload")
		return
	}
	chapterNumber, err := strconv.Atoi(r.FormValue("chapter_number"))
	if err != nil || chapterNumber < 1 || chapterNumber > p.ChaptersCount {
		writeError(w, http.StatusBadRequest, "invalid_chapter_number")
		return
	}
	duration, _ := strconv.Atoi(r.FormValue("duration_seconds"))
	if duration < 0 || duration > 86400 {
		duration = 0
	}
	// An accepted chapter is final; resubmission would double-pay.
	var existingStatus, existingName string
	err = s.pool.QueryRow(r.Context(), `
		SELECT status, audio_name FROM audiobook_deliveries
		 WHERE project_id = $1 AND chapter_number = $2`,
		p.ID, chapterNumber).Scan(&existingStatus, &existingName)
	if err == nil && existingStatus == "accepted" {
		writeError(w, http.StatusConflict, "already_accepted")
		return
	}
	file, header, err := r.FormFile("audio")
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid_upload")
		return
	}
	defer file.Close()
	data, err := io.ReadAll(io.LimitReader(file, maxAudioBytes+1))
	if err != nil || len(data) == 0 {
		writeError(w, http.StatusBadRequest, "invalid_upload")
		return
	}
	if len(data) > maxAudioBytes {
		writeError(w, http.StatusRequestEntityTooLarge, "audio_too_large")
		return
	}
	ext, ok := audioExtension(data, http.DetectContentType(data), header.Filename)
	if !ok {
		writeError(w, http.StatusBadRequest, "invalid_audio_type")
		return
	}
	random := make([]byte, 16)
	if _, err := rand.Read(random); err != nil {
		s.serverError(w, err)
		return
	}
	name := hex.EncodeToString(random) + ext
	dir := s.audioDir()
	if err := os.MkdirAll(dir, 0o755); err != nil {
		s.serverError(w, err)
		return
	}
	if err := os.WriteFile(filepath.Join(dir, name), data, 0o600); err != nil {
		s.serverError(w, err)
		return
	}
	var deliveryID string
	err = s.pool.QueryRow(r.Context(), `
		INSERT INTO audiobook_deliveries
		  (project_id, chapter_number, audio_name, duration_seconds, status)
		VALUES ($1, $2, $3, $4, 'submitted')
		ON CONFLICT (project_id, chapter_number)
		DO UPDATE SET audio_name = EXCLUDED.audio_name,
		              duration_seconds = EXCLUDED.duration_seconds,
		              status = 'submitted', revision_reason = '',
		              submitted_at = now(), reviewed_at = NULL
		WHERE audiobook_deliveries.status <> 'accepted'
		RETURNING id::text`,
		p.ID, chapterNumber, name, duration).Scan(&deliveryID)
	if errors.Is(err, pgx.ErrNoRows) {
		// Accepted between the pre-check and the upsert: the
		// WHERE clause refused the overwrite. That is a clean
		// conflict, not a 500; drop the just-written file.
		_ = os.Remove(filepath.Join(dir, name))
		writeError(w, http.StatusConflict, "already_accepted")
		return
	}
	if err != nil {
		_ = os.Remove(filepath.Join(dir, name))
		s.serverError(w, err)
		return
	}
	// Resubmission replaced the take: remove the orphaned old
	// file so repeated revisions do not fill the disk.
	if existingName != "" && existingName != name &&
		audioNameRe.MatchString(existingName) {
		_ = os.Remove(filepath.Join(dir, existingName))
	}
	// Progress counter follows submitted-or-accepted chapters.
	_, _ = s.pool.Exec(r.Context(), `
		UPDATE audiobook_projects SET
		  delivered_chapters = (SELECT COUNT(*) FROM audiobook_deliveries
		                         WHERE project_id = $1),
		  updated_at = now()
		 WHERE id = $1`, p.ID)
	s.notify(r.Context(), p.Writer.ID, u.ID, "audio_delivered", "audiobook",
		"/studio/writer?tab=offers&part=audio&project="+p.ID, map[string]any{
			"actor_name": u.DisplayName, "novel_title": p.Novel.Title,
			"chapter_number": chapterNumber,
		})
	writeJSON(w, http.StatusCreated, map[string]any{
		"delivery": map[string]any{
			"id": deliveryID, "chapter_number": chapterNumber,
			"status": "submitted",
		},
	})
}

// serveAudioDelivery: GET
// /audiobook/projects/{id}/deliveries/{deliveryId}/audio — party-only.
func (s *server) serveAudioDelivery(w http.ResponseWriter, r *http.Request) {
	p, _, ok := s.audioProjectParty(w, r)
	if !ok {
		return
	}
	var name string
	err := s.pool.QueryRow(r.Context(), `
		SELECT audio_name FROM audiobook_deliveries
		 WHERE id = $1 AND project_id = $2`,
		chi.URLParam(r, "deliveryId"), p.ID).Scan(&name)
	if err != nil || !audioNameRe.MatchString(name) {
		writeError(w, http.StatusNotFound, "delivery_not_found")
		return
	}
	file, err := os.Open(filepath.Join(s.audioDir(), name))
	if err != nil {
		writeError(w, http.StatusNotFound, "delivery_not_found")
		return
	}
	defer file.Close()
	info, err := file.Stat()
	if err != nil {
		s.serverError(w, err)
		return
	}
	extendAudioDeadlines(w)
	w.Header().Set("Cache-Control", "private, no-store")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Header().Set("Content-Type", audioContentType(name))
	http.ServeContent(w, r, name, info.ModTime(), file)
}

// reviewAudioDelivery: POST
// /audiobook/projects/{id}/deliveries/{deliveryId}/review
// Body {decision: "accept"|"revision", reason}. Accept releases the
// chapter's escrow share: floor(total/chapters), last chapter takes
// the remainder so shares sum exactly to escrow_total.
func (s *server) reviewAudioDelivery(w http.ResponseWriter, r *http.Request) {
	p, u, ok := s.audioProjectParty(w, r)
	if !ok {
		return
	}
	if p.Writer.ID != u.ID {
		writeError(w, http.StatusForbidden, "forbidden")
		return
	}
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
	deliveryID := chi.URLParam(r, "deliveryId")
	ctx := r.Context()
	tx, err := s.sqlDB.BeginTx(ctx, nil)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer func() { _ = tx.Rollback() }()

	var chapterNumber, revisionCount int
	var status string
	err = tx.QueryRowContext(ctx, `
		SELECT chapter_number, status, revision_count
		  FROM audiobook_deliveries
		 WHERE id = $1 AND project_id = $2 FOR UPDATE`,
		deliveryID, p.ID).Scan(&chapterNumber, &status, &revisionCount)
	if errors.Is(err, sql.ErrNoRows) {
		writeError(w, http.StatusNotFound, "delivery_not_found")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	if status != "submitted" {
		writeError(w, http.StatusConflict, "invalid_state")
		return
	}

	if body.Decision == "revision" {
		// revisions_included is a real cap per chapter, not display
		// text: past it the writer accepts or disputes.
		var revisionsIncluded int
		if err := tx.QueryRowContext(ctx,
			`SELECT revisions_included FROM audiobook_projects
			  WHERE id = $1`, p.ID).Scan(&revisionsIncluded); err != nil {
			s.serverError(w, err)
			return
		}
		if revisionCount >= revisionsIncluded {
			writeError(w, http.StatusConflict, "revisions_exhausted")
			return
		}
		if _, err := tx.ExecContext(ctx, `
			UPDATE audiobook_deliveries
			   SET status = 'revision', revision_reason = $2,
			       revision_count = revision_count + 1,
			       reviewed_at = now()
			 WHERE id = $1`, deliveryID, body.Reason); err != nil {
			s.serverError(w, err)
			return
		}
		if err := tx.Commit(); err != nil {
			s.serverError(w, err)
			return
		}
		s.notify(ctx, p.VoiceActor.ID, u.ID, "audio_revision", "audiobook",
			"/studio/voice", map[string]any{
				"actor_name": u.DisplayName, "novel_title": p.Novel.Title,
				"chapter_number": chapterNumber,
			})
		writeJSON(w, http.StatusOK, map[string]any{"status": "revision"})
		return
	}

	// Accept: release this chapter's share of escrow.
	var escrowTotal, escrowReleased, escrowRefunded int64
	var chaptersCount, feePercent int
	var projectStatus string
	err = tx.QueryRowContext(ctx, `
		SELECT escrow_total, escrow_released, escrow_refunded, chapters_count,
		       platform_fee_percent, status
		  FROM audiobook_projects WHERE id = $1 FOR UPDATE`, p.ID).
		Scan(&escrowTotal, &escrowReleased, &escrowRefunded, &chaptersCount, &feePercent, &projectStatus)
	if err != nil {
		s.serverError(w, err)
		return
	}
	if projectStatus != "active" {
		writeError(w, http.StatusConflict, "invalid_state")
		return
	}
	var acceptedCount int
	if err := tx.QueryRowContext(ctx, `
		SELECT COUNT(*) FROM audiobook_deliveries
		 WHERE project_id = $1 AND status = 'accepted'`, p.ID).
		Scan(&acceptedCount); err != nil {
		s.serverError(w, err)
		return
	}
	share := int64(0)
	if escrowTotal > 0 && chaptersCount > 0 {
		// Cap at still-held escrow: a chargeback pool claw grows
		// escrow_refunded, and releasing past the held remainder
		// would mint coins the buyer already charged back.
		held := escrowTotal - escrowReleased - escrowRefunded
		if acceptedCount+1 >= chaptersCount {
			share = held
		} else {
			share = escrowTotal / int64(chaptersCount)
		}
		if share > held {
			share = held
		}
		if share < 0 {
			share = 0
		}
	}
	workerAmt, feeAmt := splitFee(share, feePercent)
	if err := coins.EscrowReleaseTx(ctx, tx, coins.EscrowRelease{
		RefType: "audiobook_project", RefID: p.ID, Gross: share,
		WorkerID: p.VoiceActor.ID, WorkerAmt: workerAmt, FeeAmt: feeAmt,
		WorkerKey: "audiobook-release:" + deliveryID,
		FeeKey:    "audiobook-fee:" + deliveryID,
		WorkerMetadata: fmt.Sprintf(
			`{"role":"voice_over","chapter_number":%d,"gross":%d}`,
			chapterNumber, share),
		FeeMetadata: fmt.Sprintf(`{"role":"platform","gross":%d}`, share),
	}); err != nil {
		s.serverError(w, err)
		return
	}
	if _, err := tx.ExecContext(ctx, `
		UPDATE audiobook_deliveries
		   SET status = 'accepted', released_coins = $2, reviewed_at = now()
		 WHERE id = $1`, deliveryID, share); err != nil {
		s.serverError(w, err)
		return
	}
	if _, err := tx.ExecContext(ctx, `
		UPDATE audiobook_projects
		   SET escrow_released = escrow_released + $2, updated_at = now(),
		       status = CASE WHEN $3 >= chapters_count THEN 'completed'
		                     ELSE status END
		 WHERE id = $1`, p.ID, share, acceptedCount+1); err != nil {
		s.serverError(w, err)
		return
	}
	if err := tx.Commit(); err != nil {
		s.serverError(w, err)
		return
	}
	s.notify(ctx, p.VoiceActor.ID, u.ID, "audio_accepted", "audiobook",
		"/studio/voice", map[string]any{
			"actor_name": u.DisplayName, "novel_title": p.Novel.Title,
			"chapter_number": chapterNumber,
		})
	writeJSON(w, http.StatusOK, map[string]any{
		"status": "accepted", "released_coins": share,
		"worker_coins": workerAmt, "platform_fee_coins": feeAmt,
	})
}
