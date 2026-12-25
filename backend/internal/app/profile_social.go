package app

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/url"
	"regexp"
	"strings"
	"unicode/utf8"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
)

var usernameRe = regexp.MustCompile(`^[a-z][a-z0-9_]{2,29}$`)

var reservedUsernames = map[string]bool{
	"admin": true, "administrator": true, "api": true, "help": true,
	"login": true, "logout": true, "marketplace": true, "novelovia": true,
	"pengaturan": true, "profile": true, "register": true, "settings": true,
	"studio": true, "support": true, "system": true, "users": true,
}

var socialLinkKeys = map[string]bool{
	"website": true, "instagram": true, "x": true, "tiktok": true,
	"youtube": true, "facebook": true,
}

func normalizeUsername(raw string) string {
	return strings.ToLower(strings.TrimSpace(strings.TrimPrefix(strings.TrimSpace(raw), "@")))
}

func validUsername(username string) bool {
	return usernameRe.MatchString(username) && !reservedUsernames[username]
}

func validateSocialLinks(raw map[string]string) (map[string]string, bool) {
	clean := map[string]string{}
	for key, value := range raw {
		key = strings.ToLower(strings.TrimSpace(key))
		value = strings.TrimSpace(value)
		if !socialLinkKeys[key] {
			return nil, false
		}
		if value == "" {
			continue
		}
		if len(value) > 2048 {
			return nil, false
		}
		parsed, err := url.Parse(value)
		if err != nil || parsed.Scheme != "https" || parsed.Host == "" ||
			parsed.User != nil {
			return nil, false
		}
		clean[key] = value
	}
	return clean, true
}

func (s *server) loadProfileStats(ctx context.Context, userID string) (profileStats, error) {
	var stats profileStats
	err := s.pool.QueryRow(ctx, `
		SELECT
		  (SELECT COUNT(*) FROM user_follows WHERE followed_id = $1),
		  (SELECT COUNT(*) FROM user_follows WHERE follower_id = $1),
		  (SELECT COUNT(*) FROM novel_likes nl
		     JOIN novels n ON n.id = nl.novel_id
		    WHERE n.author_id = $1 AND n.deleted_at IS NULL
		      AND n.takedown_at IS NULL),
		  (SELECT COUNT(*) FROM novels n
		    WHERE n.author_id = $1 AND `+publicNovelPredicate+`),
		  (SELECT COUNT(*) FROM akspen_practice_submissions
		    WHERE user_id = $1 AND status = 'passed'),
		  COALESCE((SELECT AVG(100.0 * total_score / NULLIF(max_score, 0))
		    FROM akspen_practice_submissions
		   WHERE user_id = $1 AND status IN ('passed','failed')
		     AND total_score IS NOT NULL AND max_score > 0), 0)`, userID).
		Scan(&stats.Followers, &stats.Following, &stats.Likes, &stats.Novels,
			&stats.PracticePassed, &stats.PracticeRating)
	return stats, err
}

// enrichProfileUser fills the public identity fields + real stats on
// a user payload. Used by /me and profile mutations; ordinary auth
// context stays lean.
func (s *server) enrichProfileUser(ctx context.Context, u *user) error {
	var username, avatar, banner *string
	var socialRaw []byte
	err := s.pool.QueryRow(ctx, `
		SELECT username::text, pen_name, bio, avatar_url, banner_url,
		       social_links, full_name, account_type, phone_number
		  FROM users WHERE id = $1`, u.ID).
		Scan(&username, &u.PenName, &u.Bio, &avatar, &banner, &socialRaw,
			&u.FullName, &u.AccountType, &u.PhoneNumber)
	if err != nil {
		return err
	}
	u.Username = username
	u.AvatarURL = avatar
	u.BannerURL = banner
	u.SocialLinks = map[string]string{}
	if len(socialRaw) > 0 {
		if err := json.Unmarshal(socialRaw, &u.SocialLinks); err != nil {
			return err
		}
	}
	stats, err := s.loadProfileStats(ctx, u.ID)
	if err != nil {
		return err
	}
	u.Stats = &stats
	return nil
}

// usernameAvailability answers the shared availability check:
// invalid format/reserved -> reason invalid, owned by someone
// else -> reason taken, own current username (ownID) -> available.
func (s *server) usernameAvailability(w http.ResponseWriter,
	r *http.Request, ownID string) {
	username := normalizeUsername(r.URL.Query().Get("username"))
	if !validUsername(username) {
		writeJSON(w, http.StatusOK, map[string]any{
			"username": username, "available": false, "reason": "invalid",
		})
		return
	}
	var ownerID *string
	err := s.pool.QueryRow(r.Context(),
		`SELECT id::text FROM users WHERE username = $1`, username).Scan(&ownerID)
	if errors.Is(err, pgx.ErrNoRows) {
		writeJSON(w, http.StatusOK, map[string]any{
			"username": username, "available": true,
		})
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	available := ownerID != nil && ownID != "" && *ownerID == ownID
	resp := map[string]any{"username": username, "available": available}
	if !available {
		resp["reason"] = "taken"
	}
	writeJSON(w, http.StatusOK, resp)
}

// usernameAvailable: GET /me/username-available?username=...
// Authenticated + rate-limited by route; own current username reads
// as available so the settings form does not flag itself.
func (s *server) usernameAvailable(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	s.usernameAvailability(w, r, u.ID)
}

// publicUsernameAvailable: GET /auth/username-available?username=...
// Public (register form, before an account exists) and rate-limited
// per IP by route. It necessarily reveals whether a username is
// taken — that is the point of the check — but nothing else.
func (s *server) publicUsernameAvailable(w http.ResponseWriter, r *http.Request) {
	s.usernameAvailability(w, r, "")
}

func (s *server) followTarget(w http.ResponseWriter, r *http.Request) (string, bool) {
	u, _ := userFromContext(r.Context())
	id := chi.URLParam(r, "id")
	if id == u.ID {
		writeError(w, http.StatusBadRequest, "cannot_follow_self")
		return "", false
	}
	var exists bool
	err := s.pool.QueryRow(r.Context(), `
		SELECT EXISTS (
		  SELECT 1 FROM users
		   WHERE id = $1 AND deleted_at IS NULL AND suspended_at IS NULL
)`, id).Scan(&exists)
	if err != nil {
		var pgErr *pgconn.PgError
		if errors.As(err, &pgErr) && pgErr.Code == "22P02" {
			writeError(w, http.StatusNotFound, "user_not_found")
			return "", false
		}
		s.serverError(w, err)
		return "", false
	}
	if !exists {
		writeError(w, http.StatusNotFound, "user_not_found")
		return "", false
	}
	return id, true
}

func (s *server) followResponse(w http.ResponseWriter, r *http.Request, targetID string, following bool) {
	stats, err := s.loadProfileStats(r.Context(), targetID)
	if err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"following": following, "stats": stats,
	})
}

// followUser: POST /users/{id}/follow (idempotent).
func (s *server) followUser(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	targetID, ok := s.followTarget(w, r)
	if !ok {
		return
	}
	if _, err := s.pool.Exec(r.Context(), `
		INSERT INTO user_follows (follower_id, followed_id)
		VALUES ($1, $2) ON CONFLICT DO NOTHING`, u.ID, targetID); err != nil {
		s.serverError(w, err)
		return
	}
	s.followResponse(w, r, targetID, true)
}

// unfollowUser: DELETE /users/{id}/follow (idempotent).
func (s *server) unfollowUser(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	targetID, ok := s.followTarget(w, r)
	if !ok {
		return
	}
	if _, err := s.pool.Exec(r.Context(), `
		DELETE FROM user_follows
		 WHERE follower_id = $1 AND followed_id = $2`, u.ID, targetID); err != nil {
		s.serverError(w, err)
		return
	}
	s.followResponse(w, r, targetID, false)
}

func validProfileText(value string, max int) bool {
	return utf8.RuneCountInString(value) <= max
}

// uploadAvatar: POST /me/avatar (multipart field "avatar").
// Same sniffed-raster guard as covers; replaces avatar_url.
func (s *server) uploadAvatar(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	path, ok := s.saveImageUpload(w, r, "avatar", "avatars")
	if !ok {
		return
	}
	if _, err := s.pool.Exec(r.Context(),
		`UPDATE users SET avatar_url = $2, updated_at = now() WHERE id = $1`,
		u.ID, path); err != nil {
		s.serverError(w, err)
		return
	}
	if err := s.enrichProfileUser(r.Context(), &u); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"user": decorateUser(u), "avatar_url": path})
}

// removeAvatar: DELETE /me/avatar — clears avatar_url (file stays
// on disk; orphan cleanup is a later job, same as covers).
func (s *server) removeAvatar(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if _, err := s.pool.Exec(r.Context(),
		`UPDATE users SET avatar_url = NULL, updated_at = now() WHERE id = $1`,
		u.ID); err != nil {
		s.serverError(w, err)
		return
	}
	if err := s.enrichProfileUser(r.Context(), &u); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"user": decorateUser(u), "avatar_url": nil})
}

// uploadBanner: POST /me/banner (multipart field "banner").
// Same sniffed-raster guard as avatar/cover (jpg/png/webp, 5MB);
// replaces banner_url. File lands in uploads/banners, already
// served read-only by serveBanner.
func (s *server) uploadBanner(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	path, ok := s.saveImageUpload(w, r, "banner", "banners")
	if !ok {
		return
	}
	if _, err := s.pool.Exec(r.Context(),
		`UPDATE users SET banner_url = $2, updated_at = now() WHERE id = $1`,
		u.ID, path); err != nil {
		s.serverError(w, err)
		return
	}
	if err := s.enrichProfileUser(r.Context(), &u); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"user": decorateUser(u), "banner_url": path})
}

// removeBanner: DELETE /me/banner — clears banner_url (file stays
// on disk; orphan cleanup is a later job, same as avatar).
func (s *server) removeBanner(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if _, err := s.pool.Exec(r.Context(),
		`UPDATE users SET banner_url = NULL, updated_at = now() WHERE id = $1`,
		u.ID); err != nil {
		s.serverError(w, err)
		return
	}
	if err := s.enrichProfileUser(r.Context(), &u); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"user": decorateUser(u), "banner_url": nil})
}
