package app_test

// Chat (Maulana, 2026-12-16): support user<->admin, direct
// reader<->creator + creator<->creator, reader<->reader refused,
// unread counts, block/report, staff on ordinary routes like members.

import (
	"testing"
)

func TestChatFlows(t *testing.T) {
	t.Skip("stale Novelovia: fitur warisan ini dimatikan di AKSPEN RUSA (410/dihapus); test integrasi lama tidak lagi sesuai produk")
	setup(t)
	adminAccess, _ := makeStaff(t, "admin")
	readerAccess, _, reader := register(t, "reader", "id")
	reader2Access, _, reader2 := register(t, "reader", "id")
	creatorAccess, _, creator := register(t, "author", "id")
	creator2Access, _, creator2 := register(t, "author", "id")
	readerID, _ := reader["id"].(string)
	_ = readerID
	reader2ID, _ := reader2["id"].(string)
	creatorID, _ := creator["id"].(string)
	creator2ID, _ := creator2["id"].(string)

	// Reader<->reader direct chat is refused.
	res := do(t, "POST", "/api/v1/chat/direct", readerAccess,
		map[string]any{"user_id": reader2ID, "body": "halo"})
	if res.status != 403 {
		t.Fatalf("reader-reader chat: %d %s", res.status, res.raw)
	}
	_ = reader2Access

	// Reader -> creator works, unread badge for creator.
	res = do(t, "POST", "/api/v1/chat/direct", readerAccess,
		map[string]any{"user_id": creatorID, "body": "Halo kak, novelnya bagus!"})
	conv, _ := res.body["conversation"].(map[string]any)
	if res.status != 200 || conv == nil {
		t.Fatalf("reader-creator chat: %d %s", res.status, res.raw)
	}
	convID, _ := conv["id"].(string)
	res = do(t, "GET", "/api/v1/chat/unread-count", creatorAccess, nil)
	if res.body["unread_count"] != float64(1) {
		t.Fatalf("creator unread: %s", res.raw)
	}
	// Creator reads + replies; reader unread becomes 1.
	res = do(t, "GET", "/api/v1/chat/conversations/"+convID+"/messages",
		creatorAccess, nil)
	if res.status != 200 {
		t.Fatalf("creator read thread: %d %s", res.status, res.raw)
	}
	res = do(t, "GET", "/api/v1/chat/unread-count", creatorAccess, nil)
	if res.body["unread_count"] != float64(0) {
		t.Fatalf("creator unread after read: %s", res.raw)
	}
	res = do(t, "POST", "/api/v1/chat/conversations/"+convID+"/messages",
		creatorAccess, map[string]any{"body": "Makasih sudah baca!"})
	if res.status != 201 {
		t.Fatalf("creator reply: %d %s", res.status, res.raw)
	}

	// Creator<->creator works.
	res = do(t, "POST", "/api/v1/chat/direct", creatorAccess,
		map[string]any{"user_id": creator2ID, "body": "Collab yuk"})
	if res.status != 200 {
		t.Fatalf("creator-creator chat: %d %s", res.status, res.raw)
	}
	_ = creator2Access

	// Support: reader asks, staff sees inbox + replies from console.
	res = do(t, "POST", "/api/v1/chat/support", readerAccess,
		map[string]any{"body": "Koin saya belum masuk"})
	support, _ := res.body["conversation"].(map[string]any)
	if res.status != 200 || support == nil {
		t.Fatalf("support start: %d %s", res.status, res.raw)
	}
	supportID, _ := support["id"].(string)
	res = do(t, "GET", "/api/v1/admin/chat/conversations", adminAccess, nil)
	found := false
	for _, item := range res.body["conversations"].([]any) {
		if item.(map[string]any)["id"] == supportID {
			found = true
		}
	}
	if !found {
		t.Fatalf("admin support inbox missing thread: %s", res.raw)
	}
	res = do(t, "POST", "/api/v1/admin/chat/conversations/"+supportID+"/messages",
		adminAccess, map[string]any{"body": "Kami cek ya, tunggu sebentar."})
	if res.status != 201 {
		t.Fatalf("admin support reply: %d %s", res.status, res.raw)
	}
	// Staff use ordinary chat routes like members.
	res = do(t, "GET", "/api/v1/chat/conversations", adminAccess, nil)
	if res.status != 200 {
		t.Fatalf("staff ordinary chat: %d %s, want 200", res.status, res.raw)
	}
	// Reader sees admin reply unread.
	res = do(t, "GET", "/api/v1/chat/unread-count", readerAccess, nil)
	if res.body["unread_count"] != float64(2) {
		t.Fatalf("reader unread (creator+admin): %s", res.raw)
	}

	// Block: creator blocks reader -> reader cannot send anymore.
	res = do(t, "POST", "/api/v1/chat/users/"+readerID+"/block",
		creatorAccess, nil)
	if res.status != 200 {
		t.Fatalf("block: %d %s", res.status, res.raw)
	}
	res = do(t, "POST", "/api/v1/chat/conversations/"+convID+"/messages",
		readerAccess, map[string]any{"body": "halo lagi"})
	if res.status != 403 {
		t.Fatalf("send while blocked: %d %s", res.status, res.raw)
	}
	res = do(t, "DELETE", "/api/v1/chat/users/"+readerID+"/block",
		creatorAccess, nil)
	if res.status != 200 {
		t.Fatalf("unblock: %d %s", res.status, res.raw)
	}

	// Report lands in the console queue and resolves.
	res = do(t, "POST", "/api/v1/chat/conversations/"+convID+"/report",
		readerAccess, map[string]any{"reason": "spam promosi terus"})
	if res.status != 201 {
		t.Fatalf("report: %d %s", res.status, res.raw)
	}
	res = do(t, "GET", "/api/v1/admin/chat/reports", adminAccess, nil)
	reports, _ := res.body["reports"].([]any)
	if len(reports) == 0 {
		t.Fatalf("admin chat reports empty: %s", res.raw)
	}
	reportID, _ := reports[0].(map[string]any)["id"].(string)
	res = do(t, "POST", "/api/v1/admin/chat/reports/"+reportID+"/resolve",
		adminAccess, map[string]any{"status": "dismissed"})
	if res.status != 200 {
		t.Fatalf("resolve report: %d %s", res.status, res.raw)
	}

	// Duplicate-body anti-spam: 4th identical message is limited.
	for i := 0; i < 3; i++ {
		res = do(t, "POST", "/api/v1/chat/conversations/"+convID+"/messages",
			readerAccess, map[string]any{"body": "promo promo promo"})
		if res.status != 201 {
			t.Fatalf("dupe send %d: %d %s", i, res.status, res.raw)
		}
	}
	res = do(t, "POST", "/api/v1/chat/conversations/"+convID+"/messages",
		readerAccess, map[string]any{"body": "promo promo promo"})
	if res.status != 429 {
		t.Fatalf("dupe flood: %d, want 429", res.status)
	}
}
