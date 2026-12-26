package app

import "testing"

func TestClozePromptAnswer(t *testing.T) {
	text := "Ibu pergi ke {{pasar}} pagi ini."
	if got := clozePrompt(text); got != "Ibu pergi ke [...] pagi ini." {
		t.Fatalf("clozePrompt = %q", got)
	}
	if got := clozeAnswer(text); got != "Ibu pergi ke pasar pagi ini." {
		t.Fatalf("clozeAnswer = %q", got)
	}
}

func TestSrsDailyRemaining(t *testing.T) {
	if srsDailyRemaining(20, 5) != 15 || srsDailyRemaining(20, 25) != 0 ||
		srsDailyRemaining(0, 0) != 0 {
		t.Fatal("srsDailyRemaining salah")
	}
}

func TestValidateFlashcardDeckCloze(t *testing.T) {
	in := akspenFlashcardInput{
		Language: "id", Word: "pasar", Meaning: "tempat jual beli",
		Example: "Ibu ke {{pasar}}.", CardType: "cloze",
	}
	if code := validateAkspenFlashcardInput(&in); code != "" {
		t.Fatalf("cloze sah ditolak: %s", code)
	}
	if in.Deck != "Umum" {
		t.Fatalf("deck default = %q", in.Deck)
	}
	in.Example = "Ibu ke pasar."
	if code := validateAkspenFlashcardInput(&in); code != "invalid_cloze" {
		t.Fatalf("cloze tanpa penanda: %s", code)
	}
}

func TestParseFlashcardImport(t *testing.T) {
	inputs, errs := parseFlashcardImport([]akspenFlashcardBody{
		{Language: "en", Word: "library", Meaning: "perpustakaan",
			Deck: "Sekolah"},
		{Language: "en", Word: "", Meaning: "x"},
	})
	if len(inputs) != 1 || len(errs) != 1 || inputs[0].Deck != "Sekolah" {
		t.Fatalf("inputs=%v errs=%v", inputs, errs)
	}
}

func TestValidateToolSave(t *testing.T) {
	ok := toolSaveBody{ToolSlug: "cek-ejaan", ResultText: "hasil"}
	if code := validateToolSave(&ok); code != "" {
		t.Fatalf("simpan sah ditolak: %s", code)
	}
	bad := toolSaveBody{ToolSlug: "../etc", ResultText: "x"}
	if validateToolSave(&bad) == "" {
		t.Fatal("slug jahat diterima")
	}
}

func TestLicenseIsNC(t *testing.T) {
	for _, lic := range []string{
		"CC BY-NC-SA 4.0", "CC BY-NC 2.0", "NonCommercial",
	} {
		if !licenseIsNC(lic) {
			t.Fatalf("%q harus NC", lic)
		}
	}
	for _, lic := range []string{
		"CC BY-SA 4.0", "CC BY 4.0", "CC0 1.0", "MIT",
	} {
		if licenseIsNC(lic) {
			t.Fatalf("%q bukan NC", lic)
		}
	}
}

func TestValidateGlossaryImportRejectsNC(t *testing.T) {
	valid, errs := validateGlossaryImport("istilah",
		[]glossaryImportTerm{
			{Term: "Dialog", Definition: "Percakapan tokoh.",
				License: "CC BY-SA 4.0", Source: "Wiktionary"},
			{Term: "Kateglo", Definition: "x",
				License: "CC BY-NC-SA 3.0"},
			{Term: "Dialog", Definition: "duplikat"},
		})
	if len(valid) != 1 || len(errs) != 2 {
		t.Fatalf("valid=%d errs=%v", len(valid), errs)
	}
	if valid[0].License != "CC BY-SA 4.0" || valid[0].Source != "Wiktionary" {
		t.Fatalf("provenance hilang: %+v", valid[0])
	}
}

func TestToolsFuzzyLocalSearch(t *testing.T) {
	hits := searchLocalTools("senjaa", "kosakata", 10)
	found := false
	for _, h := range hits {
		if h.Term == "senja" {
			found = true
			if h.Source == "" || h.License == "" {
				t.Fatal("provenance entri lokal kosong")
			}
		}
	}
	if !found {
		t.Fatalf("fuzzy senjaa tidak menemukan senja: %v", hits)
	}
}
