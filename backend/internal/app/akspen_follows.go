package app

// Ikuti penulis + notifikasi bab baru AKSPEN (000131).
//
// follows: member mengikuti penulis (bukan novel). Follow/unfollow
// idempoten, self-follow ditolak, penulis terhapus/ditangguhkan
// tidak bisa diikuti orang lain (404 author_not_found, sama seperti
// profil penulis). Jumlah pengikut + following_by_me ikut di kartu
// novel (author.*) dan profil penulis.
//
// Notifikasi bab baru: kind akspen_chapter_new, kategori chapters
// (preferensi lonceng yang sama dengan chapter_new warisan), href
// /novel/{slug}/chapter/{number}. Dikirim ke pengikut penulis saat
// bab AKSPEN benar-benar terbaca member: publish satu bab, publish
// massal, dan bab terjadwal yang jatuh tempo (sweeper semenit,
// digabung startScheduledReleaseNotifier). Klaim-dulu lewat
// akspen_chapter_publications.notified_at + dedupe per penerima
// (satu notifikasi per pengikut per bab selamanya) membuat
// unpublish/publish ulang/jadwal ulang tidak spam. Best-effort:
// kegagalan notifikasi tidak pernah menggagalkan publish.

import (
	"context"
	"errors"
	"net/http"
	"strconv"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"
)

// resolveAkspenAuthorID memetakan {id} path (UUID atau username,
// sama seperti profil penulis) ke id penulis yang boleh dilihat
// viewer. Penulis terhapus selalu 404; ditangguhkan 404 untuk
// orang lain (diri sendiri/staff tetap lolos, sama seperti profil).
func (s *server) resolveAkspenAuthorID(w http.ResponseWriter, r *http.Request) (string, bool) {
	key := chi.URLParam(r, "id")
	var authorID string
	var suspendedAt *time.Time
	err := s.pool.QueryRow(r.Context(), `
		SELECT id::text, suspended_at FROM users
		 WHERE (id::text = $1 OR lower(username) = lower($1))
		   AND deleted_at IS NULL`, key).Scan(&authorID, &suspendedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "author_not_found")
		return "", false
	}
	if err != nil {
		s.serverError(w, err)
		return "", false
	}
	viewer, signedIn := userFromContext(r.Context())
	if suspendedAt != nil &&
		(!signedIn || (viewer.ID != authorID && !isAdmin(viewer))) {
		writeError(w, http.StatusNotFound, "author_not_found")
		return "", false
	}
	return authorID, true
}

// writeAkspenFollowState: bentuk respons seragam follow/unfollow/
// status — {author_id, following_by_me, follower_count}.
func (s *server) writeAkspenFollowState(w http.ResponseWriter, r *http.Request, authorID string) {
	viewer, signedIn := userFromContext(r.Context())
	var viewerArg any
	if signedIn {
		viewerArg = viewer.ID
	}
	var following bool
	var count int64
	if err := s.pool.QueryRow(r.Context(), `
		SELECT EXISTS (SELECT 1 FROM follows
		                WHERE follower_id = $2::uuid AND author_id = $1),
		       (SELECT COUNT(*) FROM follows WHERE author_id = $1)`,
		authorID, viewerArg).Scan(&following, &count); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"author_id":       authorID,
		"following_by_me": following,
		"follower_count":  count,
	})
}

// GET /akspen-novels/authors/{id}/follow — status ikuti saya +
// jumlah pengikut (tamu: following_by_me false).
func (s *server) getAkspenAuthorFollow(w http.ResponseWriter, r *http.Request) {
	authorID, ok := s.resolveAkspenAuthorID(w, r)
	if !ok {
		return
	}
	s.writeAkspenFollowState(w, r, authorID)
}

// POST /akspen-novels/authors/{id}/follow — ikuti penulis.
// Idempoten (ikuti ulang tetap 200, hitungan tidak dobel).
// Mengikuti diri sendiri 400 cannot_follow_self.
func (s *server) followAkspenAuthor(w http.ResponseWriter, r *http.Request) {
	authorID, ok := s.resolveAkspenAuthorID(w, r)
	if !ok {
		return
	}
	viewer, _ := userFromContext(r.Context())
	if viewer.ID == authorID {
		writeError(w, http.StatusBadRequest, "cannot_follow_self")
		return
	}
	if _, err := s.pool.Exec(r.Context(), `
		INSERT INTO follows (follower_id, author_id) VALUES ($1, $2)
		ON CONFLICT (follower_id, author_id) DO NOTHING`,
		viewer.ID, authorID); err != nil {
		s.serverError(w, err)
		return
	}
	s.writeAkspenFollowState(w, r, authorID)
}

// DELETE /akspen-novels/authors/{id}/follow — berhenti mengikuti.
// Idempoten (belum mengikuti pun 200 following_by_me false).
func (s *server) unfollowAkspenAuthor(w http.ResponseWriter, r *http.Request) {
	authorID, ok := s.resolveAkspenAuthorID(w, r)
	if !ok {
		return
	}
	viewer, _ := userFromContext(r.Context())
	if _, err := s.pool.Exec(r.Context(), `
		DELETE FROM follows WHERE follower_id = $1 AND author_id = $2`,
		viewer.ID, authorID); err != nil {
		s.serverError(w, err)
		return
	}
	s.writeAkspenFollowState(w, r, authorID)
}

type akspenFollowedAuthor struct {
	ID            string     `json:"id"`
	DisplayName   string     `json:"display_name"`
	Username      *string    `json:"username"`
	PenName       string     `json:"pen_name"`
	AvatarURL     *string    `json:"avatar_url"`
	FollowerCount int64      `json:"follower_count"`
	NovelsCount   int64      `json:"novels_count"`
	FollowedAt    time.Time  `json:"followed_at"`
	LatestChapter *time.Time `json:"latest_chapter_published_at"`
}

// GET /me/following — daftar penulis yang saya ikuti, terbaru
// diikuti dulu. Penulis terhapus/ditangguhkan tidak tampil
// (baris follows-nya tetap, tampil lagi bila pulih). novels_count
// = novel published yang punya bab terbaca (sama syarat katalog).
// Query: limit (default 24, maks 60), offset.
func (s *server) listMyFollowing(w http.ResponseWriter, r *http.Request) {
	viewer, _ := userFromContext(r.Context())
	limit, offset := akspenPagination(r)
	var total int64
	if err := s.pool.QueryRow(r.Context(), `
		SELECT COUNT(*) FROM follows f
		  JOIN users u ON u.id = f.author_id
		 WHERE f.follower_id = $1
		   AND u.deleted_at IS NULL AND u.suspended_at IS NULL`,
		viewer.ID).Scan(&total); err != nil {
		s.serverError(w, err)
		return
	}
	rows, err := s.pool.Query(r.Context(), `
		SELECT u.id::text, u.display_name, u.username::text,
		       u.pen_name, u.avatar_url,
		       (SELECT COUNT(*) FROM follows f2
		         WHERE f2.author_id = u.id) AS follower_count,
		       (SELECT COUNT(*) FROM novels n
		          JOIN akspen_novel_publications p ON p.novel_id = n.id
		         WHERE n.author_id = u.id
		           AND `+akspenPublishedNovel+`
		           AND EXISTS (SELECT 1 FROM chapters c
		                         JOIN akspen_chapter_publications cp
		                           ON cp.chapter_id = c.id
		                        WHERE c.novel_id = n.id
		                          AND `+akspenVisibleChapter+`)) AS novels_count,
		       f.created_at,
		       (SELECT MAX(cp.published_at) FROM chapters c
		          JOIN novels n ON n.id = c.novel_id
		          JOIN akspen_novel_publications p ON p.novel_id = n.id
		          JOIN akspen_chapter_publications cp
		            ON cp.chapter_id = c.id
		         WHERE n.author_id = u.id
		           AND `+akspenPublishedNovel+`
		           AND `+akspenVisibleChapter+`) AS latest_chapter
		  FROM follows f
		  JOIN users u ON u.id = f.author_id
		 WHERE f.follower_id = $1
		   AND u.deleted_at IS NULL AND u.suspended_at IS NULL
		 ORDER BY f.created_at DESC
		 LIMIT $2 OFFSET $3`, viewer.ID, limit, offset)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer rows.Close()
	authors := []akspenFollowedAuthor{}
	for rows.Next() {
		var a akspenFollowedAuthor
		if err := rows.Scan(&a.ID, &a.DisplayName, &a.Username,
			&a.PenName, &a.AvatarURL, &a.FollowerCount, &a.NovelsCount,
			&a.FollowedAt, &a.LatestChapter); err != nil {
			s.serverError(w, err)
			return
		}
		authors = append(authors, a)
	}
	if err := rows.Err(); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"authors": authors, "total": total,
		"limit": limit, "offset": offset,
	})
}

// --- Notifikasi bab baru ke pengikut ---------------------------------

// notifyAkspenChapterPublished mengklaim satu bab (notified_at
// NULL -> now()) lalu fan-out akspen_chapter_new ke pengikut
// penulisnya. Klaim hanya berhasil bila babnya benar-benar
// terbaca member saat ini (novel published + bab visible): bab
// terjadwal masa depan / novel unpublished / bab kosong tidak
// diklaim, jadi sweeper atau publish berikutnya masih bisa
// menotifikasinya begitu benar-benar terbit. Bab yang sudah
// diklaim tidak pernah dinotifikasi ulang; dedupe per penerima
// menutup jalur unpublish (baris publikasi terhapus) + publish
// ulang. Pengikut terhapus/ditangguhkan, penulis sendiri, yang
// mematikan kategori chapters, dan gate dewasa dihormati.
func (s *server) notifyAkspenChapterPublished(ctx context.Context, chapterID string) {
	if chapterID == "" {
		return
	}
	var authorID, authorName, novelID, slug, novelTitle, chapterTitle string
	var number int
	var isAdult bool
	err := s.pool.QueryRow(ctx, `
		UPDATE akspen_chapter_publications cp
		   SET notified_at = now()
		  FROM chapters c
		  JOIN novels n ON n.id = c.novel_id
		  JOIN users u ON u.id = n.author_id
		  JOIN akspen_novel_publications p ON p.novel_id = n.id
		 WHERE cp.chapter_id = c.id AND cp.chapter_id = $1
		   AND cp.notified_at IS NULL
		   AND `+akspenPublishedNovel+`
		   AND `+akspenVisibleChapter+`
		RETURNING n.author_id::text, u.display_name, n.id::text,
		          n.slug, n.title, c.number, c.title,
		          `+adultNovelPredicate,
		chapterID).Scan(&authorID, &authorName, &novelID, &slug,
		&novelTitle, &number, &chapterTitle, &isAdult)
	if err != nil {
		// Tidak terklaim (sudah dinotifikasi / belum terbaca)
		// atau error sesaat: best-effort, sweeper mencoba lagi
		// selama notified_at masih NULL.
		return
	}
	_, _ = s.pool.Exec(ctx, `
		INSERT INTO notifications (user_id, actor_id, kind, category, href, payload)
		SELECT f.follower_id, $2::uuid, 'akspen_chapter_new', 'chapters',
		       '/novel/' || $5::text || '/chapter/' || $7::int,
		       jsonb_build_object(
		         'actor_name', $3::text,
		         'author_id', $2::text,
		         'novel_title', $6::text,
		         'novel_id', $4::text,
		         'novel_slug', $5::text,
		         'chapter_id', $1::text,
		         'chapter_number', $7::int,
		         'chapter_title', $8::text)
		  FROM follows f
		  JOIN users fu ON fu.id = f.follower_id
		 WHERE f.author_id = $2::uuid
		   AND f.follower_id <> $2::uuid
		   AND fu.deleted_at IS NULL AND fu.suspended_at IS NULL
		   AND (NOT $9::bool OR fu.show_adult_content)
		   AND NOT EXISTS (
		     SELECT 1 FROM notification_preferences pref
		      WHERE pref.user_id = f.follower_id
		        AND pref.category = 'chapters' AND pref.enabled = false)
		   AND NOT EXISTS (
		     SELECT 1 FROM notifications existing
		      WHERE existing.user_id = f.follower_id
		        AND existing.kind = 'akspen_chapter_new'
		        AND existing.payload->>'chapter_id' = $1::text)`,
		chapterID, authorID, authorName, novelID, slug, novelTitle,
		number, chapterTitle, isAdult)
}

// notifyAkspenChaptersPublished: varian banyak bab (publish
// massal). Tiap bab klaim+dedupe sendiri-sendiri.
func (s *server) notifyAkspenChaptersPublished(ctx context.Context, chapterIDs []string) {
	for _, id := range chapterIDs {
		s.notifyAkspenChapterPublished(ctx, id)
	}
}

// runAkspenDueChapterNotify menyapu bab AKSPEN yang sudah jatuh
// tempo tapi belum dinotifikasi (jadwal terbit yang waktunya
// lewat, atau publish yang notifikasinya terlewat). Bab yang
// novelnya belum published / babnya belum visible tidak diklaim
// dan dicoba lagi sapuan berikutnya. Mengembalikan jumlah bab
// yang dicoba diklaim.
func (s *server) runAkspenDueChapterNotify(ctx context.Context) (int, error) {
	rows, err := s.pool.Query(ctx, `
		SELECT chapter_id::text FROM akspen_chapter_publications
		 WHERE notified_at IS NULL AND published_at <= now()
		 ORDER BY published_at
		 LIMIT 200`)
	if err != nil {
		return 0, err
	}
	var ids []string
	for rows.Next() {
		var id string
		if err := rows.Scan(&id); err != nil {
			rows.Close()
			return 0, err
		}
		ids = append(ids, id)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return 0, err
	}
	for _, id := range ids {
		s.notifyAkspenChapterPublished(ctx, id)
	}
	return len(ids), nil
}

// akspenChapterNotifyHref didokumentasikan untuk frontend/test:
// href notifikasi bab baru selalu pola ini.
func akspenChapterNotifyHref(slug string, number int) string {
	return "/novel/" + slug + "/chapter/" + strconv.Itoa(number)
}

// GET /users/{id}/followers + /users/{id}/following — daftar
// ala IG di halaman profil (Rizieq, 2026-12-29): publik seperti
// profilnya, klik angka Mengikuti/Pengikut membuka daftar ini.
// Baris membawa following_by_me viewer supaya tombol
// Ikuti/Mengikuti (unfollow) bisa langsung dari daftar.
type akspenFollowListRow struct {
	ID             string     `json:"id"`
	DisplayName    string     `json:"display_name"`
	Username       *string    `json:"username"`
	PenName        string     `json:"pen_name"`
	AvatarURL      *string    `json:"avatar_url"`
	FollowerCount  int64      `json:"follower_count"`
	FollowingCount int64      `json:"following_count"`
	NovelsCount    int64      `json:"novels_count"`
	FollowingByMe  bool       `json:"following_by_me"`
	FollowedAt     time.Time  `json:"followed_at"`
	LatestChapter  *time.Time `json:"latest_chapter_published_at"`
}

func (s *server) listUserFollow(w http.ResponseWriter, r *http.Request, followers bool) {
	ownerID, ok := s.resolveAkspenAuthorID(w, r)
	if !ok {
		return
	}
	viewer, signedIn := userFromContext(r.Context())
	var viewerArg any
	if signedIn {
		viewerArg = viewer.ID
	}
	limit, offset := akspenPagination(r)
	// followers: baris = pengikut owner; following: baris =
	// penulis yang owner ikuti.
	joinOn, whereCol := "f.follower_id", "f.author_id"
	if !followers {
		joinOn, whereCol = "f.author_id", "f.follower_id"
	}
	var total int64
	if err := s.pool.QueryRow(r.Context(), `
		SELECT COUNT(*) FROM follows f
		  JOIN users u ON u.id = `+joinOn+`
		 WHERE `+whereCol+` = $1
		   AND u.deleted_at IS NULL AND u.suspended_at IS NULL`,
		ownerID).Scan(&total); err != nil {
		s.serverError(w, err)
		return
	}
	rows, err := s.pool.Query(r.Context(), `
		SELECT u.id::text, u.display_name, u.username::text,
		       u.pen_name, u.avatar_url,
		       (SELECT COUNT(*) FROM follows f2
		         WHERE f2.author_id = u.id) AS follower_count,
		       (SELECT COUNT(*) FROM follows f3
		         WHERE f3.follower_id = u.id) AS following_count,
		       (SELECT COUNT(*) FROM novels n
		          JOIN akspen_novel_publications p ON p.novel_id = n.id
		         WHERE n.author_id = u.id
		           AND `+akspenPublishedNovel+`
		           AND EXISTS (SELECT 1 FROM chapters c
		                         JOIN akspen_chapter_publications cp
		                           ON cp.chapter_id = c.id
		                        WHERE c.novel_id = n.id
		                          AND `+akspenVisibleChapter+`)) AS novels_count,
		       EXISTS (SELECT 1 FROM follows f4
		                WHERE f4.follower_id = $2::uuid
		                  AND f4.author_id = u.id) AS following_by_me,
		       f.created_at,
		       (SELECT MAX(cp.published_at) FROM chapters c
		          JOIN novels n ON n.id = c.novel_id
		          JOIN akspen_novel_publications p ON p.novel_id = n.id
		          JOIN akspen_chapter_publications cp
		            ON cp.chapter_id = c.id
		         WHERE n.author_id = u.id
		           AND `+akspenPublishedNovel+`
		           AND `+akspenVisibleChapter+`) AS latest_chapter
		  FROM follows f
		  JOIN users u ON u.id = `+joinOn+`
		 WHERE `+whereCol+` = $1
		   AND u.deleted_at IS NULL AND u.suspended_at IS NULL
		 ORDER BY f.created_at DESC
		 LIMIT $3 OFFSET $4`, ownerID, viewerArg, limit, offset)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer rows.Close()
	authors := []akspenFollowListRow{}
	for rows.Next() {
		var a akspenFollowListRow
		if err := rows.Scan(&a.ID, &a.DisplayName, &a.Username,
			&a.PenName, &a.AvatarURL, &a.FollowerCount, &a.FollowingCount,
			&a.NovelsCount, &a.FollowingByMe, &a.FollowedAt,
			&a.LatestChapter); err != nil {
			s.serverError(w, err)
			return
		}
		authors = append(authors, a)
	}
	if err := rows.Err(); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"authors": authors, "total": total,
		"limit": limit, "offset": offset,
	})
}

func (s *server) listUserFollowers(w http.ResponseWriter, r *http.Request) {
	s.listUserFollow(w, r, true)
}

func (s *server) listUserFollowing(w http.ResponseWriter, r *http.Request) {
	s.listUserFollow(w, r, false)
}
