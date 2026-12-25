package app_test

// Synopsis cap over HTTP: create and patch reject >200 words with
// synopsis_too_long; exactly 200 words is accepted.

import (
	"fmt"
	"strings"
	"testing"
	"time"
)

func TestSynopsisWordCapCreateAndPatch(t *testing.T) {
	setup(t)
	access, _, _ := register(t, "author", "id")
	words := func(n int) string {
		return strings.TrimSpace(strings.Repeat("kata ", n))
	}
	title := fmt.Sprintf("Sinopsis Batas %d", time.Now().UnixNano()%1000000)

	// 201 words: rejected on create, nothing stored.
	res := do(t, "POST", "/api/v1/author/novels", access, map[string]any{
		"title": title, "genre": "fantasy", "language": "id",
		"synopsis": words(201),
	})
	if res.status != 400 || res.body["error"] != "synopsis_too_long" ||
		res.body["words"] != float64(201) || res.body["max_words"] != float64(200) {
		t.Fatalf("create 201-word synopsis: %d %s", res.status, res.raw)
	}

	// Exactly 200 words: accepted.
	res = do(t, "POST", "/api/v1/author/novels", access, map[string]any{
		"title": title, "genre": "fantasy", "language": "id",
		"synopsis": words(200),
	})
	novel, _ := res.body["novel"].(map[string]any)
	slug, _ := novel["slug"].(string)
	if res.status != 201 || slug == "" {
		t.Fatalf("create 200-word synopsis: %d %s", res.status, res.raw)
	}

	// 201 words on patch: rejected; a short synopsis still saves.
	res = do(t, "PATCH", "/api/v1/author/novels/"+slug, access,
		map[string]any{"synopsis": words(201)})
	if res.status != 400 || res.body["error"] != "synopsis_too_long" {
		t.Fatalf("patch 201-word synopsis: %d %s", res.status, res.raw)
	}
	res = do(t, "PATCH", "/api/v1/author/novels/"+slug, access,
		map[string]any{"synopsis": "Pendek saja."})
	if res.status != 200 {
		t.Fatalf("patch short synopsis: %d %s", res.status, res.raw)
	}
}
