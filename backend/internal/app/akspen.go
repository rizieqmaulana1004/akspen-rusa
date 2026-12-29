package app

// AKSPEN RUSA dynamic content (2026-12-25): materials are articles
// managed by admins in /admin, and the homepage configuration
// (hero, announcement, featured material/event/novels, section
// order/visibility) is stored server-side. Materi tidak punya
// status (Rizieq, 2026-12-26): yang dibuat/diubah admin
// langsung terbit, kecuali admin menjadwalkan publish
// (scheduled_at, 2026-12-26): sebelum jadwalnya materi belum
// tampil publik di mana pun, admin tetap melihatnya. Kolom
// status lama dipertahankan internal
// dan selalu 'published' (migrasi 000114); API tidak menerima
// maupun mengembalikan status. Writes require staff actions.

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"regexp"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"
)

type akspenMaterial struct {
	ID    string `json:"id"`
	Slug  string `json:"slug"`
	Title string `json:"title"`
	// Theme = sub-tema teks bebas lama (Sudut Pandang, Dialog,
	// ...). TypeID/TypeName/TypeSlug = tipe dinamis 000099
	// (Kepenulisan, Bahasa, ...); ketiganya null bila materi
	// belum bertipe.
	Theme       string     `json:"theme"`
	TypeID      *string    `json:"type_id"`
	TypeName    *string    `json:"type_name"`
	TypeSlug    *string    `json:"type_slug"`
	Summary     string     `json:"summary"`
	Body        string     `json:"body,omitempty"`
	ImageURL    string     `json:"image_url"`
	Level       string     `json:"level"`
	Duration    string     `json:"duration"`
	Keywords    []string   `json:"keywords"`
	Status      string     `json:"-"` // internal, selalu published
	SortOrder   int        `json:"sort_order"`
	CreatedAt   time.Time  `json:"created_at"`
	UpdatedAt   time.Time  `json:"updated_at"`
	PublishedAt *time.Time `json:"published_at,omitempty"`
	// ScheduledAt = jadwal publish pilihan admin (null =
	// langsung terbit). Publik hanya melihat materi yang
	// scheduled_at-nya null atau sudah lewat.
	ScheduledAt *time.Time `json:"scheduled_at"`
	// BookmarkedByMe: state penonton login (000129), hanya
	// terisi di daftar/detail publik (optionalAuth); tamu dan
	// respons admin selalu false.
	BookmarkedByMe bool `json:"bookmarked_by_me"`
	// CompletedByMe: selesai dibaca penonton login, diturunkan
	// dari Tes Pemahaman yang pernah diluluskan
	// (akspen_material_completions.go); materi tanpa tes, tamu,
	// dan respons admin selalu false.
	CompletedByMe bool `json:"completed_by_me"`
}

// akspenMaterialCols mengandaikan alias m = akspen_materials dan
// t = akspen_material_types (LEFT JOIN, lihat
// akspenMaterialFrom). INSERT/UPDATE membungkus RETURNING * dalam
// CTE bernama m supaya kolom yang sama bisa dipakai.
const akspenMaterialCols = `m.id::text, m.slug, m.title, m.theme,
	m.type_id::text, t.name, t.slug, m.summary, m.body,
	m.image_url, m.level, m.duration, m.keywords, m.status,
	m.sort_order, m.created_at, m.updated_at, m.published_at,
	m.scheduled_at`

const akspenMaterialFrom = `akspen_materials m
	LEFT JOIN akspen_material_types t ON t.id = m.type_id`

func scanAkspenMaterial(row pgx.Row) (akspenMaterial, error) {
	var m akspenMaterial
	err := row.Scan(&m.ID, &m.Slug, &m.Title, &m.Theme,
		&m.TypeID, &m.TypeName, &m.TypeSlug, &m.Summary, &m.Body,
		&m.ImageURL, &m.Level, &m.Duration, &m.Keywords, &m.Status,
		&m.SortOrder, &m.CreatedAt, &m.UpdatedAt, &m.PublishedAt,
		&m.ScheduledAt)
	if m.Keywords == nil {
		m.Keywords = []string{}
	}
	return m, err
}

func collectAkspenMaterials(rows pgx.Rows) ([]akspenMaterial, error) {
	out := []akspenMaterial{}
	for rows.Next() {
		m, err := scanAkspenMaterial(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, m)
	}
	return out, rows.Err()
}

// GET /akspen-materials?q=&tema=&type= — semua materi (tanpa
// status, langsung terbit), body omitted from the list. type menerima
// slug tipe (utama, mis. ?type=kepenulisan), id tipe, atau nama
// tipe; type_id adalah aliasnya. Respons ikut membawa daftar
// tipe lengkap (sama seperti GET /akspen-material-types) supaya
// tab filter tidak perlu panggilan kedua dan tidak menyusut
// saat sedang memfilter.
//
// escapeLikePattern: % dan _ dari input pengguna adalah teks
// biasa, bukan wildcard — tanpa ini q="%" memindai/mengembalikan
// semua baris dan q="a_b" cocok ke mana-mana (lambat + salah).
func escapeLikePattern(q string) string {
	r := strings.NewReplacer(`\`, `\\`, `%`, `\%`, `_`, `\_`)
	return r.Replace(q)
}

func (s *server) listAkspenMaterials(w http.ResponseWriter, r *http.Request) {
	q := strings.TrimSpace(r.URL.Query().Get("q"))
	if len(q) > 100 {
		q = q[:100]
	}
	// limit eksplisit buat sitemap Google (materi bisa >200);
	// bawaan tetap 200 supaya respons halaman Materi ramping.
	limit := 200
	if v, err := strconv.Atoi(r.URL.Query().Get("limit")); err == nil {
		limit = min(max(v, 1), 5000)
	}
	tema := strings.TrimSpace(r.URL.Query().Get("tema"))
	typ := strings.TrimSpace(r.URL.Query().Get("type"))
	if typ == "" {
		typ = strings.TrimSpace(r.URL.Query().Get("type_id"))
	}
	rows, err := s.pool.Query(r.Context(),
		`SELECT `+akspenMaterialCols+` FROM `+akspenMaterialFrom+`
		  WHERE (m.scheduled_at IS NULL OR m.scheduled_at <= now())
		    AND ($1 = '' OR m.theme = $1)
		    AND ($3 = '' OR t.slug = $3 OR t.id::text = $3
		         OR lower(t.name) = lower($3))
		    AND ($2 = '' OR m.title ILIKE '%'||$4||'%' ESCAPE '\'
		         OR m.theme ILIKE '%'||$4||'%' ESCAPE '\'
		         OR m.summary ILIKE '%'||$4||'%' ESCAPE '\'
		         OR $2 = ANY(m.keywords)
		         OR t.name ILIKE '%'||$4||'%' ESCAPE '\')
		  ORDER BY m.sort_order, m.created_at, m.id LIMIT $5`,
		tema, q, typ, escapeLikePattern(q), limit)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer rows.Close()
	materials, err := collectAkspenMaterials(rows)
	if err != nil {
		s.serverError(w, err)
		return
	}
	if err := s.markAkspenMaterialBookmarks(r, materials); err != nil {
		s.serverError(w, err)
		return
	}
	if err := s.markAkspenMaterialCompletions(r, materials); err != nil {
		s.serverError(w, err)
		return
	}
	types, err := queryAkspenMaterialTypes(r.Context(), s.pool, true)
	if err != nil {
		s.serverError(w, err)
		return
	}
	themes := []string{}
	seen := map[string]bool{}
	for i := range materials {
		materials[i].Body = ""
		if !seen[materials[i].Theme] {
			seen[materials[i].Theme] = true
			themes = append(themes, materials[i].Theme)
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"materials": materials, "themes": themes, "types": types})
}

// GET /akspen-materials/{slug} — isi materi utuh.
func (s *server) getAkspenMaterial(w http.ResponseWriter, r *http.Request) {
	slug := chi.URLParam(r, "slug")
	m, err := scanAkspenMaterial(s.pool.QueryRow(r.Context(),
		`SELECT `+akspenMaterialCols+` FROM `+akspenMaterialFrom+`
		  WHERE m.slug = $1
		    AND (m.scheduled_at IS NULL OR m.scheduled_at <= now())`,
		slug))
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "material_not_found")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	one := []akspenMaterial{m}
	if err := s.markAkspenMaterialBookmarks(r, one); err != nil {
		s.serverError(w, err)
		return
	}
	if err := s.markAkspenMaterialCompletions(r, one); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"material": one[0]})
}

type akspenMaterialBody struct {
	Slug  optional[string] `json:"slug"`
	Title optional[string] `json:"title"`
	Theme optional[string] `json:"theme"`
	// TypeID/Type memilih tipe dinamis 000099: kirim salah satu
	// (type_id = uuid dari daftar tipe, type = slug-nya), null
	// atau "" untuk tanpa tipe. Tidak dikirim = tidak berubah
	// (PATCH) / tipe bawaan Kepenulisan (POST, lihat
	// resolveAkspenMaterialTypeID). Diselesaikan terpisah dari
	// applyTo karena butuh lookup DB.
	TypeID   optional[string]   `json:"type_id"`
	Type     optional[string]   `json:"type"`
	Summary  optional[string]   `json:"summary"`
	Body     optional[string]   `json:"body"`
	ImageURL optional[string]   `json:"image_url"`
	Level    optional[string]   `json:"level"`
	Duration optional[string]   `json:"duration"`
	Keywords optional[[]string] `json:"keywords"`
	// Status diterima tapi diabaikan: klien lama yang masih
	// mengirim status tidak boleh gagal, materi tetap terbit.
	Status    optional[string] `json:"status"`
	SortOrder optional[int]    `json:"sort_order"`
	// ScheduledAt = jadwal publish (RFC3339). Tidak dikirim =
	// tidak berubah (PATCH) / langsung terbit (POST); null =
	// hapus jadwal, langsung terbit.
	ScheduledAt optional[time.Time] `json:"scheduled_at"`
}

func (b *akspenMaterialBody) applyTo(m *akspenMaterial) bool {
	str := func(o optional[string], dst *string) bool {
		if !o.Set {
			return true
		}
		if o.Value == nil {
			return false
		}
		*dst = strings.TrimSpace(*o.Value)
		return true
	}
	ok := str(b.Slug, &m.Slug) && str(b.Title, &m.Title) &&
		str(b.Theme, &m.Theme) && str(b.Summary, &m.Summary) &&
		str(b.ImageURL, &m.ImageURL) && str(b.Level, &m.Level) &&
		str(b.Duration, &m.Duration)
	if b.Body.Set {
		if b.Body.Value == nil {
			return false
		}
		m.Body = *b.Body.Value
	}
	if b.Keywords.Set {
		if b.Keywords.Value == nil {
			return false
		}
		m.Keywords = *b.Keywords.Value
	}
	if b.SortOrder.Set {
		if b.SortOrder.Value == nil {
			return false
		}
		m.SortOrder = *b.SortOrder.Value
	}
	if b.ScheduledAt.Set {
		// null = hapus jadwal (langsung terbit).
		m.ScheduledAt = b.ScheduledAt.Value
	}
	return ok
}

// resolveAkspenMaterialTypeID menentukan type_id akhir dari
// body POST/PATCH materi. current = type_id tersimpan (PATCH) /
// nil (POST). Aturan:
//   - type_id dan type sama-sama tidak dikirim: POST memakai
//     tipe bawaan (slug kepenulisan, atau tipe pertama menurut
//     urutan tampilan bila itu sudah dihapus admin; tanpa tipe
//     bila belum ada tipe sama sekali), PATCH mempertahankan
//     current.
//   - dikirim null/"" (dan field satunya tidak berisi): tanpa
//     tipe (nil).
//   - type_id uuid / type slug: harus ada, kalau tidak
//     invalid_material_type. Keduanya berisi harus menunjuk
//     tipe yang sama.
func resolveAkspenMaterialTypeID(ctx context.Context, q interface {
	QueryRow(context.Context, string, ...any) pgx.Row
}, body *akspenMaterialBody, current *string, isCreate bool) (*string, string, error) {
	if !body.TypeID.Set && !body.Type.Set {
		if !isCreate {
			return current, "", nil
		}
		var id string
		err := q.QueryRow(ctx,
			`SELECT id::text FROM akspen_material_types
			  ORDER BY (slug = 'kepenulisan') DESC, sort_order,
			           lower(name), id LIMIT 1`).Scan(&id)
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, "", nil
		}
		if err != nil {
			return nil, "", err
		}
		return &id, "", nil
	}
	var resolved *string
	lookup := func(where, arg string) (string, error) {
		var id string
		err := q.QueryRow(ctx,
			`SELECT id::text FROM akspen_material_types WHERE `+where,
			arg).Scan(&id)
		if errors.Is(err, pgx.ErrNoRows) {
			return "", nil
		}
		return id, err
	}
	for _, field := range []struct {
		opt   optional[string]
		where string
		uuid  bool
	}{
		{body.TypeID, "id::text = $1", true},
		{body.Type, "slug = $1", false},
	} {
		if !field.opt.Set {
			continue
		}
		if field.opt.Value == nil || strings.TrimSpace(*field.opt.Value) == "" {
			continue // eksplisit tanpa tipe
		}
		value := strings.TrimSpace(*field.opt.Value)
		if field.uuid && !uuidRe.MatchString(value) {
			return nil, "invalid_material_type", nil
		}
		id, err := lookup(field.where, value)
		if err != nil {
			return nil, "", err
		}
		if id == "" {
			return nil, "invalid_material_type", nil
		}
		if resolved != nil && *resolved != id {
			return nil, "invalid_material_type", nil
		}
		resolved = &id
	}
	// Satu field eksplisit kosong + field lain berisi: yang
	// berisi menang hanya bila tidak bertabrakan di atas; kosong
	// sendiri berarti tanpa tipe.
	return resolved, "", nil
}

var akspenSlugClean = regexp.MustCompile(`[^a-z0-9]+`)

// Gambar sisipan di dalam isi materi ditulis markdown
// ![keterangan](url) pada barisnya sendiri; reader materi
// merendernya sebagai gambar di antara paragraf. URL-nya sama
// ketatnya dengan image_url infografis: unggahan sendiri
// (/uploads/...) atau http(s) — tidak ada data:/javascript:.
var akspenInlineImageRe = regexp.MustCompile(`!\[[^\]]*\]\(([^)\s]+)\)`)

func validAkspenImageURL(url string) bool {
	// Unggahan sendiri dua bentuk (lokal lama + URL media R2)
	// selalu sah; gambar eksternal http(s) tetap diizinkan
	// seperti sebelumnya (isi materi lama memakainya), jadi
	// permukaan ini tidak diperketat sepihak.
	return validOwnImageURL(url, "") ||
		strings.HasPrefix(url, "/uploads/") ||
		strings.HasPrefix(url, "https://") ||
		strings.HasPrefix(url, "http://")
}

func akspenSlugify(title string) string {
	s := akspenSlugClean.ReplaceAllString(strings.ToLower(title), "-")
	return strings.Trim(s, "-")
}

func validateAkspenMaterial(m *akspenMaterial) string {
	if m.Title == "" || utf8.RuneCountInString(m.Title) > 160 {
		return "invalid_title"
	}
	if m.Slug == "" {
		m.Slug = akspenSlugify(m.Title)
	}
	if !slugRe.MatchString(m.Slug) || len(m.Slug) > 100 {
		return "invalid_slug"
	}
	if m.Theme == "" || utf8.RuneCountInString(m.Theme) > 60 {
		return "invalid_theme"
	}
	if utf8.RuneCountInString(m.Summary) > 500 ||
		utf8.RuneCountInString(m.Body) > 60000 ||
		len(m.ImageURL) > 1000 ||
		utf8.RuneCountInString(m.Level) > 40 ||
		utf8.RuneCountInString(m.Duration) > 40 {
		return "invalid_body"
	}
	if m.ImageURL != "" && !validAkspenImageURL(m.ImageURL) {
		return "invalid_image_url"
	}
	for _, match := range akspenInlineImageRe.FindAllStringSubmatch(m.Body, -1) {
		if len(match[1]) > 1000 || !validAkspenImageURL(match[1]) {
			return "invalid_image_url"
		}
	}
	// Tanpa status: materi admin langsung terbit.
	m.Status = "published"
	if len(m.Keywords) > 20 {
		return "invalid_keywords"
	}
	for i, k := range m.Keywords {
		m.Keywords[i] = strings.TrimSpace(k)
		if m.Keywords[i] == "" || utf8.RuneCountInString(m.Keywords[i]) > 40 {
			return "invalid_keywords"
		}
	}
	return ""
}

func (s *server) adminListAkspenMaterials(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	// Editor cover perlu daftar materi buat memilih cover.
	if !requireAnyStaffAction(w, u, actionMaterialsWrite, actionEditorCoverManage) {
		return
	}
	typ := strings.TrimSpace(r.URL.Query().Get("type"))
	if typ == "" {
		typ = strings.TrimSpace(r.URL.Query().Get("type_id"))
	}
	rows, err := s.pool.Query(r.Context(),
		`SELECT `+akspenMaterialCols+` FROM `+akspenMaterialFrom+`
		  WHERE ($1 = '' OR t.slug = $1 OR t.id::text = $1
		         OR lower(t.name) = lower($1))
		  ORDER BY m.sort_order, m.created_at, m.id LIMIT 500`, typ)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer rows.Close()
	materials, err := collectAkspenMaterials(rows)
	if err != nil {
		s.serverError(w, err)
		return
	}
	// Total jujur: panel admin bisa bilang "500 dari N" alih-alih
	// diam-diam kepotong di LIMIT 500.
	var total int
	if err := s.pool.QueryRow(r.Context(),
		`SELECT count(*) FROM `+akspenMaterialFrom+`
		  WHERE ($1 = '' OR t.slug = $1 OR t.id::text = $1
		         OR lower(t.name) = lower($1))`, typ).Scan(&total); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"materials": materials, "total": total,
		"has_more": len(materials) < total,
	})
}

func (s *server) adminCreateAkspenMaterial(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if !requireStaffAction(w, u, actionMaterialsWrite) {
		return
	}
	var body akspenMaterialBody
	if !decodeStrict(w, r, &body, 262144, false) {
		return
	}
	m := akspenMaterial{Theme: "Fondasi", Level: "Dasar", Status: "published",
		Keywords: []string{}}
	if !body.applyTo(&m) {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}
	if code := validateAkspenMaterial(&m); code != "" {
		writeError(w, http.StatusBadRequest, code)
		return
	}
	typeID, code, err := resolveAkspenMaterialTypeID(
		r.Context(), s.pool, &body, nil, true)
	if err != nil {
		s.serverError(w, err)
		return
	}
	if code != "" {
		writeError(w, http.StatusBadRequest, code)
		return
	}
	created, err := scanAkspenMaterial(s.pool.QueryRow(r.Context(),
		`WITH ins AS (
		   INSERT INTO akspen_materials
		     (slug,title,theme,type_id,summary,body,image_url,level,
		      duration,keywords,status,sort_order,created_by,
		      updated_by,published_at,scheduled_at)
		   VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$13,
		           now(),$14)
		   RETURNING *)
		 SELECT `+akspenMaterialCols+` FROM ins m
		   LEFT JOIN akspen_material_types t ON t.id = m.type_id`,
		m.Slug, m.Title, m.Theme, typeID, m.Summary, m.Body, m.ImageURL,
		m.Level, m.Duration, m.Keywords, m.Status, m.SortOrder, u.ID,
		m.ScheduledAt))
	if err != nil {
		if isUniqueViolation(err) {
			writeError(w, http.StatusConflict, "slug_taken")
			return
		}
		if isForeignKeyViolation(err) {
			// Tipe keburu dihapus admin lain setelah lookup.
			writeError(w, http.StatusBadRequest, "invalid_material_type")
			return
		}
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"material": created})
}

// materialCoverOnlyChange: hanya image_url yang berbeda.
func materialCoverOnlyChange(a, b akspenMaterial) bool {
	a.ImageURL, b.ImageURL = "", ""
	if len(a.Keywords) == 0 {
		a.Keywords = nil
	}
	if len(b.Keywords) == 0 {
		b.Keywords = nil
	}
	return a.Slug == b.Slug && a.Title == b.Title &&
		a.Theme == b.Theme && a.Summary == b.Summary &&
		a.Body == b.Body && a.Level == b.Level &&
		a.Duration == b.Duration && a.Status == b.Status &&
		a.SortOrder == b.SortOrder &&
		((a.ScheduledAt == nil && b.ScheduledAt == nil) ||
			(a.ScheduledAt != nil && b.ScheduledAt != nil &&
				a.ScheduledAt.Equal(*b.ScheduledAt))) &&
		len(a.Keywords) == len(b.Keywords) &&
		func() bool {
			for i := range a.Keywords {
				if a.Keywords[i] != b.Keywords[i] {
					return false
				}
			}
			return true
		}()
}

func (s *server) adminPatchAkspenMaterial(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	// Izin materi = edit penuh; izin editor cover saja = hanya
	// image_url yang boleh berubah (dicek sesudah applyTo).
	coverOnly := !userCan(u, actionMaterialsWrite)
	if !requireAnyStaffAction(w, u, actionMaterialsWrite, actionEditorCoverManage) {
		return
	}
	id := chi.URLParam(r, "id")
	if !uuidRe.MatchString(id) {
		writeError(w, http.StatusNotFound, "material_not_found")
		return
	}
	var body akspenMaterialBody
	if !decodeStrict(w, r, &body, 262144, false) {
		return
	}
	ctx := r.Context()
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer func() { _ = tx.Rollback(ctx) }()
	m, err := scanAkspenMaterial(tx.QueryRow(ctx,
		`SELECT `+akspenMaterialCols+` FROM `+akspenMaterialFrom+`
		  WHERE m.id = $1 FOR UPDATE OF m`, id))
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "material_not_found")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	sebelum := m
	if !body.applyTo(&m) {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}
	if coverOnly && (body.TypeID.Set || body.Type.Set ||
		!materialCoverOnlyChange(sebelum, m)) {
		writeError(w, http.StatusForbidden, "forbidden")
		return
	}
	if code := validateAkspenMaterial(&m); code != "" {
		writeError(w, http.StatusBadRequest, code)
		return
	}
	typeID, code, err := resolveAkspenMaterialTypeID(
		ctx, tx, &body, m.TypeID, false)
	if err != nil {
		s.serverError(w, err)
		return
	}
	if code != "" {
		writeError(w, http.StatusBadRequest, code)
		return
	}
	updated, err := scanAkspenMaterial(tx.QueryRow(ctx,
		`WITH upd AS (
		   UPDATE akspen_materials SET slug=$2,title=$3,theme=$4,
		     type_id=$5,summary=$6,body=$7,image_url=$8,level=$9,
		     duration=$10,keywords=$11,status=$12,sort_order=$13,
		     updated_by=$14,updated_at=now(),scheduled_at=$15,
		     published_at=COALESCE(published_at, now())
		    WHERE id=$1 RETURNING *)
		 SELECT `+akspenMaterialCols+` FROM upd m
		   LEFT JOIN akspen_material_types t ON t.id = m.type_id`,
		id, m.Slug, m.Title, m.Theme, typeID, m.Summary, m.Body,
		m.ImageURL, m.Level, m.Duration, m.Keywords, m.Status,
		m.SortOrder, u.ID, m.ScheduledAt))
	if err != nil {
		if isUniqueViolation(err) {
			writeError(w, http.StatusConflict, "slug_taken")
			return
		}
		if isForeignKeyViolation(err) {
			// Tipe keburu dihapus admin lain setelah lookup.
			writeError(w, http.StatusBadRequest, "invalid_material_type")
			return
		}
		s.serverError(w, err)
		return
	}
	if err := tx.Commit(ctx); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"material": updated})
}

func (s *server) adminDeleteAkspenMaterial(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if !requireStaffAction(w, u, actionMaterialsWrite) {
		return
	}
	id := chi.URLParam(r, "id")
	if !uuidRe.MatchString(id) {
		writeError(w, http.StatusNotFound, "material_not_found")
		return
	}
	tag, err := s.pool.Exec(r.Context(),
		`DELETE FROM akspen_materials WHERE id = $1`, id)
	if err != nil {
		s.serverError(w, err)
		return
	}
	if tag.RowsAffected() == 0 {
		writeError(w, http.StatusNotFound, "material_not_found")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"deleted": true})
}

// ---- Homepage configuration -------------------------------------------

type akspenHomeSection struct {
	ID      string `json:"id"`
	Title   string `json:"title"`
	Visible bool   `json:"visible"`
	Sort    int    `json:"sort"`
}

type akspenHomeConfig struct {
	HeroTitle             string              `json:"hero_title"`
	HeroText              string              `json:"hero_text"`
	HeroNovelSlug         string              `json:"hero_novel_slug"`
	HeroMaterialSlug      string              `json:"hero_material_slug"`
	HeroImageURL          string              `json:"hero_image_url"`
	HeroAnimation         string              `json:"hero_animation"`
	HeroButton1Label      string              `json:"hero_button1_label"`
	HeroButton1Link       string              `json:"hero_button1_link"`
	HeroButton1Visible    bool                `json:"hero_button1_visible"`
	HeroButton2Label      string              `json:"hero_button2_label"`
	HeroButton2Link       string              `json:"hero_button2_link"`
	HeroButton2Visible    bool                `json:"hero_button2_visible"`
	HeroButton3Label      string              `json:"hero_button3_label"`
	HeroButton3Link       string              `json:"hero_button3_link"`
	HeroButton3Visible    bool                `json:"hero_button3_visible"`
	Announcement          string              `json:"announcement"`
	AnnouncementVisible   bool                `json:"announcement_visible"`
	EventTitle            string              `json:"event_title"`
	EventText             string              `json:"event_text"`
	EventVisible          bool                `json:"event_visible"`
	FeaturedMaterialSlugs []string            `json:"featured_material_slugs"`
	FeaturedNovelSlugs    []string            `json:"featured_novel_slugs"`
	Sections              []akspenHomeSection `json:"sections"`
	UpdatedAt             time.Time           `json:"updated_at"`
}

const akspenHomeCols = `hero_title, hero_text, hero_novel_slug,
	hero_material_slug, hero_image_url, hero_animation, hero_button1_label, hero_button1_link, hero_button1_visible, hero_button2_label, hero_button2_link, hero_button2_visible, hero_button3_label, hero_button3_link, hero_button3_visible, announcement, announcement_visible,
	event_title, event_text, event_visible,
	featured_material_slugs, featured_novel_slugs, sections, updated_at`

func scanAkspenHome(row pgx.Row) (akspenHomeConfig, error) {
	var c akspenHomeConfig
	var sections []byte
	err := row.Scan(&c.HeroTitle, &c.HeroText, &c.HeroNovelSlug,
		&c.HeroMaterialSlug, &c.HeroImageURL, &c.HeroAnimation, &c.HeroButton1Label, &c.HeroButton1Link, &c.HeroButton1Visible, &c.HeroButton2Label, &c.HeroButton2Link, &c.HeroButton2Visible, &c.HeroButton3Label, &c.HeroButton3Link, &c.HeroButton3Visible, &c.Announcement, &c.AnnouncementVisible,
		&c.EventTitle, &c.EventText, &c.EventVisible,
		&c.FeaturedMaterialSlugs, &c.FeaturedNovelSlugs, &sections,
		&c.UpdatedAt)
	if err == nil {
		_ = json.Unmarshal(sections, &c.Sections)
	}
	if c.FeaturedMaterialSlugs == nil {
		c.FeaturedMaterialSlugs = []string{}
	}
	if c.FeaturedNovelSlugs == nil {
		c.FeaturedNovelSlugs = []string{}
	}
	if c.Sections == nil {
		c.Sections = []akspenHomeSection{}
	}
	return c, err
}

func (s *server) getAkspenHome(w http.ResponseWriter, r *http.Request) {
	// Jalur admin = bidang Beranda; jalur publik tetap terbuka.
	if strings.HasPrefix(r.URL.Path, "/api/v1/admin/") {
		u, _ := userFromContext(r.Context())
		if !requireStaffAction(w, u, actionHeroManage) {
			return
		}
	}
	c, err := scanAkspenHome(s.pool.QueryRow(r.Context(),
		`SELECT `+akspenHomeCols+` FROM akspen_home_config WHERE id = 1`))
	if err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"config": c})
}

// Hero Beranda: unggahan banner sendiri dua bentuk — path
// lokal lama atau URL media R2 (akspen_r2_images.go).
func validateAkspenHome(c *akspenHomeConfig) string {
	if c.HeroImageURL != "" && !validOwnImageURL(c.HeroImageURL, "banners") {
		return "invalid_hero_image"
	}
	for _, b := range [][2]string{{c.HeroButton1Label, c.HeroButton1Link}, {c.HeroButton2Label, c.HeroButton2Link}, {c.HeroButton3Label, c.HeroButton3Link}} {
		if utf8.RuneCountInString(b[0]) > 40 || len(b[1]) > 300 {
			return "invalid_hero_button"
		}
		if b[1] != "" && !strings.HasPrefix(b[1], "https://") && !(strings.HasPrefix(b[1], "/") && !strings.HasPrefix(b[1], "//")) {
			return "invalid_hero_button"
		}
	}
	switch c.HeroAnimation {
	case "", "sakura", "hujan", "salju", "bintang", "kembang-api", "mati":
	default:
		return "invalid_hero_animation"
	}
	if utf8.RuneCountInString(c.HeroTitle) > 160 ||
		utf8.RuneCountInString(c.HeroText) > 600 ||
		utf8.RuneCountInString(c.Announcement) > 600 ||
		utf8.RuneCountInString(c.EventTitle) > 160 ||
		utf8.RuneCountInString(c.EventText) > 600 {
		return "invalid_body"
	}
	for _, slug := range append([]string{c.HeroNovelSlug, c.HeroMaterialSlug},
		append(c.FeaturedMaterialSlugs, c.FeaturedNovelSlugs...)...) {
		if slug != "" && (!slugRe.MatchString(slug) || len(slug) > 100) {
			return "invalid_slug"
		}
	}
	if len(c.FeaturedMaterialSlugs) > 12 || len(c.FeaturedNovelSlugs) > 12 ||
		len(c.Sections) > 12 {
		return "invalid_body"
	}
	allowed := map[string]bool{"pengumuman": true, "materi": true,
		"event": true, "novel": true}
	seen := map[string]bool{}
	for _, sec := range c.Sections {
		if !allowed[sec.ID] || seen[sec.ID] ||
			utf8.RuneCountInString(sec.Title) > 80 {
			return "invalid_section"
		}
		seen[sec.ID] = true
	}
	return ""
}

// PUT /admin/akspen-home — full config replace from /admin.
func (s *server) adminPutAkspenHome(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if !requireStaffAction(w, u, actionHeroManage) {
		return
	}
	var c akspenHomeConfig
	if !decodeStrict(w, r, &c, 32768, false) {
		return
	}
	c.HeroTitle = strings.TrimSpace(c.HeroTitle)
	c.HeroImageURL = strings.TrimSpace(c.HeroImageURL)
	c.HeroAnimation = strings.TrimSpace(c.HeroAnimation)
	c.HeroButton1Label = strings.TrimSpace(c.HeroButton1Label)
	c.HeroButton1Link = strings.TrimSpace(c.HeroButton1Link)
	c.HeroButton2Label = strings.TrimSpace(c.HeroButton2Label)
	c.HeroButton2Link = strings.TrimSpace(c.HeroButton2Link)
	c.HeroButton3Label = strings.TrimSpace(c.HeroButton3Label)
	c.HeroButton3Link = strings.TrimSpace(c.HeroButton3Link)
	if c.HeroAnimation == "" {
		c.HeroAnimation = "sakura"
	}
	c.HeroText = strings.TrimSpace(c.HeroText)
	if code := validateAkspenHome(&c); code != "" {
		writeError(w, http.StatusBadRequest, code)
		return
	}
	sections, _ := json.Marshal(c.Sections)
	updated, err := scanAkspenHome(s.pool.QueryRow(r.Context(),
		`INSERT INTO akspen_home_config
		   (id,hero_title,hero_text,hero_novel_slug,hero_material_slug,
		    hero_image_url,hero_animation,hero_button1_label,hero_button1_link,hero_button1_visible,hero_button2_label,hero_button2_link,hero_button2_visible,hero_button3_label,hero_button3_link,hero_button3_visible,announcement,announcement_visible,event_title,event_text,
		    event_visible,featured_material_slugs,featured_novel_slugs,
		    sections,updated_by,updated_at)
		 VALUES (1,$1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,now())
		 ON CONFLICT (id) DO UPDATE SET
		   hero_title=EXCLUDED.hero_title, hero_text=EXCLUDED.hero_text,
		   hero_novel_slug=EXCLUDED.hero_novel_slug,
		   hero_material_slug=EXCLUDED.hero_material_slug,
		   hero_image_url=EXCLUDED.hero_image_url,
		   hero_animation=EXCLUDED.hero_animation,
		   hero_button1_label=EXCLUDED.hero_button1_label, hero_button1_link=EXCLUDED.hero_button1_link, hero_button1_visible=EXCLUDED.hero_button1_visible,
		   hero_button2_label=EXCLUDED.hero_button2_label, hero_button2_link=EXCLUDED.hero_button2_link, hero_button2_visible=EXCLUDED.hero_button2_visible,
		   hero_button3_label=EXCLUDED.hero_button3_label, hero_button3_link=EXCLUDED.hero_button3_link, hero_button3_visible=EXCLUDED.hero_button3_visible,
		   announcement=EXCLUDED.announcement,
		   announcement_visible=EXCLUDED.announcement_visible,
		   event_title=EXCLUDED.event_title, event_text=EXCLUDED.event_text,
		   event_visible=EXCLUDED.event_visible,
		   featured_material_slugs=EXCLUDED.featured_material_slugs,
		   featured_novel_slugs=EXCLUDED.featured_novel_slugs,
		   sections=EXCLUDED.sections, updated_by=EXCLUDED.updated_by,
		   updated_at=now()
		 RETURNING `+akspenHomeCols,
		c.HeroTitle, c.HeroText, c.HeroNovelSlug, c.HeroMaterialSlug,
		c.HeroImageURL, c.HeroAnimation, c.HeroButton1Label, c.HeroButton1Link, c.HeroButton1Visible, c.HeroButton2Label, c.HeroButton2Link, c.HeroButton2Visible, c.HeroButton3Label, c.HeroButton3Link, c.HeroButton3Visible, c.Announcement, c.AnnouncementVisible, c.EventTitle, c.EventText,
		c.EventVisible, c.FeaturedMaterialSlugs, c.FeaturedNovelSlugs,
		sections, u.ID))
	if err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"config": updated})
}

// uploadAkspenHeroImage: POST /admin/akspen-home/hero-image —
// unggah background hero Beranda (izin bidang Beranda).
func (s *server) uploadAkspenHeroImage(w http.ResponseWriter, r *http.Request) {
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
