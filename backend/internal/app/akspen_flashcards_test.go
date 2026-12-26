package app

// Unit test flashcard SRS + catatan kosakata (000121): SM-2,
// validasi masukan, dan koreksi kalimat AI (kind koreksi boleh
// pendek, bahasa di luar daftar ditolak).

import (
	"net/http"
	"strings"
	"testing"
)

func TestAkspenSM2Review(t *testing.T) {
	// Kartu baru diingat baik: jeda 1 -> 6 -> interval x EF.
	s := akspenSM2State{EaseFactor: 2.5}
	s = akspenSM2Review(s, 4)
	if s.Repetitions != 1 || s.IntervalDays != 1 || s.EaseFactor != 2.5 {
		t.Fatalf("ulasan pertama: %+v", s)
	}
	s = akspenSM2Review(s, 4)
	if s.Repetitions != 2 || s.IntervalDays != 6 {
		t.Fatalf("ulasan kedua: %+v", s)
	}
	s = akspenSM2Review(s, 5)
	if s.Repetitions != 3 || s.IntervalDays != 16 || s.EaseFactor != 2.6 {
		t.Fatalf("ulasan ketiga (6 x 2.6 = 15.6 -> 16): %+v", s)
	}
	// Lupa: reset, besok lagi, lapses naik, EF turun.
	s = akspenSM2Review(s, 1)
	if s.Repetitions != 0 || s.IntervalDays != 1 || s.Lapses != 1 {
		t.Fatalf("lupa harus reset: %+v", s)
	}
	if s.EaseFactor >= 2.6 {
		t.Fatalf("EF harus turun sesudah lupa: %+v", s)
	}
	// EF tidak pernah di bawah 1.3 walau lupa terus.
	for i := 0; i < 20; i++ {
		s = akspenSM2Review(s, 0)
	}
	if s.EaseFactor != 1.3 {
		t.Fatalf("EF lantai 1.3, dapat %v", s.EaseFactor)
	}
	// Grade di luar 0..5 dijepit, bukan meledak.
	if got := akspenSM2Review(akspenSM2State{EaseFactor: 2.5}, 99); got.Repetitions != 1 {
		t.Fatalf("grade 99 dijepit ke 5: %+v", got)
	}
}

func TestValidateAkspenFlashcardInput(t *testing.T) {
	ok := akspenFlashcardInput{
		Language: "ja", Word: " 猫 ", Meaning: "kucing",
		Source: "kamus",
	}
	if code := validateAkspenFlashcardInput(&ok); code != "" {
		t.Fatalf("masukan sah ditolak: %s", code)
	}
	if ok.Word != "猫" {
		t.Fatalf("kata harus di-trim: %q", ok.Word)
	}
	def := akspenFlashcardInput{Word: "book", Meaning: "buku"}
	if code := validateAkspenFlashcardInput(&def); code != "" ||
		def.Language != "en" || def.Source != "manual" {
		t.Fatalf("default en/manual: %s %+v", code, def)
	}
	cases := []struct {
		in   akspenFlashcardInput
		code string
	}{
		{akspenFlashcardInput{Language: "EN!!", Word: "a", Meaning: "b"}, "invalid_language"},
		{akspenFlashcardInput{Word: " ", Meaning: "b"}, "invalid_word"},
		{akspenFlashcardInput{Word: strings.Repeat("a", 121), Meaning: "b"}, "invalid_word"},
		{akspenFlashcardInput{Word: "a", Meaning: ""}, "invalid_meaning"},
		{akspenFlashcardInput{Word: "a", Meaning: strings.Repeat("b", 501)}, "invalid_meaning"},
		{akspenFlashcardInput{Word: "a", Meaning: "b", Note: strings.Repeat("n", 1001)}, "invalid_note"},
		{akspenFlashcardInput{Word: "a", Meaning: "b", Source: "scrape"}, "invalid_source"},
	}
	for _, c := range cases {
		in := c.in
		if code := validateAkspenFlashcardInput(&in); code != c.code {
			t.Errorf("%+v: dapat %s, mau %s", c.in, code, c.code)
		}
	}
}

func TestValidateAkspenVocabNoteInput(t *testing.T) {
	language, title, body := "", " Kata kerja Spanyol ", " hablar = bicara "
	if code := validateAkspenVocabNoteInput(&language, &title, &body); code != "" {
		t.Fatalf("catatan sah ditolak: %s", code)
	}
	if language != "en" || title != "Kata kerja Spanyol" {
		t.Fatalf("normalisasi catatan: %q %q", language, title)
	}
	language, title, body = "es", "", "isi"
	if code := validateAkspenVocabNoteInput(&language, &title, &body); code != "invalid_title" {
		t.Fatalf("judul kosong: %s", code)
	}
	language, title, body = "es", "judul", strings.Repeat("x", 5001)
	if code := validateAkspenVocabNoteInput(&language, &title, &body); code != "invalid_body" {
		t.Fatalf("isi kepanjangan: %s", code)
	}
}

func TestAkspenAIKoreksiKalimat(t *testing.T) {
	s := aiTestServer(&fakeAIStore{}, newMockGemini(t), 5)
	// Kalimat pendek sah untuk koreksi (analisis bab menolak <50).
	rec, body := aiAnalyzeRequest(t, s, map[string]string{
		"kind": "koreksi", "language": "en",
		"text": "I goes to school yesterday.",
	})
	if rec.Code != http.StatusOK || body["reply"] == "" {
		t.Fatalf("koreksi kalimat pendek: %d %v", rec.Code, body)
	}
	// Bahasa di luar daftar ditolak sebelum kuota terpakai.
	rec, _ = aiAnalyzeRequest(t, s, map[string]string{
		"kind": "koreksi", "language": "xx",
		"text": "I goes to school yesterday.",
	})
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("bahasa ngaco harus 400, dapat %d", rec.Code)
	}
	// Terlalu panjang untuk satu koreksi juga ditolak.
	rec, _ = aiAnalyzeRequest(t, s, map[string]string{
		"kind": "koreksi", "language": "en",
		"text": strings.Repeat("word ", 500),
	})
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("teks kepanjangan harus 400, dapat %d", rec.Code)
	}
}
