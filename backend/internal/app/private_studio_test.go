package app

import (
	"archive/zip"
	"bytes"
	"io"
	"strings"
	"testing"
	"time"
)

func TestChapterPublishIntent(t *testing.T) {
	now := time.Now()
	tru, fls := true, false
	future := now.Add(time.Hour)
	past := now.Add(-time.Hour)
	cases := []struct {
		pub   *bool
		sched *time.Time
		want  bool
	}{
		{&tru, nil, true},
		{&fls, &future, true},
		{&fls, &past, false},
		{&fls, nil, false},
		{nil, nil, false},
		{nil, &future, true},
	}
	for i, c := range cases {
		if got := chapterPublishIntent(c.pub, c.sched, now); got != c.want {
			t.Fatalf("case %d: got %v want %v", i, got, c.want)
		}
	}
}

func TestManuscriptExportFormats(t *testing.T) {
	// Persis keluhan screenshot: narasi, kotak status sand-gelap,
	// lalu dialog — kotak tidak boleh melebur ke paragraf.
	body := "Ini adalah contoh, “djjbbskkd.”\n" +
		`::status:: {"c":"sand","m":"dark","n":"Nama Tokoh","lv":1,"t":"Kelas / Gelar","s":[{"k":"HP","v":100,"m":100},{"k":"MP","v":50,"m":50},{"k":"STR","v":10},{"k":"AGI","v":10},{"k":"INT","v":10}]}` + "\n" +
		"“Aku gapapa kok,” jawab Elsa.\n\nParagraf pertama <bukan> & \"kutip\"."
	chapters := []exportChapterData{
		{Heading: exportChapterHeading("Bab", 1, "Tanpa Judul", false),
			Blocks: parseExportBlocks(body, nil, false)},
		{Heading: "Bab 2 — Lanjut", Body: "Isi bab kedua."},
	}
	pdf := buildManuscriptPDF("Misi Ini", "Penulis", chapters)
	if !bytes.HasPrefix(pdf, []byte("%PDF-")) || !bytes.Contains(pdf, []byte("%%EOF")) {
		t.Fatal("pdf tidak valid secara struktur dasar")
	}
	for _, want := range []string{
		`BAB 1 \(DRAF\)`, "Nama Tokoh", "Lv. 1", "Kelas / Gelar",
		"HP", "100/100", "MP", "50/50", "STR", "Aku gapapa kok",
		// Latar kartu sand-gelap #2e2417 + bar aksen #c8a165
		// digambar vektor, bukan teks polos.
		"0.180 0.141 0.090 rg", "0.784 0.631 0.396 rg",
	} {
		if !bytes.Contains(pdf, []byte(want)) {
			t.Fatalf("pdf tidak memuat %q", want)
		}
	}
	if bytes.Contains(pdf, []byte("Tanpa Judul")) ||
		bytes.Contains(pdf, []byte("Kelas / Gelar HP")) {
		t.Fatal("pdf heading/kotak masih berantakan")
	}
	docx, err := buildManuscriptDOCX("Judul <Karya>", "Penulis", chapters)
	if err != nil {
		t.Fatal(err)
	}
	dzr, err := zip.NewReader(bytes.NewReader(docx), int64(len(docx)))
	if err != nil {
		t.Fatal("docx bukan zip OpenXML:", err)
	}
	doc := ""
	for _, f := range dzr.File {
		if f.Name == "word/document.xml" {
			rc, _ := f.Open()
			raw, _ := io.ReadAll(rc)
			_ = rc.Close()
			doc = string(raw)
		}
	}
	if doc == "" {
		t.Fatal("docx kehilangan word/document.xml")
	}
	for _, want := range []string{
		"Judul &lt;Karya&gt;", "BAB 1 (DRAF)", "BAB 2 — LANJUT",
		`w:fill="2e2417"`, `w:fill="c8a165"`, "Nama Tokoh",
		"Kelas / Gelar", "100/100",
	} {
		if !strings.Contains(doc, want) {
			t.Fatalf("docx tidak memuat %q", want)
		}
	}
	if strings.Contains(doc, "<bukan>") ||
		strings.Contains(doc, "Kelas / Gelar HP") {
		t.Fatal("docx tidak ter-escape / kotak melebur")
	}
	epub, err := buildManuscriptEPUB("Judul <Karya>", "Penulis", "novel-1", chapters)
	if err != nil {
		t.Fatal(err)
	}
	zr, err := zip.NewReader(bytes.NewReader(epub), int64(len(epub)))
	if err != nil {
		t.Fatal(err)
	}
	if len(zr.File) == 0 || zr.File[0].Name != "mimetype" ||
		zr.File[0].Method != zip.Store {
		t.Fatal("epub: mimetype harus pertama dan stored")
	}
	names := map[string]bool{}
	var chapterBody string
	for _, f := range zr.File {
		names[f.Name] = true
		if f.Name == "OEBPS/chapter-1.xhtml" {
			rc, _ := f.Open()
			raw, _ := io.ReadAll(rc)
			_ = rc.Close()
			chapterBody = string(raw)
		}
	}
	for _, want := range []string{
		"META-INF/container.xml", "OEBPS/content.opf",
		"OEBPS/nav.xhtml", "OEBPS/title.xhtml",
		"OEBPS/chapter-1.xhtml", "OEBPS/chapter-2.xhtml",
	} {
		if !names[want] {
			t.Fatalf("epub kehilangan %s", want)
		}
	}
	if !strings.Contains(chapterBody, "&lt;bukan&gt;") {
		t.Fatal("epub chapter tidak ter-escape")
	}
	for _, want := range []string{
		"Bab 1 (Draf)", "aks-box-status", "background:#2e2417",
		"Nama Tokoh", "Kelas / Gelar", "100/100",
	} {
		if !strings.Contains(chapterBody, want) {
			t.Fatalf("epub chapter tidak memuat %q", want)
		}
	}
	if strings.Contains(chapterBody, "Kelas / Gelar HP") {
		t.Fatal("epub kotak status melebur ke paragraf")
	}
}

func TestKbbiLocalDataset(t *testing.T) {
	ds, err := loadKbbi()
	if err != nil {
		t.Fatal(err)
	}
	if len(ds.Entries) < 10000 {
		t.Fatalf("dataset KBBI terlalu kecil: %d", len(ds.Entries))
	}
	if ds.Baku["dimana"] != "di mana" {
		t.Fatalf("dimana harus diarahkan ke di mana, dapat %q", ds.Baku["dimana"])
	}
	if _, ok := ds.Entries["di mana"]; !ok {
		t.Fatal("entri di mana tidak ada")
	}
	if _, ok := ds.Entries["dialog"]; !ok {
		t.Fatal("entri dialog tidak ada")
	}
	if len(ds.Synonyms["abadi"]) == 0 {
		t.Fatal("sinonim abadi kosong")
	}
	if got := ds.suggestions("dialo", 8); len(got) == 0 {
		t.Fatal("autocomplete lokal kosong untuk dialo")
	}
}

func TestValidateAkspenGlossaryTerm(t *testing.T) {
	term := akspenGlossaryTerm{
		Term: "Dialog Tag", Definition: "Penanda siapa yang berbicara.",
		Example: "\"Halo,\" kata Bima.",
	}
	if code := validateAkspenGlossaryTerm(&term); code != "" {
		t.Fatalf("istilah valid ditolak: %s", code)
	}
	if term.Slug != "dialog-tag" || term.Category != "Umum" {
		t.Fatalf("slug/kategori salah: %+v", term)
	}
	bad := akspenGlossaryTerm{Term: "POV"}
	if code := validateAkspenGlossaryTerm(&bad); code == "" {
		t.Fatal("istilah tanpa penjelasan harus ditolak")
	}
}
