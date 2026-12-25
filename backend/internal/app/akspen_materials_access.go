package app

// Studio Materi AKSPEN RUSA — izin can_write_materials.
//
// Siapa boleh menulis/mengelola materi (CRUD + upload gambar):
//   - Super User (super_admin): selalu.
//   - Admin Utama (admin tanpa custom grant set; default employee
//     set berlaku dan memuat can_write_materials): selalu.
//   - Admin biasa (admin dengan custom grant set): hanya bila
//     diberi baris admin_permissions 'can_write_materials'.
// Admin tanpa izin tidak melihat Studio Materi di /admin dan API
// CRUD materi menolaknya (403 lewat requireStaffAction di
// akspen.go).
//
// Izin Admin biasa dikelola Super User/Admin Utama lewat toggle
// khusus di sini — bukan lewat editor izin umum yang owner-only —
// jadi Admin Utama bisa memberi/mencabut akses materi tanpa bisa
// mengubah izin lain.

import (
	"errors"
	"net/http"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"
)

// canManageMaterialsPermission: Super User atau Admin Utama.
// Permissions nil berarti tidak ada custom grant set (Admin
// Utama); Admin biasa selalu non-nil (mungkin kosong). Load izin
// yang gagal di requireAuth fail-closed ke set kosong, jadi
// Admin Utama yang gagal dimuat tidak ikut mengelola.
func canManageMaterialsPermission(u user) bool {
	if u.Role == "super_admin" {
		return true
	}
	return u.Role == "admin" && u.Permissions == nil
}

// uploadAkspenMaterialImage: POST /admin/akspen-materials/image-upload
// — unggah gambar materi (infografis/cover atau sisipan isi),
// dijaga izin can_write_materials, bukan hero_manage. File masuk
// folder banners yang sudah disajikan /uploads/banners/...
func (s *server) uploadAkspenMaterialImage(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if !requireStaffAction(w, u, actionMaterialsWrite) {
		return
	}
	path, ok := s.saveImageUpload(w, r, "image", "banners")
	if !ok {
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"image_url": path})
}

type materiAccessAdmin struct {
	ID                string `json:"id"`
	DisplayName       string `json:"display_name"`
	Email             string `json:"email"`
	// super_user | admin_utama | admin (biasa)
	Kind              string `json:"kind"`
	CanWriteMaterials bool   `json:"can_write_materials"`
	// Toggle hanya untuk Admin biasa; Super User/Admin Utama
	// selalu boleh dan tidak bisa dimatikan dari sini.
	Manageable bool `json:"manageable"`
}

// getAkspenMaterialsAccess: GET /admin/akspen-materials/access —
// akses aktor sendiri (untuk menyembunyikan Studio Materi dari
// admin tanpa izin) plus daftar admin untuk toggle, yang hanya
// disertakan bila aktor Super User/Admin Utama.
func (s *server) getAkspenMaterialsAccess(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if !isAdmin(u) {
		writeError(w, http.StatusForbidden, "forbidden")
		return
	}
	canManage := canManageMaterialsPermission(u)
	admins := []materiAccessAdmin{}
	if canManage {
		rows, err := s.pool.Query(r.Context(),
			`SELECT id::text, display_name, email::text, role
			   FROM users
			  WHERE role IN ('admin', 'super_admin') AND deleted_at IS NULL
			  ORDER BY CASE role WHEN 'super_admin' THEN 0 ELSE 1 END,
			           created_at ASC`)
		if err != nil {
			s.serverError(w, err)
			return
		}
		type row struct{ id, name, email, role string }
		var raw []row
		for rows.Next() {
			var item row
			if err := rows.Scan(&item.id, &item.name, &item.email, &item.role); err != nil {
				rows.Close()
				s.serverError(w, err)
				return
			}
			raw = append(raw, item)
		}
		rows.Close()
		if err := rows.Err(); err != nil {
			s.serverError(w, err)
			return
		}
		for _, item := range raw {
			entry := materiAccessAdmin{
				ID: item.id, DisplayName: item.name, Email: item.email,
			}
			if item.role == "super_admin" {
				entry.Kind = "super_user"
				entry.CanWriteMaterials = true
			} else {
				perms, err := s.loadAdminPermissions(r.Context(), item.id)
				if err != nil {
					s.serverError(w, err)
					return
				}
				if perms == nil {
					entry.Kind = "admin_utama"
					entry.CanWriteMaterials = true
				} else {
					entry.Kind = "admin"
					entry.Manageable = true
					for _, p := range perms {
						if adminAction(p) == actionMaterialsWrite {
							entry.CanWriteMaterials = true
						}
					}
				}
			}
			admins = append(admins, entry)
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"can_write_materials": userCan(u, actionMaterialsWrite),
		"can_manage":          canManage,
		"admins":              admins,
	})
}

type patchMaterialsPermissionBody struct {
	CanWriteMaterials *bool `json:"can_write_materials"`
}

// patchAdminMaterialsPermission:
// PATCH /admin/admins/{id}/materials-permission — Super
// User/Admin Utama memberi/mencabut can_write_materials Admin
// biasa. Berlaku pada request berikutnya admin tersebut.
func (s *server) patchAdminMaterialsPermission(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if !canManageMaterialsPermission(u) {
		writeError(w, http.StatusForbidden, "forbidden")
		return
	}
	id := chi.URLParam(r, "id")
	if !uuidRe.MatchString(id) {
		writeError(w, http.StatusNotFound, "user_not_found")
		return
	}
	var body patchMaterialsPermissionBody
	if !decodeStrict(w, r, &body, 4096, false) {
		return
	}
	if body.CanWriteMaterials == nil {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}
	ctx := r.Context()
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer func() { _ = tx.Rollback(ctx) }()
	var role string
	err = tx.QueryRow(ctx,
		`SELECT role FROM users WHERE id = $1 AND deleted_at IS NULL FOR UPDATE`,
		id).Scan(&role)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "user_not_found")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	if role != "admin" {
		writeError(w, http.StatusBadRequest, "not_an_admin")
		return
	}
	// Admin Utama (tanpa custom grant set) selalu boleh menulis
	// materi; mematikannya berarti mengubahnya jadi Admin biasa,
	// itu keputusan editor izin umum, bukan toggle ini.
	var customRows int
	if err := tx.QueryRow(ctx,
		`SELECT count(*) FROM admin_permissions
		  WHERE user_id = $1 AND permission = $2`,
		id, customPermissionSentinel).Scan(&customRows); err != nil {
		s.serverError(w, err)
		return
	}
	if customRows == 0 {
		writeError(w, http.StatusBadRequest, "admin_utama_always_can_write")
		return
	}
	if *body.CanWriteMaterials {
		_, err = tx.Exec(ctx,
			`INSERT INTO admin_permissions (user_id, permission, granted_by)
			 VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`,
			id, string(actionMaterialsWrite), u.ID)
	} else {
		_, err = tx.Exec(ctx,
			`DELETE FROM admin_permissions
			  WHERE user_id = $1 AND permission = $2`,
			id, string(actionMaterialsWrite))
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	if err := auditAdminTx(ctx, tx, u.ID,
		"admin.materials_permission_change", "user", id,
		map[string]any{"can_write_materials": *body.CanWriteMaterials}); err != nil {
		s.serverError(w, err)
		return
	}
	if err := tx.Commit(ctx); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"id":                  id,
		"can_write_materials": *body.CanWriteMaterials,
	})
}
