package app

// Kamus Bahasa Inggris lokal AKSPEN RUSA: subset Wiktionary
// (CC BY-SA, data Kaikki/Wiktextract) kata Inggris paling umum,
// di-embed ke binary. Definisi tampil apa adanya, tidak
// diterjemahkan. Kata di luar subset jatuh ke API Wiktionary
// dari frontend; bahasa lain juga API Wiktionary.

import (
	"bytes"
	"compress/gzip"
	_ "embed"
	"encoding/base64"
	"encoding/json"
	"io"
	"net/http"
	"strings"
	"sync"
)

//go:embed englishdata/english.json.gz.b64
var englishDatasetB64 string

type englishSense struct {
	Pos         string `json:"pos"`
	Definitions []struct {
		Text     string   `json:"text"`
		Examples []string `json:"examples"`
	} `json:"definitions"`
}

var (
	englishOnce    sync.Once
	englishEntries map[string][]englishSense
	englishErr     error
)

func loadEnglishDict() (map[string][]englishSense, error) {
	englishOnce.Do(func() {
		raw, err := base64.StdEncoding.DecodeString(strings.TrimSpace(englishDatasetB64))
		if err != nil {
			englishErr = err
			return
		}
		gz, err := gzip.NewReader(bytes.NewReader(raw))
		if err != nil {
			englishErr = err
			return
		}
		defer gz.Close()
		body, err := io.ReadAll(gz)
		if err != nil {
			englishErr = err
			return
		}
		englishErr = json.Unmarshal(body, &englishEntries)
	})
	return englishEntries, englishErr
}

// GET /english-dict?q=love
func (s *server) lookupEnglishDict(w http.ResponseWriter, r *http.Request) {
	if s.sourceKilled(r.Context(), "english-dict") ||
		s.sourceKilled(r.Context(), "open-english-wordnet") {
		writeDatasetDisabled(w, "english-dict")
		return
	}
	entries, err := loadEnglishDict()
	if err != nil {
		s.serverError(w, err)
		return
	}
	q := strings.ToLower(strings.TrimSpace(r.URL.Query().Get("q")))
	senses, ok := entries[q]
	writeJSON(w, http.StatusOK, map[string]any{
		"found": ok, "query": q, "senses": senses, "source": "Dataset lokal AKSPEN RUSA.", "license": "Subset lokal; lihat Kredit dan Lisensi.", "source_id": "english-dict",
	})
}
