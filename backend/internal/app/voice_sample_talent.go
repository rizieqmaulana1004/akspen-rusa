package app

// Voice sample audio, project manuscript access, pronunciation
// notes, and talent discovery (migration 000036).
// Sample audio is a public portfolio piece (served openly by user
// id); manuscript chapters are party-only while the project runs.

import (
	"crypto/rand"
	"encoding/hex"
	"errors"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"
)

const maxSampleBytes = 20 << 20

// uploadVoiceSample: POST /me/voice-sample (multipart "audio")
func (s *server) uploadVoiceSample(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	extendAudioDeadlines(w)
	r.Body = http.MaxBytesReader(w, r.Body, maxSampleBytes+(1<<20))
	if err := r.ParseMultipartForm(8 << 20); err != nil {
		writeError(w, http.StatusBadRequest, "invalid_upload")
		return
	}
	file, header, err := r.FormFile("audio")
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid_upload")
		return
	}
	defer file.Close()
	data, err := io.ReadAll(io.LimitReader(file, maxSampleBytes+1))
	if err != nil || len(data) == 0 || len(data) > maxSampleBytes {
		writeError(w, http.StatusBadRequest, "invalid_upload")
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
	if err := os.WriteFile(filepath.Join(dir, name), data, 0o644); err != nil {
		s.serverError(w, err)
		return
	}
	var oldName string
	_ = s.pool.QueryRow(r.Context(), `
		SELECT sample_audio_name FROM voice_profiles WHERE user_id = $1`,
		u.ID).Scan(&oldName)
	if err := s.ensureCapability(r.Context(), u.ID, "voice_over"); err != nil {
		_ = os.Remove(filepath.Join(dir, name))
		s.serverError(w, err)
		return
	}
	if _, err := s.pool.Exec(r.Context(), `
		INSERT INTO voice_profiles (user_id, sample_audio_name)
		VALUES ($1, $2)
		ON CONFLICT (user_id) DO UPDATE
		  SET sample_audio_name = EXCLUDED.sample_audio_name,
		      updated_at = now()`, u.ID, name); err != nil {
		_ = os.Remove(filepath.Join(dir, name))
		s.serverError(w, err)
		return
	}
	if oldName != "" && oldName != name && audioNameRe.MatchString(oldName) {
		_ = os.Remove(filepath.Join(dir, oldName))
	}
	writeJSON(w, http.StatusCreated, map[string]any{
		"sample_url": "/api/v1/voice-samples/" + u.ID,
	})
}

// deleteVoiceSample: DELETE /me/voice-sample — pemilik menghapus
// contoh suaranya sendiri; baris profil tetap, hanya audio yang
// dilepas (file dibersihkan best-effort). Tanpa contoh pun
// idempoten: tetap 200.
func (s *server) deleteVoiceSample(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	var oldName string
	err := s.pool.QueryRow(r.Context(), `
		SELECT sample_audio_name FROM voice_profiles WHERE user_id = $1`,
		u.ID).Scan(&oldName)
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		s.serverError(w, err)
		return
	}
	if _, err := s.pool.Exec(r.Context(), `
		UPDATE voice_profiles
		   SET sample_audio_name = '', updated_at = now()
		 WHERE user_id = $1`, u.ID); err != nil {
		s.serverError(w, err)
		return
	}
	if oldName != "" && audioNameRe.MatchString(oldName) {
		_ = os.Remove(filepath.Join(s.audioDir(), oldName))
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "has_sample": false})
}

// serveVoiceSample: GET /voice-samples/{userId} — public portfolio.
func (s *server) serveVoiceSample(w http.ResponseWriter, r *http.Request) {
	var name string
	err := s.pool.QueryRow(r.Context(), `
		SELECT sample_audio_name FROM voice_profiles WHERE user_id = $1`,
		chi.URLParam(r, "userId")).Scan(&name)
	if err != nil || !audioNameRe.MatchString(name) {
		writeError(w, http.StatusNotFound, "sample_not_found")
		return
	}
	file, err := os.Open(filepath.Join(s.audioDir(), name))
	if err != nil {
		writeError(w, http.StatusNotFound, "sample_not_found")
		return
	}
	defer file.Close()
	info, err := file.Stat()
	if err != nil {
		s.serverError(w, err)
		return
	}
	extendAudioDeadlines(w)
	w.Header().Set("Cache-Control", "public, max-age=3600")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Header().Set("Content-Type", audioContentType(name))
	http.ServeContent(w, r, name, info.ModTime(), file)
}

// audiobookManuscript: GET /audiobook/projects/{id}/chapters/{number}
// Party-only; the voice actor reads contracted chapters while the
// project is active/disputed (revoked on complete/cancel).
func (s *server) audiobookManuscript(w http.ResponseWriter, r *http.Request) {
	p, u, ok := s.audioProjectParty(w, r)
	if !ok {
		return
	}
	if p.VoiceActor.ID == u.ID && p.Status != "active" && p.Status != "disputed" {
		writeError(w, http.StatusForbidden, "forbidden")
		return
	}
	number, err := strconv.Atoi(chi.URLParam(r, "number"))
	if err != nil || number < 1 || number > p.ChaptersCount {
		writeError(w, http.StatusBadRequest, "invalid_chapter_number")
		return
	}
	var title, body, pronunciation string
	err = s.pool.QueryRow(r.Context(), `
		SELECT c.title, c.body, p.pronunciation_notes
		  FROM chapters c
		  JOIN audiobook_projects p ON p.novel_id = c.novel_id
		 WHERE p.id = $1 AND c.number = $2`, p.ID, number).
		Scan(&title, &body, &pronunciation)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "chapter_not_found")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"chapter": map[string]any{
		"number": number, "title": title, "body": body,
		"pronunciation_notes": pronunciation,
	}})
}

// putPronunciationNotes: PUT /audiobook/projects/{id}/pronunciation
func (s *server) putPronunciationNotes(w http.ResponseWriter, r *http.Request) {
	p, u, ok := s.audioProjectParty(w, r)
	if !ok {
		return
	}
	if p.Writer.ID != u.ID {
		writeError(w, http.StatusForbidden, "forbidden")
		return
	}
	var body struct {
		Notes string `json:"notes"`
	}
	if !decodeStrict(w, r, &body, 16384, false) {
		return
	}
	body.Notes = strings.TrimSpace(body.Notes)
	if utf8.RuneCountInString(body.Notes) > 5000 {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}
	if _, err := s.pool.Exec(r.Context(), `
		UPDATE audiobook_projects
		   SET pronunciation_notes = $2, updated_at = now()
		 WHERE id = $1`, p.ID, body.Notes); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

type talentCard struct {
	UserID         string          `json:"user_id"`
	DisplayName    string          `json:"display_name"`
	Capability     string          `json:"capability"`
	Headline       string          `json:"headline"`
	Languages      []string        `json:"languages"`
	RateNote       string          `json:"rate_note"`
	AcceptingJobs  bool            `json:"accepting_jobs"`
	TurnaroundDays *int            `json:"turnaround_days,omitempty"`
	Packages       []talentPackage `json:"packages"`
	AvailableFrom  *string         `json:"available_from,omitempty"`
	WeeklyHours    *int            `json:"weekly_hours,omitempty"`
	RatingAverage  float64         `json:"rating_average"`
	RatingCount    int             `json:"rating_count"`
	SampleURL      string          `json:"sample_url,omitempty"`
}

// searchTalent: GET /talent?capability=editor|translator|voice_over|
// illustrator&language=id&accepting=1
func (s *server) searchTalent(w http.ResponseWriter, r *http.Request) {
	capability := r.URL.Query().Get("capability")
	language := strings.ToLower(strings.TrimSpace(r.URL.Query().Get("language")))
	acceptingOnly := r.URL.Query().Get("accepting") == "1"
	query := strings.ToLower(strings.TrimSpace(r.URL.Query().Get("q")))
	if len(query) > 100 {
		query = query[:100]
	}
	minRating, _ := strconv.ParseFloat(r.URL.Query().Get("min_rating"), 64)
	if minRating < 0 || minRating > 5 {
		minRating = 0
	}
	cards := []talentCard{}

	if capability == "" || capability == "editor" || capability == "translator" {
		rows, err := s.pool.Query(r.Context(), `
			SELECT wp.user_id::text, u.display_name, wp.capability,
			       wp.headline, wp.languages, wp.rate_note, wp.accepting_jobs,
			       wp.turnaround_days, wp.packages, wp.available_from,
			       wp.weekly_hours
			  FROM worker_profiles wp
			  JOIN users u ON u.id = wp.user_id
			 WHERE ($1 = '' OR wp.capability = $1)
			   AND (NOT $2 OR wp.accepting_jobs)
			   AND ($3 = '' OR wp.languages ILIKE '%' || $3 || '%')
			   AND ($4 = '' OR lower(u.display_name) LIKE '%' || $4 || '%'
			        OR lower(wp.headline) LIKE '%' || $4 || '%'
			        OR lower(wp.specialties) LIKE '%' || $4 || '%')
			   AND NOT EXISTS (SELECT 1 FROM content_moderation cm
			                    WHERE cm.content_type = 'profile'
			                      AND cm.content_id = 'worker:' || wp.user_id::text || ':' || wp.capability)
			 ORDER BY wp.updated_at DESC LIMIT 60`,
			capability, acceptingOnly, language, query)
		if err == nil {
			for rows.Next() {
				var card talentCard
				var languages string
				var packagesRaw []byte
				var availableFrom *time.Time
				if err := rows.Scan(&card.UserID, &card.DisplayName,
					&card.Capability, &card.Headline, &languages,
					&card.RateNote, &card.AcceptingJobs,
					&card.TurnaroundDays, &packagesRaw, &availableFrom,
					&card.WeeklyHours); err == nil {
					card.Packages = decodeTalentPackages(packagesRaw)
					if availableFrom != nil {
						day := availableFrom.Format("2006-01-02")
						card.AvailableFrom = &day
					}
					if languages != "" {
						card.Languages = strings.Split(languages, ",")
					} else {
						card.Languages = []string{}
					}
					cards = append(cards, card)
				}
			}
			rows.Close()
		}
	}
	if capability == "" || capability == "voice_over" {
		rows, err := s.pool.Query(r.Context(), `
			SELECT vp.user_id::text, u.display_name, vp.languages,
			       vp.vocal_range, vp.rate_note, vp.accepting_jobs,
			       vp.sample_audio_name, vp.turnaround_days, vp.packages,
			       vp.available_from, vp.weekly_hours
			  FROM voice_profiles vp
			  JOIN users u ON u.id = vp.user_id
			 WHERE (NOT $1 OR vp.accepting_jobs)
			   AND ($2 = '' OR $2 = ANY(vp.languages))
			   AND ($3 = '' OR lower(u.display_name) LIKE '%' || $3 || '%'
			        OR lower(vp.vocal_range) LIKE '%' || $3 || '%'
			        OR lower(vp.accent) LIKE '%' || $3 || '%')
			   AND NOT EXISTS (SELECT 1 FROM content_moderation cm
			                    WHERE cm.content_type = 'profile'
			                      AND cm.content_id = 'voice:' || vp.user_id::text)
			 ORDER BY vp.updated_at DESC LIMIT 60`,
			acceptingOnly, language, query)
		if err == nil {
			for rows.Next() {
				var card talentCard
				var sampleName string
				var packagesRaw []byte
				var availableFrom *time.Time
				card.Capability = "voice_over"
				if err := rows.Scan(&card.UserID, &card.DisplayName,
					&card.Languages, &card.Headline, &card.RateNote,
					&card.AcceptingJobs, &sampleName,
					&card.TurnaroundDays, &packagesRaw, &availableFrom,
					&card.WeeklyHours); err == nil {
					card.Packages = decodeTalentPackages(packagesRaw)
					if availableFrom != nil {
						day := availableFrom.Format("2006-01-02")
						card.AvailableFrom = &day
					}
					if card.Languages == nil {
						card.Languages = []string{}
					}
					if sampleName != "" {
						card.SampleURL = "/api/v1/voice-samples/" + card.UserID
					}
					cards = append(cards, card)
				}
			}
			rows.Close()
		}
	}
	if capability == "" || capability == "illustrator" {
		rows, err := s.pool.Query(r.Context(), `
			SELECT ip.user_id::text, u.display_name, ip.styles,
			       ip.rate_note, ip.accepting_jobs, ip.turnaround_days,
			       ip.packages, ip.available_from, ip.weekly_hours
			  FROM illustrator_profiles ip
			  JOIN users u ON u.id = ip.user_id
			 WHERE (NOT $1 OR ip.accepting_jobs)
			   AND ($2 = '' OR lower(u.display_name) LIKE '%' || $2 || '%'
			        OR lower(array_to_string(ip.styles, ' ')) LIKE '%' || $2 || '%')
			   AND NOT EXISTS (SELECT 1 FROM content_moderation cm
			                    WHERE cm.content_type = 'profile'
			                      AND cm.content_id = 'illustrator:' || ip.user_id::text)
			 ORDER BY ip.updated_at DESC LIMIT 60`, acceptingOnly, query)
		if err == nil {
			for rows.Next() {
				var card talentCard
				var styles []string
				var packagesRaw []byte
				var availableFrom *time.Time
				card.Capability = "illustrator"
				card.Languages = []string{}
				if err := rows.Scan(&card.UserID, &card.DisplayName,
					&styles, &card.RateNote, &card.AcceptingJobs,
					&card.TurnaroundDays, &packagesRaw, &availableFrom,
					&card.WeeklyHours); err == nil {
					card.Packages = decodeTalentPackages(packagesRaw)
					if availableFrom != nil {
						day := availableFrom.Format("2006-01-02")
						card.AvailableFrom = &day
					}
					card.Headline = strings.Join(styles, ", ")
					cards = append(cards, card)
				}
			}
			rows.Close()
		}
	}
	// Ratings for every card in ONE aggregate query (contract +
	// studio ratings unioned), instead of a query per card.
	// Best-effort like the old per-card lookup: on failure cards
	// keep zero ratings rather than failing the search.
	if len(cards) > 0 {
		seen := map[string]bool{}
		ids := []string{}
		for _, card := range cards {
			if !seen[card.UserID] {
				seen[card.UserID] = true
				ids = append(ids, card.UserID)
			}
		}
		rows, err := s.pool.Query(r.Context(), `
			SELECT ratee_id::text,
			       COALESCE(AVG(stars),0)::float8, COUNT(*)
			  FROM (
			    SELECT ratee_id, stars FROM contract_ratings
			     WHERE ratee_id = ANY($1::uuid[])
			    UNION ALL
			    SELECT ratee_id, stars FROM studio_ratings
			     WHERE ratee_id = ANY($1::uuid[])
			  ) all_ratings
			 GROUP BY ratee_id`, ids)
		if err == nil {
			type rating struct {
				average float64
				count   int
			}
			byUser := map[string]rating{}
			for rows.Next() {
				var userID string
				var rt rating
				if err := rows.Scan(&userID, &rt.average, &rt.count); err == nil {
					byUser[userID] = rt
				}
			}
			rows.Close()
			for i := range cards {
				if rt, ok := byUser[cards[i].UserID]; ok {
					cards[i].RatingAverage = rt.average
					cards[i].RatingCount = rt.count
				}
			}
		}
	}
	if minRating > 0 {
		filtered := cards[:0]
		for _, card := range cards {
			if card.RatingCount > 0 && card.RatingAverage >= minRating {
				filtered = append(filtered, card)
			}
		}
		cards = filtered
	}
	// Best-rated first; unrated talent keeps discovery order after.
	sort.SliceStable(cards, func(i, j int) bool {
		if (cards[i].RatingCount > 0) != (cards[j].RatingCount > 0) {
			return cards[i].RatingCount > 0
		}
		return cards[i].RatingAverage > cards[j].RatingAverage
	})
	writeJSON(w, http.StatusOK, map[string]any{"talent": cards})
}
