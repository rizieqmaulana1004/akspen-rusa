package app

// Pure anchor-location tests for editor suggestions (000018): exact
// anchor, paragraph search, whole-body fallback, nearest-occurrence
// disambiguation, rune offsets, and replacement sanitizing. These
// run without a database.

import "testing"

func TestLocateSuggestionText(t *testing.T) {
	body := "Kalimat pertama di sini. Kalimat kedua menyusul.\n\n" +
		"Paragraf kedua membuka. Kalimat pertama di sini lagi.\n" +
		"Baris terakhir tanpa titik"

	// Exact anchor: paragraph 0, "Kalimat kedua" starts at rune 25.
	loc, ok := locateSuggestionText(body, 0, 25, 38, "Kalimat kedua")
	if !ok || !loc.anchored || loc.paragraphIndex != 0 ||
		loc.startOffset != 25 || loc.endOffset != 38 ||
		body[loc.byteStart:loc.byteEnd] != "Kalimat kedua" {
		t.Fatalf("exact anchor: %+v ok=%v", loc, ok)
	}

	// Wrong offsets, right paragraph: search inside the paragraph and
	// normalize the anchor.
	loc, ok = locateSuggestionText(body, 1, 0, 5, "Kalimat pertama di sini")
	if !ok || loc.paragraphIndex != 1 || loc.startOffset != 24 {
		t.Fatalf("paragraph search: %+v ok=%v", loc, ok)
	}

	// Wrong paragraph entirely: whole-body fallback finds the
	// occurrence nearest the claimed paragraph (paragraph 2 does not
	// exist, so paragraph 1's copy beats paragraph 0's).
	loc, ok = locateSuggestionText(body, 2, 0, 23, "Kalimat pertama di sini")
	if !ok || loc.paragraphIndex != 1 {
		t.Fatalf("whole-body nearest: %+v ok=%v", loc, ok)
	}
	// Claimed paragraph 0 with stale offsets still resolves inside
	// paragraph 0 (paragraph search precedes whole-body).
	loc, ok = locateSuggestionText(body, 0, 40, 63, "Kalimat pertama di sini")
	if !ok || loc.paragraphIndex != 0 || loc.startOffset != 0 {
		t.Fatalf("paragraph search nearest: %+v ok=%v", loc, ok)
	}

	// Blank lines are not paragraphs: the third non-empty line is
	// paragraph 2 even though it is the fourth line.
	loc, ok = locateSuggestionText(body, 2, 6, 14, "terakhir")
	if !ok || loc.paragraphIndex != 2 || loc.startOffset != 6 {
		t.Fatalf("blank-line indexing: %+v ok=%v", loc, ok)
	}

	// Rune offsets, not bytes: 'é' and '—' are multi-byte.
	uni := "Café — buka. Tutup sekarang."
	loc, ok = locateSuggestionText(uni, 0, 13, 18, "Tutup")
	if !ok || uni[loc.byteStart:loc.byteEnd] != "Tutup" ||
		loc.startOffset != 13 || loc.endOffset != 18 {
		t.Fatalf("rune offsets: %+v ok=%v", loc, ok)
	}

	// Missing span and empty needle never locate.
	if _, ok := locateSuggestionText(body, 0, 0, 5, "tidak ada kalimat ini"); ok {
		t.Fatalf("missing needle located")
	}
	if _, ok := locateSuggestionText(body, 0, 0, 0, ""); ok {
		t.Fatalf("empty needle located")
	}

	// A span crossing a paragraph break locates in the whole body but
	// is not anchored to one paragraph.
	loc, ok = locateSuggestionText(body, 0, 0, 10, "menyusul.\n\nParagraf")
	if !ok || loc.anchored ||
		body[loc.byteStart:loc.byteEnd] != "menyusul.\n\nParagraf" {
		t.Fatalf("cross-paragraph: %+v ok=%v", loc, ok)
	}

	// The client joins selected paragraphs with a single "\n" even
	// when the live body separates them with a blank line: the span
	// still validates against the live body and maps to its bytes.
	loc, ok = locateSuggestionText(body, 0, 40, 58, "menyusul.\nParagraf kedua membuka.")
	if !ok || loc.anchored ||
		body[loc.byteStart:loc.byteEnd] != "menyusul.\n\nParagraf kedua membuka." {
		t.Fatalf("cross-paragraph single newline: %+v ok=%v", loc, ok)
	}
	// A fabricated cross-paragraph span never locates.
	if _, ok := locateSuggestionText(body, 0, 0, 10, "menyusul.\nTidak ada."); ok {
		t.Fatalf("fabricated cross-paragraph span located")
	}
}

func TestSanitizeReplacementText(t *testing.T) {
	// Tags stripped, surrounding spaces (part of the edit) preserved.
	if got := sanitizeReplacementText(" <b>tebal</b> kata "); got != " tebal kata " {
		t.Fatalf("sanitize = %q", got)
	}
	if got := sanitizeReplacementText("<script>alert(1)</script>aman"); got != "aman" {
		t.Fatalf("script sanitize = %q", got)
	}
	if got := sanitizeReplacementText("biasa saja."); got != "biasa saja." {
		t.Fatalf("plain replacement changed: %q", got)
	}
}
