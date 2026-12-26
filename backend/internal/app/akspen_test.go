package app

import "testing"

func TestValidateAkspenMaterial(t *testing.T) {
	m := akspenMaterial{Title: "POV Ruangan!", Theme: "Sudut Pandang",
		Status: "published", Body: "Isi artikel."}
	if code := validateAkspenMaterial(&m); code != "" {
		t.Fatalf("valid material rejected: %s", code)
	}
	if m.Slug != "pov-ruangan" {
		t.Fatalf("slug = %q", m.Slug)
	}
	// Tanpa status: apa pun status masukannya, materi langsung
	// terbit (dinormalisasi published), isi kosong pun boleh
	// disimpan admin.
	m.Body = ""
	m.Status = "draft"
	if code := validateAkspenMaterial(&m); code != "" || m.Status != "published" {
		t.Fatalf("no-status material: code %q status %q", code, m.Status)
	}
	m.Status = "bogus"
	if code := validateAkspenMaterial(&m); code != "" || m.Status != "published" {
		t.Fatalf("bogus status normalized: code %q status %q", code, m.Status)
	}
	// Gambar sisipan di isi: unggahan sendiri / http(s) boleh,
	// skema lain ditolak.
	m.Status = "published"
	m.Body = "Paragraf.\n\n![Diagram dialog](/uploads/banners/abc.png)\n\n![Luar](https://example.com/x.jpg)"
	if code := validateAkspenMaterial(&m); code != "" {
		t.Fatalf("inline images rejected: %s", code)
	}
	m.Body = "![Jahat](javascript:alert(1))"
	if code := validateAkspenMaterial(&m); code != "invalid_image_url" {
		t.Fatalf("javascript image: %s", code)
	}
	m.Body = "![Data](data:image/png;base64,AAAA)"
	if code := validateAkspenMaterial(&m); code != "invalid_image_url" {
		t.Fatalf("data image: %s", code)
	}
}

// Studio Materi: Super User + Admin Utama selalu boleh, Admin
// biasa hanya dengan izin can_write_materials eksplisit.
func TestCanWriteMaterialsMatrix(t *testing.T) {
	superUser := user{Role: "super_admin"}
	adminUtama := user{Role: "admin"} // Permissions nil = default set
	adminBiasaTanpa := user{Role: "admin",
		Permissions: []string{"overview", "content_moderation"}}
	adminBiasaKosong := user{Role: "admin", Permissions: []string{}}
	adminBiasaBerizin := user{Role: "admin",
		Permissions: []string{"overview", "can_write_materials"}}
	member := user{Role: "author"}

	for name, tc := range map[string]struct {
		u      user
		write  bool
		manage bool
	}{
		"super user":          {superUser, true, true},
		"admin utama":         {adminUtama, true, true},
		"admin biasa tanpa":   {adminBiasaTanpa, false, false},
		"admin biasa kosong":  {adminBiasaKosong, false, false},
		"admin biasa berizin": {adminBiasaBerizin, true, false},
		"member":              {member, false, false},
	} {
		if got := userCan(tc.u, actionMaterialsWrite); got != tc.write {
			t.Errorf("%s write = %v, want %v", name, got, tc.write)
		}
		if got := canManageMaterialsPermission(tc.u); got != tc.manage {
			t.Errorf("%s manage = %v, want %v", name, got, tc.manage)
		}
	}
}

func TestValidateAkspenHome(t *testing.T) {
	c := akspenHomeConfig{
		HeroMaterialSlug: "pov-ruangan",
		Sections: []akspenHomeSection{
			{ID: "materi", Title: "Materi", Visible: true, Sort: 10},
			{ID: "event", Title: "Event", Visible: false, Sort: 20},
		},
	}
	if code := validateAkspenHome(&c); code != "" {
		t.Fatalf("valid config rejected: %s", code)
	}
	c.Sections = append(c.Sections, akspenHomeSection{ID: "materi"})
	if code := validateAkspenHome(&c); code != "invalid_section" {
		t.Fatalf("duplicate section: %s", code)
	}
	c.Sections = nil
	c.FeaturedNovelSlugs = []string{"Bad Slug"}
	if code := validateAkspenHome(&c); code != "invalid_slug" {
		t.Fatalf("bad slug: %s", code)
	}
}

func TestValidateAkspenMaterialType(t *testing.T) {
	typ := akspenMaterialType{Name: "  Kepenulisan Kreatif "}
	if code := validateAkspenMaterialType(&typ); code != "" {
		t.Fatalf("valid type rejected: %s", code)
	}
	if typ.Name != "Kepenulisan Kreatif" || typ.Slug != "kepenulisan-kreatif" {
		t.Fatalf("normalized type: %+v", typ)
	}
	for name, bad := range map[string]akspenMaterialType{
		"empty name":  {Name: "  "},
		"long name":   {Name: string(make([]rune, 61))},
		"bad slug":    {Name: "Bahasa", Slug: "Bahasa Daerah!"},
		"symbol name": {Name: "!!!"},
		"sort range":  {Name: "Bahasa", SortOrder: 100001},
	} {
		if code := validateAkspenMaterialType(&bad); code != "invalid_material_type" {
			t.Errorf("%s: code = %q, want invalid_material_type", name, code)
		}
	}
	// Slug eksplisit dinormalkan huruf kecil, bukan ditolak.
	typ = akspenMaterialType{Name: "Bahasa", Slug: "BAHASA"}
	if code := validateAkspenMaterialType(&typ); code != "" || typ.Slug != "bahasa" {
		t.Fatalf("explicit slug: code %q slug %q", code, typ.Slug)
	}
}
