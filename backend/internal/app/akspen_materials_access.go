package app

// Studio Materi AKSPEN RUSA: Super User + Admin Utama selalu
// boleh menulis/mengelola materi; Admin biasa hanya dengan
// izin can_write_materials eksplisit. Guard
// requireStaffAction(actionMaterialsWrite) di handler CRUD.

import "net/http"

// uploadAkspenMaterialImage: POST /admin/akspen-materials/image-upload
// — unggah gambar materi (infografis/cover atau sisipan isi).
// File masuk folder banners yang sudah disajikan
// /uploads/banners/...
func (s *server) uploadAkspenMaterialImage(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	// Unggah gambar dipakai editor materi, editor cover, dan
	// pengumuman: satu izin bidang itu cukup.
	if !requireAnyStaffAction(w, u, actionMaterialsWrite,
		actionEditorCoverManage, actionAnnouncementsManage) {
		return
	}
	path, ok := s.saveImageUpload(w, r, "image", "banners")
	if !ok {
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"image_url": path})
}

// getAkspenMaterialsAccess: GET /admin/akspen-materials/access —
// staff boleh bertanya; jawabannya izin aslinya (Admin biasa
// tanpa can_write_materials dapat false, bukan 403, supaya UI
// bisa menampilkan keadaan terkunci).
func (s *server) getAkspenMaterialsAccess(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if !isAdmin(u) {
		writeError(w, http.StatusForbidden, "forbidden")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"can_write_materials": userCan(u, actionMaterialsWrite),
		"can_edit_cover":      userCan(u, actionEditorCoverManage),
		"permissions_custom":  u.Permissions != nil,
		"role":                u.Role,
	})
}
