package app_test

// Title cap over HTTP: create and patch reject >15 words with
// title_too_long; exactly 15 words is accepted.

import (
	"fmt"
	"strings"
	"testing"
	"time"
)

func TestTitleWordCapCreateAndPatch(t *testing.T) {
	setup(t)
	access, _, _ := register(t, "author", "id")
	words := func(n int) string {
		return strings.TrimSpace(strings.Repeat("kata ", n))
	}
	// Unique-ish 15-word title so its slug cannot collide.
	title15 := fmt.Sprintf("%s %d", words(14), time.Now().UnixNano()%1000000)

	// 16 words: rejected on create, nothing stored.
	res := do(t, "POST", "/api/v1/author/novels", access, map[string]any{
		"title": words(16), "genre": "fantasy", "language": "id",
		"synopsis": "Pendek saja.",
	})
	if res.status != 400 || res.body["error"] != "title_too_long" ||
		res.body["words"] != float64(16) || res.body["max_words"] != float64(15) {
		t.Fatalf("create 16-word title: %d %s", res.status, res.raw)
	}

	// Exactly 15 words: accepted.
	res = do(t, "POST", "/api/v1/author/novels", access, map[string]any{
		"title": title15, "genre": "fantasy", "language": "id",
		"synopsis": "Pendek saja.",
	})
	novel, _ := res.body["novel"].(map[string]any)
	slug, _ := novel["slug"].(string)
	if res.status != 201 || slug == "" {
		t.Fatalf("create 15-word title: %d %s", res.status, res.raw)
	}

	// 16 words on patch: rejected; a short title still saves.
	res = do(t, "PATCH", "/api/v1/author/novels/"+slug, access,
		map[string]any{"title": words(16)})
	if res.status != 400 || res.body["error"] != "title_too_long" ||
		res.body["words"] != float64(16) || res.body["max_words"] != float64(15) {
		t.Fatalf("patch 16-word title: %d %s", res.status, res.raw)
	}
	res = do(t, "PATCH", "/api/v1/author/novels/"+slug, access,
		map[string]any{"title": "Judul Pendek"})
	if res.status != 200 {
		t.Fatalf("patch short title: %d %s", res.status, res.raw)
	}
}
