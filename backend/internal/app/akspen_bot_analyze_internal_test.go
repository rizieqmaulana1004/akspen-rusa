package app

// Unit tools AI bot WA: kind slug baru terdaftar dengan batas
// teks fleksibel, registry tidak lagi memakai kind "web", dan
// validasi handler menolak kind/teks salah sebelum cek
// konfigurasi AI (server kosong = AI belum terkonfigurasi,
// jadi teks sah berhenti di 503, bukan 400).

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

var akspenBotAIToolSlugs = []string{
	"tanya-ai", "translate", "prompt-latihan", "judul-blurb",
	"outline-beat", "koreksi-kalimat", "sinopsis-pitch-query",
	"riset-sitasi-pustaka", "kuis-pemahaman-teks",
	"close-reading-klasik", "gaya-penulis-klasik",
}

func TestAkspenBotAnalyzeKinds(t *testing.T) {
	for _, name := range append([]string{"analisis", "dialog", "narasi"},
		akspenBotAIToolSlugs...) {
		kind, ok := akspenBotAnalyzeKinds[name]
		if !ok {
			t.Errorf("kind %q belum terdaftar", name)
			continue
		}
		if kind.label == "" || kind.system == "" {
			t.Errorf("kind %q label/system kosong", name)
		}
		if kind.minRunes < 0 || kind.maxRunes <= kind.minRunes ||
			kind.maxTokens <= 0 {
			t.Errorf("kind %q batas tidak masuk akal: min=%d max=%d tokens=%d",
				name, kind.minRunes, kind.maxRunes, kind.maxTokens)
		}
		if !strings.Contains(kind.system, "WhatsApp") {
			t.Errorf("kind %q prompt tanpa aturan format WhatsApp", name)
		}
	}
	// Tanya/translate/koreksi pendek boleh; bahan analisis
	// tetap wajib cukup panjang; prompt-latihan boleh kosong.
	if got := akspenBotAnalyzeKinds["tanya-ai"].minRunes; got > 3 {
		t.Errorf("tanya-ai minRunes=%d, pertanyaan pendek harus boleh", got)
	}
	// Tanya AI jawab natural langsung, tanpa format kaku
	// Diagnosis/Langkah (keputusan Rizieq 2026-12-30).
	tanya := akspenBotAnalyzeKinds["tanya-ai"].system
	if !strings.Contains(tanya, "Jawab natural") ||
		!strings.Contains(tanya, "DILARANG format kaku") ||
		strings.Contains(tanya, "Jawab dengan urutan ini") {
		t.Errorf("prompt tanya-ai harus natural tanpa format Diagnosis/Langkah")
	}
	if got := akspenBotAnalyzeKinds["translate"].minRunes; got > 1 {
		t.Errorf("translate minRunes=%d, satu kata harus boleh", got)
	}
	if got := akspenBotAnalyzeKinds["prompt-latihan"].minRunes; got != 0 {
		t.Errorf("prompt-latihan minRunes=%d, tema kosong harus boleh", got)
	}
	for _, name := range []string{"analisis", "kuis-pemahaman-teks",
		"close-reading-klasik", "gaya-penulis-klasik"} {
		if got := akspenBotAnalyzeKinds[name].minRunes; got < 50 {
			t.Errorf("%s minRunes=%d, bahan terlalu pendek untuk dinilai", name, got)
		}
	}
}

func TestAkspenToolsRegistryKinds(t *testing.T) {
	seen := map[string]bool{}
	referenced := map[string]bool{}
	for _, tool := range akspenToolsRegistry {
		if seen[tool.Slug] {
			t.Errorf("slug registry dobel: %q", tool.Slug)
		}
		seen[tool.Slug] = true
		switch tool.Kind {
		case "ai":
			if _, ok := akspenBotAnalyzeKinds[tool.Extra]; !ok {
				t.Errorf("%s kind ai extra %q bukan kind /bot/analyze",
					tool.Slug, tool.Extra)
			}
			referenced[tool.Extra] = true
		case "entries":
			if tool.Extra == "" {
				t.Errorf("%s kind entries tanpa extra type", tool.Slug)
			}
		case "local", "session":
			if tool.Extra != "" {
				t.Errorf("%s kind %s extra harus kosong, dapat %q",
					tool.Slug, tool.Kind, tool.Extra)
			}
		default:
			t.Errorf("%s kind %q tidak dikenal bot (web/analisis/hitung sudah pensiun)",
				tool.Slug, tool.Kind)
		}
	}
	// Semua kind analyze terjangkau dari registry, dan slug
	// tools AI memakai extra = slug-nya sendiri.
	for name := range akspenBotAnalyzeKinds {
		if !referenced[name] {
			t.Errorf("kind analyze %q tidak dirujuk registry", name)
		}
	}
	bySlug := map[string]akspenToolRegistryItem{}
	for _, tool := range akspenToolsRegistry {
		bySlug[tool.Slug] = tool
	}
	for _, slug := range akspenBotAIToolSlugs {
		tool, ok := bySlug[slug]
		if !ok || tool.Kind != "ai" || tool.Extra != slug {
			t.Errorf("registry %s = %+v, want kind ai extra %s", slug, tool, slug)
		}
	}
}

func TestAkspenBotAnalyzeValidation(t *testing.T) {
	s := &server{}
	long := strings.Repeat("kata ", 60) // 300 rune, cukup untuk analisis
	cases := []struct {
		name string
		body string
		want int
	}{
		{"kind asing", `{"kind":"ngawur","text":"` + long + `"}`, http.StatusBadRequest},
		{"analisis terlalu pendek", `{"kind":"analisis","text":"pendek"}`, http.StatusBadRequest},
		{"kuis terlalu pendek", `{"kind":"kuis-pemahaman-teks","text":"teks singkat saja"}`, http.StatusBadRequest},
		{"tanya kosong", `{"kind":"tanya-ai","text":"  "}`, http.StatusBadRequest},
		{"translate kepanjangan", `{"kind":"translate","text":"` + strings.Repeat("a", 5001) + `"}`, http.StatusBadRequest},
		// Sah tapi AI belum terkonfigurasi di server kosong:
		// berhenti 503, membuktikan validasi per kind lolos.
		{"tanya pendek sah", `{"kind":"tanya-ai","text":"POV itu apa?"}`, http.StatusServiceUnavailable},
		{"translate satu kata sah", `{"kind":"translate","text":"senja"}`, http.StatusServiceUnavailable},
		{"prompt tanpa tema sah", `{"kind":"prompt-latihan","text":""}`, http.StatusServiceUnavailable},
		{"koreksi pendek sah", `{"kind":"koreksi-kalimat","text":"I goes home."}`, http.StatusServiceUnavailable},
		{"analisis sah", `{"kind":"analisis","text":"` + long + `"}`, http.StatusServiceUnavailable},
	}
	for _, tc := range cases {
		req := httptest.NewRequest(http.MethodPost, "/api/v1/bot/analyze",
			strings.NewReader(tc.body))
		rec := httptest.NewRecorder()
		s.akspenBotAnalyze(rec, req)
		if rec.Code != tc.want {
			t.Errorf("%s: status=%d want %d (body %s)",
				tc.name, rec.Code, tc.want, rec.Body.String())
		}
	}
}

func TestAkspenBotAnalyzeMessage(t *testing.T) {
	if got := akspenBotAnalyzeMessage(
		akspenBotAnalyzeKinds["prompt-latihan"], ""); !strings.Contains(got, "acak") {
		t.Errorf("prompt kosong = %q, want permintaan acak", got)
	}
	stats := akspenBotAnalyzeMessage(
		akspenBotAnalyzeKinds["close-reading-klasik"],
		"Senja turun perlahan. Ia menunggu di tepi danau.")
	if !strings.Contains(stats, "STATISTIK SISTEM") {
		t.Errorf("close-reading tanpa statistik sistem: %q", stats)
	}
	plain := akspenBotAnalyzeMessage(
		akspenBotAnalyzeKinds["translate"], "senja")
	if strings.Contains(plain, "STATISTIK SISTEM") {
		t.Errorf("translate tidak perlu statistik: %q", plain)
	}
}
