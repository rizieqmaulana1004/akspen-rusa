package app_test

// Flow-audit regressions (2026-12-16): chat lanes for
// reader-accounts-turned-creator, chat history pagination,
// revenue-share translator delivery on non-1-based chapter
// numbering, editor review distinct-chapter cap, and fanfic
// creation against a taken-down original.

import (
	"context"
	"fmt"
	"net/http"
	"strings"
	"testing"
	"time"
)

// A reader account that became an author, and one that took a
// worker capability, are creators for chat: readers may open a
// direct thread to them (previously classification stayed
// "reader" because account_type won, so both directions 403'd).
func TestChatReaderTurnedCreator(t *testing.T) {
	t.Skip("stale Novelovia: fitur warisan ini dimatikan di AKSPEN RUSA (410/dihapus); test integrasi lama tidak lagi sesuai produk")
	setup(t)
	readerAccess, _, _ := register(t, "reader", "id")

	// Reader -> become-author (role=author, account_type=reader).
	authorAccess, _, author := register(t, "reader", "id")
	res := do(t, "POST", "/api/v1/me/become-author", authorAccess,
		map[string]any{})
	if res.status != http.StatusOK {
		t.Fatalf("become-author: %d %s", res.status, res.raw)
	}
	res = do(t, "POST", "/api/v1/chat/direct", readerAccess,
		map[string]any{"user_id": author["id"], "body": "halo penulis"})
	if res.status != http.StatusOK {
		t.Fatalf("reader -> reader-turned-author chat: %d %s",
			res.status, res.raw)
	}
	conv, _ := res.body["conversation"].(map[string]any)
	peer, _ := conv["peer"].(map[string]any)
	if peer["classification"] != "creator" {
		t.Fatalf("peer classification = %v, want creator", peer["classification"])
	}

	// Reader -> capability holder (editor) also works.
	editorAccess, _, editor := register(t, "reader", "id")
	setCapability(t, editorAccess, "editor")
	res = do(t, "POST", "/api/v1/chat/direct", readerAccess,
		map[string]any{"user_id": editor["id"], "body": "halo editor"})
	if res.status != http.StatusOK {
		t.Fatalf("reader -> editor chat: %d %s", res.status, res.raw)
	}

	// And the turned-author can initiate to a plain reader.
	plainAccess, _, plain := register(t, "reader", "id")
	_ = plainAccess
	res = do(t, "POST", "/api/v1/chat/direct", authorAccess,
		map[string]any{"user_id": plain["id"], "body": "makasih sudah baca"})
	if res.status != http.StatusOK {
		t.Fatalf("turned-author -> reader chat: %d %s", res.status, res.raw)
	}
}

// Thread history paginates backwards with ?before= and reports
// has_more, instead of silently dropping messages past one page.
func TestChatHistoryPagination(t *testing.T) {
	t.Skip("stale Novelovia: fitur warisan ini dimatikan di AKSPEN RUSA (410/dihapus); test integrasi lama tidak lagi sesuai produk")
	setup(t)
	readerAccess, _, _ := register(t, "reader", "id")
	creatorAccess, _, creator := register(t, "author", "id")
	res := do(t, "POST", "/api/v1/chat/direct", readerAccess,
		map[string]any{"user_id": creator["id"], "body": "pesan 0"})
	conv, _ := res.body["conversation"].(map[string]any)
	convID, _ := conv["id"].(string)
	if convID == "" {
		t.Fatalf("start chat: %d %s", res.status, res.raw)
	}
	for i := 1; i < 5; i++ {
		res = do(t, "POST", "/api/v1/chat/conversations/"+convID+"/messages",
			creatorAccess, map[string]any{"body": fmt.Sprintf("pesan %d", i)})
		if res.status != http.StatusCreated {
			t.Fatalf("send %d: %d %s", i, res.status, res.raw)
		}
	}
	res = do(t, "GET",
		"/api/v1/chat/conversations/"+convID+"/messages?limit=2",
		readerAccess, nil)
	msgs, _ := res.body["messages"].([]any)
	if len(msgs) != 2 || res.body["has_more"] != true {
		t.Fatalf("newest page: %s", res.raw)
	}
	first, _ := msgs[0].(map[string]any)
	if first["body"] != "pesan 3" {
		t.Fatalf("newest page starts at %v, want pesan 3", first["body"])
	}
	before := fmt.Sprintf("%s|%s", first["created_at"], first["id"])
	res = do(t, "GET",
		"/api/v1/chat/conversations/"+convID+"/messages?limit=2&before="+before,
		readerAccess, nil)
	msgs, _ = res.body["messages"].([]any)
	if len(msgs) != 2 || res.body["has_more"] != true {
		t.Fatalf("older page: %s", res.raw)
	}
	first, _ = msgs[0].(map[string]any)
	if first["body"] != "pesan 1" {
		t.Fatalf("older page starts at %v, want pesan 1", first["body"])
	}
	before = fmt.Sprintf("%s|%s", first["created_at"], first["id"])
	res = do(t, "GET",
		"/api/v1/chat/conversations/"+convID+"/messages?limit=2&before="+before,
		readerAccess, nil)
	msgs, _ = res.body["messages"].([]any)
	if len(msgs) != 1 || res.body["has_more"] != false {
		t.Fatalf("oldest page: %s", res.raw)
	}
}

// Revenue-share translator on a novel numbered 5,6 (not 1,2):
// delivering chapter 5 works, and the distinct-chapter cap still
// refuses a third chapter on a 2-chapter contract.
func TestRevShareTranslatorNonOneBasedChapters(t *testing.T) {
	t.Skip("stale Novelovia: fitur warisan ini dimatikan di AKSPEN RUSA (410/dihapus); test integrasi lama tidak lagi sesuai produk")
	setup(t)
	authorToken, _, _ := register(t, "author", "id")
	translatorToken, _, _ := register(t, "reader", "en")
	slug := fmt.Sprintf("novel-lima-%d", time.Now().UnixNano())
	res := do(t, "POST", "/api/v1/author/novels", authorToken, map[string]any{
		"title": "Novel Lima", "slug": slug, "genre": "fantasy",
		"language": "id", "synopsis": "sinopsis",
	})
	if res.status != http.StatusCreated {
		t.Fatalf("create novel: %d %s", res.status, res.raw)
	}
	for _, n := range []int{5, 6, 7} {
		res = do(t, "POST", "/api/v1/author/novels/"+slug+"/chapters",
			authorToken, map[string]any{
				"number": n, "title": fmt.Sprintf("Bab %d", n),
				"body": strings.Repeat("kata ", 900), "is_published": true,
			})
		if res.status != http.StatusCreated {
			t.Fatalf("create chapter %d: %d %s", n, res.status, res.raw)
		}
	}
	job := postJob(t, authorToken, map[string]any{
		"novel_slug": slug, "type": "translation", "scheme": "revenue_share",
		"target_language": "en", "revenue_share_percent": 20,
		"chapters_count": 2,
	})
	setCapability(t, translatorToken, "translator")
	contract := bidAndAccept(t, authorToken, translatorToken,
		job["id"].(string), map[string]any{"revenue_share_percent": 20})
	contractID := contract["id"].(string)
	// The contract payload carries the real contracted numbers
	// and the workbench source endpoint serves chapter 5.
	if nums, _ := contract["chapter_numbers"].([]any); len(nums) != 2 ||
		nums[0] != float64(5) || nums[1] != float64(6) {
		t.Fatalf("chapter_numbers = %v, want [5 6]", contract["chapter_numbers"])
	}
	res = do(t, "GET",
		"/api/v1/marketplace/contracts/"+contractID+"/chapters/5/source",
		translatorToken, nil)
	if res.status != http.StatusOK {
		t.Fatalf("source chapter 5: %d %s", res.status, res.raw)
	}
	res = do(t, "GET",
		"/api/v1/marketplace/contracts/"+contractID+"/chapters/7/source",
		translatorToken, nil)
	if res.status != http.StatusNotFound {
		t.Fatalf("source chapter 7 out of scope: %d %s, want 404",
			res.status, res.raw)
	}

	for _, n := range []int{5, 6} {
		res = do(t, "POST",
			"/api/v1/marketplace/contracts/"+contractID+"/deliver",
			translatorToken, map[string]any{
				"chapter_number": n, "title": fmt.Sprintf("Chapter %d", n),
				"body": strings.Repeat("word ", 900),
			})
		if res.status != http.StatusCreated {
			t.Fatalf("deliver chapter %d: %d %s", n, res.status, res.raw)
		}
	}
	// Third distinct chapter exceeds the 2-chapter contract.
	res = do(t, "POST", "/api/v1/marketplace/contracts/"+contractID+"/deliver",
		translatorToken, map[string]any{
			"chapter_number": 7, "title": "Chapter 7",
			"body": strings.Repeat("word ", 900),
		})
	if res.status != http.StatusConflict {
		t.Fatalf("deliver beyond contract: %d %s, want 409",
			res.status, res.raw)
	}
	// Redelivering an existing milestone still works.
	res = do(t, "POST", "/api/v1/marketplace/contracts/"+contractID+"/deliver",
		translatorToken, map[string]any{
			"chapter_number": 5, "title": "Chapter 5 revised",
			"body": strings.Repeat("word ", 950),
		})
	if res.status != http.StatusCreated {
		t.Fatalf("redeliver chapter 5: %d %s", res.status, res.raw)
	}
}

// Editor handover reviews cap at the contracted distinct-chapter
// count; resubmission of the same chapter stays open.
func TestEditorReviewDistinctChapterCap(t *testing.T) {
	t.Skip("stale Novelovia: fitur warisan ini dimatikan di AKSPEN RUSA (410/dihapus); test integrasi lama tidak lagi sesuai produk")
	setup(t)
	authorToken, _, _ := register(t, "author", "id")
	editorToken, _, _ := register(t, "reader", "id")
	slug := makeNovel(t, authorToken, []int{900, 900}, []bool{false, false})
	job := postJob(t, authorToken, map[string]any{
		"novel_slug": slug, "type": "editor", "scheme": "revenue_share",
		"revenue_share_percent": 5, "chapters_count": 1,
	})
	setCapability(t, editorToken, "editor")
	contract := bidAndAccept(t, authorToken, editorToken, job["id"].(string),
		map[string]any{"revenue_share_percent": 5})
	contractID := contract["id"].(string)

	res := do(t, "POST",
		"/api/v1/marketplace/contracts/"+contractID+"/editor-reviews",
		editorToken, map[string]any{"chapter_number": 1, "note": "beres"})
	if res.status != http.StatusCreated {
		t.Fatalf("review ch1: %d %s", res.status, res.raw)
	}
	res = do(t, "POST",
		"/api/v1/marketplace/contracts/"+contractID+"/editor-reviews",
		editorToken, map[string]any{"chapter_number": 2, "note": "beres"})
	if res.status != http.StatusConflict {
		t.Fatalf("review beyond contract: %d %s, want 409",
			res.status, res.raw)
	}
	res = do(t, "POST",
		"/api/v1/marketplace/contracts/"+contractID+"/editor-reviews",
		editorToken, map[string]any{"chapter_number": 1, "note": "revisi"})
	if res.status != http.StatusCreated {
		t.Fatalf("resubmit ch1: %d %s", res.status, res.raw)
	}
}

// A taken-down (or deleted) original cannot spawn a licensed
// fanfic, even if its license row is still enabled.
func TestFanficOfTakenDownOriginalRefused(t *testing.T) {
	t.Skip("stale Novelovia: fitur warisan ini dimatikan di AKSPEN RUSA (410/dihapus); test integrasi lama tidak lagi sesuai produk")
	setup(t)
	authorToken, _, _ := register(t, "author", "id")
	fanToken, _, _ := register(t, "reader", "id")
	slug := makeNovel(t, authorToken, []int{900}, []bool{false})
	if _, err := testPool.Exec(context.Background(),
		`UPDATE novels SET takedown_at = now() WHERE slug = $1`,
		slug); err != nil {
		t.Fatalf("takedown: %v", err)
	}
	res := do(t, "POST", "/api/v1/author/novels/"+slug+"/fanfic", fanToken,
		map[string]any{
			"title": "Fanfic Tes", "genre": "fantasy", "language": "id",
			"synopsis": "sinopsis", "mode": "accept",
		})
	if res.status != http.StatusNotFound {
		t.Fatalf("fanfic of taken-down original: %d %s, want 404",
			res.status, res.raw)
	}
}
