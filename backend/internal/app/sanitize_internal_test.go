package app

// Unit tests (no database) for chapter body sanitization, word
// counting, and the "{label} N -" title-prefix strip.

import (
	"strings"
	"testing"
)

func TestSanitizeChapterBody(t *testing.T) {
	cases := []struct{ in, want string }{
		// Dangerous elements go with their content.
		{`Halo <script>alert(1)</script> dunia`, "Halo  dunia"},
		{`Halo <SCRIPT SRC="x">alert(1)</SCRIPT> dunia`, "Halo  dunia"},
		{`A <iframe src="https://evil.example"></iframe> B`, "A  B"},
		{`A <style>body{display:none}</style> B`, "A  B"},
		{`A <script>alert(1)`, "A"},
		// Event handlers / raw tags stripped, prose kept.
		{`<img src="x" onerror="alert(1)">Foto`, "Foto"},
		{`<p>Halo <b>dunia</b>.</p><p>Baris dua.</p>`, "Halo dunia.\n\nBaris dua."},
		{`<a href="javascript:alert(1)" onclick="x()">Klik</a>`, "Klik"},
		{`<!-- komentar <script>x</script> -->Isi`, "Isi"},
		// Markdown and bible tokens survive untouched.
		{"## Judul\n\n**tebal** *miring* > kutip\n\n***\n\n[[bible:123e4567-e89b-12d3-a456-426614174000|Nirmala]] pergi.",
			"## Judul\n\n**tebal** *miring* > kutip\n\n***\n\n[[bible:123e4567-e89b-12d3-a456-426614174000|Nirmala]] pergi."},
		// Comparisons and hearts are prose, not tags.
		{`a < b dan c > d, <3`, `a < b dan c > d, <3`},
		// Boxed text templates survive; raw HTML inside the payload
		// is stripped like prose.
		{`::chat:: {"b":[{"f":"Raka","s":"l","t":"Halo"}]}`,
			`::chat:: {"b":[{"f":"Raka","s":"l","t":"Halo"}]}`},
		{`::dokumen:: {"t":"Kontrak","l":["<b>Pasal</b> 1"]}`,
			`::dokumen:: {"t":"Kontrak","l":["Pasal 1"]}`},
		{`::status:: {"n":"<b>Raka</b>","lv":12,"s":[{"k":"HP","v":80,"m":100}]}`,
			`::status:: {"n":"Raka","lv":12,"s":[{"k":"HP","v":80,"m":100}]}`},
		// Scriptable markdown link targets are neutralized.
		{`[klik](javascript:alert(1))`, `[klik](#alert(1))`},
		{`[klik](https://example.com)`, `[klik](https://example.com)`},
	}
	for _, c := range cases {
		if got := sanitizeChapterBody(c.in); got != c.want {
			t.Errorf("sanitizeChapterBody(%q) = %q, want %q", c.in, got, c.want)
		}
	}
	// Nested reassembly trick: whatever fragment remains must be inert
	// text — no complete tag, no payload.
	nested := sanitizeChapterBody(`<scr<script>ipt>alert(1)</script>Isi`)
	if strings.Contains(nested, "script") || strings.Contains(nested, "alert") ||
		strings.Contains(nested, ">") {
		t.Errorf("nested trick sanitized to %q", nested)
	}
	// No payload marker survives a kitchen-sink body.
	dirty := `<div onclick="x()"><svg onload=alert(1)></svg>` +
		`<form action="https://evil.example"><input></form>Isi bab.</div>`
	clean := sanitizeChapterBody(dirty)
	for _, banned := range []string{"<", "onclick", "onload", "alert", "evil.example"} {
		if strings.Contains(clean, banned) {
			t.Errorf("sanitized %q still contains %q", clean, banned)
		}
	}
	if !strings.Contains(clean, "Isi bab.") {
		t.Errorf("sanitized %q lost the prose", clean)
	}
}

func TestCountChapterWords(t *testing.T) {
	cases := []struct {
		in   string
		want int
	}{
		{"satu dua tiga", 3},
		{"## Judul bab", 2},
		{"> kutipan *** ---", 1},
		{"**tebal** dan *miring*", 3},
		{"[[bible:123e4567-e89b-12d3-a456-426614174000|Nirmala]] pergi", 2},
		{"[[bible:123e4567-e89b-12d3-a456-426614174000]] pergi", 1},
		// Boxed templates count inner text, not JSON keys/punctuation.
		{`::chat:: {"b":[{"f":"Raka","s":"l","t":"Halo dunia"},{"f":"Sinta","s":"r","t":"Hai"}]}`, 5},
		{`::sistem:: {"t":"Level Naik","l":["Kamu sekarang level lima"]}`, 6},
		// Status sheet counts head + stats as rendered ("Raka Lv. 12
		// Ksatria Api HP 80/100 STR 45"), not the JSON payload.
		{`::status:: {"n":"Raka","lv":12,"t":"Ksatria Api","s":[{"k":"HP","v":80,"m":100},{"k":"STR","v":45}]}`, 9},
		// Long keys parse too; no level/title when absent.
		{`::status:: {"name":"Sinta","level":5,"title":"Penyihir","stats":[{"label":"HP","value":40,"max":60}]}`, 6},
		{`::status:: {"n":"Raka","s":[{"k":"HP","v":80.5}]}`, 3},
		// Invalid stats (blank label, non-numeric value, max <= 0)
		// drop like the frontend parser; level clamps/floors.
		{`::status:: {"n":"Raka","lv":12.9,"s":[{"k":"","v":5},{"k":"STR","v":"kuat"},{"k":"AGI","v":7,"m":0}]}`, 5},
		{"", 0},
	}
	for _, c := range cases {
		if got := countChapterWords(c.in); got != c.want {
			t.Errorf("countChapterWords(%q) = %d, want %d", c.in, got, c.want)
		}
	}
}

func TestStripChapterTitlePrefix(t *testing.T) {
	cases := []struct{ in, want string }{
		{"Bab 3 - Awal", "Awal"},
		{"bab 12 - Awal", "Awal"},
		{"Chapter 3 - Awal", "Awal"},
		{"CHAPTER 3: Awal", "Awal"},
		{"Episode 3 - Awal", "Awal"},
		{"Ch 3 - Awal", "Awal"},
		{"Ch. 3 - Awal", "Awal"},
		{"Part 2 – Awal", "Awal"},
		{"Prolog - Awal", "Awal"},
		{"Epilog - Akhir", "Akhir"},
		{"Bab 3 - ", ""},
		// Not prefixes: no dash, or a longer word starting with a label.
		{"Bab 3 Awal", "Bab 3 Awal"},
		{"Babak Baru - Awal", "Babak Baru - Awal"},
		{"Party - Awal", "Party - Awal"},
		{"Awal Baru", "Awal Baru"},
		{"  Bab 3 - Awal  ", "Awal"},
	}
	for _, c := range cases {
		if got := stripChapterTitlePrefix(c.in); got != c.want {
			t.Errorf("stripChapterTitlePrefix(%q) = %q, want %q", c.in, got, c.want)
		}
	}
}

func TestNormalizeChapterLabel(t *testing.T) {
	for _, ok := range []string{"Bab", "Episode", " Ch. ", "Prolog", "Bagian Satu"} {
		if _, valid := normalizeChapterLabel(ok); !valid {
			t.Errorf("normalizeChapterLabel(%q) rejected", ok)
		}
	}
	for _, bad := range []string{"", "   ", strings.Repeat("a", 31), "Bab\n3"} {
		if _, valid := normalizeChapterLabel(bad); valid {
			t.Errorf("normalizeChapterLabel(%q) accepted", bad)
		}
	}
	if label, _ := normalizeChapterLabel("  Episode "); label != "Episode" {
		t.Errorf("label trim = %q", label)
	}
}
