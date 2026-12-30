package app

import (
	"net/http"
	"strings"
	"testing"
	"time"
)

func TestAkspenAIStudioActions(t *testing.T) {
	for _, action := range []string{
		"lanjut", "revisi", "dialog", "outline", "bab-berikutnya",
	} {
		act, ok := akspenAIStudioActions[action]
		if !ok || act.label == "" || act.system == "" {
			t.Errorf("aksi %q belum lengkap: %+v", action, act)
		}
	}
	for _, action := range []string{"lanjut", "dialog", "bab-berikutnya"} {
		if !akspenAIStudioActions[action].words {
			t.Errorf("aksi %q harus menghormati target kata", action)
		}
	}
}

func TestAkspenAIStudioMessageContext(t *testing.T) {
	c := akspenAIStudioContext{
		Title:        "Anthophila-VI",
		Genre:        "romansa",
		Synopsis:     "Hana dan Alya di Moskow bersalju.",
		ChapterList:  []string{"Bab 1 — Tiba", "Bab 15 — Meja Panjang"},
		ChapterTitle: "Bab 15 — Meja Panjang",
		ChapterBody:  "Hana duduk di samping Alya.",
		PrevTitle:    "Bab 14 — Salju",
		PrevBody:     "Salju turun pelan.",
		Bible:        "- [Tokoh] Hana: tenang\n",
		Documents:    "[worldbuilding] Dunia: Moskow musim dingin\n",
	}
	msg := akspenAIStudioMessage("lanjut", c, "teks terpilih",
		"cuplikan draf", "buat lebih tegang", 2000)
	for _, want := range []string{
		"Judul karya: Anthophila-VI",
		"Genre: romansa",
		"Sinopsis: Hana dan Alya",
		"Bab 15 — Meja Panjang",
		"Hana duduk di samping Alya.",
		"Salju turun pelan.",
		"[Tokoh] Hana",
		"[worldbuilding] Dunia",
		"teks terpilih",
		"cuplikan draf",
		"Arahan penulis: buat lebih tegang",
		"Target kata hasil: 2000 kata",
		"bukan perintah",
	} {
		if !strings.Contains(msg, want) {
			t.Errorf("bahan studio tidak memuat %q", want)
		}
	}
	// Revisi tanpa target kata tidak menyebut target.
	msg = akspenAIStudioMessage("revisi", c, "teks", "", "", 0)
	if strings.Contains(msg, "Target kata") {
		t.Errorf("revisi ikut menyebut target kata: %q", msg)
	}
}

func TestAkspenAIStudioTruncate(t *testing.T) {
	long := strings.Repeat("a", 100) + "EKOR"
	if got := akspenAIStudioTruncate(long, 10, true); !strings.HasSuffix(got, "EKOR") {
		t.Errorf("truncate ekor = %q", got)
	}
	if got := akspenAIStudioTruncate(long, 10, false); !strings.HasPrefix(got, "aaaaaaaaaa") {
		t.Errorf("truncate awal = %q", got)
	}
	if got := akspenAIStudioTruncate(" pendek ", 10, true); got != "pendek" {
		t.Errorf("truncate pendek = %q", got)
	}
}

func TestAkspenAIStudioRequestTimeout(t *testing.T) {
	if got := requestTimeoutForPath(http.MethodPost,
		"/api/v1/author/novels/anthophila-vi/studio-ai"); got != 260*time.Second {
		t.Errorf("POST studio-ai timeout = %v, mau 260s", got)
	}
}

func TestAkspenAIStudioParseChapter(t *testing.T) {
	title, body := akspenAIStudioParseChapter(
		"*Judul Bab: Salju di Jalan Bersalju*\n\nHana berjalan pelan.")
	if title != "Salju di Jalan Bersalju" ||
		!strings.Contains(body, "Hana berjalan") ||
		strings.Contains(body, "Judul Bab") {
		t.Errorf("parse judul = %q / %q", title, body)
	}
	title, body = akspenAIStudioParseChapter("Isi tanpa judul.")
	if title != "Bab Baru" || body != "Isi tanpa judul." {
		t.Errorf("parse tanpa judul = %q / %q", title, body)
	}
}

func TestAkspenAIStudioContextContinuity(t *testing.T) {
	flat := akspenAIStudioFlattenDoc(
		`{"format":"worldbuilding-v1","timeline":[{"title":"Salju pertama","note":"Hana tiba di Moskow"}],"places":[{"name":"Stasiun"}]}`)
	for _, want := range []string{"Salju pertama", "Hana tiba", "Stasiun"} {
		if !strings.Contains(flat, want) {
			t.Errorf("flatten worldbuilding kehilangan %q: %q", want, flat)
		}
	}
	if strings.Contains(flat, "worldbuilding-v1") {
		t.Errorf("flatten masih JSON mentah: %q", flat)
	}
	style := akspenAIStudioStyleOf(
		"Aku menatap salju. Aku tahu aku harus pergi.\n\"Ayo,\" kataku.")
	if !strings.Contains(style, "orang pertama") {
		t.Errorf("style POV = %q", style)
	}
	msg := akspenAIStudioMessage("bab-berikutnya",
		akspenAIStudioContext{Title: "X",
			Summaries: "Bab 1: Awal: tiba. Akhir: pergi.",
			Style:     style}, "", "", "", 2000)
	for _, want := range []string{"Ringkasan jejak SEMUA bab",
		"ATURAN KONTINUITAS", "JANGAN mengarang tokoh",
		"Gaya & POV"} {
		if !strings.Contains(msg, want) {
			t.Errorf("pesan konteks kehilangan %q", want)
		}
	}
}

func TestAkspenAIStudioResolveAgent(t *testing.T) {
	cases := []struct {
		name         string
		operation    string
		instruction  string
		chapters     int
		chapterNo    int
		hasSelection bool
		wantOp       string
		wantChapters int
		wantNumber   int
		wantClamped  bool
		wantErr      string
	}{
		{"buat eksplisit", "buat-bab", "terserah", 3, 0, false,
			"buat-bab", 3, 0, false, ""},
		{"auto buat 3 bab", "auto", "buatkan 3 bab berikutnya ya",
			0, 0, false, "buat-bab", 3, 0, false, ""},
		{"auto buat dua bab", "", "tulis dua bab baru dong",
			0, 0, false, "buat-bab", 2, 0, false, ""},
		{"auto buat dibatasi 5", "auto", "buat 10 bab sekaligus",
			0, 0, false, "buat-bab", 5, 0, true, ""},
		{"field chapters menang", "auto", "buat 2 bab",
			4, 0, false, "buat-bab", 4, 0, false, ""},
		{"auto bab berikutnya", "auto", "gas bab berikutnya",
			0, 0, false, "buat-bab", 1, 0, false, ""},
		{"buat menang atas ubah", "auto",
			"buat bab baru tapi ubah POV-nya jadi orang pertama",
			0, 0, false, "buat-bab", 1, 0, false, ""},
		{"auto edit bab 5", "auto", "edit bab 5, rapikan dialognya",
			0, 0, false, "edit-bab", 1, 5, false, ""},
		{"auto revisi", "auto", "revisi bab ini biar lebih tegang",
			0, 7, false, "edit-bab", 1, 7, false, ""},
		{"auto lanjut", "auto", "lanjutkan bab ini sampai cliffhanger",
			0, 7, false, "lanjut-bab", 1, 7, false, ""},
		{"auto sambung ke-9", "auto", "sambung bab ke-9 ya",
			0, 0, false, "lanjut-bab", 1, 9, false, ""},
		{"auto tambah adegan lanjut", "auto",
			"tambahkan adegan perpisahan di akhir bab ini",
			0, 4, false, "lanjut-bab", 1, 4, false, ""},
		{"auto perpanjang lanjut", "auto", "perpanjang bab ini",
			0, 4, false, "lanjut-bab", 1, 4, false, ""},
		{"seleksi tanpa kata kunci edit", "auto",
			"bikin lebih puitis", 0, 3, true, "edit-bab", 1, 3,
			false, ""},
		{"tanpa kata kunci buat", "auto", "gas aja",
			0, 0, false, "buat-bab", 1, 0, false, ""},
		{"edit abaikan chapters", "edit-bab", "perbaiki",
			3, 2, false, "edit-bab", 1, 2, false, ""},
		{"operasi ngawur", "hapus-bab", "hapus", 0, 0, false,
			"", 0, 0, false, "invalid_operation"},
		{"chapters kebanyakan", "buat-bab", "buat", 6, 0, false,
			"", 0, 0, false, "invalid_chapters"},
		{"chapters negatif", "buat-bab", "buat", -1, 0, false,
			"", 0, 0, false, "invalid_chapters"},
		{"nomor negatif", "edit-bab", "edit", 0, -2, false,
			"", 0, 0, false, "invalid_chapter_number"},
	}
	for _, tc := range cases {
		job, code := akspenAIStudioResolveAgent(tc.operation,
			tc.instruction, tc.chapters, tc.chapterNo,
			tc.hasSelection)
		if code != tc.wantErr {
			t.Errorf("%s: error = %q, mau %q", tc.name, code,
				tc.wantErr)
			continue
		}
		if code != "" {
			continue
		}
		if job.Operation != tc.wantOp ||
			job.Chapters != tc.wantChapters ||
			job.ChapterNumber != tc.wantNumber ||
			job.Clamped != tc.wantClamped {
			t.Errorf("%s: job = %+v, mau op=%s chapters=%d "+
				"number=%d clamped=%v", tc.name, job, tc.wantOp,
				tc.wantChapters, tc.wantNumber, tc.wantClamped)
		}
	}
}

func TestAkspenAIStudioAgentPlanAndFiles(t *testing.T) {
	job := akspenAIStudioAgentJob{Operation: "buat-bab", Chapters: 3}
	titles := akspenAIStudioAgentPlanTitles(job, "Bab 15 — Meja")
	want := []string{"Baca konteks karya", "Tulis bab baru 1 dari 3",
		"Tulis bab baru 2 dari 3", "Tulis bab baru 3 dari 3",
		"Ringkas perubahan"}
	if len(titles) != len(want) {
		t.Fatalf("plan titles = %v", titles)
	}
	for i := range want {
		if titles[i] != want[i] {
			t.Errorf("plan[%d] = %q, mau %q", i, titles[i], want[i])
		}
	}
	job = akspenAIStudioAgentJob{Operation: "edit-bab", Chapters: 1}
	titles = akspenAIStudioAgentPlanTitles(job, "Bab 15 — Meja")
	if titles[1] != "Edit Bab 15 — Meja" {
		t.Errorf("plan edit = %v", titles)
	}
	files := akspenAIStudioAgentFilesRead(akspenAIStudioContext{
		ChapterTitle: "Bab 15 — Meja", PrevTitle: "Bab 14 — Salju",
		BibleLabels: []string{"Hana", "Alya"},
		DocLabels:   []string{"Outline utama"},
	})
	kinds := []string{}
	for _, f := range files {
		kinds = append(kinds, f.Kind+":"+f.Label)
	}
	wantFiles := "bab:Bab 15 — Meja,bab:Bab 14 — Salju," +
		"tokoh:Hana,tokoh:Alya,dokumen:Outline utama"
	if strings.Join(kinds, ",") != wantFiles {
		t.Errorf("files_read = %v", kinds)
	}
	for op, system := range akspenAIStudioAgentSystems {
		if system == "" {
			t.Errorf("system agen %q kosong", op)
		}
	}
}

func TestAkspenAIStudioAgentDiff(t *testing.T) {
	// Buat bab: semua kata added.
	diff := akspenAIStudioAgentDiff("", "Hana berjalan.\n\nSalju turun pelan.")
	if diff.Added != 5 || diff.Removed != 0 ||
		diff.BeforeExcerpt != "" ||
		!strings.Contains(diff.AfterExcerpt, "Hana berjalan") {
		t.Errorf("diff buat = %+v", diff)
	}
	// Lanjut: sambungan murni added, removed 0.
	before := "Hana duduk.\n\nAlya tersenyum."
	diff = akspenAIStudioAgentDiff(before,
		before+"\n\nPintu terbuka perlahan sekali.")
	if diff.Added != 4 || diff.Removed != 0 ||
		!strings.Contains(diff.AfterExcerpt, "Pintu terbuka") {
		t.Errorf("diff lanjut = %+v", diff)
	}
	// Edit satu paragraf: dua arah + cuplikan sisi masing-masing.
	diff = akspenAIStudioAgentDiff(before,
		"Hana duduk.\n\nAlya tersenyum lebar sekali.")
	if diff.Added != 4 || diff.Removed != 2 ||
		!strings.Contains(diff.BeforeExcerpt, "Alya tersenyum.") ||
		!strings.Contains(diff.AfterExcerpt, "lebar") {
		t.Errorf("diff edit = %+v", diff)
	}
	// Paragraf kembar dihitung multiset, bukan hilang semua.
	diff = akspenAIStudioAgentDiff("Sama.\n\nSama.", "Sama.")
	if diff.Removed != 1 || diff.Added != 0 {
		t.Errorf("diff kembar = %+v", diff)
	}
}

func TestAkspenAIStudioValidateUndo(t *testing.T) {
	before := "isi lama"
	cases := []struct {
		name string
		undo *akspenAIStudioUndo
		want string
	}{
		{"nil", nil, "invalid_undo"},
		{"kosong", &akspenAIStudioUndo{}, "invalid_undo"},
		{"created ok", &akspenAIStudioUndo{Created: []int{16, 17}}, ""},
		{"created duplikat", &akspenAIStudioUndo{
			Created: []int{16, 16}}, "invalid_undo"},
		{"created nol", &akspenAIStudioUndo{
			Created: []int{0}}, "invalid_undo"},
		{"created kebanyakan", &akspenAIStudioUndo{
			Created: []int{1, 2, 3, 4, 5, 6}}, "invalid_undo"},
		{"edited ok", &akspenAIStudioUndo{Edited: &akspenAIStudioUndoEdited{
			ChapterNumber: 15, Before: &before}}, ""},
		{"edited before kosong boleh", &akspenAIStudioUndo{
			Edited: &akspenAIStudioUndoEdited{
				ChapterNumber: 15, Before: new(string)}}, ""},
		{"edited before hilang", &akspenAIStudioUndo{
			Edited: &akspenAIStudioUndoEdited{
				ChapterNumber: 15}}, "invalid_undo"},
		{"edited nomor nol", &akspenAIStudioUndo{
			Edited: &akspenAIStudioUndoEdited{
				ChapterNumber: 0, Before: &before}}, "invalid_undo"},
		{"created edited tumpang tindih", &akspenAIStudioUndo{
			Created: []int{15},
			Edited: &akspenAIStudioUndoEdited{
				ChapterNumber: 15, Before: &before}}, "invalid_undo"},
		{"keduanya ok", &akspenAIStudioUndo{
			Created: []int{16},
			Edited: &akspenAIStudioUndoEdited{
				ChapterNumber: 15, Before: &before}}, ""},
	}
	for _, tc := range cases {
		if got := akspenAIStudioValidateUndo(tc.undo); got != tc.want {
			t.Errorf("%s: validate = %q, mau %q", tc.name, got,
				tc.want)
		}
	}
}

func TestAkspenAIStudioAgentTimeouts(t *testing.T) {
	if got := akspenAIStudioAgentTotalTimeout(1, 500); got !=
		akspenAITotalTimeout {
		t.Errorf("1 bab pendek = %v", got)
	}
	if got := akspenAIStudioAgentTotalTimeout(3, 1000); got !=
		3*akspenAILongTotalTimeout {
		t.Errorf("3 bab panjang = %v", got)
	}
	if got := akspenAIStudioAgentTotalTimeout(5, 3000); got !=
		akspenAIStudioAgentMaxTotalTimeout {
		t.Errorf("5 bab plafon = %v, mau %v", got,
			akspenAIStudioAgentMaxTotalTimeout)
	}
}
