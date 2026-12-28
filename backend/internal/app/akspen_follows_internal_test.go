package app

// Unit normalisasi worldbuilding + sweeper bab terjadwal AKSPEN
// jatuh tempo (000131). Sweeper butuh PostgreSQL nyata
// (TEST_DATABASE_URL) di skema sendiri; tanpa itu skip.

import (
	"context"
	"encoding/json"
	"net/url"
	"os"
	"strings"
	"testing"

	"github.com/jackc/pgx/v5/pgxpool"

	"novelovia/backend/internal/migrate"
)

func TestNormalizeWorldbuildingBody(t *testing.T) {
	// Kosong -> starter lima bagian kosong.
	out, ok := normalizeDocumentBody("worldbuilding", "")
	if !ok {
		t.Fatal("empty worldbuilding rejected")
	}
	var doc map[string]any
	if err := json.Unmarshal([]byte(out), &doc); err != nil {
		t.Fatalf("starter not JSON: %v", err)
	}
	if doc["format"] != "worldbuilding-v1" {
		t.Fatalf("starter format = %v", doc["format"])
	}
	for _, section := range worldbuildingSections {
		if arr, isArr := doc[section].([]any); !isArr || len(arr) != 0 {
			t.Fatalf("starter section %s = %v", section, doc[section])
		}
	}
	// Objek sebagian: bagian hilang ditambah, kunci ekstra awet.
	out, ok = normalizeDocumentBody("worldbuilding",
		`{"places":[{"name":"Kota Kaca"}],"custom":7}`)
	if !ok || !strings.Contains(out, "Kota Kaca") ||
		!strings.Contains(out, `"custom":7`) ||
		!strings.Contains(out, `"characters":[]`) {
		t.Fatalf("partial worldbuilding: ok=%v out=%s", ok, out)
	}
	// Bagian bukan array ditolak.
	if _, ok := normalizeDocumentBody("worldbuilding",
		`{"maps":"peta.png"}`); ok {
		t.Fatal("non-array section accepted")
	}
	// Teks bebas + array bebas dipertahankan, tidak ditolak.
	out, ok = normalizeDocumentBody("worldbuilding", "dunia tanpa matahari")
	if !ok || !strings.Contains(out, `"notes":"dunia tanpa matahari"`) {
		t.Fatalf("free text worldbuilding: ok=%v out=%s", ok, out)
	}
	out, ok = normalizeDocumentBody("worldbuilding", `[{"name":"Bara"}]`)
	if !ok || !strings.Contains(out, `"items":[{"name":"Bara"}]`) {
		t.Fatalf("array worldbuilding: ok=%v out=%s", ok, out)
	}
	// Alias kind.
	for raw, want := range map[string]string{
		"worldbuilding":     "worldbuilding",
		"World Building":    "worldbuilding",
		"pembangunan-dunia": "worldbuilding",
		"struktur-konflik":  "structure",
		"catatan":           "notes",
		"outline":           "outline",
	} {
		if got := normalizeDocumentKind(raw); got != want {
			t.Errorf("normalizeDocumentKind(%q) = %q, want %q", raw, got, want)
		}
	}
	if !validDocumentFields("worldbuilding", "Dunia", out) {
		t.Fatal("worldbuilding fields rejected")
	}
}

func TestAkspenDueChapterNotifySweeper(t *testing.T) {
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("TEST_DATABASE_URL not set — skipping sweeper test")
	}
	ctx := context.Background()
	boot, err := pgxpool.New(ctx, dsn)
	if err != nil {
		t.Fatalf("connect: %v", err)
	}
	if _, err := boot.Exec(ctx,
		`DROP SCHEMA IF EXISTS novelovia_follow_test CASCADE;
		 CREATE SCHEMA novelovia_follow_test`); err != nil {
		t.Fatalf("reset schema: %v", err)
	}
	boot.Close()
	parsed, err := url.Parse(dsn)
	if err != nil {
		t.Fatalf("parse dsn: %v", err)
	}
	q := parsed.Query()
	q.Set("search_path", "novelovia_follow_test,public")
	parsed.RawQuery = q.Encode()
	pool, err := pgxpool.New(ctx, parsed.String())
	if err != nil {
		t.Fatalf("connect schema: %v", err)
	}
	defer pool.Close()
	if _, err := migrate.Up(ctx, pool); err != nil {
		t.Fatalf("migrate: %v", err)
	}

	var authorID, followerID, novelID string
	if err := pool.QueryRow(ctx,
		`INSERT INTO users (display_name, email, role)
		 VALUES ('Penulis Ikut', 'ikut-author@test.novelovia.dev', 'author')
		 RETURNING id::text`).Scan(&authorID); err != nil {
		t.Fatalf("seed author: %v", err)
	}
	if err := pool.QueryRow(ctx,
		`INSERT INTO users (display_name, email, role)
		 VALUES ('Pengikut', 'ikut-reader@test.novelovia.dev', 'reader')
		 RETURNING id::text`).Scan(&followerID); err != nil {
		t.Fatalf("seed follower: %v", err)
	}
	if err := pool.QueryRow(ctx,
		`INSERT INTO novels (slug, title, author_id, genre, language)
		 VALUES ('novel-ikut', 'Novel Ikut', $1, 'fantasy', 'id')
		 RETURNING id::text`, authorID).Scan(&novelID); err != nil {
		t.Fatalf("seed novel: %v", err)
	}
	if _, err := pool.Exec(ctx,
		`INSERT INTO follows (follower_id, author_id) VALUES ($1, $2)`,
		followerID, authorID); err != nil {
		t.Fatalf("seed follow: %v", err)
	}
	// Self-follow dicegah database juga.
	if _, err := pool.Exec(ctx,
		`INSERT INTO follows (follower_id, author_id) VALUES ($1, $1)`,
		authorID); err == nil {
		t.Fatal("self-follow insert accepted by DB")
	}
	if _, err := pool.Exec(ctx,
		`INSERT INTO akspen_novel_publications (novel_id, status, published_at)
		 VALUES ($1, 'published', now())`, novelID); err != nil {
		t.Fatalf("seed publication: %v", err)
	}
	// Bab 1: terjadwal yang sudah jatuh tempo, belum dinotifikasi.
	var dueID string
	if err := pool.QueryRow(ctx,
		`INSERT INTO chapters (novel_id, number, title, body)
		 VALUES ($1, 1, 'Bab Jatuh Tempo', 'isi bab')
		 RETURNING id::text`, novelID).Scan(&dueID); err != nil {
		t.Fatalf("seed chapter 1: %v", err)
	}
	if _, err := pool.Exec(ctx,
		`INSERT INTO akspen_chapter_publications
		   (chapter_id, novel_id, published_at)
		 VALUES ($1, $2, now() - interval '5 minutes')`,
		dueID, novelID); err != nil {
		t.Fatalf("seed due publication: %v", err)
	}
	// Bab 2: masih terjadwal masa depan, tidak boleh dinotifikasi.
	var futureID string
	if err := pool.QueryRow(ctx,
		`INSERT INTO chapters (novel_id, number, title, body)
		 VALUES ($1, 2, 'Bab Masa Depan', 'isi bab')
		 RETURNING id::text`, novelID).Scan(&futureID); err != nil {
		t.Fatalf("seed chapter 2: %v", err)
	}
	if _, err := pool.Exec(ctx,
		`INSERT INTO akspen_chapter_publications
		   (chapter_id, novel_id, published_at)
		 VALUES ($1, $2, now() + interval '1 hour')`,
		futureID, novelID); err != nil {
		t.Fatalf("seed future publication: %v", err)
	}

	s := &server{pool: pool}
	due, err := s.runAkspenDueChapterNotify(ctx)
	if err != nil {
		t.Fatalf("sweep: %v", err)
	}
	if due != 1 {
		t.Fatalf("due = %d, want 1", due)
	}
	var notifications int
	if err := pool.QueryRow(ctx,
		`SELECT COUNT(*) FROM notifications
		  WHERE user_id = $1 AND kind = 'akspen_chapter_new'
		    AND payload->>'chapter_id' = $2`,
		followerID, dueID).Scan(&notifications); err != nil {
		t.Fatalf("count notifications: %v", err)
	}
	if notifications != 1 {
		t.Fatalf("follower notifications = %d, want 1", notifications)
	}
	// Sapuan kedua: sudah diklaim, tidak ada notifikasi ulang.
	due, err = s.runAkspenDueChapterNotify(ctx)
	if err != nil || due != 0 {
		t.Fatalf("second sweep due=%d err=%v, want 0", due, err)
	}
	// Unpublish (baris terhapus) + publish ulang: klaim baru lolos
	// tapi dedupe per penerima menahan notifikasi kedua.
	if _, err := pool.Exec(ctx,
		`DELETE FROM akspen_chapter_publications WHERE chapter_id = $1`,
		dueID); err != nil {
		t.Fatalf("unpublish: %v", err)
	}
	if _, err := pool.Exec(ctx,
		`INSERT INTO akspen_chapter_publications (chapter_id, novel_id)
		 VALUES ($1, $2)`, dueID, novelID); err != nil {
		t.Fatalf("republish: %v", err)
	}
	s.notifyAkspenChapterPublished(ctx, dueID)
	if err := pool.QueryRow(ctx,
		`SELECT COUNT(*) FROM notifications
		  WHERE user_id = $1 AND kind = 'akspen_chapter_new'`,
		followerID).Scan(&notifications); err != nil {
		t.Fatalf("count after republish: %v", err)
	}
	if notifications != 1 {
		t.Fatalf("after republish notifications = %d, want 1", notifications)
	}
}
