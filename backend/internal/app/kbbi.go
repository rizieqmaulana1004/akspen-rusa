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
	"fmt"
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
	Source       string                   `json:"source"`
	Entries      map[string]kbbiEntryData `json:"entries"`
	Synonyms     map[string][]string      `json:"synonyms"`
	Antonyms     map[string][]string      `json:"antonyms"`
	Baku         map[string]string        `json:"baku"`
	keys         []string                 `json:"-"`
	tesaurusKeys []string                 `json:"-"`
	// classLabels: label kelas kata ternormalisasi per lemma,
	// dihitung sekali saat dataset dimuat. Tanpa ini tiap
	// request /kbbi/list menjalankan belasan strings.Contains
	// untuk puluhan ribu kata yang cocok (pencarian tools lambat).
	classLabels map[string]string `json:"-"`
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
		for _, k := range ds.keys {
			if len(ds.Synonyms[k]) > 0 || len(ds.Antonyms[k]) > 0 {
				ds.tesaurusKeys = append(ds.tesaurusKeys, k)
			}
		}
		ds.classLabels = make(map[string]string, len(ds.keys))
		for _, k := range ds.keys {
			if label := normalizeKbbiWordClass(ds.Entries[k].WordClass); label != "" {
				ds.classLabels[k] = label
			}
		}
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
		"etymology": "", "source": "Data kamus \u00a9 Badan Pengembangan dan Pembinaan Bahasa.",
		"license": "Tidak ada lisensi terbuka terverifikasi; dipakai atas keputusan Rizieq, kill switch tersedia.", "source_id": "kbbi-lokal",
	}
}

// GET /kbbi?q=... — kata tidak baku diarahkan ke bentuk bakunya
// (dimana -> di mana) sekalian entri bentuk bakunya, jadi hasil
// tidak pernah "gagal total" selama kata/bentuk bakunya dikenal.
func (s *server) lookupKbbi(w http.ResponseWriter, r *http.Request) {
	// Kill switch KBBI: dataset lokal berhenti disajikan;
	// entri custom admin (sumber lain) tetap jalan di bawah.
	kbbiKilled := s.sourceKilled(r.Context(), "kbbi-lokal")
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
	if kbbiKilled {
		if custom := s.kamusCustomEntry(r.Context(), q); custom == nil {
			writeDatasetDisabled(w, "kbbi-lokal")
			return
		}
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
			"suggestions": kbbiSuggestions(ds, q, 6, kbbiKilled),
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
	if s.sourceKilled(r.Context(), "kbbi-lokal") {
		writeDatasetDisabled(w, "kbbi-lokal")
		return
	}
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

// normalizeKbbiWordClass: dataset kelas kata berantakan;
// normalisasi ke label baku (dipakai cache classLabels +
// entri custom admin yang tidak ada di dataset).
func normalizeKbbiWordClass(raw string) string {
	lower := strings.ToLower(raw)
	switch {
	case strings.Contains(lower, "nomina") || lower == "n":
		return "Nomina"
	case strings.Contains(lower, "verba") || lower == "v":
		return "Verba"
	case strings.Contains(lower, "adjektiva") || lower == "a":
		return "Adjektiva"
	case strings.Contains(lower, "adverbia") || lower == "adv":
		return "Adverbia"
	case strings.Contains(lower, "pronomina"):
		return "Pronomina"
	case strings.Contains(lower, "preposisi"):
		return "Preposisi"
	case strings.Contains(lower, "konjungsi"):
		return "Konjungsi"
	case strings.Contains(lower, "interjeksi"):
		return "Interjeksi"
	case strings.Contains(lower, "numeralia"):
		return "Numeralia"
	case strings.Contains(lower, "partikel"):
		return "Partikel"
	}
	return ""
}

// GET /kbbi/list?kind=kbbi|tesaurus&q=&page=&per_page=&class=&sort=az|za|pendek|panjang
// Daftar kata buat dijelajahi, bukan cuma cari (Rizieq
// 2026-12-25). Tesaurus hanya kata yang punya sinonim/antonim.
func (s *server) listKbbi(w http.ResponseWriter, r *http.Request) {
	if s.sourceKilled(r.Context(), "kbbi-lokal") {
		writeDatasetDisabled(w, "kbbi-lokal")
		return
	}
	ds, err := loadKbbi()
	if err != nil {
		s.serverError(w, err)
		return
	}
	kind := r.URL.Query().Get("kind")
	if kind != "tesaurus" {
		kind = "kbbi"
	}
	q := normalizeKbbiQuery(r.URL.Query().Get("q"))
	classFilter := strings.TrimSpace(r.URL.Query().Get("class"))
	sortMode := r.URL.Query().Get("sort")
	page, perPage := 1, 20
	fmt.Sscanf(r.URL.Query().Get("page"), "%d", &page)
	fmt.Sscanf(r.URL.Query().Get("per_page"), "%d", &perPage)
	if page < 1 {
		page = 1
	}
	if perPage < 1 || perPage > 50 {
		perPage = 20
	}
	type item struct {
		Lemma     string   `json:"lemma"`
		WordClass string   `json:"word_class"`
		Meaning   string   `json:"meaning"`
		Synonyms  []string `json:"synonyms"`
		Antonyms  []string `json:"antonyms"`
	}
	custom := map[string]akspenKamusCustom{}
	if s.pool != nil {
		if rows, qerr := s.pool.Query(r.Context(),
			`SELECT id::text, word, word_class, meaning, standard_form, synonyms, antonyms FROM akspen_kamus_custom`); qerr == nil {
			for rows.Next() {
				var e akspenKamusCustom
				var syn, ant []byte
				if rows.Scan(&e.ID, &e.Word, &e.WordClass, &e.Meaning, &e.StandardForm, &syn, &ant) == nil {
					_ = json.Unmarshal(syn, &e.Synonyms)
					_ = json.Unmarshal(ant, &e.Antonyms)
					custom[e.Word] = e
				}
			}
			rows.Close()
		}
	}
	keys := ds.keys
	if kind == "tesaurus" {
		keys = ds.tesaurusKeys
	}
	seen := map[string]bool{}
	matched := []string{}
	for _, k := range keys {
		if q == "" || strings.Contains(k, q) {
			matched = append(matched, k)
			seen[k] = true
		}
	}
	for word, e := range custom {
		if seen[word] || (q != "" && !strings.Contains(word, q)) {
			continue
		}
		if kind == "tesaurus" && len(e.Synonyms) == 0 && len(e.Antonyms) == 0 {
			continue
		}
		matched = append(matched, word)
	}
	// ds.keys/tesaurusKeys sudah terurut dan matched dibangun
	// mengikuti urutan itu; sort ulang puluhan ribu kata tiap
	// request hanya perlu bila entri custom ikut tercampur.
	if len(custom) > 0 {
		sort.Strings(matched)
	}
	wordClassOf := func(k string) string {
		if e, ok := custom[k]; ok && e.WordClass != "" {
			return normalizeKbbiWordClass(e.WordClass)
		}
		return ds.classLabels[k]
	}
	classSet := map[string]bool{}
	for _, k := range matched {
		if c := wordClassOf(k); c != "" {
			classSet[c] = true
		}
	}
	classes := make([]string, 0, len(classSet))
	for c := range classSet {
		classes = append(classes, c)
	}
	sort.Strings(classes)
	if classFilter != "" {
		filtered := matched[:0]
		for _, k := range matched {
			if wordClassOf(k) == classFilter {
				filtered = append(filtered, k)
			}
		}
		matched = filtered
	}
	switch sortMode {
	case "za":
		sort.Sort(sort.Reverse(sort.StringSlice(matched)))
	case "pendek":
		sort.Slice(matched, func(i, j int) bool {
			if len(matched[i]) != len(matched[j]) {
				return len(matched[i]) < len(matched[j])
			}
			return matched[i] < matched[j]
		})
	case "panjang":
		sort.Slice(matched, func(i, j int) bool {
			if len(matched[i]) != len(matched[j]) {
				return len(matched[i]) > len(matched[j])
			}
			return matched[i] < matched[j]
		})
	}
	total := len(matched)
	start := (page - 1) * perPage
	if start > total {
		start = total
	}
	end := start + perPage
	if end > total {
		end = total
	}
	items := []item{}
	for _, k := range matched[start:end] {
		it := item{Lemma: k, Synonyms: []string{}, Antonyms: []string{}}
		if e, ok := ds.Entries[k]; ok {
			it.WordClass = e.WordClass
			if len(e.Meanings) > 0 {
				it.Meaning = e.Meanings[0]
			}
		}
		if syn := ds.Synonyms[k]; syn != nil {
			it.Synonyms = syn
		}
		if ant := ds.Antonyms[k]; ant != nil {
			it.Antonyms = ant
		}
		if e, ok := custom[k]; ok {
			if e.WordClass != "" {
				it.WordClass = e.WordClass
			}
			if e.Meaning != "" {
				it.Meaning = e.Meaning
			}
			if len(e.Synonyms) > 0 {
				it.Synonyms = e.Synonyms
			}
			if len(e.Antonyms) > 0 {
				it.Antonyms = e.Antonyms
			}
		}
		items = append(items, it)
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"kind": kind, "query": q, "page": page, "per_page": perPage,
		"total": total, "items": items, "classes": classes,
	})
}

func kbbiSuggestions(ds *kbbiDataset, q string, n int, killed bool) []string {
	if killed {
		return []string{}
	}
	return ds.suggestions(q, n)
}
