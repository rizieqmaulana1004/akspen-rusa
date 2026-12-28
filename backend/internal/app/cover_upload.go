package app

// Manual cover upload for the writer studio (Maulana, 2026-12-13):
// authors who already have a cover upload it directly instead of
// commissioning an illustrator.
//
// Storage: files land on disk under <UPLOAD_DIR>/covers/ with random
// names and are served read-only at /uploads/covers/<name>. That fits
// the full-VPS deployment (compose volume); object storage (R2) can
// replace the disk later without changing cover_url semantics much.
//
// Security: auth + author role, ownership checked for attach/remove,
// 5MB cap, content-type sniffed from the bytes (jpg/png/webp only —
// the client-supplied name/type are never trusted), random filename,
// served with nosniff + immutable caching. Nothing executable can be
// stored or served. Uploads are additionally sanitised before they
// touch disk (sanitizeImage): EXIF/XMP/text metadata stripped (a
// phone-photo avatar otherwise publishes its GPS coordinates),
// trailing bytes after the image end truncated (polyglot payloads),
// structure validated, and pixel dimensions capped (decompression
// bombs). Sanitising is container surgery, not re-encoding, so
// quality and colour profiles survive untouched.

import (
	"bytes"
	"crypto/rand"
	"encoding/binary"
	"encoding/hex"
	"errors"
	"hash/crc32"
	"image"
	_ "image/jpeg" // DecodeConfig format registration
	_ "image/png"  // DecodeConfig format registration
	"io"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"
)

const maxCoverBytes = 5 << 20 // 5MB

// Sniffed content type -> stored extension. Only raster covers.
var coverTypes = map[string]string{
	"image/jpeg": ".jpg",
	"image/png":  ".png",
	"image/webp": ".webp",
}

var coverNameRe = regexp.MustCompile(`^[a-f0-9]{32}\.(jpg|png|webp)$`)

// validCoverURL accepts external http(s) covers plus our own uploaded
// cover paths (create-novel flow attaches an upload by path).
// validExternalCoverURL accepts an external http(s) cover URL, the
// same rule createNovel applies; fanfic creation shares it so the
// two flows cannot drift apart.
func validExternalCoverURL(cover string) bool {
	if len(cover) > 2048 {
		return false
	}
	parsed, err := url.Parse(cover)
	return err == nil && (parsed.Scheme == "http" || parsed.Scheme == "https") &&
		parsed.Host != ""
}

// validCoverURL: unggahan cover sendiri dua bentuk — path
// lokal lama /uploads/covers/<32hex>.<ext> atau URL media R2
// https://media.akspenrusa.my.id/covers/<32hex>.webp
// (akspen_r2_images.go). URL eksternal lain lewat
// validExternalCoverURL di pemanggil yang mengizinkannya.
func validCoverURL(cover string) bool {
	return validOwnImageURL(cover, "covers")
}

// localCoverName: nama berkas lokal bila cover berbentuk
// path lokal lama; URL media/eksternal bukan berkas lokal.
func localCoverName(cover string) (string, bool) {
	subdir, name, ok := parseLocalUploadPath(cover)
	if !ok || subdir != "covers" {
		return "", false
	}
	return name, true
}

func (s *server) uploadsSubdir(subdir string) string {
	dir := s.cfg.UploadDir
	if dir == "" {
		dir = "uploads"
	}
	return filepath.Join(dir, subdir)
}

func (s *server) coversDir() string { return s.uploadsSubdir("covers") }

// saveCoverUpload validates and stores the multipart "cover" file,
// returning its public path (/uploads/covers/<random>.<ext>).
func (s *server) saveCoverUpload(w http.ResponseWriter, r *http.Request) (string, bool) {
	return s.saveImageUpload(w, r, "cover", "covers")
}

// saveImageUpload is the shared raster-upload guard (cover/avatar/
// banner/materi/hero/pengumuman/posts/portfolio): sniffed
// jpg/png/webp only, random name, 5MB cap. R2 terkonfigurasi =
// simpan ke R2 dan kembalikan URL media penuh; belum = berkas
// lokal /uploads/<subdir>/<name> seperti sebelumnya
// (akspen_r2_images.go).
func (s *server) saveImageUpload(w http.ResponseWriter, r *http.Request, field, subdir string) (string, bool) {
	r.Body = http.MaxBytesReader(w, r.Body, maxCoverBytes+(1<<20))
	// Memori multipart dibatasi 1MB; sisanya spill ke file
	// sementara (dihapus RemoveAll di bawah), jadi unggahan
	// 5MB bersamaan tidak menahan 5MB RAM per request di VPS
	// kecil. Sanitasi tetap membaca file utuh (maks 5MB).
	if err := r.ParseMultipartForm(1 << 20); err != nil {
		writeError(w, http.StatusBadRequest, "invalid_upload")
		return "", false
	}
	// Parts that spilled past the in-memory budget live in temp
	// files; without RemoveAll every oversized upload leaks one.
	defer func() { _ = r.MultipartForm.RemoveAll() }()
	file, _, err := r.FormFile(field)
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid_upload")
		return "", false
	}
	defer file.Close()
	data, err := io.ReadAll(io.LimitReader(file, maxCoverBytes+1))
	if err != nil || len(data) == 0 {
		writeError(w, http.StatusBadRequest, "invalid_upload")
		return "", false
	}
	if len(data) > maxCoverBytes {
		writeError(w, http.StatusRequestEntityTooLarge, "cover_too_large")
		return "", false
	}
	ext, ok := coverTypes[http.DetectContentType(data)]
	if !ok {
		writeError(w, http.StatusBadRequest, "invalid_cover_type")
		return "", false
	}
	// Orientasi EXIF dibaca sebelum sanitasi membuangnya,
	// supaya hasil convert WebP tampil tegak (image_webp.go).
	orientation := 1
	if ext == ".jpg" {
		orientation = jpegOrientation(data)
	}
	// Sniffing only proves the first bytes look like an image.
	// Validate the container, strip metadata, and drop anything
	// appended after the image proper before storing.
	data, ok = sanitizeImage(data, ext)
	if !ok {
		writeError(w, http.StatusBadRequest, "invalid_cover_type")
		return "", false
	}
	// Convert WebP otomatis + varian kartu/detail untuk
	// banners/covers/avatars. Gagal convert (animasi, decode
	// rusak, piksel raksasa) bukan gagal unggah: berkas hasil
	// sanitasi disimpan apa adanya seperti sebelumnya.
	var variants map[int][]byte
	if converted, ok := convertToWebP(r.Context(), data, ext, subdir, orientation); ok {
		data, ext, variants = converted.main, ".webp", converted.variants
	}
	// R2 terkonfigurasi = semua gambar ke R2
	// (akspen_r2_images.go); belum = fallback lokal persis
	// seperti sebelumnya. Keputusan diambil sekali di sini
	// supaya satu unggahan tidak setengah R2 setengah lokal.
	r2Cfg := s.effectiveR2Config(r.Context())
	toR2 := r2Cfg.configured()
	if toR2 && ext != ".webp" {
		// Convert WebP gagal (di atas batas decode / decode
		// rusak): di R2 hanya WebP yang disimpan (kontrak URL
		// media .webp), jadi tolak jelas, jangan simpan
		// jpg/png diam-diam ke disk. WebP animasi ext-nya
		// tetap .webp dan lolos apa adanya.
		writeError(w, http.StatusBadRequest, "invalid_upload")
		return "", false
	}
	totalBytes := int64(len(data))
	for _, variant := range variants {
		totalBytes += int64(len(variant))
	}
	if toR2 {
		// Varian spec yang tidak dibuat convert ikut di-PUT
		// sebagai salinan utama (storeImageUploadR2); hitung
		// bytes-nya ke kuota sejak awal.
		if spec, ok := webpSpecs[subdir]; ok {
			for _, width := range spec.widths {
				if _, exists := variants[width]; !exists {
					totalBytes += int64(len(data))
				}
			}
		}
	}
	// Kuota total (akspen_uploads.go) + cleanup yatim
	// oportunistik sebelum file baru masuk disk/R2.
	uploaderID := ""
	if u, ok := userFromContext(r.Context()); ok {
		uploaderID = u.ID
	}
	s.cleanupOrphanUploads(r.Context())
	if !s.checkUploadQuota(r.Context(), uploaderID, totalBytes) {
		writeError(w, http.StatusRequestEntityTooLarge, "upload_quota_exceeded")
		return "", false
	}
	random := make([]byte, 16)
	if _, err := rand.Read(random); err != nil {
		s.serverError(w, err)
		return "", false
	}
	name := hex.EncodeToString(random) + ext
	if toR2 {
		imageURL, storedBytes, err := s.storeImageUploadR2(
			r.Context(), r2Cfg, subdir, name, data, variants)
		if err != nil {
			// PUT gagal = gagal jelas; tidak ada fallback
			// lokal diam-diam (referensi harus konsisten).
			writeImageStorageFailed(w)
			return "", false
		}
		// Registry kuota: path = URL media penuh, pola yang
		// sama dengan gambar bab; cleanup lokal tidak
		// menyentuh baris ber-path URL media.
		s.registerUploadRecord(r.Context(), uploaderID, subdir,
			name, imageURL, storedBytes)
		return imageURL, true
	}
	dir := s.uploadsSubdir(subdir)
	if err := os.MkdirAll(dir, 0o755); err != nil {
		s.serverError(w, err)
		return "", false
	}
	// O_EXCL: never follow a pre-planted symlink or overwrite an
	// existing file, however unlikely a 128-bit name collision is.
	f, err := os.OpenFile(filepath.Join(dir, name),
		os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0o644)
	if err != nil {
		s.serverError(w, err)
		return "", false
	}
	if _, err := f.Write(data); err != nil {
		_ = f.Close()
		_ = os.Remove(filepath.Join(dir, name))
		s.serverError(w, err)
		return "", false
	}
	if err := f.Close(); err != nil {
		_ = os.Remove(filepath.Join(dir, name))
		s.serverError(w, err)
		return "", false
	}
	// Varian di samping berkas utama (<acak>-480.webp dst).
	// Gagal tulis varian tidak menggagalkan unggahan: varian
	// dibuat ulang malas saat pertama diminta (serve).
	base := strings.TrimSuffix(name, ext)
	for width, variant := range variants {
		writeFileIfAbsent(variantPath(dir, base, width), variant)
	}
	// Registry hanya berkas utama: varian mengikuti nasib
	// utamanya di cleanup yatim (akspen_uploads.go).
	s.registerUpload(r.Context(), uploaderID, subdir, name, totalBytes)
	return "/uploads/" + subdir + "/" + name, true
}

// uploadCover: POST /author/cover-upload — upload-then-attach for the
// create-novel flow. Returns {"cover_url": "/uploads/covers/…"}.
func (s *server) uploadCover(w http.ResponseWriter, r *http.Request) {
	path, ok := s.saveCoverUpload(w, r)
	if !ok {
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"cover_url": path})
}

// ownNovel resolves slug + ownership for cover attach/remove.
func (s *server) ownNovel(w http.ResponseWriter, r *http.Request, u user) (string, bool) {
	slug := chi.URLParam(r, "slug")
	var novelID, authorID string
	err := s.pool.QueryRow(r.Context(),
		`SELECT id::text, author_id::text FROM novels
		  WHERE slug = $1 AND deleted_at IS NULL`, slug).
		Scan(&novelID, &authorID)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "novel_not_found")
		return "", false
	}
	if err != nil {
		s.serverError(w, err)
		return "", false
	}
	if authorID != u.ID && !isAdmin(u) {
		writeError(w, http.StatusForbidden, "forbidden")
		return "", false
	}
	return novelID, true
}

// uploadNovelCover: POST /author/novels/{slug}/cover — upload and set
// novels.cover_url in one step (novel manager).
func (s *server) uploadNovelCover(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	novelID, ok := s.ownNovel(w, r, u)
	if !ok {
		return
	}
	path, ok := s.saveCoverUpload(w, r)
	if !ok {
		return
	}
	if _, err := s.pool.Exec(r.Context(),
		`UPDATE novels SET cover_url = $1, updated_at = now() WHERE id = $2`,
		path, novelID); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"cover_url": path})
}

// removeNovelCover: DELETE /author/novels/{slug}/cover — clears
// cover_url (the file stays on disk; orphan cleanup is a later job).
func (s *server) removeNovelCover(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	novelID, ok := s.ownNovel(w, r, u)
	if !ok {
		return
	}
	if _, err := s.pool.Exec(r.Context(),
		`UPDATE novels SET cover_url = NULL, updated_at = now() WHERE id = $1`,
		novelID); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "cover_url": nil})
}

// serveCover: GET /uploads/covers/{name} — public, immutable, nosniff.
// Only our random names are served; anything else 404s.
func (s *server) serveCover(w http.ResponseWriter, r *http.Request) {
	s.serveUploadedImage(w, r, "covers")
}

func (s *server) serveAvatar(w http.ResponseWriter, r *http.Request) {
	s.serveUploadedImage(w, r, "avatars")
}

func (s *server) serveBanner(w http.ResponseWriter, r *http.Request) {
	s.serveUploadedImage(w, r, "banners")
}

func (s *server) serveUploadedImage(w http.ResponseWriter, r *http.Request, subdir string) {
	s.serveUploadedImageCache(w, r, subdir, "public, max-age=31536000, immutable")
}

func (s *server) serveUploadedImageCache(w http.ResponseWriter, r *http.Request, subdir, cacheControl string) {
	name := chi.URLParam(r, "name")
	match := variantNameRe.FindStringSubmatch(name)
	if match == nil {
		writeError(w, http.StatusNotFound, "not_found")
		return
	}
	base, variantWidth := match[1], match[2]
	dir := s.uploadsSubdir(subdir)
	path := filepath.Join(dir, name)
	// Varian WebP gambar lama yang belum dibuat (atau utama
	// .webp dari original .jpg/.png): buat sekali dari berkas
	// utama, terserialisasi, original tidak disentuh. Lebar
	// di luar spec subdir tidak pernah dibuatkan (anti CPU
	// DoS lewat lebar karangan) dan langsung 404.
	if variantWidth != "" {
		spec, known := webpSpecs[subdir]
		allowed := false
		if known {
			for _, width := range spec.widths {
				if variantWidth == strconv.Itoa(width) {
					allowed = true
				}
			}
		}
		if !allowed {
			writeError(w, http.StatusNotFound, "not_found")
			return
		}
	}
	if !fileExists(path) {
		if _, known := webpSpecs[subdir]; known {
			ensureWebPVariants(r.Context(), dir, subdir, base)
		}
		if !fileExists(path) {
			// Convert tidak bisa (animasi/rusak/raksasa):
			// sajikan original apa adanya supaya srcset
			// frontend tidak broken. Cache pendek: berkas
			// ini bukan varian yang diminta.
			for _, ext := range []string{".webp", ".jpg", ".png"} {
				if fileExists(filepath.Join(dir, base+ext)) {
					name = base + ext
					path = filepath.Join(dir, name)
					cacheControl = "public, max-age=3600"
					break
				}
			}
		}
	}
	// A symlink inside the upload dir (planted via some other
	// bug or local access) must not turn this public route into
	// a file-read primitive.
	info, err := os.Lstat(path)
	if err != nil || !info.Mode().IsRegular() {
		writeError(w, http.StatusNotFound, "not_found")
		return
	}
	f, err := os.Open(path)
	if err != nil {
		writeError(w, http.StatusNotFound, "not_found")
		return
	}
	defer f.Close()
	// Re-sniff on serve (512 byte pertama saja): bytes on disk
	// that no longer match the extension (tampering, partial
	// write) are not served. Sisanya di-stream ServeContent
	// (range/conditional) tanpa memuat file utuh ke memori —
	// penting di VPS 1GB dengan banyak gambar bersamaan.
	head := make([]byte, 512)
	n, _ := f.Read(head)
	if coverTypes[http.DetectContentType(head[:n])] != filepath.Ext(name) {
		writeError(w, http.StatusNotFound, "not_found")
		return
	}
	if _, err := f.Seek(0, io.SeekStart); err != nil {
		writeError(w, http.StatusNotFound, "not_found")
		return
	}
	contentType := "image/jpeg"
	switch filepath.Ext(name) {
	case ".png":
		contentType = "image/png"
	case ".webp":
		contentType = "image/webp"
	}
	w.Header().Set("Content-Type", contentType)
	w.Header().Set("Content-Disposition", "inline; filename=\""+name+"\"")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Header().Set("Cache-Control", cacheControl)
	http.ServeContent(w, r, name, info.ModTime(), f)
}

// --- Image sanitising ----------------------------------------------------
//
// Dimension caps: a 5MB file can declare a 100000x100000 canvas
// that expands to gigabytes in a viewer's browser. Covers and
// avatars display at a few hundred pixels; 8000px / 25MP is far
// beyond any legitimate upload.
const (
	maxImageDimension = 8000
	maxImagePixels    = 25_000_000
)

func imageDimensionsOK(w, h int) bool {
	return w > 0 && h > 0 && w <= maxImageDimension && h <= maxImageDimension &&
		int64(w)*int64(h) <= maxImagePixels
}

// sanitizeImage validates one uploaded raster image and returns
// the bytes safe to store: metadata stripped, trailing payload
// truncated. ok=false rejects the upload.
func sanitizeImage(data []byte, ext string) ([]byte, bool) {
	switch ext {
	case ".jpg", ".png":
		cfg, format, err := image.DecodeConfig(bytes.NewReader(data))
		if err != nil || !imageDimensionsOK(cfg.Width, cfg.Height) {
			return nil, false
		}
		if ext == ".jpg" && format == "jpeg" {
			return sanitizeJPEG(data)
		}
		if ext == ".png" && format == "png" {
			return sanitizePNG(data)
		}
		return nil, false
	case ".webp":
		return sanitizeWebP(data)
	}
	return nil, false
}

// sanitizeJPEG drops APP1 (EXIF/XMP), APP13 (Photoshop IRB), and
// COM segments, and truncates everything after EOI. APP0 (JFIF),
// APP2 (ICC colour profile), and APP14 (Adobe) stay. Segment
// parsing follows the marker stream, including entropy-coded scan
// data where 0xFF is byte-stuffed (FF00) and restart markers
// (FFD0-D7) appear inline; progressive files have several scans.
func sanitizeJPEG(data []byte) ([]byte, bool) {
	if len(data) < 4 || data[0] != 0xFF || data[1] != 0xD8 {
		return nil, false
	}
	out := make([]byte, 0, len(data))
	out = append(out, 0xFF, 0xD8)
	i := 2
	sawScan := false
	for i < len(data) {
		// Find the next marker: 0xFF, optional 0xFF fill, code.
		if data[i] != 0xFF {
			return nil, false
		}
		j := i + 1
		for j < len(data) && data[j] == 0xFF {
			j++
		}
		if j >= len(data) {
			return nil, false
		}
		marker := data[j]
		i = j + 1
		switch {
		case marker == 0xD9: // EOI: stop, drop trailing bytes.
			if !sawScan {
				return nil, false
			}
			return append(out, 0xFF, 0xD9), true
		case marker == 0x01 || (marker >= 0xD0 && marker <= 0xD8):
			// Standalone markers carry no payload. A second SOI
			// mid-file is a spliced image: reject.
			if marker == 0xD8 {
				return nil, false
			}
			out = append(out, 0xFF, marker)
		default:
			if i+2 > len(data) {
				return nil, false
			}
			segLen := int(binary.BigEndian.Uint16(data[i:]))
			if segLen < 2 || i+segLen > len(data) {
				return nil, false
			}
			segment := data[i : i+segLen]
			i += segLen
			drop := marker == 0xE1 || marker == 0xED || marker == 0xFE
			if !drop {
				out = append(out, 0xFF, marker)
				out = append(out, segment...)
			}
			if marker == 0xDA { // SOS: entropy data follows.
				sawScan = true
				start := i
				for i < len(data) {
					if data[i] != 0xFF {
						i++
						continue
					}
					if i+1 >= len(data) {
						return nil, false
					}
					next := data[i+1]
					if next == 0x00 || next == 0xFF ||
						(next >= 0xD0 && next <= 0xD7) {
						i += 2 // stuffed byte / fill / restart
						continue
					}
					break // a real marker ends the scan
				}
				out = append(out, data[start:i]...)
			}
		}
	}
	return nil, false // no EOI: truncated file
}

// sanitizePNG drops text/EXIF chunks (tEXt, iTXt, zTXt, eXIf,
// tIME) and truncates after IEND; chunk structure is validated
// so a spliced file is rejected, not stored.
func sanitizePNG(data []byte) ([]byte, bool) {
	signature := []byte{0x89, 'P', 'N', 'G', '\r', '\n', 0x1A, '\n'}
	if len(data) < len(signature) || !bytes.Equal(data[:8], signature) {
		return nil, false
	}
	out := make([]byte, 0, len(data))
	out = append(out, signature...)
	i := 8
	sawIHDR, sawIDAT := false, false
	for i+8 <= len(data) {
		length := int(binary.BigEndian.Uint32(data[i:]))
		typ := string(data[i+4 : i+8])
		end := i + 8 + length + 4
		if length < 0 || end > len(data) || end < i {
			return nil, false
		}
		chunk := data[i:end]
		// CRC is enforced for IHDR only: browsers render PNGs
		// whose IDAT/ancillary CRCs are wrong (the canonical
		// 1x1 transparent PNG in the test suite is one), and
		// rejecting those would break legitimate uploads for no
		// security gain — structure and dimensions are what
		// matter here, and DecodeConfig already validated IHDR.
		if typ == "IHDR" && crc32.ChecksumIEEE(chunk[4:8+length]) !=
			binary.BigEndian.Uint32(chunk[8+length:]) {
			return nil, false
		}
		i = end
		switch typ {
		case "IHDR":
			if sawIHDR || len(out) != 8 {
				return nil, false
			}
			sawIHDR = true
			out = append(out, chunk...)
		case "IDAT":
			sawIDAT = true
			out = append(out, chunk...)
		case "IEND":
			if !sawIHDR || !sawIDAT {
				return nil, false
			}
			return append(out, chunk...), true
		case "tEXt", "iTXt", "zTXt", "eXIf", "tIME":
			// Metadata: dropped.
		default:
			out = append(out, chunk...)
		}
	}
	return nil, false // no IEND
}

// sanitizeWebP drops EXIF/XMP chunks (clearing their VP8X feature
// flags), truncates past the RIFF size, and caps canvas size.
// Chunk structure is validated; the bitstream itself is not
// decoded (no WebP decoder in the stdlib), which is the honest
// limit here — the browser still only ever receives image/webp
// with nosniff.
func sanitizeWebP(data []byte) ([]byte, bool) {
	if len(data) < 20 || string(data[0:4]) != "RIFF" ||
		string(data[8:12]) != "WEBP" {
		return nil, false
	}
	riffEnd := 8 + int(binary.LittleEndian.Uint32(data[4:]))
	if riffEnd > len(data) || riffEnd < 20 {
		return nil, false
	}
	type chunk struct {
		typ  string
		body []byte // payload without header/padding
	}
	chunks := []chunk{}
	i := 12
	for i+8 <= riffEnd {
		typ := string(data[i : i+4])
		size := int(binary.LittleEndian.Uint32(data[i+4:]))
		end := i + 8 + size
		if size < 0 || end > riffEnd {
			return nil, false
		}
		chunks = append(chunks, chunk{typ, data[i+8 : end]})
		i = end
		if size%2 == 1 {
			i++ // chunks are word-aligned
		}
	}
	if len(chunks) == 0 {
		return nil, false
	}
	// First chunk must be the image (extended/lossy/lossless) and
	// carries the canvas dimensions in each variant.
	first := chunks[0]
	var w, h int
	switch first.typ {
	case "VP8X":
		if len(first.body) < 10 {
			return nil, false
		}
		w = 1 + int(first.body[4]) | int(first.body[5])<<8 | int(first.body[6])<<16
		h = 1 + int(first.body[7]) | int(first.body[8])<<8 | int(first.body[9])<<16
	case "VP8 ":
		if len(first.body) < 10 || first.body[3] != 0x9D ||
			first.body[4] != 0x01 || first.body[5] != 0x2A {
			return nil, false
		}
		w = int(binary.LittleEndian.Uint16(first.body[6:])) & 0x3FFF
		h = int(binary.LittleEndian.Uint16(first.body[8:])) & 0x3FFF
	case "VP8L":
		if len(first.body) < 5 || first.body[0] != 0x2F {
			return nil, false
		}
		bits := binary.LittleEndian.Uint32(first.body[1:])
		w = int(bits&0x3FFF) + 1
		h = int((bits>>14)&0x3FFF) + 1
	default:
		return nil, false
	}
	if !imageDimensionsOK(w, h) {
		return nil, false
	}
	out := make([]byte, 0, riffEnd)
	out = append(out, []byte("RIFF")...)
	out = append(out, 0, 0, 0, 0) // size patched below
	out = append(out, []byte("WEBP")...)
	for _, c := range chunks {
		if c.typ == "EXIF" || c.typ == "XMP " {
			continue
		}
		body := c.body
		if c.typ == "VP8X" && len(body) >= 1 {
			// Clear EXIF (0x08) + XMP (0x04) feature flags so the
			// header does not promise chunks we removed.
			body = append([]byte(nil), body...)
			body[0] &^= 0x08 | 0x04
		}
		out = append(out, []byte(c.typ)...)
		var sizeBuf [4]byte
		binary.LittleEndian.PutUint32(sizeBuf[:], uint32(len(body)))
		out = append(out, sizeBuf[:]...)
		out = append(out, body...)
		if len(body)%2 == 1 {
			out = append(out, 0)
		}
	}
	binary.LittleEndian.PutUint32(out[4:], uint32(len(out)-8))
	return out, true
}
