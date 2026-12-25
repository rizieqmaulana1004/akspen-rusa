package migrate_test

// Migration 000026 (dev synopsis cleanup) against real PostgreSQL
// (TEST_DATABASE_URL, own schema like the app package). Without
// TEST_DATABASE_URL it skips with a clear message.

import (
	"context"
	"net/url"
	"os"
	"strings"
	"testing"

	"github.com/jackc/pgx/v5/pgxpool"

	"novelovia/backend/internal/migrate"
	"novelovia/backend/migrations"
)

func testPool(t *testing.T) *pgxpool.Pool {
	t.Helper()
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("TEST_DATABASE_URL not set — skipping migrate integration tests")
	}
	ctx := context.Background()
	boot, err := pgxpool.New(ctx, dsn)
	if err != nil {
		t.Fatalf("connect test DB: %v", err)
	}
	if _, err := boot.Exec(ctx,
		`DROP SCHEMA IF EXISTS novelovia_migrate_test CASCADE;
		 CREATE SCHEMA novelovia_migrate_test`); err != nil {
		boot.Close()
		t.Fatalf("reset test schema: %v", err)
	}
	boot.Close()

	parsed, err := url.Parse(dsn)
	if err != nil {
		t.Fatalf("parse TEST_DATABASE_URL: %v", err)
	}
	q := parsed.Query()
	q.Set("search_path", "novelovia_migrate_test,public")
	parsed.RawQuery = q.Encode()
	pool, err := pgxpool.New(ctx, parsed.String())
	if err != nil {
		t.Fatalf("connect schema DB: %v", err)
	}
	t.Cleanup(pool.Close)
	if _, err := migrate.Up(ctx, pool); err != nil {
		t.Fatalf("migrate up: %v", err)
	}
	return pool
}

// Broken dev rows are cleaned/rewritten, a real novel is never
// touched (even with a dev- slug and a fingerprint phrase in its
// synopsis), and re-running the migration changes nothing.
func TestDevSynopsisCleanup000026(t *testing.T) {
	pool := testPool(t)
	ctx := context.Background()

	var authorID string
	if err := pool.QueryRow(ctx,
		`INSERT INTO users (display_name, email, role, is_dev_seed)
		 VALUES ('Dev Author', 'dev.author99@dev.novelovia.local', 'author', true)
		 RETURNING id::text`).Scan(&authorID); err != nil {
		t.Fatalf("insert dev author: %v", err)
	}
	var realAuthorID string
	if err := pool.QueryRow(ctx,
		`INSERT INTO users (display_name, email, role)
		 VALUES ('Real Author', 'real@example.com', 'author')
		 RETURNING id::text`).Scan(&realAuthorID); err != nil {
		t.Fatalf("insert real author: %v", err)
	}

	oldID := "Ketika Ilham kembali ke Solo, tiket kereta muncul lagi dan menyeret janji lama ke permukaan. Hanya Laras yang tahu kenapa benda itu disembunyikan."
	oldEN := "Maya never planned to stay in Lisbon. Then a train ticket appeared, Maya started asking questions, and leaving became the one thing neither of them could do."
	dup := "Sinopsis dev yang sama persis untuk dua novel berbeda, cukup panjang untuk lolos dari aturan terlalu pendek."
	selfDup := "Sebuah sinopsis yang terduplikasi utuh di dalam barisnya sendiri karena generator lama."
	rows := []struct {
		slug, title, lang, synopsis, author string
		dev                                 bool
	}{
		{"dev-old-id", "Janji di Solo", "id", oldID, authorID, true},
		{"dev-old-en", "The Lisbon Ticket", "en", oldEN, authorID, true},
		{"dev-dup-a", "Duplikat A", "id", dup, authorID, true},
		{"dev-dup-b", "Duplikat B", "id", dup, authorID, true},
		{"dev-self-dup", "Gema Sendiri", "id", selfDup + " " + selfDup, authorID, true},
		{"dev-artifact", "Artefak", "id",
			"Sinopsis dengan artefak %!s(MISSING) di tengah dan ekor rusak. %!(EXTRA string=Laras)",
			authorID, true},
		{"dev-empty", "Kosong", "id", "", authorID, true},
		{"dev-fresh", "Segar", "id",
			"Ketika Nara kembali ke Bandung, kabar soal foto lama beredar lagi. Sebuah kisah tentang pulang dan berani memulai lagi.",
			authorID, true},
		// Real novel: dev- slug AND fingerprint phrase, but not
		// is_dev_seed — must survive byte-for-byte.
		{"dev-real-novel", "Novel Asli", "id", oldID, realAuthorID, false},
	}
	for _, r := range rows {
		if _, err := pool.Exec(ctx,
			`INSERT INTO novels (slug, title, author_id, genre, language,
			                     synopsis, status, is_dev_seed, is_public)
			 VALUES ($1, $2, $3, 'romance', $4, $5, 'ongoing', $6, true)`,
			r.slug, r.title, r.author, r.lang, r.synopsis, r.dev); err != nil {
			t.Fatalf("insert %s: %v", r.slug, err)
		}
	}

	upSQL, err := migrations.Files.ReadFile("000026_dev_synopsis_cleanup.up.sql")
	if err != nil {
		t.Fatalf("read 000026: %v", err)
	}
	snapshot := func() map[string]string {
		out := map[string]string{}
		rs, err := pool.Query(ctx, `SELECT slug, synopsis FROM novels`)
		if err != nil {
			t.Fatalf("snapshot: %v", err)
		}
		defer rs.Close()
		for rs.Next() {
			var slug, synopsis string
			if err := rs.Scan(&slug, &synopsis); err != nil {
				t.Fatalf("snapshot scan: %v", err)
			}
			out[slug] = synopsis
		}
		return out
	}

	if _, err := pool.Exec(ctx, string(upSQL)); err != nil {
		t.Fatalf("apply 000026: %v", err)
	}
	got := snapshot()

	// Real novel untouched; fresh dev synopsis untouched.
	if got["dev-real-novel"] != oldID {
		t.Errorf("real novel synopsis rewritten: %q", got["dev-real-novel"])
	}
	if !strings.HasPrefix(got["dev-fresh"], "Ketika Nara kembali ke Bandung") {
		t.Errorf("fresh dev synopsis rewritten: %q", got["dev-fresh"])
	}
	// Old-template blurbs rewritten, in the novel's language,
	// mentioning its title, with no fingerprint left.
	for slug, title := range map[string]string{
		"dev-old-id": "Janji di Solo", "dev-old-en": "The Lisbon Ticket",
		"dev-empty": "Kosong",
	} {
		if !strings.Contains(got[slug], title) {
			t.Errorf("%s synopsis does not mention title: %q", slug, got[slug])
		}
	}
	// Exact duplicates: first by slug keeps text, second rewritten.
	if got["dev-dup-a"] != dup {
		t.Errorf("dev-dup-a changed: %q", got["dev-dup-a"])
	}
	if got["dev-dup-b"] == dup || !strings.Contains(got["dev-dup-b"], "Duplikat B") {
		t.Errorf("dev-dup-b not rewritten: %q", got["dev-dup-b"])
	}
	// Self-duplication collapsed to one copy.
	if got["dev-self-dup"] != selfDup {
		t.Errorf("dev-self-dup = %q, want single copy", got["dev-self-dup"])
	}
	// Artifacts stripped, prose kept.
	if strings.Contains(got["dev-artifact"], "%!") ||
		!strings.Contains(got["dev-artifact"], "Sinopsis dengan artefak") {
		t.Errorf("dev-artifact not cleaned: %q", got["dev-artifact"])
	}
	// No dev synopsis is empty, artifact-bearing, fingerprint, or
	// duplicated after cleanup.
	seen := map[string]string{}
	for _, r := range rows {
		if !r.dev {
			continue
		}
		s := got[r.slug]
		if len(strings.TrimSpace(s)) < 20 {
			t.Errorf("%s synopsis too short after cleanup: %q", r.slug, s)
		}
		for _, bad := range []string{"%!", "menyeret janji lama ke permukaan",
			"never planned to stay"} {
			if strings.Contains(s, bad) {
				t.Errorf("%s synopsis still contains %q: %q", r.slug, bad, s)
			}
		}
		if prev, dup := seen[s]; dup {
			t.Errorf("synopsis duplicated after cleanup: %s and %s", prev, r.slug)
		}
		seen[s] = r.slug
	}

	// Idempotent: second run changes nothing at all.
	if _, err := pool.Exec(ctx, string(upSQL)); err != nil {
		t.Fatalf("re-apply 000026: %v", err)
	}
	again := snapshot()
	for slug, s := range got {
		if again[slug] != s {
			t.Errorf("000026 not idempotent for %s:\n first: %q\nsecond: %q", slug, s, again[slug])
		}
	}
}

// Migration 000027: the shapes 000026 missed — "Di Rani tidak
// pernah…" opening + duplicated sentence ("Harapan dan Luka"),
// lowercase sentence starts from the object-initial template, a
// broken original-seed (non-dev) synopsis — repaired; a real novel
// and a fresh dev synopsis untouched; idempotent.
func TestSeedSynopsisRepair000027(t *testing.T) {
	pool := testPool(t)
	ctx := context.Background()

	mkUser := func(name, email string, dev bool) string {
		var id string
		if err := pool.QueryRow(ctx,
			`INSERT INTO users (display_name, email, role, is_dev_seed)
			 VALUES ($1, $2, 'author', $3) RETURNING id::text`,
			name, email, dev).Scan(&id); err != nil {
			t.Fatalf("insert user %s: %v", email, err)
		}
		return id
	}
	devAuthor := mkUser("Dev Author", "dev.author98@dev.novelovia.local", true)
	realAuthor := mkUser("Real Author", "real27@example.com", false)

	harapan := "Di Rani tidak pernah menyangka kepulangannya ke Bogor akan membuka luka lama. " +
		"Sebuah kisah tentang harapan yang tumbuh di antara luka. " +
		"Sebuah kisah tentang harapan yang tumbuh di antara luka."
	lowercase := "Laras sudah bersumpah urusannya dengan Yogyakarta selesai. " +
		"tiket kereta ternyata berpendapat lain. Pulang adalah tempat yang paling sulit ditinggalkan."
	dupSentence := "Rani pulang ke Bogor membawa foto lama. " +
		"Setiap bab membuka lapisan baru. Setiap bab membuka lapisan baru. " +
		"Sebuah kisah tentang berani memulai lagi."
	fresh := "Ketika Nara kembali ke Bandung, kabar soal foto lama beredar lagi. " +
		"Sebuah kisah tentang pulang dan berani memulai lagi."
	rows := []struct {
		slug, title, synopsis, author string
		dev                           bool
	}{
		{"dev-harapan-dan-luka", "Harapan dan Luka", harapan, devAuthor, true},
		{"dev-lowercase", "Penjaga Rindu", lowercase, devAuthor, true},
		{"dev-dup-sentence", "Pulang", dupSentence, devAuthor, true},
		{"dev-fresh27", "Segar", fresh, devAuthor, true},
		// Dev slug + dev author but marker missed (pre-000021 row).
		{"dev-unmarked", "Tanpa Penanda", harapan, devAuthor, false},
		// Real novel with the exact broken text: never touched.
		{"dev-real27", "Novel Asli", harapan, realAuthor, false},
	}
	for _, r := range rows {
		if _, err := pool.Exec(ctx,
			`INSERT INTO novels (slug, title, author_id, genre, language,
			                     synopsis, status, is_dev_seed, is_public)
			 VALUES ($1, $2, $3, 'drama', 'id', $4, 'ongoing', $5, true)`,
			r.slug, r.title, r.author, r.synopsis, r.dev); err != nil {
			t.Fatalf("insert %s: %v", r.slug, err)
		}
	}
	// Break an original seed novel (non-dev) the same way; 000027
	// must restore its canonical 000002 synopsis.
	if _, err := pool.Exec(ctx,
		`UPDATE novels SET synopsis = $1 WHERE slug = 'menara-kertas'`,
		"Di Hendra tidak pernah menyangka menara itu menyimpan kebohongan. "+
			"Di Hendra tidak pernah menyangka menara itu menyimpan kebohongan."); err != nil {
		t.Fatalf("break original seed: %v", err)
	}

	upSQL, err := migrations.Files.ReadFile("000027_seed_synopsis_repair.up.sql")
	if err != nil {
		t.Fatalf("read 000027: %v", err)
	}
	snapshot := func() map[string]string {
		out := map[string]string{}
		rs, err := pool.Query(ctx, `SELECT slug, synopsis FROM novels`)
		if err != nil {
			t.Fatalf("snapshot: %v", err)
		}
		defer rs.Close()
		for rs.Next() {
			var slug, synopsis string
			if err := rs.Scan(&slug, &synopsis); err != nil {
				t.Fatalf("snapshot scan: %v", err)
			}
			out[slug] = synopsis
		}
		return out
	}
	if _, err := pool.Exec(ctx, string(upSQL)); err != nil {
		t.Fatalf("apply 000027: %v", err)
	}
	got := snapshot()

	// Harapan dan Luka: rewritten, title mentioned, no broken
	// opening, no duplicated sentence.
	h := got["dev-harapan-dan-luka"]
	if strings.HasPrefix(h, "Di Rani") || !strings.Contains(h, "Harapan dan Luka") {
		t.Errorf("dev-harapan-dan-luka not repaired: %q", h)
	}
	// Unmarked dev row (dev slug + dev author) repaired too, and
	// not identical to the marked one's rewrite.
	if strings.HasPrefix(got["dev-unmarked"], "Di Rani") ||
		got["dev-unmarked"] == h {
		t.Errorf("dev-unmarked not repaired distinctly: %q", got["dev-unmarked"])
	}
	// Lowercase sentence start capitalized, prose otherwise kept.
	if !strings.Contains(got["dev-lowercase"], "selesai. Tiket kereta ternyata") {
		t.Errorf("dev-lowercase not capitalized: %q", got["dev-lowercase"])
	}
	// Duplicated sentence removed once, rest preserved.
	if strings.Count(got["dev-dup-sentence"], "Setiap bab membuka lapisan baru") != 1 ||
		!strings.HasPrefix(got["dev-dup-sentence"], "Rani pulang ke Bogor") {
		t.Errorf("dev-dup-sentence not deduped: %q", got["dev-dup-sentence"])
	}
	// Fresh dev synopsis and the real novel untouched byte-for-byte.
	if got["dev-fresh27"] != fresh {
		t.Errorf("fresh dev synopsis rewritten: %q", got["dev-fresh27"])
	}
	if got["dev-real27"] != harapan {
		t.Errorf("real novel synopsis rewritten: %q", got["dev-real27"])
	}
	// Original seed restored to canonical text; the other six
	// original synopses are clean (no broken shapes anywhere in
	// the original seed).
	wantMenara := "Setiap lantai menara itu menyimpan satu kebohongan, dan penjaga arsipnya baru saja menghilang tanpa jejak."
	if got["menara-kertas"] != wantMenara {
		t.Errorf("menara-kertas = %q, want canonical %q", got["menara-kertas"], wantMenara)
	}
	for _, slug := range []string{
		"senja-di-pelabuhan-sunda", "surat-untuk-nirmala", "arsitek-hujan",
		"gema-lembah-anai", "peron-terakhir-pukul-enam", "tinta-di-tengah-malam",
	} {
		s := got[slug]
		if len(strings.TrimSpace(s)) < 20 || strings.Contains(s, "%!") ||
			strings.HasPrefix(s, "Di ") && strings.Contains(s, "tidak pernah") {
			t.Errorf("original seed %s synopsis broken: %q", slug, s)
		}
	}
	// No scoped synopsis keeps a duplicated sentence.
	for slug, s := range got {
		if slug == "dev-real27" {
			continue
		}
		seen := map[string]bool{}
		for _, sentence := range strings.Split(s, ". ") {
			sentence = strings.TrimSpace(strings.TrimSuffix(sentence, "."))
			if sentence != "" && seen[sentence] {
				t.Errorf("%s still has duplicated sentence %q in %q", slug, sentence, s)
			}
			seen[sentence] = true
		}
	}

	// Idempotent: second run changes nothing at all.
	if _, err := pool.Exec(ctx, string(upSQL)); err != nil {
		t.Fatalf("re-apply 000027: %v", err)
	}
	again := snapshot()
	for slug, s := range got {
		if again[slug] != s {
			t.Errorf("000027 not idempotent for %s:\n first: %q\nsecond: %q", slug, s, again[slug])
		}
	}
}
