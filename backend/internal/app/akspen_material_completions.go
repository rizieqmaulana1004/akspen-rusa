package app

// Selesai dibaca materi AKSPEN RUSA: bukan tombol manual dan
// bukan tabel sendiri (koreksi Rizieq, 2026-12-29) —
// completed_by_me diturunkan otomatis dari Tes Pemahaman:
// true hanya bila member login pernah lulus quiz materi itu
// (akspen_quiz_attempts.passed, 000101; pernah lulus sekali
// tidak dicabut walau attempt berikutnya gagal, sama seperti
// akspenQuizState). Materi tanpa tes dan tamu selalu false.
// Ringkasan progres hanya menghitung materi yang sedang tampil
// publik; hasil lulus materi yang dijadwalkan ulang admin
// terhitung lagi saat materinya tampil lagi.

import (
	"context"
	"net/http"
)

// akspenMaterialProgress: progres selesai dibaca satu member —
// completed = materi tampil publik yang Tes Pemahamannya pernah
// diluluskan member, total = semua materi tampil publik.
// Dipakai web (completions) dan bot WA (/bot/me) supaya angka
// progresnya tidak pernah bercabang. userID kosong = belum
// tertaut/tamu: completed 0, total tetap terhitung.
func akspenMaterialProgress(ctx context.Context, q akspenExamQuerier,
	userID string) (completed, total int64, err error) {
	err = q.QueryRow(ctx, `
		SELECT COUNT(*) FILTER (WHERE EXISTS (
		         SELECT 1 FROM akspen_quiz_attempts qa
		          WHERE qa.user_id = NULLIF($1, '')::uuid
		            AND qa.material_id = m.id
		            AND qa.passed)),
		       COUNT(*)
		  FROM akspen_materials m
		 WHERE `+akspenMaterialVisible,
		userID).Scan(&completed, &total)
	return completed, total, err
}

// GET /akspen-materials/completions — progres selesai dibaca
// member yang login.
func (s *server) getAkspenMaterialCompletions(w http.ResponseWriter, r *http.Request) {
	viewer, _ := userFromContext(r.Context())
	completed, total, err := akspenMaterialProgress(
		r.Context(), s.pool, viewer.ID)
	if err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"completed": completed, "total": total,
	})
}

// markAkspenMaterialCompletions mengisi completed_by_me pada
// daftar/detail materi publik untuk penonton login
// (optionalAuth); tamu tetap false semua. Satu query per
// respons, bukan per baris.
func (s *server) markAkspenMaterialCompletions(r *http.Request, materials []akspenMaterial) error {
	viewer, signedIn := userFromContext(r.Context())
	if !signedIn || len(materials) == 0 {
		return nil
	}
	ids := make([]string, 0, len(materials))
	for _, m := range materials {
		ids = append(ids, m.ID)
	}
	rows, err := s.pool.Query(r.Context(), `
		SELECT DISTINCT material_id::text FROM akspen_quiz_attempts
		 WHERE user_id = $1 AND passed
		   AND material_id = ANY($2::uuid[])`,
		viewer.ID, ids)
	if err != nil {
		return err
	}
	defer rows.Close()
	done := map[string]bool{}
	for rows.Next() {
		var id string
		if err := rows.Scan(&id); err != nil {
			return err
		}
		done[id] = true
	}
	if err := rows.Err(); err != nil {
		return err
	}
	for i := range materials {
		materials[i].CompletedByMe = done[materials[i].ID]
	}
	return nil
}
