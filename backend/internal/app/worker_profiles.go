package app

// Public editor/translator profiles (migration 000032): headline,
// specialties, language pairs, rate note, availability, turnaround,
// and up to three before/after samples the worker publishes.
// Saving a profile also grants the capability (roles derive from
// activity, consistent with bidding auto-grant).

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

type workerSample struct {
	Title  string `json:"title"`
	Before string `json:"before"`
	After  string `json:"after"`
}

type workerProfile struct {
	Capability     string          `json:"capability"`
	Headline       string          `json:"headline"`
	Specialties    string          `json:"specialties"`
	Languages      string          `json:"languages"`
	RateNote       string          `json:"rate_note"`
	AcceptingJobs  bool            `json:"accepting_jobs"`
	TurnaroundDays *int            `json:"turnaround_days"`
	Samples        []workerSample  `json:"samples"`
	Packages       []talentPackage `json:"packages"`
	AvailableFrom  *string         `json:"available_from,omitempty"`
	WeeklyHours    *int            `json:"weekly_hours,omitempty"`
}

func workerProfileCapability(w http.ResponseWriter, r *http.Request) (string, bool) {
	capability := chi.URLParam(r, "capability")
	if capability != "editor" && capability != "translator" {
		writeError(w, http.StatusBadRequest, "invalid_capability")
		return "", false
	}
	return capability, true
}

// myWorkerProfile: GET /me/worker-profile/{capability}
func (s *server) myWorkerProfile(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	capability, ok := workerProfileCapability(w, r)
	if !ok {
		return
	}
	profile, err := s.loadWorkerProfile(r, u.ID, capability)
	if errors.Is(err, pgx.ErrNoRows) {
		writeJSON(w, http.StatusOK, map[string]any{"profile": nil})
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"profile": profile})
}

func (s *server) loadWorkerProfile(r *http.Request, userID, capability string) (workerProfile, error) {
	var p workerProfile
	var samplesRaw, packagesRaw []byte
	var availableFrom *time.Time
	err := s.pool.QueryRow(r.Context(), `
		SELECT capability, headline, specialties, languages, rate_note,
		       accepting_jobs, turnaround_days, samples, packages,
		       available_from, weekly_hours
		  FROM worker_profiles
		 WHERE user_id = $1 AND capability = $2`, userID, capability).
		Scan(&p.Capability, &p.Headline, &p.Specialties, &p.Languages,
			&p.RateNote, &p.AcceptingJobs, &p.TurnaroundDays, &samplesRaw,
			&packagesRaw, &availableFrom, &p.WeeklyHours)
	if err != nil {
		return p, err
	}
	p.Samples = []workerSample{}
	_ = json.Unmarshal(samplesRaw, &p.Samples)
	p.Packages = decodeTalentPackages(packagesRaw)
	if availableFrom != nil {
		day := availableFrom.Format("2006-01-02")
		p.AvailableFrom = &day
	}
	return p, nil
}

type workerProfileBody struct {
	Headline       string          `json:"headline"`
	Specialties    string          `json:"specialties"`
	Languages      string          `json:"languages"`
	RateNote       string          `json:"rate_note"`
	AcceptingJobs  *bool           `json:"accepting_jobs"`
	TurnaroundDays *int            `json:"turnaround_days"`
	Samples        []workerSample  `json:"samples"`
	Bio            string          `json:"bio"`
	Packages       []talentPackage `json:"packages"`
	AvailableFrom  *string         `json:"available_from"`
	WeeklyHours    *int            `json:"weekly_hours"`
}

// putWorkerProfile: PUT /me/worker-profile/{capability}
func (s *server) putWorkerProfile(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	capability, ok := workerProfileCapability(w, r)
	if !ok {
		return
	}
	var body workerProfileBody
	if !decodeStrict(w, r, &body, 64*1024, false) {
		return
	}
	body.Headline = strings.TrimSpace(body.Headline)
	body.Specialties = strings.TrimSpace(body.Specialties)
	body.Languages = strings.TrimSpace(body.Languages)
	body.RateNote = strings.TrimSpace(body.RateNote)
	body.Bio = strings.TrimSpace(body.Bio)
	if utf8.RuneCountInString(body.Headline) > 140 ||
		utf8.RuneCountInString(body.Specialties) > 500 ||
		utf8.RuneCountInString(body.Languages) > 200 ||
		utf8.RuneCountInString(body.RateNote) > 200 ||
		utf8.RuneCountInString(body.Bio) > 1000 ||
		len(body.Samples) > 3 ||
		(body.TurnaroundDays != nil &&
			(*body.TurnaroundDays < 1 || *body.TurnaroundDays > 365)) {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}
	for _, sample := range body.Samples {
		if utf8.RuneCountInString(sample.Title) > 140 ||
			utf8.RuneCountInString(sample.Before) > 2000 ||
			utf8.RuneCountInString(sample.After) > 2000 {
			writeError(w, http.StatusBadRequest, "invalid_sample")
			return
		}
	}
	packages, ok := normalizeTalentPackages(body.Packages)
	if !ok || !validAvailability(body.AvailableFrom, body.WeeklyHours) {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}
	if !s.enforcePackageRates(w, r, u.ID, capability, packages) {
		return
	}
	packagesRaw, err := json.Marshal(packages)
	if err != nil {
		s.serverError(w, err)
		return
	}
	accepting := true
	if body.AcceptingJobs != nil {
		accepting = *body.AcceptingJobs
	}
	samplesRaw, err := json.Marshal(body.Samples)
	if err != nil {
		s.serverError(w, err)
		return
	}
	if body.Samples == nil {
		samplesRaw = []byte("[]")
	}
	// Profil kosong tidak mengaktifkan capability (audit Area C):
	// save pertama wajib judul + isi pendukung.
	hasSample := false
	for _, sample := range body.Samples {
		if strings.TrimSpace(sample.Before) != "" ||
			strings.TrimSpace(sample.After) != "" {
			hasSample = true
		}
	}
	if body.Headline == "" || (body.Specialties == "" &&
		body.Languages == "" && !hasSample && len(packages) == 0) {
		var exists bool
		if err := s.pool.QueryRow(r.Context(),
			`SELECT EXISTS (SELECT 1 FROM worker_profiles
			  WHERE user_id = $1 AND capability = $2)`,
			u.ID, capability).Scan(&exists); err != nil {
			s.serverError(w, err)
			return
		}
		if !exists {
			writeError(w, http.StatusBadRequest, "empty_profile")
			return
		}
	}
	tx, err := s.pool.Begin(r.Context())
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer tx.Rollback(r.Context())
	if _, err := tx.Exec(r.Context(), `
		INSERT INTO user_capabilities (user_id, capability, bio)
		VALUES ($1, $2, $3)
		ON CONFLICT (user_id, capability)
		DO UPDATE SET bio = CASE WHEN EXCLUDED.bio <> ''
		                         THEN EXCLUDED.bio
		                         ELSE user_capabilities.bio END`,
		u.ID, capability, body.Bio); err != nil {
		s.serverError(w, err)
		return
	}
	if _, err := tx.Exec(r.Context(), `
		INSERT INTO worker_profiles
		  (user_id, capability, headline, specialties, languages,
		   rate_note, accepting_jobs, turnaround_days, samples, packages,
		   available_from, weekly_hours, updated_at)
		VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,now())
		ON CONFLICT (user_id, capability) DO UPDATE SET
		  headline = EXCLUDED.headline,
		  specialties = EXCLUDED.specialties,
		  languages = EXCLUDED.languages,
		  rate_note = EXCLUDED.rate_note,
		  accepting_jobs = EXCLUDED.accepting_jobs,
		  turnaround_days = EXCLUDED.turnaround_days,
		  samples = EXCLUDED.samples,
		  packages = EXCLUDED.packages,
		  available_from = EXCLUDED.available_from,
		  weekly_hours = EXCLUDED.weekly_hours,
		  updated_at = now()`,
		u.ID, capability, body.Headline, body.Specialties, body.Languages,
		body.RateNote, accepting, body.TurnaroundDays, samplesRaw,
		packagesRaw, availabilityDate(body.AvailableFrom),
		body.WeeklyHours); err != nil {
		s.serverError(w, err)
		return
	}
	if err := tx.Commit(r.Context()); err != nil {
		s.serverError(w, err)
		return
	}
	profile, err := s.loadWorkerProfile(r, u.ID, capability)
	if err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"profile": profile})
}
