package app

// Konversi WebP unggahan: PNG/JPEG besar jadi WebP + varian
// yang jauh lebih kecil, fallback aman untuk yang tidak bisa
// di-convert, orientasi EXIF, migrasi gambar lama idempoten
// tanpa menghapus original, dan pembuatan varian malas saat
// serve. Semua tanpa DB.

import (
	"bytes"
	"context"
	"encoding/binary"
	"image"
	"image/color"
	"image/jpeg"
	"image/png"
	"math"
	"math/rand"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/gen2brain/vpx/webp"
	"github.com/go-chi/chi/v5"

	"novelovia/backend/internal/config"
)

// photoLike: gradien + noise + blok, mirip foto/infografis
// cukup untuk membandingkan ukuran encode.
func photoLike(w, h int) *image.NRGBA {
	img := image.NewNRGBA(image.Rect(0, 0, w, h))
	rng := rand.New(rand.NewSource(42))
	for y := 0; y < h; y++ {
		for x := 0; x < w; x++ {
			r := 120 + 100*math.Sin(float64(x)/300) + float64(rng.Intn(17)-8)
			g := 90 + 80*math.Cos(float64(y)/220) + float64(rng.Intn(17)-8)
			b := 140 + 60*math.Sin(float64(x+y)/400) + float64(rng.Intn(17)-8)
			if (x/200+y/200)%3 == 0 {
				r += 40
			}
			img.SetNRGBA(x, y, color.NRGBA{uint8(r), uint8(g), uint8(b), 255})
		}
	}
	return img
}

func TestConvertLargePNGAndJPEGToWebP(t *testing.T) {
	src := photoLike(2400, 1600)
	var pngBuf, jpgBuf bytes.Buffer
	if err := png.Encode(&pngBuf, src); err != nil {
		t.Fatal(err)
	}
	if err := jpeg.Encode(&jpgBuf, src, &jpeg.Options{Quality: 90}); err != nil {
		t.Fatal(err)
	}
	for _, tc := range []struct {
		name string
		data []byte
		ext  string
	}{
		{"png", pngBuf.Bytes(), ".png"},
		{"jpeg", jpgBuf.Bytes(), ".jpg"},
	} {
		converted, ok := convertToWebP(context.Background(),
			tc.data, tc.ext, "banners", 1)
		if !ok {
			t.Fatalf("%s: convert gagal", tc.name)
		}
		cfg, err := webp.DecodeConfig(bytes.NewReader(converted.main))
		if err != nil || cfg.Width != 1600 || cfg.Height != 1066 {
			t.Fatalf("%s: utama %dx%d err=%v, want 1600x1066",
				tc.name, cfg.Width, cfg.Height, err)
		}
		for _, w := range []int{480, 960} {
			variant, exists := converted.variants[w]
			if !exists {
				t.Fatalf("%s: varian %d tidak ada", tc.name, w)
			}
			vcfg, err := webp.DecodeConfig(bytes.NewReader(variant))
			if err != nil || vcfg.Width != w {
				t.Fatalf("%s: varian %d lebar %d err=%v",
					tc.name, w, vcfg.Width, err)
			}
		}
		t.Logf("%s %dKB -> utama webp %dKB + varian 480 %dKB + 960 %dKB",
			tc.name, len(tc.data)/1024, len(converted.main)/1024,
			len(converted.variants[480])/1024,
			len(converted.variants[960])/1024)
		if converted.totalBytes() >= int64(len(tc.data)) {
			t.Fatalf("%s: hasil %dB tidak lebih kecil dari asli %dB",
				tc.name, converted.totalBytes(), len(tc.data))
		}
		if len(converted.variants[480]) >= len(converted.main) {
			t.Fatalf("%s: varian kartu tidak lebih kecil dari utama", tc.name)
		}
	}
}

func TestConvertAvatarAndSmallImage(t *testing.T) {
	var buf bytes.Buffer
	if err := png.Encode(&buf, photoLike(1200, 1200)); err != nil {
		t.Fatal(err)
	}
	converted, ok := convertToWebP(context.Background(),
		buf.Bytes(), ".png", "avatars", 1)
	if !ok {
		t.Fatal("avatar convert gagal")
	}
	cfg, _ := webp.DecodeConfig(bytes.NewReader(converted.main))
	if cfg.Width != 512 || cfg.Height != 512 {
		t.Fatalf("avatar utama %dx%d, want 512x512", cfg.Width, cfg.Height)
	}
	if _, exists := converted.variants[160]; !exists {
		t.Fatal("varian avatar 160 tidak ada")
	}
	// Gambar kecil: utama saja, tidak ada upscale varian.
	buf.Reset()
	if err := png.Encode(&buf, photoLike(300, 200)); err != nil {
		t.Fatal(err)
	}
	converted, ok = convertToWebP(context.Background(),
		buf.Bytes(), ".png", "banners", 1)
	if !ok || len(converted.variants) != 0 {
		t.Fatalf("gambar kecil: ok=%v varian=%d, want utama saja",
			ok, len(converted.variants))
	}
}

func TestConvertFallbacks(t *testing.T) {
	ctx := context.Background()
	// Subdir di luar spec: tidak di-convert.
	var buf bytes.Buffer
	_ = png.Encode(&buf, photoLike(800, 600))
	if _, ok := convertToWebP(ctx, buf.Bytes(), ".png", "posts", 1); ok {
		t.Fatal("posts seharusnya tidak di-convert")
	}
	// Bytes rusak: fallback, bukan panik.
	if _, ok := convertToWebP(ctx, []byte("bukan gambar"), ".png", "banners", 1); ok {
		t.Fatal("bytes rusak seharusnya fallback")
	}
	// WebP animasi: fallback supaya animasi tidak hilang.
	animated := append([]byte("RIFF\x10\x00\x00\x00WEBPVP8X"), []byte("ANIM")...)
	if _, ok := convertToWebP(ctx, animated, ".webp", "banners", 1); ok {
		t.Fatal("webp animasi seharusnya fallback")
	}
	// Dimensi raksasa (decompression bomb): header PNG 8000x8000
	// tanpa isi — ditolak di batas piksel sebelum decode.
	if _, ok := convertToWebP(ctx, pngHeaderOnly(8000, 8000), ".png", "banners", 1); ok {
		t.Fatal("8000x8000 seharusnya fallback/ditolak convert")
	}
}

// pngHeaderOnly: PNG dengan IHDR saja (DecodeConfig cukup).
func pngHeaderOnly(w, h int) []byte {
	var buf bytes.Buffer
	buf.Write([]byte{0x89, 'P', 'N', 'G', '\r', '\n', 0x1A, '\n'})
	ihdr := make([]byte, 13)
	binary.BigEndian.PutUint32(ihdr[0:], uint32(w))
	binary.BigEndian.PutUint32(ihdr[4:], uint32(h))
	ihdr[8], ihdr[9] = 8, 2
	_ = binary.Write(&buf, binary.BigEndian, uint32(len(ihdr)))
	buf.WriteString("IHDR")
	buf.Write(ihdr)
	buf.Write([]byte{0, 0, 0, 0}) // CRC tidak dicek DecodeConfig
	return buf.Bytes()
}

func TestJPEGExifOrientation(t *testing.T) {
	// JPEG 4x2 dengan APP1 EXIF orientation=6 (putar 90 CW):
	// hasil convert harus 2x4 (tegak), bukan 4x2 miring.
	var jpgBuf bytes.Buffer
	if err := jpeg.Encode(&jpgBuf, photoLike(400, 200), nil); err != nil {
		t.Fatal(err)
	}
	withExif := insertExifOrientation(jpgBuf.Bytes(), 6)
	if got := jpegOrientation(withExif); got != 6 {
		t.Fatalf("jpegOrientation = %d, want 6", got)
	}
	if got := jpegOrientation(jpgBuf.Bytes()); got != 1 {
		t.Fatalf("tanpa EXIF orientation = %d, want 1", got)
	}
	sanitized, ok := sanitizeImage(withExif, ".jpg")
	if !ok {
		t.Fatal("sanitize jpeg exif gagal")
	}
	converted, ok := convertToWebP(context.Background(),
		sanitized, ".jpg", "banners", jpegOrientation(withExif))
	if !ok {
		t.Fatal("convert jpeg exif gagal")
	}
	cfg, _ := webp.DecodeConfig(bytes.NewReader(converted.main))
	if cfg.Width != 200 || cfg.Height != 400 {
		t.Fatalf("hasil orientasi %dx%d, want 200x400", cfg.Width, cfg.Height)
	}
}

func insertExifOrientation(jpegData []byte, orientation int) []byte {
	// APP1: "Exif\0\0" + TIFF little-endian, IFD0 satu entri
	// tag 0x0112 SHORT.
	tiff := []byte{'I', 'I', 42, 0, 8, 0, 0, 0, 1, 0,
		0x12, 0x01, 3, 0, 1, 0, 0, 0, byte(orientation), 0, 0, 0,
		0, 0, 0, 0}
	payload := append([]byte("Exif\x00\x00"), tiff...)
	segment := []byte{0xFF, 0xE1, 0, byte(len(payload) + 2)}
	segment = append(segment, payload...)
	out := append([]byte{}, jpegData[:2]...)
	out = append(out, segment...)
	return append(out, jpegData[2:]...)
}

func TestWebPMigrateIdempotentKeepsOriginal(t *testing.T) {
	dir := t.TempDir()
	banners := filepath.Join(dir, "banners")
	if err := os.MkdirAll(banners, 0o755); err != nil {
		t.Fatal(err)
	}
	base := strings.Repeat("ab", 16)
	var jpgBuf bytes.Buffer
	if err := jpeg.Encode(&jpgBuf, photoLike(2000, 1200),
		&jpeg.Options{Quality: 92}); err != nil {
		t.Fatal(err)
	}
	origPath := filepath.Join(banners, base+".jpg")
	if err := os.WriteFile(origPath, jpgBuf.Bytes(), 0o644); err != nil {
		t.Fatal(err)
	}
	// Dry-run tidak menulis apa pun.
	stats, err := MigrateUploadsToWebP(dir, false, 0, nil)
	if err != nil || stats.WouldConvert != 1 || stats.Converted != 0 {
		t.Fatalf("dry-run stats=%+v err=%v", stats, err)
	}
	if fileExists(filepath.Join(banners, base+".webp")) {
		t.Fatal("dry-run menulis berkas")
	}
	// Apply: utama webp + varian ada, original utuh persis.
	stats, err = MigrateUploadsToWebP(dir, true, 0, nil)
	if err != nil || stats.Converted != 1 {
		t.Fatalf("apply stats=%+v err=%v", stats, err)
	}
	for _, name := range []string{base + ".webp", base + "-480.webp", base + "-960.webp"} {
		data, err := os.ReadFile(filepath.Join(banners, name))
		if err != nil {
			t.Fatalf("hasil migrasi %s: %v", name, err)
		}
		if _, err := webp.DecodeConfig(bytes.NewReader(data)); err != nil {
			t.Fatalf("hasil migrasi %s tidak ter-decode: %v", name, err)
		}
	}
	after, _ := os.ReadFile(origPath)
	if !bytes.Equal(after, jpgBuf.Bytes()) {
		t.Fatal("original berubah saat migrasi")
	}
	t.Logf("migrasi %dKB -> webp+varian %dKB",
		stats.BytesBefore/1024, stats.BytesAfter/1024)
	// Jalan kedua: idempoten, tidak convert ulang.
	stats, err = MigrateUploadsToWebP(dir, true, 0, nil)
	if err != nil || stats.Converted != 0 || stats.AlreadyDone != 1 {
		t.Fatalf("jalan kedua stats=%+v err=%v", stats, err)
	}
}

func TestServeVariantLazyAndFallback(t *testing.T) {
	dir := t.TempDir()
	banners := filepath.Join(dir, "banners")
	if err := os.MkdirAll(banners, 0o755); err != nil {
		t.Fatal(err)
	}
	base := strings.Repeat("cd", 16)
	var jpgBuf bytes.Buffer
	if err := jpeg.Encode(&jpgBuf, photoLike(2000, 1200),
		&jpeg.Options{Quality: 92}); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(banners, base+".jpg"),
		jpgBuf.Bytes(), 0o644); err != nil {
		t.Fatal(err)
	}
	s := &server{cfg: config.Config{UploadDir: dir}}
	serve := func(name string) *httptest.ResponseRecorder {
		req := httptest.NewRequest(http.MethodGet, "/uploads/banners/"+name, nil)
		rctx := chi.NewRouteContext()
		rctx.URLParams.Add("name", name)
		rec := httptest.NewRecorder()
		s.serveBanner(rec, req.WithContext(
			context.WithValue(req.Context(), chi.RouteCtxKey, rctx)))
		return rec
	}
	// Varian belum ada: dibuat malas, disajikan sebagai webp.
	rec := serve(base + "-480.webp")
	if rec.Code != 200 || rec.Header().Get("Content-Type") != "image/webp" {
		t.Fatalf("varian malas: %d %q", rec.Code, rec.Header().Get("Content-Type"))
	}
	if !fileExists(filepath.Join(banners, base+"-480.webp")) {
		t.Fatal("varian malas tidak tersimpan")
	}
	// Utama webp dari original jpg juga dibuat malas.
	rec = serve(base + ".webp")
	if rec.Code != 200 || rec.Header().Get("Content-Type") != "image/webp" {
		t.Fatalf("utama webp malas: %d %q", rec.Code, rec.Header().Get("Content-Type"))
	}
	// Lebar karangan di luar spec: 404, tidak dibuatkan.
	if rec := serve(base + "-123.webp"); rec.Code != 404 {
		t.Fatalf("lebar karangan: %d, want 404", rec.Code)
	}
	// Base tidak dikenal: 404.
	if rec := serve(strings.Repeat("ef", 16) + "-480.webp"); rec.Code != 404 {
		t.Fatalf("base asing: %d, want 404", rec.Code)
	}
	// Original rusak: varian jatuh ke original (srcset tidak
	// broken), cache pendek.
	badBase := strings.Repeat("12", 16)
	bad := append([]byte{0xFF, 0xD8, 0xFF, 0xE0}, bytes.Repeat([]byte{1}, 100)...)
	// Sajikan lolos sniff jpeg tapi decode gagal total:
	// pakai header SOI+APP0 saja yang terpotong.
	if err := os.WriteFile(filepath.Join(banners, badBase+".jpg"),
		bad, 0o644); err != nil {
		t.Fatal(err)
	}
	rec = serve(badBase + "-480.webp")
	if rec.Code != 200 ||
		!strings.Contains(rec.Header().Get("Cache-Control"), "max-age=3600") {
		t.Fatalf("fallback original: %d cache=%q",
			rec.Code, rec.Header().Get("Cache-Control"))
	}
}
