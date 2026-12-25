package app

// Cek KBBI lokal AKSPEN RUSA — TANPA API luar sama sekali
// (koreksi Rizieq 2026-12-25: "gausah pake api kalo kbbi, pake
// datasheet dari github"). Dataset GitHub
// dyazincahya/KBBI-SQL-database (commit 21c3e06c) dipadatkan
// jadi kbbidata/kbbi.json.gz (~2,6 MB, 54 ribu entri + sinonim/
// antonim/baku-nonbaku), di-embed ke binary server dan diindeks
// di memori sekali saat pertama dipakai. Data kamus © Badan
// Pengembangan dan Pembinaan Bahasa; atribusi ditampilkan UI.
//
//   GET /kbbi?q=dimana            entri / arahan bentuk baku
//   GET /kbbi/autocomplete?q=di   saran awalan dari indeks lokal

import (
	"bytes"
	"compress/gzip"
	_ "embed"
	"encoding/base64"
	"encoding/json"
	"io"
	"net/http"
	"sort"
	"strings"
	"sync"
)

// Dataset disimpan base64 teks supaya bisa ikut snapshot push.
//
//go:embed kbbidata/kbbi.json.gz.b64
var kbbiDatasetB64 string

type kbbiDataset struct {
	Source   string                   `json:"source"`
	Entries  map[string]kbbiEntryData `json:"entries"`
	Synonyms map[string][]string      `json:"synonyms"`
	Antonyms map[string][]string      `json:"antonyms"`
	Baku     map[string]string        `json:"baku"`
	keys     []string                 `json:"-"`
}

// kbbiEntryData: [suku_kata, kelas_kata, [makna...]]
type kbbiEntryData struct {
	Syllables string
	WordClass string
	Meanings  []string
}

func (e *kbbiEntryData) UnmarshalJSON(raw []byte) error {
	var parts []json.RawMessage
	if err := json.Unmarshal(raw, &parts); err != nil {
		return err
	}
	if len(parts) > 0 {
		_ = json.Unmarshal(parts[0], &e.Syllables)
	}
	if len(parts) > 1 {
		_ = json.Unmarshal(parts[1], &e.WordClass)
	}
	if len(parts) > 2 {
		_ = json.Unmarshal(parts[2], &e.Meanings)
	}
	return nil
}

var (
	kbbiOnce sync.Once
	kbbiData *kbbiDataset
	kbbiErr  error
)

func loadKbbi() (*kbbiDataset, error) {
	kbbiOnce.Do(func() {
		gz, derr := base64.StdEncoding.DecodeString(strings.ReplaceAll(kbbiDatasetB64, "\n", ""))
		if derr != nil {
			kbbiErr = derr
			return
		}
		zr, err := gzip.NewReader(bytes.NewReader(gz))
		if err != nil {
			kbbiErr = err
			return
		}
		raw, err := io.ReadAll(zr)
		if err != nil {
			kbbiErr = err
			return
		}
		var ds kbbiDataset
		if err := json.Unmarshal(raw, &ds); err != nil {
			kbbiErr = err
			return
		}
		ds.keys = make([]string, 0, len(ds.Entries))
		for k := range ds.Entries {
			ds.keys = append(ds.keys, k)
		}
		sort.Strings(ds.keys)
		kbbiData = &ds
	})
	return kbbiData, kbbiErr
}

func normalizeKbbiQuery(q string) string {
	return strings.Join(strings.Fields(strings.ToLower(strings.TrimSpace(q))), " ")
}

// kbbiSuggestions: awalan persis dulu, lalu yang mengandung kata.
func (ds *kbbiDataset) suggestions(q string, limit int) []string {
	out := []string{}
	i := sort.SearchStrings(ds.keys, q)
	for ; i < len(ds.keys) && len(out) < limit; i++ {
		if !strings.HasPrefix(ds.keys[i], q) {
			break
		}
		if ds.keys[i] != q {
			out = append(out, ds.keys[i])
		}
	}
	if len(out) < limit {
		for _, k := range ds.keys {
			if len(out) >= limit {
				break
			}
			if k != q && strings.Contains(k, q) && !strings.HasPrefix(k, q) {
				out = append(out, k)
			}
		}
	}
	return out
}

func (ds *kbbiDataset) entryPayload(lemma string) map[string]any {
	e := ds.Entries[lemma]
	meanings := make([]map[string]any, 0, len(e.Meanings))
	for _, m := range e.Meanings {
		meanings = append(meanings, map[string]any{
			"word_class": e.WordClass, "definition": m, "examples": []string{},
		})
	}
	syn := ds.Synonyms[lemma]
	if syn == nil {
		syn = []string{}
	}
	ant := ds.Antonyms[lemma]
	if ant == nil {
		ant = []string{}
	}
	return map[string]any{
		"lemma": lemma, "syllables": e.Syllables, "phonetic": "",
		"meanings": meanings, "synonyms": syn, "antonyms": ant,
		"etymology": "", "source": "lokal",
	}
}

// GET /kbbi?q=... — kata tidak baku diarahkan ke bentuk bakunya
// (dimana -> di mana) sekalian entri bentuk bakunya, jadi hasil
// tidak pernah "gagal total" selama kata/bentuk bakunya dikenal.
func (s *server) lookupKbbi(w http.ResponseWriter, r *http.Request) {
	ds, err := loadKbbi()
	if err != nil {
		s.serverError(w, err)
		return
	}
	q := normalizeKbbiQuery(r.URL.Query().Get("q"))
	if q == "" || len(q) > 80 {
		writeJSON(w, http.StatusOK, map[string]any{
			"found": false, "query": q, "suggestions": []string{},
		})
		return
	}
	if custom := s.kamusCustomEntry(r.Context(), q); custom != nil {
		meanings := []map[string]any{}
		if custom.Meaning != "" {
			meanings = append(meanings, map[string]any{
				"word_class": custom.WordClass, "examples": []string{}, "definition": custom.Meaning,
			})
		}
		var baku any
		if custom.StandardForm != "" && custom.StandardForm != q {
			baku = custom.StandardForm
		}
		writeJSON(w, http.StatusOK, map[string]any{
			"found": true, "query": q, "baku": baku,
			"entry": map[string]any{
				"lemma": q, "syllables": "", "phonetic": "",
				"meanings": meanings,
				"synonyms": custom.Synonyms, "antonyms": custom.Antonyms,
				"etymology": "", "source": "admin",
			},
			"suggestions": ds.suggestions(q, 6),
		})
		return
	}
	if _, ok := ds.Entries[q]; ok {
		writeJSON(w, http.StatusOK, map[string]any{
			"found": true, "query": q, "entry": ds.entryPayload(q),
			"baku": nil, "suggestions": ds.suggestions(q, 6),
		})
		return
	}
	if baku, ok := ds.Baku[q]; ok {
		resp := map[string]any{
			"found": false, "query": q, "baku": baku,
			"suggestions": ds.suggestions(baku, 6),
		}
		if _, ok := ds.Entries[baku]; ok {
			resp["found"] = true
			resp["entry"] = ds.entryPayload(baku)
		}
		writeJSON(w, http.StatusOK, resp)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"found": false, "query": q, "baku": nil,
		"suggestions": ds.suggestions(q, 8),
	})
}

// GET /kbbi/autocomplete?q=... — indeks lokal, tanpa jaringan.
func (s *server) autocompleteKbbi(w http.ResponseWriter, r *http.Request) {
	ds, err := loadKbbi()
	if err != nil {
		s.serverError(w, err)
		return
	}
	q := normalizeKbbiQuery(r.URL.Query().Get("q"))
	out := []string{}
	if len(q) >= 2 {
		if baku, ok := ds.Baku[q]; ok {
			out = append(out, baku)
		}
		out = append(out, ds.suggestions(q, 8)...)
	}
	writeJSON(w, http.StatusOK, map[string]any{"suggestions": out})
}
