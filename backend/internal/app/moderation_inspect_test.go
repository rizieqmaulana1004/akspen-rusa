package app_test

// Moderation inspection (Maulana, 2026-12-16): staff see cover +
// synopsis, read any chapter body from the console, then delete
// cover / delete chapter / warn / ban / takedown — audited.

import (
	"context"
	"strings"
	"testing"
)

func TestModerationInspectAndWarn(t *testing.T) {
	t.Skip("stale Novelovia: fitur warisan ini dimatikan di AKSPEN RUSA (410/dihapus); test integrasi lama tidak lagi sesuai produk")
	setup(t)
	adminAccess, _ := makeStaff(t, "admin")
	authorAccess, _, author := register(t, "author", "id")
	authorID, _ := author["id"].(string)
	slug := makeNovel(t, authorAccess, []int{800}, []bool{true})
	if _, err := testPool.Exec(context.Background(),
		`UPDATE novels SET cover_url='/uploads/covers/tes.jpg',
		   synopsis='Sinopsis rahasia untuk moderasi'
		  WHERE slug=$1`, slug); err != nil {
		t.Fatal(err)
	}

	// Reader cannot inspect.
	res := do(t, "GET", "/api/v1/admin/moderation/novels/"+slug,
		authorAccess, nil)
	if res.status != 403 {
		t.Fatalf("author inspect: %d %s", res.status, res.raw)
	}

	// Admin sees cover, synopsis, author, chapter list.
	res = do(t, "GET", "/api/v1/admin/moderation/novels/"+slug,
		adminAccess, nil)
	novel, _ := res.body["novel"].(map[string]any)
	chapters, _ := res.body["chapters"].([]any)
	if res.status != 200 || novel == nil || len(chapters) != 1 {
		t.Fatalf("inspect novel: %d %s", res.status, res.raw)
	}
	if novel["cover_url"] != "/uploads/covers/tes.jpg" ||
		novel["synopsis"] != "Sinopsis rahasia untuk moderasi" {
		t.Fatalf("cover/synopsis: %s", res.raw)
	}
	chapterID, _ := chapters[0].(map[string]any)["id"].(string)

	// Admin reads the locked chapter body in full.
	res = do(t, "GET", "/api/v1/admin/moderation/chapters/"+chapterID,
		adminAccess, nil)
	chapter, _ := res.body["chapter"].(map[string]any)
	body, _ := chapter["body"].(string)
	if res.status != 200 || !strings.Contains(body, "kata kata") {
		t.Fatalf("inspect chapter: %d %s", res.status, res.raw)
	}

	// List rows carry cover + owner + slug for the console.
	res = do(t, "GET", "/api/v1/admin/moderation/content?type=novel&q="+slug,
		adminAccess, nil)
	items, _ := res.body["items"].([]any)
	if len(items) != 1 {
		t.Fatalf("list: %s", res.raw)
	}
	item := items[0].(map[string]any)
	if item["cover_url"] != "/uploads/covers/tes.jpg" ||
		item["owner_id"] != authorID || item["novel_slug"] != slug {
		t.Fatalf("list extras: %s", res.raw)
	}

	// Warn: reason required, notification + audit land.
	res = do(t, "POST", "/api/v1/admin/moderation/users/"+authorID+"/warn",
		adminAccess, map[string]any{"reason": "x"})
	if res.status != 400 {
		t.Fatalf("warn short reason: %d %s", res.status, res.raw)
	}
	res = do(t, "POST", "/api/v1/admin/moderation/users/"+authorID+"/warn",
		adminAccess, map[string]any{
			"reason":  "Cover melanggar aturan, mohon ganti.",
			"context": slug,
		})
	if res.status != 200 {
		t.Fatalf("warn: %d %s", res.status, res.raw)
	}
	var notif, audits int
	if err := testPool.QueryRow(context.Background(),
		`SELECT count(*) FROM notifications
		  WHERE user_id=$1 AND kind='moderation_warning'`,
		authorID).Scan(&notif); err != nil {
		t.Fatal(err)
	}
	if err := testPool.QueryRow(context.Background(),
		`SELECT count(*) FROM admin_audit_log
		  WHERE action='moderation.user_warn' AND target_id=$1`,
		authorID).Scan(&audits); err != nil {
		t.Fatal(err)
	}
	if notif != 1 || audits != 1 {
		t.Fatalf("warn notif=%d audit=%d", notif, audits)
	}

	// Delete cover from inspection, audited; novel cover cleared.
	res = do(t, "POST", "/api/v1/admin/moderation/cover/"+slug+"/delete",
		adminAccess, map[string]any{"reason": "cover melanggar"})
	if res.status != 200 {
		t.Fatalf("delete cover: %d %s", res.status, res.raw)
	}
	res = do(t, "GET", "/api/v1/admin/moderation/novels/"+slug,
		adminAccess, nil)
	novel, _ = res.body["novel"].(map[string]any)
	if novel["cover_url"] != nil {
		t.Fatalf("cover not cleared: %s", res.raw)
	}

	// Delete chapter, then takedown novel — both audited.
	res = do(t, "POST",
		"/api/v1/admin/moderation/chapter/"+chapterID+"/delete",
		adminAccess, map[string]any{"reason": "bab melanggar"})
	if res.status != 200 {
		t.Fatalf("delete chapter: %d %s", res.status, res.raw)
	}
	res = do(t, "POST", "/api/v1/admin/moderation/novel/"+slug+"/takedown",
		adminAccess, map[string]any{"reason": "novel melanggar"})
	if res.status != 200 {
		t.Fatalf("takedown: %d %s", res.status, res.raw)
	}
	var modAudits int
	if err := testPool.QueryRow(context.Background(),
		`SELECT count(*) FROM admin_audit_log
		  WHERE action IN ('moderation.cover_delete',
		                   'moderation.chapter_delete',
		                   'moderation.novel_takedown')`).Scan(&modAudits); err != nil {
		t.Fatal(err)
	}
	if modAudits != 3 {
		t.Fatalf("moderation audits=%d", modAudits)
	}
}
