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
	chapters := []exportChapterData{
		{Heading: "Bab 1 - Awal", Body: "Paragraf pertama <bukan> & \"kutip\".\n\nParagraf kedua — dengan tanda pisah."},
		{Heading: "Bab 2 - Lanjut", Body: "Isi bab kedua."},
	}
	pdf := buildManuscriptPDF("Judul <Karya>", "Penulis", chapters)
	if !bytes.HasPrefix(pdf, []byte("%PDF-")) || !bytes.Contains(pdf, []byte("%%EOF")) {
		t.Fatal("pdf tidak valid secara struktur dasar")
	}
	if !bytes.Contains(pdf, []byte("Bab 1 - Awal")) {
		t.Fatal("pdf tidak memuat heading bab")
	}
	doc := string(buildManuscriptDOC("Judul <Karya>", "Penulis", chapters))
	if !strings.Contains(doc, "Judul &lt;Karya&gt;") ||
		!strings.Contains(doc, "Bab 2 - Lanjut") ||
		strings.Contains(doc, "<bukan>") {
		t.Fatal("doc tidak ter-escape / tidak lengkap")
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
