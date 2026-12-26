package app

// Studio Materi AKSPEN RUSA: admin ke atas langsung boleh
// menulis/mengelola materi, tanpa izin khusus (Rizieq,
// 2026-12-26: kartu Izin Studio Materi dihapus). Guard tetap
// requireStaffAction(actionMaterialsWrite) di handler CRUD;
// userCan meloloskan semua admin untuk aksi itu.

import "net/http"

// uploadAkspenMaterialImage: POST /admin/akspen-materials/image-upload
// — unggah gambar materi (infografis/cover atau sisipan isi).
// File masuk folder banners yang sudah disajikan
// /uploads/banners/...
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

// getAkspenMaterialsAccess: GET /admin/akspen-materials/access —
// aktor admin ke atas selalu boleh membuka Studio Materi.
func (s *server) getAkspenMaterialsAccess(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if !isAdmin(u) {
		writeError(w, http.StatusForbidden, "forbidden")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"can_write_materials": true,
	})
}
