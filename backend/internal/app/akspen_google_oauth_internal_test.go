package app

// Unit test Google OAuth AKSPEN: config dinamis panel
// (enkripsi secret slot google-secret, write-only, redirect/
// origin tetap), fallback env, username otomatis, guard Super
// User, start/config, dan verifikasi tokeninfo ke stub.
// Integrasi callback (buat member/tautkan/suspended) butuh
// PostgreSQL nyata (TEST_DATABASE_URL); tanpa itu skip.

import (
	"context"
	"database/sql"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"novelovia/backend/internal/config"
	"novelovia/backend/internal/migrate"
)

const (
	googleTestClientID = "1234567890-abcdef.apps.googleusercontent.com"
	googleTestSecret   = "test-google-secret-dummy"
)

func googleTestServer() *server {
	return &server{cfg: config.Config{
		ConfigEncryptionKey: "test-platform-encryption-key-32-chars",
		JWTSecret:           "test-jwt-secret-at-least-32-characters",
	}}
}

func TestGoogleConfigBuildPreserveEncryptAndResponse(t *testing.T) {
	s := googleTestServer()
	stored, err := s.buildGoogleConfigForStorage(googleOAuthConfigBody{
		ClientID: googleTestClientID, ClientSecret: googleTestSecret,
	}, googleOAuthStoredConfig{})
	if err != nil {
		t.Fatal(err)
	}
	if !strings.HasPrefix(stored.ClientSecret, aiStoredKeyPrefix) ||
		strings.Contains(stored.ClientSecret, googleTestSecret) {
		t.Fatalf("secret tidak terenkripsi: %q", stored.ClientSecret)
	}
	if got := s.decryptAIStoredKey(
		googleSecretSlot, stored.ClientSecret); got != googleTestSecret {
		t.Fatalf("dekripsi google-secret = %q", got)
	}
	// AAD slot lain tidak bisa membaca ciphertext Google.
	if got := s.decryptAIStoredKey(
		"r2-secret", stored.ClientSecret); got != "" {
		t.Fatalf("slot tertukar terbaca: %q", got)
	}

	cfg := s.effectiveGoogleConfigFromSaved(stored)
	if !cfg.enabled() || cfg.RedirectURL != googleRedirectURI ||
		cfg.Source != "panel" {
		t.Fatalf("config efektif salah: %+v", cfg)
	}
	resp := googleConfigAdminResponse(cfg)
	raw, _ := json.Marshal(resp)
	for _, leak := range []string{googleTestSecret, aiStoredKeyPrefix,
		`"client_secret":`} {
		if strings.Contains(string(raw), leak) {
			t.Fatalf("respons admin membocorkan %q: %s", leak, raw)
		}
	}
	if resp["client_id"] != googleTestClientID ||
		resp["client_secret_configured"] != true ||
		resp["enabled"] != true || resp["configured"] != true ||
		resp["redirect_uri"] !=
			"https://akspenrusa.my.id/api/v1/auth/google/callback" ||
		resp["authorized_origin"] != "https://akspenrusa.my.id" {
		t.Fatalf("respons admin salah: %s", raw)
	}

	// PUT berikutnya secret kosong = pertahankan ciphertext.
	stored2, err := s.buildGoogleConfigForStorage(googleOAuthConfigBody{
		ClientID: googleTestClientID,
	}, stored)
	if err != nil {
		t.Fatal(err)
	}
	if stored2.ClientSecret != stored.ClientSecret {
		t.Fatal("secret kosong tidak mempertahankan secret lama")
	}
	// Saklar mati dipertahankan bila enabled tidak dikirim.
	off := false
	storedOff, err := s.buildGoogleConfigForStorage(
		googleOAuthConfigBody{ClientID: googleTestClientID, Enabled: &off},
		stored)
	if err != nil {
		t.Fatal(err)
	}
	if s.effectiveGoogleConfigFromSaved(storedOff).enabled() {
		t.Fatal("enabled=false harus mematikan Google")
	}
	storedOff2, err := s.buildGoogleConfigForStorage(
		googleOAuthConfigBody{ClientID: googleTestClientID}, storedOff)
	if err != nil {
		t.Fatal(err)
	}
	if s.effectiveGoogleConfigFromSaved(storedOff2).enabled() {
		t.Fatal("enabled tidak dikirim harus mempertahankan mati")
	}
	// clear_secret menghapus secret, configured jatuh.
	stored3, err := s.buildGoogleConfigForStorage(googleOAuthConfigBody{
		ClientID: googleTestClientID, ClearSecret: true,
		ClientSecret: "diabaikan",
	}, stored)
	if err != nil {
		t.Fatal(err)
	}
	if stored3.ClientSecret != "" ||
		s.effectiveGoogleConfigFromSaved(stored3).configured() {
		t.Fatalf("clear_secret tidak menghapus: %+v", stored3)
	}
	// Client ID dikosongkan = dikosongkan (tampil di panel).
	stored4, err := s.buildGoogleConfigForStorage(
		googleOAuthConfigBody{}, stored)
	if err != nil {
		t.Fatal(err)
	}
	if stored4.ClientID != "" {
		t.Fatalf("client_id kosong harus mengosongkan: %+v", stored4)
	}
}

func TestGoogleConfigValidationRejects(t *testing.T) {
	s := googleTestServer()
	for name, body := range map[string]googleOAuthConfigBody{
		"redirect lain": {ClientID: googleTestClientID,
			RedirectURI: "https://jahat.example/callback"},
		"origin lain": {ClientID: googleTestClientID,
			AuthorizedOrigin: "https://jahat.example"},
		"client id spasi":  {ClientID: "abc def apps"},
		"client id pendek": {ClientID: "abc"},
		"secret enc prefix": {ClientID: googleTestClientID,
			ClientSecret: aiStoredKeyPrefix + "AAAA"},
		"secret spasi": {ClientID: googleTestClientID,
			ClientSecret: "ada spasi"},
	} {
		if _, err := s.buildGoogleConfigForStorage(
			body, googleOAuthStoredConfig{}); err == nil {
			t.Errorf("%s diterima", name)
		}
	}
	// Redirect/origin tetap yang dikirim balik dari GET sah.
	if _, err := s.buildGoogleConfigForStorage(googleOAuthConfigBody{
		ClientID: googleTestClientID, ClientSecret: googleTestSecret,
		RedirectURI:      googleRedirectURI,
		AuthorizedOrigin: googleAuthorizedOrigin,
	}, googleOAuthStoredConfig{}); err != nil {
		t.Fatalf("redirect/origin tetap ditolak: %v", err)
	}
}

func TestGoogleEnvFallbackAndPanelWins(t *testing.T) {
	s := googleTestServer()
	s.cfg.GoogleClientID = "env-client-id.apps.googleusercontent.com"
	s.cfg.GoogleClientSecret = "env-secret"
	s.cfg.GoogleRedirectURL = "https://lama.example/api/v1/auth/google/callback"
	// Pool nil = baris panel tidak ada -> env fallback, tetapi
	// redirect tetap AKSPEN, bukan GOOGLE_REDIRECT_URL lama.
	cfg := s.effectiveGoogleConfig(context.Background())
	if !cfg.enabled() || cfg.Source != "env" ||
		cfg.ClientID != s.cfg.GoogleClientID ||
		cfg.RedirectURL != googleRedirectURI {
		t.Fatalf("fallback env salah: %+v", cfg)
	}
	// Baris panel (termasuk kosong/mati) menang atas env.
	off := false
	panel := s.effectiveGoogleConfigFromSaved(googleOAuthStoredConfig{
		Enabled: &off, ClientID: googleTestClientID})
	if panel.enabled() || panel.Source != "panel" {
		t.Fatalf("panel mati harus menang: %+v", panel)
	}
	empty := s.effectiveGoogleConfigFromSaved(googleOAuthStoredConfig{})
	if empty.enabled() || empty.configured() {
		t.Fatalf("panel kosong harus mati: %+v", empty)
	}
	// Tanpa panel dan tanpa env: mati.
	bare := googleTestServer()
	if bare.effectiveGoogleConfig(context.Background()).enabled() {
		t.Fatal("tanpa konfigurasi harus mati")
	}
}

func TestGoogleFirstPutMigratesEnvSecretOnlyForSameClient(t *testing.T) {
	s := googleTestServer()
	s.cfg.GoogleClientID = googleTestClientID
	s.cfg.GoogleClientSecret = googleTestSecret
	// Client sama + secret kosong: secret env terbawa lalu
	// terenkripsi saat disimpan.
	saved := s.googleFirstPutSaved(googleOAuthConfigBody{
		ClientID: googleTestClientID})
	stored, err := s.buildGoogleConfigForStorage(
		googleOAuthConfigBody{ClientID: googleTestClientID}, saved)
	if err != nil {
		t.Fatal(err)
	}
	if !s.effectiveGoogleConfigFromSaved(stored).enabled() ||
		!strings.HasPrefix(stored.ClientSecret, aiStoredKeyPrefix) {
		t.Fatalf("migrasi env gagal: %+v", stored)
	}
	// Client beda: secret env tidak dipasangkan.
	saved = s.googleFirstPutSaved(googleOAuthConfigBody{
		ClientID: "lain-1234567890.apps.googleusercontent.com"})
	if saved.ClientSecret != "" {
		t.Fatal("secret env terbawa ke client lain")
	}
	// clear_secret: tidak terbawa.
	saved = s.googleFirstPutSaved(googleOAuthConfigBody{
		ClientID: googleTestClientID, ClearSecret: true})
	if saved.ClientSecret != "" {
		t.Fatal("clear_secret tetap membawa secret env")
	}
}

func TestGoogleUsernameGeneration(t *testing.T) {
	cases := []struct{ email, name, want string }{
		{"rizieq.maulana@gmail.com", "Rizieq Maulana", "rizieq_maulana"},
		{"Budi+promo@Gmail.com", "Budi", "budi_promo"},
		{"123abc@gmail.com", "Abc", "member_123abc"},
		{"a@gmail.com", "Siti Aminah", "siti_aminah"},
		{"ab@gmail.com", "X", "member"},
		{"admin@gmail.com", "Admin", "admin"},
		{"sangatpanjangsekaliusernameini123@gmail.com", "Panjang",
			"sangatpanjangsekaliusernameini"},
	}
	for _, c := range cases {
		if got := googleUsernameBase(c.email, c.name); got != c.want {
			t.Errorf("base(%q,%q) = %q, want %q",
				c.email, c.name, got, c.want)
		}
	}
	if got := googleUsernameCandidate("rizieq_maulana", 0); got != "rizieq_maulana" {
		t.Errorf("kandidat 0 = %q", got)
	}
	if got := googleUsernameCandidate("rizieq_maulana", 1); got != "rizieq_maulana2" {
		t.Errorf("kandidat 1 = %q", got)
	}
	// Reserved tidak pernah apa adanya.
	if got := googleUsernameCandidate("admin", 0); got != "admin2" ||
		!validUsername(got) {
		t.Errorf("kandidat reserved = %q", got)
	}
	// Basis 30 + sufiks tetap <= 30 dan sah.
	long := googleUsernameCandidate(
		"sangatpanjangsekaliusernameini", 9)
	if len(long) > 30 || !validUsername(long) {
		t.Errorf("kandidat panjang = %q", long)
	}
}

func TestGoogleAdminGuardSuperOnly(t *testing.T) {
	s := googleTestServer()
	for _, class := range []string{"admin", "member", ""} {
		req := httptest.NewRequest(http.MethodGet,
			"/api/v1/admin/akspen-google-config", nil)
		req = req.WithContext(context.WithValue(req.Context(),
			userCtxKey, user{Classification: class}))
		rec := httptest.NewRecorder()
		s.adminGetAkspenGoogleConfig(rec, req)
		if rec.Code != http.StatusForbidden {
			t.Errorf("GET class %q = %d, want 403", class, rec.Code)
		}
		req = httptest.NewRequest(http.MethodPut,
			"/api/v1/admin/akspen-google-config",
			strings.NewReader(`{"client_id":"x"}`))
		req = req.WithContext(context.WithValue(req.Context(),
			userCtxKey, user{Classification: class}))
		rec = httptest.NewRecorder()
		s.adminPutAkspenGoogleConfig(rec, req)
		if rec.Code != http.StatusForbidden {
			t.Errorf("PUT class %q = %d, want 403", class, rec.Code)
		}
	}
	// Super User GET (pool nil -> env fallback kosong) tampil
	// redirect/origin tetap, tanpa secret.
	req := httptest.NewRequest(http.MethodGet,
		"/api/v1/admin/akspen-google-config", nil)
	req = req.WithContext(context.WithValue(req.Context(),
		userCtxKey, user{Classification: "super_admin"}))
	rec := httptest.NewRecorder()
	s.adminGetAkspenGoogleConfig(rec, req)
	if rec.Code != http.StatusOK ||
		!strings.Contains(rec.Body.String(), googleRedirectURI) ||
		!strings.Contains(rec.Body.String(), googleAuthorizedOrigin) {
		t.Fatalf("GET super = %d %s", rec.Code, rec.Body.String())
	}
}

func TestGoogleConfigAndStartHandlers(t *testing.T) {
	s := googleTestServer()
	// Belum terkonfigurasi: config enabled=false, start 503.
	rec := httptest.NewRecorder()
	s.googleConfig(rec, httptest.NewRequest(
		http.MethodGet, "/api/v1/auth/google/config", nil))
	if rec.Code != http.StatusOK ||
		!strings.Contains(rec.Body.String(), `"enabled":false`) {
		t.Fatalf("config mati = %d %s", rec.Code, rec.Body.String())
	}
	rec = httptest.NewRecorder()
	s.googleStart(rec, httptest.NewRequest(
		http.MethodGet, "/api/v1/auth/google/start", nil))
	if rec.Code != http.StatusServiceUnavailable {
		t.Fatalf("start mati = %d", rec.Code)
	}

	// Env fallback hidup: start redirect ke Google dengan
	// redirect_uri tetap + state yang terverifikasi.
	s.cfg.GoogleClientID = googleTestClientID
	s.cfg.GoogleClientSecret = googleTestSecret
	rec = httptest.NewRecorder()
	s.googleConfig(rec, httptest.NewRequest(
		http.MethodGet, "/api/v1/auth/google/config", nil))
	if !strings.Contains(rec.Body.String(), `"enabled":true`) {
		t.Fatalf("config hidup = %s", rec.Body.String())
	}
	rec = httptest.NewRecorder()
	s.googleStart(rec, httptest.NewRequest(http.MethodGet,
		"/api/v1/auth/google/start?next=/novel", nil))
	if rec.Code != http.StatusFound {
		t.Fatalf("start hidup = %d %s", rec.Code, rec.Body.String())
	}
	loc, err := url.Parse(rec.Header().Get("Location"))
	if err != nil {
		t.Fatal(err)
	}
	q := loc.Query()
	if loc.Host != "accounts.google.com" ||
		q.Get("client_id") != googleTestClientID ||
		q.Get("redirect_uri") != googleRedirectURI ||
		q.Get("scope") != "openid email profile" {
		t.Fatalf("start redirect salah: %s", loc)
	}
	cfg := s.effectiveGoogleConfig(context.Background())
	state, ok := s.verifyGoogleState(cfg, q.Get("state"))
	if !ok || state.Next != "/novel" || state.AccountType != "reader" {
		t.Fatalf("state tidak terverifikasi: %+v ok=%v", state, ok)
	}
	// State dengan secret lain (config berganti) ditolak.
	other := cfg
	other.ClientSecret = "secret-lain"
	if _, ok := s.verifyGoogleState(other, q.Get("state")); ok {
		t.Fatal("state secret lain diterima")
	}
}

func TestExchangeGoogleCodeVerifiesClaims(t *testing.T) {
	var claims map[string]any
	stub := httptest.NewServer(http.HandlerFunc(
		func(w http.ResponseWriter, r *http.Request) {
			switch r.URL.Path {
			case "/token":
				if err := r.ParseForm(); err != nil ||
					r.Form.Get("client_secret") != googleTestSecret ||
					r.Form.Get("redirect_uri") != googleRedirectURI {
					t.Errorf("form token salah: %v", r.Form)
				}
				_, _ = w.Write([]byte(`{"id_token":"stub-token"}`))
			case "/tokeninfo":
				_ = json.NewEncoder(w).Encode(claims)
			default:
				http.NotFound(w, r)
			}
		}))
	defer stub.Close()
	s := googleTestServer()
	s.cfg.GoogleTokenBaseURL = stub.URL
	cfg := googleEffectiveConfig{
		ClientID: googleTestClientID, ClientSecret: googleTestSecret,
		RedirectURL: googleRedirectURI, Enabled: true,
	}
	claims = map[string]any{
		"iss": "https://accounts.google.com", "aud": googleTestClientID,
		"sub": "sub-123", "email": "Member@Gmail.com",
		"email_verified": "true", "name": "Member Baru",
		"exp": fmt.Sprint(time.Now().Add(time.Hour).Unix()),
	}
	id, err := s.exchangeGoogleCode(context.Background(), cfg, "code")
	if err != nil {
		t.Fatal(err)
	}
	if id.Sub != "sub-123" || id.Email != "member@gmail.com" ||
		id.Name != "Member Baru" {
		t.Fatalf("identitas salah: %+v", id)
	}
	// Email belum terverifikasi Google: ditolak.
	claims["email_verified"] = "false"
	if _, err := s.exchangeGoogleCode(
		context.Background(), cfg, "code"); err == nil {
		t.Fatal("email_verified=false diterima")
	}
	// Aud client lain: ditolak.
	claims["email_verified"] = true
	claims["aud"] = "client-lain.apps.googleusercontent.com"
	if _, err := s.exchangeGoogleCode(
		context.Background(), cfg, "code"); err == nil {
		t.Fatal("aud lain diterima")
	}
}

func TestAccountSuspendedNow(t *testing.T) {
	now := time.Now()
	if accountSuspendedNow(sql.NullTime{}, sql.NullTime{}) {
		t.Fatal("tidak suspended dianggap suspended")
	}
	if !accountSuspendedNow(
		sql.NullTime{Time: now, Valid: true}, sql.NullTime{}) {
		t.Fatal("suspended permanen tidak terdeteksi")
	}
	if accountSuspendedNow(
		sql.NullTime{Time: now.Add(-time.Hour), Valid: true},
		sql.NullTime{Time: now.Add(-time.Minute), Valid: true}) {
		t.Fatal("suspended lewat masa masih ditolak")
	}
	if !accountSuspendedNow(
		sql.NullTime{Time: now.Add(-time.Hour), Valid: true},
		sql.NullTime{Time: now.Add(time.Hour), Valid: true}) {
		t.Fatal("suspended berjalan tidak terdeteksi")
	}
}

// Integrasi callback: buat member otomatis, tautkan akun
// verified, tolak unverified + suspended, username unik.
func TestGoogleCallbackTxIntegration(t *testing.T) {
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("TEST_DATABASE_URL not set — skipping google callback test")
	}
	ctx := context.Background()
	boot, err := pgxpool.New(ctx, dsn)
	if err != nil {
		t.Fatalf("connect: %v", err)
	}
	if _, err := boot.Exec(ctx,
		`DROP SCHEMA IF EXISTS novelovia_google_test CASCADE;
		 CREATE SCHEMA novelovia_google_test`); err != nil {
		t.Fatalf("reset schema: %v", err)
	}
	boot.Close()
	parsed, err := url.Parse(dsn)
	if err != nil {
		t.Fatal(err)
	}
	q := parsed.Query()
	q.Set("search_path", "novelovia_google_test,public")
	parsed.RawQuery = q.Encode()
	pool, err := pgxpool.New(ctx, parsed.String())
	if err != nil {
		t.Fatal(err)
	}
	defer pool.Close()
	if _, err := migrate.Up(ctx, pool); err != nil {
		t.Fatalf("migrate: %v", err)
	}
	s := googleTestServer()
	s.pool = pool
	base := "https://akspenrusa.my.id"
	state := googleState{AccountType: "reader", Next: "/novel"}

	callback := func(id googleIdentity) string {
		t.Helper()
		redirect, retry, err := s.googleCallbackTx(ctx, id, state, base, 0)
		if err != nil || retry {
			t.Fatalf("callback %+v: retry=%v err=%v", id, retry, err)
		}
		return redirect
	}

	// 1. Identitas baru -> member reader/author otomatis,
	// username dari email, email verified, login code.
	redirect := callback(googleIdentity{
		Sub: "sub-baru", Email: "budi.santoso@gmail.com",
		Name: "Budi Santoso"})
	if !strings.HasPrefix(redirect, base+"/auth/google?code=") {
		t.Fatalf("redirect baru = %s", redirect)
	}
	var username, accountType, role string
	var verified bool
	if err := pool.QueryRow(ctx,
		`SELECT username::text, account_type, role,
		        email_verified_at IS NOT NULL
		   FROM users WHERE google_sub = 'sub-baru'`).
		Scan(&username, &accountType, &role, &verified); err != nil {
		t.Fatal(err)
	}
	if username != "budi_santoso" || accountType != "reader" ||
		role != "author" || !verified {
		t.Fatalf("member baru salah: %s %s %s verified=%v",
			username, accountType, role, verified)
	}
	// Login lagi sub sama -> login code lagi, bukan akun baru.
	_ = callback(googleIdentity{
		Sub: "sub-baru", Email: "budi.santoso@gmail.com",
		Name: "Budi Santoso"})
	var count int
	if err := pool.QueryRow(ctx,
		`SELECT count(*) FROM users WHERE email = $1`,
		"budi.santoso@gmail.com").Scan(&count); err != nil || count != 1 {
		t.Fatalf("akun dobel: count=%d err=%v", count, err)
	}
	// Username basis sama dari email lain -> sufiks unik.
	_ = callback(googleIdentity{
		Sub: "sub-baru-2", Email: "budi.santoso@yahoo.com",
		Name: "Budi Lain"})
	if err := pool.QueryRow(ctx,
		`SELECT username::text FROM users WHERE google_sub = 'sub-baru-2'`).
		Scan(&username); err != nil || username != "budi_santoso2" {
		t.Fatalf("username unik = %q err=%v", username, err)
	}

	// 2. Akun lama email sama + verified -> ditautkan.
	if _, err := pool.Exec(ctx,
		`INSERT INTO users (display_name, full_name, account_type,
		    username, email, password_hash, role, email_verified_at)
		 VALUES ('Siti','Siti Aminah','reader','siti_aminah',
		    'siti@gmail.com','hash','author',now())`); err != nil {
		t.Fatal(err)
	}
	redirect = callback(googleIdentity{
		Sub: "sub-siti", Email: "siti@gmail.com", Name: "Siti Aminah"})
	if !strings.HasPrefix(redirect, base+"/auth/google?code=") {
		t.Fatalf("redirect tautkan = %s", redirect)
	}
	var linkedSub sql.NullString
	if err := pool.QueryRow(ctx,
		`SELECT google_sub FROM users WHERE email = 'siti@gmail.com'`).
		Scan(&linkedSub); err != nil || linkedSub.String != "sub-siti" {
		t.Fatalf("tautan tidak tersimpan: %+v err=%v", linkedSub, err)
	}

	// 3. Akun lama belum verified -> email_exists, tidak tertaut.
	if _, err := pool.Exec(ctx,
		`INSERT INTO users (display_name, full_name, account_type,
		    username, email, password_hash, role)
		 VALUES ('Rina','Rina Dewi','reader','rina_dewi',
		    'rina@gmail.com','hash','author')`); err != nil {
		t.Fatal(err)
	}
	redirect = callback(googleIdentity{
		Sub: "sub-rina", Email: "rina@gmail.com", Name: "Rina Dewi"})
	if redirect != base+"/login?google_error=email_exists" {
		t.Fatalf("redirect unverified = %s", redirect)
	}
	if err := pool.QueryRow(ctx,
		`SELECT google_sub FROM users WHERE email = 'rina@gmail.com'`).
		Scan(&linkedSub); err != nil || linkedSub.Valid {
		t.Fatalf("unverified ikut tertaut: %+v err=%v", linkedSub, err)
	}

	// 4. Suspended: jalur sub tertaut maupun tautkan baru.
	if _, err := pool.Exec(ctx,
		`UPDATE users SET suspended_at = now()
		  WHERE email = 'siti@gmail.com'`); err != nil {
		t.Fatal(err)
	}
	redirect = callback(googleIdentity{
		Sub: "sub-siti", Email: "siti@gmail.com", Name: "Siti Aminah"})
	if redirect != base+"/login?google_error=account_suspended" {
		t.Fatalf("redirect suspended tertaut = %s", redirect)
	}
	if _, err := pool.Exec(ctx,
		`INSERT INTO users (display_name, full_name, account_type,
		    username, email, password_hash, role, email_verified_at,
		    suspended_at)
		 VALUES ('Dodi','Dodi Pratama','reader','dodi_pratama',
		    'dodi@gmail.com','hash','author',now(),now())`); err != nil {
		t.Fatal(err)
	}
	redirect = callback(googleIdentity{
		Sub: "sub-dodi", Email: "dodi@gmail.com", Name: "Dodi Pratama"})
	if redirect != base+"/login?google_error=account_suspended" {
		t.Fatalf("redirect suspended tautkan = %s", redirect)
	}
	if err := pool.QueryRow(ctx,
		`SELECT google_sub FROM users WHERE email = 'dodi@gmail.com'`).
		Scan(&linkedSub); err != nil || linkedSub.Valid {
		t.Fatalf("suspended ikut tertaut: %+v err=%v", linkedSub, err)
	}
}
