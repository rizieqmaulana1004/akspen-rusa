package app

import (
	"os"
	"path/filepath"
	"testing"
)

func TestWriteExportSamples(t *testing.T) {
	if os.Getenv("AKSPEN_EXPORT_SAMPLE") == "" {
		t.Skip("sample only")
	}
	body := "Ini adalah contoh, “djjbbskkd.”\n" +
		`::status:: {"c":"sand","m":"dark","n":"Nama Tokoh","lv":1,"t":"Kelas / Gelar","s":[{"k":"HP","v":100,"m":100},{"k":"MP","v":50,"m":50},{"k":"STR","v":10},{"k":"AGI","v":10},{"k":"INT","v":10}]}` + "\n" +
		"“Aku gapapa kok,” jawab Elsa.\n\n" +
		"## Bagian Kedua\n\n" +
		"Paragraf panjang untuk menguji lipatan baris dan rata kiri yang rapi di semua format export, supaya tidak ada lagi teks yang melebur, kepotong, atau berantakan ketika dibuka di pembaca PDF, Word, maupun aplikasi buku elektronik.\n\n" +
		`::chat:: {"b":[{"f":"Elsa","s":"l","t":"Kamu sudah makan?"},{"f":"Raka","s":"r","t":"Sudah, barusan."}]}` + "\n\n" +
		`::sistem:: {"t":"Notifikasi Sistem","l":["Misi baru diterima.","Hadiah: 100 koin."]}` + "\n\n" +
		`::dokumen:: {"t":"Kontrak Sewa","l":["Pasal 1 — Penyewa wajib menjaga rumah.","Pasal 2 — Sewa dibayar tiap awal bulan."]}` + "\n\n" +
		`::catatan:: {"t":"Catatan Harian","l":["Hari ini aku belajar export yang rapi."]}` + "\n\n" +
		"> Kutipan penutup bab.\n\n***\n\nSelesai."
	chapters := []exportChapterData{
		{Heading: exportChapterHeading("Bab", 1, "Tanpa Judul", false),
			Blocks: parseExportBlocks(body, nil, false)},
		{Heading: exportChapterHeading("Bab", 2, "Awal Baru", true),
			Blocks: parseExportBlocks("Isi bab kedua yang singkat.", nil, false)},
	}
	dir := "/tmp/akspen-export-sample"
	if err := os.MkdirAll(dir, 0o755); err != nil {
		t.Fatal(err)
	}
	epub, err := buildManuscriptEPUB("Misi Ini", "Rizieq", "sample-1", chapters)
	if err != nil {
		t.Fatal(err)
	}
	docx, err := buildManuscriptDOCX("Misi Ini", "Rizieq", chapters)
	if err != nil {
		t.Fatal(err)
	}
	files := map[string][]byte{
		"misi-ini.pdf":  buildManuscriptPDF("Misi Ini", "Rizieq", chapters),
		"misi-ini.docx": docx,
		"misi-ini.epub": epub,
		"misi-ini.txt": []byte("MISI INI\n========\noleh Rizieq\n\n" +
			"Bab 1 (Draf)\n------------\n\n" + plainChapterBody(body, nil, false) + "\n"),
		"misi-ini.md": []byte("# Misi Ini\n\noleh Rizieq\n\n## Bab 1 (Draf)\n\n" +
			plainChapterBody(body, nil, true) + "\n"),
	}
	for name, data := range files {
		if err := os.WriteFile(filepath.Join(dir, name), data, 0o644); err != nil {
			t.Fatal(err)
		}
		t.Log(name, len(data))
	}
}
