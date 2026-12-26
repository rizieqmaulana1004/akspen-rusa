package app

import (
	"context"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"database/sql"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"net/http"
	"os"
	"regexp"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"golang.org/x/crypto/bcrypt"
)

const (
	accessTokenTTL  = 15 * time.Minute
	refreshTokenTTL = 30 * 24 * time.Hour
	// Staff console sessions are the keys to the platform: a
	// stolen staff refresh token must not live a month. Staff
	// refresh tokens last 7 days and a staff family dies
	// absolutely after 30 days however often it rotates;
	// ordinary readers keep 30-day tokens with a 90-day family
	// cap, so no session — however actively refreshed — lives
	// forever without re-entering the password.
	staffRefreshTokenTTL  = 7 * 24 * time.Hour
	refreshFamilyMaxAge   = 90 * 24 * time.Hour
	staffRefreshFamilyMax = 30 * 24 * time.Hour
	jwtIssuer             = "novelovia"
	bcryptCost            = 12
)

func refreshTTLForRole(role string) time.Duration {
	if role == "admin" || role == "super_admin" {
		return staffRefreshTokenTTL
	}
	return refreshTokenTTL
}

func refreshFamilyMaxAgeForRole(role string) time.Duration {
	if role == "admin" || role == "super_admin" {
		return staffRefreshFamilyMax
	}
	return refreshFamilyMaxAge
}

// dummyHash lets login run a bcrypt comparison even when the account does
// not exist (or has no password), so response timing does not reveal
// which emails are registered. It is a hash of a random throwaway value.
const dummyHash = "$2a$12$N9qo8uLOickgx2ZMRZoMyeIjZAgcfl7p92ldGxad68LJZdL17lhWy"

var emailRe = regexp.MustCompile(`^[^@\s]+@[^@\s]+\.[^@\s]+$`)

// commonPasswords is a small denylist of passwords credential
// stuffers try first (global top lists + Indonesian favourites).
// Length 8 alone lets "password" and "12345678" through; this is
// the cheap 90% of a breached-password check without shipping a
// corpus. Compared case-insensitively, and with trailing digits/
// punctuation stripped so "Password123!" does not slip past.
var commonPasswords = map[string]bool{
	"password": true, "passw0rd": true, "12345678": true,
	"123456789": true, "1234567890": true, "qwerty123": true,
	"qwertyuiop": true, "11111111": true, "00000000": true,
	"iloveyou": true, "princess": true, "football": true,
	"baseball": true, "sunshine": true, "master123": true,
	"shadow123": true, "superman": true, "batman123": true,
	"dragon123": true, "monkey123": true, "letmein123": true,
	"welcome123": true, "admin123": true, "novelovia": true,
	"sayangku": true, "sayang123": true, "cintaku123": true,
	"bismillah": true, "indonesia": true, "jakarta123": true,
	"rahasia123": true, "passwordku": true, "katasandi": true,
	// Trimmed stems: "admin12345" -> "admin", "welcome2024" ->
	// "welcome", etc. Exact-stem match only, so a passphrase
	// merely containing the word still passes.
	"admin": true, "administrator": true, "welcome": true,
	"letmein": true, "qwerty": true, "abc123": true,
	"master": true, "shadow": true, "dragon": true,
	"monkey": true,
}

// weakPassword reports whether a NEW password is too guessable to
// accept. Applied at register, reset, change-password, and
// admin-created accounts; never at login (existing passwords keep
// working).
func weakPassword(password, email, displayName string) bool {
	lower := strings.ToLower(password)
	trimmed := strings.TrimRight(lower, "0123456789!@#$%^&*._-")
	if commonPasswords[lower] || commonPasswords[trimmed] {
		return true
	}
	// All one repeated character ("aaaaaaaa", "111111111").
	same := true
	for i := 1; i < len(password); i++ {
		if password[i] != password[0] {
			same = false
			break
		}
	}
	if same {
		return true
	}
	// Straight keyboard/alphabet/digit runs.
	for _, run := range []string{
		"0123456789", "9876543210", "abcdefghijklmnopqrstuvwxyz",
		"zyxwvutsrqponmlkjihgfedcba", "qwertyuiop", "asdfghjkl",
		"zxcvbnm",
	} {
		if strings.Contains(run, lower) && len(lower) >= 8 {
			return true
		}
	}
	// The account's own identifiers are the first thing a targeted
	// guesser tries.
	if local, _, ok := strings.Cut(strings.ToLower(email), "@"); ok &&
		len(local) >= 4 && strings.Contains(lower, local) {
		return true
	}
	if name := strings.ToLower(strings.TrimSpace(displayName)); len(name) >= 4 &&
		strings.Contains(lower, name) {
		return true
	}
	return false
}

// --- JWT (HS256 only) -----------------------------------------------------

type accessClaims struct {
	Subject   string `json:"sub"`
	Role      string `json:"role"`
	Issuer    string `json:"iss"`
	IssuedAt  int64  `json:"iat"`
	ExpiresAt int64  `json:"exp"`
	ID        string `json:"jti"`
	// Family binds the access token to its refresh-token family:
	// requireAuth checks the family still has a live refresh row,
	// so logout / reuse / suspend / password change revoke the
	// access token immediately instead of at its 15-minute expiry.
	// Tokens minted before this claim existed carry no family and
	// live out their remaining <=15 minutes (transition only).
	Family string `json:"fam,omitempty"`
}

func b64url(b []byte) string { return base64.RawURLEncoding.EncodeToString(b) }

func signAccessToken(secret string, u user) (string, error) {
	return signAccessTokenFamily(secret, u, "")
}

func signAccessTokenFamily(secret string, u user, familyID string) (string, error) {
	jti := make([]byte, 16)
	if _, err := rand.Read(jti); err != nil {
		return "", err
	}
	now := time.Now()
	header := b64url([]byte(`{"alg":"HS256","typ":"JWT"}`))
	payload, err := json.Marshal(accessClaims{
		Subject: u.ID, Role: u.Role, Issuer: jwtIssuer,
		IssuedAt: now.Unix(), ExpiresAt: now.Add(accessTokenTTL).Unix(),
		ID: hex.EncodeToString(jti), Family: familyID,
	})
	if err != nil {
		return "", err
	}
	signing := header + "." + b64url(payload)
	mac := hmac.New(sha256.New, []byte(secret))
	mac.Write([]byte(signing))
	return signing + "." + b64url(mac.Sum(nil)), nil
}

var errInvalidToken = errors.New("invalid token")

// verifyAccessToken pins alg=HS256 (no alg confusion), checks the HMAC in
// constant time, and validates exp/iss/sub.
func verifyAccessToken(secret, token string) (accessClaims, error) {
	parts := strings.Split(token, ".")
	if len(parts) != 3 {
		return accessClaims{}, errInvalidToken
	}
	headerBytes, err := base64.RawURLEncoding.DecodeString(parts[0])
	if err != nil {
		return accessClaims{}, errInvalidToken
	}
	var header struct {
		Alg string `json:"alg"`
		Typ string `json:"typ"`
	}
	if err := json.Unmarshal(headerBytes, &header); err != nil ||
		header.Alg != "HS256" || header.Typ != "JWT" {
		return accessClaims{}, errInvalidToken
	}
	mac := hmac.New(sha256.New, []byte(secret))
	mac.Write([]byte(parts[0] + "." + parts[1]))
	expected := mac.Sum(nil)
	got, err := base64.RawURLEncoding.DecodeString(parts[2])
	if err != nil || subtle.ConstantTimeCompare(got, expected) != 1 {
		return accessClaims{}, errInvalidToken
	}
	payload, err := base64.RawURLEncoding.DecodeString(parts[1])
	if err != nil {
		return accessClaims{}, errInvalidToken
	}
	var claims accessClaims
	if err := json.Unmarshal(payload, &claims); err != nil {
		return accessClaims{}, errInvalidToken
	}
	now := time.Now().Unix()
	if claims.Issuer != jwtIssuer || claims.Subject == "" ||
		claims.ExpiresAt <= now || claims.IssuedAt > now+60 {
		return accessClaims{}, errInvalidToken
	}
	return claims, nil
}

// --- Refresh tokens -------------------------------------------------------

// newRefreshToken returns the raw opaque token (sent to the client once)
// and its SHA-256 hash (the only thing stored).
func newRefreshToken() (raw, hash string, err error) {
	b := make([]byte, 32)
	if _, err := rand.Read(b); err != nil {
		return "", "", err
	}
	raw = base64.RawURLEncoding.EncodeToString(b)
	return raw, hashRefreshToken(raw), nil
}

func hashRefreshToken(raw string) string {
	sum := sha256.Sum256([]byte(raw))
	return hex.EncodeToString(sum[:])
}

func newFamilyID() (string, error) {
	b := make([]byte, 16)
	if _, err := rand.Read(b); err != nil {
		return "", err
	}
	b[6] = (b[6] & 0x0f) | 0x40
	b[8] = (b[8] & 0x3f) | 0x80
	return hex.EncodeToString(b[0:4]) + "-" + hex.EncodeToString(b[4:6]) + "-" +
		hex.EncodeToString(b[6:8]) + "-" + hex.EncodeToString(b[8:10]) + "-" +
		hex.EncodeToString(b[10:16]), nil
}

type authResponse struct {
	User user `json:"user"`
	// Tokens are json:"-": they travel only in the httpOnly SSO
	// cookies (session_cookie.go), never in a body JS can read.
	AccessToken  string `json:"-"`
	RefreshToken string `json:"-"`
	TokenType    string `json:"token_type"`
	ExpiresIn    int    `json:"expires_in"`
	// CSRFToken is the double-submit token (also the readable
	// novelovia_csrf cookie); the client holds it in memory and
	// echoes it as X-CSRF-Token on mutations.
	CSRFToken string `json:"csrf_token,omitempty"`
	// EmailVerified mirrors users.email_verified_at. A fresh unverified
	// account (< 24h) can earn coins but cannot unlock paid chapters
	// (sybil gate in internal/coins).
	EmailVerified bool `json:"email_verified"`
	// Staff are members too (AKSPEN, 2026-12-25): landing_path
	// is Beranda for everyone; console_only stays in the shape
	// for older clients and is always false.
	IsStaff     bool   `json:"is_staff"`
	ConsoleOnly bool   `json:"console_only"`
	LandingPath string `json:"landing_path"`
	// VerificationToken is the raw email-verification token, returned
	// ONLY when APP_ENV=dev is set explicitly (fail-closed: unset,
	// staging, production, or any other value hides it) so local dev
	// flows can complete without a mailer. Otherwise the token
	// reaches the user only by email (mailer.go); the token row is
	// stored hashed either way.
	VerificationToken string `json:"verification_token,omitempty"`
	// NextPath is set only by the Google exchange/complete
	// responses: the internal path the person was heading to
	// before the OAuth detour.
	NextPath string `json:"next,omitempty"`
}

func boolPtr(b bool) *bool { return &b }

// exposeDevTokens reports whether raw verification tokens may be
// returned in API responses. Fail-closed: only an explicit
// APP_ENV=dev allows it. The previous check hid tokens only when
// APP_ENV=production, so a deploy that forgot APP_ENV (or set it
// to staging) leaked live verification tokens to anyone who
// registered — the safe default is hiding them.
func exposeDevTokens() bool {
	return strings.EqualFold(strings.TrimSpace(os.Getenv("APP_ENV")), "dev")
}

const emailVerificationTTL = 24 * time.Hour

// issueEmailVerificationToken stores a fresh hashed verification token
// for the user inside tx (invalidating earlier unused ones) and
// returns the raw token.
func issueEmailVerificationToken(ctx context.Context, tx pgx.Tx, userID string) (string, error) {
	return issueEmailVerificationTokenFor(ctx, tx, userID, nil)
}

// issueEmailVerificationTokenFor: target non-nil = token ganti
// email (000119); token hanya mengesahkan pending_email yang
// persis sama dengan targetnya.
func issueEmailVerificationTokenFor(ctx context.Context, tx pgx.Tx, userID string, target *string) (string, error) {
	raw, hash, err := newRefreshToken()
	if err != nil {
		return "", err
	}
	if _, err := tx.Exec(ctx,
		`UPDATE email_verification_tokens SET used_at = now()
		  WHERE user_id = $1 AND used_at IS NULL`, userID); err != nil {
		return "", err
	}
	if _, err := tx.Exec(ctx,
		`INSERT INTO email_verification_tokens
		   (token_hash, user_id, expires_at, target_email)
		 VALUES ($1, $2, $3, $4)`,
		hash, userID, time.Now().Add(emailVerificationTTL), target); err != nil {
		return "", err
	}
	return raw, nil
}

// issueTokens creates a refresh token row (in tx) and signs an access token.
func (s *server) issueTokens(ctx context.Context, tx pgx.Tx, u user, familyID string) (authResponse, error) {
	raw, hash, err := newRefreshToken()
	if err != nil {
		return authResponse{}, err
	}
	if _, err := tx.Exec(ctx,
		`INSERT INTO refresh_tokens (user_id, token_hash, family_id, expires_at)
		 VALUES ($1, $2, $3, $4)`,
		u.ID, hash, familyID, time.Now().Add(refreshTTLForRole(u.Role))); err != nil {
		return authResponse{}, err
	}
	access, err := signAccessTokenFamily(s.cfg.JWTSecret, u, familyID)
	if err != nil {
		return authResponse{}, err
	}
	u = decorateUser(u)
	return authResponse{
		User: u, AccessToken: access, RefreshToken: raw,
		TokenType: "Bearer", ExpiresIn: int(accessTokenTTL.Seconds()),
		IsStaff: u.IsStaff, ConsoleOnly: u.ConsoleOnly,
		LandingPath: u.LandingPath,
	}, nil
}

// startSession issues tokens in a fresh refresh-token family.
func (s *server) startSession(ctx context.Context, u user) (authResponse, error) {
	familyID, err := newFamilyID()
	if err != nil {
		return authResponse{}, err
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return authResponse{}, err
	}
	defer func() { _ = tx.Rollback(ctx) }()
	resp, err := s.issueTokens(ctx, tx, u, familyID)
	if err != nil {
		return authResponse{}, err
	}
	if err := tx.Commit(ctx); err != nil {
		return authResponse{}, err
	}
	return resp, nil
}

// --- Handlers -------------------------------------------------------------

// registerBody is the new registration contract (000059).
// display_name is accepted as a legacy alias for full_name only;
// the old role field is gone (strict decode rejects it) —
// account_type reader|creator decides the stored role.
type registerBody struct {
	AccountType          string       `json:"account_type"`
	FullName             string       `json:"full_name"`
	DisplayName          string       `json:"display_name"`
	Username             string       `json:"username"`
	Email                string       `json:"email"`
	Password             string       `json:"password"`
	PasswordConfirmation string       `json:"password_confirmation"`
	PreferredLanguage    string       `json:"preferred_language"`
	ReferralCode         string       `json:"referral_code"`
	Payment              *paymentBody `json:"payment"`
	// AccessCode is the AKSPEN invite code (000098): mandatory,
	// consumed atomically with account creation.
	AccessCode string `json:"access_code"`
}

func (s *server) register(w http.ResponseWriter, r *http.Request) {
	var body registerBody
	if !decodeStrict(w, r, &body, 8192, false) {
		return
	}
	body.AccountType = strings.ToLower(strings.TrimSpace(body.AccountType))
	if body.AccountType == "" {
		// AKSPEN member registration has no reader/creator
		// choice; older clients may still send one (accepted,
		// result is a member either way — see registration.go).
		body.AccountType = "reader"
	}
	body.Email = strings.ToLower(strings.TrimSpace(body.Email))
	if body.PreferredLanguage == "" {
		body.PreferredLanguage = "id"
	}
	rawName := body.FullName
	if strings.TrimSpace(rawName) == "" {
		rawName = body.DisplayName
	}
	fullName, nameCode := validateFullName(rawName)
	username := normalizeUsername(body.Username)
	// One specific code per failed field, so the client can tell
	// the user exactly what to fix instead of a generic
	// "check your details".
	switch {
	case body.AccountType != "reader" && body.AccountType != "creator":
		writeError(w, http.StatusBadRequest, "invalid_account_type")
		return
	case nameCode != "":
		writeError(w, http.StatusBadRequest, nameCode)
		return
	case !validUsername(username):
		writeError(w, http.StatusBadRequest, "invalid_username")
		return
	case len(body.Email) > 254 || !emailRe.MatchString(body.Email):
		writeError(w, http.StatusBadRequest, "invalid_email")
		return
	case len(body.Password) < 8:
		writeError(w, http.StatusBadRequest, "password_too_short")
		return
	case len(body.Password) > 72:
		writeError(w, http.StatusBadRequest, "password_too_long")
		return
	case weakPassword(body.Password, body.Email, fullName):
		writeError(w, http.StatusBadRequest, "password_too_weak")
		return
	case body.PasswordConfirmation != body.Password:
		writeError(w, http.StatusBadRequest, "password_confirmation_mismatch")
		return
	case body.PreferredLanguage != "id" && body.PreferredLanguage != "en":
		writeError(w, http.StatusBadRequest, "invalid_language")
		return
	}
	if _, _, _, code := validateRegistrationPayment(
		body.AccountType, fullName, body.Payment); code != "" {
		writeError(w, http.StatusBadRequest, code)
		return
	}
	referralCode := ""
	if body.ReferralCode != "" {
		code, ok := normalizeReferralCode(body.ReferralCode)
		if !ok {
			writeError(w, http.StatusBadRequest, "invalid_referral_code")
			return
		}
		referralCode = code
	}
	if normalizeAccessCode(body.AccessCode) == "" {
		writeError(w, http.StatusBadRequest, errAccessCodeRequired)
		return
	}
	hash, err := bcrypt.GenerateFromPassword([]byte(body.Password), bcryptCost)
	if err != nil {
		s.serverError(w, err)
		return
	}
	hashStr := string(hash)
	ctx := r.Context()
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer func() { _ = tx.Rollback(ctx) }()
	u, code, err := s.createAccountTx(ctx, tx, newAccountParams{
		AccountType:       body.AccountType,
		FullName:          fullName,
		Username:          username,
		Email:             body.Email,
		PasswordHash:      &hashStr,
		PreferredLanguage: body.PreferredLanguage,
		ReferralCode:      referralCode,
		Payment:           body.Payment,
		AccessCode:        body.AccessCode,
	})
	if err != nil {
		s.serverError(w, err)
		return
	}
	if code != "" {
		writeError(w, registrationErrorStatus(code), code)
		return
	}
	// New accounts start email-unverified (000021 sybil gate): the
	// verification token is issued in the same transaction as the
	// account, so an account never exists without a way to verify.
	verifyToken, err := issueEmailVerificationToken(ctx, tx, u.ID)
	if err != nil {
		s.serverError(w, err)
		return
	}
	familyID, err := newFamilyID()
	if err != nil {
		s.serverError(w, err)
		return
	}
	resp, err := s.issueTokens(ctx, tx, u, familyID)
	if err != nil {
		s.serverError(w, err)
		return
	}
	if err := tx.Commit(ctx); err != nil {
		s.serverError(w, err)
		return
	}
	// Same self payload as /me (roles, profile fields, stats);
	// best-effort — registration already committed.
	_ = s.presentSelfUser(ctx, &resp.User)
	resp.EmailVerified = false
	resp.User.EmailVerified = boolPtr(false)
	if exposeDevTokens() {
		resp.VerificationToken = verifyToken
	}
	// Best-effort: an unconfigured/failing mailer never fails
	// registration (the account can resend later).
	sendVerificationEmail(u.Email, verifyToken, s.frontendOriginForRequest(r))
	go s.recordAuthDeviceEvent(r, u.ID, "register")
	s.writeAuthResponse(w, r, http.StatusCreated, resp)
}

type verifyEmailBody struct {
	Token string `json:"token"`
}

// verifyEmail consumes an email-verification token (POST JSON body or
// GET ?token= for mail links). Single-use and expiring; unknown,
// expired and already-used tokens all answer the same generic 400,
// except a token whose account is already verified (double-clicked
// mail link), which answers 200 already_verified. No session is
// issued here — the user keeps the session from register/login.
//
// Token bertarget (000119, ganti email): hanya berlaku bila
// pending_email akun masih persis target token; saat dipakai,
// pending_email menjadi email utama + terverifikasi. Sebelum itu
// email lama tetap email utama (login/reset tidak berubah).
func (s *server) verifyEmail(w http.ResponseWriter, r *http.Request) {
	token := r.URL.Query().Get("token")
	if r.Method == http.MethodPost {
		var body verifyEmailBody
		if !decodeStrict(w, r, &body, 4096, false) {
			return
		}
		token = body.Token
	}
	if token == "" || len(token) > 200 {
		writeError(w, http.StatusBadRequest, "invalid_verification_token")
		return
	}
	ctx := r.Context()
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer func() { _ = tx.Rollback(ctx) }()
	var userID, currentEmail string
	var targetEmail, pendingEmail *string
	var expiresAt time.Time
	var usedAt, verifiedAt sql.NullTime
	err = tx.QueryRow(ctx,
		`SELECT t.user_id::text, t.expires_at, t.used_at,
		        t.target_email::text, u.email::text,
		        u.pending_email::text, u.email_verified_at
		   FROM email_verification_tokens t
		   JOIN users u ON u.id = t.user_id
		  WHERE t.token_hash = $1
		  FOR UPDATE OF t, u`, hashRefreshToken(token)).
		Scan(&userID, &expiresAt, &usedAt, &targetEmail,
			&currentEmail, &pendingEmail, &verifiedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusBadRequest, "invalid_verification_token")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	if targetEmail != nil {
		// Klik ulang sesudah berhasil: email utama sudah target.
		if strings.EqualFold(currentEmail, *targetEmail) && verifiedAt.Valid {
			writeJSON(w, http.StatusOK, map[string]any{
				"ok": true, "email_verified": true,
				"already_verified": true, "email": currentEmail,
			})
			return
		}
		if pendingEmail == nil ||
			!strings.EqualFold(*pendingEmail, *targetEmail) ||
			usedAt.Valid || time.Now().After(expiresAt) {
			writeError(w, http.StatusBadRequest, "invalid_verification_token")
			return
		}
		if _, err := tx.Exec(ctx,
			`UPDATE email_verification_tokens SET used_at = now()
			  WHERE token_hash = $1`, hashRefreshToken(token)); err != nil {
			s.serverError(w, err)
			return
		}
		if _, err := tx.Exec(ctx,
			`UPDATE users SET email = $2, email_verified_at = now(),
			        pending_email = NULL,
			        pending_email_requested_at = NULL,
			        updated_at = now()
			  WHERE id = $1`, userID, *targetEmail); err != nil {
			if code := uniqueViolationCode(err); code != "" {
				writeError(w, http.StatusConflict, code)
				return
			}
			s.serverError(w, err)
			return
		}
		if err := tx.Commit(ctx); err != nil {
			s.serverError(w, err)
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{
			"ok": true, "email_verified": true, "email": *targetEmail,
		})
		return
	}
	if verifiedAt.Valid {
		writeJSON(w, http.StatusOK, map[string]any{
			"ok": true, "email_verified": true, "already_verified": true,
		})
		return
	}
	if usedAt.Valid || time.Now().After(expiresAt) {
		writeError(w, http.StatusBadRequest, "invalid_verification_token")
		return
	}
	if _, err := tx.Exec(ctx,
		`UPDATE email_verification_tokens SET used_at = now()
		  WHERE token_hash = $1`, hashRefreshToken(token)); err != nil {
		s.serverError(w, err)
		return
	}
	if _, err := tx.Exec(ctx,
		`UPDATE users SET email_verified_at = now(), updated_at = now()
		  WHERE id = $1 AND email_verified_at IS NULL`, userID); err != nil {
		s.serverError(w, err)
		return
	}
	if err := tx.Commit(ctx); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"ok": true, "email_verified": true,
	})
}

// resendVerification issues a fresh verification token for the logged-in
// user (invalidating the previous one) and emails it. Bila ada
// pending_email (ganti email belum selesai, 000119), token baru
// dikirim ke alamat pending itu; kalau tidak, ke email utama yang
// belum terverifikasi. Only with APP_ENV=dev is the raw token also
// returned in the response (see authResponse.VerificationToken).
func (s *server) resendVerification(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	var body struct{}
	if !decodeStrict(w, r, &body, 1024, true) {
		return
	}
	ctx := r.Context()
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer func() { _ = tx.Rollback(ctx) }()
	var verifiedAt sql.NullTime
	var pendingEmail *string
	if err := tx.QueryRow(ctx,
		`SELECT email_verified_at, pending_email::text
		   FROM users WHERE id = $1 FOR UPDATE`, u.ID).
		Scan(&verifiedAt, &pendingEmail); err != nil {
		s.serverError(w, err)
		return
	}
	if pendingEmail == nil && verifiedAt.Valid {
		writeJSON(w, http.StatusOK, map[string]any{
			"ok": true, "email_verified": true, "already_verified": true,
		})
		return
	}
	token, err := issueEmailVerificationTokenFor(ctx, tx, u.ID, pendingEmail)
	if err != nil {
		s.serverError(w, err)
		return
	}
	if err := tx.Commit(ctx); err != nil {
		s.serverError(w, err)
		return
	}
	dest := u.Email
	resp := map[string]any{"ok": true, "email_verified": verifiedAt.Valid}
	if pendingEmail != nil {
		dest = *pendingEmail
		resp["pending_email"] = *pendingEmail
	}
	if exposeDevTokens() {
		resp["verification_token"] = token
	}
	sendVerificationEmail(dest, token, s.frontendOriginForRequest(r))
	writeJSON(w, http.StatusOK, resp)
}

type loginBody struct {
	Email    string `json:"email"`
	Password string `json:"password"`
}

func (s *server) login(w http.ResponseWriter, r *http.Request) {
	var body loginBody
	if !decodeStrict(w, r, &body, 8192, false) {
		return
	}
	body.Email = strings.ToLower(strings.TrimSpace(body.Email))
	if body.Email == "" || len(body.Email) > 254 ||
		body.Password == "" || len(body.Password) > 72 {
		writeError(w, http.StatusUnauthorized, "invalid_credentials")
		return
	}
	var u user
	var passwordHash *string
	var verifiedAt sql.NullTime
	var suspendedAt, suspendedUntil sql.NullTime
	err := s.pool.QueryRow(r.Context(),
		`SELECT id::text, display_name, full_name, account_type, username::text,
		        email::text, role, preferred_language,
		        show_adult_content, password_hash,
		        email_verified_at, suspended_at, suspended_until,
		        pending_email::text, must_change_password
		   FROM users WHERE email = $1 AND deleted_at IS NULL`, body.Email).
		Scan(&u.ID, &u.DisplayName, &u.FullName, &u.AccountType, &u.Username,
			&u.Email, &u.Role, &u.PreferredLanguage,
			&u.ShowAdultContent, &passwordHash, &verifiedAt, &suspendedAt,
			&suspendedUntil, &u.PendingEmail, &u.MustChangePassword)
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		// Database unreachable/slow is not a wrong password:
		// a 401 here reads as "session/credentials dead" and the
		// client drops the user at the login form; 500 is
		// retryable and keeps the session story honest.
		s.serverError(w, err)
		return
	}
	stored := dummyHash
	if err == nil && passwordHash != nil {
		stored = *passwordHash
	}
	// Always run bcrypt (against the dummy hash when there is no usable
	// account) and answer with one generic error either way.
	compareErr := bcrypt.CompareHashAndPassword([]byte(stored), []byte(body.Password))
	if err != nil || passwordHash == nil || compareErr != nil {
		// Staff-account guessing is exactly what the audit log
		// exists to surface; ordinary users' typos are not
		// recorded (privacy + volume). Best-effort: the 401
		// must not depend on the audit write.
		if err == nil && isAdmin(u) {
			_ = auditAdmin(r.Context(), s.pool, u.ID,
				"auth.staff_login_failed", "user", u.ID,
				map[string]any{"ip": ipKey(r)})
		}
		writeError(w, http.StatusUnauthorized, "invalid_credentials")
		return
	}
	if suspendedAt.Valid &&
		!(suspendedUntil.Valid && time.Now().After(suspendedUntil.Time)) {
		writeError(w, http.StatusForbidden, "account_suspended")
		return
	}
	if suspendedAt.Valid {
		// Temporary suspension lapsed: clear before issuing a
		// session so write paths are open again.
		_, _ = s.pool.Exec(r.Context(),
			`UPDATE users SET suspended_at = NULL, suspended_until = NULL,
			        suspend_reason = '', updated_at = now()
			  WHERE id = $1 AND suspended_until <= now()`, u.ID)
	}
	u.EmailVerified = boolPtr(verifiedAt.Valid)
	resp, err := s.startSession(r.Context(), u)
	if err != nil {
		s.serverError(w, err)
		return
	}
	if isAdmin(u) {
		_ = auditAdmin(r.Context(), s.pool, u.ID,
			"auth.staff_login", "user", u.ID,
			map[string]any{"ip": ipKey(r), "role": u.Role})
	}
	resp.EmailVerified = verifiedAt.Valid
	// Same self payload as /me: bio/avatar/phone and the derived
	// primary role must not read empty/"author" until /me loads.
	// Best-effort — the session is already issued.
	_ = s.presentSelfUser(r.Context(), &resp.User)
	resp.User.EmailVerified = boolPtr(verifiedAt.Valid)
	resp.User.PendingEmail = u.PendingEmail
	resp.User.MustChangePassword = u.MustChangePassword
	go s.recordAuthDeviceEvent(r, u.ID, "login")
	s.writeAuthResponse(w, r, http.StatusOK, resp)
}

type refreshBody struct {
	// RefreshToken is the legacy explicit credential (pre-SSO
	// localStorage migration, non-browser clients). The browser
	// flow sends an empty body and the httpOnly cookie carries
	// the token.
	RefreshToken string `json:"refresh_token,omitempty"`
	// AccessToken is accepted on logout only: its family claim
	// revokes the session even when the refresh token is lost.
	AccessToken string `json:"access_token,omitempty"`
	// UserID on logout: the account the client believes it is
	// logging out. Cookies are ambient, so if another account
	// logged in (another tab) after this tab rendered, the
	// cookie now belongs to that account and must not be
	// revoked by this stale logout.
	UserID string `json:"user_id,omitempty"`
}

// refreshGracePeriod is how long a just-rotated token may be
// redeemed ONE more time. Parallel refreshes (multiple tabs/panels
// sharing one stored token) otherwise race: the loser presented a
// token the winner had just rotated and the reuse defence killed
// the whole family — a random logout. Inside the grace window the
// loser gets a fresh token in the same family; replay after the
// window (or a second grace redemption) is still treated as reuse
// only once the window has passed.
const refreshGracePeriod = 60 * time.Second

// refresh rotates the refresh token: the presented token is revoked and a
// new one in the same family is issued. Presenting an already-revoked
// token means reuse (possible theft): the whole family is revoked —
// except the one-time grace redemption of a just-rotated token
// (refreshGracePeriod), which never kills the family.
func (s *server) refresh(w http.ResponseWriter, r *http.Request) {
	var body refreshBody
	if !decodeStrict(w, r, &body, 8192, true) {
		return
	}
	if body.RefreshToken == "" {
		// SSO cookie flow. An ambient credential, so CSRF rules
		// apply (double-submit when presented, Origin allowlist
		// otherwise — session_cookie.go).
		body.RefreshToken = cookieValue(r, refreshCookieName)
		if body.RefreshToken != "" && !s.csrfOKForSessionEndpoint(r) {
			writeError(w, http.StatusForbidden, "csrf_failed")
			return
		}
	}
	if body.RefreshToken == "" {
		writeError(w, http.StatusUnauthorized, "invalid_refresh_token")
		return
	}
	ctx := r.Context()
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer func() { _ = tx.Rollback(ctx) }()

	var (
		userID, familyID string
		expiresAt        time.Time
		familyStartedAt  time.Time
		revokedAt        *time.Time
		revokedReason    *string
		graceRedeemedAt  *time.Time
	)
	err = tx.QueryRow(ctx,
		`SELECT user_id::text, family_id::text, expires_at, revoked_at,
		        revoked_reason, grace_redeemed_at,
		        (SELECT MIN(created_at) FROM refresh_tokens f
		          WHERE f.family_id = refresh_tokens.family_id)
		   FROM refresh_tokens WHERE token_hash = $1 FOR UPDATE`,
		hashRefreshToken(body.RefreshToken)).
		Scan(&userID, &familyID, &expiresAt, &revokedAt,
			&revokedReason, &graceRedeemedAt, &familyStartedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusUnauthorized, "invalid_refresh_token")
		return
	}
	if err != nil {
		// Transient DB failure must not look like a dead session:
		// 401 makes the client discard its refresh token and log
		// the user out; 500 lets it keep the token and retry, so
		// a brief API/DB outage does not end the session.
		s.serverError(w, err)
		return
	}
	graceRedeem := false
	if revokedAt != nil {
		justRotated := revokedReason != nil && *revokedReason == "rotated" &&
			time.Since(*revokedAt) <= refreshGracePeriod
		if justRotated {
			// Parallel-refresh loser: redeem the grace exactly
			// once, issue a sibling token, never kill the family.
			// A repeat inside the window is a plain 401 (the
			// client already holds a live token from the winner
			// or the first grace redemption).
			if graceRedeemedAt != nil || time.Now().After(expiresAt) {
				writeError(w, http.StatusUnauthorized, "invalid_refresh_token")
				return
			}
			tag, err := tx.Exec(ctx,
				`UPDATE refresh_tokens SET grace_redeemed_at = now()
				  WHERE token_hash = $1 AND grace_redeemed_at IS NULL`,
				hashRefreshToken(body.RefreshToken))
			if err != nil {
				s.serverError(w, err)
				return
			}
			if tag.RowsAffected() != 1 {
				writeError(w, http.StatusUnauthorized, "invalid_refresh_token")
				return
			}
			graceRedeem = true
		} else {
			// Reuse of a revoked token: kill the entire family.
			tag, err := tx.Exec(ctx,
				`UPDATE refresh_tokens
				    SET revoked_at = now(), revoked_reason = 'reuse'
				  WHERE family_id = $1 AND revoked_at IS NULL`, familyID)
			if err != nil {
				s.serverError(w, err)
				return
			}
			// Audit only when live tokens actually died: replaying
			// a long-dead token must not let an attacker flood the
			// audit log, but the first reuse (possible theft) is
			// a security event staff should see.
			if tag.RowsAffected() > 0 {
				_ = auditAdminTx(ctx, tx, userID,
					"auth.refresh_reuse", "user", userID,
					map[string]any{"ip": ipKey(r)})
			}
			if err := tx.Commit(ctx); err != nil {
				s.serverError(w, err)
				return
			}
			writeError(w, http.StatusUnauthorized, "invalid_refresh_token")
			return
		}
	}
	if time.Now().After(expiresAt) {
		writeError(w, http.StatusUnauthorized, "invalid_refresh_token")
		return
	}
	if !graceRedeem {
		if _, err := tx.Exec(ctx,
			`UPDATE refresh_tokens
			    SET revoked_at = now(), revoked_reason = 'rotated'
			  WHERE token_hash = $1`,
			hashRefreshToken(body.RefreshToken)); err != nil {
			s.serverError(w, err)
			return
		}
	}
	var u user
	var verifiedAt, suspendedAt, suspendedUntil sql.NullTime
	if err := tx.QueryRow(ctx,
		`SELECT id::text, display_name, full_name, account_type, username::text,
		        email::text, role, preferred_language,
		        show_adult_content, email_verified_at, suspended_at,
		        suspended_until, pending_email::text, must_change_password
		   FROM users WHERE id = $1 AND deleted_at IS NULL`, userID).
		Scan(&u.ID, &u.DisplayName, &u.FullName, &u.AccountType, &u.Username,
			&u.Email, &u.Role, &u.PreferredLanguage,
			&u.ShowAdultContent, &verifiedAt, &suspendedAt,
			&suspendedUntil, &u.PendingEmail, &u.MustChangePassword); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			// Account deleted: the session really is over.
			writeError(w, http.StatusUnauthorized, "invalid_refresh_token")
			return
		}
		s.serverError(w, err)
		return
	}
	// Suspended accounts cannot refresh (login already refuses
	// them; suspend normally revokes refresh tokens too, this is
	// the belt to that braces for any path that sets
	// suspended_at without revoking). Family-age cap likewise:
	// rotation must not make a session immortal. Both kill the
	// family and answer the generic session-over 401.
	suspensionActive := suspendedAt.Valid &&
		!(suspendedUntil.Valid && time.Now().After(suspendedUntil.Time))
	if suspensionActive ||
		time.Since(familyStartedAt) > refreshFamilyMaxAgeForRole(u.Role) {
		if _, err := tx.Exec(ctx,
			`UPDATE refresh_tokens
			    SET revoked_at = now(), revoked_reason = 'logout'
			  WHERE family_id = $1 AND revoked_at IS NULL`, familyID); err != nil {
			s.serverError(w, err)
			return
		}
		if err := tx.Commit(ctx); err != nil {
			s.serverError(w, err)
			return
		}
		writeError(w, http.StatusUnauthorized, "invalid_refresh_token")
		return
	}
	u.EmailVerified = boolPtr(verifiedAt.Valid)
	resp, err := s.issueTokens(ctx, tx, u, familyID)
	if err != nil {
		s.serverError(w, err)
		return
	}
	if err := tx.Commit(ctx); err != nil {
		s.serverError(w, err)
		return
	}
	resp.EmailVerified = verifiedAt.Valid
	_ = s.presentSelfUser(ctx, &resp.User)
	resp.User.EmailVerified = boolPtr(verifiedAt.Valid)
	resp.User.PendingEmail = u.PendingEmail
	resp.User.MustChangePassword = u.MustChangePassword
	s.writeAuthResponse(w, r, http.StatusOK, resp)
}

// logout revokes the presented token's whole FAMILY, not just
// the presented token: after a grace redemption or a theft the
// family can hold a second live token, and "log out" must end
// the session, not one branch of it. Other devices (other
// families) stay signed in. Idempotent: unknown or
// already-revoked tokens still get 204 (no existence oracle).
func (s *server) logout(w http.ResponseWriter, r *http.Request) {
	var body refreshBody
	if !decodeStrict(w, r, &body, 8192, true) {
		return
	}
	// Cookie flow: tokens come from the ambient cookies, so CSRF
	// rules apply and the domain-wide cookies are cleared below
	// (logout here = logout on every subdomain). Explicit body/
	// Bearer credentials (legacy migration, API clients) skip
	// the token check but still clear any cookies present.
	cookieRefresh := ""
	if body.RefreshToken == "" && body.AccessToken == "" &&
		r.Header.Get("Authorization") == "" {
		if !s.csrfOKForSessionEndpoint(r) {
			writeError(w, http.StatusForbidden, "csrf_failed")
			return
		}
		cookieRefresh = cookieValue(r, refreshCookieName)
	}
	// Revoke by access-token family too (body field, Bearer
	// header, or cookie): after this the access token itself is
	// dead on the next request (requireAuth family check), not
	// at expiry.
	access := body.AccessToken
	if access == "" {
		access, _ = strings.CutPrefix(r.Header.Get("Authorization"), "Bearer ")
	}
	if access == "" {
		access = cookieValue(r, accessCookieName)
	}
	// Stale-tab guard (see refreshBody.UserID): the ambient
	// cookie may already belong to a newer login.
	if body.UserID != "" && access != "" {
		if claims, err := verifyAccessToken(s.cfg.JWTSecret, access); err == nil &&
			claims.Subject != body.UserID {
			w.WriteHeader(http.StatusNoContent)
			return
		}
	}
	if access != "" {
		if claims, err := verifyAccessToken(s.cfg.JWTSecret, access); err == nil &&
			claims.Family != "" {
			if _, err := s.pool.Exec(r.Context(),
				`UPDATE refresh_tokens
				    SET revoked_at = now(), revoked_reason = 'logout'
				  WHERE revoked_at IS NULL AND family_id::text = $1
				    AND user_id::text = $2`,
				claims.Family, claims.Subject); err != nil {
				s.serverError(w, err)
				return
			}
		}
	}
	refreshToken := body.RefreshToken
	if refreshToken == "" {
		refreshToken = cookieRefresh
	}
	// Stale-tab guard, refresh side: the access cookie may have
	// expired (claims unverifiable above) while the refresh
	// cookie already belongs to a newer login in another tab.
	// Never revoke that account's family for this stale logout,
	// and do not clear its cookies either.
	if body.UserID != "" && cookieRefresh != "" &&
		refreshToken == cookieRefresh {
		var ownerID string
		err := s.pool.QueryRow(r.Context(),
			`SELECT user_id::text FROM refresh_tokens
			  WHERE token_hash = $1`,
			hashRefreshToken(cookieRefresh)).Scan(&ownerID)
		if err == nil && ownerID != body.UserID {
			w.WriteHeader(http.StatusNoContent)
			return
		}
	}
	if refreshToken != "" {
		if _, err := s.pool.Exec(r.Context(),
			`UPDATE refresh_tokens
			    SET revoked_at = now(), revoked_reason = 'logout'
			  WHERE revoked_at IS NULL AND family_id = (
			        SELECT family_id FROM refresh_tokens
			         WHERE token_hash = $1)`,
			hashRefreshToken(refreshToken)); err != nil {
			s.serverError(w, err)
			return
		}
	}
	s.clearSessionCookies(w, r)
	w.WriteHeader(http.StatusNoContent)
}

func (s *server) me(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	// Derived roles + primary role + profile fields, identical
	// to the login/refresh payload (presentSelfUser).
	_ = s.presentSelfUser(r.Context(), &u)
	// email_verified drives the settings/banner resend UI; the
	// auth middleware does not load it, so fetch it here.
	var verifiedAt sql.NullTime
	if err := s.pool.QueryRow(r.Context(),
		`SELECT email_verified_at FROM users WHERE id = $1`, u.ID).
		Scan(&verifiedAt); err == nil {
		u.EmailVerified = boolPtr(verifiedAt.Valid)
	}
	if sum, _, err := s.achievementsFor(r.Context(), u.ID, true); err == nil {
		u.Achievements = &sum
	}
	// Echo the CSRF token so a reloaded tab (or studio.localhost,
	// where the cookie is not JS-readable) can hold it in memory
	// for double-submit. Only an allowlisted CORS origin can read
	// this response, so echoing the cookie value is safe. A
	// session whose csrf cookie was lost gets a fresh one.
	csrf := cookieValue(r, csrfCookieName)
	if csrf == "" {
		if fresh, _, err := newRefreshToken(); err == nil {
			csrf = fresh
			s.setSessionCookie(w, r, csrfCookieName, csrf, "/",
				int(refreshTTLForRole(u.Role).Seconds()), false)
			s.setSessionCookie(w, r, sessionHintCookie, "1", "/",
				int(refreshTTLForRole(u.Role).Seconds()), false)
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"user": u, "is_staff": u.IsStaff,
		"console_only": u.ConsoleOnly, "landing_path": u.LandingPath,
		"csrf_token": csrf,
	})
}
