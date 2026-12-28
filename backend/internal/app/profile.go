package app

// Self-service profile endpoints (Pengaturan): display name /
// language, password change, and email change. Credential changes
// require the current password and revoke every OTHER session, so
// other devices must log in again with the new credential while
// this session stays signed in.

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
	"github.com/jackc/pgx/v5/pgconn"
	"golang.org/x/crypto/bcrypt"
)

// patchProfileBody deliberately has no full_name/account_type:
// the legal name is locked at registration (payout destinations
// depend on it) and only staff can change it
// (PATCH /admin/users/{id}/full-name). Strict decoding rejects
// those fields here with invalid_body.
type patchProfileBody struct {
	DisplayName       *string            `json:"display_name"`
	Username          *string            `json:"username"`
	PenName           *string            `json:"pen_name"`
	Bio               *string            `json:"bio"`
	SocialLinks       *map[string]string `json:"social_links"`
	PreferredLanguage *string            `json:"preferred_language"`
	// ShowAdultContent is the "Tampilkan cerita dewasa" opt-in
	// (000050): nil leaves it untouched.
	ShowAdultContent *bool   `json:"show_adult_content"`
	PhoneNumber      *string `json:"phone_number"`
}

// patchProfile: PATCH /me/profile. Every field optional; username
// is locked (chosen at registration, unique case-insensitively) —
// sending the current value is a no-op, anything else is refused.
// Social links accept only curated keys + https URLs.
func (s *server) patchProfile(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	var body patchProfileBody
	if !decodeStrict(w, r, &body, 16384, false) {
		return
	}
	if body.DisplayName == nil && body.Username == nil && body.PenName == nil &&
		body.Bio == nil && body.SocialLinks == nil &&
		body.PreferredLanguage == nil && body.ShowAdultContent == nil &&
		body.PhoneNumber == nil {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}
	if err := s.enrichProfileUser(r.Context(), &u); err != nil {
		s.serverError(w, err)
		return
	}
	name := u.DisplayName
	if body.DisplayName != nil {
		name = strings.TrimSpace(*body.DisplayName)
		if n := utf8.RuneCountInString(name); n < 1 || n > 80 {
			writeError(w, http.StatusBadRequest, "invalid_body")
			return
		}
	}
	// Username is locked (Rizieq, 2026-12-20): chosen once, never
	// changed from Ubah profil. Sending the current value back is
	// a no-op for older clients; anything else is refused.
	username := u.Username
	if body.Username != nil {
		normalized := normalizeUsername(*body.Username)
		current := ""
		if u.Username != nil {
			current = *u.Username
		}
		if normalized != current {
			writeError(w, http.StatusBadRequest, "username_locked")
			return
		}
	}
	phone := u.PhoneNumber
	if body.PhoneNumber != nil {
		cleaned, ok := normalizePhoneNumber(*body.PhoneNumber)
		if !ok {
			writeError(w, http.StatusBadRequest, "invalid_phone_number")
			return
		}
		if cleaned == "" {
			phone = nil
		} else {
			phone = &cleaned
		}
	}
	penName := u.PenName
	if body.PenName != nil {
		penName = strings.TrimSpace(*body.PenName)
		if !validProfileText(penName, 80) {
			writeError(w, http.StatusBadRequest, "invalid_body")
			return
		}
	}
	bio := u.Bio
	if body.Bio != nil {
		bio = strings.TrimSpace(*body.Bio)
		if !validProfileText(bio, 500) {
			writeError(w, http.StatusBadRequest, "invalid_body")
			return
		}
	}
	socialLinks := u.SocialLinks
	if body.SocialLinks != nil {
		clean, ok := validateSocialLinks(*body.SocialLinks)
		if !ok {
			writeError(w, http.StatusBadRequest, "invalid_social_link")
			return
		}
		socialLinks = clean
	}
	socialJSON, err := json.Marshal(socialLinks)
	if err != nil {
		s.serverError(w, err)
		return
	}
	lang := u.PreferredLanguage
	if body.PreferredLanguage != nil {
		lang = strings.ToLower(strings.TrimSpace(*body.PreferredLanguage))
		if lang != "id" && lang != "en" {
			writeError(w, http.StatusBadRequest, "invalid_body")
			return
		}
	}
	showAdult := u.ShowAdultContent
	if body.ShowAdultContent != nil {
		showAdult = *body.ShowAdultContent
	}
	var updated user
	err = s.pool.QueryRow(r.Context(),
		`UPDATE users SET display_name = $2, username = $3,
		        pen_name = $4, bio = $5, social_links = $6::jsonb,
		        preferred_language = $7, show_adult_content = $8,
		        phone_number = $9,
		        updated_at = now()
		  WHERE id = $1
		  RETURNING id::text, display_name, full_name, account_type,
		            email::text, role,
		            preferred_language, show_adult_content`,
		u.ID, name, username, penName, bio, string(socialJSON), lang, showAdult, phone).
		Scan(&updated.ID, &updated.DisplayName, &updated.FullName,
			&updated.AccountType, &updated.Email,
			&updated.Role, &updated.PreferredLanguage,
			&updated.ShowAdultContent)
	if err != nil {
		var pgErr *pgconn.PgError
		if errors.As(err, &pgErr) && pgErr.Code == "23505" {
			writeError(w, http.StatusConflict, "username_taken")
			return
		}
		s.serverError(w, err)
		return
	}
	// Full self payload (phone_number included via enrich, roles
	// + primary role derived) so the client can sync from this
	// response alone instead of re-fetching /me.
	if err := s.presentSelfUser(r.Context(), &updated); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"user": updated})
}

// verifyCurrentPassword checks the caller's current password with
// the same dummy-hash timing guard as login. Writes the error and
// returns false on mismatch.
func (s *server) verifyCurrentPassword(w http.ResponseWriter, r *http.Request, u user, password string) bool {
	if password == "" || len(password) > 72 {
		writeError(w, http.StatusUnauthorized, "invalid_credentials")
		return false
	}
	var passwordHash *string
	err := s.pool.QueryRow(r.Context(),
		`SELECT password_hash FROM users WHERE id = $1`, u.ID).
		Scan(&passwordHash)
	stored := dummyHash
	if err == nil && passwordHash != nil {
		stored = *passwordHash
	}
	compareErr := bcrypt.CompareHashAndPassword([]byte(stored), []byte(password))
	if err != nil || passwordHash == nil || compareErr != nil {
		writeError(w, http.StatusUnauthorized, "invalid_credentials")
		return false
	}
	return true
}

type changePasswordBody struct {
	CurrentPassword string `json:"current_password"`
	NewPassword     string `json:"new_password"`
}

// revokeOtherSessions revokes every refresh family except the one
// that authenticated this request, so changing credentials signs
// out other devices while this session stays signed in (the UI
// promises exactly that). Legacy tokens without a family claim
// cannot be told apart, so all families are revoked for them.
// Returns whether the current session was kept.
func revokeOtherSessions(ctx context.Context, tx pgx.Tx, userID, family string) (bool, error) {
	_, err := tx.Exec(ctx,
		`UPDATE refresh_tokens
		    SET revoked_at = now(), revoked_reason = 'password_change'
		  WHERE user_id = $1 AND revoked_at IS NULL
		    AND ($2 = '' OR family_id::text <> $2)`, userID, family)
	return family != "", err
}

// changePassword: POST /me/change-password
// {current_password, new_password}. Other sessions are revoked;
// the current session stays signed in.
func (s *server) changePassword(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	var body changePasswordBody
	if !decodeStrict(w, r, &body, 8192, false) {
		return
	}
	if len(body.NewPassword) < 8 || len(body.NewPassword) > 72 {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}
	if weakPassword(body.NewPassword, u.Email, u.DisplayName) {
		writeError(w, http.StatusBadRequest, "password_too_weak")
		return
	}
	if !s.verifyCurrentPassword(w, r, u, body.CurrentPassword) {
		return
	}
	if body.NewPassword == body.CurrentPassword {
		writeError(w, http.StatusBadRequest, "password_unchanged")
		return
	}
	hash, err := bcrypt.GenerateFromPassword([]byte(body.NewPassword), bcryptCost)
	if err != nil {
		s.serverError(w, err)
		return
	}
	tx, err := s.pool.Begin(r.Context())
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer tx.Rollback(r.Context())
	if _, err := tx.Exec(r.Context(),
		`UPDATE users SET password_hash = $2, must_change_password = false,
		        updated_at = now()
		  WHERE id = $1`, u.ID, string(hash)); err != nil {
		s.serverError(w, err)
		return
	}
	kept, err := revokeOtherSessions(r.Context(), tx, u.ID,
		sessionFamilyFromContext(r.Context()))
	if err != nil {
		s.serverError(w, err)
		return
	}
	if err := tx.Commit(r.Context()); err != nil {
		s.serverError(w, err)
		return
	}
	if !kept {
		// Legacy token: every family was revoked; clear the SSO
		// cookies too so no subdomain keeps a dead session shell.
		s.clearSessionCookies(w, r)
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

type changeEmailBody struct {
	Email    string `json:"email"`
	Password string `json:"password"`
	// The settings UI sends current_password (same name as the
	// change-password form); accept both spellings.
	CurrentPassword string `json:"current_password"`
}

// changeEmail: PATCH /me/email {email, password}. Password-confirmed.
// Alamat baru TIDAK langsung berlaku (000119): disimpan sebagai
// pending_email, token verifikasi dikirim ke alamat baru, dan
// email utama baru berganti setelah token itu dipakai
// (verifyEmail). Sampai saat itu login/reset tetap memakai email
// lama, jadi salah ketik alamat tidak mengunci akun. Sesi lain
// tidak dicabut pada tahap permintaan (belum ada yang berubah);
// konfirmasi password + verifikasi inbox baru adalah gerbangnya.
func (s *server) changeEmail(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	var body changeEmailBody
	if !decodeStrict(w, r, &body, 8192, false) {
		return
	}
	body.Email = strings.ToLower(strings.TrimSpace(body.Email))
	if body.Password == "" {
		body.Password = body.CurrentPassword
	}
	if len(body.Email) > 254 || !emailRe.MatchString(body.Email) {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}
	if strings.EqualFold(body.Email, u.Email) {
		writeError(w, http.StatusBadRequest, "email_unchanged")
		return
	}
	if !s.verifyCurrentPassword(w, r, u, body.Password) {
		return
	}
	tx, err := s.pool.Begin(r.Context())
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer tx.Rollback(r.Context())
	// Alamat yang sudah jadi email utama akun lain, atau sedang
	// diminta akun lain sebagai pending, tidak bisa diminta.
	var taken bool
	if err := tx.QueryRow(r.Context(),
		`SELECT EXISTS (SELECT 1 FROM users
		                 WHERE id <> $1
		                   AND (email = $2 OR pending_email = $2))`,
		u.ID, body.Email).Scan(&taken); err != nil {
		s.serverError(w, err)
		return
	}
	if taken {
		writeError(w, http.StatusConflict, "email_taken")
		return
	}
	var updated user
	err = tx.QueryRow(r.Context(),
		`UPDATE users SET pending_email = $2,
		        pending_email_requested_at = now(), updated_at = now()
		  WHERE id = $1
		  RETURNING id::text, display_name, full_name, account_type,
		            username::text, email::text, role,
		            preferred_language, show_adult_content,
		            pending_email::text`,
		u.ID, body.Email).
		Scan(&updated.ID, &updated.DisplayName, &updated.FullName,
			&updated.AccountType, &updated.Username, &updated.Email,
			&updated.Role, &updated.PreferredLanguage,
			&updated.ShowAdultContent, &updated.PendingEmail)
	if err != nil {
		if code := uniqueViolationCode(err); code != "" {
			writeError(w, http.StatusConflict, code)
			return
		}
		s.serverError(w, err)
		return
	}
	verifyToken, err := issueEmailVerificationTokenFor(
		r.Context(), tx, u.ID, &body.Email)
	if err != nil {
		s.serverError(w, err)
		return
	}
	if err := tx.Commit(r.Context()); err != nil {
		s.serverError(w, err)
		return
	}
	sendVerificationEmail(body.Email, verifyToken,
		s.frontendOriginForRequest(r))
	writeJSON(w, http.StatusOK, map[string]any{
		"user":                        decorateUser(updated),
		"pending_email":               body.Email,
		"email_verification_required": true,
	})
}

// cancelPendingEmail: DELETE /me/email/pending — batalkan
// permintaan ganti email yang belum terverifikasi; token
// bertargetnya ikut dimatikan.
func (s *server) cancelPendingEmail(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	tx, err := s.pool.Begin(r.Context())
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer tx.Rollback(r.Context())
	if _, err := tx.Exec(r.Context(),
		`UPDATE users SET pending_email = NULL,
		        pending_email_requested_at = NULL, updated_at = now()
		  WHERE id = $1`, u.ID); err != nil {
		s.serverError(w, err)
		return
	}
	if _, err := tx.Exec(r.Context(),
		`UPDATE email_verification_tokens SET used_at = now()
		  WHERE user_id = $1 AND used_at IS NULL
		    AND target_email IS NOT NULL`, u.ID); err != nil {
		s.serverError(w, err)
		return
	}
	if err := tx.Commit(r.Context()); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

// --- Public profile -------------------------------------------------------
//
// userProfile: GET /users/{id}/profile (PUBLIC, no login required —
// optionalAuth only attributes a signed-in viewer). One flat,
// public-only shape for EVERY role so the profile page renders
// evenly: identity + roles/capabilities, marketplace rating and
// recent reviews (contract + studio ratings unioned, matching
// talent search), editor/translator worker profiles, the structured
// voice and illustrator profiles, and the author's public novels.
// Everything here is already published by its owner for discovery
// (talent search / marketplace / catalogue show the same data), so
// anonymous reads leak nothing new. Never included: email, coin
// balance, private drafts, takedown novels, locked chapter content,
// or internal file names (the voice sample is exposed only as
// has_sample; audio itself is served by /voice-samples/{userId}).
// A suspended account's profile 404s for everyone except the owner
// and staff. Roles/capabilities come from the same derivation as
// /me (derivedRoles/derivedCapabilities) so the hub, the profile
// page, and talent surfaces can never disagree about who is active.

type publicVoiceProfile struct {
	Languages      []string        `json:"languages"`
	SampleNote     string          `json:"sample_note"`
	Bio            string          `json:"bio"`
	VocalRange     string          `json:"vocal_range"`
	Accent         string          `json:"accent"`
	Equipment      string          `json:"equipment"`
	RateNote       string          `json:"rate_note"`
	AcceptingJobs  bool            `json:"accepting_jobs"`
	TurnaroundDays *int            `json:"turnaround_days"`
	HasSample      bool            `json:"has_sample"`
	Packages       []talentPackage `json:"packages"`
	AvailableFrom  *string         `json:"available_from,omitempty"`
	WeeklyHours    *int            `json:"weekly_hours,omitempty"`
}

type publicIllustratorProfile struct {
	PortfolioURLs  []string        `json:"portfolio_urls"`
	Styles         []string        `json:"styles"`
	Bio            string          `json:"bio"`
	RateNote       string          `json:"rate_note"`
	AcceptingJobs  bool            `json:"accepting_jobs"`
	TurnaroundDays *int            `json:"turnaround_days"`
	Packages       []talentPackage `json:"packages"`
	AvailableFrom  *string         `json:"available_from,omitempty"`
	WeeklyHours    *int            `json:"weekly_hours,omitempty"`
	// Titled portfolio pieces (illustrator_portfolio), newest first.
	Portfolio []portfolioEntry `json:"portfolio"`
	// Total item publik; Portfolio hanya halaman pertama (24).
	PortfolioTotal int64 `json:"portfolio_total"`
}

type publicReview struct {
	RaterName string    `json:"rater_name"`
	Stars     int       `json:"stars"`
	Comment   string    `json:"comment"`
	CreatedAt time.Time `json:"created_at"`
}

type publicNovel struct {
	ID           string    `json:"id"`
	Slug         string    `json:"slug"`
	Title        string    `json:"title"`
	Synopsis     string    `json:"synopsis"`
	CoverURL     *string   `json:"cover_url"`
	Genre        string    `json:"genre"`
	Language     string    `json:"language"`
	Status       string    `json:"status"`
	ChapterCount int64     `json:"chapter_count"`
	IsAdult      bool      `json:"is_adult"`
	ShareCard    shareCard `json:"share_card"`
}

func (s *server) userProfile(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")
	var p struct {
		ID          string
		DisplayName string
		Username    *string
		PenName     string
		Bio         string
		AvatarURL   *string
		BannerURL   *string
		SocialRaw   []byte
		Role        string
		AccountType *string
		JoinedAt    time.Time
		SuspendedAt *time.Time
	}
	err := s.pool.QueryRow(r.Context(),
		`SELECT id::text, display_name, username::text, pen_name, bio,
		        avatar_url, banner_url, social_links, role, account_type,
		        created_at, suspended_at
		   FROM users WHERE (id::text = $1 OR lower(username) = lower($1)) AND deleted_at IS NULL`, id).
		Scan(&p.ID, &p.DisplayName, &p.Username, &p.PenName, &p.Bio,
			&p.AvatarURL, &p.BannerURL, &p.SocialRaw, &p.Role, &p.AccountType,
			&p.JoinedAt, &p.SuspendedAt)
	if err != nil {
		var pgErr *pgconn.PgError
		// No such user, or an id that is not a UUID at all: 404.
		// Anything else is a real server failure, not "not found".
		if errors.Is(err, pgx.ErrNoRows) ||
			(errors.As(err, &pgErr) && pgErr.Code == "22P02") {
			writeError(w, http.StatusNotFound, "user_not_found")
			return
		}
		s.serverError(w, err)
		return
	}
	if p.SuspendedAt != nil {
		viewer, signedIn := userFromContext(r.Context())
		if !signedIn || (viewer.ID != p.ID && !isAdmin(viewer)) {
			writeError(w, http.StatusNotFound, "user_not_found")
			return
		}
	}
	derived, err := s.derivedCapabilities(r.Context(), p.ID)
	if err != nil {
		s.serverError(w, err)
		return
	}
	caps := []map[string]any{}
	for _, c := range derived {
		caps = append(caps, map[string]any{"capability": c.Capability, "bio": c.Bio})
	}
	roles, err := s.derivedRoles(r.Context(),
		user{ID: p.ID, Role: p.Role, AccountType: p.AccountType})
	if err != nil {
		s.serverError(w, err)
		return
	}
	// Rating + reviews union contract and studio ratings, the same
	// set talent search aggregates — an illustrator/voice actor
	// rated only through studio contracts must not read as unrated.
	var rating ratingSummary
	err = s.pool.QueryRow(r.Context(),
		`SELECT COALESCE(AVG(stars),0)::float8, COUNT(*)
		   FROM (
		     SELECT stars FROM contract_ratings WHERE ratee_id = $1
		     UNION ALL
		     SELECT stars FROM studio_ratings WHERE ratee_id = $1
		   ) all_ratings`, p.ID).
		Scan(&rating.Average, &rating.Count)
	if err != nil {
		s.serverError(w, err)
		return
	}
	reviews := []publicReview{}
	rows, err := s.pool.Query(r.Context(),
		`SELECT rater.display_name, all_ratings.stars,
		        all_ratings.comment, all_ratings.created_at
		   FROM (
		     SELECT rater_id, stars, comment, created_at
		       FROM contract_ratings WHERE ratee_id = $1
		     UNION ALL
		     SELECT rater_id, stars, comment, created_at
		       FROM studio_ratings WHERE ratee_id = $1
		   ) all_ratings
		   JOIN users rater ON rater.id = all_ratings.rater_id
		  ORDER BY all_ratings.created_at DESC
		  LIMIT 20`, p.ID)
	if err != nil {
		s.serverError(w, err)
		return
	}
	for rows.Next() {
		var review publicReview
		if err := rows.Scan(&review.RaterName, &review.Stars,
			&review.Comment, &review.CreatedAt); err != nil {
			rows.Close()
			s.serverError(w, err)
			return
		}
		reviews = append(reviews, review)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		s.serverError(w, err)
		return
	}
	workerProfiles := []workerProfile{}
	for _, capability := range []string{"editor", "translator"} {
		var takenDown bool
		_ = s.pool.QueryRow(r.Context(),
			`SELECT EXISTS (SELECT 1 FROM content_moderation
			                 WHERE content_type = 'profile'
			                   AND content_id = 'worker:' || $1::text || ':' || $2)`,
			p.ID, capability).Scan(&takenDown)
		if takenDown {
			continue
		}
		if profile, err := s.loadWorkerProfile(r, p.ID, capability); err == nil {
			workerProfiles = append(workerProfiles, profile)
		}
	}
	var voice *publicVoiceProfile
	{
		var vp publicVoiceProfile
		var packagesRaw []byte
		var availableFrom *time.Time
		err := s.pool.QueryRow(r.Context(), `
			SELECT languages, sample_note, bio, vocal_range, accent,
			       equipment, rate_note, accepting_jobs, turnaround_days,
			       sample_audio_name <> '', packages, available_from,
			       weekly_hours
			  FROM voice_profiles WHERE user_id = $1
			    AND NOT EXISTS (SELECT 1 FROM content_moderation cm
			                     WHERE cm.content_type = 'profile'
			                       AND cm.content_id = 'voice:' || $1::text)`, p.ID).
			Scan(&vp.Languages, &vp.SampleNote, &vp.Bio, &vp.VocalRange,
				&vp.Accent, &vp.Equipment, &vp.RateNote, &vp.AcceptingJobs,
				&vp.TurnaroundDays, &vp.HasSample, &packagesRaw,
				&availableFrom, &vp.WeeklyHours)
		if err == nil {
			if vp.Languages == nil {
				vp.Languages = []string{}
			}
			vp.Packages = decodeTalentPackages(packagesRaw)
			if availableFrom != nil {
				day := availableFrom.Format("2006-01-02")
				vp.AvailableFrom = &day
			}
			voice = &vp
		} else if !errors.Is(err, pgx.ErrNoRows) {
			s.serverError(w, err)
			return
		}
	}
	var illustrator *publicIllustratorProfile
	{
		var ip publicIllustratorProfile
		var packagesRaw []byte
		var availableFrom *time.Time
		err := s.pool.QueryRow(r.Context(), `
			SELECT ARRAY[]::text[], styles, bio, rate_note,
			       accepting_jobs, turnaround_days, packages,
			       available_from, weekly_hours
			  FROM illustrator_profiles WHERE user_id = $1
			    AND NOT EXISTS (SELECT 1 FROM content_moderation cm
			                     WHERE cm.content_type = 'profile'
			                       AND cm.content_id = 'illustrator:' || $1::text)`, p.ID).
			Scan(&ip.PortfolioURLs, &ip.Styles, &ip.Bio, &ip.RateNote,
				&ip.AcceptingJobs, &ip.TurnaroundDays, &packagesRaw,
				&availableFrom, &ip.WeeklyHours)
		profileExists := err == nil
		if err != nil && !errors.Is(err, pgx.ErrNoRows) {
			s.serverError(w, err)
			return
		}
		if ip.PortfolioURLs == nil {
			ip.PortfolioURLs = []string{}
		}
		if ip.Styles == nil {
			ip.Styles = []string{}
		}
		ip.Packages = decodeTalentPackages(packagesRaw)
		if availableFrom != nil {
			day := availableFrom.Format("2006-01-02")
			ip.AvailableFrom = &day
		}
		// Item publik tetap tampil walau baris profil ilustrator
		// belum ada (galeri bisa dibuat sebelum profil): pemilik
		// sudah memilih publish per gambar. Takedown profil
		// menyembunyikan galeri juga.
		var takenDown bool
		_ = s.pool.QueryRow(r.Context(),
			`SELECT EXISTS (SELECT 1 FROM content_moderation
			                 WHERE content_type = 'profile'
			                   AND content_id = 'illustrator:' || $1::text)`,
			p.ID).Scan(&takenDown)
		ip.Portfolio = []portfolioEntry{}
		if !takenDown {
			if err := s.pool.QueryRow(r.Context(), `
				SELECT COUNT(*) FROM illustrator_portfolio
				 WHERE user_id = $1 AND visibility = 'public'`,
				p.ID).Scan(&ip.PortfolioTotal); err != nil {
				s.serverError(w, err)
				return
			}
			if prows, perr := s.pool.Query(r.Context(), `
				SELECT id::text, title, image_url, description, visibility, created_at
				  FROM illustrator_portfolio
				 WHERE user_id = $1 AND visibility = 'public'
				 ORDER BY created_at DESC LIMIT 24`, p.ID); perr == nil {
				for prows.Next() {
					var entry portfolioEntry
					if prows.Scan(&entry.ID, &entry.Title, &entry.ImageURL,
						&entry.Description, &entry.Visibility, &entry.CreatedAt) == nil {
						ip.Portfolio = append(ip.Portfolio, entry)
					}
				}
				prows.Close()
			}
		}
		if profileExists || ip.PortfolioTotal > 0 {
			illustrator = &ip
		}
	}
	// Author's public novels only: the canonical catalogue
	// visibility predicate plus sticky takedown. Metadata only —
	// never chapter bodies, locked or otherwise.
	novels := []publicNovel{}
	rows, err = s.pool.Query(r.Context(), `
		SELECT n.id::text, n.slug, n.title, n.synopsis, n.cover_url,
		       n.genre, n.language, n.status,
		       (SELECT COUNT(*) FROM chapters c
		         WHERE c.novel_id = n.id AND c.is_published
		           AND (c.scheduled_at IS NULL OR c.scheduled_at <= now())),
		       `+adultNovelPredicate+`,
		       n.share_headline, n.share_quote, n.share_theme, n.share_layout
		  FROM novels n
		 WHERE n.author_id = $1 AND n.takedown_at IS NULL
		   AND `+publicNovelPredicate+`
		   AND ($2 OR NOT `+adultNovelPredicate+`)
		 ORDER BY n.updated_at DESC
		 LIMIT 60`, p.ID, viewerShowsAdult(r))
	if err != nil {
		s.serverError(w, err)
		return
	}
	for rows.Next() {
		var novel publicNovel
		if err := rows.Scan(&novel.ID, &novel.Slug, &novel.Title,
			&novel.Synopsis, &novel.CoverURL, &novel.Genre,
			&novel.Language, &novel.Status, &novel.ChapterCount,
			&novel.IsAdult, &novel.ShareCard.Headline,
			&novel.ShareCard.Quote, &novel.ShareCard.Theme,
			&novel.ShareCard.Layout); err != nil {
			rows.Close()
			s.serverError(w, err)
			return
		}
		novels = append(novels, novel)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		s.serverError(w, err)
		return
	}
	stats, err := s.loadProfileStats(r.Context(), p.ID)
	if err != nil {
		s.serverError(w, err)
		return
	}
	socialLinks := map[string]string{}
	if len(p.SocialRaw) > 0 {
		_ = json.Unmarshal(p.SocialRaw, &socialLinks)
	}
	// Primary role is the first derived role, not the stored
	// users.role (every non-reader creator is stored "author").
	primaryRole := p.Role
	if len(roles) > 0 {
		primaryRole = roles[0]
	}
	isFollowing := false
	if viewer, signedIn := userFromContext(r.Context()); signedIn && viewer.ID != p.ID {
		_ = s.pool.QueryRow(r.Context(),
			`SELECT EXISTS (SELECT 1 FROM follows
			                 WHERE follower_id = $1 AND author_id = $2)`,
			viewer.ID, p.ID).Scan(&isFollowing)
	}
	// Badge ujian materi AKSPEN (000101): satu per klasifikasi,
	// tier tertinggi saja (akspen_exams.go).
	badges, err := akspenProfileBadges(r.Context(), s.pool, p.ID)
	if err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"profile": map[string]any{
		"id": p.ID, "display_name": p.DisplayName, "username": p.Username,
		"pen_name": p.PenName, "bio": p.Bio, "avatar_url": p.AvatarURL,
		"banner_url":   p.BannerURL,
		"social_links": socialLinks, "stats": stats,
		"is_following": isFollowing, "following_by_me": isFollowing,
		"follower_count": stats.Followers, "following_count": stats.Following,
		"role":  primaryRole,
		"roles": roles, "capabilities": caps, "rating": rating,
		"reviews": reviews, "worker_profiles": workerProfiles,
		"voice_profile": voice, "illustrator_profile": illustrator,
		"novels": novels, "joined_at": p.JoinedAt,
		"achievements": s.achievementSummaryFor(r.Context(), p.ID),
		"badges":       badges,
	}})
}

// userPublicPortfolio: GET /users/{id}/portfolio?limit=&offset=
// — halaman lanjutan galeri publik Ilustrator (profil hanya
// membawa 24 pertama + total). Hanya item visibility='public';
// takedown profil / akun suspended menyembunyikan semuanya.
func (s *server) userPublicPortfolio(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")
	limit, offset, ok := parseLimitOffset(w, r, 24, 48)
	if !ok {
		return
	}
	var userID string
	var suspendedAt *time.Time
	err := s.pool.QueryRow(r.Context(),
		`SELECT id::text, suspended_at FROM users
		  WHERE (id::text = $1 OR lower(username) = lower($1))
		    AND deleted_at IS NULL`, id).Scan(&userID, &suspendedAt)
	if err != nil {
		var pgErr *pgconn.PgError
		if errors.Is(err, pgx.ErrNoRows) ||
			(errors.As(err, &pgErr) && pgErr.Code == "22P02") {
			writeError(w, http.StatusNotFound, "user_not_found")
			return
		}
		s.serverError(w, err)
		return
	}
	if suspendedAt != nil {
		viewer, signedIn := userFromContext(r.Context())
		if !signedIn || (viewer.ID != userID && !isAdmin(viewer)) {
			writeError(w, http.StatusNotFound, "user_not_found")
			return
		}
	}
	var takenDown bool
	_ = s.pool.QueryRow(r.Context(),
		`SELECT EXISTS (SELECT 1 FROM content_moderation
		                 WHERE content_type = 'profile'
		                   AND content_id = 'illustrator:' || $1::text)`,
		userID).Scan(&takenDown)
	entries := []portfolioEntry{}
	var total int64
	if !takenDown {
		if err := s.pool.QueryRow(r.Context(), `
			SELECT COUNT(*) FROM illustrator_portfolio
			 WHERE user_id = $1 AND visibility = 'public'`,
			userID).Scan(&total); err != nil {
			s.serverError(w, err)
			return
		}
		rows, err := s.pool.Query(r.Context(), `
			SELECT id::text, title, image_url, description, visibility, created_at
			  FROM illustrator_portfolio
			 WHERE user_id = $1 AND visibility = 'public'
			 ORDER BY created_at DESC LIMIT $2 OFFSET $3`,
			userID, limit, offset)
		if err != nil {
			s.serverError(w, err)
			return
		}
		defer rows.Close()
		for rows.Next() {
			var entry portfolioEntry
			if err := rows.Scan(&entry.ID, &entry.Title, &entry.ImageURL,
				&entry.Description, &entry.Visibility, &entry.CreatedAt); err != nil {
				s.serverError(w, err)
				return
			}
			entries = append(entries, entry)
		}
		if err := rows.Err(); err != nil {
			s.serverError(w, err)
			return
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"entries": entries, "total": total,
		"limit": limit, "offset": offset,
	})
}

type deleteAccountBody struct {
	Password string `json:"password"`
	Confirm  string `json:"confirm"`
}

// deleteMyAccount: DELETE /me/account {password, confirm} —
// self-service account deletion (profile ⋯ menu, Rizieq
// 2026-12-20). Strong confirmation: current password when the
// account has one, plus typing HAPUS (Google-only accounts rely
// on the typed confirmation). Soft-delete + anonymize following
// the staff delete pattern: the row stays for ledger/audit
// integrity, personal fields are wiped, novels unpublish, payout
// destinations are removed, every session dies, cookies clear.
func (s *server) deleteMyAccount(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	var body deleteAccountBody
	if !decodeStrict(w, r, &body, 8192, false) {
		return
	}
	if !strings.EqualFold(strings.TrimSpace(body.Confirm), "HAPUS") {
		writeError(w, http.StatusBadRequest, "delete_confirm_required")
		return
	}
	ctx := r.Context()
	var passwordHash *string
	err := s.pool.QueryRow(ctx,
		`SELECT password_hash FROM users
		  WHERE id = $1 AND deleted_at IS NULL`, u.ID).Scan(&passwordHash)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "user_not_found")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	if passwordHash != nil &&
		!s.verifyCurrentPassword(w, r, u, body.Password) {
		return
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer func() { _ = tx.Rollback(ctx) }()
	if _, err := tx.Exec(ctx,
		`UPDATE users SET
		   display_name = 'Pengguna Terhapus', full_name = '',
		   pen_name = '', bio = '', social_links = '{}'::jsonb,
		   username = NULL, avatar_url = NULL, banner_url = NULL,
		   phone_number = NULL,
		   email = 'deleted-' || id::text || '@deleted.novelovia.local',
		   password_hash = NULL, google_sub = NULL,
		   referral_code = NULL,
		   deleted_at = now(), suspended_at = now(),
		   suspend_reason = 'account deleted by owner',
		   updated_at = now()
		 WHERE id = $1 AND deleted_at IS NULL`, u.ID); err != nil {
		s.serverError(w, err)
		return
	}
	if _, err := tx.Exec(ctx,
		`UPDATE novels SET is_public = false, updated_at = now()
		  WHERE author_id = $1 AND is_public`, u.ID); err != nil {
		s.serverError(w, err)
		return
	}
	if _, err := tx.Exec(ctx,
		`DELETE FROM payout_destinations WHERE user_id = $1`, u.ID); err != nil {
		s.serverError(w, err)
		return
	}
	if _, err := tx.Exec(ctx,
		`UPDATE refresh_tokens
		    SET revoked_at = now(), revoked_reason = 'account_deleted'
		  WHERE user_id = $1 AND revoked_at IS NULL`, u.ID); err != nil {
		s.serverError(w, err)
		return
	}
	if err := tx.Commit(ctx); err != nil {
		s.serverError(w, err)
		return
	}
	s.clearSessionCookies(w, r)
	w.WriteHeader(http.StatusNoContent)
}

// normalizePhoneNumber accepts "" (clear) or an Indonesian/international
// number: optional leading +, 8-15 digits after stripping spaces,
// dashes, dots, and parentheses (0812.3456.7890 is a common local
// spelling). Stored in that cleaned form.
func normalizePhoneNumber(raw string) (string, bool) {
	cleaned := strings.NewReplacer(" ", "", "-", "", ".", "", "(", "", ")", "").
		Replace(strings.TrimSpace(raw))
	if cleaned == "" {
		return "", true
	}
	digits := strings.TrimPrefix(cleaned, "+")
	if len(digits) < 8 || len(digits) > 15 {
		return "", false
	}
	for _, r := range digits {
		if r < '0' || r > '9' {
			return "", false
		}
	}
	return cleaned, true
}
