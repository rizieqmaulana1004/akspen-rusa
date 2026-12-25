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
	m.Body = ""
	if code := validateAkspenMaterial(&m); code != "empty_body" {
		t.Fatalf("published without body: %s", code)
	}
	m.Status = "draft"
	if code := validateAkspenMaterial(&m); code != "" {
		t.Fatalf("draft without body rejected: %s", code)
	}
	m.Status = "bogus"
	if code := validateAkspenMaterial(&m); code != "invalid_status" {
		t.Fatalf("bogus status: %s", code)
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
