package app

// Unit tests (no database) for the studio-tools text helpers:
// find & replace segment skipping, export plain-text rendering,
// streak math, and id-list validation.

import (
	"strings"
	"testing"
	"time"
)

func TestFindReplaceBodySkipsTokensAndBoxes(t *testing.T) {
	body := "Nirmala pergi. [[bible:abc|Nirmala]] dan [[bible:def]] Nirmala.\n" +
		`::chat:: {"b":[{"f":"Nirmala","t":"Halo Nirmala"}]}` + "\n" +
		`::status:: {"n":"Nirmala","lv":12,"s":[{"k":"HP","v":80,"m":100}]}` + "\n" +
		"Nirmala lagi"
	out, count := findReplaceBody(body, "Nirmala", "Sari")
	if count != 3 {
		t.Fatalf("count = %d, want 3 (prose only)\n%s", count, out)
	}
	for _, want := range []string{
		"Sari pergi.", "[[bible:abc|Nirmala]]", "[[bible:def]] Sari.",
		`"f":"Nirmala"`, `"t":"Halo Nirmala"`, `"n":"Nirmala"`, "Sari lagi",
	} {
		if !strings.Contains(out, want) {
			t.Fatalf("output missing %q:\n%s", want, out)
		}
	}
	// Deletion (empty replace) and no-match cases.
	if out, count := findReplaceBody("aXbXc", "X", ""); out != "abc" || count != 2 {
		t.Fatalf("delete: %q count %d", out, count)
	}
	if _, count := findReplaceBody("halo", "xyz", "q"); count != 0 {
		t.Fatalf("no-match count = %d", count)
	}
	// Case-sensitive by contract.
	if _, count := findReplaceBody("Nirmala nirmala", "nirmala", "sari"); count != 1 {
		t.Fatalf("case-sensitive count = %d, want 1", count)
	}
}

func TestPlainChapterBodyExport(t *testing.T) {
	names := map[string]string{"abc": "Nirmala"}
	body := "## Judul Bagian\n\n" +
		"[[bible:abc|Nirmala]] bertemu [[bible:abc]] dan [[bible:unknown]].\n" +
		"**Tebal** dan *miring* serta [tautan](https://example.com).\n" +
		`::dokumen:: {"t":"Kontrak","l":["Pasal 1","Pasal 2"]}` + "\n" +
		`::chat:: {"b":[{"f":"Raka","t":"Halo"},{"t":"tanpa nama"}]}` + "\n" +
		`::status:: {"n":"Raka","lv":12,"t":"Ksatria Api","s":[{"k":"HP","v":80,"m":100},{"k":"STR","v":45}]}`
	txt := plainChapterBody(body, names, false)
	for _, want := range []string{
		"Judul Bagian", "Nirmala bertemu Nirmala dan .",
		"Tebal dan miring serta tautan.",
		"Kontrak\nPasal 1\nPasal 2", "Raka: Halo\ntanpa nama",
		// Status sheet exports as readable lines, not raw JSON.
		"Raka Lv. 12 Ksatria Api\nHP 80/100\nSTR 45",
	} {
		if !strings.Contains(txt, want) {
			t.Fatalf("txt missing %q:\n%s", want, txt)
		}
	}
	for _, banned := range []string{"[[bible", "::chat::", "::dokumen::", "::status::", "**"} {
		if strings.Contains(txt, banned) {
			t.Fatalf("txt still contains %q:\n%s", banned, txt)
		}
	}
	md := plainChapterBody(body, names, true)
	if !strings.Contains(md, "## Judul Bagian") ||
		!strings.Contains(md, "**Tebal**") ||
		!strings.Contains(md, "Raka Lv. 12 Ksatria Api\nHP 80/100\nSTR 45") ||
		strings.Contains(md, "[[bible") ||
		strings.Contains(md, "::status::") {
		t.Fatalf("md rendering wrong:\n%s", md)
	}
}

func TestStreakDays(t *testing.T) {
	today := time.Date(2026, 12, 13, 0, 0, 0, 0, time.UTC)
	day := func(offset int) time.Time { return today.AddDate(0, 0, offset) }
	cases := []struct {
		days []time.Time
		want int
	}{
		{nil, 0},
		{[]time.Time{day(0)}, 1},
		{[]time.Time{day(0), day(-1), day(-2)}, 3},
		{[]time.Time{day(-1), day(-2)}, 2},         // today not yet written
		{[]time.Time{day(-2), day(-3)}, 0},         // full day missed
		{[]time.Time{day(0), day(-2), day(-3)}, 1}, // gap breaks it
	}
	for i, c := range cases {
		if got := streakDays(c.days, today); got != c.want {
			t.Fatalf("case %d: streak = %d, want %d", i, got, c.want)
		}
	}
}

func TestValidateChapterIDs(t *testing.T) {
	good := "123e4567-e89b-12d3-a456-426614174000"
	other := "123e4567-e89b-12d3-a456-426614174001"
	if !validateChapterIDs([]string{good, other}) {
		t.Fatal("valid ids rejected")
	}
	for _, bad := range [][]string{
		nil, {}, {good, good}, {"bukan-uuid"}, {""},
	} {
		if validateChapterIDs(bad) {
			t.Fatalf("invalid ids accepted: %v", bad)
		}
	}
}
