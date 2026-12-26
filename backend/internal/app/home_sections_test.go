package app_test

// Homepage sections (Maulana, 2026-12-16): seeded defaults public,
// admin adds/hides/reorders/renames, source validation, manual picks.

import (
	"context"
	"testing"
)

func TestHomeSections(t *testing.T) {
	t.Skip("stale Novelovia: fitur warisan ini dimatikan di AKSPEN RUSA (410/dihapus); test integrasi lama tidak lagi sesuai produk")
	setup(t)
	adminAccess, _ := makeStaff(t, "admin")
	readerAccess, _, _ := register(t, "reader", "id")

	res := do(t, "GET", "/api/v1/home-sections", "", nil)
	sections, _ := res.body["sections"].([]any)
	if res.status != 200 || len(sections) < 8 {
		t.Fatalf("public sections: %d %s", res.status, res.raw)
	}
	first := sections[0].(map[string]any)
	if first["kind"] != "ranking" {
		t.Fatalf("first section kind: %v", first)
	}

	// Readers cannot manage sections.
	res = do(t, "POST", "/api/v1/admin/home-sections", readerAccess,
		map[string]any{"kind": "grid", "source_type": "popular"})
	if res.status != 403 {
		t.Fatalf("reader create section: %d, want 403", res.status)
	}
	// Genre source without value is rejected.
	res = do(t, "POST", "/api/v1/admin/home-sections", adminAccess,
		map[string]any{"kind": "grid", "source_type": "genre"})
	if res.status != 400 {
		t.Fatalf("genre without value: %d %s", res.status, res.raw)
	}

	// Add a custom genre section, rename, hide, move, delete.
	res = do(t, "POST", "/api/v1/admin/home-sections", adminAccess,
		map[string]any{
			"kind": "grid", "title_id": "Fantasi Pilihan",
			"title_en": "Fantasy Picks", "source_type": "genre",
			"source_value": "fantasy", "item_limit": 10,
		})
	created, _ := res.body["section"].(map[string]any)
	if res.status != 201 || created == nil {
		t.Fatalf("create section: %d %s", res.status, res.raw)
	}
	id, _ := created["id"].(string)
	t.Cleanup(func() {
		_, _ = testPool.Exec(context.Background(),
			`DELETE FROM home_sections WHERE id = $1`, id)
	})

	res = do(t, "PATCH", "/api/v1/admin/home-sections/"+id, adminAccess,
		map[string]any{"title_id": "Fantasi Terbaik", "is_visible": false})
	updated, _ := res.body["section"].(map[string]any)
	if res.status != 200 || updated["title_id"] != "Fantasi Terbaik" ||
		updated["is_visible"] != false {
		t.Fatalf("patch section: %d %s", res.status, res.raw)
	}
	// Hidden section is absent publicly, present for admin.
	res = do(t, "GET", "/api/v1/home-sections", "", nil)
	for _, item := range res.body["sections"].([]any) {
		if item.(map[string]any)["id"] == id {
			t.Fatalf("hidden section leaked publicly")
		}
	}
	res = do(t, "POST", "/api/v1/admin/home-sections/"+id+"/move",
		adminAccess, map[string]any{"direction": "up"})
	if res.status != 200 {
		t.Fatalf("move section: %d %s", res.status, res.raw)
	}

	// Manual picks + slugs resolution on the catalogue.
	res = do(t, "POST", "/api/v1/admin/home-sections", adminAccess,
		map[string]any{
			"kind": "grid", "title_id": "Pilihan Manual",
			"source_type": "manual",
			"novel_slugs": []string{"senja-di-pelabuhan-sunda"},
		})
	manual, _ := res.body["section"].(map[string]any)
	if res.status != 201 || manual == nil {
		t.Fatalf("manual section: %d %s", res.status, res.raw)
	}
	manualID, _ := manual["id"].(string)
	t.Cleanup(func() {
		_, _ = testPool.Exec(context.Background(),
			`DELETE FROM home_sections WHERE id = $1`, manualID)
	})
	res = do(t, "GET",
		"/api/v1/novels?slugs=senja-di-pelabuhan-sunda", "", nil)
	if res.status != 200 {
		t.Fatalf("slugs catalogue: %d %s", res.status, res.raw)
	}
}
