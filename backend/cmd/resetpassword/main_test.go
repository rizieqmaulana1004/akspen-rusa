package main

import (
	"bytes"
	"context"
	"os"
	"strings"
	"testing"

	"github.com/jackc/pgx/v5/pgxpool"
	"golang.org/x/crypto/bcrypt"
)

func TestValidatePassword(t *testing.T) {
	for _, bad := range []string{"", "short", strings.Repeat("x", 73)} {
		if err := validatePassword(bad); err == nil {
			t.Fatalf("password len %d must be rejected", len(bad))
		}
	}
	for _, good := range []string{"12345678", strings.Repeat("x", 72)} {
		if err := validatePassword(good); err != nil {
			t.Fatalf("password len %d must pass: %v", len(good), err)
		}
	}
}

func TestReadPasswordPiped(t *testing.T) {
	var out bytes.Buffer
	got, err := readPassword(strings.NewReader("rahasia-baru-123\r\n"), &out)
	if err != nil {
		t.Fatal(err)
	}
	if got != "rahasia-baru-123" {
		t.Fatalf("got %q", got)
	}
	if strings.Contains(out.String(), "rahasia") {
		t.Fatal("password must never be printed")
	}
}

// Integration: real PostgreSQL via TEST_DATABASE_URL (same gate as
// internal/app tests). Uses a scratch schema with the minimal
// tables the command touches.
func TestResetPasswordIntegration(t *testing.T) {
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("TEST_DATABASE_URL not set — skipping resetpassword integration test")
	}
	ctx := context.Background()
	pool, err := pgxpool.New(ctx, dsn)
	if err != nil {
		t.Fatal(err)
	}
	defer pool.Close()
	if _, err := pool.Exec(ctx, `DROP SCHEMA IF EXISTS resetpw_test CASCADE;
		CREATE SCHEMA resetpw_test;
		CREATE TABLE resetpw_test.users (
			id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
			email TEXT UNIQUE NOT NULL,
			password_hash TEXT,
			role TEXT NOT NULL DEFAULT 'reader',
			updated_at TIMESTAMPTZ NOT NULL DEFAULT now());
		CREATE TABLE resetpw_test.refresh_tokens (
			id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
			user_id UUID NOT NULL REFERENCES resetpw_test.users(id),
			revoked_at TIMESTAMPTZ,
			revoked_reason TEXT);
		CREATE TABLE resetpw_test.password_reset_tokens (
			id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
			user_id UUID NOT NULL REFERENCES resetpw_test.users(id),
			used_at TIMESTAMPTZ);`); err != nil {
		t.Fatal(err)
	}
	defer pool.Exec(ctx, `DROP SCHEMA IF EXISTS resetpw_test CASCADE`)

	// Point the command's unqualified queries at the scratch schema
	// via a dedicated pool whose connections set search_path.
	cfg2, err := pgxpool.ParseConfig(dsn)
	if err != nil {
		t.Fatal(err)
	}
	cfg2.ConnConfig.RuntimeParams["search_path"] = "resetpw_test"
	testPool, err := pgxpool.NewWithConfig(ctx, cfg2)
	if err != nil {
		t.Fatal(err)
	}
	defer testPool.Close()

	var userID string
	if err := testPool.QueryRow(ctx,
		`INSERT INTO users (email, password_hash, role)
		 VALUES ('admin@novelovia.com', 'old-hash', 'super_admin') RETURNING id::text`).
		Scan(&userID); err != nil {
		t.Fatal(err)
	}
	if _, err := testPool.Exec(ctx,
		`INSERT INTO refresh_tokens (user_id) VALUES ($1), ($1)`, userID); err != nil {
		t.Fatal(err)
	}
	if _, err := testPool.Exec(ctx,
		`INSERT INTO password_reset_tokens (user_id) VALUES ($1)`, userID); err != nil {
		t.Fatal(err)
	}

	role, revoked, err := resetPassword(ctx, testPool, "admin@novelovia.com", "password-baru-456")
	if err != nil {
		t.Fatal(err)
	}
	if role != "super_admin" || revoked != 2 {
		t.Fatalf("role=%s revoked=%d", role, revoked)
	}
	var hash string
	if err := testPool.QueryRow(ctx,
		`SELECT password_hash FROM users WHERE id = $1`, userID).Scan(&hash); err != nil {
		t.Fatal(err)
	}
	if err := bcrypt.CompareHashAndPassword([]byte(hash), []byte("password-baru-456")); err != nil {
		t.Fatalf("new password does not verify: %v", err)
	}
	var liveSessions, liveResetTokens int
	if err := testPool.QueryRow(ctx,
		`SELECT count(*) FROM refresh_tokens WHERE user_id = $1 AND revoked_at IS NULL`,
		userID).Scan(&liveSessions); err != nil {
		t.Fatal(err)
	}
	if err := testPool.QueryRow(ctx,
		`SELECT count(*) FROM password_reset_tokens WHERE user_id = $1 AND used_at IS NULL`,
		userID).Scan(&liveResetTokens); err != nil {
		t.Fatal(err)
	}
	if liveSessions != 0 || liveResetTokens != 0 {
		t.Fatalf("liveSessions=%d liveResetTokens=%d, want 0/0", liveSessions, liveResetTokens)
	}
	if _, _, err := resetPassword(ctx, testPool, "tidak-ada@novelovia.com", "password-baru-456"); err == nil {
		t.Fatal("unknown email must error")
	}
}
