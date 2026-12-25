package app

// Scheduled-release sweeper + reading-list text cleaning. The sweeper
// test runs against real PostgreSQL (TEST_DATABASE_URL) in its own
// schema, like the migrate package tests; without it, it skips.

import (
	"context"
	"net/url"
	"os"
	"testing"

	"github.com/jackc/pgx/v5/pgxpool"

	"novelovia/backend/internal/migrate"
)

func TestCleanReadingListText(t *testing.T) {
	cases := []struct {
		raw      string
		max      int
		required bool
		want     string
		ok       bool
	}{
		{"  Favorit   Saya ", 80, true, "Favorit Saya", true},
		{"", 80, true, "", false},
		{"   ", 80, false, "", true},
		{"judul\nbaru\tsekali", 80, true, "judul baru sekali", true},
		{"123456", 5, true, "", false},
		{"12345", 5, true, "12345", true},
	}
	for _, c := range cases {
		got, ok := cleanReadingListText(c.raw, c.max, c.required)
		if got != c.want || ok != c.ok {
			t.Errorf("cleanReadingListText(%q,%d,%v) = %q,%v; want %q,%v",
				c.raw, c.max, c.required, got, ok, c.want, c.ok)
		}
	}
}

func TestScheduledReleaseNotifySweeper(t *testing.T) {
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
		`DROP SCHEMA IF EXISTS novelovia_reader_test CASCADE;
		 CREATE SCHEMA novelovia_reader_test`); err != nil {
		t.Fatalf("reset schema: %v", err)
	}
	boot.Close()
	parsed, err := url.Parse(dsn)
	if err != nil {
		t.Fatalf("parse dsn: %v", err)
	}
	q := parsed.Query()
	q.Set("search_path", "novelovia_reader_test,public")
	parsed.RawQuery = q.Encode()
	pool, err := pgxpool.New(ctx, parsed.String())
	if err != nil {
		t.Fatalf("connect schema: %v", err)
	}
	defer pool.Close()
	if _, err := migrate.Up(ctx, pool); err != nil {
		t.Fatalf("migrate: %v", err)
	}

	var authorID, readerID, novelID string
	err = pool.QueryRow(ctx,
		`INSERT INTO users (display_name, email, role)
		 VALUES ('Penulis Jadwal', 'jadwal-author@test.novelovia.dev', 'author')
		 RETURNING id::text`).Scan(&authorID)
	if err != nil {
		t.Fatalf("seed author: %v", err)
	}
	err = pool.QueryRow(ctx,
		`INSERT INTO users (display_name, email, role)
		 VALUES ('Pembaca Jadwal', 'jadwal-reader@test.novelovia.dev', 'reader')
		 RETURNING id::text`).Scan(&readerID)
	if err != nil {
		t.Fatalf("seed reader: %v", err)
	}
	err = pool.QueryRow(ctx,
		`INSERT INTO novels (slug, title, author_id, genre, language, is_public)
		 VALUES ('novel-jadwal', 'Novel Jadwal', $1, 'fantasy', 'id', true)
		 RETURNING id::text`, authorID).Scan(&novelID)
	if err != nil {
		t.Fatalf("seed novel: %v", err)
	}
	if _, err := pool.Exec(ctx,
		`INSERT INTO library_entries (user_id, novel_id) VALUES ($1, $2)`,
		readerID, novelID); err != nil {
		t.Fatalf("seed library: %v", err)
	}
	// Chapter scheduled in the future, then time passes: simulate by
	// moving scheduled_at into the recent past with the claim column
	// still NULL (exactly the state the sweeper exists for).
	var chapterID string
	err = pool.QueryRow(ctx,
		`INSERT INTO chapters (novel_id, number, title, body, is_published,
		                       scheduled_at, published_at)
		 VALUES ($1, 1, 'Bab Terjadwal', 'isi bab terjadwal', true,
		         now() - interval '5 minutes', now() - interval '5 minutes')
		 RETURNING id::text`, novelID).Scan(&chapterID)
	if err != nil {
		t.Fatalf("seed chapter: %v", err)
	}
	// A stale chapter (scheduled 30 days ago, never claimed) must NOT
	// notify: it went live long ago, a ping now reads as spam.
	if _, err := pool.Exec(ctx,
		`INSERT INTO chapters (novel_id, number, title, body, is_published,
		                       scheduled_at, published_at)
		 VALUES ($1, 2, 'Bab Basi', 'isi bab basi', true,
		         now() - interval '30 days', now() - interval '30 days')`,
		novelID); err != nil {
		t.Fatalf("seed stale chapter: %v", err)
	}

	s := &server{pool: pool}
	claimed, err := s.runScheduledReleaseNotify(ctx)
	if err != nil {
		t.Fatalf("sweep: %v", err)
	}
	if claimed != 1 {
		t.Fatalf("claimed = %d, want 1 (due chapter only)", claimed)
	}
	var notifications int
	if err := pool.QueryRow(ctx,
		`SELECT COUNT(*) FROM notifications
		  WHERE user_id = $1 AND kind = 'chapter_new'
		    AND payload->>'chapter_id' = $2`,
		readerID, chapterID).Scan(&notifications); err != nil {
		t.Fatalf("count notifications: %v", err)
	}
	if notifications != 1 {
		t.Fatalf("reader chapter_new = %d, want 1", notifications)
	}
	// Author never notifies themself.
	if err := pool.QueryRow(ctx,
		`SELECT COUNT(*) FROM notifications WHERE user_id = $1`,
		authorID).Scan(&notifications); err != nil {
		t.Fatalf("count author notifications: %v", err)
	}
	if notifications != 0 {
		t.Fatalf("author notifications = %d, want 0", notifications)
	}
	// Second sweep: claim column set, nothing re-notifies.
	claimed, err = s.runScheduledReleaseNotify(ctx)
	if err != nil {
		t.Fatalf("second sweep: %v", err)
	}
	if claimed != 0 {
		t.Fatalf("second sweep claimed = %d, want 0", claimed)
	}
	if err := pool.QueryRow(ctx,
		`SELECT COUNT(*) FROM notifications WHERE user_id = $1`,
		readerID).Scan(&notifications); err != nil {
		t.Fatalf("recount: %v", err)
	}
	if notifications != 1 {
		t.Fatalf("reader notifications after resweep = %d, want 1", notifications)
	}
}
