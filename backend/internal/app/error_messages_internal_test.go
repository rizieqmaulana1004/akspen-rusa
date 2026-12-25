package app

// Copy guard: every error code a handler can send must have a human
// Indonesian message, so no client ever falls back to the generic
// retry text for a known failure. Also pins the house terminology
// (Kreator/Koin, no casual trailing "ya").

import (
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"testing"
)

func TestErrorMessagesCoverAllCodes(t *testing.T) {
	codeRe := regexp.MustCompile(`writeError(?:Fields)?\(w, [^,]+, "([a-z_]+)"`)
	files, err := filepath.Glob("*.go")
	if err != nil {
		t.Fatal(err)
	}
	seen := map[string]bool{}
	for _, file := range files {
		if strings.HasSuffix(file, "_test.go") {
			continue
		}
		raw, err := os.ReadFile(file)
		if err != nil {
			t.Fatal(err)
		}
		for _, m := range codeRe.FindAllStringSubmatch(string(raw), -1) {
			seen[m[1]] = true
			if _, ok := errorMessagesID[m[1]]; !ok {
				t.Errorf("%s: error code %q has no message in errorMessagesID", file, m[1])
			}
		}
	}
	if len(seen) < 100 {
		t.Fatalf("only %d error codes found; scan is broken", len(seen))
	}
	for code, msg := range errorMessagesID {
		if strings.TrimSpace(msg) == "" {
			t.Errorf("%s: empty message", code)
		}
		if strings.HasSuffix(msg, " ya.") || strings.Contains(msg, "Creator") ||
			strings.Contains(msg, " creator") || strings.Contains(msg, " koin") {
			t.Errorf("%s: message %q breaks house terminology", code, msg)
		}
	}
}
