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
		uid, subdir, name, "/uploads/"+subdir+"/"+name, size)
}

// uploadReferencedSQL: path masih dirujuk di mana pun yang
// dikenal, termasuk disematkan di teks body/detail.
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
  OR EXISTS (SELECT 1 FROM illustrator_portfolio p
              WHERE p.image_url = u.path)
  OR EXISTS (SELECT 1 FROM posts po WHERE po.image_url = u.path)
)`

// cleanupOrphanUploads menghapus file terdaftar berumur >7 hari
// yang tidak dirujuk lagi. Best-effort dan terbatas; dipanggil
// oportunistik dari saveImageUpload, bukan goroutine latar
// (VPS kecil, tidak ada worker baru).
func (s *server) cleanupOrphanUploads(ctx context.Context) {
	if s.pool == nil {
		return
	}
	ctx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()
	rows, err := s.pool.Query(ctx,
		`SELECT u.id::text, u.subdir, u.name
		   FROM akspen_uploads u
		  WHERE u.created_at < now() - interval '7 days'
		    AND NOT `+uploadReferencedSQL+`
		  ORDER BY u.created_at LIMIT 50`)
	if err != nil {
		return
	}
	type orphan struct{ id, subdir, name string }
	orphans := []orphan{}
	for rows.Next() {
		var o orphan
		if rows.Scan(&o.id, &o.subdir, &o.name) == nil &&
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
