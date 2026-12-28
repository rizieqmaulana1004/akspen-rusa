package app

// Kuota total + cleanup unggahan gambar AKSPEN (000119).
//
// Sebelumnya tiap unggahan dibatasi 5MB dan rate-limit per jam,
// tapi tidak ada batas TOTAL: member/admin bisa mengisi disk
// VPS 1GB pelan-pelan lewat unggahan berulang, dan file hasil
// ganti avatar/cover/banner lama tidak pernah dibersihkan.
//
// Sekarang saveImageUpload mendaftarkan tiap file ke
// akspen_uploads (pemilik + ukuran). Kuota dihitung dari
// registry: per user (UPLOAD_USER_QUOTA_MB, default 50) dan
// global (UPLOAD_TOTAL_QUOTA_MB, default 2048); 0 = tanpa batas
// untuk kuota itu. File lama sebelum 000119 tidak terdaftar,
// jadi tidak ikut kuota dan tidak pernah disentuh cleanup
// (kepemilikannya tidak ditebak).
//
// Cleanup oportunistik saat unggahan baru: file terdaftar
// berumur >7 hari yang path-nya tidak dirujuk kolom/teks mana
// pun yang dikenal dihapus (maks 50 per unggahan). Umur 7 hari
// memberi waktu alur upload-then-attach (cover novel, gambar
// materi/pengumuman) selesai jauh sebelum file dianggap yatim.

import (
	"context"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"
)

func uploadQuotaBytes(env string, defMB int64) int64 {
	if raw := strings.TrimSpace(os.Getenv(env)); raw != "" {
		if mb, err := strconv.ParseInt(raw, 10, 64); err == nil && mb >= 0 {
			return mb << 20
		}
	}
	return defMB << 20
}

// checkUploadQuota menolak unggahan yang melewati kuota total
// per user / global. pool nil (unit test tanpa DB) = lolos.
func (s *server) checkUploadQuota(ctx context.Context, userID string, add int64) bool {
	if s.pool == nil {
		return true
	}
	userQuota := uploadQuotaBytes("UPLOAD_USER_QUOTA_MB", 50)
	totalQuota := uploadQuotaBytes("UPLOAD_TOTAL_QUOTA_MB", 2048)
	if userQuota == 0 && totalQuota == 0 {
		return true
	}
	var userBytes, totalBytes int64
	err := s.pool.QueryRow(ctx,
		`SELECT COALESCE(SUM(bytes) FILTER (WHERE user_id = $1), 0),
		        COALESCE(SUM(bytes), 0)
		   FROM akspen_uploads`, userID).Scan(&userBytes, &totalBytes)
	if err != nil {
		// Registry belum ada (migrasi belum jalan) / DB sesaat
		// gagal: jangan blokir unggahan sah karenanya; batas
		// per-file + rate-limit tetap berlaku.
		return true
	}
	if userQuota > 0 && userID != "" && userBytes+add > userQuota {
		return false
	}
	if totalQuota > 0 && totalBytes+add > totalQuota {
		return false
	}
	return true
}

// registerUpload mencatat file yang baru tersimpan. Best-effort:
// gagal catat tidak menggagalkan unggahan yang sudah di disk,
// tapi file itu lalu di luar kuota/cleanup (dicatat di log
// pemanggil bila perlu).
func (s *server) registerUpload(ctx context.Context, userID, subdir, name string, size int64) {
	s.registerUploadRecord(ctx, userID, subdir, name,
		"/uploads/"+subdir+"/"+name, size)
}

// registerUploadRecord mencatat satu unggahan dengan path
// eksplisit: berkas lokal "/uploads/<subdir>/<name>", gambar
// bab R2 URL publik penuh (akspen_r2.go). Skema registry
// (000119) menerima keduanya: subdir "chapters" dan name
// "<32hex>.webp" lolos CHECK yang ada, tanpa migrasi baru.
func (s *server) registerUploadRecord(ctx context.Context, userID, subdir, name, path string, size int64) {
	if s.pool == nil {
		return
	}
	var uid any
	if userID != "" {
		uid = userID
	}
	_, _ = s.pool.Exec(ctx,
		`INSERT INTO akspen_uploads (user_id, subdir, name, path, bytes)
		 VALUES ($1, $2, $3, $4, $5)
		 ON CONFLICT (path) DO NOTHING`,
		uid, subdir, name, path, size)
}

// uploadReferencedSQL: path masih dirujuk di mana pun yang
// dikenal, termasuk disematkan di teks body/detail dan JSON.
// Daftar permukaan yang sama dengan migrasi R2
// (akspen_r2_migrate.go): permukaan yang hanya dirujuk di
// sini (hero Beranda, banner event, cover adaptasi) tidak
// boleh dianggap yatim hanya karena cleanup tidak tahu.
const uploadReferencedSQL = `(
  EXISTS (SELECT 1 FROM novels n
           WHERE n.cover_url = u.path
              OR position(u.path in COALESCE(n.synopsis, '')) > 0)
  OR EXISTS (SELECT 1 FROM users usr
              WHERE usr.avatar_url = u.path
                 OR usr.banner_url = u.path)
  OR EXISTS (SELECT 1 FROM akspen_materials m
              WHERE m.image_url = u.path
                 OR position(u.path in COALESCE(m.body, '')) > 0)
  OR EXISTS (SELECT 1 FROM akspen_bank_items b
              WHERE b.image_url = u.path
                 OR position(u.path in COALESCE(b.detail, '')) > 0)
  OR EXISTS (SELECT 1 FROM hero_slides h WHERE h.image_url = u.path)
  OR EXISTS (SELECT 1 FROM akspen_home_config hc
              WHERE hc.hero_image_url = u.path)
  OR EXISTS (SELECT 1 FROM coin_events ev WHERE ev.banner_url = u.path)
  OR EXISTS (SELECT 1 FROM adaptations ad WHERE ad.cover_url = u.path)
  OR EXISTS (SELECT 1 FROM cover_contracts cc
              WHERE cc.delivered_cover_url = u.path)
  OR EXISTS (SELECT 1 FROM cover_sketch_deliveries cs
              WHERE cs.cover_url = u.path)
  OR EXISTS (SELECT 1 FROM illustrator_portfolio p
              WHERE p.image_url = u.path)
  OR EXISTS (SELECT 1 FROM posts po WHERE po.image_url = u.path)
  OR EXISTS (SELECT 1 FROM chapters c
              WHERE position(u.path in COALESCE(c.body, '')) > 0)
  OR EXISTS (SELECT 1 FROM chapter_pending_edits pe
              WHERE position(u.path in COALESCE(pe.body, '')) > 0)
  OR EXISTS (SELECT 1 FROM adaptation_chapters ac
              WHERE position(u.path in ac.pages::text) > 0)
  OR EXISTS (SELECT 1 FROM akspen_settings st
              WHERE position(u.path in st.value::text) > 0)
  OR EXISTS (SELECT 1 FROM akspen_about_config ab
              WHERE position(u.path in ab.content::text) > 0)
  OR EXISTS (SELECT 1 FROM content_moderation cm
              WHERE position(u.path in cm.snapshot::text) > 0)
)`

// cleanupOrphanUploads menghapus file terdaftar berumur >7 hari
// yang tidak dirujuk lagi. Best-effort dan terbatas; dipanggil
// oportunistik dari saveImageUpload, bukan goroutine latar
// (VPS kecil, tidak ada worker baru).
//
// Baris ber-path URL media (semua gambar R2: bab, cover,
// avatar, banner, hasil migrasi — akspen_r2_images.go) TIDAK
// pernah disentuh: objeknya bukan berkas lokal dan baris
// registry-nya adalah buku kuota — menghapus barisnya akan
// membebaskan kuota untuk objek yang masih ada di R2, dan
// menghapus berkas lokal se-namanya akan membuang salinan
// rollback migrasi. Guard subdir chapters dipertahankan
// sebagai lapis kedua.
func (s *server) cleanupOrphanUploads(ctx context.Context) {
	if s.pool == nil {
		return
	}
	ctx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()
	rows, err := s.pool.Query(ctx,
		`SELECT u.id::text, u.subdir, u.name, u.path
		   FROM akspen_uploads u
		  WHERE u.created_at < now() - interval '7 days'
		    AND u.subdir <> 'chapters'
		    AND u.path NOT LIKE 'https://media.akspenrusa.my.id/%'
		    AND NOT `+uploadReferencedSQL+`
		  ORDER BY u.created_at LIMIT 50`)
	if err != nil {
		return
	}
	type orphan struct{ id, subdir, name, path string }
	orphans := []orphan{}
	for rows.Next() {
		var o orphan
		if rows.Scan(&o.id, &o.subdir, &o.name, &o.path) == nil &&
			o.subdir != chapterImageSubdir &&
			!strings.HasPrefix(o.path, "https://media.akspenrusa.my.id/") &&
			coverNameRe.MatchString(o.name) {
			orphans = append(orphans, o)
		}
	}
	rows.Close()
	for _, o := range orphans {
		dir := s.uploadsSubdir(o.subdir)
		_ = os.Remove(filepath.Join(dir, o.name))
		// Varian WebP + saudara .webp mengikuti nasib berkas
		// utamanya (tidak terdaftar sendiri di registry).
		base := o.name[:32]
		if spec, ok := webpSpecs[o.subdir]; ok {
			for _, width := range spec.widths {
				_ = os.Remove(variantPath(dir, base, width))
			}
			_ = os.Remove(filepath.Join(dir, base+".webp"))
		}
		_, _ = s.pool.Exec(ctx,
			`DELETE FROM akspen_uploads WHERE id = $1`, o.id)
	}
}
