package app

import (
	"encoding/json"
	"strings"
	"testing"
)

// Isi bawaan Tentang persis poster + fakta dasar: Visi,
// Misi A/B/C, slogan, makna logo 7 poin, Instagram. Empat
// halaman terpisah: daftar admin KOSONG (nama tidak dikarang),
// explore awal hanya Instagram @akspen.rusa.
func TestDefaultAkspenAboutIsiPoster(t *testing.T) {
	c := defaultAkspenAbout()
	normalizeAkspenAbout(&c)
	if code := validateAkspenAbout(&c); code != "" {
		t.Fatalf("default rejected: %s", code)
	}
	if c.HeroTitle != "AKSPEN RUSA" ||
		c.HeroSubtitle != "Komunitas Aksara Pena Seluruh Indonesia" {
		t.Fatalf("hero = %q / %q", c.HeroTitle, c.HeroSubtitle)
	}
	if !strings.HasPrefix(c.VisiBody, "Menciptakan penulis karya yang memiliki pengetahuan mengenai kaidah bahasa") ||
		!strings.HasSuffix(c.VisiBody, "senantiasa dijaga oleh para pendiri komunitas.") {
		t.Fatalf("visi = %q", c.VisiBody)
	}
	if len(c.MisiItems) != 3 {
		t.Fatalf("misi items = %d", len(c.MisiItems))
	}
	for i, label := range []string{"A", "B", "C"} {
		if c.MisiItems[i].Label != label || c.MisiItems[i].Text == "" {
			t.Fatalf("misi %d = %+v", i, c.MisiItems[i])
		}
	}
	if c.SloganLine1 != "Tidak Ada Tanduknya Tapi Ada Ilmunya" ||
		c.SloganLine2 != "Kami Ada Sebagai Pendengar Juga Tempat Melahirkan Karya" {
		t.Fatalf("slogan = %q / %q", c.SloganLine1, c.SloganLine2)
	}
	if len(c.LogoItems) != 7 {
		t.Fatalf("logo items = %d, want 7", len(c.LogoItems))
	}
	logo := ""
	for _, item := range c.LogoItems {
		logo += item.Title + " " + item.Text + "\n"
	}
	for _, want := range []string{
		"Perisai", "Peta Indonesia", "Biru dan Putih", "Pena dan Kertas",
		"Tujuh sayap melambangkan bulan Juli",
		"Dua tanduk melambangkan dua Owner",
		"awal yang bersih, kertas kosong, dan niat yang tulus",
	} {
		if !strings.Contains(logo, want) {
			t.Fatalf("makna logo missing %q in:\n%s", want, logo)
		}
	}
	if !strings.Contains(c.IntroBody, "komunitas kepenulisan dan bahasa") ||
		!strings.Contains(c.IntroBody, "novel sesama member secara gratis") {
		t.Fatalf("intro = %q", c.IntroBody)
	}
	if c.CTAButtonLink != "https://www.instagram.com/akspen.rusa/" ||
		!strings.Contains(c.CTAText, "@akspen.rusa") {
		t.Fatalf("cta = %+v", c)
	}
	if c.VisiMisiTitle != "Visi & Misi" || c.AdminTitle != "Para Admin" ||
		c.AdminEmptyTitle != "Para admin belum ditampilkan" ||
		c.ExploreTitle != "Explore" {
		t.Fatalf("judul halaman = %q/%q/%q/%q",
			c.VisiMisiTitle, c.AdminTitle, c.AdminEmptyTitle, c.ExploreTitle)
	}
	if len(c.Admins) != 0 {
		t.Fatalf("admins bawaan harus kosong, dapat %+v", c.Admins)
	}
	if len(c.ExploreLinks) != 1 ||
		c.ExploreLinks[0].Label != "Instagram" ||
		c.ExploreLinks[0].Handle != "@akspen.rusa" ||
		c.ExploreLinks[0].URL != "https://www.instagram.com/akspen.rusa/" ||
		c.ExploreLinks[0].Icon != "instagram" ||
		!c.ExploreLinks[0].Visible {
		t.Fatalf("explore bawaan = %+v", c.ExploreLinks)
	}
	// Slice kosong harus [] di JSON, bukan null (frontend map).
	raw, err := json.Marshal(c)
	if err != nil {
		t.Fatal(err)
	}
	for _, nullField := range []string{
		`"sections":null`, `"admins":null`, `"explore_links":null`,
	} {
		if strings.Contains(string(raw), nullField) {
			t.Fatalf("%s di JSON: %s", nullField, raw)
		}
	}
}

func TestValidateAkspenAbout(t *testing.T) {
	valid := func() akspenAboutConfig {
		c := defaultAkspenAbout()
		normalizeAkspenAbout(&c)
		return c
	}
	c := valid()
	c.HeroImageURL = "https://example.com/x.jpg"
	if code := validateAkspenAbout(&c); code != "invalid_about_image" {
		t.Fatalf("external hero image: %s", code)
	}
	c = valid()
	c.HeroImageURL = "/uploads/banners/0123456789abcdef0123456789abcdef.webp"
	c.LogoImageURL = "https://media.akspenrusa.my.id/banners/0123456789abcdef0123456789abcdef.webp"
	if code := validateAkspenAbout(&c); code != "" {
		t.Fatalf("own images rejected: %s", code)
	}
	c = valid()
	c.CTAButtonLink = "javascript:alert(1)"
	if code := validateAkspenAbout(&c); code != "invalid_about_link" {
		t.Fatalf("javascript link: %s", code)
	}
	c = valid()
	c.CTAButtonLink = "//evil.example.com"
	if code := validateAkspenAbout(&c); code != "invalid_about_link" {
		t.Fatalf("protocol-relative link: %s", code)
	}
	c = valid()
	c.Sections = []akspenAboutSection{
		{ID: "satu", Title: "Satu", Visible: true},
		{ID: "satu", Title: "Duplikat", Visible: true},
	}
	if code := validateAkspenAbout(&c); code != "invalid_section" {
		t.Fatalf("duplicate section id: %s", code)
	}
	c = valid()
	c.Sections = []akspenAboutSection{
		{ID: "galeri", Title: "Galeri", Body: "Isi.", Visible: true,
			ImageURL: "https://example.com/y.jpg"},
	}
	if code := validateAkspenAbout(&c); code != "invalid_about_image" {
		t.Fatalf("external section image: %s", code)
	}
	c = valid()
	c.HeroTitle = "  "
	normalizeAkspenAbout(&c)
	if code := validateAkspenAbout(&c); code != "invalid_body" {
		t.Fatalf("empty hero title: %s", code)
	}
	c = valid()
	c.Admins = []akspenAboutAdmin{
		{Name: "Admin Uji", Role: "Owner", Intro: "Halo.", Visible: true, SortOrder: 10,
			PhotoURL: "/uploads/banners/0123456789abcdef0123456789abcdef.webp"},
	}
	c.ExploreLinks = append(c.ExploreLinks,
		akspenAboutExploreLink{Label: "Email", URL: "mailto:halo@example.com", Icon: "email", Visible: true, SortOrder: 20},
		akspenAboutExploreLink{Label: "Web", URL: "/materi", Icon: "website", Visible: true, SortOrder: 30})
	if code := validateAkspenAbout(&c); code != "" {
		t.Fatalf("admin/explore valid ditolak: %s", code)
	}
	c = valid()
	c.Admins = []akspenAboutAdmin{{Name: "  ", Visible: true}}
	normalizeAkspenAbout(&c)
	if code := validateAkspenAbout(&c); code != "invalid_body" {
		t.Fatalf("nama admin kosong: %s", code)
	}
	c = valid()
	c.Admins = []akspenAboutAdmin{
		{Name: "Admin Uji", Visible: true, PhotoURL: "https://example.com/foto.jpg"},
	}
	if code := validateAkspenAbout(&c); code != "invalid_about_image" {
		t.Fatalf("foto admin eksternal: %s", code)
	}
	c = valid()
	c.ExploreLinks[0].Icon = "aneh"
	if code := validateAkspenAbout(&c); code != "invalid_about_icon" {
		t.Fatalf("ikon explore asing: %s", code)
	}
	c = valid()
	c.ExploreLinks[0].URL = "javascript:alert(1)"
	if code := validateAkspenAbout(&c); code != "invalid_about_link" {
		t.Fatalf("url explore javascript: %s", code)
	}
	c = valid()
	c.ExploreLinks[0].URL = "//evil.example.com"
	if code := validateAkspenAbout(&c); code != "invalid_about_link" {
		t.Fatalf("url explore protocol-relative: %s", code)
	}
	c = valid()
	for len(c.MisiItems) <= 12 {
		c.MisiItems = append(c.MisiItems, akspenAboutMisiItem{Label: "X", Text: "Isi."})
	}
	if code := validateAkspenAbout(&c); code != "invalid_body" {
		t.Fatalf("too many misi: %s", code)
	}
}

func TestAkspenAboutAnimation(t *testing.T) {
	c := defaultAkspenAbout()
	if c.Animation != "sakura" {
		t.Fatalf("animasi bawaan = %q, want sakura", c.Animation)
	}
	// Config lama tanpa field animation: kosong -> sakura.
	c.Animation = ""
	normalizeAkspenAbout(&c)
	if c.Animation != "sakura" || validateAkspenAbout(&c) != "" {
		t.Fatalf("kosong harus jadi sakura valid: %q", c.Animation)
	}
	for _, ok := range []string{"sakura", "hujan", "salju", "bintang", "kembang-api", "mati"} {
		c.Animation = ok
		if code := validateAkspenAbout(&c); code != "" {
			t.Fatalf("animasi %q ditolak: %s", ok, code)
		}
	}
	c.Animation = "petir"
	if code := validateAkspenAbout(&c); code != "invalid_about_animation" {
		t.Fatalf("animasi asing: %s", code)
	}
}
