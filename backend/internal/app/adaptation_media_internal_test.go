package app

// Media adaptasi (audit integrasi 2026-12-24): nama file hanya
// bentuk unggahan kita, dan gate entitlement fail closed — tamu
// atau pool tidak tersedia tidak pernah membuka isi berbayar.

import (
	"context"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/go-chi/chi/v5"
)

func TestAdaptationAudioNameRe(t *testing.T) {
	hex32 := strings.Repeat("a1", 16)
	for _, name := range []string{hex32 + ".wav", hex32 + ".mp3"} {
		if !adaptationAudioNameRe.MatchString(name) {
			t.Errorf("adaptationAudioNameRe rejected %q", name)
		}
	}
	for _, name := range []string{
		hex32 + ".m4a", // delivery VO tidak dilayani rute ini
		hex32 + ".ogg",
		hex32 + ".php",
		"abc.mp3",
		strings.Repeat("A", 32) + ".wav", // unggahan hex kecil
		"../" + hex32 + ".wav",
		hex32 + ".wav/extra",
		"",
	} {
		if adaptationAudioNameRe.MatchString(name) {
			t.Errorf("adaptationAudioNameRe accepted %q", name)
		}
	}
}

func mediaRequest(name string) *http.Request {
	req := httptest.NewRequest(http.MethodGet, "/uploads/audio/"+name, nil)
	rctx := chi.NewRouteContext()
	rctx.URLParams.Add("name", name)
	return req.WithContext(context.WithValue(req.Context(), chi.RouteCtxKey, rctx))
}

func TestAdaptationMediaFailsClosed(t *testing.T) {
	s := &server{} // pool nil: tidak ada jalan entitled
	hex32 := strings.Repeat("b2", 16)
	for _, tc := range []struct {
		name    string
		handler http.HandlerFunc
	}{
		{hex32 + ".png", s.serveComicPage},
		{hex32 + ".wav", s.serveAdaptationAudio},
		{hex32 + ".mp3", s.serveAdaptationAudio},
		{"../../etc/passwd", s.serveComicPage},
		{hex32 + ".svg", s.serveComicPage},
		{hex32 + ".m4a", s.serveAdaptationAudio},
	} {
		rec := httptest.NewRecorder()
		tc.handler(rec, mediaRequest(tc.name))
		if rec.Code != http.StatusNotFound {
			t.Errorf("%s: status %d, want 404", tc.name, rec.Code)
		}
	}
}
