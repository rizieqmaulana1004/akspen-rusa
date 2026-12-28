package app

// Publish novel gratis sesama member AKSPEN RUSA (000127).
//
// Karya Studio Sastra (novels/chapters) bisa diterbitkan penulisnya
// ke katalog sesama member lewat lapisan publikasi AKSPEN
// (akspen_novel_publications + akspen_chapter_publications), BUKAN
// lewat flag warisan Novelovia (novels.is_public,
// chapters.is_published/is_locked/koin). Flag warisan tetap
// tertutup persis seperti sebelumnya, jadi autosave draf Studio,
// export, dan penolakan publish warisan tidak berubah. Semua bab
// yang diterbitkan di sini gratis: tidak ada koin, tidak ada
// unlock, tidak ada harga.
//
// Aturan baca: katalog/detail/profil penulis boleh dilihat tamu
// (optionalAuth, untuk penemuan), isi bab + komentar + like/
// bookmark/rating wajib login member. Bab hanya terbaca bila
// novelnya published DAN babnya diterbitkan penulis DAN isinya
// tidak kosong/terhapus/disembunyikan moderasi. Edit Studio pada
// bab yang sudah diterbitkan langsung terlihat pembaca (tidak ada
// draf perubahan di lapisan ini) — mengosongkan isi bab
// menyembunyikannya lagi secara otomatis.
//
// Jadwal terbit per bab memakai kolom yang sama:
// akspen_chapter_publications.published_at di masa depan =
// terjadwal (belum terbaca/terhitung di mana pun, hanya terlihat
// penulis/staff sebagai scheduled_at); begitu waktunya lewat bab
// terbaca sendiri tanpa cron. Novel yang babnya terjadwal saja
// berstatus published tapi tidak tampil di katalog/detail orang
// lain sampai ada bab yang benar-benar terbaca.

import (
	"context"
	"encoding/json"
	"errors"
	"math"
	"net/http"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"
)

// --- Bentuk respons -------------------------------------------------

type akspenNovelAuthor struct {
	ID          string  `json:"id"`
	DisplayName string  `json:"display_name"`
	Username    *string `json:"username"`
	PenName     string  `json:"pen_name"`
	AvatarURL   *string `json:"avatar_url"`
	// Ikuti penulis (000131): jumlah pengikut + apakah viewer
	// mengikuti penulis ini (tamu selalu false).
	FollowerCount int64 `json:"follower_count"`
	FollowingByMe bool  `json:"following_by_me"`
}

type akspenNovelCard struct {
	ID                       string            `json:"id"`
	Slug                     string            `json:"slug"`
	Title                    string            `json:"title"`
	Synopsis                 string            `json:"synopsis"`
	CoverURL                 *string           `json:"cover_url"`
	Genre                    string            `json:"genre"`
	Language                 string            `json:"language"`
	Status                   string            `json:"status"`
	Tags                     []novelTag        `json:"tags"`
	Author                   akspenNovelAuthor `json:"author"`
	IsAdult                  bool              `json:"is_adult"`
	ChapterCount             int64             `json:"chapter_count"`
	LatestChapterNumber      *int              `json:"latest_chapter_number"`
	LatestChapterTitle       *string           `json:"latest_chapter_title"`
	LatestChapterPublishedAt *time.Time        `json:"latest_chapter_published_at"`
	ReadsCount               int64             `json:"reads_count"`
	LikesCount               int64             `json:"likes_count"`
	LikedByMe                bool              `json:"liked_by_me"`
	BookmarkedByMe           bool              `json:"bookmarked_by_me"`
	RatingAvg                *float64          `json:"rating_avg"`
	RatingCount              int64             `json:"rating_count"`
	MyRating                 *int              `json:"my_rating"`
	CommentsCount            int64             `json:"comments_count"`
	// AdminReview hanya terisi bila penilaian admin (000128)
	// published; draf tidak pernah tampil di kartu mana pun
	// (termasuk /mine dan daftar admin — draf hanya lewat
	// GET /admin/akspen-novels/{slug}/admin-review).
	AdminReview *akspenNovelAdminReview `json:"admin_review"`
	PublishedAt *time.Time              `json:"published_at"`
	// PublicationStatus hanya terisi di /mine, detail milik
	// penulis/staff, dan daftar admin; katalog publik
	// mengosongkannya (semua isinya published).
	PublicationStatus string `json:"publication_status,omitempty"`
	// Takedown hanya terisi saat status taken_down (penulis &
	// admin melihat alasannya; katalog tidak pernah memuatnya).
	TakedownAt     *time.Time `json:"takedown_at,omitempty"`
	TakedownReason string     `json:"takedown_reason,omitempty"`
	CreatedAt      time.Time  `json:"created_at"`
	UpdatedAt      time.Time  `json:"updated_at"`
	// BookmarkedAt hanya terisi di GET /akspen-novels/bookmarks
	// (waktu member menyimpan novel ini), supaya card profil
	// bisa menggabung bookmark novel+materi urut terbaru.
	BookmarkedAt *time.Time `json:"bookmarked_at,omitempty"`
}

type akspenChapterMeta struct {
	ID           string     `json:"id"`
	Number       int        `json:"number"`
	ChapterLabel string     `json:"chapter_label"`
	Title        string     `json:"title"`
	WordCount    int        `json:"word_count"`
	Published    bool       `json:"published"`
	PublishedAt  *time.Time `json:"published_at"`
	// ScheduledAt hanya terisi di pratinjau penulis/staff untuk
	// bab terjadwal (published_at masa depan); saat itu Published
	// false dan PublishedAt nil. Non-preview tidak pernah
	// menerimanya (bab terjadwal tidak ikut daftarnya sama
	// sekali).
	ScheduledAt   *time.Time `json:"scheduled_at,omitempty"`
	CommentsCount int64      `json:"comments_count"`
	UpdatedAt     time.Time  `json:"updated_at"`
}

// akspenVisibleChapter adalah syarat bab terbaca member (alias c =
// chapters, cp = akspen_chapter_publications): diterbitkan
// penulis, waktunya sudah tiba (bab terjadwal masa depan belum
// terbaca/terhitung di mana pun), tidak terhapus/dihidden
// moderasi/karantina, dan judul+isi tidak kosong (autosave bab
// kosong tidak pernah bocor).
const akspenVisibleChapter = `(cp.chapter_id IS NOT NULL
	AND cp.published_at <= now()
	AND c.deleted_at IS NULL AND c.moderation_hidden_at IS NULL
	AND NOT c.is_quarantined
	AND btrim(c.title) <> '' AND btrim(c.body) <> '')`

// akspenScheduledChapter adalah syarat bab terjadwal yang layak
// (alias sama): published_at masa depan dan babnya hidup +
// judul/isi terisi, jadi saat waktunya tiba bab benar-benar
// terbaca. Dipakai invarian status novel: published boleh hanya
// punya bab terjadwal layak, tanpa bab terbaca saat ini.
const akspenScheduledChapter = `(cp.chapter_id IS NOT NULL
	AND cp.published_at > now()
	AND c.deleted_at IS NULL AND c.moderation_hidden_at IS NULL
	AND NOT c.is_quarantined
	AND btrim(c.title) <> '' AND btrim(c.body) <> '')`

// akspenVisibleComment adalah syarat komentar bab yang benar-benar
// tampil di daftar komentar AKSPEN (alias cm = comments): tidak
// disembunyikan moderasi, komentar tingkat bab (bukan komentar
// paragraf warisan Novelovia), penulisnya tidak terhapus, dan
// balasan hanya tampil bila induknya juga tampil. Semua
// comments_count (kartu katalog/detail + per bab) memakai predikat
// ini supaya angka selalu sama dengan jumlah komentar yang bisa
// dilihat member di semua bab terbit.
const akspenVisibleComment = `(cm.hidden_at IS NULL
	AND cm.paragraph_index IS NULL
	AND EXISTS (SELECT 1 FROM users cu
	             WHERE cu.id = cm.user_id AND cu.deleted_at IS NULL)
	AND (cm.parent_id IS NULL OR EXISTS (
	      SELECT 1 FROM comments pc
	        JOIN users pu ON pu.id = pc.user_id
	       WHERE pc.id = cm.parent_id AND pc.parent_id IS NULL
	         AND pc.hidden_at IS NULL AND pc.paragraph_index IS NULL
	         AND pu.deleted_at IS NULL)))`

// akspenPublishedNovel adalah syarat novel tampil ke member lain
// (alias n = novels, u = users penulis, p =
// akspen_novel_publications). Takedown warisan (novels.takedown_at)
// dan fanfic tanpa lisensi diterima tetap menutupnya.
const akspenPublishedNovel = `(p.status = 'published'
	AND n.deleted_at IS NULL AND n.takedown_at IS NULL
	AND NOT n.is_dev_seed
	AND (n.fanfic_of_novel_id IS NULL OR n.fanfic_status = 'accepted')
	AND u.deleted_at IS NULL AND u.suspended_at IS NULL)`

// akspenNovelCardSelect: $1 selalu viewer user id (uuid) atau NULL
// untuk tamu (liked/bookmarked/my_rating jadi false/null).
const akspenNovelCardSelect = `
SELECT n.id::text, n.slug, n.title, n.synopsis, n.cover_url,
       n.genre, n.language, n.status,
       COALESCE((SELECT jsonb_agg(
                   jsonb_build_object('slug', t.slug, 'facet', t.facet,
                                      'label_id', t.label_id, 'label_en', t.label_en)
                   ORDER BY t.sort_order, t.slug)
                  FROM novel_tags nt JOIN tags t ON t.id = nt.tag_id
                 WHERE nt.novel_id = n.id), '[]'::jsonb),
       u.id::text, u.display_name, u.username::text, u.pen_name, u.avatar_url,
       ` + adultNovelPredicate + ` AS is_adult,
       (SELECT COUNT(*) FROM chapters c
          JOIN akspen_chapter_publications cp ON cp.chapter_id = c.id
         WHERE c.novel_id = n.id AND ` + akspenVisibleChapter + `) AS chapter_count,
       lc.number, lc.title, lc.published_at,
       n.reads_count,
       (SELECT COUNT(*) FROM novel_likes nl WHERE nl.novel_id = n.id) AS likes_count,
       EXISTS (SELECT 1 FROM novel_likes nl
                WHERE nl.novel_id = n.id AND nl.user_id = $1::uuid) AS liked_by_me,
       EXISTS (SELECT 1 FROM library_entries le
                WHERE le.novel_id = n.id AND le.user_id = $1::uuid) AS bookmarked_by_me,
       (SELECT AVG(rating)::float8 FROM akspen_novel_ratings rt
         WHERE rt.novel_id = n.id) AS rating_avg,
       (SELECT COUNT(*) FROM akspen_novel_ratings rt
         WHERE rt.novel_id = n.id) AS rating_count,
       (SELECT rating FROM akspen_novel_ratings rt
         WHERE rt.novel_id = n.id AND rt.user_id = $1::uuid) AS my_rating,
       (SELECT COUNT(*) FROM comments cm
          JOIN chapters c ON c.id = cm.chapter_id
          JOIN akspen_chapter_publications cp ON cp.chapter_id = c.id
         WHERE c.novel_id = n.id AND ` + akspenVisibleComment + `
           AND ` + akspenVisibleChapter + `) AS comments_count,
       p.published_at, COALESCE(p.status, ''),
       p.takedown_at, COALESCE(p.takedown_reason, ''),
       n.created_at, n.updated_at,
       ar.rubric, ar.strengths, ar.problems, ar.suggestions,
       COALESCE(ru.display_name, ''), ar.published, ar.updated_at,
       (SELECT COUNT(*) FROM follows f
         WHERE f.author_id = n.author_id) AS follower_count,
       EXISTS (SELECT 1 FROM follows f
                WHERE f.author_id = n.author_id
                  AND f.follower_id = $1::uuid) AS following_by_me
  FROM novels n
  JOIN users u ON u.id = n.author_id
  LEFT JOIN akspen_novel_publications p ON p.novel_id = n.id
  LEFT JOIN akspen_novel_admin_reviews ar
         ON ar.novel_id = n.id AND ar.published
  LEFT JOIN users ru ON ru.id = ar.reviewer_id
  LEFT JOIN LATERAL (
        SELECT c.number, c.title, cp.published_at
          FROM chapters c
          JOIN akspen_chapter_publications cp ON cp.chapter_id = c.id
         WHERE c.novel_id = n.id AND ` + akspenVisibleChapter + `
         ORDER BY c.number DESC LIMIT 1
       ) lc ON true`

// scanAkspenNovelCard membaca kolom akspenNovelCardSelect; extra
// menampung kolom tambahan di belakangnya (daftar admin).
func scanAkspenNovelCard(row pgx.Row, extra ...any) (akspenNovelCard, error) {
	var card akspenNovelCard
	var tagsJSON []byte
	var ratingAvg *float64
	var myRating *int16
	// Kolom penilaian admin: semuanya NULL bila tidak ada
	// penilaian published (join di akspenNovelCardSelect hanya
	// mengambil yang published).
	var reviewRubricJSON []byte
	var reviewStrengths, reviewProblems, reviewSuggestions *string
	var reviewReviewerName string
	var reviewPublished *bool
	var reviewUpdatedAt *time.Time
	dest := []any{&card.ID, &card.Slug, &card.Title, &card.Synopsis,
		&card.CoverURL, &card.Genre, &card.Language, &card.Status, &tagsJSON,
		&card.Author.ID, &card.Author.DisplayName, &card.Author.Username,
		&card.Author.PenName, &card.Author.AvatarURL, &card.IsAdult,
		&card.ChapterCount, &card.LatestChapterNumber,
		&card.LatestChapterTitle, &card.LatestChapterPublishedAt,
		&card.ReadsCount, &card.LikesCount, &card.LikedByMe,
		&card.BookmarkedByMe, &ratingAvg, &card.RatingCount, &myRating,
		&card.CommentsCount, &card.PublishedAt, &card.PublicationStatus,
		&card.TakedownAt, &card.TakedownReason,
		&card.CreatedAt, &card.UpdatedAt,
		&reviewRubricJSON, &reviewStrengths, &reviewProblems,
		&reviewSuggestions, &reviewReviewerName, &reviewPublished,
		&reviewUpdatedAt, &card.Author.FollowerCount,
		&card.Author.FollowingByMe}
	err := row.Scan(append(dest, extra...)...)
	if err != nil {
		return card, err
	}
	if reviewPublished != nil && *reviewPublished {
		rev := &akspenNovelAdminReview{
			ReviewerName: reviewReviewerName,
			Published:    true,
		}
		_ = json.Unmarshal(reviewRubricJSON, &rev.Rubric)
		if reviewStrengths != nil {
			rev.Strengths = *reviewStrengths
		}
		if reviewProblems != nil {
			rev.Problems = *reviewProblems
		}
		if reviewSuggestions != nil {
			rev.Suggestions = *reviewSuggestions
		}
		if reviewUpdatedAt != nil {
			rev.UpdatedAt = *reviewUpdatedAt
		}
		rev.finalize()
		card.AdminReview = rev
	}
	card.Tags = []novelTag{}
	_ = json.Unmarshal(tagsJSON, &card.Tags)
	if ratingAvg != nil {
		rounded := math.Round(*ratingAvg*100) / 100
		card.RatingAvg = &rounded
	}
	if myRating != nil {
		v := int(*myRating)
		card.MyRating = &v
	}
	return card, nil
}

// --- Helper bersama -------------------------------------------------

// akspenNovelRow adalah keadaan novel untuk keputusan akses.
type akspenNovelRow struct {
	ID             string
	Slug           string
	Title          string
	AuthorID       string
	AuthorGone     bool // penulis terhapus/ditangguhkan
	Deleted        bool
	LegacyTakedown bool
	DevSeed        bool
	FanficBlocked  bool
	IsAdult        bool
	// PubStatus: "" = belum pernah diterbitkan.
	PubStatus      string
	TakedownReason string
}

// publishedVisible: tampil ke member lain (katalog/detail/baca).
func (row akspenNovelRow) publishedVisible() bool {
	return row.PubStatus == "published" && !row.Deleted &&
		!row.LegacyTakedown && !row.DevSeed && !row.FanficBlocked &&
		!row.AuthorGone
}

// loadAkspenNovel mengambil novel dari slug ATAU id (UUID), supaya
// frontend bebas memakai keduanya di path {slug}.
func (s *server) loadAkspenNovel(r *http.Request, key string) (akspenNovelRow, bool, error) {
	var row akspenNovelRow
	err := s.pool.QueryRow(r.Context(), `
		SELECT n.id::text, n.slug, n.title, n.author_id::text,
		       (u.deleted_at IS NOT NULL OR u.suspended_at IS NOT NULL),
		       n.deleted_at IS NOT NULL, n.takedown_at IS NOT NULL,
		       n.is_dev_seed,
		       (n.fanfic_of_novel_id IS NOT NULL
		        AND n.fanfic_status <> 'accepted'),
		       `+adultNovelPredicate+`,
		       COALESCE(p.status, ''), COALESCE(p.takedown_reason, '')
		  FROM novels n
		  JOIN users u ON u.id = n.author_id
		  LEFT JOIN akspen_novel_publications p ON p.novel_id = n.id
		 WHERE n.slug = $1 OR n.id::text = $1`, key).Scan(
		&row.ID, &row.Slug, &row.Title, &row.AuthorID, &row.AuthorGone,
		&row.Deleted, &row.LegacyTakedown, &row.DevSeed,
		&row.FanficBlocked, &row.IsAdult, &row.PubStatus,
		&row.TakedownReason)
	if errors.Is(err, pgx.ErrNoRows) {
		return row, false, nil
	}
	return row, err == nil, err
}

// akspenNovelForViewer memuat novel + menegakkan visibilitas baca:
// member lain hanya novel published; penulis & staff boleh
// pratinjau karya sendiri/semua (detail/baca bab terbit). Novel
// yang tidak boleh dilihat menjawab 404 novel_not_found (tidak
// membocorkan keberadaan draf orang). Gate dewasa sama seperti
// katalog warisan: 18+ tertutup kecuali opt-in/penulis/staff.
func (s *server) akspenNovelForViewer(w http.ResponseWriter, r *http.Request) (akspenNovelRow, bool) {
	row, found, err := s.loadAkspenNovel(r, chi.URLParam(r, "slug"))
	if err != nil {
		s.serverError(w, err)
		return row, false
	}
	viewer, signedIn := userFromContext(r.Context())
	isAuthor := signedIn && viewer.ID == row.AuthorID
	isStaff := signedIn && isAdmin(viewer)
	if !found || row.Deleted || row.DevSeed ||
		(!row.publishedVisible() && !isAuthor && !isStaff) {
		writeError(w, http.StatusNotFound, "novel_not_found")
		return row, false
	}
	if adultBlockedFor(row.IsAdult, signedIn && viewer.ShowAdultContent,
		isAuthor, isStaff) {
		writeError(w, http.StatusNotFound, "novel_not_found")
		return row, false
	}
	return row, true
}

// akspenNovelForInteraction: like/bookmark/rating/komentar hanya
// pada novel yang sedang published ke member (bukan pratinjau
// draf penulis sendiri) DAN punya minimal satu bab terbaca —
// novel terjadwal-saja belum ada untuk member lain, sama seperti
// katalog/detail.
func (s *server) akspenNovelForInteraction(w http.ResponseWriter, r *http.Request) (akspenNovelRow, bool) {
	row, ok := s.akspenNovelForViewer(w, r)
	if !ok {
		return row, false
	}
	if !row.publishedVisible() {
		writeError(w, http.StatusNotFound, "novel_not_found")
		return row, false
	}
	var hasVisible bool
	if err := s.pool.QueryRow(r.Context(), `
		SELECT EXISTS (SELECT 1 FROM chapters c
		         JOIN akspen_chapter_publications cp
		           ON cp.chapter_id = c.id
		        WHERE c.novel_id = $1 AND `+akspenVisibleChapter+`)`,
		row.ID).Scan(&hasVisible); err != nil {
		s.serverError(w, err)
		return row, false
	}
	if !hasVisible {
		writeError(w, http.StatusNotFound, "novel_not_found")
		return row, false
	}
	return row, true
}

func akspenViewerArg(r *http.Request) any { return viewerArg(r) }

// akspenPagination membaca limit/offset gaya rumah: limit default
// 24, maks 60; offset default 0. Nilai rusak dijepit, bukan error.
func akspenPagination(r *http.Request) (limit, offset int) {
	limit, offset = 24, 0
	if v, err := strconv.Atoi(r.URL.Query().Get("limit")); err == nil && v > 0 {
		limit = v
	}
	if limit > 60 {
		limit = 60
	}
	if v, err := strconv.Atoi(r.URL.Query().Get("offset")); err == nil && v > 0 {
		offset = v
	}
	return limit, offset
}

// akspenCountQuery membangun query COUNT dari klausa WHERE yang
// sama dengan query kartu. $1 (viewer) tidak dipakai klausa WHERE
// katalog, dan Postgres menolak parameter yang tipenya tidak bisa
// disimpulkan — jadi $1 dirujuk eksplisit di sini.
func akspenCountQuery(from, where string) string {
	return `SELECT COUNT(*) FROM ` + from +
		` WHERE ($1::uuid IS NULL OR TRUE) AND (` +
		strings.TrimPrefix(where, " WHERE ") + `)`
}

// akspenNovelCardByID memuat satu kartu (untuk respons mutasi).
func (s *server) akspenNovelCardByID(r *http.Request, novelID string) (akspenNovelCard, error) {
	return scanAkspenNovelCard(s.pool.QueryRow(r.Context(),
		akspenNovelCardSelect+` WHERE n.id = $2`, akspenViewerArg(r), novelID))
}

// --- Katalog --------------------------------------------------------

// akspenCatalogSort adalah allowlist urutan katalog (tidak pernah
// dari input mentah).
func akspenCatalogSort(sort string) (string, bool) {
	switch sort {
	case "", "latest":
		return `COALESCE(lc.published_at, p.published_at) DESC NULLS LAST,
		        n.updated_at DESC`, true
	case "newest":
		return `p.published_at DESC NULLS LAST, n.created_at DESC`, true
	case "popular":
		return `n.reads_count DESC, p.published_at DESC NULLS LAST`, true
	case "likes":
		return `(SELECT COUNT(*) FROM novel_likes nl
		          WHERE nl.novel_id = n.id) DESC,
		        n.reads_count DESC`, true
	case "rating":
		// Rata-rata bintang dengan rem jumlah penilai: novel
		// 5.0 dari 1 orang tidak mengalahkan 4.8 dari 100 orang.
		return `(SELECT COALESCE(AVG(rating), 0) * COUNT(*) / (COUNT(*) + 5.0)
		           FROM akspen_novel_ratings rt
		          WHERE rt.novel_id = n.id) DESC,
		        n.reads_count DESC`, true
	case "title":
		return `lower(n.title) ASC`, true
	}
	return "", false
}

// GET /akspen-novels — katalog publik sesama member (tamu boleh
// melihat daftarnya; baca isi bab tetap wajib login).
// Query: q, genre, status (ongoing|completed|hiatus), tag,
// author_id, sort (latest|newest|popular|likes|rating|title),
// limit, offset. Novel tanpa bab terbaca tidak tampil.
func (s *server) listAkspenNovels(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	search := strings.TrimSpace(q.Get("q"))
	if utf8.RuneCountInString(search) > 100 {
		writeError(w, http.StatusBadRequest, "invalid_q")
		return
	}
	genre := strings.ToLower(strings.TrimSpace(q.Get("genre")))
	status := strings.ToLower(strings.TrimSpace(q.Get("status")))
	if status != "" && status != "ongoing" && status != "completed" &&
		status != "hiatus" {
		writeError(w, http.StatusBadRequest, "invalid_status")
		return
	}
	tag := strings.ToLower(strings.TrimSpace(q.Get("tag")))
	authorID := strings.TrimSpace(q.Get("author_id"))
	if authorID != "" && !uuidRe.MatchString(authorID) {
		writeError(w, http.StatusBadRequest, "invalid_query")
		return
	}
	orderBy, ok := akspenCatalogSort(strings.ToLower(strings.TrimSpace(q.Get("sort"))))
	if !ok {
		writeError(w, http.StatusBadRequest, "invalid_sort")
		return
	}
	limit, offset := akspenPagination(r)
	viewer, signedIn := userFromContext(r.Context())
	adultOK := signedIn && (viewer.ShowAdultContent || isAdmin(viewer))

	where := ` WHERE ` + akspenPublishedNovel + `
	   AND EXISTS (SELECT 1 FROM chapters c
	                 JOIN akspen_chapter_publications cp
	                   ON cp.chapter_id = c.id
	                WHERE c.novel_id = n.id AND ` + akspenVisibleChapter + `)
	   AND ($2 OR NOT ` + adultNovelPredicate + `)
	   AND ($3 = '' OR n.genre = $3)
	   AND ($4 = '' OR n.status = $4)
	   AND ($5 = '' OR EXISTS (SELECT 1 FROM novel_tags nt
	                             JOIN tags t ON t.id = nt.tag_id
	                            WHERE nt.novel_id = n.id AND t.slug = $5))
	   AND ($6 = '' OR n.author_id::text = $6)
	   AND ($7 = '' OR n.title ILIKE '%' || $7 || '%'
	        OR n.synopsis ILIKE '%' || $7 || '%'
	        OR u.display_name ILIKE '%' || $7 || '%'
	        OR u.pen_name ILIKE '%' || $7 || '%'
	        OR COALESCE(u.username::text, '') ILIKE '%' || $7 || '%')`
	// Escape wildcard ILIKE supaya q="%" tidak mencocokkan semua.
	likeSearch := strings.NewReplacer(`\`, `\\`, `%`, `\%`, `_`, `\_`).Replace(search)
	args := []any{akspenViewerArg(r), adultOK, genre, status, tag, authorID, likeSearch}

	var total int64
	if err := s.pool.QueryRow(r.Context(),
		akspenCountQuery(`novels n
		   JOIN users u ON u.id = n.author_id
		   LEFT JOIN akspen_novel_publications p ON p.novel_id = n.id`, where),
		args...).Scan(&total); err != nil {
		s.serverError(w, err)
		return
	}
	rows, err := s.pool.Query(r.Context(),
		akspenNovelCardSelect+where+` ORDER BY `+orderBy+`
		 LIMIT $8 OFFSET $9`, append(args, limit, offset)...)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer rows.Close()
	novels := []akspenNovelCard{}
	for rows.Next() {
		card, err := scanAkspenNovelCard(rows)
		if err != nil {
			s.serverError(w, err)
			return
		}
		card.PublicationStatus, card.TakedownAt, card.TakedownReason = "", nil, ""
		novels = append(novels, card)
	}
	if err := rows.Err(); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"novels": novels, "total": total,
		"limit": limit, "offset": offset,
	})
}

// --- Detail + daftar bab --------------------------------------------

// GET /akspen-novels/{slug} — detail + daftar bab terbit (tanpa
// isi). Penulis/staff yang membuka karya belum terbit mendapat
// pratinjau: semua bab dengan flag published per bab (bab
// terjadwal: published=false + scheduled_at) +
// publication_status. Orang lain pada novel tanpa bab terbaca
// (terjadwal-saja) mendapat 404 novel_not_found.
func (s *server) getAkspenNovel(w http.ResponseWriter, r *http.Request) {
	row, ok := s.akspenNovelForViewer(w, r)
	if !ok {
		return
	}
	card, err := s.akspenNovelCardByID(r, row.ID)
	if err != nil {
		s.serverError(w, err)
		return
	}
	viewer, signedIn := userFromContext(r.Context())
	preview := signedIn && (viewer.ID == row.AuthorID || isAdmin(viewer))
	if !preview {
		card.PublicationStatus, card.TakedownAt, card.TakedownReason = "", nil, ""
	}
	chapters, err := s.akspenChapterMetas(r, row.ID, preview)
	if err != nil {
		s.serverError(w, err)
		return
	}
	// Non-preview tanpa bab terbaca (mis. novel terjadwal-saja):
	// detailnya tidak bocor, sama seperti belum terbit.
	if !preview && len(chapters) == 0 {
		writeError(w, http.StatusNotFound, "novel_not_found")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"novel": card, "chapters": chapters,
	})
}

// akspenChapterMetas: preview=true mengembalikan semua bab hidup
// (termasuk draf, published=false) untuk penulis/staff; selain itu
// hanya bab terbaca member. Bab terjadwal hanya muncul di
// preview, sebagai published=false + scheduled_at (published_at
// nil); non-preview tidak pernah melihatnya.
func (s *server) akspenChapterMetas(r *http.Request, novelID string, preview bool) ([]akspenChapterMeta, error) {
	rows, err := s.pool.Query(r.Context(), `
		SELECT c.id::text, c.number, c.chapter_label, c.title,
		       c.word_count, `+akspenVisibleChapter+` AS published,
		       cp.published_at,
		       COALESCE(cp.published_at > now(), false) AS scheduled,
		       (SELECT COUNT(*) FROM comments cm
		         WHERE cm.chapter_id = c.id
		           AND `+akspenVisibleComment+`),
		       c.updated_at
		  FROM chapters c
		  LEFT JOIN akspen_chapter_publications cp ON cp.chapter_id = c.id
		 WHERE c.novel_id = $1 AND c.deleted_at IS NULL
		   AND ($2 OR `+akspenVisibleChapter+`)
		 ORDER BY c.sort_order, c.number`, novelID, preview)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	chapters := []akspenChapterMeta{}
	for rows.Next() {
		var m akspenChapterMeta
		var scheduled bool
		if err := rows.Scan(&m.ID, &m.Number, &m.ChapterLabel, &m.Title,
			&m.WordCount, &m.Published, &m.PublishedAt, &scheduled,
			&m.CommentsCount, &m.UpdatedAt); err != nil {
			return nil, err
		}
		if scheduled {
			// Terjadwal belum terbit: published_at masa depan
			// hanya boleh tampil sebagai scheduled_at di
			// preview penulis/staff.
			if preview {
				m.ScheduledAt = m.PublishedAt
			}
			m.Published = false
			m.PublishedAt = nil
		} else if !m.Published {
			m.PublishedAt = nil
		}
		chapters = append(chapters, m)
	}
	return chapters, rows.Err()
}

// --- Baca bab --------------------------------------------------------

// GET /akspen-novels/{slug}/chapters/{number} — isi bab gratis,
// wajib login member (requireAuth di rute). Penulis/staff boleh
// membaca bab terbit karya yang belum/sudah tidak published
// (pratinjau); member lain hanya novel+bab published.
func (s *server) readAkspenChapter(w http.ResponseWriter, r *http.Request) {
	number, err := strconv.Atoi(chi.URLParam(r, "number"))
	if err != nil || number < 1 {
		writeError(w, http.StatusNotFound, "chapter_not_found")
		return
	}
	row, ok := s.akspenNovelForViewer(w, r)
	if !ok {
		return
	}
	viewer, _ := userFromContext(r.Context())
	var chapter struct {
		ID           string     `json:"id"`
		Number       int        `json:"number"`
		ChapterLabel string     `json:"chapter_label"`
		Title        string     `json:"title"`
		Body         string     `json:"body"`
		AuthorNote   string     `json:"author_note"`
		WordCount    int        `json:"word_count"`
		PublishedAt  *time.Time `json:"published_at"`
		UpdatedAt    time.Time  `json:"updated_at"`
	}
	err = s.pool.QueryRow(r.Context(), `
		SELECT c.id::text, c.number, c.chapter_label, c.title, c.body,
		       c.author_note, c.word_count, cp.published_at, c.updated_at
		  FROM chapters c
		  JOIN akspen_chapter_publications cp ON cp.chapter_id = c.id
		 WHERE c.novel_id = $1 AND c.number = $2
		   AND `+akspenVisibleChapter, row.ID, number).Scan(
		&chapter.ID, &chapter.Number, &chapter.ChapterLabel, &chapter.Title,
		&chapter.Body, &chapter.AuthorNote, &chapter.WordCount,
		&chapter.PublishedAt, &chapter.UpdatedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "chapter_not_found")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	// Prev/next di antara bab terbaca saja (nomor bab draf tidak
	// dibocorkan sebagai lubang urutan — frontend memakai nomor
	// ini apa adanya).
	var prev, next *int
	_ = s.pool.QueryRow(r.Context(), `
		SELECT (SELECT MAX(c.number) FROM chapters c
		          JOIN akspen_chapter_publications cp ON cp.chapter_id = c.id
		         WHERE c.novel_id = $1 AND c.number < $2
		           AND `+akspenVisibleChapter+`),
		       (SELECT MIN(c.number) FROM chapters c
		          JOIN akspen_chapter_publications cp ON cp.chapter_id = c.id
		         WHERE c.novel_id = $1 AND c.number > $2
		           AND `+akspenVisibleChapter+`)`,
		row.ID, number).Scan(&prev, &next)
	// Hitung baca: sekali per member per bab per hari (refresh
	// berulang tidak menambah), penulis sendiri dan staff tidak
	// dihitung (sama seperti jalur baca warisan). Best-effort,
	// tidak menggagalkan baca.
	if viewer.ID != row.AuthorID && !isAdmin(viewer) &&
		row.publishedVisible() {
		s.recordAkspenChapterRead(r, viewer.ID, row.ID, chapter.ID)
	}
	card, err := s.akspenNovelCardByID(r, row.ID)
	if err != nil {
		s.serverError(w, err)
		return
	}
	card.PublicationStatus, card.TakedownAt, card.TakedownReason = "", nil, ""
	w.Header().Set("Cache-Control", "no-store")
	writeJSON(w, http.StatusOK, map[string]any{
		"novel": card, "chapter": chapter,
		"prev_number": prev, "next_number": next,
	})
}

// recordAkspenChapterRead menaikkan novels.reads_count sekali per
// (member, bab, hari) memakai dedup yang sudah ada (000037), dan
// sekalian mengisi chapter_view_daily supaya seri pembaca Studio
// (studio_analytics.go) tidak kosong sementara reads_count naik.
// Hari dihitung Asia/Jakarta, bukan zona waktu server DB, supaya
// batas dedupe sama dengan hari member.
func (s *server) recordAkspenChapterRead(r *http.Request, userID, novelID, chapterID string) {
	_, _ = s.pool.Exec(r.Context(), `
		WITH ins AS (
		  INSERT INTO chapter_view_dedup (user_id, chapter_id, day, kind)
		  VALUES ($1, $2, (now() AT TIME ZONE 'Asia/Jakarta')::date,
		          'served')
		  ON CONFLICT DO NOTHING
		  RETURNING chapter_id
		), daily AS (
		  INSERT INTO chapter_view_daily
		    (novel_id, chapter_id, day, served, paywall_hits)
		  SELECT $3, chapter_id,
		         (now() AT TIME ZONE 'Asia/Jakarta')::date, 1, 0
		    FROM ins
		  ON CONFLICT (chapter_id, day) DO UPDATE
		     SET served = chapter_view_daily.served + 1
		  RETURNING chapter_id
		)
		UPDATE novels SET reads_count = reads_count + 1
		 WHERE id = $3 AND EXISTS (SELECT 1 FROM ins)`,
		userID, chapterID, novelID)
}

// touchNovelTx menaikkan novels.updated_at (aktivitas terakhir
// karya) di dalam transaksi pemanggil. Dipakai semua jalur bab
// dibuat/diedit/dihapus/publish/unpublish supaya urutan Studio dan
// katalog tidak basi. Baca/like/rating/komentar TIDAK menyentuh
// updated_at: itu aktivitas pembaca, bukan karya.
func touchNovelTx(ctx context.Context, tx pgx.Tx, novelID string) error {
	_, err := tx.Exec(ctx,
		`UPDATE novels SET updated_at = now() WHERE id = $1`, novelID)
	return err
}

// akspenUnpublishIfNoVisibleChaptersTx menegakkan invarian
// publikasi AKSPEN (published selalu punya minimal satu bab
// terbaca ATAU satu bab terjadwal layak yang akan terbaca saat
// waktunya tiba) setelah bab dihapus/dikosongkan lewat Studio:
// bab terbit/terjadwal layak terakhir hilang = novel ikut
// unpublished, sama seperti unpublishAkspenChapter. Bab
// terjadwal yang dikosongkan/dihapus tidak lagi layak, jadi
// tidak menahan novel tetap published. Pilihan bab tersimpan,
// penulis tinggal publish ulang. No-op untuk novel
// unpublished/taken_down.
func akspenUnpublishIfNoVisibleChaptersTx(ctx context.Context, tx pgx.Tx, novelID string) error {
	_, err := tx.Exec(ctx, `
		UPDATE akspen_novel_publications
		   SET status = 'unpublished', unpublished_at = now(),
		       updated_at = now()
		 WHERE novel_id = $1 AND status = 'published'
		   AND NOT EXISTS (
		     SELECT 1 FROM chapters c
		       JOIN akspen_chapter_publications cp
		         ON cp.chapter_id = c.id
		      WHERE c.novel_id = $1
		        AND (`+akspenVisibleChapter+`
		             OR `+akspenScheduledChapter+`))`,
		novelID)
	return err
}

// --- Publish / unpublish (penulis) -----------------------------------

// akspenNovelForOwner memuat novel untuk mutasi penulis: hanya
// pemiliknya (staff tidak menerbitkan karya orang; staff hanya
// takedown/restore lewat rute admin).
func (s *server) akspenNovelForOwner(w http.ResponseWriter, r *http.Request) (akspenNovelRow, bool) {
	row, found, err := s.loadAkspenNovel(r, chi.URLParam(r, "slug"))
	if err != nil {
		s.serverError(w, err)
		return row, false
	}
	if !found || row.Deleted || row.DevSeed {
		writeError(w, http.StatusNotFound, "novel_not_found")
		return row, false
	}
	viewer, _ := userFromContext(r.Context())
	if viewer.ID != row.AuthorID {
		writeError(w, http.StatusForbidden, "forbidden")
		return row, false
	}
	return row, true
}

// akspenPublishableChapterNumbers mengembalikan nomor bab yang
// layak terbit (judul+isi terisi, hidup, tidak dihidden/karantina).
func (s *server) akspenPublishableChapterNumbers(r *http.Request, novelID string) (map[int]string, error) {
	rows, err := s.pool.Query(r.Context(), `
		SELECT c.number, c.id::text FROM chapters c
		 WHERE c.novel_id = $1 AND c.deleted_at IS NULL
		   AND c.moderation_hidden_at IS NULL AND NOT c.is_quarantined
		   AND btrim(c.title) <> '' AND btrim(c.body) <> ''`, novelID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := map[int]string{}
	for rows.Next() {
		var number int
		var id string
		if err := rows.Scan(&number, &id); err != nil {
			return nil, err
		}
		out[number] = id
	}
	return out, rows.Err()
}

// validateAkspenChapterNumbers: murni, untuk unit test. Mengembalikan
// nomor yang tidak layak (tidak ada/kosong) terurut masukan.
func validateAkspenChapterNumbers(requested []int, publishable map[int]string) []int {
	seen := map[int]bool{}
	bad := []int{}
	for _, n := range requested {
		if seen[n] {
			continue
		}
		seen[n] = true
		if _, ok := publishable[n]; !ok {
			bad = append(bad, n)
		}
	}
	return bad
}

// parseAkspenSchedule memvalidasi scheduled_at jadwal terbit
// bab: RFC3339 (pecahan detik diterima), wajib masa depan
// (> now) dan paling jauh now+366 hari. Murni, untuk unit test.
// Hasil dinormalkan UTC presisi mikrodetik (presisi timestamptz)
// supaya perbandingan "berubah atau tidak" stabil.
func parseAkspenSchedule(raw string, now time.Time) (time.Time, bool) {
	raw = strings.TrimSpace(raw)
	var scheduled time.Time
	var err error
	for _, layout := range []string{time.RFC3339Nano, time.RFC3339} {
		if scheduled, err = time.Parse(layout, raw); err == nil {
			break
		}
	}
	if err != nil {
		return time.Time{}, false
	}
	if !scheduled.After(now) ||
		scheduled.After(now.Add(366*24*time.Hour)) {
		return time.Time{}, false
	}
	return scheduled.UTC().Truncate(time.Microsecond), true
}

type akspenPublishBody struct {
	// ChapterNumbers kosong/absen = terbitkan semua bab layak.
	// Terisi = hanya bab itu yang diterbitkan (bab terbit lain
	// yang sudah ada tetap terbit).
	ChapterNumbers []int `json:"chapter_numbers"`
}

// POST /akspen-novels/{slug}/publish — penulis menerbitkan karya
// Studio-nya ke sesama member. Idempoten: publish ulang novel yang
// sudah published hanya menambah bab layak baru (atau pilihan
// chapter_numbers). Novel taken_down ditolak novel_taken_down.
func (s *server) publishAkspenNovel(w http.ResponseWriter, r *http.Request) {
	row, ok := s.akspenNovelForOwner(w, r)
	if !ok {
		return
	}
	var body akspenPublishBody
	if !decodeStrict(w, r, &body, 16384, true) {
		return
	}
	if len(body.ChapterNumbers) > 1000 {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}
	if row.PubStatus == "taken_down" || row.LegacyTakedown {
		writeError(w, http.StatusForbidden, "novel_taken_down")
		return
	}
	if row.FanficBlocked {
		writeError(w, http.StatusForbidden, "fanfic_not_accepted")
		return
	}
	publishable, err := s.akspenPublishableChapterNumbers(r, row.ID)
	if err != nil {
		s.serverError(w, err)
		return
	}
	if bad := validateAkspenChapterNumbers(body.ChapterNumbers, publishable); len(bad) > 0 {
		writeErrorFields(w, http.StatusBadRequest, "chapter_not_publishable",
			map[string]any{"chapter_numbers": bad})
		return
	}
	targets := body.ChapterNumbers
	if len(targets) == 0 {
		for n := range publishable {
			targets = append(targets, n)
		}
	}
	if len(targets) == 0 {
		writeError(w, http.StatusBadRequest, "no_publishable_chapters")
		return
	}
	tx, err := s.pool.Begin(r.Context())
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer tx.Rollback(r.Context())
	// Kunci baris publikasi (buat dulu bila belum ada) supaya
	// takedown admin yang bersamaan tidak tertimpa publish.
	if _, err := tx.Exec(r.Context(), `
		INSERT INTO akspen_novel_publications (novel_id, status)
		VALUES ($1, 'unpublished') ON CONFLICT (novel_id) DO NOTHING`,
		row.ID); err != nil {
		s.serverError(w, err)
		return
	}
	var status string
	if err := tx.QueryRow(r.Context(), `
		SELECT status FROM akspen_novel_publications
		 WHERE novel_id = $1 FOR UPDATE`, row.ID).Scan(&status); err != nil {
		s.serverError(w, err)
		return
	}
	if status == "taken_down" {
		writeError(w, http.StatusForbidden, "novel_taken_down")
		return
	}
	added := int64(0)
	for _, n := range targets {
		tag, err := tx.Exec(r.Context(), `
			INSERT INTO akspen_chapter_publications (chapter_id, novel_id)
			VALUES ($1, $2) ON CONFLICT (chapter_id) DO NOTHING`,
			publishable[n], row.ID)
		if err != nil {
			s.serverError(w, err)
			return
		}
		added += tag.RowsAffected()
	}
	if _, err := tx.Exec(r.Context(), `
		UPDATE akspen_novel_publications
		   SET status = 'published',
		       published_at = CASE WHEN status = 'published'
		                           THEN published_at ELSE now() END,
		       unpublished_at = NULL, updated_at = now()
		 WHERE novel_id = $1`, row.ID); err != nil {
		s.serverError(w, err)
		return
	}
	// Aktivitas terakhir naik hanya bila publish ini benar-benar
	// mengubah keadaan (novel baru terbit / bab baru ditambah);
	// publish ulang idempoten tidak menggeser urutan.
	if status != "published" || added > 0 {
		if err := touchNovelTx(r.Context(), tx, row.ID); err != nil {
			s.serverError(w, err)
			return
		}
	}
	if err := tx.Commit(r.Context()); err != nil {
		s.serverError(w, err)
		return
	}
	// Notifikasi bab baru ke pengikut (000131): semua bab target
	// dicoba; klaim notified_at + dedupe per penerima membuat
	// publish ulang/bab terjadwal masa depan tidak spam.
	notifyIDs := make([]string, 0, len(targets))
	for _, n := range targets {
		notifyIDs = append(notifyIDs, publishable[n])
	}
	s.notifyAkspenChaptersPublished(r.Context(), notifyIDs)
	s.writeAkspenPublicationState(w, r, row.ID)
}

// POST /akspen-novels/{slug}/unpublish — penulis menarik karya dari
// katalog. Pilihan bab tersimpan; publish ulang memulihkannya.
// Idempoten untuk novel yang memang belum terbit.
func (s *server) unpublishAkspenNovel(w http.ResponseWriter, r *http.Request) {
	row, ok := s.akspenNovelForOwner(w, r)
	if !ok {
		return
	}
	if row.PubStatus == "taken_down" {
		writeError(w, http.StatusForbidden, "novel_taken_down")
		return
	}
	tx, err := s.pool.Begin(r.Context())
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer tx.Rollback(r.Context())
	// Kunci baris publikasi supaya takedown admin yang bersamaan
	// tidak tertimpa unpublish (dan sebaliknya).
	if _, err := tx.Exec(r.Context(), `
		INSERT INTO akspen_novel_publications (novel_id, status)
		VALUES ($1, 'unpublished') ON CONFLICT (novel_id) DO NOTHING`,
		row.ID); err != nil {
		s.serverError(w, err)
		return
	}
	var status string
	if err := tx.QueryRow(r.Context(), `
		SELECT status FROM akspen_novel_publications
		 WHERE novel_id = $1 FOR UPDATE`, row.ID).Scan(&status); err != nil {
		s.serverError(w, err)
		return
	}
	if status == "taken_down" {
		writeError(w, http.StatusForbidden, "novel_taken_down")
		return
	}
	if _, err := tx.Exec(r.Context(), `
		UPDATE akspen_novel_publications
		   SET status = 'unpublished', unpublished_at = now(),
		       updated_at = now()
		 WHERE novel_id = $1`, row.ID); err != nil {
		s.serverError(w, err)
		return
	}
	if status == "published" {
		if err := touchNovelTx(r.Context(), tx, row.ID); err != nil {
			s.serverError(w, err)
			return
		}
	}
	if err := tx.Commit(r.Context()); err != nil {
		s.serverError(w, err)
		return
	}
	s.writeAkspenPublicationState(w, r, row.ID)
}

// POST /akspen-novels/{slug}/chapters/{number}/publish — terbitkan
// satu bab sekarang (bab terjadwal diterbitkan sekarang juga,
// published_at-nya ditarik ke now()); novelnya ikut published
// bila belum (niat penulis jelas). Bab kosong/draf tanpa isi
// ditolak chapter_not_publishable.
func (s *server) publishAkspenChapter(w http.ResponseWriter, r *http.Request) {
	row, ok := s.akspenNovelForOwner(w, r)
	if !ok {
		return
	}
	number, err := strconv.Atoi(chi.URLParam(r, "number"))
	if err != nil || number < 1 {
		writeError(w, http.StatusNotFound, "chapter_not_found")
		return
	}
	if row.PubStatus == "taken_down" || row.LegacyTakedown {
		writeError(w, http.StatusForbidden, "novel_taken_down")
		return
	}
	if row.FanficBlocked {
		writeError(w, http.StatusForbidden, "fanfic_not_accepted")
		return
	}
	publishable, err := s.akspenPublishableChapterNumbers(r, row.ID)
	if err != nil {
		s.serverError(w, err)
		return
	}
	chapterID, layak := publishable[number]
	if !layak {
		writeErrorFields(w, http.StatusBadRequest, "chapter_not_publishable",
			map[string]any{"chapter_numbers": []int{number}})
		return
	}
	tx, err := s.pool.Begin(r.Context())
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer tx.Rollback(r.Context())
	if _, err := tx.Exec(r.Context(), `
		INSERT INTO akspen_novel_publications (novel_id, status)
		VALUES ($1, 'unpublished') ON CONFLICT (novel_id) DO NOTHING`,
		row.ID); err != nil {
		s.serverError(w, err)
		return
	}
	var status string
	if err := tx.QueryRow(r.Context(), `
		SELECT status FROM akspen_novel_publications
		 WHERE novel_id = $1 FOR UPDATE`, row.ID).Scan(&status); err != nil {
		s.serverError(w, err)
		return
	}
	if status == "taken_down" {
		writeError(w, http.StatusForbidden, "novel_taken_down")
		return
	}
	// Bab terjadwal (published_at masa depan) diterbitkan
	// sekarang: published_at ditarik ke now(). Bab yang sudah
	// terbaca tidak diubah (WHERE gagal = 0 baris, idempoten).
	tag, err := tx.Exec(r.Context(), `
		INSERT INTO akspen_chapter_publications (chapter_id, novel_id)
		VALUES ($1, $2)
		ON CONFLICT (chapter_id) DO UPDATE
		   SET published_at = now(), updated_at = now()
		 WHERE akspen_chapter_publications.published_at > now()`,
		chapterID, row.ID)
	if err != nil {
		s.serverError(w, err)
		return
	}
	if _, err := tx.Exec(r.Context(), `
		UPDATE akspen_novel_publications
		   SET status = 'published',
		       published_at = CASE WHEN status = 'published'
		                           THEN published_at ELSE now() END,
		       unpublished_at = NULL, updated_at = now()
		 WHERE novel_id = $1`, row.ID); err != nil {
		s.serverError(w, err)
		return
	}
	if status != "published" || tag.RowsAffected() > 0 {
		if err := touchNovelTx(r.Context(), tx, row.ID); err != nil {
			s.serverError(w, err)
			return
		}
	}
	if err := tx.Commit(r.Context()); err != nil {
		s.serverError(w, err)
		return
	}
	// Notifikasi bab baru ke pengikut (000131); idempoten lewat
	// klaim notified_at + dedupe per penerima.
	s.notifyAkspenChapterPublished(r.Context(), chapterID)
	s.writeAkspenPublicationState(w, r, row.ID)
}

// POST /akspen-novels/{slug}/chapters/{number}/schedule
// {scheduled_at: RFC3339} — jadwalkan satu bab terbit di masa
// depan: baris publikasi bab di-upsert dengan
// published_at=scheduled_at, jadi bab belum terbaca/terhitung di
// mana pun sampai waktunya tiba (lalu terbaca sendiri, tanpa
// cron). Novelnya ikut published bila belum; novel
// terjadwal-saja tetap tidak tampil di katalog/detail orang lain
// karena keduanya mensyaratkan bab terbaca. Menjadwalkan bab yang
// sudah terbaca menariknya kembali sampai waktu jadwal;
// menjadwalkan ulang mengganti waktunya. Bab kosong ditolak
// chapter_not_publishable, waktu tidak sah 400 invalid_schedule.
func (s *server) scheduleAkspenChapter(w http.ResponseWriter, r *http.Request) {
	row, ok := s.akspenNovelForOwner(w, r)
	if !ok {
		return
	}
	number, err := strconv.Atoi(chi.URLParam(r, "number"))
	if err != nil || number < 1 {
		writeError(w, http.StatusNotFound, "chapter_not_found")
		return
	}
	if row.PubStatus == "taken_down" || row.LegacyTakedown {
		writeError(w, http.StatusForbidden, "novel_taken_down")
		return
	}
	if row.FanficBlocked {
		writeError(w, http.StatusForbidden, "fanfic_not_accepted")
		return
	}
	var body struct {
		ScheduledAt string `json:"scheduled_at"`
	}
	if !decodeStrict(w, r, &body, 1024, false) {
		return
	}
	scheduledAt, valid := parseAkspenSchedule(body.ScheduledAt, time.Now())
	if !valid {
		writeError(w, http.StatusBadRequest, "invalid_schedule")
		return
	}
	publishable, err := s.akspenPublishableChapterNumbers(r, row.ID)
	if err != nil {
		s.serverError(w, err)
		return
	}
	chapterID, layak := publishable[number]
	if !layak {
		writeErrorFields(w, http.StatusBadRequest, "chapter_not_publishable",
			map[string]any{"chapter_numbers": []int{number}})
		return
	}
	tx, err := s.pool.Begin(r.Context())
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer tx.Rollback(r.Context())
	if _, err := tx.Exec(r.Context(), `
		INSERT INTO akspen_novel_publications (novel_id, status)
		VALUES ($1, 'unpublished') ON CONFLICT (novel_id) DO NOTHING`,
		row.ID); err != nil {
		s.serverError(w, err)
		return
	}
	var status string
	if err := tx.QueryRow(r.Context(), `
		SELECT status FROM akspen_novel_publications
		 WHERE novel_id = $1 FOR UPDATE`, row.ID).Scan(&status); err != nil {
		s.serverError(w, err)
		return
	}
	if status == "taken_down" {
		writeError(w, http.StatusForbidden, "novel_taken_down")
		return
	}
	// Keadaan bab sebelum upsert, untuk tahu jadwal ini benar-
	// benar mengubah sesuatu (touch updated_at hanya bila
	// berubah, sama seperti publish idempoten).
	var existingAt time.Time
	exists := true
	err = tx.QueryRow(r.Context(), `
		SELECT published_at FROM akspen_chapter_publications
		 WHERE chapter_id = $1 FOR UPDATE`, chapterID).Scan(&existingAt)
	if errors.Is(err, pgx.ErrNoRows) {
		exists = false
	} else if err != nil {
		s.serverError(w, err)
		return
	}
	if _, err := tx.Exec(r.Context(), `
		INSERT INTO akspen_chapter_publications
		  (chapter_id, novel_id, published_at)
		VALUES ($1, $2, $3)
		ON CONFLICT (chapter_id) DO UPDATE
		   SET published_at = EXCLUDED.published_at,
		       updated_at = now()`,
		chapterID, row.ID, scheduledAt); err != nil {
		s.serverError(w, err)
		return
	}
	if _, err := tx.Exec(r.Context(), `
		UPDATE akspen_novel_publications
		   SET status = 'published',
		       published_at = CASE WHEN status = 'published'
		                           THEN published_at ELSE now() END,
		       unpublished_at = NULL, updated_at = now()
		 WHERE novel_id = $1`, row.ID); err != nil {
		s.serverError(w, err)
		return
	}
	if status != "published" || !exists || !existingAt.Equal(scheduledAt) {
		if err := touchNovelTx(r.Context(), tx, row.ID); err != nil {
			s.serverError(w, err)
			return
		}
	}
	if err := tx.Commit(r.Context()); err != nil {
		s.serverError(w, err)
		return
	}
	s.writeAkspenPublicationState(w, r, row.ID)
}

// DELETE /akspen-novels/{slug}/chapters/{number}/schedule —
// batalkan jadwal satu bab: baris publikasi bab dihapus hanya
// bila masih terjadwal (published_at masa depan); bab yang sudah
// terbaca tidak ikut tertarik. Bab tidak ada 404
// chapter_not_found; bab ada tapi tidak terjadwal idempoten 200.
// Sesudah pembatalan, bila tidak ada lagi bab terbaca maupun
// terjadwal layak, novel ikut unpublished (invarian yang sama
// dengan akspenUnpublishIfNoVisibleChaptersTx; taken_down tidak
// pernah diubah di sini).
func (s *server) unscheduleAkspenChapter(w http.ResponseWriter, r *http.Request) {
	row, ok := s.akspenNovelForOwner(w, r)
	if !ok {
		return
	}
	number, err := strconv.Atoi(chi.URLParam(r, "number"))
	if err != nil || number < 1 {
		writeError(w, http.StatusNotFound, "chapter_not_found")
		return
	}
	tx, err := s.pool.Begin(r.Context())
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer tx.Rollback(r.Context())
	tag, err := tx.Exec(r.Context(), `
		DELETE FROM akspen_chapter_publications cp
		 USING chapters c
		 WHERE cp.chapter_id = c.id AND c.novel_id = $1 AND c.number = $2
		   AND cp.published_at > now()`,
		row.ID, number)
	if err != nil {
		s.serverError(w, err)
		return
	}
	if tag.RowsAffected() == 0 {
		// Tidak terjadwal (draf / sudah terbaca) idempoten;
		// bab gaib dibedakan 404 supaya frontend tidak mengira
		// berhasil membatalkan jadwal bab yang tidak ada.
		var exists bool
		if err := tx.QueryRow(r.Context(), `
			SELECT EXISTS (SELECT 1 FROM chapters
			                WHERE novel_id = $1 AND number = $2
			                  AND deleted_at IS NULL)`,
			row.ID, number).Scan(&exists); err != nil {
			s.serverError(w, err)
			return
		}
		if !exists {
			writeError(w, http.StatusNotFound, "chapter_not_found")
			return
		}
	} else {
		var remaining int64
		if err := tx.QueryRow(r.Context(), `
			SELECT COUNT(*) FROM chapters c
			  JOIN akspen_chapter_publications cp ON cp.chapter_id = c.id
			 WHERE c.novel_id = $1
			   AND (`+akspenVisibleChapter+`
			        OR `+akspenScheduledChapter+`)`,
			row.ID).Scan(&remaining); err != nil {
			s.serverError(w, err)
			return
		}
		if remaining == 0 {
			if _, err := tx.Exec(r.Context(), `
				UPDATE akspen_novel_publications
				   SET status = 'unpublished', unpublished_at = now(),
				       updated_at = now()
				 WHERE novel_id = $1 AND status = 'published'`,
				row.ID); err != nil {
				s.serverError(w, err)
				return
			}
		}
		if err := touchNovelTx(r.Context(), tx, row.ID); err != nil {
			s.serverError(w, err)
			return
		}
	}
	if err := tx.Commit(r.Context()); err != nil {
		s.serverError(w, err)
		return
	}
	s.writeAkspenPublicationState(w, r, row.ID)
}

// POST /akspen-novels/{slug}/chapters/{number}/unpublish — tarik
// satu bab (termasuk membatalkan jadwalnya). Bab terbaca/
// terjadwal layak terakhir ditarik = novel ikut unpublished
// (invarian: published selalu punya minimal satu bab terbaca
// atau terjadwal layak).
func (s *server) unpublishAkspenChapter(w http.ResponseWriter, r *http.Request) {
	row, ok := s.akspenNovelForOwner(w, r)
	if !ok {
		return
	}
	number, err := strconv.Atoi(chi.URLParam(r, "number"))
	if err != nil || number < 1 {
		writeError(w, http.StatusNotFound, "chapter_not_found")
		return
	}
	tx, err := s.pool.Begin(r.Context())
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer tx.Rollback(r.Context())
	tag, err := tx.Exec(r.Context(), `
		DELETE FROM akspen_chapter_publications cp
		 USING chapters c
		 WHERE cp.chapter_id = c.id AND c.novel_id = $1 AND c.number = $2`,
		row.ID, number)
	if err != nil {
		s.serverError(w, err)
		return
	}
	if tag.RowsAffected() == 0 {
		// Bab tidak ada / memang tidak terbit: bedakan supaya
		// frontend tidak mengira berhasil menarik bab gaib.
		var exists bool
		if err := tx.QueryRow(r.Context(), `
			SELECT EXISTS (SELECT 1 FROM chapters
			                WHERE novel_id = $1 AND number = $2
			                  AND deleted_at IS NULL)`,
			row.ID, number).Scan(&exists); err != nil {
			s.serverError(w, err)
			return
		}
		if !exists {
			writeError(w, http.StatusNotFound, "chapter_not_found")
			return
		}
	}
	// Sisa bab terbaca ATAU terjadwal layak menahan novel tetap
	// published (invarian yang sama dengan
	// akspenUnpublishIfNoVisibleChaptersTx).
	var remaining int64
	if err := tx.QueryRow(r.Context(), `
		SELECT COUNT(*) FROM chapters c
		  JOIN akspen_chapter_publications cp ON cp.chapter_id = c.id
		 WHERE c.novel_id = $1
		   AND (`+akspenVisibleChapter+`
		        OR `+akspenScheduledChapter+`)`,
		row.ID).Scan(&remaining); err != nil {
		s.serverError(w, err)
		return
	}
	if remaining == 0 {
		if _, err := tx.Exec(r.Context(), `
			UPDATE akspen_novel_publications
			   SET status = 'unpublished', unpublished_at = now(),
			       updated_at = now()
			 WHERE novel_id = $1 AND status = 'published'`,
			row.ID); err != nil {
			s.serverError(w, err)
			return
		}
	}
	if tag.RowsAffected() > 0 {
		if err := touchNovelTx(r.Context(), tx, row.ID); err != nil {
			s.serverError(w, err)
			return
		}
	}
	if err := tx.Commit(r.Context()); err != nil {
		s.serverError(w, err)
		return
	}
	s.writeAkspenPublicationState(w, r, row.ID)
}

type akspenScheduledChapterState struct {
	Number      int       `json:"number"`
	ScheduledAt time.Time `json:"scheduled_at"`
}

// writeAkspenPublicationState: respons seragam semua mutasi
// publish/unpublish/schedule — kartu novel (dengan
// publication_status) + nomor bab yang sedang terbaca + bab
// terjadwal (published_at masa depan, terurut nomor) supaya
// editor selalu melihat keadaan sebenarnya.
func (s *server) writeAkspenPublicationState(w http.ResponseWriter, r *http.Request, novelID string) {
	card, err := s.akspenNovelCardByID(r, novelID)
	if err != nil {
		s.serverError(w, err)
		return
	}
	if card.PublicationStatus == "" {
		card.PublicationStatus = "unpublished"
	}
	rows, err := s.pool.Query(r.Context(), `
		SELECT c.number FROM chapters c
		  JOIN akspen_chapter_publications cp ON cp.chapter_id = c.id
		 WHERE c.novel_id = $1 AND `+akspenVisibleChapter+`
		 ORDER BY c.number`, novelID)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer rows.Close()
	numbers := []int{}
	for rows.Next() {
		var n int
		if err := rows.Scan(&n); err != nil {
			s.serverError(w, err)
			return
		}
		numbers = append(numbers, n)
	}
	if err := rows.Err(); err != nil {
		s.serverError(w, err)
		return
	}
	rows.Close()
	schedRows, err := s.pool.Query(r.Context(), `
		SELECT c.number, cp.published_at FROM chapters c
		  JOIN akspen_chapter_publications cp ON cp.chapter_id = c.id
		 WHERE c.novel_id = $1 AND c.deleted_at IS NULL
		   AND cp.published_at > now()
		 ORDER BY c.number`, novelID)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer schedRows.Close()
	scheduled := []akspenScheduledChapterState{}
	for schedRows.Next() {
		var sc akspenScheduledChapterState
		if err := schedRows.Scan(&sc.Number, &sc.ScheduledAt); err != nil {
			s.serverError(w, err)
			return
		}
		scheduled = append(scheduled, sc)
	}
	if err := schedRows.Err(); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"novel":                     card,
		"publication_status":        card.PublicationStatus,
		"published_chapter_numbers": numbers,
		"scheduled_chapters":        scheduled,
	})
}

// --- Hapus karya sendiri --------------------------------------------

// DELETE /author/novels/{slug} — penulis menghapus karyanya
// sendiri (slug atau id, sama seperti endpoint publish AKSPEN).
// Soft-delete: novels.deleted_at terisi, baris + bab + komentar/
// like/rating/bookmark tetap tersimpan untuk audit/pemulihan
// manual admin, tapi karya hilang dari katalog, detail, baca bab,
// /mine, daftar Studio, bookmark, dan profil penulis (semua query
// itu memfilter deleted_at). Hanya pemilik: staff pun 403 di sini
// (moderasi staff jalurnya takedown). Karya published ikut
// di-unpublish; taken_down tetap taken_down supaya pemulihan
// manual tidak melewati moderasi. Idempoten untuk pemilik: hapus
// ulang menjawab 200 already_deleted. Slug tidak dibebaskan
// (tetap terpakai baris terhapus), jadi karya baru dengan slug
// sama tetap 409 slug_taken. Tercatat di admin_audit_log dalam
// transaksi yang sama: hapus yang tidak bisa diaudit tidak commit.
func (s *server) deleteAuthorNovel(w http.ResponseWriter, r *http.Request) {
	viewer, _ := userFromContext(r.Context())
	row, found, err := s.loadAkspenNovel(r, chi.URLParam(r, "slug"))
	if err != nil {
		s.serverError(w, err)
		return
	}
	if !found || row.DevSeed {
		writeError(w, http.StatusNotFound, "novel_not_found")
		return
	}
	if viewer.ID != row.AuthorID {
		writeError(w, http.StatusForbidden, "forbidden")
		return
	}
	if row.Deleted {
		writeJSON(w, http.StatusOK, map[string]any{
			"deleted": true, "already_deleted": true, "slug": row.Slug,
		})
		return
	}
	tx, err := s.pool.Begin(r.Context())
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer tx.Rollback(r.Context())
	tag, err := tx.Exec(r.Context(), `
		UPDATE novels
		   SET deleted_at = now(), is_public = false, updated_at = now()
		 WHERE id = $1 AND deleted_at IS NULL`, row.ID)
	if err != nil {
		s.serverError(w, err)
		return
	}
	if tag.RowsAffected() == 0 {
		// Balapan dengan hapus bersamaan dari tab lain: keadaan
		// akhir sama, jawab idempoten.
		writeJSON(w, http.StatusOK, map[string]any{
			"deleted": true, "already_deleted": true, "slug": row.Slug,
		})
		return
	}
	if _, err := tx.Exec(r.Context(), `
		UPDATE akspen_novel_publications
		   SET status = 'unpublished', unpublished_at = now(),
		       updated_at = now()
		 WHERE novel_id = $1 AND status = 'published'`, row.ID); err != nil {
		s.serverError(w, err)
		return
	}
	if err := auditAdminTx(r.Context(), tx, viewer.ID,
		"author_novel.delete", "novel", row.ID, map[string]any{
			"slug": row.Slug, "title": row.Title,
			"publication_status_before": row.PubStatus,
		}); err != nil {
		s.serverError(w, err)
		return
	}
	if err := tx.Commit(r.Context()); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"deleted": true, "already_deleted": false, "slug": row.Slug,
	})
}

// --- Karya sendiri + bookmark ---------------------------------------

// GET /akspen-novels/mine — semua karya Studio penulis yang login
// beserta status publikasinya (untuk toggle Terbitkan di Studio).
// Urut terakhir diubah. limit/offset seperti katalog.
func (s *server) listMyAkspenNovels(w http.ResponseWriter, r *http.Request) {
	viewer, _ := userFromContext(r.Context())
	limit, offset := akspenPagination(r)
	where := ` WHERE n.author_id = $2 AND n.deleted_at IS NULL
	                  AND NOT n.is_dev_seed`
	var total int64
	if err := s.pool.QueryRow(r.Context(),
		akspenCountQuery(`novels n`, where),
		akspenViewerArg(r), viewer.ID).Scan(&total); err != nil {
		s.serverError(w, err)
		return
	}
	rows, err := s.pool.Query(r.Context(),
		akspenNovelCardSelect+where+`
		 ORDER BY n.updated_at DESC LIMIT $3 OFFSET $4`,
		akspenViewerArg(r), viewer.ID, limit, offset)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer rows.Close()
	novels := []akspenNovelCard{}
	for rows.Next() {
		card, err := scanAkspenNovelCard(rows)
		if err != nil {
			s.serverError(w, err)
			return
		}
		if card.PublicationStatus == "" {
			card.PublicationStatus = "unpublished"
		}
		novels = append(novels, card)
	}
	if err := rows.Err(); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"novels": novels, "total": total,
		"limit": limit, "offset": offset,
	})
}

// GET /akspen-novels/bookmarks — novel terbit yang dibookmark
// member yang login, terbaru dibookmark dulu. Novel yang ditarik/
// diturunkan hilang dari daftar (bookmark-nya tetap tersimpan dan
// muncul lagi bila diterbitkan ulang).
func (s *server) listMyAkspenBookmarks(w http.ResponseWriter, r *http.Request) {
	viewer, _ := userFromContext(r.Context())
	limit, offset := akspenPagination(r)
	adultOK := viewer.ShowAdultContent || isAdmin(viewer)
	where := ` WHERE ` + akspenPublishedNovel + `
	   AND EXISTS (SELECT 1 FROM chapters c
	                 JOIN akspen_chapter_publications cp
	                   ON cp.chapter_id = c.id
	                WHERE c.novel_id = n.id AND ` + akspenVisibleChapter + `)
	   AND EXISTS (SELECT 1 FROM library_entries le
	                WHERE le.novel_id = n.id AND le.user_id = $2)
	   AND ($3 OR n.author_id = $2 OR NOT ` + adultNovelPredicate + `)`
	var total int64
	if err := s.pool.QueryRow(r.Context(),
		akspenCountQuery(`novels n
		   JOIN users u ON u.id = n.author_id
		   LEFT JOIN akspen_novel_publications p ON p.novel_id = n.id`, where),
		akspenViewerArg(r), viewer.ID, adultOK).Scan(&total); err != nil {
		s.serverError(w, err)
		return
	}
	rows, err := s.pool.Query(r.Context(),
		akspenNovelCardSelect+where+`
		 ORDER BY (SELECT le.created_at FROM library_entries le
		            WHERE le.novel_id = n.id AND le.user_id = $2) DESC
		 LIMIT $4 OFFSET $5`,
		akspenViewerArg(r), viewer.ID, adultOK, limit, offset)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer rows.Close()
	novels := []akspenNovelCard{}
	for rows.Next() {
		card, err := scanAkspenNovelCard(rows)
		if err != nil {
			s.serverError(w, err)
			return
		}
		card.PublicationStatus, card.TakedownAt, card.TakedownReason = "", nil, ""
		novels = append(novels, card)
	}
	if err := rows.Err(); err != nil {
		s.serverError(w, err)
		return
	}
	// Waktu disimpan per novel (satu query), buat urutan gabungan
	// bookmark novel+materi di card profil.
	if len(novels) > 0 {
		ids := make([]string, 0, len(novels))
		for _, n := range novels {
			ids = append(ids, n.ID)
		}
		savedRows, err := s.pool.Query(r.Context(), `
			SELECT novel_id::text, created_at FROM library_entries
			 WHERE user_id = $1 AND novel_id = ANY($2::uuid[])`,
			viewer.ID, ids)
		if err != nil {
			s.serverError(w, err)
			return
		}
		defer savedRows.Close()
		savedAt := map[string]time.Time{}
		for savedRows.Next() {
			var id string
			var at time.Time
			if err := savedRows.Scan(&id, &at); err != nil {
				s.serverError(w, err)
				return
			}
			savedAt[id] = at
		}
		if err := savedRows.Err(); err != nil {
			s.serverError(w, err)
			return
		}
		for i := range novels {
			if at, ok := savedAt[novels[i].ID]; ok {
				novels[i].BookmarkedAt = &at
			}
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"novels": novels, "total": total,
		"limit": limit, "offset": offset,
	})
}

// --- Profil penulis ---------------------------------------------------

// GET /akspen-novels/authors/{id} — profil penulis (id UUID atau
// username) + novel terbitnya + statistik agregat. Tanpa email/
// data pribadi. Penulis terhapus/ditangguhkan 404 untuk orang lain.
func (s *server) getAkspenNovelAuthor(w http.ResponseWriter, r *http.Request) {
	key := chi.URLParam(r, "id")
	var author struct {
		ID          string    `json:"id"`
		DisplayName string    `json:"display_name"`
		Username    *string   `json:"username"`
		PenName     string    `json:"pen_name"`
		Bio         string    `json:"bio"`
		AvatarURL   *string   `json:"avatar_url"`
		BannerURL   *string   `json:"banner_url"`
		JoinedAt    time.Time `json:"joined_at"`
		// Ikuti penulis (000131).
		FollowerCount int64      `json:"follower_count"`
		FollowingByMe bool       `json:"following_by_me"`
		SuspendedAt   *time.Time `json:"-"`
	}
	err := s.pool.QueryRow(r.Context(), `
		SELECT id::text, display_name, username::text, pen_name, bio,
		       avatar_url, banner_url, created_at,
		       (SELECT COUNT(*) FROM follows f
		         WHERE f.author_id = users.id),
		       EXISTS (SELECT 1 FROM follows f
		                WHERE f.author_id = users.id
		                  AND f.follower_id = $2::uuid),
		       suspended_at
		  FROM users
		 WHERE (id::text = $1 OR lower(username) = lower($1))
		   AND deleted_at IS NULL`, key, akspenViewerArg(r)).Scan(
		&author.ID, &author.DisplayName, &author.Username, &author.PenName,
		&author.Bio, &author.AvatarURL, &author.BannerURL, &author.JoinedAt,
		&author.FollowerCount, &author.FollowingByMe,
		&author.SuspendedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "author_not_found")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	viewer, signedIn := userFromContext(r.Context())
	if author.SuspendedAt != nil &&
		(!signedIn || (viewer.ID != author.ID && !isAdmin(viewer))) {
		writeError(w, http.StatusNotFound, "author_not_found")
		return
	}
	adultOK := signedIn && (viewer.ShowAdultContent || isAdmin(viewer) ||
		viewer.ID == author.ID)
	where := ` WHERE ` + akspenPublishedNovel + `
	   AND n.author_id = $2
	   AND EXISTS (SELECT 1 FROM chapters c
	                 JOIN akspen_chapter_publications cp
	                   ON cp.chapter_id = c.id
	                WHERE c.novel_id = n.id AND ` + akspenVisibleChapter + `)
	   AND ($3 OR NOT ` + adultNovelPredicate + `)`
	rows, err := s.pool.Query(r.Context(),
		akspenNovelCardSelect+where+`
		 ORDER BY COALESCE(lc.published_at, p.published_at) DESC NULLS LAST
		 LIMIT 60`, akspenViewerArg(r), author.ID, adultOK)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer rows.Close()
	novels := []akspenNovelCard{}
	var totalReads, totalLikes, totalRatings int64
	var ratingSum float64
	for rows.Next() {
		card, err := scanAkspenNovelCard(rows)
		if err != nil {
			s.serverError(w, err)
			return
		}
		card.PublicationStatus, card.TakedownAt, card.TakedownReason = "", nil, ""
		totalReads += card.ReadsCount
		totalLikes += card.LikesCount
		totalRatings += card.RatingCount
		if card.RatingAvg != nil {
			ratingSum += *card.RatingAvg * float64(card.RatingCount)
		}
		novels = append(novels, card)
	}
	if err := rows.Err(); err != nil {
		s.serverError(w, err)
		return
	}
	var ratingAvg *float64
	if totalRatings > 0 {
		v := math.Round(ratingSum/float64(totalRatings)*100) / 100
		ratingAvg = &v
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"author": author,
		"stats": map[string]any{
			"novels_count":   len(novels),
			"reads_count":    totalReads,
			"likes_count":    totalLikes,
			"rating_avg":     ratingAvg,
			"rating_count":   totalRatings,
			"follower_count": author.FollowerCount,
		},
		"novels": novels,
	})
}

// --- Moderasi admin ---------------------------------------------------

// GET /admin/akspen-novels — daftar moderasi: semua karya yang
// pernah/akan diterbitkan (status published|unpublished|
// taken_down|all, default all yang punya baris publikasi),
// q judul/penulis, limit/offset. Izin content_moderation.
func (s *server) adminListAkspenNovels(w http.ResponseWriter, r *http.Request) {
	viewer, _ := userFromContext(r.Context())
	if !requireStaffAction(w, viewer, actionContentModeration) {
		return
	}
	q := r.URL.Query()
	status := strings.ToLower(strings.TrimSpace(q.Get("status")))
	if status == "" {
		status = "all"
	}
	if status != "all" && status != "published" &&
		status != "unpublished" && status != "taken_down" {
		writeError(w, http.StatusBadRequest, "invalid_status")
		return
	}
	search := strings.TrimSpace(q.Get("q"))
	if utf8.RuneCountInString(search) > 100 {
		writeError(w, http.StatusBadRequest, "invalid_q")
		return
	}
	search = strings.NewReplacer(`\`, `\\`, `%`, `\%`, `_`, `\_`).Replace(search)
	limit, offset := akspenPagination(r)
	where := ` WHERE p.novel_id IS NOT NULL AND n.deleted_at IS NULL
	   AND NOT n.is_dev_seed
	   AND ($2 = 'all' OR p.status = $2)
	   AND ($3 = '' OR n.title ILIKE '%' || $3 || '%'
	        OR u.display_name ILIKE '%' || $3 || '%'
	        OR COALESCE(u.username::text, '') ILIKE '%' || $3 || '%')`
	var total int64
	if err := s.pool.QueryRow(r.Context(),
		akspenCountQuery(`novels n
		   JOIN users u ON u.id = n.author_id
		   LEFT JOIN akspen_novel_publications p ON p.novel_id = n.id`, where),
		akspenViewerArg(r), status, search).Scan(&total); err != nil {
		s.serverError(w, err)
		return
	}
	rows, err := s.pool.Query(r.Context(),
		akspenNovelCardSelect+where+`
		 ORDER BY p.updated_at DESC LIMIT $4 OFFSET $5`,
		akspenViewerArg(r), status, search, limit, offset)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer rows.Close()
	novels := []akspenNovelCard{}
	for rows.Next() {
		card, err := scanAkspenNovelCard(rows)
		if err != nil {
			s.serverError(w, err)
			return
		}
		novels = append(novels, card)
	}
	if err := rows.Err(); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"novels": novels, "total": total,
		"limit": limit, "offset": offset,
	})
}

// POST /admin/akspen-novels/{slug}/takedown {reason?} — moderasi
// menurunkan novel dari katalog. Lengket: penulis tidak bisa
// publish/unpublish sampai admin restore. Karya & babnya tidak
// dihapus; penulis tetap bisa mengedit di Studio. Izin
// content_moderation, tercatat auditStaff di rute.
func (s *server) adminTakedownAkspenNovel(w http.ResponseWriter, r *http.Request) {
	viewer, _ := userFromContext(r.Context())
	if !requireStaffAction(w, viewer, actionContentModeration) {
		return
	}
	var body struct {
		Reason string `json:"reason"`
	}
	if !decodeStrict(w, r, &body, 4096, true) {
		return
	}
	body.Reason = strings.TrimSpace(body.Reason)
	if utf8.RuneCountInString(body.Reason) > 1000 {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}
	row, found, err := s.loadAkspenNovel(r, chi.URLParam(r, "slug"))
	if err != nil {
		s.serverError(w, err)
		return
	}
	if !found || row.Deleted || row.DevSeed {
		writeError(w, http.StatusNotFound, "novel_not_found")
		return
	}
	if _, err := s.pool.Exec(r.Context(), `
		INSERT INTO akspen_novel_publications
		  (novel_id, status, takedown_at, takedown_by, takedown_reason)
		VALUES ($1, 'taken_down', now(), $2, $3)
		ON CONFLICT (novel_id) DO UPDATE
		   SET status = 'taken_down', takedown_at = now(),
		       takedown_by = $2, takedown_reason = $3,
		       updated_at = now()`,
		row.ID, viewer.ID, body.Reason); err != nil {
		s.serverError(w, err)
		return
	}
	s.notify(r.Context(), row.AuthorID, viewer.ID,
		"akspen_novel_takedown", "system", "/novel/"+row.Slug,
		map[string]any{
			"novel_title": row.Title, "novel_slug": row.Slug,
			"reason": body.Reason,
		})
	s.writeAkspenPublicationState(w, r, row.ID)
}

// POST /admin/akspen-novels/{slug}/restore — memulihkan takedown
// ke unpublished (bukan langsung published: penulis yang
// memutuskan menerbitkan lagi). Idempoten bila tidak taken_down.
func (s *server) adminRestoreAkspenNovel(w http.ResponseWriter, r *http.Request) {
	viewer, _ := userFromContext(r.Context())
	if !requireStaffAction(w, viewer, actionContentModeration) {
		return
	}
	row, found, err := s.loadAkspenNovel(r, chi.URLParam(r, "slug"))
	if err != nil {
		s.serverError(w, err)
		return
	}
	if !found || row.Deleted || row.DevSeed {
		writeError(w, http.StatusNotFound, "novel_not_found")
		return
	}
	tag, err := s.pool.Exec(r.Context(), `
		UPDATE akspen_novel_publications
		   SET status = 'unpublished', unpublished_at = now(),
		       takedown_at = NULL, takedown_by = NULL,
		       takedown_reason = '', updated_at = now()
		 WHERE novel_id = $1 AND status = 'taken_down'`, row.ID)
	if err != nil {
		s.serverError(w, err)
		return
	}
	if tag.RowsAffected() > 0 {
		s.notify(r.Context(), row.AuthorID, viewer.ID,
			"akspen_novel_restored", "system", "/novel/"+row.Slug,
			map[string]any{
				"novel_title": row.Title, "novel_slug": row.Slug,
			})
	}
	s.writeAkspenPublicationState(w, r, row.ID)
}
