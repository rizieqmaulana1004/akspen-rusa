package app

// AKSPEN RUSA tipe materi dinamis (000099): pengelompokan besar
// materi (Kepenulisan, Bahasa, ...) yang dikelola admin berizin
// admin ke atas, sama seperti Studio Materi.
// Materi menunjuk tipe lewat akspen_materials.type_id (nullable,
// boleh tanpa tipe); kolom theme teks bebas yang lama tetap ada
// sebagai sub-tema dan tidak diubah fitur ini.
//
// Kontrak API:
//   GET    /akspen-material-types            publik
//   GET    /admin/akspen-material-types      admin berizin materi
//   POST   /admin/akspen-material-types      {name, slug?, sort_order?}
//   PATCH  /admin/akspen-material-types/{id} {name?, slug?, sort_order?}
//   DELETE /admin/akspen-material-types/{id} 409 bila masih dipakai
// Semua daftar terurut sort_order lalu nama. material_count di
// publik hanya menghitung materi published+hold (draft tidak
// bocor), di admin menghitung semua status.

import (
	"context"
	"errors"
	"net/http"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
)

type akspenMaterialType struct {
	ID            string    `json:"id"`
	Name          string    `json:"name"`
	Slug          string    `json:"slug"`
	SortOrder     int       `json:"sort_order"`
	MaterialCount int64     `json:"material_count"`
	CreatedAt     time.Time `json:"created_at"`
	UpdatedAt     time.Time `json:"updated_at"`
}

// akspenMaterialTypeCols dipakai dengan alias t untuk tabel tipe.
// $1 = true untuk hitungan publik (published+hold saja).
const akspenMaterialTypeCols = `t.id::text, t.name, t.slug, t.sort_order,
	(SELECT COUNT(*) FROM akspen_materials m
	  WHERE m.type_id = t.id
	    AND (NOT $1 OR (m.status IN ('published','hold')
	    AND (m.scheduled_at IS NULL OR m.scheduled_at <= now())))),
	t.created_at, t.updated_at`

func scanAkspenMaterialType(row pgx.Row) (akspenMaterialType, error) {
	var t akspenMaterialType
	err := row.Scan(&t.ID, &t.Name, &t.Slug, &t.SortOrder,
		&t.MaterialCount, &t.CreatedAt, &t.UpdatedAt)
	return t, err
}

// queryAkspenMaterialTypes: daftar tipe terurut tampilan.
// publicOnly membatasi material_count ke materi yang terlihat
// publik; urutan/isi tipenya sendiri sama untuk semua.
func queryAkspenMaterialTypes(ctx context.Context, q interface {
	Query(context.Context, string, ...any) (pgx.Rows, error)
}, publicOnly bool) ([]akspenMaterialType, error) {
	rows, err := q.Query(ctx,
		`SELECT `+akspenMaterialTypeCols+`
		   FROM akspen_material_types t
		  ORDER BY t.sort_order, lower(t.name), t.id LIMIT 200`,
		publicOnly)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []akspenMaterialType{}
	for rows.Next() {
		t, err := scanAkspenMaterialType(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, t)
	}
	return out, rows.Err()
}

func validateAkspenMaterialType(t *akspenMaterialType) string {
	t.Name = strings.TrimSpace(t.Name)
	if t.Name == "" || utf8.RuneCountInString(t.Name) > 60 {
		return "invalid_material_type"
	}
	t.Slug = strings.TrimSpace(strings.ToLower(t.Slug))
	if t.Slug == "" {
		t.Slug = akspenSlugify(t.Name)
	}
	if !slugRe.MatchString(t.Slug) || len(t.Slug) > 60 {
		return "invalid_material_type"
	}
	if t.SortOrder < -100000 || t.SortOrder > 100000 {
		return "invalid_material_type"
	}
	return ""
}

// writeAkspenMaterialTypeConflict memetakan pelanggaran unik ke
// kode yang spesifik (nama vs slug) supaya admin tahu mana yang
// bentrok. Mengembalikan false bila err bukan konflik unik.
func writeAkspenMaterialTypeConflict(w http.ResponseWriter, err error) bool {
	var pgErr *pgconn.PgError
	if !errors.As(err, &pgErr) || pgErr.Code != "23505" {
		return false
	}
	if strings.Contains(pgErr.ConstraintName, "name") {
		writeError(w, http.StatusConflict, "material_type_name_taken")
	} else {
		writeError(w, http.StatusConflict, "material_type_slug_taken")
	}
	return true
}

func isForeignKeyViolation(err error) bool {
	var pgErr *pgconn.PgError
	return errors.As(err, &pgErr) && pgErr.Code == "23503"
}

// GET /akspen-material-types — publik, untuk tab/filter materi.
func (s *server) listAkspenMaterialTypes(w http.ResponseWriter, r *http.Request) {
	types, err := queryAkspenMaterialTypes(r.Context(), s.pool, true)
	if err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"types": types})
}

// GET /admin/akspen-material-types — sama, tapi material_count
// semua status (termasuk draft) untuk keputusan hapus/pindah.
func (s *server) adminListAkspenMaterialTypes(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if !requireAnyStaffAction(w, u, actionMaterialsWrite, actionEditorCoverManage) {
		return
	}
	types, err := queryAkspenMaterialTypes(r.Context(), s.pool, false)
	if err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"types": types})
}

type akspenMaterialTypeBody struct {
	Name      optional[string] `json:"name"`
	Slug      optional[string] `json:"slug"`
	SortOrder optional[int]    `json:"sort_order"`
}

func (b *akspenMaterialTypeBody) applyTo(t *akspenMaterialType) bool {
	if b.Name.Set {
		if b.Name.Value == nil {
			return false
		}
		t.Name = *b.Name.Value
	}
	if b.Slug.Set {
		if b.Slug.Value == nil {
			return false
		}
		t.Slug = *b.Slug.Value
	}
	if b.SortOrder.Set {
		if b.SortOrder.Value == nil {
			return false
		}
		t.SortOrder = *b.SortOrder.Value
	}
	return true
}

// POST /admin/akspen-material-types — slug kosong dibuat dari
// nama; sort_order kosong ditaruh paling belakang (max + 10).
func (s *server) adminCreateAkspenMaterialType(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if !requireStaffAction(w, u, actionMaterialsWrite) {
		return
	}
	var body akspenMaterialTypeBody
	if !decodeStrict(w, r, &body, 8192, false) {
		return
	}
	t := akspenMaterialType{}
	if !body.applyTo(&t) {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}
	if code := validateAkspenMaterialType(&t); code != "" {
		writeError(w, http.StatusBadRequest, code)
		return
	}
	var sortOrder *int
	if body.SortOrder.Set {
		sortOrder = &t.SortOrder
	}
	// $1 selalu flag publik untuk akspenMaterialTypeCols.
	created, err := scanAkspenMaterialType(s.pool.QueryRow(r.Context(),
		`WITH ins AS (
		   INSERT INTO akspen_material_types
		     (name, slug, sort_order, created_by, updated_by)
		   VALUES ($2, $3,
		     COALESCE($4, (SELECT COALESCE(MAX(sort_order), 0) + 10
		                     FROM akspen_material_types)),
		     $5, $5)
		   RETURNING *)
		 SELECT `+akspenMaterialTypeCols+` FROM ins t`,
		false, t.Name, t.Slug, sortOrder, u.ID))
	if err != nil {
		if writeAkspenMaterialTypeConflict(w, err) {
			return
		}
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"type": created})
}

// PATCH /admin/akspen-material-types/{id} — parsial. Ganti nama
// TIDAK mengubah slug (filter ?type=<slug> yang sudah tersebar
// tetap jalan); slug hanya berubah bila dikirim eksplisit.
func (s *server) adminPatchAkspenMaterialType(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if !requireStaffAction(w, u, actionMaterialsWrite) {
		return
	}
	id := chi.URLParam(r, "id")
	if !uuidRe.MatchString(id) {
		writeError(w, http.StatusNotFound, "material_type_not_found")
		return
	}
	var body akspenMaterialTypeBody
	if !decodeStrict(w, r, &body, 8192, false) {
		return
	}
	ctx := r.Context()
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer func() { _ = tx.Rollback(ctx) }()
	t, err := scanAkspenMaterialType(tx.QueryRow(ctx,
		`SELECT `+akspenMaterialTypeCols+`
		   FROM akspen_material_types t WHERE t.id = $2 FOR UPDATE OF t`,
		false, id))
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "material_type_not_found")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	if !body.applyTo(&t) {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}
	if code := validateAkspenMaterialType(&t); code != "" {
		writeError(w, http.StatusBadRequest, code)
		return
	}
	updated, err := scanAkspenMaterialType(tx.QueryRow(ctx,
		`WITH upd AS (
		   UPDATE akspen_material_types
		      SET name = $3, slug = $4, sort_order = $5,
		          updated_by = $6, updated_at = now()
		    WHERE id = $2 RETURNING *)
		 SELECT `+akspenMaterialTypeCols+` FROM upd t`,
		false, id, t.Name, t.Slug, t.SortOrder, u.ID))
	if err != nil {
		if writeAkspenMaterialTypeConflict(w, err) {
			return
		}
		s.serverError(w, err)
		return
	}
	if err := tx.Commit(ctx); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"type": updated})
}

// DELETE /admin/akspen-material-types/{id} — pilihan aman: tipe
// yang masih dipakai materi DITOLAK (409 + material_count),
// materinya tidak diam-diam jadi tanpa tipe. Baris tipe dikunci
// FOR UPDATE supaya materi baru tidak bisa menempel di tengah
// pemeriksaan (FK RESTRICT di DB jadi pagar terakhir).
func (s *server) adminDeleteAkspenMaterialType(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if !requireStaffAction(w, u, actionMaterialsWrite) {
		return
	}
	id := chi.URLParam(r, "id")
	if !uuidRe.MatchString(id) {
		writeError(w, http.StatusNotFound, "material_type_not_found")
		return
	}
	ctx := r.Context()
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer func() { _ = tx.Rollback(ctx) }()
	var locked string
	err = tx.QueryRow(ctx,
		`SELECT id::text FROM akspen_material_types
		  WHERE id = $1 FOR UPDATE`, id).Scan(&locked)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "material_type_not_found")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	var inUse int64
	if err := tx.QueryRow(ctx,
		`SELECT COUNT(*) FROM akspen_materials WHERE type_id = $1`,
		id).Scan(&inUse); err != nil {
		s.serverError(w, err)
		return
	}
	if inUse > 0 {
		writeErrorFields(w, http.StatusConflict, "material_type_in_use",
			map[string]any{"material_count": inUse})
		return
	}
	if _, err := tx.Exec(ctx,
		`DELETE FROM akspen_material_types WHERE id = $1`, id); err != nil {
		var pgErr *pgconn.PgError
		if errors.As(err, &pgErr) && pgErr.Code == "23503" {
			writeError(w, http.StatusConflict, "material_type_in_use")
			return
		}
		s.serverError(w, err)
		return
	}
	if err := tx.Commit(ctx); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"deleted": true})
}
