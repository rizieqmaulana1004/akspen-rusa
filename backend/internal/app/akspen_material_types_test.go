package app_test

// Tipe materi dinamis AKSPEN (000099): seed Kepenulisan/Bahasa,
// materi lama ter-backfill tanpa mengubah theme, CRUD admin
// hanya untuk admin berizin can_write_materials/super, filter
// ?type= di daftar materi, dan hapus tipe yang masih dipakai
// ditolak 409.

import (
	"context"
	"fmt"
	"strings"
	"testing"
	"time"
)

func materialTypesOf(t *testing.T, res response) []map[string]any {
	t.Helper()
	if res.status != 200 {
		t.Fatalf("list material types: %d %s", res.status, res.raw)
	}
	raw, ok := res.body["types"].([]any)
	if !ok {
		t.Fatalf("types field: %s", res.raw)
	}
	out := make([]map[string]any, 0, len(raw))
	for _, item := range raw {
		out = append(out, item.(map[string]any))
	}
	return out
}

func materialsOf(t *testing.T, res response) []map[string]any {
	t.Helper()
	if res.status != 200 {
		t.Fatalf("list materials: %d %s", res.status, res.raw)
	}
	raw, ok := res.body["materials"].([]any)
	if !ok {
		t.Fatalf("materials field: %s", res.raw)
	}
	out := make([]map[string]any, 0, len(raw))
	for _, item := range raw {
		out = append(out, item.(map[string]any))
	}
	return out
}

func TestAkspenMaterialTypesSeedAndFilter(t *testing.T) {
	setup(t)

	types := materialTypesOf(t, do(t, "GET",
		"/api/v1/akspen-material-types", "", nil))
	kepenulisan := findBySlug(types, "kepenulisan")
	bahasa := findBySlug(types, "bahasa")
	if kepenulisan == nil || kepenulisan["name"] != "Kepenulisan" ||
		bahasa == nil || bahasa["name"] != "Bahasa" {
		t.Fatalf("seed types missing: %v", types)
	}
	if kepenulisan["sort_order"].(float64) >= bahasa["sort_order"].(float64) {
		t.Fatalf("seed order: kepenulisan %v, bahasa %v",
			kepenulisan["sort_order"], bahasa["sort_order"])
	}
	// Hitungan publik minimal seed (schema test bersama: test
	// lain bisa menambah materi kepenulisan, jadi bukan angka
	// persis): kepenulisan >= 6, Bahasa >= 1 (KBBI).
	if kepenulisan["material_count"].(float64) < 6 ||
		bahasa["material_count"].(float64) < 1 {
		t.Fatalf("public counts: kepenulisan %v bahasa %v",
			kepenulisan["material_count"], bahasa["material_count"])
	}

	// Backfill: materi lama bertipe, theme lama utuh.
	res := do(t, "GET", "/api/v1/akspen-materials?type=kepenulisan", "", nil)
	materials := materialsOf(t, res)
	pov := findBySlug(materials, "pov-ruangan")
	if pov == nil || pov["type_slug"] != "kepenulisan" ||
		pov["type_name"] != "Kepenulisan" ||
		pov["type_id"] != kepenulisan["id"] ||
		pov["theme"] != "Sudut Pandang" {
		t.Fatalf("pov-ruangan backfill: %v", pov)
	}
	if findBySlug(materials, "kbbi") != nil {
		t.Fatalf("kbbi leaked into kepenulisan filter")
	}
	if len(materialTypesOf(t, res)) < 2 {
		t.Fatalf("materials list should carry full types: %s", res.raw)
	}

	// Filter by slug, id, dan nama; tema lama tetap jalan.
	for _, filter := range []string{
		"type=bahasa",
		"type=" + bahasa["id"].(string),
		"type=Bahasa",
		"type_id=bahasa",
	} {
		got := materialsOf(t, do(t, "GET",
			"/api/v1/akspen-materials?"+filter, "", nil))
		if len(got) != 1 || got[0]["slug"] != "kbbi" ||
			got[0]["type_slug"] != "bahasa" {
			t.Fatalf("filter %s: %v", filter, got)
		}
	}
	got := materialsOf(t, do(t, "GET",
		"/api/v1/akspen-materials?tema=Dialog&type=kepenulisan", "", nil))
	if len(got) != 2 {
		t.Fatalf("tema+type filter: %v", got)
	}
	got = materialsOf(t, do(t, "GET",
		"/api/v1/akspen-materials?type=tidak-ada", "", nil))
	if len(got) != 0 {
		t.Fatalf("unknown type filter: %v", got)
	}

	detail := do(t, "GET", "/api/v1/akspen-materials/pov-ruangan", "", nil)
	material, _ := detail.body["material"].(map[string]any)
	if detail.status != 200 || material["type_slug"] != "kepenulisan" {
		t.Fatalf("material detail type: %d %s", detail.status, detail.raw)
	}
}

func TestAkspenMaterialTypesAdminCRUD(t *testing.T) {
	setup(t)
	ctx := context.Background()
	suffix := fmt.Sprint(time.Now().UnixNano() % 100000000)
	superAccess, _ := makeStaff(t, "super_admin")
	utamaAccess, _ := makeStaff(t, "admin") // Admin Utama: default set
	memberAccess, _, _ := register(t, "reader", "id")
	biasaAccess, biasaID := makeStaff(t, "admin")
	if _, err := testPool.Exec(ctx,
		`INSERT INTO admin_permissions (user_id, permission)
		 VALUES ($1, 'overview')`, biasaID); err != nil {
		t.Fatal(err)
	}

	// Member + Admin biasa tanpa izin materi: semua pintu 403.
	for name, token := range map[string]string{
		"member": memberAccess, "admin biasa": biasaAccess,
	} {
		if res := do(t, "GET", "/api/v1/admin/akspen-material-types",
			token, nil); res.status != 403 {
			t.Fatalf("%s list types: %d, want 403", name, res.status)
		}
		if res := do(t, "POST", "/api/v1/admin/akspen-material-types",
			token, map[string]any{"name": "Ilegal " + suffix}); res.status != 403 {
			t.Fatalf("%s create type: %d, want 403", name, res.status)
		}
	}
	// Admin Utama + Super User boleh; Admin biasa berizin boleh.
	if res := do(t, "GET", "/api/v1/admin/akspen-material-types",
		utamaAccess, nil); res.status != 200 {
		t.Fatalf("admin utama list: %d %s", res.status, res.raw)
	}
	if _, err := testPool.Exec(ctx,
		`INSERT INTO admin_permissions (user_id, permission)
		 VALUES ($1, 'can_write_materials')`, biasaID); err != nil {
		t.Fatal(err)
	}
	if res := do(t, "GET", "/api/v1/admin/akspen-material-types",
		biasaAccess, nil); res.status != 200 {
		t.Fatalf("admin biasa berizin list: %d %s", res.status, res.raw)
	}

	// Buat tipe: slug otomatis dari nama, sort_order di belakang.
	name := "Sastra Anak " + suffix
	res := do(t, "POST", "/api/v1/admin/akspen-material-types", biasaAccess,
		map[string]any{"name": name})
	if res.status != 201 {
		t.Fatalf("create type: %d %s", res.status, res.raw)
	}
	created, _ := res.body["type"].(map[string]any)
	typeID, _ := created["id"].(string)
	slug, _ := created["slug"].(string)
	if typeID == "" || slug != "sastra-anak-"+suffix ||
		created["material_count"] != float64(0) {
		t.Fatalf("created type shape: %v", created)
	}
	defer func() {
		// Bersih-bersih supaya hitungan seed test lain tidak geser.
		_, _ = testPool.Exec(ctx,
			`DELETE FROM akspen_materials WHERE slug LIKE $1`,
			"%"+suffix)
		_, _ = testPool.Exec(ctx,
			`DELETE FROM akspen_material_types WHERE id = $1`, typeID)
	}()

	// Nama unik tanpa peduli huruf, slug unik, nama kosong 400.
	if res := do(t, "POST", "/api/v1/admin/akspen-material-types",
		superAccess, map[string]any{
			"name": strings.ToUpper(name), "slug": "lain-" + suffix,
		}); res.status != 409 || res.body["error"] != "material_type_name_taken" {
		t.Fatalf("duplicate name: %d %s", res.status, res.raw)
	}
	if res := do(t, "POST", "/api/v1/admin/akspen-material-types",
		superAccess, map[string]any{
			"name": "Lain " + suffix, "slug": slug,
		}); res.status != 409 || res.body["error"] != "material_type_slug_taken" {
		t.Fatalf("duplicate slug: %d %s", res.status, res.raw)
	}
	if res := do(t, "POST", "/api/v1/admin/akspen-material-types",
		superAccess, map[string]any{"name": "  "}); res.status != 400 ||
		res.body["error"] != "invalid_material_type" {
		t.Fatalf("empty name: %d %s", res.status, res.raw)
	}

	// Materi baru menempel lewat type_id, lalu filter publik jalan.
	res = do(t, "POST", "/api/v1/admin/akspen-materials", biasaAccess,
		map[string]any{
			"title": "Materi Tipe Tes " + suffix, "theme": "Anak",
			"body": "Isi materi tes.", "status": "published",
			"type_id": typeID,
		})
	if res.status != 201 {
		t.Fatalf("create material with type_id: %d %s", res.status, res.raw)
	}
	material, _ := res.body["material"].(map[string]any)
	materialID, _ := material["id"].(string)
	if material["type_id"] != typeID || material["type_slug"] != slug ||
		material["type_name"] != name {
		t.Fatalf("material type fields: %v", material)
	}
	got := materialsOf(t, do(t, "GET",
		"/api/v1/akspen-materials?type="+slug, "", nil))
	if len(got) != 1 || got[0]["id"] != materialID {
		t.Fatalf("public filter new type: %v", got)
	}

	// Hapus tipe yang masih dipakai: ditolak, tipe + materi utuh.
	res = do(t, "DELETE", "/api/v1/admin/akspen-material-types/"+typeID,
		superAccess, nil)
	if res.status != 409 || res.body["error"] != "material_type_in_use" ||
		res.body["material_count"] != float64(1) {
		t.Fatalf("delete in-use type: %d %s", res.status, res.raw)
	}
	if findBySlug(materialTypesOf(t, do(t, "GET",
		"/api/v1/akspen-material-types", "", nil)), slug) == nil {
		t.Fatalf("in-use type disappeared after rejected delete")
	}

	// Pindah materi lewat slug tipe (type), rename tipe tidak
	// mengubah slug, lalu tipe kosong bisa dihapus.
	res = do(t, "PATCH", "/api/v1/admin/akspen-materials/"+materialID,
		biasaAccess, map[string]any{"type": "bahasa"})
	material, _ = res.body["material"].(map[string]any)
	if res.status != 200 || material["type_slug"] != "bahasa" {
		t.Fatalf("patch material type by slug: %d %s", res.status, res.raw)
	}
	res = do(t, "PATCH", "/api/v1/admin/akspen-material-types/"+typeID,
		biasaAccess, map[string]any{"name": name + " Baru", "sort_order": 5})
	patched, _ := res.body["type"].(map[string]any)
	if res.status != 200 || patched["slug"] != slug ||
		patched["sort_order"] != float64(5) {
		t.Fatalf("patch type keeps slug: %d %s", res.status, res.raw)
	}
	if res := do(t, "DELETE", "/api/v1/admin/akspen-material-types/"+typeID,
		biasaAccess, nil); res.status != 200 || res.body["deleted"] != true {
		t.Fatalf("delete empty type: %d %s", res.status, res.raw)
	}
	if res := do(t, "DELETE", "/api/v1/admin/akspen-material-types/"+typeID,
		biasaAccess, nil); res.status != 404 ||
		res.body["error"] != "material_type_not_found" {
		t.Fatalf("delete again: %d %s", res.status, res.raw)
	}

	// Materi tanpa type_id/type: bawaan Kepenulisan. Eksplisit
	// null: tanpa tipe. type_id ngawur: 400.
	res = do(t, "POST", "/api/v1/admin/akspen-materials", superAccess,
		map[string]any{
			"title": "Tipe Tes Bawaan " + suffix, "theme": "Anak",
			"body": "Isi.", "status": "draft",
		})
	material, _ = res.body["material"].(map[string]any)
	if res.status != 201 || material["type_slug"] != "kepenulisan" {
		t.Fatalf("default type: %d %s", res.status, res.raw)
	}
	res = do(t, "POST", "/api/v1/admin/akspen-materials", superAccess,
		map[string]any{
			"title": "Tipe Tes Kosong " + suffix, "theme": "Anak",
			"body": "Isi.", "status": "draft", "type_id": nil,
		})
	material, _ = res.body["material"].(map[string]any)
	if res.status != 201 || material["type_id"] != nil ||
		material["type_slug"] != nil {
		t.Fatalf("explicit no type: %d %s", res.status, res.raw)
	}
	if res := do(t, "POST", "/api/v1/admin/akspen-materials", superAccess,
		map[string]any{
			"title": "Tipe Tes Ngawur " + suffix, "theme": "Anak",
			"body": "Isi.", "status": "draft", "type": "tidak-ada-" + suffix,
		}); res.status != 400 || res.body["error"] != "invalid_material_type" {
		t.Fatalf("unknown type slug: %d %s", res.status, res.raw)
	}
}
