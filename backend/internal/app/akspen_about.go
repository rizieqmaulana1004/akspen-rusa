package app

// Halaman Tentang dinamis (000132, 2026-12-29): BUKAN landing
// satu halaman — empat halaman terpisah /tentang/home (hero,
// slogan, intro, makna logo ringkas, section bebas, CTA),
// /tentang/visi-misi (Visi + Misi full), /tentang/admin (daftar
// para admin + perkenalan), /tentang/explore (tautan media
// sosial + web lainnya). /tentang dan /tentang-kami redirect ke
// /tentang/home (frontend). Seluruh isi disimpan sebagai satu
// config singleton JSONB dan diedit admin dari panel yang sama
// tanpa coding.
// Pola sama dengan config Beranda (akspen.go): baca publik,
// tulis izin bidang Beranda (hero_manage), gambar unggahan
// sendiri subdir banners (lokal lama atau R2 media, pola hero).
// Isi bawaan di bawah persis poster AKSPEN RUSA + makna logo
// 7 poin; dipakai bila baris config belum ada (sebelum migrasi
// jalan) supaya halaman publik tidak pernah kosong.

import (
	"encoding/json"
	"errors"
	"net/http"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/jackc/pgx/v5"
)

type akspenAboutMisiItem struct {
	Label string `json:"label"`
	Text  string `json:"text"`
}

type akspenAboutLogoItem struct {
	Title   string `json:"title"`
	Text    string `json:"text"`
	Visible bool   `json:"visible"`
}

// akspenAboutAdmin: satu para admin di /tentang/admin. Nama
// TIDAK pernah diisi bawaan kode — daftar awal kosong, halaman
// publik menampilkan pesan kosong sampai admin mengisinya.
type akspenAboutAdmin struct {
	Name      string `json:"name"`
	PhotoURL  string `json:"photo_url"`
	PhotoAlt  string `json:"photo_alt"`
	Role      string `json:"role"`
	Intro     string `json:"intro"`
	Visible   bool   `json:"visible"`
	SortOrder int    `json:"sort_order"`
}

// akspenAboutExploreLink: satu tautan di /tentang/explore.
// Icon nama ikon dari daftar putih akspenAboutExploreIcons;
// frontend menggambar SVG-nya. Awal hanya Instagram
// @akspen.rusa (fakta existing), sisanya ditambah admin.
type akspenAboutExploreLink struct {
	Label     string `json:"label"`
	Handle    string `json:"handle"`
	URL       string `json:"url"`
	Icon      string `json:"icon"`
	Visible   bool   `json:"visible"`
	SortOrder int    `json:"sort_order"`
}

var akspenAboutExploreIcons = map[string]bool{
	"instagram": true, "whatsapp": true, "youtube": true,
	"tiktok": true, "facebook": true, "x": true,
	"telegram": true, "discord": true, "website": true,
	"email": true, "link": true,
}

type akspenAboutSection struct {
	ID        string `json:"id"`
	Title     string `json:"title"`
	Body      string `json:"body"`
	ImageURL  string `json:"image_url"`
	ImageAlt  string `json:"image_alt"`
	Visible   bool   `json:"visible"`
	SortOrder int    `json:"sort_order"`
}

type akspenAboutConfig struct {
	// Animation: animasi latar full layar /tentang/*
	// (sakura bawaan, pola hero Beranda).
	Animation     string                `json:"animation"`
	// BackgroundImageURL: gambar latar full layar /tentang/*;
	// kosong = bawaan /hero-akspen.webp di frontend.
	BackgroundImageURL string           `json:"background_image_url"`
	HeroKicker    string                `json:"hero_kicker"`
	HeroTitle     string                `json:"hero_title"`
	HeroSubtitle  string                `json:"hero_subtitle"`
	HeroImageURL  string                `json:"hero_image_url"`
	HeroImageAlt  string                `json:"hero_image_alt"`
	SloganVisible bool                  `json:"slogan_visible"`
	SloganLine1   string                `json:"slogan_line1"`
	SloganLine2   string                `json:"slogan_line2"`
	IntroTitle    string                `json:"intro_title"`
	IntroBody     string                `json:"intro_body"`
	VisiVisible   bool                  `json:"visi_visible"`
	VisiTitle     string                `json:"visi_title"`
	VisiBody      string                `json:"visi_body"`
	MisiVisible   bool                  `json:"misi_visible"`
	MisiTitle     string                `json:"misi_title"`
	MisiItems     []akspenAboutMisiItem `json:"misi_items"`
	LogoVisible   bool                  `json:"logo_visible"`
	LogoTitle     string                `json:"logo_title"`
	LogoImageURL  string                `json:"logo_image_url"`
	LogoImageAlt  string                `json:"logo_image_alt"`
	LogoItems     []akspenAboutLogoItem `json:"logo_items"`
	Sections      []akspenAboutSection  `json:"sections"`
	// Kepala halaman /tentang/visi-misi.
	VisiMisiTitle string `json:"visi_misi_title"`
	VisiMisiIntro string `json:"visi_misi_intro"`
	// Halaman /tentang/admin.
	AdminTitle      string             `json:"admin_title"`
	AdminIntro      string             `json:"admin_intro"`
	AdminEmptyTitle string             `json:"admin_empty_title"`
	AdminEmptyText  string             `json:"admin_empty_text"`
	Admins          []akspenAboutAdmin `json:"admins"`
	// Halaman /tentang/explore.
	ExploreTitle   string                   `json:"explore_title"`
	ExploreIntro   string                   `json:"explore_intro"`
	ExploreLinks   []akspenAboutExploreLink `json:"explore_links"`
	CTAVisible     bool                     `json:"cta_visible"`
	CTATitle       string                   `json:"cta_title"`
	CTAText        string                   `json:"cta_text"`
	CTAButtonLabel string                   `json:"cta_button_label"`
	CTAButtonLink  string                   `json:"cta_button_link"`
	UpdatedAt      time.Time                `json:"updated_at,omitempty"`
}

// defaultAkspenAbout: isi awal persis poster (Visi/Misi/slogan)
// + makna logo 7 poin + fakta dasar (nama komunitas, belajar
// bahasa + kepenulisan/sastra, novel member gratis, Instagram
// @akspen.rusa). Tidak ada sejarah/angka/tim karangan. Sama
// persis dengan seed migrasi 000132.
func defaultAkspenAbout() akspenAboutConfig {
	return akspenAboutConfig{
		Animation:     "sakura",
		HeroKicker:    "Tentang Kami",
		HeroTitle:     "AKSPEN RUSA",
		HeroSubtitle:  "Komunitas Aksara Pena Seluruh Indonesia",
		SloganVisible: true,
		SloganLine1:   "Tidak Ada Tanduknya Tapi Ada Ilmunya",
		SloganLine2:   "Kami Ada Sebagai Pendengar Juga Tempat Melahirkan Karya",
		IntroTitle:    "Belajar dan Berkarya",
		IntroBody: "AKSPEN RUSA adalah Komunitas Aksara Pena Seluruh Indonesia. " +
			"Di sini member belajar bahasa dan kepenulisan/sastra, serta " +
			"menerbitkan dan membaca novel member secara gratis.",
		VisiVisible: true,
		VisiTitle:   "Visi",
		VisiBody: "Menciptakan penulis karya yang memiliki pengetahuan mengenai " +
			"kaidah bahasa dalam dunia kepenulisan, mampu mengembangkan " +
			"kualitas pesan dan kesan pada setiap karya tulis, serta menjunjung " +
			"tinggi nilai moral seorang penulis berdasarkan aturan dasar " +
			"kepenulisan, hukum yang berlaku, dan norma masyarakat yang " +
			"senantiasa dijaga oleh para pendiri komunitas.",
		MisiVisible: true,
		MisiTitle:   "Misi",
		MisiItems: []akspenAboutMisiItem{
			{Label: "A", Text: "Berperan aktif dalam menyebarluaskan informasi dan pengetahuan mengenai dunia kepenulisan melalui berbagai media dan akses informasi yang tersedia."},
			{Label: "B", Text: "Memastikan setiap penulis memperoleh pengetahuan, wawasan, serta seluruh sarana penunjang yang dibutuhkan dalam proses penyusunan karya tulis, baik yang dibuat melalui aplikasi digital maupun secara tulisan tangan."},
			{Label: "C", Text: "Membantu setiap penulis menemukan solusi atas berbagai kendala yang dihadapi selama proses penulisan karya tulis, baik berbasis aplikasi maupun tulisan tangan, sehingga setiap karya dapat berkembang secara maksimal."},
		},
		LogoVisible: true,
		LogoTitle:   "Makna Logo",
		LogoItems: []akspenAboutLogoItem{
			{Title: "Perisai", Text: "Bentuk dasar logo adalah perisai.", Visible: true},
			{Title: "Peta Indonesia", Text: "Di dalam logo terdapat peta Indonesia.", Visible: true},
			{Title: "Biru dan Putih", Text: "Warna logo adalah biru dan putih.", Visible: true},
			{Title: "Pena dan Kertas", Text: "Logo memuat pena dan kertas.", Visible: true},
			{Title: "Tujuh Sayap", Text: "Tujuh sayap melambangkan bulan Juli.", Visible: true},
			{Title: "Dua Tanduk", Text: "Dua tanduk melambangkan dua Owner.", Visible: true},
			{Title: "Putih", Text: "Warna putih melambangkan awal yang bersih, kertas kosong, dan niat yang tulus.", Visible: true},
		},
		Sections:        []akspenAboutSection{},
		VisiMisiTitle:   "Visi & Misi",
		VisiMisiIntro:   "",
		AdminTitle:      "Para Admin",
		AdminIntro:      "Kenalan dengan para admin yang mengelola AKSPEN RUSA.",
		AdminEmptyTitle: "Para admin belum ditampilkan",
		AdminEmptyText:  "Perkenalan para admin AKSPEN RUSA akan tampil di sini.",
		// Kosong sengaja: nama admin tidak dikarang kode,
		// diisi admin dari panel.
		Admins:       []akspenAboutAdmin{},
		ExploreTitle: "Explore",
		ExploreIntro: "Temukan AKSPEN RUSA di media sosial dan web lainnya.",
		ExploreLinks: []akspenAboutExploreLink{
			{Label: "Instagram", Handle: "@akspen.rusa", URL: "https://www.instagram.com/akspen.rusa/", Icon: "instagram", Visible: true, SortOrder: 10},
		},
		CTAVisible:     true,
		CTATitle:       "Ikuti AKSPEN RUSA",
		CTAText:        "Temukan kami di Instagram @akspen.rusa.",
		CTAButtonLabel: "Instagram @akspen.rusa",
		CTAButtonLink:  "https://www.instagram.com/akspen.rusa/",
	}
}

// normalizeAkspenAbout merapikan spasi dan menjamin slice tidak
// nil (JSON [] bukan null) sebelum validasi/simpan/kirim.
func normalizeAkspenAbout(c *akspenAboutConfig) {
	trim := func(s *string) { *s = strings.TrimSpace(*s) }
	for _, p := range []*string{
		&c.Animation, &c.BackgroundImageURL, &c.HeroKicker, &c.HeroTitle, &c.HeroSubtitle, &c.HeroImageURL,
		&c.HeroImageAlt, &c.SloganLine1, &c.SloganLine2, &c.IntroTitle,
		&c.IntroBody, &c.VisiTitle, &c.VisiBody, &c.MisiTitle,
		&c.LogoTitle, &c.LogoImageURL, &c.LogoImageAlt, &c.CTATitle,
		&c.CTAText, &c.CTAButtonLabel, &c.CTAButtonLink,
		&c.VisiMisiTitle, &c.VisiMisiIntro, &c.AdminTitle,
		&c.AdminIntro, &c.AdminEmptyTitle, &c.AdminEmptyText,
		&c.ExploreTitle, &c.ExploreIntro,
	} {
		trim(p)
	}
	if c.Animation == "" {
		c.Animation = "sakura"
	}
	if c.MisiItems == nil {
		c.MisiItems = []akspenAboutMisiItem{}
	}
	for i := range c.MisiItems {
		trim(&c.MisiItems[i].Label)
		trim(&c.MisiItems[i].Text)
	}
	if c.LogoItems == nil {
		c.LogoItems = []akspenAboutLogoItem{}
	}
	for i := range c.LogoItems {
		trim(&c.LogoItems[i].Title)
		trim(&c.LogoItems[i].Text)
	}
	if c.Sections == nil {
		c.Sections = []akspenAboutSection{}
	}
	for i := range c.Sections {
		trim(&c.Sections[i].ID)
		trim(&c.Sections[i].Title)
		trim(&c.Sections[i].Body)
		trim(&c.Sections[i].ImageURL)
		trim(&c.Sections[i].ImageAlt)
	}
	if c.Admins == nil {
		c.Admins = []akspenAboutAdmin{}
	}
	for i := range c.Admins {
		trim(&c.Admins[i].Name)
		trim(&c.Admins[i].PhotoURL)
		trim(&c.Admins[i].PhotoAlt)
		trim(&c.Admins[i].Role)
		trim(&c.Admins[i].Intro)
	}
	if c.ExploreLinks == nil {
		c.ExploreLinks = []akspenAboutExploreLink{}
	}
	for i := range c.ExploreLinks {
		trim(&c.ExploreLinks[i].Label)
		trim(&c.ExploreLinks[i].Handle)
		trim(&c.ExploreLinks[i].URL)
		trim(&c.ExploreLinks[i].Icon)
	}
}

// validAkspenAboutLink: tautan CTA/explore hanya https, path
// internal (bukan protocol-relative), atau mailto sederhana.
func validAkspenAboutLink(link string) bool {
	if len(link) > 300 || strings.ContainsAny(link, " \t\r\n") {
		return false
	}
	if strings.HasPrefix(link, "https://") {
		return len(link) > len("https://")
	}
	if strings.HasPrefix(link, "/") {
		return !strings.HasPrefix(link, "//")
	}
	if strings.HasPrefix(link, "mailto:") {
		addr := strings.TrimPrefix(link, "mailto:")
		return strings.Contains(addr, "@") && !strings.Contains(addr, "?")
	}
	return false
}

// validateAkspenAbout: batas panjang + gambar hanya unggahan
// sendiri (banners, lokal/R2) + link CTA/explore https, path
// internal, atau mailto + ikon explore daftar putih.
// Mengembalikan kode error atau "".
func validateAkspenAbout(c *akspenAboutConfig) string {
	over := func(s string, max int) bool {
		return utf8.RuneCountInString(s) > max
	}
	switch c.Animation {
	case "sakura", "hujan", "salju", "bintang", "kembang-api", "mati":
	default:
		return "invalid_about_animation"
	}
	if c.HeroTitle == "" || over(c.HeroKicker, 80) ||
		over(c.HeroTitle, 120) || over(c.HeroSubtitle, 200) ||
		over(c.HeroImageAlt, 200) || over(c.SloganLine1, 160) ||
		over(c.SloganLine2, 200) || over(c.IntroTitle, 120) ||
		over(c.IntroBody, 4000) || over(c.VisiTitle, 80) ||
		over(c.VisiBody, 4000) || over(c.MisiTitle, 80) ||
		over(c.LogoTitle, 80) || over(c.LogoImageAlt, 200) ||
		over(c.CTATitle, 120) || over(c.CTAText, 600) ||
		over(c.CTAButtonLabel, 60) ||
		over(c.VisiMisiTitle, 80) || over(c.VisiMisiIntro, 600) ||
		over(c.AdminTitle, 80) || over(c.AdminIntro, 600) ||
		over(c.AdminEmptyTitle, 120) || over(c.AdminEmptyText, 600) ||
		over(c.ExploreTitle, 80) || over(c.ExploreIntro, 600) {
		return "invalid_body"
	}
	for _, img := range []string{c.BackgroundImageURL, c.HeroImageURL, c.LogoImageURL} {
		if img != "" && !validOwnImageURL(img, "banners") {
			return "invalid_about_image"
		}
	}
	if c.CTAButtonLink != "" && !validAkspenAboutLink(c.CTAButtonLink) {
		return "invalid_about_link"
	}
	if len(c.MisiItems) > 12 || len(c.LogoItems) > 16 ||
		len(c.Sections) > 16 || len(c.Admins) > 32 ||
		len(c.ExploreLinks) > 24 {
		return "invalid_body"
	}
	for _, item := range c.MisiItems {
		if item.Text == "" || over(item.Label, 8) || over(item.Text, 1200) {
			return "invalid_body"
		}
	}
	for _, item := range c.LogoItems {
		if item.Title == "" || over(item.Title, 80) || over(item.Text, 800) {
			return "invalid_body"
		}
	}
	seen := map[string]bool{}
	for _, sec := range c.Sections {
		if sec.Title == "" || over(sec.Title, 120) ||
			over(sec.Body, 6000) || over(sec.ImageAlt, 200) ||
			sec.SortOrder < -1000 || sec.SortOrder > 1000 {
			return "invalid_body"
		}
		if sec.ID != "" {
			if !slugRe.MatchString(sec.ID) || len(sec.ID) > 60 || seen[sec.ID] {
				return "invalid_section"
			}
			seen[sec.ID] = true
		}
		if sec.ImageURL != "" && !validOwnImageURL(sec.ImageURL, "banners") {
			return "invalid_about_image"
		}
	}
	for _, admin := range c.Admins {
		if admin.Name == "" || over(admin.Name, 80) ||
			over(admin.PhotoAlt, 200) || over(admin.Role, 80) ||
			over(admin.Intro, 2000) ||
			admin.SortOrder < -1000 || admin.SortOrder > 1000 {
			return "invalid_body"
		}
		if admin.PhotoURL != "" && !validOwnImageURL(admin.PhotoURL, "banners") {
			return "invalid_about_image"
		}
	}
	for _, link := range c.ExploreLinks {
		if link.Label == "" || over(link.Label, 60) ||
			over(link.Handle, 80) ||
			link.SortOrder < -1000 || link.SortOrder > 1000 {
			return "invalid_body"
		}
		if !akspenAboutExploreIcons[link.Icon] {
			return "invalid_about_icon"
		}
		if link.URL == "" || !validAkspenAboutLink(link.URL) {
			return "invalid_about_link"
		}
	}
	return ""
}

func scanAkspenAbout(row pgx.Row) (akspenAboutConfig, error) {
	var raw []byte
	var updatedAt time.Time
	if err := row.Scan(&raw, &updatedAt); err != nil {
		return akspenAboutConfig{}, err
	}
	c := defaultAkspenAbout()
	if len(raw) > 0 {
		// Field yang absen di JSON lama tetap memakai bawaan.
		if err := json.Unmarshal(raw, &c); err != nil {
			return akspenAboutConfig{}, err
		}
	}
	normalizeAkspenAbout(&c)
	c.UpdatedAt = updatedAt
	return c, nil
}

// GET /akspen-about (publik) + GET /admin/akspen-about (izin
// bidang Beranda), pola getAkspenHome.
func (s *server) getAkspenAbout(w http.ResponseWriter, r *http.Request) {
	if strings.HasPrefix(r.URL.Path, "/api/v1/admin/") {
		u, _ := userFromContext(r.Context())
		if !requireStaffAction(w, u, actionHeroManage) {
			return
		}
	}
	c, err := scanAkspenAbout(s.pool.QueryRow(r.Context(),
		`SELECT content, updated_at FROM akspen_about_config WHERE id = 1`))
	if errors.Is(err, pgx.ErrNoRows) {
		c = defaultAkspenAbout()
		err = nil
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"config": c})
}

// PUT /admin/akspen-about — ganti config penuh dari panel.
func (s *server) adminPutAkspenAbout(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if !requireStaffAction(w, u, actionHeroManage) {
		return
	}
	var c akspenAboutConfig
	// 256KiB: section bebas + 32 perkenalan admin bisa panjang.
	if !decodeStrict(w, r, &c, 262144, false) {
		return
	}
	normalizeAkspenAbout(&c)
	if code := validateAkspenAbout(&c); code != "" {
		writeError(w, http.StatusBadRequest, code)
		return
	}
	c.UpdatedAt = time.Time{}
	raw, err := json.Marshal(c)
	if err != nil {
		s.serverError(w, err)
		return
	}
	updated, err := scanAkspenAbout(s.pool.QueryRow(r.Context(),
		`INSERT INTO akspen_about_config (id, content, updated_by, updated_at)
		 VALUES (1, $1, $2, now())
		 ON CONFLICT (id) DO UPDATE SET
		   content = EXCLUDED.content,
		   updated_by = EXCLUDED.updated_by,
		   updated_at = now()
		 RETURNING content, updated_at`, raw, u.ID))
	if err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"config": updated})
}

// POST /admin/akspen-about/image — unggah gambar hero/logo/
// section/foto admin (izin bidang Beranda, subdir banners pola hero:
// lokal atau R2 media sesuai konfigurasi gambar existing).
func (s *server) uploadAkspenAboutImage(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if !requireStaffAction(w, u, actionHeroManage) {
		return
	}
	path, ok := s.saveImageUpload(w, r, "image", "banners")
	if !ok {
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"image_url": path})
}
