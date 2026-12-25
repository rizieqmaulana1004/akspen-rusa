package config

import (
	"bufio"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"sync"
)

// dotenvPaths are searched in order, relative to the working directory:
// "./.env" covers running from backend/ (where Maulana put his .env),
// "backend/.env" covers running from the repo root.
var dotenvPaths = []string{".env", filepath.Join("backend", ".env")}

var (
	dotenvOnce sync.Once
	dotenvErr  error
)

// LoadDotEnv loads KEY=VALUE pairs from the first .env files found into
// the process environment. Real environment variables always win: a key
// already present in the environment is never overridden, and between
// files the first value wins. Missing files are fine. It runs at most
// once per process, so cmd entrypoints and Load/DatabaseURL can all
// call it safely.
func LoadDotEnv() error {
	dotenvOnce.Do(func() {
		for _, path := range dotenvPaths {
			if err := loadDotEnvFile(path); err != nil {
				dotenvErr = err
				return
			}
		}
	})
	return dotenvErr
}

func loadDotEnvFile(path string) error {
	f, err := os.Open(path)
	if err != nil {
		if os.IsNotExist(err) {
			return nil
		}
		return fmt.Errorf("read %s: %w", path, err)
	}
	defer f.Close()

	scanner := bufio.NewScanner(f)
	// Connection strings can be long; allow generous lines.
	scanner.Buffer(make([]byte, 0, 64*1024), 1024*1024)
	lineNo := 0
	for scanner.Scan() {
		lineNo++
		key, value, ok, err := parseDotEnvLine(scanner.Text())
		if err != nil {
			return fmt.Errorf("%s:%d: %w", path, lineNo, err)
		}
		if !ok {
			continue
		}
		if _, present := os.LookupEnv(key); present {
			continue // real env (or an earlier .env file) wins
		}
		if err := os.Setenv(key, value); err != nil {
			return fmt.Errorf("%s:%d: set %s: %w", path, lineNo, key, err)
		}
	}
	if err := scanner.Err(); err != nil {
		return fmt.Errorf("read %s: %w", path, err)
	}
	return nil
}

// parseDotEnvLine parses one .env line. ok=false means blank/comment.
// Supports an optional "export " prefix, single/double quoted values,
// and trailing comments on unquoted values ("KEY=value # note"). A '#'
// glued to the value (no space before it) is kept, so passwords and URL
// fragments survive.
func parseDotEnvLine(line string) (key, value string, ok bool, err error) {
	s := strings.TrimSpace(line)
	if s == "" || strings.HasPrefix(s, "#") {
		return "", "", false, nil
	}
	s = strings.TrimPrefix(s, "export ")
	eq := strings.IndexByte(s, '=')
	if eq <= 0 {
		return "", "", false, fmt.Errorf("expected KEY=VALUE")
	}
	key = strings.TrimSpace(s[:eq])
	if !validEnvKey(key) {
		return "", "", false, fmt.Errorf("invalid variable name %q", key)
	}
	raw := strings.TrimSpace(s[eq+1:])
	if len(raw) >= 2 && (raw[0] == '"' || raw[0] == '\'') {
		quote := raw[0]
		end := strings.IndexByte(raw[1:], quote)
		if end < 0 {
			return "", "", false, fmt.Errorf("unterminated quoted value for %s", key)
		}
		value = raw[1 : 1+end]
		if quote == '"' {
			value = unescapeDoubleQuoted(value)
		}
		return key, value, true, nil
	}
	// Unquoted: strip a trailing comment only when separated by space.
	if i := strings.Index(raw, " #"); i >= 0 {
		raw = strings.TrimSpace(raw[:i])
	}
	return key, raw, true, nil
}

func validEnvKey(key string) bool {
	for i, r := range key {
		switch {
		case r == '_' || ('A' <= r && r <= 'Z') || ('a' <= r && r <= 'z'):
		case '0' <= r && r <= '9' && i > 0:
		default:
			return false
		}
	}
	return key != ""
}

func unescapeDoubleQuoted(s string) string {
	var b strings.Builder
	for i := 0; i < len(s); i++ {
		if s[i] == '\\' && i+1 < len(s) {
			switch s[i+1] {
			case 'n':
				b.WriteByte('\n')
			case 'r':
				b.WriteByte('\r')
			case 't':
				b.WriteByte('\t')
			case '"', '\\':
				b.WriteByte(s[i+1])
			default:
				b.WriteByte(s[i])
				continue
			}
			i++
			continue
		}
		b.WriteByte(s[i])
	}
	return b.String()
}
