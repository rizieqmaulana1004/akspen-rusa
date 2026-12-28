package app

// Postingan/Komunitas (Maulana, 2026-12-17): postingan ala FB
// (gambar + teks saja) tampil di profil penulisnya dan di feed
// halaman Komunitas untuk berbagi rekomendasi novel. Lampiran
// novel opsional — novel 18+ boleh dilampirkan, tetapi feed
// menghormati adult gate pembaca: postingan berlampiran 18+
// disembunyikan dari pembaca yang belum mengaktifkan "Tampilkan
// cerita dewasa" (tamu = mati), kecuali penulis postingan sendiri
// dan staff. Like/komentar/laporan + moderasi konsol.
//
// Aturan yang dijaga server-side (frontend tidak dipercaya):
//   - staff ikut seperti member (posting/like/komentar/lapor)
//     sekaligus memoderasi (hapus/sembunyikan/resolve laporan).
//   - image_url wajib hasil upload sendiri (/uploads/posts/<acak>
//     yang benar-benar ada di disk); URL luar ditolak.
//   - novel lampiran wajib novel publik (tidak takedown/privat);
//     bila novelnya belakangan diturunkan, lampiran tampil null.
//   - anti-spam: maks 10 postingan/hari, burst 3/menit, body sama
//     lebih dari 3x/jam ditolak 429 post_rate_limited; komentar
//     burst/dupe serupa. Baris soft-deleted tetap dihitung supaya
//     hapus-lalu-posting-ulang tidak jadi celah.
//   - postingan penulis yang di-suspend/deleted disembunyikan dari
//     feed publik.

import (
	"context"
	"errors"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"
)

type postAuthor struct {
	ID             string              `json:"id"`
	DisplayName    string              `json:"display_name"`
	Username       *string             `json:"username"`
	AvatarURL      *string             `json:"avatar_url"`
	Classification string              `json:"classification"`
	Achievements   *achievementSummary `json:"achievements,omitempty"`
}

type postNovel struct {
	// ID is the public URL key (/novel/<id>); slug is display/
	// API-internal only since the slug redirect was removed.
	ID         string  `json:"id"`
	Slug       string  `json:"slug"`
	Title      string  `json:"title"`
	CoverURL   *string `json:"cover_url"`
	AuthorName string  `json:"author_name"`
	Genre      string  `json:"genre"`
	// LikeRating mirrors novels.like_rating (likes/reads*5);
	// null when the novel has no readers yet.
	LikeRating *float64 `json:"like_rating"`
}

type postJSON struct {
	ID     string     `json:"id"`
	Author postAuthor `json:"author"`
	Body   string     `json:"body"`
	// Kind: post | fansart | cosplay (000078). IsAdult: pembuat
	// menandai gambar 18+; ImageLocked true bila viewer tidak
	// berhak membuka (tamu/gate mati) — ImageURL lalu null di
	// payload, HasImage tetap true supaya UI render blur 18+.
	Kind         string     `json:"kind"`
	IsAdult      bool       `json:"is_adult"`
	HasImage     bool       `json:"has_image"`
	ImageLocked  bool       `json:"image_locked"`
	ImageURL     *string    `json:"image_url"`
	GiftCoins    int64      `json:"gift_coins"`
	Novel        *postNovel `json:"novel"`
	Status       string     `json:"status"`
	LikeCount    int64      `json:"like_count"`
	CommentCount int64      `json:"comment_count"`
	ShareCount   int64      `json:"share_count"`
	LikedByMe    bool       `json:"liked_by_me"`
	Mine         bool       `json:"mine"`
	CreatedAt    time.Time  `json:"created_at"`
}

type postCommentJSON struct {
	ID        string     `json:"id"`
	PostID    string     `json:"post_id"`
	Author    postAuthor `json:"author"`
	Body      string     `json:"body"`
	Mine      bool       `json:"mine"`
	CreatedAt time.Time  `json:"created_at"`
}

// postViewer is who is looking: guest (zero), signed-in reader, or
// staff. Adult gate + mine/liked_by_me derive from it.
type postViewer struct {
	id        string
	staff     bool
	showAdult bool
}

func viewerOf(r *http.Request) postViewer {
	u, ok := userFromContext(r.Context())
	if !ok {
		return postViewer{}
	}
	return postViewer{id: u.ID, staff: isAdmin(u), showAdult: u.ShowAdultContent}
}

// viewerArg is the nullable uuid argument for liked_by_me/mine.
func (v postViewer) arg() any {
	if v.id == "" {
		return nil
	}
	return v.id
}

// suspendedExpr (alias = users) is true while a suspension is in
// force: suspended_at set and the until either absent (indefinite)
// or still in the future.
func suspendedExpr(alias string) string {
	return `(` + alias + `.suspended_at IS NOT NULL AND (` +
		alias + `.suspended_until IS NULL OR ` +
		alias + `.suspended_until > now()))`
}

// creatorActivityExpr mirrors creatorActivitySQL (chat.go) for an
// aliased users join, for the author classification badge.
func creatorActivityExpr(alias string) string {
	return `(` + alias + `.account_type = 'creator' OR ` + alias + `.role = 'author'
		OR EXISTS (SELECT 1 FROM user_capabilities uc WHERE uc.user_id = ` + alias + `.id)
		OR EXISTS (SELECT 1 FROM novels nv
		            WHERE nv.author_id = ` + alias + `.id AND nv.deleted_at IS NULL))`
}

// postColumns is the shared projection. $1 is always the viewer id
// (uuid or NULL) for liked_by_me/mine; every caller passes it first.
// The novel attachment only materialises while the novel is public:
// a taken-down/private/deleted novel renders as null, never leaked.
const postColumns = `
	p.id::text, p.body, p.image_url, p.status, p.created_at,
	p.kind, p.is_adult,
	COALESCE((SELECT -SUM(cl.amount) FROM coin_ledger cl
	   WHERE cl.kind = 'gift_send' AND cl.ref_type = 'post'
	     AND cl.ref_id = p.id::text), 0),
	au.id::text, au.display_name, au.username::text, au.avatar_url,
	au.role, au.account_type, ` + `CREATOR_EXPR` + `,
	CASE WHEN n.id IS NOT NULL AND ` + publicNovelPredicate + ` THEN n.id::text END,
	CASE WHEN n.id IS NOT NULL AND ` + publicNovelPredicate + ` THEN n.slug END,
	CASE WHEN n.id IS NOT NULL AND ` + publicNovelPredicate + ` THEN n.title END,
	CASE WHEN n.id IS NOT NULL AND ` + publicNovelPredicate + ` THEN n.cover_url END,
	CASE WHEN n.id IS NOT NULL AND ` + publicNovelPredicate + ` THEN na.display_name END,
	CASE WHEN n.id IS NOT NULL AND ` + publicNovelPredicate + ` THEN n.genre END,
	CASE WHEN n.id IS NOT NULL AND ` + publicNovelPredicate + ` THEN n.base_likes + (SELECT COUNT(*) FROM novel_likes nl WHERE nl.novel_id = n.id) END,
	CASE WHEN n.id IS NOT NULL AND ` + publicNovelPredicate + ` THEN n.reads_count END,
	(SELECT COUNT(*) FROM post_likes pl WHERE pl.post_id = p.id),
	(SELECT COUNT(*) FROM post_comments pc
	   JOIN users cu ON cu.id = pc.author_id
	  WHERE pc.post_id = p.id AND pc.status = 'open'
	    AND cu.deleted_at IS NULL AND NOT ` + `SUSPENDED_CU` + `),
	EXISTS (SELECT 1 FROM post_likes pl
	         WHERE pl.post_id = p.id AND pl.user_id = $1::uuid),
	COALESCE(p.author_id = $1::uuid, false),
	p.share_count`

const postFrom = `
  FROM posts p
  JOIN users au ON au.id = p.author_id
  LEFT JOIN novels n ON n.id = p.novel_id
  LEFT JOIN users na ON na.id = n.author_id`

func postSelectSQL() string {
	cols := strings.Replace(postColumns, "CREATOR_EXPR",
		creatorActivityExpr("au"), 1)
	cols = strings.Replace(cols, "SUSPENDED_CU", suspendedExpr("cu"), 1)
	return `SELECT ` + cols + postFrom
}

type rowScanner interface{ Scan(dest ...any) error }

// scanPost: viewer decides the 18+ image gate. Entitled =
// staff (moderasi), the post author, or a signed-in viewer with
// the adult gate on. Everyone else gets image_url=null +
// image_locked=true, never the raw URL.
func scanPost(row rowScanner, v postViewer) (postJSON, error) {
	var p postJSON
	var role string
	var accountType *string
	var creator bool
	var novelID, slug, title, cover, authorName, genre *string
	var novelLikes, novelReads *int64
	err := row.Scan(&p.ID, &p.Body, &p.ImageURL, &p.Status, &p.CreatedAt,
		&p.Kind, &p.IsAdult, &p.GiftCoins,
		&p.Author.ID, &p.Author.DisplayName, &p.Author.Username,
		&p.Author.AvatarURL, &role, &accountType, &creator,
		&novelID, &slug, &title, &cover, &authorName, &genre,
		&novelLikes, &novelReads,
		&p.LikeCount, &p.CommentCount, &p.LikedByMe, &p.Mine,
		&p.ShareCount)
	if err != nil {
		return p, err
	}
	p.HasImage = p.ImageURL != nil
	if p.IsAdult && p.HasImage && !v.staff && !v.showAdult &&
		p.Author.ID != v.id {
		p.ImageURL = nil
		p.ImageLocked = true
	}
	p.Author.Classification = classifyUser(role, accountType, nil)
	if creator && p.Author.Classification == "reader" {
		p.Author.Classification = "creator"
	}
	if slug != nil && title != nil {
		p.Novel = &postNovel{Slug: *slug, Title: *title, CoverURL: cover}
		if novelID != nil {
			p.Novel.ID = *novelID
		}
		if authorName != nil {
			p.Novel.AuthorName = *authorName
		}
		if genre != nil {
			p.Novel.Genre = *genre
		}
		if novelLikes != nil && novelReads != nil {
			p.Novel.LikeRating = likeRating(*novelLikes, *novelReads)
		}
	}
	return p, nil
}

// adultGateExpr hides a post whose attached novel is 18+ from a
// viewer who has not opted in, except the post's own author and
// staff. Placeholders: viewer, showAdult, staff.
func adultGateExpr(viewerPh, showAdultPh, staffPh string) string {
	return `(p.novel_id IS NULL OR n.id IS NULL
		OR NOT ` + adultNovelPredicate + `
		OR ` + showAdultPh + ` OR ` + staffPh + `
		OR p.author_id = ` + viewerPh + `::uuid)`
}

// strictPostVisible is the public-feed rule: open, author alive and
// not suspended, adult gate honoured. Used by feed + every write
// action (like/comment/report can only touch a visible open post).
// notBlockedExpr: blokir user (chat_blocks) juga berlaku di
// Komunitas — post penulis yang diblokir/diblokir penulis tidak
// tampil, kecuali staff (moderasi) dan post sendiri.
func notBlockedExpr(viewerPh, staffPh string) string {
	return `(` + staffPh + ` OR ` + viewerPh + `::uuid IS NULL
		OR p.author_id = ` + viewerPh + `::uuid
		OR NOT EXISTS (SELECT 1 FROM chat_blocks cb
		    WHERE (cb.blocker_id = ` + viewerPh + `::uuid
		           AND cb.blocked_id = p.author_id)
		       OR (cb.blocker_id = p.author_id
		           AND cb.blocked_id = ` + viewerPh + `::uuid)))`
}

func strictPostVisible(viewerPh, showAdultPh, staffPh string) string {
	return `p.status = 'open' AND au.deleted_at IS NULL
		AND NOT ` + suspendedExpr("au") + `
		AND ` + adultGateExpr(viewerPh, showAdultPh, staffPh) + `
		AND ` + notBlockedExpr(viewerPh, staffPh)
}

// detailPostVisible widens strict for the single-post read: staff
// see everything (moderation inspect), the author still sees their
// own hidden post (so a hide is not a silent vanish for them), and
// a deleted post is staff-only.
func detailPostVisible(viewerPh, showAdultPh, staffPh string) string {
	return `(p.status = 'open' OR ` + staffPh + `
		OR (p.status = 'hidden' AND p.author_id = ` + viewerPh + `::uuid))
		AND (au.deleted_at IS NULL OR ` + staffPh + `)
		AND (NOT ` + suspendedExpr("au") + ` OR ` + staffPh + `
		     OR p.author_id = ` + viewerPh + `::uuid)
		AND ` + adultGateExpr(viewerPh, showAdultPh, staffPh) + `
		AND ` + notBlockedExpr(viewerPh, staffPh)
}

func parseLimitOffset(w http.ResponseWriter, r *http.Request, def, max int) (limit, offset int, ok bool) {
	limit = def
	q := r.URL.Query()
	if raw := q.Get("limit"); raw != "" {
		n, err := strconv.Atoi(raw)
		if err != nil || n < 1 {
			writeError(w, http.StatusBadRequest, "invalid_query")
			return 0, 0, false
		}
		limit = min(n, max)
	}
	if raw := q.Get("offset"); raw != "" {
		n, err := strconv.Atoi(raw)
		if err != nil || n < 0 || n > 100000 {
			writeError(w, http.StatusBadRequest, "invalid_query")
			return 0, 0, false
		}
		offset = n
	}
	return limit, offset, true
}

var postImageRe = regexp.MustCompile(`^/uploads/posts/[a-f0-9]{32}\.(jpg|png|webp)$`)

// validPostImageURL: only our own uploads, two shapes — a
// local path whose file actually exists on this server, or a
// media R2 URL recorded in the upload registry (an invented
// well-formed name or someone else's hotlink target is not
// an upload of yours either way).
func (s *server) validPostImageURL(ctx context.Context, imageURL string) bool {
	if validMediaImageURL(imageURL, "posts") {
		return s.uploadRegistryHasPath(ctx, imageURL)
	}
	if !postImageRe.MatchString(imageURL) {
		return false
	}
	name := strings.TrimPrefix(imageURL, "/uploads/posts/")
	info, err := os.Lstat(filepath.Join(s.uploadsSubdir("posts"), name))
	return err == nil && info.Mode().IsRegular()
}

// uploadPostImage: POST /posts/image (auth non-staff, 30/jam).
// Multipart field "image"; returns {image_url} to attach on create.
func (s *server) uploadPostImage(w http.ResponseWriter, r *http.Request) {
	path, ok := s.saveImageUpload(w, r, "image", "posts")
	if !ok {
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"image_url": path})
}

// servePostImage: GET /uploads/posts/{name}. Gambar post biasa
// publik immutable; gambar yang dirujuk post 18+ hanya dilayani
// ke staff, penulis post, atau user login dengan gate dewasa
// menyala — URL asli yang bocor pun tidak bisa dibuka tamu/gate
// mati. Cache immutable hanya untuk yang publik: respons 18+
// private/no-store supaya tidak nyangkut di cache bersama.
func (s *server) servePostImage(w http.ResponseWriter, r *http.Request) {
	name := chi.URLParam(r, "name")
	if postImageRe.MatchString("/uploads/posts/"+name) && s.pool != nil {
		var adultAuthor string
		err := s.pool.QueryRow(r.Context(), `
			SELECT author_id::text FROM posts
			 WHERE image_url = $1 AND is_adult
			 ORDER BY created_at DESC LIMIT 1`,
			"/uploads/posts/"+name).Scan(&adultAuthor)
		if err == nil {
			v := viewerOf(r)
			if !v.staff && !v.showAdult && v.id != adultAuthor {
				writeError(w, http.StatusForbidden, "adult_content_locked")
				return
			}
			s.serveUploadedImageCache(w, r, "posts", "private, no-store")
			return
		}
	}
	s.serveUploadedImage(w, r, "posts")
}

// createPost: POST /posts {body, image_url?, novel_slug?,
// kind?: post|fansart|cosplay, is_adult?: bool}. Fansart/cosplay
// wajib gambar + lampiran novel asal (juga CHECK di DB 000078).
func (s *server) createPost(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	var body struct {
		Body      string `json:"body"`
		ImageURL  string `json:"image_url"`
		NovelSlug string `json:"novel_slug"`
		Kind      string `json:"kind"`
		IsAdult   bool   `json:"is_adult"`
	}
	if !decodeStrict(w, r, &body, 16384, false) {
		return
	}
	text := strings.TrimSpace(body.Body)
	kind := strings.ToLower(strings.TrimSpace(body.Kind))
	if kind == "" {
		kind = "post"
	}
	if kind != "post" && kind != "fansart" && kind != "cosplay" {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}
	if utf8.RuneCountInString(text) > 2000 {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}
	linkHost, suspicious := validateCommunityLinks(text)
	if suspicious != "" {
		s.flagCommunitySpam(r.Context(), u.ID, "suspicious_link",
			map[string]any{"host": linkHost, "reason": suspicious})
		writeError(w, http.StatusBadRequest, "suspicious_link")
		return
	}
	var imageURL any
	if strings.TrimSpace(body.ImageURL) != "" {
		if !s.validPostImageURL(r.Context(), strings.TrimSpace(body.ImageURL)) {
			writeError(w, http.StatusBadRequest, "invalid_image_url")
			return
		}
		imageURL = strings.TrimSpace(body.ImageURL)
	}
	if text == "" && imageURL == nil {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}
	if kind != "post" && imageURL == nil {
		writeError(w, http.StatusBadRequest, "fanwork_image_required")
		return
	}
	var novelID any
	if slug := strings.TrimSpace(body.NovelSlug); slug != "" {
		var id string
		// Only a public novel may be attached (not private,
		// taken down, or an unaccepted fanfic). 18+ is allowed:
		// the feed's adult gate decides who sees the post.
		err := s.pool.QueryRow(r.Context(),
			`SELECT n.id::text FROM novels n
			  WHERE n.slug = $1 AND `+publicNovelPredicate, slug).Scan(&id)
		if errors.Is(err, pgx.ErrNoRows) {
			writeError(w, http.StatusNotFound, "novel_not_found")
			return
		}
		if err != nil {
			s.serverError(w, err)
			return
		}
		novelID = id
	}
	if kind != "post" && novelID == nil {
		writeError(w, http.StatusBadRequest, "fanwork_novel_required")
		return
	}

	ctx := r.Context()
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer func() { _ = tx.Rollback(ctx) }()
	// Serialise one author's creates so the anti-spam counts and
	// the insert cannot race past a cap in parallel requests.
	if _, err := tx.Exec(ctx,
		`SELECT pg_advisory_xact_lock(hashtext($1))`, "post:"+u.ID); err != nil {
		s.serverError(w, err)
		return
	}
	var day, burst, dupes, linkRepeats int
	if err := tx.QueryRow(ctx, `
		SELECT COUNT(*) FILTER (WHERE created_at > now() - interval '24 hours'),
		       COUNT(*) FILTER (WHERE created_at > now() - interval '1 minute'),
		       COUNT(*) FILTER (WHERE body = $2 AND $2 <> ''
		                          AND created_at > now() - interval '1 hour'),
		       COUNT(*) FILTER (WHERE $3 <> '' AND body ILIKE '%' || $3 || '%'
		                          AND created_at > now() - interval '1 hour')
		  FROM posts WHERE author_id = $1`, u.ID, text, linkHost).
		Scan(&day, &burst, &dupes, &linkRepeats); err != nil {
		s.serverError(w, err)
		return
	}
	// Akun baru (<24 jam) dibatasi lebih ketat: 3/hari, 1/menit.
	dayCap, burstCap := 10, 3
	if s.accountIsNew(ctx, u.ID) {
		dayCap, burstCap = 3, 1
	}
	if day >= dayCap || burst >= burstCap || dupes >= 3 || linkRepeats >= 3 {
		s.flagCommunitySpam(ctx, u.ID, "post_rate_limited",
			map[string]any{"day": day, "burst": burst,
				"dupes": dupes, "link_repeats": linkRepeats,
				"link_host": linkHost})
		writeError(w, http.StatusTooManyRequests, "post_rate_limited")
		return
	}
	var postID string
	if err := tx.QueryRow(ctx, `
		INSERT INTO posts (author_id, body, image_url, novel_id, kind, is_adult)
		VALUES ($1, $2, $3, $4, $5, $6) RETURNING id::text`,
		u.ID, text, imageURL, novelID, kind, body.IsAdult && imageURL != nil).Scan(&postID); err != nil {
		s.serverError(w, err)
		return
	}
	if err := tx.Commit(ctx); err != nil {
		s.serverError(w, err)
		return
	}
	post, err := s.loadPost(ctx, postViewer{id: u.ID, showAdult: u.ShowAdultContent}, postID)
	if err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"post": post})
}

// loadPost fetches one post with the detail visibility rule.
func (s *server) loadPost(ctx context.Context, v postViewer, id string) (postJSON, error) {
	return scanPost(s.pool.QueryRow(ctx,
		postSelectSQL()+` WHERE p.id = $2 AND `+
			detailPostVisible("$1", "$3", "$4"),
		v.arg(), id, v.showAdult, v.staff), v)
}

// listPosts: GET /posts?limit&offset&author_id=&q=&novel_id=&kind=
// — public feed; novel_id+kind=fanwork feeds the novel-detail
// Fansart section (fansart+cosplay of one novel).
// (guests read; adult gate treats guests as opted out).
func (s *server) listPosts(w http.ResponseWriter, r *http.Request) {
	limit, offset, ok := parseLimitOffset(w, r, 20, 50)
	if !ok {
		return
	}
	q := strings.TrimSpace(r.URL.Query().Get("q"))
	if utf8.RuneCountInString(q) > 100 {
		writeError(w, http.StatusBadRequest, "invalid_query")
		return
	}
	var authorID any
	if raw := strings.TrimSpace(r.URL.Query().Get("author_id")); raw != "" {
		if !uuidRe.MatchString(raw) {
			writeError(w, http.StatusBadRequest, "invalid_query")
			return
		}
		authorID = raw
	}
	var novelID any
	if raw := strings.TrimSpace(r.URL.Query().Get("novel_id")); raw != "" {
		if !uuidRe.MatchString(raw) {
			writeError(w, http.StatusBadRequest, "invalid_query")
			return
		}
		novelID = raw
	}
	seed := strings.TrimSpace(r.URL.Query().Get("seed"))
	if len(seed) > 64 {
		writeError(w, http.StatusBadRequest, "invalid_query")
		return
	}
	kind := strings.ToLower(strings.TrimSpace(r.URL.Query().Get("kind")))
	if kind != "" && kind != "post" && kind != "fansart" &&
		kind != "cosplay" && kind != "fanwork" {
		writeError(w, http.StatusBadRequest, "invalid_query")
		return
	}
	v := viewerOf(r)
	where := strictPostVisible("$1", "$2", "$3") + `
		AND ($4::uuid IS NULL OR p.author_id = $4::uuid)
		AND ($5 = '%%' OR p.body ILIKE $5 OR au.display_name ILIKE $5
		     OR (n.title ILIKE $5 AND ` + publicNovelPredicate + `))
		AND ($6::uuid IS NULL OR p.novel_id = $6::uuid)
		AND ($7 = '' OR p.kind = $7
		     OR ($7 = 'fanwork' AND p.kind IN ('fansart', 'cosplay')))
		AND $8::text IS NOT NULL`
	args := []any{v.arg(), v.showAdult, v.staff, authorID, chatLikePattern(q),
		novelID, kind, seed}

	var total int64
	if err := s.pool.QueryRow(r.Context(),
		`SELECT COUNT(*) `+postFrom+` WHERE `+where, args...).Scan(&total); err != nil {
		s.serverError(w, err)
		return
	}
	// Algoritma feed (Rizieq 2026-12-20): feed umum berbobot
	// kesegaran + interaksi + jitter ber-seed per refresh, jadi
	// urutan tidak basi sama persis tiap muat ulang, post baru
	// naik, yang ramai tetap bertahan sebentar. Seed sama dalam
	// satu sesi muat = pagination stabil. Profil/pencarian/
	// section fansart tetap kronologis deterministik.
	orderBy := `p.created_at DESC, p.id DESC`
	if authorID == nil && novelID == nil && q == "" && seed != "" {
		orderBy = `(
			(5 + ln(1
				+ 3 * (SELECT COUNT(*) FROM post_likes pl2 WHERE pl2.post_id = p.id)
				+ 5 * (SELECT COUNT(*) FROM post_comments pc2
				        WHERE pc2.post_id = p.id AND pc2.status = 'open')
				+ 4 * p.share_count))
			* exp(-EXTRACT(EPOCH FROM (now() - p.created_at)) / 3600 / 72)
			+ 2.5 * (abs(hashtext($8::text || p.id::text)) % 1000) / 1000.0
		) DESC, p.created_at DESC, p.id DESC`
	}
	rows, err := s.pool.Query(r.Context(),
		postSelectSQL()+` WHERE `+where+`
		 ORDER BY `+orderBy+` LIMIT $9 OFFSET $10`,
		append(args, limit, offset)...)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer rows.Close()
	posts := []postJSON{}
	for rows.Next() {
		post, err := scanPost(rows, v)
		if err != nil {
			s.serverError(w, err)
			return
		}
		posts = append(posts, post)
	}
	if err := rows.Err(); err != nil {
		s.serverError(w, err)
		return
	}
	{
		ids := []string{}
		for _, post := range posts {
			ids = append(ids, post.Author.ID)
		}
		sums := s.achievementSummariesFor(r.Context(), ids)
		for i := range posts {
			if sum, ok := sums[posts[i].Author.ID]; ok {
				posts[i].Author.Achievements = &sum
			}
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"posts": posts, "total": total,
		"has_more": int64(offset+len(posts)) < total,
	})
}

// getPost: GET /posts/{id}
func (s *server) getPost(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")
	if !uuidRe.MatchString(id) {
		writeError(w, http.StatusNotFound, "post_not_found")
		return
	}
	post, err := s.loadPost(r.Context(), viewerOf(r), id)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "post_not_found")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"post": post})
}

// deletePost: DELETE /posts/{id} — owner, or staff moderation
// (content_moderation permission, audited). Soft delete.
func (s *server) deletePost(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	id := chi.URLParam(r, "id")
	if !uuidRe.MatchString(id) {
		writeError(w, http.StatusNotFound, "post_not_found")
		return
	}
	ctx := r.Context()
	var authorID, authorRole, status string
	err := s.pool.QueryRow(ctx, `
		SELECT p.author_id::text, au.role, p.status
		  FROM posts p JOIN users au ON au.id = p.author_id
		 WHERE p.id = $1`, id).Scan(&authorID, &authorRole, &status)
	if errors.Is(err, pgx.ErrNoRows) || status == "deleted" {
		writeError(w, http.StatusNotFound, "post_not_found")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	if authorID == u.ID {
		if _, err := s.pool.Exec(ctx, `
			UPDATE posts SET status = 'deleted', updated_at = now()
			 WHERE id = $1 AND status <> 'deleted'`, id); err != nil {
			s.serverError(w, err)
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{"ok": true})
		return
	}
	if !isAdmin(u) {
		writeError(w, http.StatusForbidden, "forbidden")
		return
	}
	if !requireStaffAction(w, u, actionContentModeration) {
		return
	}
	if !employeeMayTargetAccount(u.Role, authorRole) {
		writeError(w, http.StatusForbidden, "forbidden")
		return
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer func() { _ = tx.Rollback(ctx) }()
	if _, err := tx.Exec(ctx, `
		UPDATE posts SET status = 'deleted', updated_at = now()
		 WHERE id = $1 AND status <> 'deleted'`, id); err != nil {
		s.serverError(w, err)
		return
	}
	if err := auditAdminTx(ctx, tx, u.ID, "moderation.post_delete",
		"post", id, map[string]any{"author_id": authorID}); err != nil {
		s.serverError(w, err)
		return
	}
	if err := tx.Commit(ctx); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

// visibleOpenPostAuthor resolves a post the viewer may act on
// (strict rule) and returns its author id; "" after writing 404.
func (s *server) visibleOpenPostAuthor(w http.ResponseWriter, r *http.Request, v postViewer, id string) string {
	if !uuidRe.MatchString(id) {
		writeError(w, http.StatusNotFound, "post_not_found")
		return ""
	}
	var authorID string
	err := s.pool.QueryRow(r.Context(),
		`SELECT p.author_id::text `+postFrom+`
		  WHERE p.id = $4 AND `+strictPostVisible("$1", "$2", "$3"),
		v.arg(), v.showAdult, v.staff, id).Scan(&authorID)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "post_not_found")
		return ""
	}
	if err != nil {
		s.serverError(w, err)
		return ""
	}
	return authorID
}

// notifyPostAuthor bells the post author about a like/comment,
// throttled like chat (one bell per actor+post+kind per hour, so
// like-toggle or comment bursts cannot flood the bell, while
// distinct people still each notify once). Never self.
func (s *server) notifyPostAuthor(ctx context.Context, authorID string, actor user, kind, postID string) {
	if authorID == "" || authorID == actor.ID {
		return
	}
	href := "/komunitas?post=" + postID
	var recent int
	_ = s.pool.QueryRow(ctx, `
		SELECT COUNT(*) FROM notifications
		 WHERE user_id = $1 AND actor_id = $2 AND kind = $3
		   AND href = $4 AND created_at > now() - interval '1 hour'`,
		authorID, actor.ID, kind, href).Scan(&recent)
	if recent > 0 {
		return
	}
	s.notify(ctx, authorID, actor.ID, kind, "community", href,
		map[string]any{"actor_name": actor.DisplayName, "post_id": postID})
}

// togglePostLike: POST /posts/{id}/like -> {liked, like_count}
func (s *server) togglePostLike(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	id := chi.URLParam(r, "id")
	v := postViewer{id: u.ID, showAdult: u.ShowAdultContent}
	authorID := s.visibleOpenPostAuthor(w, r, v, id)
	if authorID == "" {
		return
	}
	ctx := r.Context()
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer func() { _ = tx.Rollback(ctx) }()
	// Lock the post row so two parallel toggles serialise instead
	// of both inserting/deleting past each other.
	var status string
	if err := tx.QueryRow(ctx,
		`SELECT status FROM posts WHERE id = $1 FOR UPDATE`, id).
		Scan(&status); err != nil {
		s.serverError(w, err)
		return
	}
	if status != "open" {
		writeError(w, http.StatusNotFound, "post_not_found")
		return
	}
	tag, err := tx.Exec(ctx,
		`DELETE FROM post_likes WHERE post_id = $1 AND user_id = $2`,
		id, u.ID)
	if err != nil {
		s.serverError(w, err)
		return
	}
	liked := false
	if tag.RowsAffected() == 0 {
		if _, err := tx.Exec(ctx,
			`INSERT INTO post_likes (post_id, user_id) VALUES ($1, $2)`,
			id, u.ID); err != nil {
			s.serverError(w, err)
			return
		}
		liked = true
	}
	var count int64
	if err := tx.QueryRow(ctx,
		`SELECT COUNT(*) FROM post_likes WHERE post_id = $1`, id).
		Scan(&count); err != nil {
		s.serverError(w, err)
		return
	}
	if err := tx.Commit(ctx); err != nil {
		s.serverError(w, err)
		return
	}
	if liked {
		s.notifyPostAuthor(ctx, authorID, u, "post_like", id)
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"liked": liked, "like_count": count,
	})
}

const postCommentColumns = `
	pc.id::text, pc.post_id::text, pc.body, pc.created_at,
	cu.id::text, cu.display_name, cu.username::text, cu.avatar_url,
	cu.role, cu.account_type, ` + `CREATOR_EXPR` + `,
	COALESCE(pc.author_id = $1::uuid, false)`

func scanPostComment(row rowScanner) (postCommentJSON, error) {
	var c postCommentJSON
	var role string
	var accountType *string
	var creator bool
	err := row.Scan(&c.ID, &c.PostID, &c.Body, &c.CreatedAt,
		&c.Author.ID, &c.Author.DisplayName, &c.Author.Username,
		&c.Author.AvatarURL, &role, &accountType, &creator, &c.Mine)
	if err != nil {
		return c, err
	}
	c.Author.Classification = classifyUser(role, accountType, nil)
	if creator && c.Author.Classification == "reader" {
		c.Author.Classification = "creator"
	}
	return c, nil
}

// listPostComments: GET /posts/{id}/comments?limit&offset
// Chronological (oldest first), like a FB thread.
func (s *server) listPostComments(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")
	limit, offset, ok := parseLimitOffset(w, r, 20, 50)
	if !ok {
		return
	}
	v := viewerOf(r)
	if !uuidRe.MatchString(id) {
		writeError(w, http.StatusNotFound, "post_not_found")
		return
	}
	// The thread follows the post's detail visibility.
	var exists bool
	err := s.pool.QueryRow(r.Context(),
		`SELECT EXISTS (SELECT 1 `+postFrom+`
		  WHERE p.id = $4 AND `+detailPostVisible("$1", "$2", "$3")+`)`,
		v.arg(), v.showAdult, v.staff, id).Scan(&exists)
	if err != nil {
		s.serverError(w, err)
		return
	}
	if !exists {
		writeError(w, http.StatusNotFound, "post_not_found")
		return
	}
	where := `pc.post_id = $2 AND pc.status = 'open'
		AND (cu.deleted_at IS NULL OR $3)
		AND (NOT ` + suspendedExpr("cu") + ` OR $3
		     OR pc.author_id = $1::uuid)`
	args := []any{v.arg(), id, v.staff}
	var total int64
	if err := s.pool.QueryRow(r.Context(), `
		SELECT COUNT(*) FROM post_comments pc
		  JOIN users cu ON cu.id = pc.author_id
		 WHERE `+where, args...).Scan(&total); err != nil {
		s.serverError(w, err)
		return
	}
	cols := strings.Replace(postCommentColumns, "CREATOR_EXPR",
		creatorActivityExpr("cu"), 1)
	rows, err := s.pool.Query(r.Context(), `
		SELECT `+cols+`
		  FROM post_comments pc
		  JOIN users cu ON cu.id = pc.author_id
		 WHERE `+where+`
		 ORDER BY pc.created_at ASC, pc.id ASC LIMIT $4 OFFSET $5`,
		append(args, limit, offset)...)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer rows.Close()
	comments := []postCommentJSON{}
	for rows.Next() {
		comment, err := scanPostComment(rows)
		if err != nil {
			s.serverError(w, err)
			return
		}
		comments = append(comments, comment)
	}
	if err := rows.Err(); err != nil {
		s.serverError(w, err)
		return
	}
	{
		ids := []string{}
		for _, c := range comments {
			ids = append(ids, c.Author.ID)
		}
		sums := s.achievementSummariesFor(r.Context(), ids)
		for i := range comments {
			if sum, ok := sums[comments[i].Author.ID]; ok {
				comments[i].Author.Achievements = &sum
			}
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"comments": comments, "total": total,
		"has_more": int64(offset+len(comments)) < total,
	})
}

// sharePost: POST /posts/{id}/share -> {share_count}. Counts a
// real share press (copy link) server-side so the number beside
// the share icon is honest. Guests may share (the feed is
// public); staff share like any member.
// Only a visible open post can be counted.
func (s *server) sharePost(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")
	v := viewerOf(r)
	if s.visibleOpenPostAuthor(w, r, v, id) == "" {
		return
	}
	var count int64
	err := s.pool.QueryRow(r.Context(),
		`UPDATE posts SET share_count = share_count + 1
		  WHERE id = $1 AND status = 'open'
		  RETURNING share_count`, id).Scan(&count)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "post_not_found")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"share_count": count})
}

// createPostComment: POST /posts/{id}/comments {body}
func (s *server) createPostComment(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	id := chi.URLParam(r, "id")
	v := postViewer{id: u.ID, showAdult: u.ShowAdultContent}
	authorID := s.visibleOpenPostAuthor(w, r, v, id)
	if authorID == "" {
		return
	}
	var body struct {
		Body string `json:"body"`
	}
	if !decodeStrict(w, r, &body, 8192, false) {
		return
	}
	text := strings.TrimSpace(body.Body)
	if n := utf8.RuneCountInString(text); n < 1 || n > 1000 {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}
	linkHost, suspicious := validateCommunityLinks(text)
	if suspicious != "" {
		s.flagCommunitySpam(r.Context(), u.ID, "suspicious_link",
			map[string]any{"host": linkHost, "reason": suspicious})
		writeError(w, http.StatusBadRequest, "suspicious_link")
		return
	}
	ctx := r.Context()
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer func() { _ = tx.Rollback(ctx) }()
	if _, err := tx.Exec(ctx,
		`SELECT pg_advisory_xact_lock(hashtext($1))`, "post-comment:"+u.ID); err != nil {
		s.serverError(w, err)
		return
	}
	var burst, dupes, day, linkRepeats int
	if err := tx.QueryRow(ctx, `
		SELECT COUNT(*) FILTER (WHERE created_at > now() - interval '1 minute'),
		       COUNT(*) FILTER (WHERE body = $2
		                          AND created_at > now() - interval '5 minutes'),
		       COUNT(*) FILTER (WHERE created_at > now() - interval '24 hours'),
		       COUNT(*) FILTER (WHERE $3 <> '' AND body ILIKE '%' || $3 || '%'
		                          AND created_at > now() - interval '1 hour')
		  FROM post_comments WHERE author_id = $1`, u.ID, text, linkHost).
		Scan(&burst, &dupes, &day, &linkRepeats); err != nil {
		s.serverError(w, err)
		return
	}
	burstCap, dayCap := 10, 100
	if s.accountIsNew(ctx, u.ID) {
		burstCap, dayCap = 3, 30
	}
	if burst >= burstCap || dupes >= 3 || day >= dayCap || linkRepeats >= 3 {
		s.flagCommunitySpam(ctx, u.ID, "comment_rate_limited",
			map[string]any{"day": day, "burst": burst,
				"dupes": dupes, "link_repeats": linkRepeats,
				"link_host": linkHost})
		writeError(w, http.StatusTooManyRequests, "comment_rate_limited")
		return
	}
	var comment postCommentJSON
	if err := tx.QueryRow(ctx, `
		INSERT INTO post_comments (post_id, author_id, body)
		VALUES ($1, $2, $3)
		RETURNING id::text, post_id::text, body, created_at`,
		id, u.ID, text).
		Scan(&comment.ID, &comment.PostID, &comment.Body, &comment.CreatedAt); err != nil {
		s.serverError(w, err)
		return
	}
	if err := tx.Commit(ctx); err != nil {
		s.serverError(w, err)
		return
	}
	comment.Mine = true
	if peer := s.chatPeerOf(ctx, u.ID); peer != nil {
		comment.Author = postAuthor{
			ID: peer.ID, DisplayName: peer.DisplayName,
			Username: peer.Username, AvatarURL: peer.AvatarURL,
			Classification: peer.Classification,
		}
	} else {
		comment.Author = postAuthor{ID: u.ID, DisplayName: u.DisplayName}
	}
	s.notifyPostAuthor(ctx, authorID, u, "post_comment", id)
	writeJSON(w, http.StatusCreated, map[string]any{"comment": comment})
}

// deletePostComment: DELETE /posts/{id}/comments/{commentId} —
// comment owner, post owner, or staff moderation (audited).
func (s *server) deletePostComment(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	postID := chi.URLParam(r, "id")
	commentID := chi.URLParam(r, "commentId")
	if !uuidRe.MatchString(postID) || !uuidRe.MatchString(commentID) {
		writeError(w, http.StatusNotFound, "comment_not_found")
		return
	}
	ctx := r.Context()
	var commentAuthor, commentAuthorRole, postAuthor, status string
	err := s.pool.QueryRow(ctx, `
		SELECT pc.author_id::text, cu.role, p.author_id::text, pc.status
		  FROM post_comments pc
		  JOIN posts p ON p.id = pc.post_id
		  JOIN users cu ON cu.id = pc.author_id
		 WHERE pc.id = $1 AND pc.post_id = $2`, commentID, postID).
		Scan(&commentAuthor, &commentAuthorRole, &postAuthor, &status)
	if errors.Is(err, pgx.ErrNoRows) || status == "deleted" {
		writeError(w, http.StatusNotFound, "comment_not_found")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	staffAction := false
	switch {
	case u.ID == commentAuthor || u.ID == postAuthor:
		// Own thread housekeeping.
	case isAdmin(u):
		if !requireStaffAction(w, u, actionContentModeration) {
			return
		}
		if !employeeMayTargetAccount(u.Role, commentAuthorRole) {
			writeError(w, http.StatusForbidden, "forbidden")
			return
		}
		staffAction = true
	default:
		writeError(w, http.StatusForbidden, "forbidden")
		return
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer func() { _ = tx.Rollback(ctx) }()
	if _, err := tx.Exec(ctx, `
		UPDATE post_comments SET status = 'deleted'
		 WHERE id = $1 AND status <> 'deleted'`, commentID); err != nil {
		s.serverError(w, err)
		return
	}
	if staffAction {
		if err := auditAdminTx(ctx, tx, u.ID, "moderation.post_comment_delete",
			"post_comment", commentID,
			map[string]any{"post_id": postID, "author_id": commentAuthor}); err != nil {
			s.serverError(w, err)
			return
		}
	}
	if err := tx.Commit(ctx); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

// reportPost: POST /posts/{id}/report {reason, comment_id?}
func (s *server) reportPost(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	id := chi.URLParam(r, "id")
	v := postViewer{id: u.ID, showAdult: u.ShowAdultContent}
	authorID := s.visibleOpenPostAuthor(w, r, v, id)
	if authorID == "" {
		return
	}
	var body struct {
		Reason    string `json:"reason"`
		CommentID string `json:"comment_id"`
	}
	if !decodeStrict(w, r, &body, 4096, false) {
		return
	}
	reason := strings.TrimSpace(body.Reason)
	if !validModerationReason(reason) {
		writeError(w, http.StatusBadRequest, "invalid_report")
		return
	}
	var commentID any
	if strings.TrimSpace(body.CommentID) != "" {
		cid := strings.TrimSpace(body.CommentID)
		if !uuidRe.MatchString(cid) {
			writeError(w, http.StatusBadRequest, "invalid_report")
			return
		}
		var commentAuthor string
		err := s.pool.QueryRow(r.Context(), `
			SELECT author_id::text FROM post_comments
			 WHERE id = $1 AND post_id = $2 AND status = 'open'`,
			cid, id).Scan(&commentAuthor)
		if errors.Is(err, pgx.ErrNoRows) {
			writeError(w, http.StatusNotFound, "comment_not_found")
			return
		}
		if err != nil {
			s.serverError(w, err)
			return
		}
		if commentAuthor == u.ID {
			writeError(w, http.StatusBadRequest, "cannot_report_own_content")
			return
		}
		commentID = cid
	} else if authorID == u.ID {
		writeError(w, http.StatusBadRequest, "cannot_report_own_content")
		return
	}
	var reportID string
	err := s.pool.QueryRow(r.Context(), `
		INSERT INTO post_reports (reporter_id, post_id, comment_id, reason)
		VALUES ($1, $2, $3, $4) RETURNING id::text`,
		u.ID, id, commentID, reason).Scan(&reportID)
	if isUniqueViolation(err) {
		writeError(w, http.StatusConflict, "report_already_open")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"report_id": reportID})
}

// --- Staff console: post moderation + report queue ----------------

type postReportJSON struct {
	ID            string      `json:"id"`
	Reporter      postAuthor  `json:"reporter"`
	PostID        string      `json:"post_id"`
	PostBody      string      `json:"post_body"`
	PostKind      string      `json:"post_kind"`
	PostIsAdult   bool        `json:"post_is_adult"`
	PostImageURL  *string     `json:"post_image_url"`
	PostStatus    string      `json:"post_status"`
	PostAuthor    postAuthor  `json:"post_author"`
	CommentID     *string     `json:"comment_id"`
	CommentBody   *string     `json:"comment_body"`
	CommentAuthor *postAuthor `json:"comment_author"`
	Reason        string      `json:"reason"`
	Status        string      `json:"status"`
	CreatedAt     time.Time   `json:"created_at"`
	ResolvedAt    *time.Time  `json:"resolved_at"`
	ResolvedBy    *string     `json:"resolved_by"`
}

// adminListPostReports: GET /admin/posts/reports?status=&limit&offset
func (s *server) adminListPostReports(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if !requireStaffAction(w, u, actionReportsRead) {
		return
	}
	status := strings.ToLower(strings.TrimSpace(r.URL.Query().Get("status")))
	if status == "" {
		status = "open"
	}
	if status != "open" && status != "actioned" &&
		status != "dismissed" && status != "all" {
		writeError(w, http.StatusBadRequest, "invalid_query")
		return
	}
	limit, offset, ok := parseLimitOffset(w, r, 100, 200)
	if !ok {
		return
	}
	where := `($1 = 'all' OR r.status = $1)`
	var total int64
	if err := s.pool.QueryRow(r.Context(),
		`SELECT COUNT(*) FROM post_reports r WHERE `+where, status).
		Scan(&total); err != nil {
		s.serverError(w, err)
		return
	}
	rows, err := s.pool.Query(r.Context(), `
		SELECT r.id::text, r.reason, r.status, r.created_at,
		       r.resolved_at, r.resolved_by::text,
		       ru.id::text, ru.display_name, ru.username::text, ru.avatar_url,
		       p.id::text, p.body, p.kind, p.is_adult, p.image_url, p.status,
		       au.id::text, au.display_name, au.username::text, au.avatar_url,
		       pc.id::text, pc.body,
		       cu.id::text, cu.display_name, cu.username::text, cu.avatar_url
		  FROM post_reports r
		  JOIN users ru ON ru.id = r.reporter_id
		  JOIN posts p ON p.id = r.post_id
		  JOIN users au ON au.id = p.author_id
		  LEFT JOIN post_comments pc ON pc.id = r.comment_id
		  LEFT JOIN users cu ON cu.id = pc.author_id
		 WHERE `+where+`
		 ORDER BY (r.status = 'open') DESC, r.created_at DESC, r.id DESC
		 LIMIT $2 OFFSET $3`, status, limit, offset)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer rows.Close()
	reports := []postReportJSON{}
	for rows.Next() {
		var rep postReportJSON
		var cuID, cuName, cuUsername, cuAvatar *string
		if err := rows.Scan(&rep.ID, &rep.Reason, &rep.Status,
			&rep.CreatedAt, &rep.ResolvedAt, &rep.ResolvedBy,
			&rep.Reporter.ID, &rep.Reporter.DisplayName,
			&rep.Reporter.Username, &rep.Reporter.AvatarURL,
			&rep.PostID, &rep.PostBody, &rep.PostKind, &rep.PostIsAdult,
			&rep.PostImageURL, &rep.PostStatus,
			&rep.PostAuthor.ID, &rep.PostAuthor.DisplayName,
			&rep.PostAuthor.Username, &rep.PostAuthor.AvatarURL,
			&rep.CommentID, &rep.CommentBody,
			&cuID, &cuName, &cuUsername, &cuAvatar); err != nil {
			s.serverError(w, err)
			return
		}
		if cuID != nil && cuName != nil {
			rep.CommentAuthor = &postAuthor{
				ID: *cuID, DisplayName: *cuName,
				Username: cuUsername, AvatarURL: cuAvatar,
			}
		}
		reports = append(reports, rep)
	}
	if err := rows.Err(); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"reports": reports, "total": total,
		"has_more": int64(offset+len(reports)) < total,
	})
}

// adminResolvePostReport: POST /admin/posts/reports/{id}/resolve
// {status: actioned|dismissed, action?: hide_post|delete_post|
// hide_comment|none, reason?}. The action, sibling-report closure
// and audit row commit in one transaction.
func (s *server) adminResolvePostReport(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if !requireStaffAction(w, u, actionReportsResolve) {
		return
	}
	id := chi.URLParam(r, "id")
	if !uuidRe.MatchString(id) {
		writeError(w, http.StatusNotFound, "report_not_found")
		return
	}
	var body struct {
		Status string `json:"status"`
		Action string `json:"action"`
		Reason string `json:"reason"`
	}
	if !decodeStrict(w, r, &body, 4096, false) {
		return
	}
	body.Status = strings.ToLower(strings.TrimSpace(body.Status))
	body.Action = strings.ToLower(strings.TrimSpace(body.Action))
	body.Reason = strings.TrimSpace(body.Reason)
	if body.Action == "" {
		body.Action = "none"
	}
	if (body.Status != "actioned" && body.Status != "dismissed") ||
		(body.Action != "none" && body.Action != "hide_post" &&
			body.Action != "delete_post" && body.Action != "hide_comment") ||
		(body.Status == "dismissed" && body.Action != "none") ||
		(body.Reason != "" && !validModerationReason(body.Reason)) {
		writeError(w, http.StatusBadRequest, "invalid_action")
		return
	}
	ctx := r.Context()
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer func() { _ = tx.Rollback(ctx) }()
	var postID, status string
	var commentID *string
	err = tx.QueryRow(ctx, `
		SELECT post_id::text, comment_id::text, status
		  FROM post_reports WHERE id = $1 FOR UPDATE`, id).
		Scan(&postID, &commentID, &status)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "report_not_found")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	if status != "open" {
		writeError(w, http.StatusConflict, "invalid_state")
		return
	}
	if body.Action == "hide_comment" && commentID == nil {
		writeError(w, http.StatusBadRequest, "invalid_action")
		return
	}
	if body.Action != "none" {
		// Employees never moderate staff-owned content.
		var ownerRole string
		ownerQuery := `SELECT au.role FROM posts p
			JOIN users au ON au.id = p.author_id WHERE p.id = $1`
		ownerArg := postID
		if body.Action == "hide_comment" {
			ownerQuery = `SELECT cu.role FROM post_comments pc
				JOIN users cu ON cu.id = pc.author_id WHERE pc.id = $1`
			ownerArg = *commentID
		}
		if err := tx.QueryRow(ctx, ownerQuery, ownerArg).Scan(&ownerRole); err != nil {
			s.serverError(w, err)
			return
		}
		if !employeeMayTargetAccount(u.Role, ownerRole) {
			writeError(w, http.StatusForbidden, "forbidden")
			return
		}
		switch body.Action {
		case "hide_post":
			_, err = tx.Exec(ctx, `
				UPDATE posts SET status = 'hidden', updated_at = now()
				 WHERE id = $1 AND status = 'open'`, postID)
		case "delete_post":
			_, err = tx.Exec(ctx, `
				UPDATE posts SET status = 'deleted', updated_at = now()
				 WHERE id = $1 AND status <> 'deleted'`, postID)
		case "hide_comment":
			_, err = tx.Exec(ctx, `
				UPDATE post_comments SET status = 'hidden'
				 WHERE id = $1 AND status = 'open'`, *commentID)
		}
		if err != nil {
			s.serverError(w, err)
			return
		}
		// Sibling open reports on the same target are resolved by
		// the same action; leaving them open would re-queue work
		// that is already done.
		if body.Action == "hide_comment" {
			_, err = tx.Exec(ctx, `
				UPDATE post_reports
				   SET status = 'actioned', resolved_by = $2,
				       resolved_at = now()
				 WHERE comment_id = $1 AND status = 'open' AND id <> $3`,
				*commentID, u.ID, id)
		} else {
			_, err = tx.Exec(ctx, `
				UPDATE post_reports
				   SET status = 'actioned', resolved_by = $2,
				       resolved_at = now()
				 WHERE post_id = $1 AND status = 'open' AND id <> $3`,
				postID, u.ID, id)
		}
		if err != nil {
			s.serverError(w, err)
			return
		}
	}
	if _, err := tx.Exec(ctx, `
		UPDATE post_reports
		   SET status = $2, resolved_by = $3, resolved_at = now()
		 WHERE id = $1`, id, body.Status, u.ID); err != nil {
		s.serverError(w, err)
		return
	}
	if err := auditAdminTx(ctx, tx, u.ID, "post_report.resolve",
		"post_report", id, map[string]any{
			"status": body.Status, "action": body.Action,
			"post_id": postID, "reason": body.Reason,
		}); err != nil {
		s.serverError(w, err)
		return
	}
	if err := tx.Commit(ctx); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"ok": true, "status": body.Status, "action": body.Action,
	})
}

// adminListPosts: GET /admin/posts?q=&status=&limit&offset — every
// status (default all), newest first, for the moderation console.
func (s *server) adminListPosts(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if !requireStaffAction(w, u, actionContentModeration) {
		return
	}
	status := strings.ToLower(strings.TrimSpace(r.URL.Query().Get("status")))
	if status == "" {
		status = "all"
	}
	if status != "all" && status != "open" &&
		status != "hidden" && status != "deleted" {
		writeError(w, http.StatusBadRequest, "invalid_query")
		return
	}
	q := strings.TrimSpace(r.URL.Query().Get("q"))
	if utf8.RuneCountInString(q) > 100 {
		writeError(w, http.StatusBadRequest, "invalid_query")
		return
	}
	limit, offset, ok := parseLimitOffset(w, r, 50, 100)
	if !ok {
		return
	}
	whereFor := func(statusPh, patternPh string) string {
		return `(` + statusPh + ` = 'all' OR p.status = ` + statusPh + `)
		AND (` + patternPh + ` = '%%' OR p.body ILIKE ` + patternPh + `
		     OR au.display_name ILIKE ` + patternPh + `
		     OR n.title ILIKE ` + patternPh + `)`
	}
	pattern := chatLikePattern(q)
	var total int64
	if err := s.pool.QueryRow(r.Context(),
		`SELECT COUNT(*) `+postFrom+` WHERE `+whereFor("$1", "$2"),
		status, pattern).Scan(&total); err != nil {
		s.serverError(w, err)
		return
	}
	rows, err := s.pool.Query(r.Context(),
		postSelectSQL()+` WHERE `+whereFor("$2", "$3")+`
		 ORDER BY p.created_at DESC, p.id DESC LIMIT $4 OFFSET $5`,
		u.ID, status, pattern, limit, offset)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer rows.Close()
	posts := []postJSON{}
	for rows.Next() {
		post, err := scanPost(rows, postViewer{id: u.ID, staff: true, showAdult: true})
		if err != nil {
			s.serverError(w, err)
			return
		}
		posts = append(posts, post)
	}
	if err := rows.Err(); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"posts": posts, "total": total,
		"has_more": int64(offset+len(posts)) < total,
	})
}

// adminSetPostStatus: POST /admin/posts/{id}/status
// {status: open|hidden|deleted, reason?} — reason required to
// hide/delete (moderation pattern), optional to restore.
func (s *server) adminSetPostStatus(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if !requireStaffAction(w, u, actionContentModeration) {
		return
	}
	id := chi.URLParam(r, "id")
	if !uuidRe.MatchString(id) {
		writeError(w, http.StatusNotFound, "post_not_found")
		return
	}
	var body struct {
		Status string `json:"status"`
		Reason string `json:"reason"`
	}
	if !decodeStrict(w, r, &body, 4096, false) {
		return
	}
	body.Status = strings.ToLower(strings.TrimSpace(body.Status))
	body.Reason = strings.TrimSpace(body.Reason)
	if body.Status != "open" && body.Status != "hidden" &&
		body.Status != "deleted" {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}
	if body.Status != "open" && !validModerationReason(body.Reason) {
		writeError(w, http.StatusBadRequest, "moderation_reason_required")
		return
	}
	if body.Reason != "" && !validModerationReason(body.Reason) {
		writeError(w, http.StatusBadRequest, "moderation_reason_required")
		return
	}
	ctx := r.Context()
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer func() { _ = tx.Rollback(ctx) }()
	var authorID, authorRole, from string
	err = tx.QueryRow(ctx, `
		SELECT p.author_id::text, au.role, p.status
		  FROM posts p JOIN users au ON au.id = p.author_id
		 WHERE p.id = $1 FOR UPDATE OF p`, id).
		Scan(&authorID, &authorRole, &from)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "post_not_found")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	if !employeeMayTargetAccount(u.Role, authorRole) {
		writeError(w, http.StatusForbidden, "forbidden")
		return
	}
	if _, err := tx.Exec(ctx, `
		UPDATE posts SET status = $2, updated_at = now() WHERE id = $1`,
		id, body.Status); err != nil {
		s.serverError(w, err)
		return
	}
	action := map[string]string{
		"open": "moderation.post_restore", "hidden": "moderation.post_hide",
		"deleted": "moderation.post_delete",
	}[body.Status]
	if err := auditAdminTx(ctx, tx, u.ID, action, "post", id,
		map[string]any{
			"reason": body.Reason, "from": from, "to": body.Status,
			"author_id": authorID,
		}); err != nil {
		s.serverError(w, err)
		return
	}
	if err := tx.Commit(ctx); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"ok": true, "id": id, "status": body.Status,
	})
}
