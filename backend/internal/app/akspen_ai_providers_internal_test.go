package app

// Unit test konfigurasi AI daftar provider: urutan dipertahankan,
// key dipertahankan per id, provider disabled dilewati rantai,
// config legacy/env terbaca jadi providers, PUT format lama
// tetap jalan, cermin legacy untuk rollback, dan timeout
// klien terjaga untuk provider non-streaming lambat.

import (
	"context"
	"encoding/json"
	"net"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

func aiProvidersServer() *server {
	s := aiSecurityServer("test-platform-encryption-key-32-chars",
		"test-jwt-secret-at-least-32-characters")
	s.cfg.GeminiAPIKey = "env-gemini-key"
	s.cfg.GeminiModel = "env-gemini-model"
	return s
}

func stubPublicAIResolver(t *testing.T) {
	t.Helper()
	withFakeAIResolver(t, fakeAIResolver{addrs: []net.IPAddr{
		{IP: net.ParseIP("8.8.8.8")}}})
}

// storeAIConfig meniru jalur simpan handler: encode lalu anggap
// hasil encode sebagai isi akspen_settings.
func storeAIConfig(t *testing.T, s *server, cfg akspenAIConfig) akspenAIConfig {
	t.Helper()
	if err := s.encodeAIConfigKeysForStorage(&cfg); err != nil {
		t.Fatal(err)
	}
	return cfg
}

func providerModels(providers []akspenAIProvider) []string {
	out := []string{}
	for _, p := range providers {
		out = append(out, p.Model)
	}
	return out
}

func chainModels(chain []akspenAIConfig) []string {
	out := []string{}
	for _, slot := range chain {
		out = append(out, slot.Model)
	}
	return out
}

func TestAIProvidersOrderMirrorAndResponse(t *testing.T) {
	stubPublicAIResolver(t)
	s := aiProvidersServer()
	body := akspenAIConfig{
		DailyLimit: 7,
		Providers: []akspenAIProvider{
			{Name: "Muse", Provider: "openai", Model: "muse-x",
				BaseURL: "https://api.example.com/v1", APIKey: "key-a"},
			{Name: "Off", Provider: "openai", Model: "off-model",
				APIKey: "key-off", Enabled: aiBoolPtr(false)},
			{Provider: "gemini", Model: "g1", APIKey: "key-b"},
			{Provider: "openai", Model: "o2", APIKey: "key-c"},
			{Provider: "openai", Model: "o3", APIKey: "key-d"},
		},
	}
	built, ok := s.buildAIConfigFromProviders(context.Background(),
		body, akspenAIConfig{})
	if !ok {
		t.Fatal("build providers ditolak")
	}
	// Urutan array dipertahankan persis, enabled kosong = true.
	if got := strings.Join(providerModels(built.Providers), ","); got != "muse-x,off-model,g1,o2,o3" {
		t.Fatalf("urutan providers = %s", got)
	}
	if !aiProviderEnabled(built.Providers[0]) ||
		aiProviderEnabled(built.Providers[1]) {
		t.Fatal("enabled default/eksplisit salah")
	}
	for _, p := range built.Providers {
		if p.ID == "" {
			t.Fatal("provider baru harus dapat id stabil")
		}
	}
	// Cermin legacy = 3 provider enabled pertama (disabled
	// dilewati), key cermin plaintext sebelum encode.
	if built.Model != "muse-x" || built.FallbackModel != "g1" ||
		built.Fallback2Model != "o2" || built.APIKey != "key-a" ||
		built.FallbackAPIKey != "key-b" || built.Fallback2APIKey != "key-c" {
		t.Fatalf("cermin legacy salah: %+v", built)
	}

	stored := storeAIConfig(t, s, built)
	for _, p := range stored.Providers {
		if !strings.HasPrefix(p.APIKey, aiStoredKeyPrefix) {
			t.Fatalf("key provider %s tidak terenkripsi", p.Model)
		}
	}
	// Cermin legacy terenkripsi AAD slot lama (rollback): bisa
	// didekripsi sebagai primary/fallback/fallback2.
	if got := s.decryptAIStoredKey("primary", stored.APIKey); got != "key-a" {
		t.Fatalf("cermin primary = %q", got)
	}
	if got := s.decryptAIStoredKey("fallback", stored.FallbackAPIKey); got != "key-b" {
		t.Fatalf("cermin fallback = %q", got)
	}
	if got := s.decryptAIStoredKey("fallback2", stored.Fallback2APIKey); got != "key-c" {
		t.Fatalf("cermin fallback2 = %q", got)
	}

	eff := s.effectiveAIConfigFromSaved(stored)
	if eff.DailyLimit != 7 {
		t.Fatalf("daily_limit = %d", eff.DailyLimit)
	}
	if got := strings.Join(providerModels(eff.Providers), ","); got != "muse-x,off-model,g1,o2,o3" {
		t.Fatalf("urutan efektif = %s", got)
	}
	if eff.Providers[0].APIKey != "key-a" || eff.Providers[4].APIKey != "key-d" {
		t.Fatal("key efektif tidak terdekripsi per id")
	}
	// Rantai: disabled dilewati, urutan enabled dipertahankan.
	if got := strings.Join(chainModels(aiProviderChain(eff)), ","); got != "muse-x,g1,o2,o3" {
		t.Fatalf("rantai = %s", got)
	}

	resp := aiConfigAdminResponse(eff)
	raw, _ := json.Marshal(resp)
	for _, secret := range []string{"key-a", "key-off", "key-b", "api_key"} {
		if strings.Contains(string(raw), secret) {
			t.Fatalf("respons GET membocorkan %q: %s", secret, raw)
		}
	}
	list, _ := resp["providers"].([]map[string]any)
	if len(list) != 5 || list[0]["model"] != "muse-x" ||
		list[1]["enabled"] != false || list[0]["enabled"] != true ||
		list[0]["key_configured"] != true || list[0]["name"] != "Muse" {
		t.Fatalf("respons providers salah: %v", list)
	}
	if resp["model"] != "muse-x" || resp["fallback_model"] != "g1" ||
		resp["fallback2_model"] != "o2" || resp["daily_limit"] != 7 {
		t.Fatalf("respons legacy salah: %v", resp)
	}
}

func TestAIProviderKeyPreserveByID(t *testing.T) {
	s := aiProvidersServer()
	built, ok := s.buildAIConfigFromProviders(context.Background(),
		akspenAIConfig{Providers: []akspenAIProvider{
			{Provider: "openai", Model: "m1", APIKey: "key-1"},
			{Provider: "gemini", Model: "m2", APIKey: "key-2"},
		}}, akspenAIConfig{})
	if !ok {
		t.Fatal("build awal ditolak")
	}
	saved := storeAIConfig(t, s, built)
	id1, id2 := saved.Providers[0].ID, saved.Providers[1].ID

	// Simpan ulang: urutan dibalik, api_key kosong, model m1
	// diganti; plus entri baru ber-id sementara dan entri baru
	// tanpa id/key.
	next, ok := s.buildAIConfigFromProviders(context.Background(),
		akspenAIConfig{Providers: []akspenAIProvider{
			{ID: id2, Provider: "gemini", Model: "m2"},
			{ID: id1, Provider: "openai", Model: "m1-baru"},
			{ID: "temp-1", Provider: "openai", Model: "m3", APIKey: "key-3"},
			{Provider: "openai", Model: "m-tanpa-key"},
		}}, saved)
	if !ok {
		t.Fatal("build simpan ulang ditolak")
	}
	if next.Providers[0].ID != id2 || next.Providers[1].ID != id1 {
		t.Fatal("id tersimpan harus dipertahankan")
	}
	if next.Providers[2].ID == "" || next.Providers[2].ID == "temp-1" {
		t.Fatalf("id baru harus digenerate, dapat %q", next.Providers[2].ID)
	}
	if next.Providers[3].ID == "" || next.Providers[3].APIKey != "" {
		t.Fatal("entri tanpa id/key harus dapat id dan key tetap kosong")
	}
	eff := s.effectiveAIConfigFromSaved(storeAIConfig(t, s, next))
	wantKeys := []string{"key-2", "key-1", "key-3", ""}
	for i, want := range wantKeys {
		if eff.Providers[i].APIKey != want {
			t.Fatalf("key provider %d = %q, mau %q (preserve per id)",
				i, eff.Providers[i].APIKey, want)
		}
	}
	// Cermin legacy mengikuti urutan baru.
	if eff.Model != "m2" || eff.FallbackModel != "m1-baru" ||
		eff.Fallback2Model != "m3" {
		t.Fatalf("cermin sesudah reorder salah: %+v", eff)
	}
}

func TestAIProviderChainSkipsDisabled(t *testing.T) {
	cfg := akspenAIConfig{
		// Cermin legacy lengkap tidak boleh menghidupkan lagi
		// provider yang disabled di daftar.
		Provider: "openai", Model: "legacy", APIKey: "key-legacy",
		Providers: []akspenAIProvider{
			{ID: "a", Provider: "openai", Model: "off",
				APIKey: "key-off", Enabled: aiBoolPtr(false)},
			{ID: "b", Provider: "openai", Model: "no-key"},
			{ID: "c", Provider: "gemini", Model: "on", APIKey: "key-on"},
		},
	}
	if got := chainModels(aiProviderChain(cfg)); len(got) != 1 || got[0] != "on" {
		t.Fatalf("rantai = %v, mau hanya [on]", got)
	}
	cfg.Providers[2].Enabled = aiBoolPtr(false)
	if aiConfigured(cfg) {
		t.Fatal("semua disabled harus tidak configured")
	}
}

func TestAILegacyAndEnvSynthesizeProviders(t *testing.T) {
	s := aiProvidersServer()
	encPrimary, err := s.encryptAIStoredKey("primary", "key-1")
	if err != nil {
		t.Fatal(err)
	}
	encFallback, err := s.encryptAIStoredKey("fallback", "key-2")
	if err != nil {
		t.Fatal(err)
	}
	saved := akspenAIConfig{
		Provider: "openai", Model: "m1", APIKey: encPrimary,
		BaseURL:          "https://api.example.com/v1",
		FallbackProvider: "gemini", FallbackModel: "g1",
		FallbackAPIKey: encFallback,
		DailyLimit:     3, DailyLimitSet: true,
	}
	eff := s.effectiveAIConfigFromSaved(saved)
	if len(eff.Providers) != 2 ||
		eff.Providers[0].ID != "primary" || eff.Providers[1].ID != "fallback" ||
		eff.Providers[0].APIKey != "key-1" || eff.Providers[1].APIKey != "key-2" ||
		!aiProviderEnabled(eff.Providers[0]) {
		t.Fatalf("sintesis legacy salah: %+v", eff.Providers)
	}
	if got := strings.Join(chainModels(aiProviderChain(eff)), ","); got != "m1,g1" {
		t.Fatalf("rantai legacy = %s", got)
	}

	// Tanpa simpanan sama sekali: satu slot env Gemini.
	eff = s.effectiveAIConfigFromSaved(akspenAIConfig{})
	if len(eff.Providers) != 1 || eff.Providers[0].ID != "primary" ||
		eff.Providers[0].Provider != "gemini" ||
		eff.Providers[0].Model != "env-gemini-model" ||
		eff.Providers[0].APIKey != "env-gemini-key" {
		t.Fatalf("slot env salah: %+v", eff.Providers)
	}

	// Simpanan legacy tanpa key utama: key env tetap dipakai
	// (perilaku lama tidak regresi).
	eff = s.effectiveAIConfigFromSaved(akspenAIConfig{
		Provider: "openai", Model: "m1"})
	if eff.Providers[0].APIKey != "env-gemini-key" ||
		eff.Providers[0].Provider != "openai" {
		t.Fatalf("key env harus tetap dipakai: %+v", eff.Providers[0])
	}
}

func TestAIProvidersPutPreservesLegacyAndEnvKeys(t *testing.T) {
	s := aiProvidersServer()
	encPrimary, _ := s.encryptAIStoredKey("primary", "key-1")
	encFallback, _ := s.encryptAIStoredKey("fallback", "key-2")
	saved := akspenAIConfig{
		Provider: "openai", Model: "m1", APIKey: encPrimary,
		FallbackProvider: "gemini", FallbackModel: "g1",
		FallbackAPIKey: encFallback,
	}
	// Migrasi ke format providers dengan id sintesis GET,
	// urutan dibalik, api_key kosong: key lama ikut per id.
	built, ok := s.buildAIConfigFromProviders(context.Background(),
		akspenAIConfig{Providers: []akspenAIProvider{
			{ID: "fallback", Provider: "gemini", Model: "g1"},
			{ID: "primary", Provider: "openai", Model: "m1"},
		}}, saved)
	if !ok {
		t.Fatal("build migrasi ditolak")
	}
	eff := s.effectiveAIConfigFromSaved(storeAIConfig(t, s, built))
	if eff.Providers[0].APIKey != "key-2" || eff.Providers[1].APIKey != "key-1" {
		t.Fatalf("key migrasi salah: %+v", eff.Providers)
	}
	if eff.APIKey != "key-2" || eff.FallbackAPIKey != "key-1" {
		t.Fatal("cermin legacy migrasi salah")
	}

	// Key env yang belum tersimpan: simpan format providers
	// dari GET env (id primary, api_key kosong) tidak boleh
	// menghilangkan key.
	built, ok = s.buildAIConfigFromProviders(context.Background(),
		akspenAIConfig{Providers: []akspenAIProvider{
			{ID: "primary", Provider: "gemini", Model: "env-gemini-model"},
		}}, akspenAIConfig{})
	if !ok {
		t.Fatal("build env ditolak")
	}
	eff = s.effectiveAIConfigFromSaved(storeAIConfig(t, s, built))
	if eff.Providers[0].APIKey != "env-gemini-key" {
		t.Fatalf("key env hilang sesudah simpan: %+v", eff.Providers[0])
	}
}

func TestAILegacyPutStillWorks(t *testing.T) {
	s := aiProvidersServer()
	// Simpanan sebelumnya format providers.
	built, ok := s.buildAIConfigFromProviders(context.Background(),
		akspenAIConfig{Providers: []akspenAIProvider{
			{Provider: "openai", Model: "m1", APIKey: "key-1"},
			{Provider: "gemini", Model: "g1", APIKey: "key-2"},
		}}, akspenAIConfig{})
	if !ok {
		t.Fatal("build awal ditolak")
	}
	saved := storeAIConfig(t, s, built)

	// PUT lama: key kosong = pertahankan (dari cermin legacy),
	// cadangan tidak dikirim = pertahankan, providers lama
	// dibersihkan supaya tidak menimpa simpanan ini.
	legacy, ok := buildAIConfigFromLegacy(context.Background(),
		akspenAIConfig{Provider: "openai", Model: "m1-baru",
			DailyLimit: 5}, saved)
	if !ok {
		t.Fatal("PUT legacy ditolak")
	}
	if legacy.Providers != nil || legacy.APIKey != saved.APIKey ||
		legacy.FallbackModel != "g1" || !legacy.DailyLimitSet {
		t.Fatalf("hasil PUT legacy salah: %+v", legacy)
	}
	eff := s.effectiveAIConfigFromSaved(storeAIConfig(t, s, legacy))
	if len(eff.Providers) != 2 || eff.Providers[0].Model != "m1-baru" ||
		eff.Providers[0].APIKey != "key-1" ||
		eff.Providers[1].APIKey != "key-2" || eff.DailyLimit != 5 {
		t.Fatalf("efektif sesudah PUT legacy salah: %+v", eff.Providers)
	}

	// clear_fallback tetap menghapus cadangan.
	legacy, ok = buildAIConfigFromLegacy(context.Background(),
		akspenAIConfig{Provider: "gemini", Model: "g",
			APIKey: "key-baru", ClearFallback: true}, saved)
	if !ok || legacy.FallbackProvider != "" || legacy.FallbackAPIKey != "" {
		t.Fatalf("clear_fallback salah: ok=%v %+v", ok, legacy)
	}
	// Format lama tidak valid tetap ditolak.
	if _, ok := buildAIConfigFromLegacy(context.Background(),
		akspenAIConfig{Provider: "lain", Model: "x"}, saved); ok {
		t.Fatal("provider legacy tidak valid harus ditolak")
	}
}

func TestAIProvidersValidation(t *testing.T) {
	s := aiProvidersServer()
	valid := akspenAIProvider{Provider: "openai", Model: "m", APIKey: "k"}
	cases := map[string]akspenAIConfig{
		"kosong":        {Providers: []akspenAIProvider{}},
		"provider lain": {Providers: []akspenAIProvider{{Provider: "lain", Model: "m"}}},
		"model kosong":  {Providers: []akspenAIProvider{{Provider: "openai"}}},
		"nama panjang": {Providers: []akspenAIProvider{
			{Provider: "openai", Model: "m", Name: strings.Repeat("a", 61)}}},
		"key enc": {Providers: []akspenAIProvider{
			{Provider: "openai", Model: "m", APIKey: aiStoredKeyPrefix + "AAAA"}}},
		"base privat": {Providers: []akspenAIProvider{
			{Provider: "openai", Model: "m", BaseURL: "https://127.0.0.1/v1"}}},
		"id duplikat": {Providers: []akspenAIProvider{
			{ID: "sama", Provider: "openai", Model: "m"},
			{ID: "sama", Provider: "openai", Model: "m2"}}},
		"id rusak": {Providers: []akspenAIProvider{
			{ID: "a/b", Provider: "openai", Model: "m"}}},
		"daily limit": {DailyLimit: 1001, Providers: []akspenAIProvider{valid}},
	}
	many := akspenAIConfig{}
	for i := 0; i < akspenAIMaxProviders+1; i++ {
		many.Providers = append(many.Providers, valid)
	}
	cases["terlalu banyak"] = many
	for name, body := range cases {
		if _, ok := s.buildAIConfigFromProviders(
			context.Background(), body, akspenAIConfig{}); ok {
			t.Errorf("%s harus ditolak", name)
		}
	}
	// Nama tepat 60 karakter sah.
	body := akspenAIConfig{Providers: []akspenAIProvider{
		{Provider: "openai", Model: "m", Name: strings.Repeat("a", 60)}}}
	if _, ok := s.buildAIConfigFromProviders(
		context.Background(), body, akspenAIConfig{}); !ok {
		t.Fatal("nama 60 karakter harus sah")
	}
}

func TestAIGuardedClientTimeouts(t *testing.T) {
	client := aiGuardedHTTPClient()
	if client.Timeout < 95*time.Second {
		t.Fatalf("client timeout = %v, mau >= 95 detik", client.Timeout)
	}
	transport, ok := client.Transport.(*http.Transport)
	if !ok {
		t.Fatal("transport klien terjaga bukan *http.Transport")
	}
	if transport.ResponseHeaderTimeout != 90*time.Second {
		t.Fatalf("ResponseHeaderTimeout = %v, mau 90 detik",
			transport.ResponseHeaderTimeout)
	}
}

func TestAdminGetAIConfigEnvOnly(t *testing.T) {
	s := aiProvidersServer()
	req := httptest.NewRequest(http.MethodGet, "/admin/akspen-ai-config", nil)
	req = req.WithContext(context.WithValue(req.Context(), userCtxKey,
		user{ID: "super", Classification: "super_admin"}))
	rec := httptest.NewRecorder()
	s.adminGetAkspenAIConfig(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d", rec.Code)
	}
	if strings.Contains(rec.Body.String(), "env-gemini-key") ||
		strings.Contains(rec.Body.String(), "api_key") {
		t.Fatalf("GET membocorkan key: %s", rec.Body.String())
	}
	var resp struct {
		DailyLimit    int    `json:"daily_limit"`
		Provider      string `json:"provider"`
		Model         string `json:"model"`
		KeyConfigured bool   `json:"key_configured"`
		Providers     []struct {
			ID            string `json:"id"`
			Provider      string `json:"provider"`
			Model         string `json:"model"`
			KeyConfigured bool   `json:"key_configured"`
			Enabled       bool   `json:"enabled"`
		} `json:"providers"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &resp); err != nil {
		t.Fatal(err)
	}
	if resp.Provider != "gemini" || resp.Model != "env-gemini-model" ||
		!resp.KeyConfigured || len(resp.Providers) != 1 ||
		resp.Providers[0].ID != "primary" || !resp.Providers[0].Enabled ||
		!resp.Providers[0].KeyConfigured {
		t.Fatalf("respons GET env salah: %+v", resp)
	}

	// Bukan Super User: ditolak.
	req = httptest.NewRequest(http.MethodGet, "/admin/akspen-ai-config", nil)
	req = req.WithContext(context.WithValue(req.Context(), userCtxKey,
		user{ID: "admin", Classification: "admin"}))
	rec = httptest.NewRecorder()
	s.adminGetAkspenAIConfig(rec, req)
	if rec.Code != http.StatusForbidden {
		t.Fatalf("status non-super = %d, mau 403", rec.Code)
	}
}
