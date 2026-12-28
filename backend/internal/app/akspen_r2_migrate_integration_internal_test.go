package app

// Integrasi migrasi gambar lama -> R2 terhadap PostgreSQL
// asli (TEST_DATABASE_URL, schema sendiri): penemuan
// referensi lokal di kolom/teks/JSON, dry-run tanpa PUT,
// POST sungguhan salin-verifikasi-update ke stub R2 +
// stub domain publik, registry kuota ikut pindah, audit
// log, GET local_refs habis, dan unggahan baru tercatat di
// registry dengan path URL media. Tanpa TEST_DATABASE_URL
// test ini skip (unit test di akspen_r2_images_internal_test.go
// menutup inti tanpa DB).

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"strings"
	"testing"

	"github.com/jackc/pgx/v5/pgxpool"

	"novelovia/backend/internal/migrate"
)

func TestR2MigrationIntegration(t *testing.T) {
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("TEST_DATABASE_URL not set — skipping R2 migration integration test")
	}
	ctx := context.Background()
	boot, err := pgxpool.New(ctx, dsn)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := boot.Exec(ctx,
		`DROP SCHEMA IF EXISTS akspen_r2_migrate_test CASCADE;
		 CREATE SCHEMA akspen_r2_migrate_test`); err != nil {
		t.Fatal(err)
	}
	boot.Close()
	parsed, err := url.Parse(dsn)
	if err != nil {
		t.Fatal(err)
	}
	q := parsed.Query()
	q.Set("search_path", "akspen_r2_migrate_test,public")
	parsed.RawQuery = q.Encode()
	pool, err := pgxpool.New(ctx, parsed.String())
	if err != nil {
		t.Fatal(err)
	}
	defer pool.Close()
	if _, err := migrate.Up(ctx, pool); err != nil {
		t.Fatal(err)
	}

	s, dir, _, _ := r2MigrateTestServer(t, false)
	s.pool = pool

	hexCover := strings.Repeat("ab", 16)
	hexBanner := strings.Repeat("cd", 16)
	coverRef := writeLocalImage(t, dir, "covers", hexCover+".png",
		smallPNG(t, 900, 1350))
	bannerRef := writeLocalImage(t, dir, "banners", hexBanner+".png",
		smallPNG(t, 900, 500))

	var userID string
	if err := pool.QueryRow(ctx,
		`INSERT INTO users (display_name, email, role)
		 VALUES ('Super', 'super-r2@example.com', 'admin')
		 RETURNING id::text`).Scan(&userID); err != nil {
		t.Fatal(err)
	}
	// Cover di kolom + sinopsis (teks) + registry lokal.
	if _, err := pool.Exec(ctx,
		`INSERT INTO novels (slug, title, author_id, genre, synopsis, cover_url)
		 VALUES ('novel-r2', 'Novel R2', $1, 'fantasy', $2, $3)`,
		userID, "Lihat ![cover]("+coverRef+") di sini.", coverRef); err != nil {
		t.Fatal(err)
	}
	if _, err := pool.Exec(ctx,
		`INSERT INTO akspen_uploads (user_id, subdir, name, path, bytes)
		 VALUES ($1, 'covers', $2, $3, 123)`,
		userID, hexCover+".png", coverRef); err != nil {
		t.Fatal(err)
	}
	// Banner di materi (kolom + body inline), hero Beranda,
	// dan settings JSON.
	if _, err := pool.Exec(ctx,
		`INSERT INTO akspen_materials (slug, title, body, image_url, status)
		 VALUES ('materi-r2', 'Materi R2', $1, $2, 'published')`,
		"Isi ![gambar]("+bannerRef+") selesai.", bannerRef); err != nil {
		t.Fatal(err)
	}
	if _, err := pool.Exec(ctx,
		`UPDATE akspen_home_config SET hero_image_url = $1 WHERE id = 1`,
		bannerRef); err != nil {
		t.Fatal(err)
	}
	if _, err := pool.Exec(ctx,
		`INSERT INTO akspen_settings (key, value)
		 VALUES ('r2-test-image', jsonb_build_object('image', $1::text))`,
		bannerRef); err != nil {
		t.Fatal(err)
	}

	super := user{ID: userID, Classification: "super_admin"}
	get := func() map[string]any {
		rec := httptest.NewRecorder()
		s.adminGetAkspenR2Migrate(rec, r2Request(http.MethodGet,
			"/admin/akspen-r2-migrate", nil, super))
		if rec.Code != http.StatusOK {
			t.Fatalf("GET = %d: %s", rec.Code, rec.Body)
		}
		var resp map[string]any
		if err := json.Unmarshal(rec.Body.Bytes(), &resp); err != nil {
			t.Fatal(err)
		}
		return resp
	}
	post := func(dryRun bool) r2MigrationReport {
		body := `{"dry_run":false}`
		if dryRun {
			body = `{"dry_run":true}`
		}
		rec := httptest.NewRecorder()
		s.adminPostAkspenR2Migrate(rec, r2Request(http.MethodPost,
			"/admin/akspen-r2-migrate", strings.NewReader(body), super))
		if rec.Code != http.StatusOK {
			t.Fatalf("POST dry=%v = %d: %s", dryRun, rec.Code, rec.Body)
		}
		var report r2MigrationReport
		if err := json.Unmarshal(rec.Body.Bytes(), &report); err != nil {
			t.Fatal(err)
		}
		return report
	}

	if resp := get(); resp["configured"] != true ||
		resp["local_refs"] != float64(2) {
		t.Fatalf("GET sebelum migrasi salah: %v", resp)
	}
	if report := post(true); report.Scanned != 2 ||
		report.Copied != 0 || report.Updated != 0 || report.Failed != 0 {
		t.Fatalf("dry-run salah: %+v", report)
	}
	var coverURL string
	if err := pool.QueryRow(ctx,
		`SELECT cover_url FROM novels WHERE slug = 'novel-r2'`).Scan(&coverURL); err != nil {
		t.Fatal(err)
	}
	if coverURL != coverRef {
		t.Fatalf("dry-run mengubah referensi: %q", coverURL)
	}

	report := post(false)
	if report.Scanned != 2 || report.Copied != 2 || report.Failed != 0 ||
		report.Updated < 5 {
		t.Fatalf("migrasi salah: %+v", report)
	}
	wantCover := "https://media.akspenrusa.my.id/covers/" + hexCover + ".webp"
	wantBanner := "https://media.akspenrusa.my.id/banners/" + hexBanner + ".webp"
	var synopsis, materialImage, materialBody, hero, setting, registryPath string
	if err := pool.QueryRow(ctx,
		`SELECT cover_url, synopsis FROM novels WHERE slug = 'novel-r2'`).
		Scan(&coverURL, &synopsis); err != nil {
		t.Fatal(err)
	}
	if err := pool.QueryRow(ctx,
		`SELECT image_url, body FROM akspen_materials WHERE slug = 'materi-r2'`).
		Scan(&materialImage, &materialBody); err != nil {
		t.Fatal(err)
	}
	if err := pool.QueryRow(ctx,
		`SELECT hero_image_url FROM akspen_home_config WHERE id = 1`).
		Scan(&hero); err != nil {
		t.Fatal(err)
	}
	if err := pool.QueryRow(ctx,
		`SELECT value->>'image' FROM akspen_settings WHERE key = 'r2-test-image'`).
		Scan(&setting); err != nil {
		t.Fatal(err)
	}
	if err := pool.QueryRow(ctx,
		`SELECT path FROM akspen_uploads WHERE name = $1`, hexCover+".png").
		Scan(&registryPath); err != nil {
		t.Fatal(err)
	}
	if coverURL != wantCover || !strings.Contains(synopsis, wantCover) ||
		materialImage != wantBanner ||
		!strings.Contains(materialBody, wantBanner) ||
		hero != wantBanner || setting != wantBanner ||
		registryPath != wantCover {
		t.Fatalf("referensi sesudah migrasi salah:\ncover=%q synopsis=%q\n"+
			"materi=%q body=%q hero=%q setting=%q registry=%q",
			coverURL, synopsis, materialImage, materialBody, hero,
			setting, registryPath)
	}
	if resp := get(); resp["local_refs"] != float64(0) {
		t.Fatalf("local_refs sesudah migrasi = %v, want 0", resp)
	}
	// Audit log tercatat untuk dry-run + migrasi.
	var audits int
	if err := pool.QueryRow(ctx,
		`SELECT COUNT(*) FROM admin_audit_log
		  WHERE action = 'akspen_r2_migrate.run'`).Scan(&audits); err != nil {
		t.Fatal(err)
	}
	if audits != 2 {
		t.Fatalf("audit migrasi = %d, want 2", audits)
	}
	// Berkas lokal tetap ada untuk rollback.
	for _, path := range []string{
		dir + "/covers/" + hexCover + ".png",
		dir + "/banners/" + hexBanner + ".png",
	} {
		if _, err := os.Stat(path); err != nil {
			t.Fatalf("berkas lokal hilang: %s", path)
		}
	}

	// Unggahan baru saat R2 aktif tercatat di registry kuota
	// dengan path URL media penuh.
	path, rec := saveUploadAs(t, s, userID, "avatar", "avatars", smallPNG(t, 200, 200))
	if path == "" {
		t.Fatalf("upload avatar R2 gagal: %d %s", rec.Code, rec.Body)
	}
	var registered int
	if err := pool.QueryRow(ctx,
		`SELECT COUNT(*) FROM akspen_uploads WHERE path = $1 AND bytes > 0`,
		path).Scan(&registered); err != nil {
		t.Fatal(err)
	}
	if registered != 1 {
		t.Fatalf("registry unggahan R2 = %d, want 1 (%q)", registered, path)
	}
}
