package app

// Migrasi gambar lama lokal -> R2 (panel admin, Super User).
//
// Kontrak panel (frontend paralel):
//   GET  /api/v1/admin/akspen-r2-migrate
//        -> {configured: bool, local_refs: int}
//   POST /api/v1/admin/akspen-r2-migrate  {dry_run: bool}
//        -> {dry_run, scanned, copied, updated, skipped,
//            failed, configured}
// Belum terkonfigurasi: POST 503 image_storage_not_configured
// (dry-run pun), GET tetap menjawab configured:false +
// hitungan referensi lokal tersisa.
//
// Alur per referensi lokal /uploads/<subdir>/<name> yang
// ditemukan di permukaan DB yang dikenal (kolom gambar, teks
// body/detail/sinopsis, JSON pages/settings):
//   1. berkas lokal harus ada (symlink ditolak);
//   2. varian WebP dibuatkan bila bisa (ensureWebPVariants,
//      original tidak disentuh) lalu salinan di-PUT ke R2:
//      nama persis <subdir>/<name>, saudara .webp bila ada,
//      dan varian -<lebar>.webp (yang belum ada diisi bytes
//      utama supaya srcset tidak 404 di R2);
//   3. verifikasi publik: HEAD (fallback GET) URL media yang
//      akan jadi referensi baru harus 200 dan ukurannya sama
//      persis dengan objek yang di-PUT — fetch hanya ke host
//      domain publik R2 terkonfigurasi, pola path terkunci;
//   4. BARU referensi DB diganti ke URL media, dalam satu
//      transaksi kecil per referensi (semua permukaan +
//      registry kuota akspen_uploads.path ikut pindah supaya
//      cleanup lokal tidak pernah menyentuhnya).
// Gagal di langkah mana pun = referensi lama utuh, dihitung
// failed, dan batch berikutnya bisa mengulang (idempoten:
// referensi yang sudah URL media tidak ditemukan lagi oleh
// penemuan, jadi resume alami). Berkas lokal TIDAK PERNAH
// dihapus di batch ini — salinan lokal adalah jalan rollback.
// Dry-run hanya menghitung: scanned = total referensi lokal,
// failed = yang berkas lokalnya hilang (bakal gagal), tidak
// ada PUT/update. POST sungguhan memproses maks
// r2MigrationBatchLimit referensi per panggilan (panel
// mengulang sampai local_refs habis / tidak ada kemajuan);
// scanned = yang dicoba panggilan ini, copied = referensi
// yang salin+verifikasi+update-nya tuntas, updated = total
// baris DB yang berubah, skipped = referensi yang ternyata
// sudah bukan lokal.

import (
	"context"
	"errors"
	"io"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"sync"
	"time"
)

const (
	r2MigrationBatchLimit = 50
	r2MigrationWorkers    = 4
	// Berkas lama era sebelum batas 5MB: salinan dibaca
	// dengan batas longgar yang sama seperti convert lazy.
	r2MigrationMaxFileBytes = 10 << 20
)

// r2RefSurface: satu permukaan referensi gambar di DB.
// kind exact = kolom bernilai persis path/URL gambar;
// text = path tersemat di teks; json = tersemat di JSONB.
type r2RefSurface struct {
	table, column, kind string
}

var r2RefSurfaces = []r2RefSurface{
	{"novels", "cover_url", "exact"},
	{"users", "avatar_url", "exact"},
	{"users", "banner_url", "exact"},
	{"akspen_materials", "image_url", "exact"},
	{"akspen_bank_items", "image_url", "exact"},
	{"hero_slides", "image_url", "exact"},
	{"akspen_home_config", "hero_image_url", "exact"},
	{"coin_events", "banner_url", "exact"},
	{"adaptations", "cover_url", "exact"},
	{"cover_contracts", "delivered_cover_url", "exact"},
	{"cover_sketch_deliveries", "cover_url", "exact"},
	{"illustrator_portfolio", "image_url", "exact"},
	{"posts", "image_url", "exact"},
	{"novels", "synopsis", "text"},
	{"akspen_materials", "body", "text"},
	{"akspen_bank_items", "detail", "text"},
	{"chapters", "body", "text"},
	{"chapter_pending_edits", "body", "text"},
	{"adaptation_chapters", "pages", "json"},
	{"akspen_settings", "value", "json"},
	{"content_moderation", "snapshot", "json"},
}

// Pola path lokal di SQL (Postgres ARE): nama acak kita saja,
// varian -<lebar>.webp tidak ikut (bukan referensi DB).
const r2LocalPathSQLPattern = `/uploads/[a-z][a-z0-9_-]*/[a-f0-9]{32}\.(jpg|png|webp)`

// discoverLocalImageRefs menemukan path lokal berbeda yang
// masih dirujuk permukaan yang dikenal, terurut supaya batch
// deterministik dan bisa di-resume.
func (s *server) discoverLocalImageRefs(ctx context.Context) ([]string, error) {
	found := map[string]bool{}
	for _, surface := range r2RefSurfaces {
		var query string
		switch surface.kind {
		case "exact":
			// Nilai persis path lokal, atau URL absolut host
			// sendiri yang menunjuk path yang sama.
			query = `SELECT DISTINCT (regexp_matches(` + surface.column +
				`, '^(?:https://(?:www\.)?akspenrusa\.my\.id)?(` +
				r2LocalPathSQLPattern + `)$'))[1] FROM ` + surface.table +
				` WHERE ` + surface.column + ` LIKE '%/uploads/%'`
		case "text":
			query = `SELECT DISTINCT (regexp_matches(COALESCE(` +
				surface.column + `, ''), '(` + r2LocalPathSQLPattern +
				`)', 'g'))[1] FROM ` + surface.table +
				` WHERE position('/uploads/' in COALESCE(` +
				surface.column + `, '')) > 0`
		case "json":
			query = `SELECT DISTINCT (regexp_matches(` + surface.column +
				`::text, '(` + r2LocalPathSQLPattern + `)', 'g'))[1] FROM ` +
				surface.table + ` WHERE position('/uploads/' in ` +
				surface.column + `::text) > 0`
		}
		rows, err := s.pool.Query(ctx, query)
		if err != nil {
			return nil, err
		}
		for rows.Next() {
			var path string
			if err := rows.Scan(&path); err == nil {
				if _, _, ok := parseLocalUploadPath(path); ok {
					found[path] = true
				}
			}
		}
		err = rows.Err()
		rows.Close()
		if err != nil {
			return nil, err
		}
	}
	refs := make([]string, 0, len(found))
	for path := range found {
		refs = append(refs, path)
	}
	sort.Strings(refs)
	return refs, nil
}

// applyR2MigrationRef mengganti semua kemunculan referensi
// lokal (path persis + bentuk absolut host sendiri) menjadi
// URL media di semua permukaan + registry kuota, satu
// transaksi kecil. Hanya path persis yang terverifikasi yang
// diganti; teks lain tidak disentuh.
func (s *server) applyR2MigrationRef(ctx context.Context,
	localPath, mediaURL string) (int, error) {
	abs := "https://akspenrusa.my.id" + localPath
	absWWW := "https://www.akspenrusa.my.id" + localPath
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return 0, err
	}
	defer func() { _ = tx.Rollback(ctx) }()
	updated := 0
	for _, surface := range r2RefSurfaces {
		var query string
		var args []any
		switch surface.kind {
		case "exact":
			query = `UPDATE ` + surface.table + ` SET ` + surface.column +
				` = $1 WHERE ` + surface.column + ` IN ($2, $3, $4)`
			args = []any{mediaURL, localPath, abs, absWWW}
		case "text":
			// Bentuk absolut diganti dulu supaya sisa path
			// telanjang tidak menempel di belakang host lama.
			query = `UPDATE ` + surface.table + ` SET ` + surface.column +
				` = replace(replace(replace(` + surface.column +
				`, $3, $1), $4, $1), $2, $1) WHERE position($2 in ` +
				surface.column + `) > 0`
			args = []any{mediaURL, localPath, abs, absWWW}
		case "json":
			query = `UPDATE ` + surface.table + ` SET ` + surface.column +
				` = replace(replace(replace(` + surface.column +
				`::text, $3, $1), $4, $1), $2, $1)::jsonb` +
				` WHERE position($2 in ` + surface.column + `::text) > 0`
			args = []any{mediaURL, localPath, abs, absWWW}
		}
		tag, err := tx.Exec(ctx, query, args...)
		if err != nil {
			return 0, err
		}
		updated += int(tag.RowsAffected())
	}
	// Registry kuota ikut pindah ke URL media: barisnya lalu
	// kebal cleanup lokal dan berkas lokal salinan rollback
	// tidak pernah dihapus cleanup.
	if _, err := tx.Exec(ctx,
		`UPDATE akspen_uploads SET path = $1 WHERE path = $2`,
		mediaURL, localPath); err != nil {
		return 0, err
	}
	if err := tx.Commit(ctx); err != nil {
		return 0, err
	}
	return updated, nil
}

// readLocalUploadFile membaca berkas unggahan lokal dengan
// batas ukuran; symlink/bukan berkas biasa ditolak.
func readLocalUploadFile(path string) ([]byte, error) {
	info, err := os.Lstat(path)
	if err != nil || !info.Mode().IsRegular() ||
		info.Size() == 0 || info.Size() > r2MigrationMaxFileBytes {
		return nil, errors.New("local image file unavailable")
	}
	return os.ReadFile(path)
}

// verifyMediaObject memastikan URL media publik hidup: 200
// dan ukuran sama persis. Fetch terkunci ke host domain
// publik R2 terkonfigurasi + pola path gambar kita
// (anti-SSRF: URL ini hasil susunan server, tapi guard tetap
// ditegakkan supaya tidak ada jalur fetch host bebas).
func (s *server) verifyMediaObject(ctx context.Context,
	cfg r2EffectiveConfig, mediaURL string, wantBytes int64) error {
	parsed, err := url.Parse(mediaURL)
	base, baseErr := url.Parse(cfg.PublicBaseURL)
	if err != nil || baseErr != nil || parsed.Scheme != "https" ||
		parsed.Host != base.Host || parsed.User != nil ||
		parsed.RawQuery != "" || parsed.Fragment != "" {
		return errors.New("media verify url rejected")
	}
	parts := strings.Split(strings.TrimPrefix(parsed.Path, "/"), "/")
	if len(parts) != 2 || !ownImageSubdirs[parts[0]] ||
		!coverNameRe.MatchString(parts[1]) {
		return errors.New("media verify url rejected")
	}
	client := s.r2VerifyClientOverride
	if client == nil {
		client = &http.Client{
			Timeout: 10 * time.Second,
			Transport: &http.Transport{
				DialContext:         aiDialContext,
				ForceAttemptHTTP2:   true,
				TLSHandshakeTimeout: 5 * time.Second,
			},
			CheckRedirect: func(req *http.Request, via []*http.Request) error {
				if len(via) >= 2 || req.URL.Scheme != "https" ||
					req.URL.Host != base.Host {
					return errors.New("media verify redirect blocked")
				}
				return nil
			},
		}
	}
	ctx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()
	head, err := http.NewRequestWithContext(ctx, http.MethodHead, mediaURL, nil)
	if err != nil {
		return errors.New("media verify request invalid")
	}
	resp, err := client.Do(head)
	if err == nil {
		_, _ = io.Copy(io.Discard, io.LimitReader(resp.Body, 4096))
		_ = resp.Body.Close()
		if resp.StatusCode == http.StatusOK &&
			resp.ContentLength == wantBytes {
			return nil
		}
		if resp.StatusCode != http.StatusMethodNotAllowed &&
			resp.StatusCode != http.StatusNotImplemented &&
			resp.ContentLength >= 0 {
			return errors.New("media verify mismatch")
		}
		// HEAD tidak didukung / ukuran tidak diumumkan:
		// buktikan lewat GET terbatas di bawah.
	}
	get, err := http.NewRequestWithContext(ctx, http.MethodGet, mediaURL, nil)
	if err != nil {
		return errors.New("media verify request invalid")
	}
	resp, err = client.Do(get)
	if err != nil {
		return errors.New("media verify unreachable")
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return errors.New("media verify mismatch")
	}
	if ct := resp.Header.Get("Content-Type"); ct != "" &&
		!strings.HasPrefix(ct, "image/") {
		return errors.New("media verify mismatch")
	}
	data, err := io.ReadAll(io.LimitReader(resp.Body, wantBytes+1))
	if err != nil || int64(len(data)) != wantBytes {
		return errors.New("media verify mismatch")
	}
	return nil
}

// migrateOneLocalImage menjalankan salin -> verifikasi ->
// apply untuk satu referensi. skipped=true bila referensi
// ternyata sudah bukan path lokal (sudah media = idempoten).
// apply hanya dipanggil sesudah verifikasi publik lolos.
func (s *server) migrateOneLocalImage(ctx context.Context,
	cfg r2EffectiveConfig, localPath string,
	apply func(ctx context.Context, mediaURL string) (int, error),
) (updated int, skipped bool, err error) {
	subdir, name, ok := parseLocalUploadPath(localPath)
	if !ok {
		return 0, true, nil
	}
	dir := s.uploadsSubdir(subdir)
	mainData, err := readLocalUploadFile(filepath.Join(dir, name))
	if err != nil {
		return 0, false, err
	}
	base := name[:32]
	// Saudara WebP + varian dibuatkan bila bisa (original
	// tidak diubah/dihapus); gagal convert bukan gagal
	// migrasi — nama persis tetap disalin apa adanya.
	if _, hasSpec := webpSpecs[subdir]; hasSpec {
		ensureWebPVariants(ctx, dir, subdir, base)
	}
	refName, refData := name, mainData
	if name != base+".webp" {
		if webpData, readErr := readLocalUploadFile(
			filepath.Join(dir, base+".webp")); readErr == nil {
			refName, refData = base+".webp", webpData
		}
	}
	// PUT nama persis dulu (fidelitas/rollback), lalu saudara
	// .webp yang jadi referensi baru bila berbeda, lalu
	// varian: yang ada di disk disalin, yang belum ada diisi
	// bytes referensi supaya srcset frontend tidak 404.
	if err := s.putR2Object(ctx, cfg, subdir, name, mainData); err != nil {
		return 0, false, err
	}
	if refName != name {
		if err := s.putR2Object(ctx, cfg, subdir, refName, refData); err != nil {
			return 0, false, err
		}
	}
	if spec, hasSpec := webpSpecs[subdir]; hasSpec {
		for _, width := range spec.widths {
			variantName := r2VariantName(base, width)
			variantData, readErr := readLocalUploadFile(
				filepath.Join(dir, variantName))
			if readErr != nil {
				variantData = refData
			}
			if err := s.putR2Object(ctx, cfg, subdir,
				variantName, variantData); err != nil {
				return 0, false, err
			}
		}
	}
	mediaURL := mediaImageURL(cfg, subdir, refName)
	if err := s.verifyMediaObject(ctx, cfg, mediaURL,
		int64(len(refData))); err != nil {
		return 0, false, err
	}
	updated, err = apply(ctx, mediaURL)
	if err != nil {
		return 0, false, err
	}
	return updated, false, nil
}

type r2MigrationReport struct {
	DryRun     bool `json:"dry_run"`
	Scanned    int  `json:"scanned"`
	Copied     int  `json:"copied"`
	Updated    int  `json:"updated"`
	Skipped    int  `json:"skipped"`
	Failed     int  `json:"failed"`
	Configured bool `json:"configured"`
	// Error: alasan gagal pertama yang aman tampil
	// (mis. r2_accessdenied = token R2 read-only).
	Error string `json:"error,omitempty"`
}

// runR2Migration memproses refs (sudah terurut) dengan batas
// batch + pekerja terbatas. apply dipisah supaya inti
// salin-verifikasi-update bisa diuji tanpa DB.
func (s *server) runR2Migration(ctx context.Context,
	cfg r2EffectiveConfig, refs []string, dryRun bool,
	apply func(ctx context.Context, localPath, mediaURL string) (int, error),
) r2MigrationReport {
	report := r2MigrationReport{DryRun: dryRun, Configured: cfg.configured()}
	if dryRun {
		report.Scanned = len(refs)
		for _, ref := range refs {
			subdir, name, ok := parseLocalUploadPath(ref)
			if !ok {
				report.Skipped++
				continue
			}
			if _, err := readLocalUploadFile(
				filepath.Join(s.uploadsSubdir(subdir), name)); err != nil {
				report.Failed++
			}
		}
		return report
	}
	if len(refs) > r2MigrationBatchLimit {
		refs = refs[:r2MigrationBatchLimit]
	}
	type outcome struct {
		updated int
		skipped bool
		err     error
	}
	jobs := make(chan string)
	outcomes := make(chan outcome, len(refs))
	var wg sync.WaitGroup
	for i := 0; i < r2MigrationWorkers; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			for ref := range jobs {
				updated, skipped, err := s.migrateOneLocalImage(
					ctx, cfg, ref,
					func(ctx context.Context, mediaURL string) (int, error) {
						return apply(ctx, ref, mediaURL)
					})
				outcomes <- outcome{updated, skipped, err}
			}
		}()
	}
	sent := 0
sendLoop:
	for _, ref := range refs {
		select {
		case jobs <- ref:
			sent++
		case <-ctx.Done():
			break sendLoop
		}
	}
	close(jobs)
	wg.Wait()
	close(outcomes)
	report.Scanned = sent
	for o := range outcomes {
		switch {
		case o.err != nil:
			report.Failed++
			if report.Error == "" {
				report.Error = r2FailureReason(o.err)
			}
		case o.skipped:
			report.Skipped++
		default:
			report.Copied++
			report.Updated += o.updated
		}
	}
	return report
}

// GET /admin/akspen-r2-migrate — Super User saja.
func (s *server) adminGetAkspenR2Migrate(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if u.Classification != "super_admin" {
		writeError(w, http.StatusForbidden, "forbidden")
		return
	}
	cfg := s.effectiveR2Config(r.Context())
	localRefs := 0
	if s.pool != nil {
		refs, err := s.discoverLocalImageRefs(r.Context())
		if err != nil {
			s.serverError(w, err)
			return
		}
		localRefs = len(refs)
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"configured": cfg.configured(),
		"local_refs": localRefs,
	})
}

// POST /admin/akspen-r2-migrate {dry_run} — Super User saja.
func (s *server) adminPostAkspenR2Migrate(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if u.Classification != "super_admin" {
		writeError(w, http.StatusForbidden, "forbidden")
		return
	}
	var body struct {
		DryRun bool `json:"dry_run"`
	}
	if !decodeStrict(w, r, &body, 4096, true) {
		return
	}
	cfg := s.effectiveR2Config(r.Context())
	if !cfg.configured() {
		writeError(w, http.StatusServiceUnavailable,
			"image_storage_not_configured")
		return
	}
	if s.pool == nil {
		s.serverError(w, errors.New("r2 migration store unavailable"))
		return
	}
	refs, err := s.discoverLocalImageRefs(r.Context())
	if err != nil {
		s.serverError(w, err)
		return
	}
	report := s.runR2Migration(r.Context(), cfg, refs, body.DryRun,
		func(ctx context.Context, localPath, mediaURL string) (int, error) {
			return s.applyR2MigrationRef(ctx, localPath, mediaURL)
		})
	// Audit log dengan angka laporan (tanpa path/secret):
	// siapa menjalankan migrasi/dry-run dan hasilnya apa.
	auditCtx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	_ = auditAdmin(auditCtx, s.pool, u.ID,
		"akspen_r2_migrate.run", "akspen_r2_migration", "",
		map[string]any{
			"dry_run": report.DryRun, "scanned": report.Scanned,
			"copied": report.Copied, "updated": report.Updated,
			"skipped": report.Skipped, "failed": report.Failed,
		})
	writeJSON(w, http.StatusOK, report)
}
