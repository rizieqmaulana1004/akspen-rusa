package app

// Konversi WebP otomatis untuk unggahan gambar (cover materi /
// pengumuman / hero di banners, cover novel di covers, avatar).
//
// Encoder: github.com/gen2brain/vpx/webp — port libwebp murni Go
// (lossy VP8 + alpha), tanpa cgo/libwebp sistem, jadi image
// runtime alpine CGO_ENABLED=0 tetap jalan. x/image/webp hanya
// bisa decode; encoder lossless murni Go (nativewebp) membuat
// foto justru membengkak (960px: ~800KB vs ~23KB lossy q80 pada
// gambar uji), jadi tidak dipakai.
//
// Alur unggah (saveImageUpload): bytes lolos sanitizeImage dulu
// (metadata dibuang, dimensi dibatasi), lalu di-decode dan
// di-encode ulang sebagai WebP lossy: berkas utama dibatasi
// kotak tampil terbesar + varian kartu/detail di sampingnya
// (<acak>-480.webp, <acak>-960.webp). Nama utama tetap
// <acak>.webp sehingga semua validator path lama tidak berubah;
// frontend menyusun srcset dari nama itu (lib/optimizedImage).
//
// Fallback aman: decode gagal / format animasi / piksel di atas
// batas decode -> berkas hasil sanitasi disimpan apa adanya
// seperti sebelum fitur ini, tanpa varian. Unggahan tidak pernah
// gagal hanya karena konversi.
//
// Gambar lama (sebelum fitur ini) tidak perlu diubah namanya di
// DB: permintaan varian yang belum ada memicu pembuatan varian
// sekali dari berkas utama (lazy, terserialisasi), dan
// cmd/webpmigrate bisa memanaskan semuanya lebih dulu secara
// idempoten tanpa menghapus original.

import (
	"bytes"
	"context"
	"encoding/binary"
	"fmt"
	"image"
	_ "image/jpeg" // Decode format registration
	_ "image/png"  // Decode format registration
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strings"

	"github.com/gen2brain/vpx/webp"
	"golang.org/x/image/draw"
)

// webpSpec: kotak maksimum berkas utama + lebar varian per
// subdir unggahan. Lebar varian harus sama dengan yang diminta
// frontend (lib/optimizedImage variantSrcSet).
type webpSpec struct {
	mainMaxW int
	mainMaxH int
	widths   []int // varian kartu/detail, menaik
	quality  int
}

var webpSpecs = map[string]webpSpec{
	// Cover materi (kartu 2:3, detail), pengumuman (popup
	// maks 560px), hero banner (lebar penuh).
	"banners": {mainMaxW: 1600, mainMaxH: 2400, widths: []int{480, 960}, quality: 85},
	// Cover novel (kartu ~340px, detail ~400px, retina 2x).
	"covers": {mainMaxW: 1200, mainMaxH: 1800, widths: []int{400, 800}, quality: 85},
	// Avatar tampil maks ~128px; utama 512 untuk profil/retina.
	"avatars": {mainMaxW: 512, mainMaxH: 512, widths: []int{160}, quality: 82},
	// Gambar sisipan bab (R2, akspen_r2.go): satu ukuran saja,
	// tanpa varian lokal; hasil akhir wajib <= 1,5MB.
	"chapters": {mainMaxW: 1600, mainMaxH: 2400, quality: 82},
}

// Batas decode penuh: sanitize mengizinkan 25MP, tapi decode
// 25MP menahan ~100MB sesaat — terlalu besar untuk VPS 1GB bila
// bersamaan dengan Next/PostgreSQL. Di atas 16MP berkas disimpan
// apa adanya (fallback), tidak di-convert.
const maxConvertPixels = 16_000_000

// Satu konversi pada satu waktu di seluruh proses: unggahan
// admin/avatar jarang, dan serialisasi ini yang menjaga memori
// puncak tetap satu gambar, bukan per-request.
var webpConvertSem = make(chan struct{}, 1)

func acquireConvert(ctx context.Context) bool {
	select {
	case webpConvertSem <- struct{}{}:
		return true
	case <-ctx.Done():
		return false
	}
}

func releaseConvert() { <-webpConvertSem }

// variantNameRe: nama berkas yang boleh disajikan — utama
// <32hex>.<ext> atau varian <32hex>-<lebar>.webp. Validator
// path tersimpan (coverNameRe) sengaja tidak dilonggarkan:
// varian tidak pernah jadi nilai kolom DB.
var variantNameRe = regexp.MustCompile(
	`^([a-f0-9]{32})(?:-([0-9]{3,4}))?\.(jpg|png|webp)$`)

// convertedImage: hasil encode siap tulis.
type convertedImage struct {
	main     []byte
	variants map[int][]byte // lebar -> bytes webp
}

func (c *convertedImage) totalBytes() int64 {
	total := int64(len(c.main))
	for _, v := range c.variants {
		total += int64(len(v))
	}
	return total
}

// convertToWebP men-decode gambar hasil sanitasi dan meng-encode
// utama + varian. ok=false berarti fallback: simpan original.
// orientation hanya untuk JPEG (EXIF dibaca sebelum sanitasi
// membuangnya; tanpa ini foto HP hasil convert miring).
func convertToWebP(ctx context.Context, data []byte, ext, subdir string, orientation int) (*convertedImage, bool) {
	spec, ok := webpSpecs[subdir]
	if !ok {
		return nil, false
	}
	// WebP animasi: convert statis membuang animasinya.
	// "ANIM" di dalam data terkompresi bisa false-positive,
	// tapi akibatnya hanya fallback ke original — aman.
	if ext == ".webp" && bytes.Contains(data, []byte("ANIM")) {
		return nil, false
	}
	cfg, _, err := decodeImageConfig(data, ext)
	if err != nil || !imageDimensionsOK(cfg.Width, cfg.Height) ||
		int64(cfg.Width)*int64(cfg.Height) > maxConvertPixels {
		return nil, false
	}
	if !acquireConvert(ctx) {
		return nil, false
	}
	defer releaseConvert()
	return convertToWebPLocked(data, ext, spec, orientation)
}

// convertToWebPLocked: pemanggil memegang webpConvertSem.
func convertToWebPLocked(data []byte, ext string, spec webpSpec, orientation int) (*convertedImage, bool) {
	img, err := decodeImage(data, ext)
	if err != nil {
		return nil, false
	}
	if orientation > 1 {
		img = applyOrientation(img, orientation)
	}
	out := &convertedImage{variants: map[int][]byte{}}
	main := resizeFit(img, spec.mainMaxW, spec.mainMaxH)
	encoded, ok := encodeWebP(main, spec.quality)
	if !ok {
		return nil, false
	}
	out.main = encoded
	srcW := img.Bounds().Dx()
	for _, w := range spec.widths {
		if srcW <= w {
			continue // tidak upscale; utama sudah sekecil itu
		}
		variant := resizeFit(img, w, w*2)
		if encoded, ok := encodeWebP(variant, spec.quality); ok {
			out.variants[w] = encoded
		}
		// Varian gagal encode tidak menggagalkan utama:
		// permintaan varian nanti mencoba lagi (lazy).
	}
	return out, true
}

func decodeImageConfig(data []byte, ext string) (image.Config, string, error) {
	if ext == ".webp" {
		cfg, err := webp.DecodeConfig(bytes.NewReader(data))
		return cfg, "webp", err
	}
	return image.DecodeConfig(bytes.NewReader(data))
}

func decodeImage(data []byte, ext string) (image.Image, error) {
	if ext == ".webp" {
		return webp.Decode(bytes.NewReader(data))
	}
	img, _, err := image.Decode(bytes.NewReader(data))
	return img, err
}

// encodeWebP: lossy q sesuai spec, method 2 (cepat di VPS
// kecil; selisih ukuran vs method 4 kecil), satu thread.
// Hasil diverifikasi bisa di-decode dan dimensinya cocok
// sebelum dipercaya — encoder rusak tidak boleh menggantikan
// original yang sehat.
func encodeWebP(img image.Image, quality int) ([]byte, bool) {
	var buf bytes.Buffer
	err := webp.Encode(&buf, img, webp.EncodeOptions{
		Quality: quality, Method: 2, Threads: 1,
	})
	if err != nil || buf.Len() == 0 {
		return nil, false
	}
	cfg, err := webp.DecodeConfig(bytes.NewReader(buf.Bytes()))
	b := img.Bounds()
	if err != nil || cfg.Width != b.Dx() || cfg.Height != b.Dy() {
		return nil, false
	}
	return buf.Bytes(), true
}

// resizeFit mengecilkan gambar agar muat kotak maxW x maxH
// (aspek dipertahankan, tidak pernah upscale) dan menormalkan
// ke NRGBA untuk encoder.
func resizeFit(src image.Image, maxW, maxH int) *image.NRGBA {
	b := src.Bounds()
	w, h := b.Dx(), b.Dy()
	if w > maxW {
		h = h * maxW / w
		w = maxW
	}
	if h > maxH {
		w = w * maxH / h
		h = maxH
	}
	if w < 1 {
		w = 1
	}
	if h < 1 {
		h = 1
	}
	dst := image.NewNRGBA(image.Rect(0, 0, w, h))
	if w == b.Dx() && h == b.Dy() {
		draw.Draw(dst, dst.Bounds(), src, b.Min, draw.Src)
	} else {
		draw.CatmullRom.Scale(dst, dst.Bounds(), src, b, draw.Over, nil)
	}
	return dst
}

// --- Orientasi EXIF JPEG ----------------------------------------

// jpegOrientation membaca tag Orientation (0x0112) dari APP1
// EXIF JPEG mentah. 1 (normal) bila tidak ada/rusak.
func jpegOrientation(data []byte) int {
	if len(data) < 4 || data[0] != 0xFF || data[1] != 0xD8 {
		return 1
	}
	i := 2
	for i+4 <= len(data) {
		if data[i] != 0xFF {
			return 1
		}
		marker := data[i+1]
		if marker == 0xDA || marker == 0xD9 { // SOS/EOI: selesai
			return 1
		}
		segLen := int(binary.BigEndian.Uint16(data[i+2:]))
		if segLen < 2 || i+2+segLen > len(data) {
			return 1
		}
		segment := data[i+4 : i+2+segLen]
		if marker == 0xE1 && bytes.HasPrefix(segment, []byte("Exif\x00\x00")) {
			return exifOrientation(segment[6:])
		}
		i += 2 + segLen
	}
	return 1
}

func exifOrientation(tiff []byte) int {
	if len(tiff) < 8 {
		return 1
	}
	var order binary.ByteOrder = binary.BigEndian
	if string(tiff[:2]) == "II" {
		order = binary.LittleEndian
	} else if string(tiff[:2]) != "MM" {
		return 1
	}
	if order.Uint16(tiff[2:]) != 42 {
		return 1
	}
	ifd := int(order.Uint32(tiff[4:]))
	if ifd+2 > len(tiff) {
		return 1
	}
	count := int(order.Uint16(tiff[ifd:]))
	for n := 0; n < count; n++ {
		entry := ifd + 2 + n*12
		if entry+12 > len(tiff) {
			return 1
		}
		if order.Uint16(tiff[entry:]) == 0x0112 {
			v := int(order.Uint16(tiff[entry+8:]))
			if v >= 1 && v <= 8 {
				return v
			}
			return 1
		}
	}
	return 1
}

// applyOrientation memutar/mencerminkan piksel sesuai EXIF
// 2..8 supaya hasil convert tampil tegak tanpa metadata.
func applyOrientation(src image.Image, orientation int) image.Image {
	b := src.Bounds()
	w, h := b.Dx(), b.Dy()
	swap := orientation >= 5
	dw, dh := w, h
	if swap {
		dw, dh = h, w
	}
	dst := image.NewNRGBA(image.Rect(0, 0, dw, dh))
	for y := 0; y < h; y++ {
		for x := 0; x < w; x++ {
			var dx, dy int
			switch orientation {
			case 2:
				dx, dy = w-1-x, y
			case 3:
				dx, dy = w-1-x, h-1-y
			case 4:
				dx, dy = x, h-1-y
			case 5:
				dx, dy = y, x
			case 6:
				dx, dy = h-1-y, x
			case 7:
				dx, dy = h-1-y, w-1-x
			case 8:
				dx, dy = y, w-1-x
			default:
				dx, dy = x, y
			}
			dst.Set(dx, dy, src.At(b.Min.X+x, b.Min.Y+y))
		}
	}
	return dst
}

// --- Pembuatan varian gambar lama (lazy + migrasi) --------------

// ensureWebPVariants membuat berkas utama WebP (bila original
// bukan .webp) + varian yang belum ada, dari berkas utama
// <base>.<ext> di dir. Original tidak pernah dihapus/diubah.
// Idempoten: berkas yang sudah ada tidak ditulis ulang.
// Mengembalikan true bila sesudahnya <base>.webp ada.
func ensureWebPVariants(ctx context.Context, dir, subdir, base string) bool {
	spec, ok := webpSpecs[subdir]
	if !ok {
		return false
	}
	// Cari original: ekstensi apa pun yang ada di disk.
	var origName, origExt string
	for _, ext := range []string{".webp", ".jpg", ".png"} {
		if info, err := os.Lstat(filepath.Join(dir, base+ext)); err == nil &&
			info.Mode().IsRegular() {
			origName, origExt = base+ext, ext
			break
		}
	}
	if origName == "" {
		return false
	}
	data, err := readUploadCapped(filepath.Join(dir, origName))
	if err != nil {
		return fileExists(filepath.Join(dir, base+".webp"))
	}
	// Dimensi menentukan varian yang memang perlu ada.
	cfg, _, err := decodeImageConfig(data, origExt)
	if err != nil {
		return fileExists(filepath.Join(dir, base+".webp"))
	}
	needMain := origExt != ".webp" && !fileExists(filepath.Join(dir, base+".webp"))
	needVariant := false
	for _, w := range spec.widths {
		if cfg.Width > w && !fileExists(variantPath(dir, base, w)) {
			needVariant = true
		}
	}
	if !needMain && !needVariant {
		return true
	}
	if !acquireConvert(ctx) {
		return fileExists(filepath.Join(dir, base+".webp"))
	}
	defer releaseConvert()
	// Di dalam kunci: permintaan bersamaan mungkin sudah
	// membuat semuanya selagi menunggu.
	if fileExists(filepath.Join(dir, base+".webp")) {
		needMain = false
		needVariant = false
		for _, w := range spec.widths {
			if cfg.Width > w && !fileExists(variantPath(dir, base, w)) {
				needVariant = true
			}
		}
		if !needVariant {
			return true
		}
	}
	orientation := 1
	if origExt == ".jpg" {
		orientation = jpegOrientation(data)
	}
	// Gambar lama mungkin belum tersanitasi (era sebelum
	// sanitizeImage): sanitasi dulu sebelum decode.
	sanitized, ok := sanitizeImage(data, origExt)
	if !ok {
		return fileExists(filepath.Join(dir, base+".webp"))
	}
	converted, ok := convertToWebPLocked(sanitized, origExt, spec, orientation)
	if !ok {
		return fileExists(filepath.Join(dir, base+".webp"))
	}
	if needMain {
		writeFileIfAbsent(filepath.Join(dir, base+".webp"), converted.main)
	}
	for w, variant := range converted.variants {
		writeFileIfAbsent(variantPath(dir, base, w), variant)
	}
	return fileExists(filepath.Join(dir, base+".webp"))
}

func variantPath(dir, base string, width int) string {
	return filepath.Join(dir, fmt.Sprintf("%s-%d.webp", base, width))
}

func fileExists(path string) bool {
	info, err := os.Lstat(path)
	return err == nil && info.Mode().IsRegular()
}

// readUploadCapped membaca berkas unggahan lama dengan batas
// yang sama seperti unggahan baru (5MB) + kelonggaran berkas
// era lama; lebih besar dari itu tidak di-convert.
func readUploadCapped(path string) ([]byte, error) {
	info, err := os.Lstat(path)
	if err != nil || !info.Mode().IsRegular() || info.Size() > 10<<20 {
		return nil, fmt.Errorf("upload tidak bisa dibaca untuk convert")
	}
	return os.ReadFile(path)
}

// writeFileIfAbsent menulis lewat berkas sementara + rename
// supaya pembaca bersamaan tidak pernah melihat berkas separuh;
// nama tujuan yang sudah ada tidak ditimpa.
func writeFileIfAbsent(path string, data []byte) {
	if fileExists(path) {
		return
	}
	tmp := path + ".tmp"
	f, err := os.OpenFile(tmp, os.O_WRONLY|os.O_CREATE|os.O_TRUNC, 0o644)
	if err != nil {
		return
	}
	if _, err := f.Write(data); err != nil {
		_ = f.Close()
		_ = os.Remove(tmp)
		return
	}
	if err := f.Close(); err != nil {
		_ = os.Remove(tmp)
		return
	}
	if fileExists(path) {
		_ = os.Remove(tmp)
		return
	}
	_ = os.Rename(tmp, path)
}

// --- Migrasi massal (cmd/webpmigrate) ---------------------------

// WebPMigrateStats ringkasan satu jalan migrasi.
type WebPMigrateStats struct {
	Scanned      int   // berkas utama ditemukan
	AlreadyDone  int   // utama WebP + varian lengkap (idempoten)
	Converted    int   // dibuatkan WebP/varian pada jalan ini
	WouldConvert int   // dry-run: yang akan dibuatkan
	Skipped      int   // tidak bisa di-convert (animasi/rusak/besar)
	BytesBefore  int64 // total ukuran original yang di-convert
	BytesAfter   int64 // total ukuran WebP utama+varian hasil
}

// MigrateUploadsToWebP memindai subdir gambar di uploadDir dan
// membuatkan WebP utama + varian untuk gambar lama. Original
// tidak pernah dihapus, jadi jalan ini aman diulang dan aman
// dihentikan di tengah. apply=false hanya melaporkan (dry-run).
// limit>0 membatasi jumlah berkas yang di-convert per jalan.
func MigrateUploadsToWebP(uploadDir string, apply bool, limit int, logf func(format string, args ...any)) (WebPMigrateStats, error) {
	var stats WebPMigrateStats
	if logf == nil {
		logf = func(string, ...any) {}
	}
	subdirs := make([]string, 0, len(webpSpecs))
	for subdir := range webpSpecs {
		subdirs = append(subdirs, subdir)
	}
	sort.Strings(subdirs)
	for _, subdir := range subdirs {
		dir := filepath.Join(uploadDir, subdir)
		entries, err := os.ReadDir(dir)
		if err != nil {
			if os.IsNotExist(err) {
				continue
			}
			return stats, err
		}
		names := []string{}
		for _, e := range entries {
			if e.Type().IsRegular() && coverNameRe.MatchString(e.Name()) {
				names = append(names, e.Name())
			}
		}
		sort.Strings(names)
		// Satu base bisa punya original + saudara .webp hasil
		// migrasi sebelumnya; proses per base sekali saja,
		// utamakan original bukan-webp sebagai sumber.
		bases := map[string]string{} // base -> nama sumber
		for _, name := range names {
			base := strings.TrimSuffix(name, filepath.Ext(name))
			if cur, seen := bases[base]; !seen ||
				(strings.HasSuffix(cur, ".webp") && !strings.HasSuffix(name, ".webp")) {
				bases[base] = name
			}
		}
		sortedBases := make([]string, 0, len(bases))
		for base := range bases {
			sortedBases = append(sortedBases, base)
		}
		sort.Strings(sortedBases)
		for _, base := range sortedBases {
			if limit > 0 && stats.Converted+stats.WouldConvert >= limit {
				return stats, nil
			}
			name := bases[base]
			stats.Scanned++
			migrateOne(uploadDir, dir, subdir, base, name, apply, logf, &stats)
		}
	}
	return stats, nil
}

func migrateOne(uploadDir, dir, subdir, base, name string, apply bool, logf func(string, ...any), stats *WebPMigrateStats) {
	ext := filepath.Ext(name)
	spec := webpSpecs[subdir]
	data, err := readUploadCapped(filepath.Join(dir, name))
	if err != nil {
		stats.Skipped++
		logf("skip %s/%s: tidak terbaca / terlalu besar", subdir, name)
		return
	}
	cfg, _, err := decodeImageConfig(data, ext)
	if err != nil || !imageDimensionsOK(cfg.Width, cfg.Height) ||
		int64(cfg.Width)*int64(cfg.Height) > maxConvertPixels ||
		(ext == ".webp" && bytes.Contains(data, []byte("ANIM"))) {
		stats.Skipped++
		logf("skip %s/%s: format/dimensi tidak bisa di-convert", subdir, name)
		return
	}
	needMain := ext != ".webp" && !fileExists(filepath.Join(dir, base+".webp"))
	missing := []int{}
	for _, w := range spec.widths {
		if cfg.Width > w && !fileExists(variantPath(dir, base, w)) {
			missing = append(missing, w)
		}
	}
	if !needMain && len(missing) == 0 {
		stats.AlreadyDone++
		return
	}
	if !apply {
		stats.WouldConvert++
		stats.BytesBefore += int64(len(data))
		logf("dry-run %s/%s (%dx%d, %dKB) -> webp utama=%v varian=%v",
			subdir, name, cfg.Width, cfg.Height, len(data)/1024, needMain, missing)
		return
	}
	// ensureWebPVariants menulis + memverifikasi lewat encode;
	// original tetap utuh apa pun hasilnya.
	if !ensureWebPVariants(context.Background(), dir, subdir, base) &&
		len(missing) > 0 {
		stats.Skipped++
		logf("skip %s/%s: convert gagal, original utuh", subdir, name)
		return
	}
	// Bukti varian: tiap berkas hasil harus bisa di-decode
	// sebelum dihitung berhasil.
	after := int64(0)
	verified := true
	if needMain {
		if info, err := os.Stat(filepath.Join(dir, base+".webp")); err == nil {
			after += info.Size()
		} else {
			verified = false
		}
	}
	for _, w := range missing {
		variant, err := os.ReadFile(variantPath(dir, base, w))
		if err != nil {
			verified = false
			continue
		}
		if _, err := webp.DecodeConfig(bytes.NewReader(variant)); err != nil {
			verified = false
			continue
		}
		after += int64(len(variant))
	}
	if !verified {
		stats.Skipped++
		logf("skip %s/%s: varian tidak terverifikasi, original utuh", subdir, name)
		return
	}
	stats.Converted++
	stats.BytesBefore += int64(len(data))
	stats.BytesAfter += after
	logf("ok %s/%s %dKB -> webp+varian %dKB (original tetap)",
		subdir, name, len(data)/1024, after/1024)
	_ = uploadDir
}
