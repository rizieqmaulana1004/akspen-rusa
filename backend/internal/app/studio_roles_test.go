package app

// Unit tests (no database) for the per-role Studio validation
// helpers: slug/entry-id shapes, percent/rounding math, body
// normalizers, and the static warmup list.

import (
	"strings"
	"testing"
)

func TestValidStudioSlug(t *testing.T) {
	for _, slug := range []string{"a", "harapan-dan-luka", "bab-12-final2"} {
		if !validStudioSlug(slug) {
			t.Errorf("validStudioSlug(%q) = false, want true", slug)
		}
	}
	for _, slug := range []string{"", "-abc", "abc-", "Abc", "a b", "a--b",
		"a_b", strings.Repeat("a", 201)} {
		if validStudioSlug(slug) {
			t.Errorf("validStudioSlug(%q) = true, want false", slug)
		}
	}
}

func TestValidEntryID(t *testing.T) {
	if !validEntryID("123e4567-e89b-12d3-a456-426614174000") {
		t.Error("canonical UUID rejected")
	}
	if !validEntryID("123E4567-E89B-12D3-A456-426614174000") {
		t.Error("uppercase UUID rejected")
	}
	for _, id := range []string{"", "abc", "123e4567e89b12d3a456426614174000",
		"123e4567-e89b-12d3-a456-42661417400", // one digit short
		"123e4567-e89b-12d3-a456-4266141740000",
		"'; DROP TABLE editor_notes; --"} {
		if validEntryID(id) {
			t.Errorf("validEntryID(%q) = true, want false", id)
		}
	}
}

func TestPercentOfAndRound2(t *testing.T) {
	cases := []struct {
		part, total int64
		want        float64
	}{
		{0, 0, 0},
		{5, 0, 0},
		{0, 10, 0},
		{1, 4, 25},
		{1, 3, 33.3},
		{2, 3, 66.7},
		{10, 10, 100},
	}
	for _, c := range cases {
		if got := percentOf(c.part, c.total); got != c.want {
			t.Errorf("percentOf(%d, %d) = %v, want %v", c.part, c.total, got, c.want)
		}
	}
	if got := round2(4.666666); got != 4.67 {
		t.Errorf("round2(4.666666) = %v, want 4.67", got)
	}
	if got := round2(0); got != 0 {
		t.Errorf("round2(0) = %v, want 0", got)
	}
}

func TestNormalizeEditorNote(t *testing.T) {
	slug := "  harapan-dan-luka "
	chapter := 3
	ok := editorNoteBody{NovelSlug: &slug, ChapterNumber: &chapter, Body: "  pacing lambat  "}
	if !normalizeEditorNote(&ok) {
		t.Fatal("valid pinned note rejected")
	}
	if *ok.NovelSlug != "harapan-dan-luka" || ok.Body != "pacing lambat" {
		t.Fatalf("note not trimmed: slug=%q body=%q", *ok.NovelSlug, ok.Body)
	}

	plain := editorNoteBody{Body: "catatan umum"}
	if !normalizeEditorNote(&plain) || plain.NovelSlug != nil {
		t.Fatal("unpinned note rejected or gained a slug")
	}

	blankSlug := "   "
	blank := editorNoteBody{NovelSlug: &blankSlug, Body: "x"}
	if !normalizeEditorNote(&blank) || blank.NovelSlug != nil {
		t.Fatal("blank slug should normalize to nil")
	}

	zero := 0
	orphanChapter := 2
	badSlug := "Bukan Slug!"
	for name, body := range map[string]editorNoteBody{
		"empty body":        {Body: "   "},
		"body too long":     {Body: strings.Repeat("a", 5001)},
		"bad slug":          {NovelSlug: &badSlug, Body: "x"},
		"chapter zero":      {NovelSlug: &slug, ChapterNumber: &zero, Body: "x"},
		"chapter w/o novel": {ChapterNumber: &orphanChapter, Body: "x"},
	} {
		b := body
		if normalizeEditorNote(&b) {
			t.Errorf("%s: accepted, want rejected", name)
		}
	}
}

func TestNormalizeGlossaryAndPronunciation(t *testing.T) {
	g := glossaryBody{Source: "  sword ", Target: " pedang ", Note: " senjata "}
	if !normalizeGlossary(&g) || g.Source != "sword" || g.Target != "pedang" {
		t.Fatalf("glossary not normalized: %+v", g)
	}
	for name, body := range map[string]glossaryBody{
		"empty source": {Target: "x"},
		"empty target": {Source: "x"},
		"source long":  {Source: strings.Repeat("a", 201), Target: "x"},
		"note long":    {Source: "x", Target: "y", Note: strings.Repeat("a", 501)},
	} {
		b := body
		if normalizeGlossary(&b) {
			t.Errorf("glossary %s: accepted, want rejected", name)
		}
	}

	p := pronunciationBody{Word: " Elowen ", Reading: " e-lo-wen "}
	if !normalizePronunciation(&p) || p.Word != "Elowen" || p.Reading != "e-lo-wen" {
		t.Fatalf("pronunciation not normalized: %+v", p)
	}
	if normalizePronunciation(&pronunciationBody{Word: "x"}) {
		t.Error("pronunciation without reading accepted")
	}
}

func TestNormalizePortfolio(t *testing.T) {
	ok := portfolioBody{
		Title: " Cover fantasi ", ImageURL: "https://example.com/a.jpg",
		Description: "  cat air ",
	}
	if !normalizePortfolio(&ok) || ok.Title != "Cover fantasi" {
		t.Fatalf("valid portfolio rejected: %+v", ok)
	}
	// Default Pribadi (000090, audit Area C): gambar baru tidak
	// bocor publik tanpa pilihan pemilik.
	if ok.Visibility != "private" {
		t.Fatalf("default visibility = %q, want private", ok.Visibility)
	}
	for _, v := range []string{"public", "commission", "private"} {
		b := portfolioBody{Title: "x", ImageURL: "https://example.com/a.jpg", Visibility: v}
		if !normalizePortfolio(&b) {
			t.Errorf("visibility %s rejected", v)
		}
	}
	for name, body := range map[string]portfolioBody{
		"empty title":    {ImageURL: "https://example.com/a.jpg"},
		"http url":       {Title: "x", ImageURL: "http://example.com/a.jpg"},
		"javascript url": {Title: "x", ImageURL: "javascript:alert(1)"},
		"relative url":   {Title: "x", ImageURL: "/uploads/a.jpg"},
		"hostless url":   {Title: "x", ImageURL: "https:///a.jpg"},
		"desc too long":  {Title: "x", ImageURL: "https://example.com/a.jpg", Description: strings.Repeat("a", 2001)},
		"title too long": {Title: strings.Repeat("a", 201), ImageURL: "https://example.com/a.jpg"},
		"bad visibility": {Title: "x", ImageURL: "https://example.com/a.jpg", Visibility: "everyone"},
	} {
		b := body
		if normalizePortfolio(&b) {
			t.Errorf("portfolio %s: accepted, want rejected", name)
		}
	}
}

func TestNormalizeVoiceSession(t *testing.T) {
	def := voiceSessionBody{Minutes: 45}
	if !normalizeVoiceSession(&def) || def.Kind != "recording" {
		t.Fatalf("default kind not recording: %+v", def)
	}
	ref := "  proyek-audiobook-1 "
	warm := voiceSessionBody{Kind: "warmup", ProjectRef: &ref, Minutes: 10}
	if !normalizeVoiceSession(&warm) || *warm.ProjectRef != "proyek-audiobook-1" {
		t.Fatalf("warmup session rejected: %+v", warm)
	}
	blankRef := " "
	blank := voiceSessionBody{ProjectRef: &blankRef, Minutes: 5}
	if !normalizeVoiceSession(&blank) || blank.ProjectRef != nil {
		t.Fatal("blank project_ref should normalize to nil")
	}
	for name, body := range map[string]voiceSessionBody{
		"bad kind":     {Kind: "karaoke", Minutes: 10},
		"zero minutes": {Minutes: 0},
		"over a day":   {Minutes: 1441},
		"notes long":   {Minutes: 10, Notes: strings.Repeat("a", 2001)},
	} {
		b := body
		if normalizeVoiceSession(&b) {
			t.Errorf("voice session %s: accepted, want rejected", name)
		}
	}
}

func TestVoiceWarmupsWellFormed(t *testing.T) {
	if len(voiceWarmups) == 0 {
		t.Fatal("warmup list is empty")
	}
	seen := map[string]bool{}
	for _, w := range voiceWarmups {
		if w.ID == "" || seen[w.ID] {
			t.Errorf("warmup id %q empty or duplicated", w.ID)
		}
		seen[w.ID] = true
		if w.TitleID == "" || w.TitleEN == "" ||
			w.InstructionsID == "" || w.InstructionsEN == "" {
			t.Errorf("warmup %q missing bilingual text", w.ID)
		}
		if w.Minutes < 1 || w.Minutes > 30 {
			t.Errorf("warmup %q minutes %d out of range", w.ID, w.Minutes)
		}
		// A logged warmup must pass session validation as-is.
		if !normalizeVoiceSession(&voiceSessionBody{Kind: "warmup", Minutes: w.Minutes}) {
			t.Errorf("warmup %q minutes rejected by session validation", w.ID)
		}
	}
}
