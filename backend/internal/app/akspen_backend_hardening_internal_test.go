package app

// Test batch hardening backend AKSPEN (Area A): rantai provider
// AI (slot key kosong dilewati, anggaran total dibagi), link
// pengumuman publik tersamar, redirect www, gerbang ganti
// password, dan fallback alamat publik di luar dev.

import (
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"novelovia/backend/internal/config"
)

func TestAIProviderChainSkipsEmptyKeys(t *testing.T) {
	cfg := akspenAIConfig{
		Provider: "gemini", Model: "m1", APIKey: "  ",
		FallbackProvider: "openai", FallbackModel: "m2",
		FallbackAPIKey:    " key2 ",
		Fallback2Provider: "openai", Fallback2Model: "",
		Fallback2APIKey: "key3",
	}
	chain := aiProviderChain(cfg)
	if len(chain) != 1 || chain[0].Model != "m2" || chain[0].APIKey != "key2" {
		t.Fatalf("chain = %+v, want only fallback m2", chain)
	}
	if !aiConfigured(cfg) {
		t.Fatal("fallback lengkap harus terhitung configured")
	}
	if aiConfigured(akspenAIConfig{Provider: "gemini", Model: "m"}) {
		t.Fatal("tanpa key tidak boleh configured")
	}
	full := akspenAIConfig{
		Provider: "gemini", Model: "a", APIKey: "k1",
		FallbackProvider: "openai", FallbackModel: "b", FallbackAPIKey: "k2",
		Fallback2Provider: "openai", Fallback2Model: "c", Fallback2APIKey: "k3",
	}
	if got := aiProviderChain(full); len(got) != 3 ||
		got[0].Model != "a" || got[2].Model != "c" {
		t.Fatalf("full chain = %+v", got)
	}
}

func TestAIAttemptBudgetSplitsTotal(t *testing.T) {
	// Utama dapat jatah besar (thread baru 20-40 detik,
	// muse2api non-streaming bisa 40-75 detik), tapi cadangan
	// tetap disisakan 8 detik per provider berikutnya.
	if got := aiAttemptBudget(85*time.Second, 3); got != 69*time.Second {
		t.Fatalf("budget utama = %v, mau 69 detik", got)
	}
	if got := aiAttemptBudget(24*time.Second, 2); got != 16*time.Second {
		t.Fatalf("budget cadangan = %v, mau 16 detik", got)
	}
	if got := aiAttemptBudget(10*time.Second, 1); got != 10*time.Second {
		t.Fatalf("budget terakhir = %v", got)
	}
	if got := aiAttemptBudget(0, 2); got != 0 {
		t.Fatalf("budget habis = %v", got)
	}
	if akspenAITotalTimeout >= 95*time.Second {
		t.Fatal("anggaran total AI harus di bawah timeout request 95 detik")
	}
}

func TestPublicAnnouncementLinkMasksExternal(t *testing.T) {
	id := "123e4567-e89b-12d3-a456-426614174000"
	if got := publicAnnouncementLink(id, "https://chat.whatsapp.com/abc"); got != "/api/v1/akspen-announcements/"+id+"/go" {
		t.Fatalf("link eksternal tidak tersamar: %q", got)
	}
	if got := publicAnnouncementLink(id, "/materi"); got != "/materi" {
		t.Fatalf("link internal berubah: %q", got)
	}
	if got := publicAnnouncementLink(id, ""); got != "" {
		t.Fatalf("link kosong berubah: %q", got)
	}
}

func TestWWWRedirect(t *testing.T) {
	s := &server{}
	next := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusOK)
	})
	cases := []struct {
		host string
		want int
		loc  string
	}{
		{"www.akspenrusa.my.id", http.StatusPermanentRedirect,
			"https://akspenrusa.my.id/materi?x=1"},
		{"akspenrusa.my.id", http.StatusOK, ""},
		{"www.localhost", http.StatusOK, ""},
		{"localhost:8080", http.StatusOK, ""},
	}
	for _, c := range cases {
		r := httptest.NewRequest("GET", "/materi?x=1", nil)
		r.Host = c.host
		rec := httptest.NewRecorder()
		s.wwwRedirect(next).ServeHTTP(rec, r)
		if rec.Code != c.want {
			t.Errorf("host %s: status %d want %d", c.host, rec.Code, c.want)
		}
		if c.loc != "" && rec.Header().Get("Location") != c.loc {
			t.Errorf("host %s: Location %q want %q",
				c.host, rec.Header().Get("Location"), c.loc)
		}
	}
}

func TestPasswordChangeExemptPath(t *testing.T) {
	for _, path := range []string{
		"/api/v1/me", "/api/v1/me/change-password", "/api/v1/auth/logout",
	} {
		if !passwordChangeExemptPath(httptest.NewRequest("GET", path, nil)) {
			t.Errorf("%s harus bebas gerbang ganti password", path)
		}
	}
	for _, path := range []string{
		"/api/v1/admin/overview", "/api/v1/akspen-ai/chat", "/api/v1/me/email",
	} {
		if passwordChangeExemptPath(httptest.NewRequest("GET", path, nil)) {
			t.Errorf("%s tidak boleh bebas gerbang ganti password", path)
		}
	}
}

func TestConfiguredFrontendBaseOutsideDev(t *testing.T) {
	t.Setenv("APP_BASE_URL", "")
	prod := &server{cfg: config.Config{AppEnv: "production"}}
	if got := prod.configuredFrontendBase(); got != akspenPublicBaseURL {
		t.Fatalf("prod tanpa env = %q, want %q", got, akspenPublicBaseURL)
	}
	dev := &server{cfg: config.Config{AppEnv: "dev"}}
	if got := dev.configuredFrontendBase(); got != "http://localhost:3000" {
		t.Fatalf("dev tanpa env = %q", got)
	}
}

func TestUploadQuotaBytesEnv(t *testing.T) {
	t.Setenv("UPLOAD_USER_QUOTA_MB", "10")
	if got := uploadQuotaBytes("UPLOAD_USER_QUOTA_MB", 50); got != 10<<20 {
		t.Fatalf("quota env = %d", got)
	}
	t.Setenv("UPLOAD_USER_QUOTA_MB", "0")
	if got := uploadQuotaBytes("UPLOAD_USER_QUOTA_MB", 50); got != 0 {
		t.Fatalf("quota 0 = tanpa batas, got %d", got)
	}
	t.Setenv("UPLOAD_USER_QUOTA_MB", "ngawur")
	if got := uploadQuotaBytes("UPLOAD_USER_QUOTA_MB", 50); got != 50<<20 {
		t.Fatalf("quota ngawur harus fallback default, got %d", got)
	}
}
