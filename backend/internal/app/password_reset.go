package app

// Forgot/reset password (migration 000038). Same token discipline
// as email verification: the raw token exists only in the email
// link, the database stores its SHA-256 hash, tokens are
// single-use and expire after 1 hour, and issuing a new one
// invalidates earlier unused ones.
//
// Anti-enumeration: forgot-password answers the same generic 200
// whether the email is registered, unknown, or malformed, and the
// raw token is NEVER returned in a response (not even in dev —
// unlike the verification token there is no dev affordance here,
// because a reset token is full account takeover). The route must
// stay rate-limited per IP (coordinator wires it in server.go).

import (
	"context"
	"database/sql"
	"errors"
	"log"
	"net/http"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"golang.org/x/crypto/bcrypt"
)

const passwordResetTTL = time.Hour

// passwordResetExpiry is when a token issued at now stops working.
func passwordResetExpiry(now time.Time) time.Time {
	return now.Add(passwordResetTTL)
}

// passwordResetTokenUsable is the pure single-use + expiry check,
// kept DB-free so it is unit-testable without Postgres.
func passwordResetTokenUsable(usedAt *time.Time, expiresAt, now time.Time) bool {
	return usedAt == nil && now.Before(expiresAt)
}

// validNewPassword mirrors the register password rule (8–72 bytes;
// 72 is bcrypt's input ceiling).
func validNewPassword(password string) bool {
	return len(password) >= 8 && len(password) <= 72
}

// issuePasswordResetToken stores a fresh hashed reset token for
// the user inside tx (invalidating earlier unused ones) and
// returns the raw token for the email link.
func issuePasswordResetToken(ctx context.Context, tx pgx.Tx, userID string) (string, error) {
	raw, hash, err := newRefreshToken()
	if err != nil {
		return "", err
	}
	if _, err := tx.Exec(ctx,
		`UPDATE password_reset_tokens SET used_at = now()
		  WHERE user_id = $1 AND used_at IS NULL`, userID); err != nil {
		return "", err
	}
	if _, err := tx.Exec(ctx,
		`INSERT INTO password_reset_tokens (token_hash, user_id, expires_at)
		 VALUES ($1, $2, $3)`,
		hash, userID, passwordResetExpiry(time.Now())); err != nil {
		return "", err
	}
	return raw, nil
}

type forgotPasswordBody struct {
	Email string `json:"email"`
}

// forgotPassword: POST /auth/forgot-password {email}. Always the
// same generic 200 — registered, unknown, and malformed emails
// are indistinguishable, and even a database failure answers 200
// (logged server-side) rather than leaking state through the
// status code. When the account exists, a reset link is emailed.
func (s *server) forgotPassword(w http.ResponseWriter, r *http.Request) {
	var body forgotPasswordBody
	if !decodeStrict(w, r, &body, 4096, false) {
		return
	}
	email := strings.ToLower(strings.TrimSpace(body.Email))
	if len(email) <= 254 && emailRe.MatchString(email) {
		s.issueAndMailPasswordReset(r.Context(), email, s.frontendOriginForRequest(r))
	} else {
		// Keep the work profile close to the registered path so
		// timing does not trivially reveal which emails exist.
		_, _, _ = newRefreshToken()
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

// issueAndMailPasswordReset looks the account up and, when it
// exists, issues + emails a reset token. Every failure is logged
// and swallowed: the handler's generic 200 must not depend on it.
func (s *server) issueAndMailPasswordReset(ctx context.Context, email, base string) {
	var userID string
	err := s.pool.QueryRow(ctx,
		`SELECT id::text FROM users WHERE email = $1 AND deleted_at IS NULL`, email).Scan(&userID)
	if errors.Is(err, pgx.ErrNoRows) {
		_, _, _ = newRefreshToken() // timing parity, see above
		return
	}
	if err != nil {
		log.Printf("akspen-rusa: forgot-password lookup failed: %v", err)
		return
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		log.Printf("akspen-rusa: forgot-password tx failed: %v", err)
		return
	}
	defer func() { _ = tx.Rollback(ctx) }()
	raw, err := issuePasswordResetToken(ctx, tx, userID)
	if err != nil {
		log.Printf("akspen-rusa: forgot-password issue failed: %v", err)
		return
	}
	if err := tx.Commit(ctx); err != nil {
		log.Printf("akspen-rusa: forgot-password commit failed: %v", err)
		return
	}
	sendPasswordResetEmail(email, raw, base)
}

type resetPasswordBody struct {
	Token       string `json:"token"`
	NewPassword string `json:"new_password"`
}

// resetPassword: POST /auth/reset-password {token, new_password}.
// Unknown, used, and expired tokens all answer the same generic
// 400. On success the password is replaced, the token (and every
// other outstanding reset token for the user) is consumed, and
// ALL refresh sessions are revoked in the same transaction — a
// reset must kick out whoever held the old credentials. No new
// session is issued; the user logs in with the new password.
func (s *server) resetPassword(w http.ResponseWriter, r *http.Request) {
	var body resetPasswordBody
	if !decodeStrict(w, r, &body, 8192, false) {
		return
	}
	token := strings.TrimSpace(body.Token)
	// Validate the password before touching the token so a weak
	// password attempt does not burn a valid reset link.
	if !validNewPassword(body.NewPassword) {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}
	// Same guessability bar as register: a reset must not be a
	// back door to "password123" (checked before the token is
	// touched, so the link stays usable).
	if weakPassword(body.NewPassword, "", "") {
		writeError(w, http.StatusBadRequest, "password_too_weak")
		return
	}
	if token == "" || len(token) > 200 {
		writeError(w, http.StatusBadRequest, "invalid_reset_token")
		return
	}
	hash, err := bcrypt.GenerateFromPassword([]byte(body.NewPassword), bcryptCost)
	if err != nil {
		s.serverError(w, err)
		return
	}
	ctx := r.Context()
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer func() { _ = tx.Rollback(ctx) }()
	var userID string
	var expiresAt time.Time
	var usedAt sql.NullTime
	err = tx.QueryRow(ctx,
		`SELECT user_id::text, expires_at, used_at
		   FROM password_reset_tokens
		  WHERE token_hash = $1
		  FOR UPDATE`, hashRefreshToken(token)).
		Scan(&userID, &expiresAt, &usedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusBadRequest, "invalid_reset_token")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	var usedAtPtr *time.Time
	if usedAt.Valid {
		usedAtPtr = &usedAt.Time
	}
	if !passwordResetTokenUsable(usedAtPtr, expiresAt, time.Now()) {
		writeError(w, http.StatusBadRequest, "invalid_reset_token")
		return
	}
	if _, err := tx.Exec(ctx,
		`UPDATE users SET password_hash = $2, must_change_password = false,
		        updated_at = now()
		  WHERE id = $1`, userID, string(hash)); err != nil {
		s.serverError(w, err)
		return
	}
	// Consume this token and invalidate every other outstanding
	// one, so no second reset link stays live after the reset.
	if _, err := tx.Exec(ctx,
		`UPDATE password_reset_tokens SET used_at = now()
		  WHERE user_id = $1 AND used_at IS NULL`, userID); err != nil {
		s.serverError(w, err)
		return
	}
	// Revoke every refresh session (all families/devices).
	// 'password_change' is the existing revoked_reason vocabulary
	// (000022 CHECK constraint).
	if _, err := tx.Exec(ctx,
		`UPDATE refresh_tokens
		    SET revoked_at = now(), revoked_reason = 'password_change'
		  WHERE user_id = $1 AND revoked_at IS NULL`, userID); err != nil {
		s.serverError(w, err)
		return
	}
	if err := tx.Commit(ctx); err != nil {
		s.serverError(w, err)
		return
	}
	s.clearSessionCookies(w, r)
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}
