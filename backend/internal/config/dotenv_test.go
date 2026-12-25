package config

import (
	"os"
	"path/filepath"
	"sync"
	"testing"
)

func TestParseDotEnvLine(t *testing.T) {
	cases := []struct {
		line      string
		key, want string
		ok        bool
		wantErr   bool
	}{
		{"", "", "", false, false},
		{"# comment", "", "", false, false},
		{"DATABASE_URL=postgres://u:p@host:5432/db", "DATABASE_URL", "postgres://u:p@host:5432/db", true, false},
		{"export PORT=8080", "PORT", "8080", true, false},
		{"  JWT_SECRET = abc123  ", "JWT_SECRET", "abc123", true, false},
		{`JWT_SECRET="quoted value"`, "JWT_SECRET", "quoted value", true, false},
		{"JWT_SECRET='single quoted'", "JWT_SECRET", "single quoted", true, false},
		{`A="line\nbreak"`, "A", "line\nbreak", true, false},
		{"AUTO_MIGRATE=true # turn on", "AUTO_MIGRATE", "true", true, false},
		{"PASS=abc#def", "PASS", "abc#def", true, false},
		{"EMPTY=", "EMPTY", "", true, false},
		{"NO_EQUALS", "", "", false, true},
		{"1BAD=x", "", "", false, true},
		{`A="unterminated`, "", "", false, true},
	}
	for _, c := range cases {
		key, value, ok, err := parseDotEnvLine(c.line)
		if c.wantErr {
			if err == nil {
				t.Errorf("parse %q: want error, got %q=%q", c.line, key, value)
			}
			continue
		}
		if err != nil {
			t.Errorf("parse %q: unexpected error %v", c.line, err)
			continue
		}
		if ok != c.ok || key != c.key || value != c.want {
			t.Errorf("parse %q: got (%q,%q,%v), want (%q,%q,%v)", c.line, key, value, ok, c.key, c.want, c.ok)
		}
	}
}

// resetDotEnvForTest re-arms the once-only loader and restores cwd/env.
func resetDotEnvForTest(t *testing.T, dir string) {
	t.Helper()
	orig, err := os.Getwd()
	if err != nil {
		t.Fatal(err)
	}
	if err := os.Chdir(dir); err != nil {
		t.Fatal(err)
	}
	dotenvOnce = sync.Once{}
	dotenvErr = nil
	t.Cleanup(func() {
		_ = os.Chdir(orig)
		dotenvOnce = sync.Once{}
		dotenvErr = nil
	})
}

func TestLoadDotEnvFromBackendDir(t *testing.T) {
	dir := t.TempDir()
	if err := os.WriteFile(filepath.Join(dir, ".env"),
		[]byte("# local dev\nDATABASE_URL=postgres://from-dotenv/db\nJWT_SECRET=\"dotenv-secret-value-0123456789abcdef\"\nPORT=9090\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	t.Setenv("DATABASE_URL", "")
	os.Unsetenv("DATABASE_URL")
	t.Setenv("JWT_SECRET", "real-env-secret-value-0123456789abcdef")
	t.Setenv("PORT", "")
	os.Unsetenv("PORT")
	resetDotEnvForTest(t, dir)

	cfg, err := Load()
	if err != nil {
		t.Fatal(err)
	}
	if cfg.DatabaseURL != "postgres://from-dotenv/db" {
		t.Errorf("DatabaseURL = %q, want value from .env", cfg.DatabaseURL)
	}
	if cfg.JWTSecret != "real-env-secret-value-0123456789abcdef" {
		t.Errorf("JWTSecret overridden by .env; real env must win")
	}
	if cfg.Port != 9090 {
		t.Errorf("Port = %d, want 9090 from .env", cfg.Port)
	}
}

func TestLoadDotEnvFromRepoRoot(t *testing.T) {
	dir := t.TempDir()
	if err := os.MkdirAll(filepath.Join(dir, "backend"), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, "backend", ".env"),
		[]byte("DATABASE_URL=postgres://from-backend-dotenv/db\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	t.Setenv("DATABASE_URL", "")
	os.Unsetenv("DATABASE_URL")
	resetDotEnvForTest(t, dir)

	u, err := DatabaseURL()
	if err != nil {
		t.Fatal(err)
	}
	if u != "postgres://from-backend-dotenv/db" {
		t.Errorf("DatabaseURL = %q, want backend/.env value", u)
	}
}

func TestLoadDotEnvMissingFileIsFine(t *testing.T) {
	resetDotEnvForTest(t, t.TempDir())
	if err := LoadDotEnv(); err != nil {
		t.Fatalf("missing .env should not error: %v", err)
	}
}
