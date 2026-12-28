package app

// Semua gambar AKSPEN ke R2 (lanjutan gambar bab,
// akspen_r2.go): cover novel, gambar materi/pengumuman/hero
// (banners), avatar/banner profil, dan subdir lain yang
// lewat saveImageUpload (posts/portfolio) ikut disimpan ke
// R2 begitu konfigurasi R2 lengkap di panel admin.
//
// Aturan mainnya:
//   - R2 terkonfigurasi: unggahan baru PUT ke
//     <subdir>/<32hex>.webp (+ varian <32hex>-<lebar>.webp)
//     dan URL yang dikembalikan/disimpan adalah
//     https://media.akspenrusa.my.id/<subdir>/<32hex>.webp.
//     PUT gagal = 502 image_storage_failed, TIDAK diam-diam
//     jatuh ke disk lokal (referensi harus konsisten).
//   - R2 belum terkonfigurasi: fallback lokal persis seperti
//     sebelum batch ini (/uploads/<subdir>/<name>), supaya
//     fitur lama tidak rusak sebelum Super User mengisi key.
//     Pengecualian gambar bab tetap 503 (akspen_r2.go).
//   - Validator URL gambar menerima dua bentuk unggahan
//     sendiri: path lokal lama dan URL media di atas. Host
//     bebas tidak pernah dilonggarkan: bentuk media terkunci
//     host media.akspenrusa.my.id + pola nama acak kita.
//     Varian (-480.webp dst) tidak pernah jadi nilai DB.
//   - Registry kuota akspen_uploads tetap mencatat unggahan
//     R2 dengan path = URL media penuh (pola chapters);
//     cleanup yatim lokal tidak menyentuh baris ber-path URL
//     media (akspen_uploads.go).
//
// Konversi: unggahan yang tidak bisa di-convert ke WebP
// (jpg/png di atas batas decode / rusak) ditolak 400 saat R2
// aktif, sama seperti gambar bab yang wajib WebP; WebP
// animasi lolos apa adanya (sudah .webp). Varian yang tidak
// dibuat convert (sumber lebih sempit dari lebar varian)
// diisi bytes berkas utama di R2: tidak ada lazy-generate +
// fallback original seperti serve lokal, jadi kandidat
// srcset frontend tidak boleh 404.

import (
	"context"
	"net/http"
	"regexp"
	"strconv"
	"strings"
)

// Subdir unggahan gambar yang dikenal: satu-satunya prefix
// yang boleh muncul di URL media / path lokal unggahan
// sendiri. chapters = gambar bab (akspen_r2.go).
var ownImageSubdirs = map[string]bool{
	"covers": true, "banners": true, "avatars": true,
	"posts": true, "portfolio": true, chapterImageSubdir: true,
}

var (
	// mediaImageURLRe: URL publik gambar kita di R2. Ekstensi
	// jpg/png ikut diterima karena migrasi gambar lama
	// menyalin nama persis (akspen_r2_migrate.go) untuk berkas
	// yang tidak bisa di-convert; unggahan BARU selalu .webp.
	mediaImageURLRe = regexp.MustCompile(
		`^https://media\.akspenrusa\.my\.id/([a-z][a-z0-9_-]*)/([a-f0-9]{32})\.(jpg|png|webp)$`)
	// localUploadPathRe: path unggahan lokal lama.
	localUploadPathRe = regexp.MustCompile(
		`^/uploads/([a-z][a-z0-9_-]*)/([a-f0-9]{32}\.(?:jpg|png|webp))$`)
)

// validMediaImageURL: URL media kita untuk subdir tertentu
// (subdir "" = subdir dikenal mana pun).
func validMediaImageURL(raw, subdir string) bool {
	m := mediaImageURLRe.FindStringSubmatch(raw)
	if m == nil || !ownImageSubdirs[m[1]] {
		return false
	}
	return subdir == "" || m[1] == subdir
}

// validOwnImageURL: unggahan sendiri dua bentuk — path lokal
// lama /uploads/<subdir>/<32hex>.<ext> atau URL media R2 —
// untuk subdir tertentu ("" = dikenal mana pun).
func validOwnImageURL(raw, subdir string) bool {
	if m := localUploadPathRe.FindStringSubmatch(raw); m != nil &&
		ownImageSubdirs[m[1]] && (subdir == "" || m[1] == subdir) {
		return true
	}
	return validMediaImageURL(raw, subdir)
}

// parseLocalUploadPath memecah /uploads/<subdir>/<name>;
// ok=false untuk bentuk lain (termasuk varian -<lebar>.webp,
// yang tidak pernah jadi referensi DB).
func parseLocalUploadPath(raw string) (subdir, name string, ok bool) {
	m := localUploadPathRe.FindStringSubmatch(raw)
	if m == nil || !ownImageSubdirs[m[1]] {
		return "", "", false
	}
	return m[1], m[2], true
}

// mediaImageURL menyusun URL publik objek R2 dari konfigurasi
// efektif (domain publik panel admin; bawaannya
// https://media.akspenrusa.my.id, dan validator di atas
// terkunci ke host itu — sama seperti gambar bab).
func mediaImageURL(cfg r2EffectiveConfig, subdir, name string) string {
	return strings.TrimSuffix(cfg.PublicBaseURL, "/") + "/" + subdir + "/" + name
}

// putR2Object PUT satu objek gambar ke bucket R2 di
// <subdir>/<name> (SigV4 manual, akspen_r2.go). Error
// upstream generik; pemanggil menjawab 502 tanpa
// detail/secret.
func (s *server) putR2Object(ctx context.Context, cfg r2EffectiveConfig,
	subdir, name string, data []byte) error {
	endpoint := s.r2EndpointOverride
	if endpoint == "" {
		endpoint = "https://" + cfg.AccountID + ".r2.cloudflarestorage.com"
	}
	objectURL := strings.TrimSuffix(endpoint, "/") + "/" + cfg.Bucket +
		"/" + subdir + "/" + name
	return s.putR2ObjectURL(ctx, cfg, objectURL, name, data)
}

// r2VariantName: nama varian WebP satu lebar.
func r2VariantName(base string, width int) string {
	return base + "-" + strconv.Itoa(width) + ".webp"
}

// storeImageUploadR2 menyimpan hasil saveImageUpload ke R2:
// berkas utama + semua varian spec subdir (yang tidak dibuat
// convert diisi bytes utama supaya srcset tidak 404).
// Mengembalikan URL media + total bytes yang benar-benar
// di-PUT (untuk kuota registry). Gagal PUT di mana pun =
// error, tidak ada fallback lokal dan tidak ada registry;
// objek yang sempat ter-PUT yatim tidak dirujuk siapa pun.
func (s *server) storeImageUploadR2(ctx context.Context,
	cfg r2EffectiveConfig, subdir, name string, data []byte,
	variants map[int][]byte) (string, int64, error) {
	base := strings.TrimSuffix(name, ".webp")
	type object struct {
		name string
		data []byte
	}
	objects := []object{{name, data}}
	if spec, ok := webpSpecs[subdir]; ok {
		for _, width := range spec.widths {
			variant, exists := variants[width]
			if !exists {
				variant = data
			}
			objects = append(objects,
				object{r2VariantName(base, width), variant})
		}
	}
	var total int64
	for _, obj := range objects {
		if err := s.putR2Object(ctx, cfg, subdir, obj.name, obj.data); err != nil {
			return "", 0, err
		}
		total += int64(len(obj.data))
	}
	return mediaImageURL(cfg, subdir, name), total, nil
}

// uploadRegistryHasPath: path/URL ini benar-benar hasil
// unggahan yang tercatat (bukti kepemilikan unggahan R2,
// pengganti cek berkas lokal untuk posts/portfolio).
// pool nil = tidak bisa membuktikan = false.
func (s *server) uploadRegistryHasPath(ctx context.Context, path string) bool {
	if s.pool == nil {
		return false
	}
	var exists bool
	err := s.pool.QueryRow(ctx,
		`SELECT EXISTS (SELECT 1 FROM akspen_uploads WHERE path = $1)`,
		path).Scan(&exists)
	return err == nil && exists
}

// writeImageStorageFailed: 502 seragam unggahan R2 gagal.
func writeImageStorageFailed(w http.ResponseWriter) {
	writeError(w, http.StatusBadGateway, "image_storage_failed")
}
