package app

import "testing"

func TestCheckChapterTextRepeatedWord(t *testing.T) {
	findings := checkChapterText(1, "Dia pergi ke yang yang pasar. lalu pulang")
	kinds := map[string]bool{}
	for _, finding := range findings {
		kinds[finding.Kind] = true
	}
	if !kinds["repeated_word"] {
		t.Fatalf("expected repeated_word finding, got %+v", findings)
	}
	if !kinds["lowercase_sentence_start"] {
		t.Fatalf("expected lowercase_sentence_start finding, got %+v", findings)
	}
	clean := checkChapterText(2, "Dia pergi ke pasar. Lalu dia pulang.")
	if len(clean) != 0 {
		t.Fatalf("expected no findings, got %+v", clean)
	}
}
