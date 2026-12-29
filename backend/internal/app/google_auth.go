package app

// Google OAuth authorization-code flow (000059), diaktifkan
// AKSPEN dengan konfigurasi dinamis panel Super User
// (akspen_google_oauth.go; env lama jadi fallback).
//
//   GET  /auth/google/config    {enabled}
//   GET  /auth/google/start     302 to Google (signed state)
//   GET  /auth/google/callback  code -> token -> tokeninfo verify
//   POST /auth/google/exchange  one-time login code -> session
//
// googlePendingInfo/googleComplete (pendaftaran dua langkah
// Novelovia) sengaja TIDAK didaftarkan sebagai route AKSPEN:
// akun Google baru langsung dibuat member (reader/author,
// createAccountTx) di callback dengan username unik otomatis
// dari email/nama, lalu menerima login code yang sama seperti
// akun lama. Handler-nya tetap ada supaya tidak ada kode mati
// yang setengah terhubung; menghidupkannya = daftarkan route.
//
// Security shape:
//   - state is HMAC-signed (account_type, next, referral, expiry,
//     nonce); next is restricted to internal paths, so the flow
//     can never become an open redirect.
//   - the id_token is verified through Google's tokeninfo
//     endpoint (aud = our client id, iss = Google, exp, and
//     email_verified must be true) — no unverified claims.
//   - akun lama ber-email sama hanya ditautkan (google_sub
//     diisi) bila email Google terverifikasi (ditegakkan di
//     atas) DAN akun lama itu sendiri sudah email-verified.
//     Akun lama belum verified tidak pernah auto-link:
//     callback redirect /login?google_error=email_exists dan
//     orangnya masuk pakai kata sandi (auto-link pada email
//     yang belum terbukti miliknya = vektor ambil alih akun).
//     Akun tertaut sub Google lain / terhapus juga email_exists.
//   - akun suspended ditolak (account_suspended) di callback
//     maupun exchange, termasuk jalur tautkan.
//   - sessions are never put in a redirect URL: every success
//     gets a 2-minute single-use code (hashed at rest) that
//     the frontend exchanges over POST.
//
// Belum terkonfigurasi (panel + env sama-sama kosong / saklar
// panel mati): config reports enabled=false and start answers
// 503 google_not_configured.

import (
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"database/sql"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/jackc/pgx/v5"
)

const (
	googleStateTTL   = 10 * time.Minute
	googlePendingTTL = 15 * time.Minute
	googleCodeTTL    = 2 * time.Minute

	defaultGoogleAuthBaseURL  = "https://accounts.google.com"
	defaultGoogleTokenBaseURL = "https://oauth2.googleapis.com"
)

// googleHTTPClient bounds every Google call; a hung token
// endpoint must not hang the callback (request timeout is 15s).
var googleHTTPClient = &http.Client{Timeout: 10 * time.Second}

func (s *server) googleAuthBaseURL() string {
	if v := strings.TrimSuffix(s.cfg.GoogleAuthBaseURL, "/"); v != "" {
		return v
	}
	return defaultGoogleAuthBaseURL
}

func (s *server) googleTokenBaseURL() string {
	if v := strings.TrimSuffix(s.cfg.GoogleTokenBaseURL, "/"); v != "" {
		return v
	}
	return defaultGoogleTokenBaseURL
}

// frontendBaseURL is the configured fallback; per-request and
// per-state origins win (see frontend_origin.go).
func (s *server) frontendBaseURL() string {
	return s.configuredFrontendBase()
}

// sanitizeNextPath keeps only internal absolute paths. Anything
// else (scheme, protocol-relative //host, backslashes, control
// chars, overlong) collapses to "/".
func sanitizeNextPath(raw string) string {
	next := strings.TrimSpace(raw)
	if next == "" || len(next) > 512 ||
		!strings.HasPrefix(next, "/") ||
		strings.HasPrefix(next, "//") ||
		strings.Contains(next, "\\") {
		return "/"
	}
	for _, r := range next {
		if r < 0x20 || r == 0x7f {
			return "/"
		}
	}
	if u, err := url.Parse(next); err != nil || u.Host != "" || u.Scheme != "" {
		return "/"
	}
	return next
}

// --- Signed state -----------------------------------------------------------

type googleState struct {
	AccountType  string `json:"a"`
	Next         string `json:"n"`
	ReferralCode string `json:"r,omitempty"`
	Origin       string `json:"o,omitempty"`
	ExpiresAt    int64  `json:"exp"`
	Nonce        string `json:"nonce"`
}

func (s *server) googleStateKey(clientSecret string) []byte {
	sum := sha256.Sum256([]byte("novelovia-google-state|" +
		s.cfg.JWTSecret + "|" + clientSecret))
	return sum[:]
}

func (s *server) signGoogleState(
	cfg googleEffectiveConfig, st googleState) (string, error) {
	payload, err := json.Marshal(st)
	if err != nil {
		return "", err
	}
	body := b64url(payload)
	mac := hmac.New(sha256.New, s.googleStateKey(cfg.ClientSecret))
	mac.Write([]byte(body))
	return body + "." + b64url(mac.Sum(nil)), nil
}

func (s *server) verifyGoogleState(
	cfg googleEffectiveConfig, raw string) (googleState, bool) {
	body, sig, ok := strings.Cut(raw, ".")
	if !ok || body == "" || sig == "" {
		return googleState{}, false
	}
	mac := hmac.New(sha256.New, s.googleStateKey(cfg.ClientSecret))
	mac.Write([]byte(body))
	got, err := base64.RawURLEncoding.DecodeString(sig)
	if err != nil || !hmac.Equal(got, mac.Sum(nil)) {
		return googleState{}, false
	}
	payload, err := base64.RawURLEncoding.DecodeString(body)
	if err != nil {
		return googleState{}, false
	}
	var st googleState
	if err := json.Unmarshal(payload, &st); err != nil {
		return googleState{}, false
	}
	if st.ExpiresAt <= time.Now().Unix() ||
		(st.AccountType != "reader" && st.AccountType != "creator") {
		return googleState{}, false
	}
	st.Next = sanitizeNextPath(st.Next)
	return st, true
}

// --- Config / start ---------------------------------------------------------

func (s *server) googleConfig(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, http.StatusOK, map[string]any{
		"enabled": s.effectiveGoogleConfig(r.Context()).enabled(),
	})
}

// googleStart: GET /auth/google/start?account_type=&next=&ref=
// account_type defaults to reader (a plain "sign in with Google"
// button); the register page passes the chosen type explicitly.
func (s *server) googleStart(w http.ResponseWriter, r *http.Request) {
	cfg := s.effectiveGoogleConfig(r.Context())
	if !cfg.enabled() {
		writeError(w, http.StatusServiceUnavailable, "google_not_configured")
		return
	}
	q := r.URL.Query()
	accountType := strings.ToLower(strings.TrimSpace(q.Get("account_type")))
	if accountType == "" {
		accountType = "reader"
	}
	if accountType != "reader" && accountType != "creator" {
		writeError(w, http.StatusBadRequest, "invalid_account_type")
		return
	}
	referral := ""
	if raw := q.Get("ref"); raw != "" {
		if code, ok := normalizeReferralCode(raw); ok {
			referral = code
		}
	}
	nonce, _, err := newRefreshToken()
	if err != nil {
		s.serverError(w, err)
		return
	}
	state, err := s.signGoogleState(cfg, googleState{
		AccountType:  accountType,
		Next:         sanitizeNextPath(q.Get("next")),
		ReferralCode: referral,
		Origin:       s.frontendOriginForRequest(r),
		ExpiresAt:    time.Now().Add(googleStateTTL).Unix(),
		Nonce:        nonce,
	})
	if err != nil {
		s.serverError(w, err)
		return
	}
	params := url.Values{
		"client_id":     {cfg.ClientID},
		"redirect_uri":  {cfg.RedirectURL},
		"response_type": {"code"},
		"scope":         {"openid email profile"},
		"state":         {state},
		"access_type":   {"online"},
		"prompt":        {"select_account"},
	}
	http.Redirect(w, r,
		s.googleAuthBaseURL()+"/o/oauth2/v2/auth?"+params.Encode(),
		http.StatusFound)
}

// --- Callback ---------------------------------------------------------------

type googleIdentity struct {
	Sub   string
	Email string
	Name  string
}

// exchangeGoogleCode swaps the authorization code for an id_token
// and verifies it via tokeninfo. Any failure is one opaque error:
// the callback never reveals which check failed.
func (s *server) exchangeGoogleCode(ctx context.Context,
	cfg googleEffectiveConfig, code string) (googleIdentity, error) {
	form := url.Values{
		"code":          {code},
		"client_id":     {cfg.ClientID},
		"client_secret": {cfg.ClientSecret},
		"redirect_uri":  {cfg.RedirectURL},
		"grant_type":    {"authorization_code"},
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost,
		s.googleTokenBaseURL()+"/token", strings.NewReader(form.Encode()))
	if err != nil {
		return googleIdentity{}, err
	}
	req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	resp, err := googleHTTPClient.Do(req)
	if err != nil {
		return googleIdentity{}, err
	}
	defer resp.Body.Close()
	body, err := io.ReadAll(io.LimitReader(resp.Body, 64<<10))
	if err != nil {
		return googleIdentity{}, err
	}
	if resp.StatusCode != http.StatusOK {
		return googleIdentity{}, fmt.Errorf("google token endpoint: %d",
			resp.StatusCode)
	}
	var tokenResp struct {
		IDToken string `json:"id_token"`
	}
	if err := json.Unmarshal(body, &tokenResp); err != nil ||
		tokenResp.IDToken == "" {
		return googleIdentity{}, errors.New("google token response: no id_token")
	}

	infoURL := s.googleTokenBaseURL() + "/tokeninfo?id_token=" +
		url.QueryEscape(tokenResp.IDToken)
	req, err = http.NewRequestWithContext(ctx, http.MethodGet, infoURL, nil)
	if err != nil {
		return googleIdentity{}, err
	}
	resp, err = googleHTTPClient.Do(req)
	if err != nil {
		return googleIdentity{}, err
	}
	defer resp.Body.Close()
	body, err = io.ReadAll(io.LimitReader(resp.Body, 64<<10))
	if err != nil {
		return googleIdentity{}, err
	}
	if resp.StatusCode != http.StatusOK {
		return googleIdentity{}, fmt.Errorf("google tokeninfo: %d",
			resp.StatusCode)
	}
	var info struct {
		Iss           string          `json:"iss"`
		Aud           string          `json:"aud"`
		Sub           string          `json:"sub"`
		Email         string          `json:"email"`
		EmailVerified json.RawMessage `json:"email_verified"`
		Name          string          `json:"name"`
		Exp           json.RawMessage `json:"exp"`
	}
	if err := json.Unmarshal(body, &info); err != nil {
		return googleIdentity{}, err
	}
	verified := string(info.EmailVerified) == "true" ||
		string(info.EmailVerified) == `"true"`
	exp := int64(0)
	if n, err := strconv.ParseInt(strings.Trim(string(info.Exp), `"`),
		10, 64); err == nil {
		exp = n
	}
	email := strings.ToLower(strings.TrimSpace(info.Email))
	if info.Aud != cfg.ClientID ||
		(info.Iss != "accounts.google.com" &&
			info.Iss != "https://accounts.google.com") ||
		exp <= time.Now().Unix() || !verified ||
		info.Sub == "" || len(info.Sub) > 255 ||
		len(email) > 254 || !emailRe.MatchString(email) {
		return googleIdentity{}, errors.New("google id_token claims rejected")
	}
	name := normalizePersonName(info.Name)
	if utf8.RuneCountInString(name) > 80 {
		name = string([]rune(name)[:80])
	}
	if name == "" {
		name, _, _ = strings.Cut(email, "@")
	}
	return googleIdentity{Sub: info.Sub, Email: email, Name: name}, nil
}

func (s *server) googleRedirectError(w http.ResponseWriter,
	r *http.Request, code string) {
	s.googleRedirectErrorBase(w, r, s.frontendOriginForRequest(r), code)
}

func (s *server) googleRedirectErrorBase(w http.ResponseWriter,
	r *http.Request, base, code string) {
	http.Redirect(w, r,
		base+"/login?google_error="+url.QueryEscape(code),
		http.StatusFound)
}

// accountSuspendedNow: suspended_at terisi dan masa
// suspended_until (bila ada) belum lewat.
func accountSuspendedNow(suspendedAt, suspendedUntil sql.NullTime) bool {
	return suspendedAt.Valid &&
		!(suspendedUntil.Valid && time.Now().After(suspendedUntil.Time))
}

// googleCallback: GET /auth/google/callback?code=&state=
// Browser flow: every outcome is a redirect to the frontend.
func (s *server) googleCallback(w http.ResponseWriter, r *http.Request) {
	cfg := s.effectiveGoogleConfig(r.Context())
	if !cfg.enabled() {
		writeError(w, http.StatusServiceUnavailable, "google_not_configured")
		return
	}
	q := r.URL.Query()
	if q.Get("error") != "" {
		s.googleRedirectError(w, r, "access_denied")
		return
	}
	state, ok := s.verifyGoogleState(cfg, q.Get("state"))
	if !ok || q.Get("code") == "" {
		s.googleRedirectError(w, r, "invalid_state")
		return
	}
	base := s.frontendOriginForRequest(r)
	if s.validFrontendOrigin(state.Origin) {
		base = state.Origin
	}
	ctx := r.Context()
	identity, err := s.exchangeGoogleCode(ctx, cfg, q.Get("code"))
	if err != nil {
		s.googleRedirectErrorBase(w, r, base, "exchange_failed")
		return
	}
	// Username otomatis bisa kalah balapan unik dengan
	// pendaftaran bersamaan: coba lagi transaksi utuh dengan
	// kandidat berikutnya, jangan gagalkan loginnya.
	for attempt := 0; attempt < 5; attempt++ {
		redirect, retry, err := s.googleCallbackTx(
			ctx, identity, state, base, attempt)
		if err != nil {
			s.serverError(w, err)
			return
		}
		if retry {
			continue
		}
		http.Redirect(w, r, redirect, http.StatusFound)
		return
	}
	s.googleRedirectErrorBase(w, r, base, "exchange_failed")
}

// googleCallbackTx satu percobaan transaksi callback: akun
// tertaut sub -> login code; email sama + aman -> tautkan
// lalu login code; identitas baru -> buat member otomatis
// lalu login code. retry=true hanya untuk username_taken
// hasil balapan (transaksi sudah rollback).
func (s *server) googleCallbackTx(ctx context.Context,
	identity googleIdentity, state googleState, base string,
	attempt int) (string, bool, error) {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return "", false, err
	}
	defer func() { _ = tx.Rollback(ctx) }()
	// Opportunistic cleanup so the token tables never grow stale
	// rows unboundedly.
	_, _ = tx.Exec(ctx,
		`DELETE FROM google_pending_registrations WHERE expires_at <= now()`)
	_, _ = tx.Exec(ctx,
		`DELETE FROM google_login_codes WHERE expires_at <= now()`)

	loginRedirect := func(userID string) (string, bool, error) {
		raw, hash, err := newRefreshToken()
		if err != nil {
			return "", false, err
		}
		if _, err := tx.Exec(ctx,
			`INSERT INTO google_login_codes (code_hash, user_id, next_path, expires_at)
			 VALUES ($1, $2, $3, $4)`,
			hash, userID, state.Next,
			time.Now().Add(googleCodeTTL)); err != nil {
			return "", false, err
		}
		if err := tx.Commit(ctx); err != nil {
			return "", false, err
		}
		return base + "/auth/google?code=" + url.QueryEscape(raw) +
			"&next=" + url.QueryEscape(state.Next), false, nil
	}
	errorRedirect := func(code string) (string, bool, error) {
		return base + "/login?google_error=" + url.QueryEscape(code),
			false, nil
	}

	var existingID string
	var suspendedAt, suspendedUntil, deletedAt sql.NullTime
	err = tx.QueryRow(ctx,
		`SELECT id::text, suspended_at, suspended_until, deleted_at
		   FROM users WHERE google_sub = $1`, identity.Sub).
		Scan(&existingID, &suspendedAt, &suspendedUntil, &deletedAt)
	if err == nil {
		// Known Google identity: one-time login code.
		if deletedAt.Valid {
			return errorRedirect("email_exists")
		}
		if accountSuspendedNow(suspendedAt, suspendedUntil) {
			return errorRedirect("account_suspended")
		}
		return loginRedirect(existingID)
	}
	if !errors.Is(err, pgx.ErrNoRows) {
		return "", false, err
	}

	// Unknown Google identity. Akun lama ber-email sama hanya
	// ditautkan bila aman: email Google terverifikasi (sudah
	// ditegakkan exchangeGoogleCode) DAN akun lama sudah
	// email-verified, belum tertaut sub lain, tidak terhapus,
	// tidak suspended. Selain itu email_exists, tidak pernah
	// auto-link diam-diam. FOR UPDATE mengunci barisnya
	// supaya dua callback bersamaan tidak saling menimpa.
	var emailID, accountEmail string
	var emailGoogleSub sql.NullString
	var emailVerifiedAt sql.NullTime
	err = tx.QueryRow(ctx,
		`SELECT id::text, email::text, google_sub,
		        email_verified_at, suspended_at, suspended_until,
		        deleted_at
		   FROM users WHERE email = $1 OR pending_email = $1
		   FOR UPDATE`, identity.Email).
		Scan(&emailID, &accountEmail, &emailGoogleSub,
			&emailVerifiedAt, &suspendedAt, &suspendedUntil, &deletedAt)
	if err == nil {
		// Cocok hanya di pending_email (ganti email belum
		// terkonfirmasi) bukan bukti kepemilikan: jangan tautkan.
		if deletedAt.Valid || emailGoogleSub.Valid ||
			!emailVerifiedAt.Valid ||
			!strings.EqualFold(accountEmail, identity.Email) {
			return errorRedirect("email_exists")
		}
		if accountSuspendedNow(suspendedAt, suspendedUntil) {
			return errorRedirect("account_suspended")
		}
		tag, err := tx.Exec(ctx,
			`UPDATE users SET google_sub = $1
			  WHERE id = $2 AND google_sub IS NULL`,
			identity.Sub, emailID)
		if err != nil {
			return "", false, err
		}
		if tag.RowsAffected() != 1 {
			return errorRedirect("email_exists")
		}
		return loginRedirect(emailID)
	}
	if !errors.Is(err, pgx.ErrNoRows) {
		return "", false, err
	}

	// Identitas benar-benar baru: buat member otomatis
	// (reader/author lewat createAccountTx), email sudah
	// terverifikasi Google, username unik dari email/nama.
	username, err := s.uniqueGoogleUsername(
		ctx, tx, identity, attempt)
	if err != nil {
		return "", false, err
	}
	referral := state.ReferralCode
	if referral != "" {
		// Kode referral basi/salah tidak boleh menggagalkan
		// pembuatan akun: buang diam-diam (applyReferralTx
		// menolak kode tak dikenal).
		var known bool
		if err := tx.QueryRow(ctx,
			`SELECT EXISTS (SELECT 1 FROM users
			  WHERE referral_code = $1 AND deleted_at IS NULL
			    AND suspended_at IS NULL
			    AND role NOT IN ('admin', 'super_admin'))`,
			referral).Scan(&known); err != nil {
			return "", false, err
		}
		if !known {
			referral = ""
		}
	}
	sub := identity.Sub
	u, code, err := s.createAccountTx(ctx, tx, newAccountParams{
		AccountType:       "reader",
		FullName:          identity.Name,
		Username:          username,
		Email:             identity.Email,
		GoogleSub:         &sub,
		EmailVerified:     true,
		PreferredLanguage: "id",
		ReferralCode:      referral,
	})
	if err != nil {
		return "", false, err
	}
	switch code {
	case "":
		return loginRedirect(u.ID)
	case "username_taken":
		return "", true, nil
	default:
		// email_taken / google_account_exists hasil balapan:
		// akunnya sudah ada, masuk lewat jalur biasa.
		return errorRedirect("email_exists")
	}
}

// uniqueGoogleUsername memilih kandidat username pertama yang
// belum dipakai, mulai dari offset attempt (percobaan ulang
// sesudah balapan unik tidak memilih kandidat yang sama).
func (s *server) uniqueGoogleUsername(ctx context.Context,
	tx pgx.Tx, identity googleIdentity, attempt int) (string, error) {
	base := googleUsernameBase(identity.Email, identity.Name)
	for i := attempt; i < attempt+100; i++ {
		candidate := googleUsernameCandidate(base, i)
		if !validUsername(candidate) {
			continue
		}
		var taken bool
		if err := tx.QueryRow(ctx,
			`SELECT EXISTS (SELECT 1 FROM users WHERE username = $1)`,
			candidate).Scan(&taken); err != nil {
			return "", err
		}
		if !taken {
			return candidate, nil
		}
	}
	// 100 kandidat berurutan penuh (praktis mustahil): sufiks
	// acak dari token yang sama dengan login code.
	raw, _, err := newRefreshToken()
	if err != nil {
		return "", err
	}
	suffix := strings.ToLower(raw)
	if len(suffix) > 8 {
		suffix = suffix[:8]
	}
	trimmed := base
	if len(trimmed)+len(suffix)+1 > 30 {
		trimmed = strings.TrimRight(trimmed[:30-len(suffix)-1], "_")
	}
	return trimmed + "_" + suffix, nil
}

// --- Pending / complete / exchange ------------------------------------------

type googlePending struct {
	GoogleSub    string
	Email        string
	FullName     string
	AccountType  string
	ReferralCode string
	NextPath     string
	ExpiresAt    time.Time
}

// googlePendingInfo: GET /auth/google/pending?token= — what the
// register form prefills (name/email locked, type preselected).
func (s *server) googlePendingInfo(w http.ResponseWriter, r *http.Request) {
	token := strings.TrimSpace(r.URL.Query().Get("token"))
	if token == "" || len(token) > 200 {
		writeError(w, http.StatusBadRequest, "invalid_google_token")
		return
	}
	var p googlePending
	err := s.pool.QueryRow(r.Context(),
		`SELECT google_sub, email::text, full_name, account_type,
		        referral_code, next_path, expires_at
		   FROM google_pending_registrations WHERE token_hash = $1`,
		hashRefreshToken(token)).
		Scan(&p.GoogleSub, &p.Email, &p.FullName, &p.AccountType,
			&p.ReferralCode, &p.NextPath, &p.ExpiresAt)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusBadRequest, "invalid_google_token")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	if time.Now().After(p.ExpiresAt) {
		writeError(w, http.StatusGone, "google_token_expired")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"full_name":     p.FullName,
		"email":         p.Email,
		"account_type":  p.AccountType,
		"referral_code": p.ReferralCode,
		"next":          p.NextPath,
	})
}

type googleCompleteBody struct {
	Token             string       `json:"token"`
	Username          string       `json:"username"`
	PreferredLanguage string       `json:"preferred_language"`
	ReferralCode      string       `json:"referral_code"`
	Payment           *paymentBody `json:"payment"`
}

// googleComplete: POST /auth/google/complete — creates the
// account (password NULL, email verified by Google) under the
// same username/payment rules as password registration.
func (s *server) googleComplete(w http.ResponseWriter, r *http.Request) {
	if !s.effectiveGoogleConfig(r.Context()).enabled() {
		writeError(w, http.StatusServiceUnavailable, "google_not_configured")
		return
	}
	var body googleCompleteBody
	if !decodeStrict(w, r, &body, 8192, false) {
		return
	}
	if body.PreferredLanguage == "" {
		body.PreferredLanguage = "id"
	}
	username := normalizeUsername(body.Username)
	switch {
	case strings.TrimSpace(body.Token) == "" || len(body.Token) > 200:
		writeError(w, http.StatusBadRequest, "invalid_google_token")
		return
	case !validUsername(username):
		writeError(w, http.StatusBadRequest, "invalid_username")
		return
	case body.PreferredLanguage != "id" && body.PreferredLanguage != "en":
		writeError(w, http.StatusBadRequest, "invalid_language")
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
	ctx := r.Context()
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer func() { _ = tx.Rollback(ctx) }()
	var p googlePending
	err = tx.QueryRow(ctx,
		`SELECT google_sub, email::text, full_name, account_type,
		        referral_code, next_path, expires_at
		   FROM google_pending_registrations WHERE token_hash = $1
		   FOR UPDATE`, hashRefreshToken(strings.TrimSpace(body.Token))).
		Scan(&p.GoogleSub, &p.Email, &p.FullName, &p.AccountType,
			&p.ReferralCode, &p.NextPath, &p.ExpiresAt)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusBadRequest, "invalid_google_token")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	if time.Now().After(p.ExpiresAt) {
		writeError(w, http.StatusGone, "google_token_expired")
		return
	}
	if referralCode == "" {
		referralCode = p.ReferralCode
	}
	u, code, err := s.createAccountTx(ctx, tx, newAccountParams{
		AccountType:       p.AccountType,
		FullName:          p.FullName,
		Username:          username,
		Email:             p.Email,
		GoogleSub:         &p.GoogleSub,
		EmailVerified:     true,
		PreferredLanguage: body.PreferredLanguage,
		ReferralCode:      referralCode,
		Payment:           body.Payment,
	})
	if err != nil {
		s.serverError(w, err)
		return
	}
	if code != "" {
		writeError(w, registrationErrorStatus(code), code)
		return
	}
	if _, err := tx.Exec(ctx,
		`DELETE FROM google_pending_registrations WHERE token_hash = $1`,
		hashRefreshToken(strings.TrimSpace(body.Token))); err != nil {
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
	_ = s.presentSelfUser(ctx, &resp.User)
	resp.EmailVerified = true
	resp.User.EmailVerified = boolPtr(true)
	resp.NextPath = p.NextPath
	go s.recordAuthDeviceEvent(r, u.ID, "google")
	s.writeAuthResponse(w, r, http.StatusCreated, resp)
}

type googleExchangeBody struct {
	Code string `json:"code"`
}

// googleExchange: POST /auth/google/exchange — swaps the
// one-time callback code for a session. Single use: the row is
// marked used in the same transaction that issues tokens.
func (s *server) googleExchange(w http.ResponseWriter, r *http.Request) {
	if !s.effectiveGoogleConfig(r.Context()).enabled() {
		writeError(w, http.StatusServiceUnavailable, "google_not_configured")
		return
	}
	var body googleExchangeBody
	if !decodeStrict(w, r, &body, 4096, false) {
		return
	}
	code := strings.TrimSpace(body.Code)
	if code == "" || len(code) > 200 {
		writeError(w, http.StatusBadRequest, "invalid_google_code")
		return
	}
	ctx := r.Context()
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer func() { _ = tx.Rollback(ctx) }()
	var userID, nextPath string
	var expiresAt time.Time
	var usedAt sql.NullTime
	err = tx.QueryRow(ctx,
		`SELECT user_id::text, next_path, expires_at, used_at
		   FROM google_login_codes WHERE code_hash = $1 FOR UPDATE`,
		hashRefreshToken(code)).
		Scan(&userID, &nextPath, &expiresAt, &usedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusBadRequest, "invalid_google_code")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	if usedAt.Valid || time.Now().After(expiresAt) {
		writeError(w, http.StatusBadRequest, "invalid_google_code")
		return
	}
	var u user
	var verifiedAt, suspendedAt, suspendedUntil sql.NullTime
	err = tx.QueryRow(ctx,
		`SELECT id::text, display_name, full_name, account_type, username::text,
		        email::text, role, preferred_language, show_adult_content,
		        email_verified_at, suspended_at, suspended_until
		   FROM users WHERE id = $1 AND deleted_at IS NULL`, userID).
		Scan(&u.ID, &u.DisplayName, &u.FullName, &u.AccountType, &u.Username,
			&u.Email, &u.Role, &u.PreferredLanguage, &u.ShowAdultContent,
			&verifiedAt, &suspendedAt, &suspendedUntil)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusBadRequest, "invalid_google_code")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	if suspendedAt.Valid &&
		!(suspendedUntil.Valid && time.Now().After(suspendedUntil.Time)) {
		writeError(w, http.StatusForbidden, "account_suspended")
		return
	}
	if _, err := tx.Exec(ctx,
		`UPDATE google_login_codes SET used_at = now() WHERE code_hash = $1`,
		hashRefreshToken(code)); err != nil {
		s.serverError(w, err)
		return
	}
	familyID, err := newFamilyID()
	if err != nil {
		s.serverError(w, err)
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
	_ = s.presentSelfUser(ctx, &resp.User)
	resp.EmailVerified = verifiedAt.Valid
	resp.User.EmailVerified = boolPtr(verifiedAt.Valid)
	resp.NextPath = sanitizeNextPath(nextPath)
	go s.recordAuthDeviceEvent(r, u.ID, "google")
	s.writeAuthResponse(w, r, http.StatusOK, resp)
}
