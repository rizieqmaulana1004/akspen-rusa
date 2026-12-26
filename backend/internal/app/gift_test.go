package app_test

// Gift + comment-reply tests (Maulana 2026-12-16): gift ledger
// tracing (free coins never become earned), self-gift refused,
// idempotent replay, author notification; threaded replies visible
// to the replier + reply notification.

import (
	"fmt"
	"strings"
	"testing"
	"time"
)

func TestGiftAndCommentReplies(t *testing.T) {
	t.Skip("stale Novelovia: fitur warisan ini dimatikan di AKSPEN RUSA (410/dihapus); test integrasi lama tidak lagi sesuai produk")
	setup(t)
	readerAccess, _, reader := register(t, "reader", "id")
	authorAccess, _, author := register(t, "author", "id")
	_ = authorAccess

	// Novel detail gives the seed author id for the gift target.
	res := do(t, "GET", "/api/v1/novels/senja-di-pelabuhan-sunda", readerAccess, nil)
	if res.status != 200 {
		t.Fatalf("novel detail: %d %s", res.status, res.raw)
	}
	novel, _ := res.body["novel"].(map[string]any)
	novelAuthor, _ := novel["author"].(map[string]any)
	seedAuthorID, _ := novelAuthor["id"].(string)
	if seedAuthorID == "" {
		t.Fatalf("seed author id missing: %s", res.raw)
	}

	// Self-gift refused.
	res = do(t, "POST", "/api/v1/coins/gift", readerAccess, map[string]any{
		"author_id": reader["id"], "amount": 10,
		"idempotency_key": fmt.Sprintf("self-%d", time.Now().UnixNano()),
	})
	if res.status != 400 || !strings.Contains(res.raw, "self_gift") {
		t.Fatalf("self gift: %d %s", res.status, res.raw)
	}

	// Check in (+10 free), gift 10 free coins: author gets free
	// bucket, earned stays 0 (no laundering).
	res = do(t, "POST", "/api/v1/me/streak/check-in", readerAccess, map[string]any{})
	if res.status != 200 {
		// Older check-in route shape; fall back to coins checkin.
		res = do(t, "POST", "/api/v1/coins/checkin", readerAccess, map[string]any{})
	}
	key := fmt.Sprintf("gift-%d", time.Now().UnixNano())
	res = do(t, "POST", "/api/v1/coins/gift", readerAccess, map[string]any{
		"novel_slug": "senja-di-pelabuhan-sunda", "amount": 10,
		"message": "semangat", "idempotency_key": key,
	})
	if res.status != 200 || res.body["granted"] != true {
		t.Fatalf("gift: %d %s", res.status, res.raw)
	}
	// Replay: no double debit.
	res = do(t, "POST", "/api/v1/coins/gift", readerAccess, map[string]any{
		"novel_slug": "senja-di-pelabuhan-sunda", "amount": 10,
		"message": "semangat", "idempotency_key": key,
	})
	if res.status != 200 || res.body["granted"] != false {
		t.Fatalf("gift replay: %d %s", res.status, res.raw)
	}
	// Insufficient balance.
	res = do(t, "POST", "/api/v1/coins/gift", readerAccess, map[string]any{
		"author_id": author["id"], "amount": 9999,
		"idempotency_key": key + "-big",
	})
	if res.status != 409 {
		t.Fatalf("gift insufficient: %d %s", res.status, res.raw)
	}

	// Comment + threaded reply: reply carries parent_id, shows in
	// the list for the replier, and notifies the parent author.
	freeID := chapterIDByNumber(t, "senja-di-pelabuhan-sunda", 1)
	marker := fmt.Sprintf("balas-uji-%d", time.Now().UnixNano())
	res = do(t, "POST", "/api/v1/chapters/"+freeID+"/comments", readerAccess,
		map[string]any{"body": marker + " induk"})
	if res.status != 201 {
		t.Fatalf("parent comment: %d %s", res.status, res.raw)
	}
	parent, _ := res.body["comment"].(map[string]any)
	parentID, _ := parent["id"].(string)
	res = do(t, "POST", "/api/v1/chapters/"+freeID+"/comments", authorAccess,
		map[string]any{"body": marker + " balasan", "parent_id": parentID})
	if res.status != 201 {
		t.Fatalf("reply comment: %d %s", res.status, res.raw)
	}
	reply, _ := res.body["comment"].(map[string]any)
	if reply["parent_id"] != parentID {
		t.Fatalf("reply parent_id: %s", res.raw)
	}
	replyID, _ := reply["id"].(string)
	res = do(t, "GET", "/api/v1/chapters/"+freeID+"/comments", authorAccess, nil)
	found := false
	for _, c := range commentsOf(t, res) {
		if c["id"] == replyID && c["parent_id"] == parentID {
			found = true
		}
	}
	if !found {
		t.Fatalf("reply not visible to replier: %s", res.raw)
	}
	res = do(t, "GET", "/api/v1/me/notifications", readerAccess, nil)
	if !strings.Contains(res.raw, "comment_reply") {
		t.Fatalf("reply notification missing: %s", res.raw)
	}
}
