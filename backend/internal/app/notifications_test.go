package app_test

import "testing"

func TestNotificationsCommentFlowAndPreferences(t *testing.T) {
	t.Skip("stale Novelovia: fitur warisan ini dimatikan di AKSPEN RUSA (410/dihapus); test integrasi lama tidak lagi sesuai produk")
	setup(t)
	authorToken, _, _ := register(t, "author", "id")
	readerToken, _, _ := register(t, "reader", "id")
	slug := makeStudioNovel(t, authorToken)
	ch1 := chapterIDOf(t, slug, 1)

	// Make the novel public so the reader may comment.
	if res := do(t, "PATCH", "/api/v1/author/novels/"+slug, authorToken,
		map[string]any{"is_public": true}); res.status != 200 {
		t.Fatalf("make public: %d %s", res.status, res.raw)
	}
	if res := do(t, "POST", "/api/v1/chapters/"+ch1+"/comments", readerToken,
		map[string]any{"body": "bab pembuka yang kuat"}); res.status != 201 {
		t.Fatalf("comment: %d %s", res.status, res.raw)
	}

	res := do(t, "GET", "/api/v1/me/notifications", authorToken, nil)
	if res.status != 200 {
		t.Fatalf("list notifications: %d %s", res.status, res.raw)
	}
	if res.body["unread_count"] != float64(1) {
		t.Fatalf("unread = %v, want 1 (%s)", res.body["unread_count"], res.raw)
	}
	items := res.body["notifications"].([]any)
	if len(items) != 1 || items[0].(map[string]any)["kind"] != "comment_new" {
		t.Fatalf("notifications = %v", items)
	}

	// Reader got nothing (no self-notification, wrong recipient).
	res = do(t, "GET", "/api/v1/me/notifications", readerToken, nil)
	if res.body["unread_count"] != float64(0) {
		t.Fatalf("reader unread = %v", res.body["unread_count"])
	}

	// Mark all read clears the badge.
	res = do(t, "POST", "/api/v1/me/notifications/read", authorToken,
		map[string]any{"all": true})
	if res.status != 200 || res.body["unread_count"] != float64(0) {
		t.Fatalf("mark read: %d %s", res.status, res.raw)
	}

	// Disabling the comments category suppresses the next comment.
	if res := do(t, "PUT", "/api/v1/me/notification-preferences/comments",
		authorToken, map[string]any{"enabled": false}); res.status != 200 {
		t.Fatalf("set preference: %d %s", res.status, res.raw)
	}
	if res := do(t, "POST", "/api/v1/chapters/"+ch1+"/comments", readerToken,
		map[string]any{"body": "komentar kedua"}); res.status != 201 {
		t.Fatalf("comment 2: %d %s", res.status, res.raw)
	}
	res = do(t, "GET", "/api/v1/me/notifications", authorToken, nil)
	if res.body["unread_count"] != float64(0) {
		t.Fatalf("unread after opt-out = %v, want 0", res.body["unread_count"])
	}
	if res := do(t, "PUT", "/api/v1/me/notification-preferences/nope",
		authorToken, map[string]any{"enabled": true}); res.status != 400 {
		t.Fatalf("invalid category: %d %s", res.status, res.raw)
	}
}
