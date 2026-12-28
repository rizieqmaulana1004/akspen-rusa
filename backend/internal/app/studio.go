package app

// Creator Studio: self-service author upgrade, the author's own novel /
// chapter management (incl. drafts), an earnings breakdown by role, and
// the voice-over / audiobook hiring flow (profile, jobs, applications,
// projects).
//
// Authz rules, enforced server-side on every handler:
//   - Open roles (Maulana, 2026-12-13): any reader may become an author
//     and any user may hold additive capabilities (translator / editor /
//     voice_over / illustrator; partner is staff-verified only, never
//     self-assignable). Staff roles (admin / super_admin) are never
//     self-assignable and are never demoted by become-author.
//   - Draft chapters are visible only to the novel's owner, staff, or
//     the editor holding an ACTIVE editor contract on the novel. The
//     guest editor reads + marks/comments/suggests only (editChapter
//     refuses direct PATCH with editor_suggestion_only); changing
//     lock/publish/price and deleting a chapter are owner/staff only.
//   - Audiobook applications are private like marketplace bids: the
//     writer sees all, an applicant sees only their own.
//
// Audiobook money (000031): direct-scheme projects hold the full
// price in escrow at accept and release per accepted audio chapter
// (fee snapshot, cover-contract pattern). Revenue-share projects
// snapshot the percent; the unlock split integration is a later
// slice, so a revenue-share project is not yet a payment guarantee.

import (
	"database/sql"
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

	"novelovia/backend/internal/coins"
)

// --- Capabilities & become-author -----------------------------------------

type capability struct {
	Capability string    `json:"capability"`
	Bio        string    `json:"bio"`
	CreatedAt  time.Time `json:"created_at"`
}

// myCapabilities lists the caller's additive roles (translator, editor,
// voice_over, illustrator, partner). POST /me/capabilities
// (setCapability) writes the self-assignable ones; partner is
// staff-granted only and refused there.
func (s *server) myCapabilities(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	caps, err := s.derivedCapabilities(r.Context(), u.ID)
	if err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"capabilities": caps})
}

// becomeAuthor self-upgrades a reader to author (open-roles rule).
// Idempotent: authors and staff keep their current role — this endpoint
// can never demote anyone, and staff roles stay un-self-assignable.
func (s *server) becomeAuthor(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	var body struct{}
	if !decodeStrict(w, r, &body, 1024, true) {
		return
	}
	if u.Role == "reader" {
		var upgraded user
		err := s.pool.QueryRow(r.Context(),
			`UPDATE users SET role = 'author', updated_at = now()
			  WHERE id = $1 AND role = 'reader'
			  RETURNING id::text, display_name, email::text, role, preferred_language,
			          show_adult_content`,
			u.ID).Scan(&upgraded.ID, &upgraded.DisplayName, &upgraded.Email,
			&upgraded.Role, &upgraded.PreferredLanguage,
			&upgraded.ShowAdultContent)
		if err == nil {
			u = upgraded
		} else if errors.Is(err, pgx.ErrNoRows) {
			// Role changed concurrently (e.g. staff promotion): reload
			// and return the current row untouched.
			err = s.pool.QueryRow(r.Context(),
				`SELECT id::text, display_name, email::text, role, preferred_language,
				        show_adult_content
				   FROM users WHERE id = $1`, u.ID).
				Scan(&u.ID, &u.DisplayName, &u.Email, &u.Role, &u.PreferredLanguage,
					&u.ShowAdultContent)
			if err != nil {
				s.serverError(w, err)
				return
			}
		} else {
			s.serverError(w, err)
			return
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{"user": u})
}

// --- Author novels & chapters ----------------------------------------------

type authorNovel struct {
	novel
	DraftChapters     int64  `json:"draft_chapters"`
	PublishedChapters int64  `json:"published_chapters"`
	ScheduledChapters int64  `json:"scheduled_chapters"`
	// PublicationStatus lapisan AKSPEN: published/unpublished/
	// taken_down/"" (belum pernah diterbitkan). Studio memakai
	// ini buat label Terbit/Pribadi, bukan is_public warisan.
	PublicationStatus string `json:"publication_status"`
	EarningsCoins     int64  `json:"earnings_coins"`
}

// myAuthorNovels lists the caller's OWN novels (staff included: an
// admin sees their own books here, not everyone's — keep it simple),
// newest-updated first, with draft/published chapter counts and the
// revenue-share coins this novel's chapters have earned the caller.
func (s *server) myAuthorNovels(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	// Two queries total (stats map + canonical projection), not
	// 1+N: the illustrator/writer studios call this on every load
	// to detect the caller's novels, and a slow/failing per-novel
	// lookup used to blank the whole list. No novels = 200 [].
	type stats struct {
		draft, published, scheduled, earned int64
		publicationStatus                   string
	}
	byID := map[string]stats{}
	// Hitungan bab dari lapisan publikasi AKSPEN
	// (akspen_chapter_publications), BUKAN chapters.is_published
	// warisan Novelovia yang selalu false buat karya AKSPEN —
	// itu yang bikin karya terbit tetap dilabeli draf pribadi.
	// Terbit = bab terbaca member sekarang, terjadwal =
	// published_at masa depan, draf = sisanya.
	rows, err := s.pool.Query(r.Context(),
		`SELECT n.id::text,
		        (SELECT COUNT(*) FROM chapters c
		          LEFT JOIN akspen_chapter_publications cp
		            ON cp.chapter_id = c.id
		          WHERE c.novel_id = n.id AND c.deleted_at IS NULL
		            AND NOT (cp.chapter_id IS NOT NULL
		                     AND btrim(c.title) <> ''
		                     AND btrim(c.body) <> '')),
		        (SELECT COUNT(*) FROM chapters c
		          JOIN akspen_chapter_publications cp
		            ON cp.chapter_id = c.id
		          WHERE c.novel_id = n.id AND `+akspenVisibleChapter+`),
		        (SELECT COUNT(*) FROM chapters c
		          JOIN akspen_chapter_publications cp
		            ON cp.chapter_id = c.id
		          WHERE c.novel_id = n.id AND `+akspenScheduledChapter+`),
		        COALESCE((SELECT SUM(l.amount) FROM coin_ledger l
		                   JOIN chapters c ON c.id::text = l.ref_id
		                  WHERE l.user_id = $1 AND l.kind = 'revenue_share'
		                    AND l.amount > 0 AND l.ref_type = 'chapter'
		                    AND c.novel_id = n.id), 0),
		        COALESCE((SELECT p.status
		                    FROM akspen_novel_publications p
		                   WHERE p.novel_id = n.id), '')
		   FROM novels n
		  WHERE n.author_id = $1 AND n.deleted_at IS NULL`, u.ID)
	if err != nil {
		s.serverError(w, err)
		return
	}
	for rows.Next() {
		var id string
		var st stats
		if err := rows.Scan(&id, &st.draft, &st.published, &st.scheduled, &st.earned, &st.publicationStatus); err != nil {
			rows.Close()
			s.serverError(w, err)
			return
		}
		byID[id] = st
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		s.serverError(w, err)
		return
	}
	novelRows, err := s.pool.Query(r.Context(),
		novelSelect+` WHERE n.author_id = $2 AND n.deleted_at IS NULL
		 ORDER BY n.updated_at DESC`,
		viewerArg(r), u.ID)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer novelRows.Close()
	novels := []authorNovel{}
	for novelRows.Next() {
		n, err := scanNovel(novelRows)
		if err != nil {
			s.serverError(w, err)
			return
		}
		st := byID[n.ID]
		novels = append(novels, authorNovel{
			novel: n, DraftChapters: st.draft,
			PublishedChapters: st.published, ScheduledChapters: st.scheduled,
			PublicationStatus: st.publicationStatus,
			EarningsCoins:     st.earned,
		})
	}
	if err := novelRows.Err(); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"novels": novels})
}

// studioNovel loads a novel by slug and checks studio access: owner,
// staff, or the editor with an ACTIVE editor contract (a payment_failed
// contract pauses access). Writes the error and returns ok=false when
// access is denied. ownerOrAdmin distinguishes the owner/staff pair
// from the guest editor (read + suggestion/comment only).
func (s *server) studioNovel(w http.ResponseWriter, r *http.Request, u user, slug string) (novelID string, ownerOrAdmin bool, ok bool) {
	var authorID string
	err := s.pool.QueryRow(r.Context(),
		`SELECT id::text, author_id::text FROM novels
		  WHERE slug = $1 AND deleted_at IS NULL`, slug).
		Scan(&novelID, &authorID)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "novel_not_found")
		return "", false, false
	}
	if err != nil {
		s.serverError(w, err)
		return "", false, false
	}
	if authorID == u.ID || isAdmin(u) {
		return novelID, true, true
	}
	var isEditor bool
	err = s.pool.QueryRow(r.Context(),
		`SELECT EXISTS (SELECT 1 FROM contracts
		                 WHERE novel_id = $1 AND worker_id = $2
		                   AND type = 'editor' AND status = 'active')`,
		novelID, u.ID).Scan(&isEditor)
	if err != nil {
		s.serverError(w, err)
		return "", false, false
	}
	if !isEditor {
		writeError(w, http.StatusForbidden, "forbidden")
		return "", false, false
	}
	return novelID, false, true
}

// guestNovelDetail returns the read-only novel detail shown in the
// guest editor room sidebar (Detail Novel). Same studio authz as the
// chapter list (owner/staff or actively contracted editor), so a
// private/unpublished or 18+ novel under contract is still readable
// by its editor — the public detail route would 404/403 it. Only
// descriptive fields leave the server: no earnings, no fanfic
// license terms, no share card.
func (s *server) guestNovelDetail(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	slug := chi.URLParam(r, "slug")
	if _, _, ok := s.studioNovel(w, r, u, slug); !ok {
		return
	}
	n, err := s.novelBySlug(r, slug)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "novel_not_found")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"novel": map[string]any{
		"id":             n.ID,
		"slug":           n.Slug,
		"title":          n.Title,
		"author_name":    n.Author.DisplayName,
		"genre":          n.Genre,
		"language":       n.Language,
		"country":        n.Country,
		"tags":           n.Tags,
		"synopsis":       n.Synopsis,
		"cover_url":      n.CoverURL,
		"status":         n.Status,
		"is_public":      n.IsPublic,
		"is_adult":       n.IsAdult,
		"total_chapters": n.TotalChapters,
		"created_at":     n.CreatedAt,
		"updated_at":     n.UpdatedAt,
	}})
}

// myAuthorChapters lists ALL chapters of the novel, drafts included —
// studio view, never public.
func (s *server) myAuthorChapters(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	novelID, ownerOrAdmin, ok := s.studioNovel(w, r, u, chi.URLParam(r, "slug"))
	if !ok {
		return
	}
	// The author sees the pending draft's title/note/word count
	// (000082); a guest editor sees the live manuscript only, so
	// suggestion anchors always match what they read.
	rows, err := s.pool.Query(r.Context(),
		`SELECT `+chapterMetaColsQualified+`,
		        p.title, p.body, p.author_note, p.updated_at,
		        cp.published_at
		   FROM chapters
		   LEFT JOIN chapter_pending_edits p ON p.chapter_id = chapters.id
		   LEFT JOIN akspen_chapter_publications cp
		     ON cp.chapter_id = chapters.id
		  WHERE chapters.novel_id = $1
		  ORDER BY chapters.sort_order ASC, chapters.number ASC`, novelID)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer rows.Close()
	chapters := []chapterMeta{}
	for rows.Next() {
		var c chapterMeta
		var pTitle, pBody, pNote *string
		var pUpdatedAt *time.Time
		var cpPublishedAt *time.Time
		err := rows.Scan(&c.ID, &c.NovelID, &c.Number, &c.Title, &c.IsLocked,
			&c.UnlockCostCoins, &c.IsPublished, &c.PublishedAt,
			&c.WordCount, &c.AuthorNote, &c.WordTarget, &c.ScheduledAt,
			&c.ChapterLabel, &c.SortOrder, &c.UpdatedAt,
			&pTitle, &pBody, &pNote, &pUpdatedAt, &cpPublishedAt)
		if err == nil {
			// Status bab dari lapisan AKSPEN, bukan flag warisan:
			// cp masa lalu = terbit, cp masa depan = terjadwal,
			// tanpa cp = draf.
			c.IsPublished = false
			c.PublishedAt = nil
			c.ScheduledAt = nil
			if cpPublishedAt != nil {
				if cpPublishedAt.After(time.Now()) {
					c.ScheduledAt = cpPublishedAt
				} else {
					c.IsPublished = true
					c.PublishedAt = cpPublishedAt
				}
			}
		}
		if err != nil {
			s.serverError(w, err)
			return
		}
		if ownerOrAdmin {
			c.Access = "owner"
		} else {
			c.Access = "editor_guest"
		}
		if ownerOrAdmin && pUpdatedAt != nil {
			c.HasPendingEdit = true
			c.Title = *pTitle
			c.AuthorNote = *pNote
			c.WordCount = countChapterWords(*pBody)
			if pUpdatedAt.After(c.UpdatedAt) {
				c.UpdatedAt = *pUpdatedAt
			}
		}
		chapters = append(chapters, c)
	}
	if err := rows.Err(); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"chapters": chapters})
}

type studioChapter struct {
	chapterMeta
	Body string `json:"body"`
}

// myAuthorChapter returns one chapter WITH its body for the editor UI
// (drafts included). Same studio authz as the list.
func (s *server) myAuthorChapter(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	number, err := strconv.Atoi(chi.URLParam(r, "number"))
	if err != nil || number < 1 {
		writeError(w, http.StatusNotFound, "chapter_not_found")
		return
	}
	novelID, ownerOrAdmin, ok := s.studioNovel(w, r, u, chi.URLParam(r, "slug"))
	if !ok {
		return
	}
	var ch studioChapter
	var pTitle, pBody, pNote *string
	var pUpdatedAt *time.Time
	// The author opens the pending draft when one exists (000082);
	// a guest editor reads the live manuscript their suggestions
	// anchor to.
	err = s.pool.QueryRow(r.Context(),
		`SELECT `+chapterMetaColsQualified+`, chapters.body,
		        p.title, p.body, p.author_note, p.updated_at
		   FROM chapters
		   LEFT JOIN chapter_pending_edits p ON p.chapter_id = chapters.id
		  WHERE chapters.novel_id = $1 AND chapters.number = $2`, novelID, number).
		Scan(&ch.ID, &ch.NovelID, &ch.Number, &ch.Title, &ch.IsLocked,
			&ch.UnlockCostCoins, &ch.IsPublished, &ch.PublishedAt,
			&ch.WordCount, &ch.AuthorNote, &ch.WordTarget, &ch.ScheduledAt,
			&ch.ChapterLabel, &ch.SortOrder, &ch.UpdatedAt, &ch.Body,
			&pTitle, &pBody, &pNote, &pUpdatedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "chapter_not_found")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	if ownerOrAdmin {
		ch.Access = "owner"
	} else {
		ch.Access = "editor_guest"
	}
	if ownerOrAdmin && pUpdatedAt != nil {
		ch.HasPendingEdit = true
		ch.Title = *pTitle
		ch.Body = *pBody
		ch.AuthorNote = *pNote
		ch.WordCount = countChapterWords(*pBody)
		if pUpdatedAt.After(ch.UpdatedAt) {
			ch.UpdatedAt = *pUpdatedAt
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{"chapter": ch})
}

// deleteAuthorChapter removes a chapter (owner/staff only; guest
// editors never delete). A chapter readers have paid to unlock
// can never vanish under them: existing chapter_unlocks → 409.
func (s *server) deleteAuthorChapter(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	number, err := strconv.Atoi(chi.URLParam(r, "number"))
	if err != nil || number < 1 {
		writeError(w, http.StatusNotFound, "chapter_not_found")
		return
	}
	novelID, ownerOrAdmin, ok := s.studioNovel(w, r, u, chi.URLParam(r, "slug"))
	if !ok {
		return
	}
	if !ownerOrAdmin {
		writeError(w, http.StatusForbidden, "forbidden")
		return
	}
	// Lock the chapter row so an unlock cannot slip in between the
	// entitlement check and the delete (unlock inserts would otherwise
	// cascade away with the chapter).
	tx, err := s.pool.Begin(r.Context())
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer tx.Rollback(r.Context())
	var chapterID string
	err = tx.QueryRow(r.Context(),
		`SELECT id::text FROM chapters
		  WHERE novel_id = $1 AND number = $2 FOR UPDATE`,
		novelID, number).Scan(&chapterID)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "chapter_not_found")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	var hasUnlocks bool
	if err := tx.QueryRow(r.Context(),
		`SELECT EXISTS (SELECT 1 FROM chapter_unlocks WHERE chapter_id = $1)`,
		chapterID).Scan(&hasUnlocks); err != nil {
		s.serverError(w, err)
		return
	}
	if hasUnlocks {
		writeError(w, http.StatusConflict, "chapter_has_unlocks")
		return
	}
	// Sampah Studio (000123): snapshot dulu supaya bab yang
	// terhapus bisa dipulihkan sebagai draf pribadi.
	if _, err := tx.Exec(r.Context(),
		`INSERT INTO akspen_studio_trash
		   (user_id, novel_slug, novel_title, chapter_number,
		    title, body)
		 SELECT $2, n.slug, n.title, c.number, c.title, c.body
		   FROM chapters c JOIN novels n ON n.id = c.novel_id
		  WHERE c.id = $1`, chapterID, u.ID); err != nil {
		s.serverError(w, err)
		return
	}
	if _, err := tx.Exec(r.Context(),
		`DELETE FROM chapters WHERE id = $1`, chapterID); err != nil {
		s.serverError(w, err)
		return
	}
	// Hapus bab = aktivitas terakhir karya; bab terbit AKSPEN
	// terakhir yang dihapus ikut meng-unpublish novelnya
	// (invarian published selalu punya bab terbaca).
	if err := touchNovelTx(r.Context(), tx, novelID); err != nil {
		s.serverError(w, err)
		return
	}
	if err := akspenUnpublishIfNoVisibleChaptersTx(r.Context(), tx, novelID); err != nil {
		s.serverError(w, err)
		return
	}
	if err := tx.Commit(r.Context()); err != nil {
		s.serverError(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// --- Earnings breakdown ------------------------------------------------------
//
// Definitions (documented contract for the studio UI):
//   - balance: coin_balances cache (0 when the user has no row yet).
//   - total_earned: positive credits of the earning kinds only
//     (escrow_release, revenue_share, retainer, gift_receive —
//     reader gifts are creator earnings with a source-traced
//     earned bucket) — THE canonical earnings definition for the
//     studio breakdown + chart. Refunds (your own escrow coming
//     back) and free coins (check-in, read rewards, purchases) are
//     NOT earnings.
//   - total_spent: magnitude of the caller's spending debits —
//     escrow_hold (funding a translator contract), retainer debits
//     (paying an editor), AND unlock_spend (opening paid chapters).
//     Unlocks used to stay out as "reader activity", but the
//     contracts/studio pages list the -10 unlock entry right under
//     this total, so a total of 0 next to visible spending read as a
//     bug (2026-12-14). Penalties, dispute holds, platform fees and
//     admin adjustments are not spending and stay out.
//   - by_kind: NET sum per ledger kind over ALL kinds present.
//   - by_role: positive credits classified by the source that
//     earned them (earningsCategorySQL, shared with the chart
//     series): gift_receive → gift; escrow_release → illustrator
//     (cover_contract), voice_over (audiobook_project), or the
//     contract's type (editor/translation → editor/translator;
//     unknown contract → translator, the legacy marketplace
//     escrow); retainer credits → editor; revenue_share →
//     original_author (fanfic metadata), writer when the
//     chapter's novel is mine, else translator/editor when I hold
//     a contract of that type for that novel, else other.

// earningsKindsSQL: ledger kinds that count as creator earnings.
const earningsKindsSQL = `('escrow_release', 'revenue_share', 'retainer', 'gift_receive')`

// earningsCategorySQL classifies one earnings ledger row (alias l,
// with novels n and contracts ec joined as in the queries below)
// into the chart/breakdown category that earned it.
const earningsCategorySQL = `CASE
       WHEN l.kind = 'gift_receive' THEN 'gift'
       WHEN l.kind = 'escrow_release'
            AND l.ref_type = 'cover_contract' THEN 'illustrator'
       WHEN l.kind = 'escrow_release'
            AND l.ref_type = 'audiobook_project' THEN 'voice_over'
       WHEN l.kind = 'escrow_release' AND ec.type = 'editor' THEN 'editor'
       WHEN l.kind = 'escrow_release' THEN 'translator'
       WHEN l.kind = 'retainer' THEN 'editor'
       WHEN l.kind = 'revenue_share'
            AND l.metadata->>'role' = 'original_author'
            THEN 'original_author'
       WHEN l.kind = 'revenue_share' AND n.author_id = $1 THEN 'writer'
       WHEN l.kind = 'revenue_share' AND EXISTS (
              SELECT 1 FROM contracts c
               WHERE c.worker_id = $1 AND c.type = 'translation'
                 AND (c.translated_novel_id = n.id OR c.novel_id = n.id))
            THEN 'translator'
       WHEN l.kind = 'revenue_share' AND EXISTS (
              SELECT 1 FROM contracts c
               WHERE c.worker_id = $1 AND c.type = 'editor'
                 AND c.novel_id = n.id)
            THEN 'editor'
       ELSE 'other'
     END`

// earningsCategories is the fixed category order for chart series.
var earningsCategories = []string{
	"writer", "editor", "translator", "illustrator",
	"voice_over", "gift", "original_author", "other",
}

type ledgerEntry struct {
	ID        string    `json:"id"`
	Amount    int64     `json:"amount"`
	Kind      string    `json:"kind"`
	RefType   *string   `json:"ref_type"`
	RefID     *string   `json:"ref_id"`
	CreatedAt time.Time `json:"created_at"`
}

func (s *server) myEarningsBreakdown(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	ctx := r.Context()

	var balance int64
	if err := s.pool.QueryRow(ctx,
		`SELECT COALESCE((SELECT SUM(amount) FROM coin_ledger WHERE user_id = $1), 0)`,
		u.ID).Scan(&balance); err != nil {
		s.serverError(w, err)
		return
	}

	// Per-kind positive/negative sums drive by_kind + the two totals.
	byKind := map[string]int64{}
	var totalEarned, totalSpent int64
	rows, err := s.pool.Query(ctx,
		`SELECT kind,
		        COALESCE(SUM(amount) FILTER (WHERE amount > 0), 0),
		        COALESCE(SUM(amount) FILTER (WHERE amount < 0), 0)
		   FROM coin_ledger WHERE user_id = $1 GROUP BY kind`, u.ID)
	if err != nil {
		s.serverError(w, err)
		return
	}
	for rows.Next() {
		var kind string
		var pos, neg int64
		if err := rows.Scan(&kind, &pos, &neg); err != nil {
			rows.Close()
			s.serverError(w, err)
			return
		}
		byKind[kind] = pos + neg
		switch kind {
		case "escrow_release", "revenue_share", "retainer", "gift_receive":
			totalEarned += pos
		}
		switch kind {
		case "escrow_hold", "retainer", "unlock_spend":
			totalSpent += -neg
		}
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		s.serverError(w, err)
		return
	}

	byRole := map[string]int64{}
	for _, cat := range earningsCategories {
		byRole[cat] = 0
	}
	roleRows, err := s.pool.Query(ctx,
		`SELECT role, COALESCE(SUM(amount), 0) FROM (
		   SELECT l.amount, `+earningsCategorySQL+` AS role
		     FROM coin_ledger l
		     LEFT JOIN chapters ch
		       ON l.ref_type = 'chapter' AND ch.id::text = l.ref_id
		     LEFT JOIN novels n ON n.id = ch.novel_id
		     LEFT JOIN contracts ec
		       ON l.ref_type = 'contract' AND ec.id::text = l.ref_id
		    WHERE l.user_id = $1 AND l.amount > 0
		      AND l.kind IN `+earningsKindsSQL+`
		 ) classified GROUP BY role`, u.ID)
	if err != nil {
		s.serverError(w, err)
		return
	}
	for roleRows.Next() {
		var role string
		var sum int64
		if err := roleRows.Scan(&role, &sum); err != nil {
			roleRows.Close()
			s.serverError(w, err)
			return
		}
		byRole[role] = sum
	}
	roleRows.Close()
	if err := roleRows.Err(); err != nil {
		s.serverError(w, err)
		return
	}

	entryRows, err := s.pool.Query(ctx,
		`SELECT id::text, amount, kind, ref_type, ref_id, created_at
		   FROM coin_ledger WHERE user_id = $1
		  ORDER BY created_at DESC LIMIT 50`, u.ID)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer entryRows.Close()
	entries := []ledgerEntry{}
	for entryRows.Next() {
		var e ledgerEntry
		if err := entryRows.Scan(&e.ID, &e.Amount, &e.Kind, &e.RefType,
			&e.RefID, &e.CreatedAt); err != nil {
			s.serverError(w, err)
			return
		}
		entries = append(entries, e)
	}
	if err := entryRows.Err(); err != nil {
		s.serverError(w, err)
		return
	}

	// All-ledger credit total, so the page reconciles with
	// /me/coins activity: total_earned is creator earnings only
	// (escrow/revenue/retainer); check-in/read rewards are credits
	// too and previously made totals look like 0 against activity.
	var totalCredits int64
	if err := s.pool.QueryRow(ctx,
		`SELECT COALESCE(SUM(amount), 0) FROM coin_ledger
		  WHERE user_id = $1 AND amount > 0`, u.ID).Scan(&totalCredits); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"breakdown": map[string]any{
		"balance":       balance,
		"total_earned":  totalEarned,
		"total_credits": totalCredits,
		"total_spent":   totalSpent,
		"by_role":       byRole,
		"by_kind":       byKind,
		"entries":       entries,
	}})
}

// myEarningsSeries: GET /me/earnings/series?days=7|14|30|90|365|all
// — creator-earnings totals per bucket AND per category (writer
// unlock revenue, editor, translator, illustrator, voice_over,
// gift, original_author, other; same classification as the
// breakdown by_role) for the universal Studio chart. Buckets are
// calendar days in the caller's stored timezone up to 90 days,
// weeks for 365, months for all (from the first earning), so the
// bar count stays readable; zero-filled, oldest first, ending
// today. Own data only (user id from the session, never a param).
func (s *server) myEarningsSeries(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	ctx := r.Context()

	rangeKey := "30"
	days := 30
	granularity := "day"
	if raw := r.URL.Query().Get("days"); raw != "" {
		switch raw {
		case "7", "14", "30", "90", "365":
			days, _ = strconv.Atoi(raw)
			rangeKey = raw
			if days == 365 {
				granularity = "week"
			}
		case "all":
			days = 0
			rangeKey = "all"
			granularity = "month"
		default:
			writeError(w, http.StatusBadRequest, "invalid_days")
			return
		}
	}

	tz, err := userTimezone(ctx, s.pool, u.ID)
	if err != nil {
		s.serverError(w, err)
		return
	}

	// One row per (bucket, category); Go zero-fills the buckets.
	rows, err := s.pool.Query(ctx,
		`WITH bounds AS (
		   SELECT (now() AT TIME ZONE $3)::date AS today,
		          CASE WHEN $2::int > 0
		               THEN (now() AT TIME ZONE $3)::date - ($2::int - 1)
		               ELSE COALESCE((
		                 SELECT MIN((l0.created_at AT TIME ZONE $3)::date)
		                   FROM coin_ledger l0
		                  WHERE l0.user_id = $1 AND l0.amount > 0
		                    AND l0.kind IN `+earningsKindsSQL+`),
		                 (now() AT TIME ZONE $3)::date)
		          END AS start_day
		 ), buckets AS (
		   SELECT generate_series(
		     date_trunc($4, (SELECT start_day FROM bounds)::timestamp),
		     date_trunc($4, (SELECT today FROM bounds)::timestamp),
		     ('1 ' || $4)::interval)::date AS bucket
		 ), classified AS (
		   SELECT date_trunc($4,
		            (l.created_at AT TIME ZONE $3)::timestamp)::date AS bucket,
		          `+earningsCategorySQL+` AS category,
		          l.amount
		     FROM coin_ledger l
		     LEFT JOIN chapters ch
		       ON l.ref_type = 'chapter' AND ch.id::text = l.ref_id
		     LEFT JOIN novels n ON n.id = ch.novel_id
		     LEFT JOIN contracts ec
		       ON l.ref_type = 'contract' AND ec.id::text = l.ref_id
		    WHERE l.user_id = $1 AND l.amount > 0
		      AND l.kind IN `+earningsKindsSQL+`
		      AND (l.created_at AT TIME ZONE $3)::date
		            BETWEEN (SELECT start_day FROM bounds)
		                AND (SELECT today FROM bounds)
		 )
		 SELECT b.bucket::text, COALESCE(c.category, ''), COALESCE(SUM(c.amount), 0)
		   FROM buckets b
		   LEFT JOIN classified c ON c.bucket = b.bucket
		  GROUP BY b.bucket, c.category
		  ORDER BY b.bucket`,
		u.ID, days, tz, granularity)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer rows.Close()

	type point struct {
		Date       string           `json:"date"`
		Coins      int64            `json:"coins"`
		ByCategory map[string]int64 `json:"by_category"`
	}
	points := []point{}
	categoryTotals := map[string]int64{}
	for _, cat := range earningsCategories {
		categoryTotals[cat] = 0
	}
	var total int64
	for rows.Next() {
		var date, category string
		var coins int64
		if err := rows.Scan(&date, &category, &coins); err != nil {
			s.serverError(w, err)
			return
		}
		if len(points) == 0 || points[len(points)-1].Date != date {
			byCat := map[string]int64{}
			for _, cat := range earningsCategories {
				byCat[cat] = 0
			}
			points = append(points, point{Date: date, ByCategory: byCat})
		}
		if category != "" {
			points[len(points)-1].ByCategory[category] += coins
			points[len(points)-1].Coins += coins
			categoryTotals[category] += coins
			total += coins
		}
	}
	if err := rows.Err(); err != nil {
		s.serverError(w, err)
		return
	}

	// Today is always the literal calendar day, whatever the
	// bucket granularity, split by category for the filter.
	todayByCategory := map[string]int64{}
	for _, cat := range earningsCategories {
		todayByCategory[cat] = 0
	}
	var today int64
	todayRows, err := s.pool.Query(ctx,
		`SELECT `+earningsCategorySQL+` AS category, COALESCE(SUM(l.amount), 0)
		   FROM coin_ledger l
		   LEFT JOIN chapters ch
		     ON l.ref_type = 'chapter' AND ch.id::text = l.ref_id
		   LEFT JOIN novels n ON n.id = ch.novel_id
		   LEFT JOIN contracts ec
		     ON l.ref_type = 'contract' AND ec.id::text = l.ref_id
		  WHERE l.user_id = $1 AND l.amount > 0
		    AND l.kind IN `+earningsKindsSQL+`
		    AND (l.created_at AT TIME ZONE $2)::date
		          = (now() AT TIME ZONE $2)::date
		  GROUP BY category`,
		u.ID, tz)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer todayRows.Close()
	for todayRows.Next() {
		var category string
		var coins int64
		if err := todayRows.Scan(&category, &coins); err != nil {
			s.serverError(w, err)
			return
		}
		todayByCategory[category] += coins
		today += coins
	}
	if err := todayRows.Err(); err != nil {
		s.serverError(w, err)
		return
	}

	writeJSON(w, http.StatusOK, map[string]any{"series": map[string]any{
		"range":             rangeKey,
		"days":              days,
		"granularity":       granularity,
		"timezone":          tz,
		"total":             total,
		"today":             today,
		"today_by_category": todayByCategory,
		"category_totals":   categoryTotals,
		"points":            points,
	}})
}

// --- Voice profile -----------------------------------------------------------

type voiceProfile struct {
	UserID         string          `json:"user_id"`
	Languages      []string        `json:"languages"`
	SampleNote     string          `json:"sample_note"`
	Bio            string          `json:"bio"`
	VocalRange     string          `json:"vocal_range"`
	Accent         string          `json:"accent"`
	Equipment      string          `json:"equipment"`
	RateNote       string          `json:"rate_note"`
	AcceptingJobs  bool            `json:"accepting_jobs"`
	TurnaroundDays *int            `json:"turnaround_days"`
	HasSample      bool            `json:"has_sample"`
	Packages       []talentPackage `json:"packages"`
	AvailableFrom  *string         `json:"available_from,omitempty"`
	WeeklyHours    *int            `json:"weekly_hours,omitempty"`
	UpdatedAt      time.Time       `json:"updated_at"`
}

const voiceProfileCols = `user_id::text, languages, sample_note, bio,
	vocal_range, accent, equipment, rate_note, accepting_jobs,
	turnaround_days, sample_audio_name <> '', packages,
	available_from, weekly_hours, updated_at`

func scanVoiceProfile(row pgx.Row) (voiceProfile, error) {
	var p voiceProfile
	var packagesRaw []byte
	var availableFrom *time.Time
	err := row.Scan(&p.UserID, &p.Languages, &p.SampleNote, &p.Bio,
		&p.VocalRange, &p.Accent, &p.Equipment, &p.RateNote,
		&p.AcceptingJobs, &p.TurnaroundDays, &p.HasSample,
		&packagesRaw, &availableFrom, &p.WeeklyHours, &p.UpdatedAt)
	if p.Languages == nil {
		p.Languages = []string{}
	}
	p.Packages = decodeTalentPackages(packagesRaw)
	if availableFrom != nil {
		day := availableFrom.Format("2006-01-02")
		p.AvailableFrom = &day
	}
	return p, err
}

func (s *server) myVoiceProfile(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	p, err := scanVoiceProfile(s.pool.QueryRow(r.Context(),
		`SELECT `+voiceProfileCols+` FROM voice_profiles WHERE user_id = $1`, u.ID))
	if errors.Is(err, pgx.ErrNoRows) {
		writeJSON(w, http.StatusOK, map[string]any{"profile": nil})
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"profile": p})
}

// Voice-profile languages are plain 2–3 letter codes (id, en, ja, ...),
// at most 10 — narrower than novel language tags, which allow regions.
var voiceLanguageRe = regexp.MustCompile(`^[a-z]{2,3}$`)

type voiceProfileBody struct {
	Languages      []string        `json:"languages"`
	SampleNote     string          `json:"sample_note"`
	Bio            string          `json:"bio"`
	VocalRange     string          `json:"vocal_range"`
	Accent         string          `json:"accent"`
	Equipment      string          `json:"equipment"`
	RateNote       string          `json:"rate_note"`
	AcceptingJobs  *bool           `json:"accepting_jobs"`
	TurnaroundDays *int            `json:"turnaround_days"`
	Packages       []talentPackage `json:"packages"`
	AvailableFrom  *string         `json:"available_from"`
	WeeklyHours    *int            `json:"weekly_hours"`
}

// putVoiceProfile upserts the caller's voice profile and ensures the
// voice_over capability row exists, so saving a profile is what makes
// a user a voice actor who can apply to audiobook jobs.
func (s *server) putVoiceProfile(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	var body voiceProfileBody
	if !decodeStrict(w, r, &body, 8192, false) {
		return
	}
	body.SampleNote = strings.TrimSpace(body.SampleNote)
	body.Bio = strings.TrimSpace(body.Bio)
	languages := []string{}
	seen := map[string]bool{}
	for _, raw := range body.Languages {
		lang := strings.ToLower(strings.TrimSpace(raw))
		if !voiceLanguageRe.MatchString(lang) {
			writeError(w, http.StatusBadRequest, "invalid_body")
			return
		}
		if !seen[lang] {
			seen[lang] = true
			languages = append(languages, lang)
		}
	}
	body.VocalRange = strings.TrimSpace(body.VocalRange)
	body.Accent = strings.TrimSpace(body.Accent)
	body.Equipment = strings.TrimSpace(body.Equipment)
	body.RateNote = strings.TrimSpace(body.RateNote)
	accepting := true
	if body.AcceptingJobs != nil {
		accepting = *body.AcceptingJobs
	}
	packages, pkgOK := normalizeTalentPackages(body.Packages)
	if !pkgOK || !validAvailability(body.AvailableFrom, body.WeeklyHours) {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}
	if !s.enforcePackageRates(w, r, u.ID, "voice", packages) {
		return
	}
	packagesRaw, err := json.Marshal(packages)
	if err != nil {
		s.serverError(w, err)
		return
	}
	if len(languages) > 10 ||
		utf8.RuneCountInString(body.SampleNote) > 1000 ||
		utf8.RuneCountInString(body.Bio) > 1000 ||
		utf8.RuneCountInString(body.VocalRange) > 120 ||
		utf8.RuneCountInString(body.Accent) > 120 ||
		utf8.RuneCountInString(body.Equipment) > 300 ||
		utf8.RuneCountInString(body.RateNote) > 200 ||
		(body.TurnaroundDays != nil &&
			(*body.TurnaroundDays < 1 || *body.TurnaroundDays > 365)) {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}
	// Profil kosong tidak mengaktifkan capability (audit Area C):
	// bahasa saja belum cukup untuk save pertama.
	if body.Bio == "" && body.SampleNote == "" && len(packages) == 0 &&
		body.VocalRange == "" && body.Accent == "" && body.Equipment == "" &&
		body.RateNote == "" {
		var exists bool
		if err := s.pool.QueryRow(r.Context(),
			`SELECT EXISTS (SELECT 1 FROM voice_profiles WHERE user_id = $1)`,
			u.ID).Scan(&exists); err != nil {
			s.serverError(w, err)
			return
		}
		if !exists {
			writeError(w, http.StatusBadRequest, "empty_profile")
			return
		}
	}
	tx, err := s.pool.Begin(r.Context())
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer tx.Rollback(r.Context())
	p, err := scanVoiceProfile(tx.QueryRow(r.Context(),
		`INSERT INTO voice_profiles
		   (user_id, languages, sample_note, bio, vocal_range, accent,
		    equipment, rate_note, accepting_jobs, turnaround_days,
		    packages, available_from, weekly_hours)
		 VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
		 ON CONFLICT (user_id) DO UPDATE
		   SET languages = EXCLUDED.languages,
		       sample_note = EXCLUDED.sample_note,
		       bio = EXCLUDED.bio,
		       vocal_range = EXCLUDED.vocal_range,
		       accent = EXCLUDED.accent,
		       equipment = EXCLUDED.equipment,
		       rate_note = EXCLUDED.rate_note,
		       accepting_jobs = EXCLUDED.accepting_jobs,
		       turnaround_days = EXCLUDED.turnaround_days,
		       packages = EXCLUDED.packages,
		       available_from = EXCLUDED.available_from,
		       weekly_hours = EXCLUDED.weekly_hours,
		       updated_at = now()
		 RETURNING `+voiceProfileCols,
		u.ID, languages, body.SampleNote, body.Bio, body.VocalRange,
		body.Accent, body.Equipment, body.RateNote, accepting,
		body.TurnaroundDays, packagesRaw,
		availabilityDate(body.AvailableFrom), body.WeeklyHours))
	if err != nil {
		s.serverError(w, err)
		return
	}
	// Activate the capability without clobbering an existing bio the
	// user may have set via POST /me/capabilities.
	if _, err := tx.Exec(r.Context(),
		`INSERT INTO user_capabilities (user_id, capability, bio)
		 VALUES ($1, 'voice_over', $2)
		 ON CONFLICT (user_id, capability) DO NOTHING`,
		u.ID, body.Bio); err != nil {
		s.serverError(w, err)
		return
	}
	if err := tx.Commit(r.Context()); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"profile": p})
}

// --- Audiobook jobs / applications / projects --------------------------------

type audiobookJob struct {
	ID                      string    `json:"id"`
	Writer                  partyRef  `json:"writer"`
	Novel                   novelRef  `json:"novel"`
	Scheme                  string    `json:"scheme"`
	PriceCoins              *int      `json:"price_coins"`
	RevenueSharePercent     *int      `json:"revenue_share_percent"`
	ChaptersCount           int       `json:"chapters_count"`
	Language                string    `json:"language"`
	Description             string    `json:"description"`
	Status                  string    `json:"status"`
	ApplicationCount        int64     `json:"application_count"`
	PendingApplicationCount int64     `json:"pending_application_count"`
	CreatedAt               time.Time `json:"created_at"`
}

// application_count counts ALL applications ever received (not just
// pending), so the number a writer saw while hiring does not drop to
// zero the moment they accept someone. pending_application_count is
// the awaiting-decision subset the writer Penawaran badge must sum.
const audiobookJobSelect = `
SELECT j.id::text, j.writer_id::text, w.display_name,
       n.id::text, n.slug, n.title, n.language,
       j.scheme, j.price_coins, j.revenue_share_percent,
       j.chapters_count, j.language, j.description, j.status,
       (SELECT COUNT(*) FROM audiobook_applications a WHERE a.job_id = j.id),
       (SELECT COUNT(*) FROM audiobook_applications a
         WHERE a.job_id = j.id AND a.status = 'pending'),
       j.created_at
  FROM audiobook_jobs j
  JOIN users w ON w.id = j.writer_id
  JOIN novels n ON n.id = j.novel_id`

func scanAudiobookJob(row pgx.Row) (audiobookJob, error) {
	var j audiobookJob
	err := row.Scan(&j.ID, &j.Writer.ID, &j.Writer.DisplayName,
		&j.Novel.ID, &j.Novel.Slug, &j.Novel.Title, &j.Novel.Language,
		&j.Scheme, &j.PriceCoins, &j.RevenueSharePercent,
		&j.ChaptersCount, &j.Language, &j.Description, &j.Status,
		&j.ApplicationCount, &j.PendingApplicationCount, &j.CreatedAt)
	return j, err
}

// loadAudiobookJob fetches one job by id; malformed ids are a clean 404.
func (s *server) loadAudiobookJob(w http.ResponseWriter, r *http.Request, id string) (audiobookJob, bool) {
	if !uuidRe.MatchString(id) {
		writeError(w, http.StatusNotFound, "job_not_found")
		return audiobookJob{}, false
	}
	j, err := scanAudiobookJob(s.pool.QueryRow(r.Context(),
		audiobookJobSelect+" WHERE j.id = $1", id))
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "job_not_found")
		return audiobookJob{}, false
	}
	if err != nil {
		s.serverError(w, err)
		return audiobookJob{}, false
	}
	return j, true
}

type createAudiobookJobBody struct {
	NovelSlug           string `json:"novel_slug"`
	Scheme              string `json:"scheme"`
	PriceCoins          *int   `json:"price_coins"`
	RevenueSharePercent *int   `json:"revenue_share_percent"`
	ChaptersCount       int    `json:"chapters_count"`
	Language            string `json:"language"`
	Description         string `json:"description"`
	DeadlineDays        *int   `json:"deadline_days"`
	RevisionsIncluded   *int   `json:"revisions_included"`
}

// createAudiobookJob posts a voice-actor job for the writer's own novel
// (staff may post for any). Terms are recorded only — no escrow hold is
// taken in this slice (see honest-scope note at the top).
func (s *server) createAudiobookJob(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	var body createAudiobookJobBody
	if !decodeStrict(w, r, &body, 16384, false) {
		return
	}
	body.Scheme = strings.ToLower(strings.TrimSpace(body.Scheme))
	body.Language = strings.ToLower(strings.TrimSpace(body.Language))
	body.Description = strings.TrimSpace(body.Description)
	if body.ChaptersCount == 0 {
		body.ChaptersCount = 1
	}
	invalid := func() { writeError(w, http.StatusBadRequest, "invalid_body") }
	if body.ChaptersCount < 1 || body.ChaptersCount > 10000 ||
		(body.Language != "" && !languageRe.MatchString(body.Language)) ||
		utf8.RuneCountInString(body.Description) > 5000 {
		invalid()
		return
	}
	switch body.Scheme {
	case "direct":
		if body.PriceCoins == nil || *body.PriceCoins < 1 ||
			*body.PriceCoins > 1000000 || body.RevenueSharePercent != nil {
			invalid()
			return
		}
	case "revenue_share":
		if !validPercent(body.RevenueSharePercent) || body.PriceCoins != nil {
			invalid()
			return
		}
	default:
		invalid()
		return
	}
	var novelID, authorID, novelLanguage string
	err := s.pool.QueryRow(r.Context(),
		`SELECT id::text, author_id::text, language FROM novels WHERE slug = $1`,
		body.NovelSlug).Scan(&novelID, &authorID, &novelLanguage)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "novel_not_found")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	if authorID != u.ID && !isAdmin(u) {
		writeError(w, http.StatusForbidden, "forbidden")
		return
	}
	if body.Language == "" {
		body.Language = novelLanguage
	}
	var jobID string
	err = s.pool.QueryRow(r.Context(),
		`INSERT INTO audiobook_jobs
		   (writer_id, novel_id, scheme, price_coins, revenue_share_percent,
		    chapters_count, language, description, deadline_days,
		    revisions_included)
		 VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,COALESCE($10,2)) RETURNING id::text`,
		authorID, novelID, body.Scheme, body.PriceCoins, body.RevenueSharePercent,
		body.ChaptersCount, body.Language, body.Description,
		body.DeadlineDays, body.RevisionsIncluded).Scan(&jobID)
	if err != nil {
		s.serverError(w, err)
		return
	}
	j, ok := s.loadAudiobookJob(w, r, jobID)
	if !ok {
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"job": j})
}

// listAudiobookJobs returns open jobs for voice actors to browse, or
// with ?mine=1 the caller's own jobs in any status.
func (s *server) listAudiobookJobs(w http.ResponseWriter, r *http.Request) {
	u, signedIn := userFromContext(r.Context())
	mine := r.URL.Query().Get("mine")
	limit, offset, ok := parseLimitOffset(w, r, 100, 100)
	if !ok {
		return
	}
	where := ""
	var args []any
	switch mine {
	case "", "0", "false":
		where += " WHERE j.status = 'open'"
	case "1", "true":
		if !signedIn {
			writeError(w, http.StatusUnauthorized, "unauthorized")
			return
		}
		where += " WHERE j.writer_id = $1"
		args = append(args, u.ID)
	default:
		writeError(w, http.StatusBadRequest, "invalid_query")
		return
	}
	if language := r.URL.Query().Get("language"); language != "" {
		args = append(args, language)
		where += " AND j.language = $" + strconv.Itoa(len(args))
	}
	if scheme := r.URL.Query().Get("scheme"); scheme == "direct" || scheme == "revenue_share" {
		args = append(args, scheme)
		where += " AND j.scheme = $" + strconv.Itoa(len(args))
	}
	var total int64
	if err := s.pool.QueryRow(r.Context(),
		"SELECT COUNT(*) FROM audiobook_jobs j JOIN novels n ON n.id = j.novel_id"+where,
		args...).Scan(&total); err != nil {
		s.serverError(w, err)
		return
	}
	query := audiobookJobSelect + where +
		" ORDER BY j.created_at DESC LIMIT $" + strconv.Itoa(len(args)+1) +
		" OFFSET $" + strconv.Itoa(len(args)+2)
	args = append(args, limit, offset)
	rows, err := s.pool.Query(r.Context(), query, args...)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer rows.Close()
	jobs := []audiobookJob{}
	for rows.Next() {
		j, err := scanAudiobookJob(rows)
		if err != nil {
			s.serverError(w, err)
			return
		}
		jobs = append(jobs, j)
	}
	if err := rows.Err(); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"jobs": jobs, "total": total, "limit": limit, "offset": offset,
	})
}

type audiobookApplication struct {
	ID        string   `json:"id"`
	Applicant partyRef `json:"applicant"`
	Message   string   `json:"message"`
	Status    string   `json:"status"`
	// Counter-offer terms (000055): nil keeps the job's terms.
	ProposedPriceCoins     *int      `json:"proposed_price_coins,omitempty"`
	ProposedRevenuePercent *int      `json:"proposed_revenue_percent,omitempty"`
	CreatedAt              time.Time `json:"created_at"`
}

const audiobookApplicationSelect = `
SELECT a.id::text, a.applicant_id::text, u.display_name,
       a.message, a.status, a.proposed_price_coins,
       a.proposed_revenue_percent, a.created_at
  FROM audiobook_applications a
  JOIN users u ON u.id = a.applicant_id`

func scanAudiobookApplication(row pgx.Row) (audiobookApplication, error) {
	var a audiobookApplication
	err := row.Scan(&a.ID, &a.Applicant.ID, &a.Applicant.DisplayName,
		&a.Message, &a.Status, &a.ProposedPriceCoins,
		&a.ProposedRevenuePercent, &a.CreatedAt)
	return a, err
}

// myAudiobookApplications: voice actor's own offers for Statistik
// Tawaran & Penerimaan Job.
func (s *server) myAudiobookApplications(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	limit, offset, ok := parseLimitOffset(w, r, 100, 500)
	if !ok {
		return
	}
	var total int64
	var pendingTotal int64
	if err := s.pool.QueryRow(r.Context(), `
		SELECT COUNT(*), COUNT(*) FILTER (WHERE status = 'pending')
		  FROM audiobook_applications WHERE applicant_id = $1`, u.ID).
		Scan(&total, &pendingTotal); err != nil {
		s.serverError(w, err)
		return
	}
	rows, err := s.pool.Query(r.Context(), `
		SELECT a.id::text, a.job_id::text, a.status, a.created_at, a.updated_at,
		       a.proposed_price_coins, a.proposed_revenue_percent,
		       j.scheme, j.price_coins, j.revenue_share_percent,
		       n.id::text, n.slug, n.title, n.language
		  FROM audiobook_applications a
		  JOIN audiobook_jobs j ON j.id = a.job_id
		  JOIN novels n ON n.id = j.novel_id
		 WHERE a.applicant_id = $1
		 ORDER BY a.created_at DESC LIMIT $2 OFFSET $3`, u.ID, limit, offset)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer rows.Close()
	type offer struct {
		ID                     string    `json:"id"`
		JobID                  string    `json:"job_id"`
		Status                 string    `json:"status"`
		CreatedAt              time.Time `json:"created_at"`
		UpdatedAt              time.Time `json:"updated_at"`
		ProposedPriceCoins     *int      `json:"proposed_price_coins,omitempty"`
		ProposedRevenuePercent *int      `json:"proposed_revenue_percent,omitempty"`
		Scheme                 string    `json:"scheme"`
		PriceCoins             *int      `json:"price_coins,omitempty"`
		RevenueSharePercent    *int      `json:"revenue_share_percent,omitempty"`
		Novel                  novelRef  `json:"novel"`
	}
	offers := []offer{}
	for rows.Next() {
		var o offer
		if err := rows.Scan(&o.ID, &o.JobID, &o.Status, &o.CreatedAt, &o.UpdatedAt, &o.ProposedPriceCoins, &o.ProposedRevenuePercent, &o.Scheme, &o.PriceCoins, &o.RevenueSharePercent, &o.Novel.ID, &o.Novel.Slug, &o.Novel.Title, &o.Novel.Language); err != nil {
			s.serverError(w, err)
			return
		}
		offers = append(offers, o)
	}
	if err := rows.Err(); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"offers": offers, "total": total, "pending_total": pendingTotal,
		"limit": limit, "offset": offset,
	})
}

// getAudiobookJob: any authenticated user may view the job; applications
// are private (writer sees all, an applicant only their own, everyone
// else an empty list).
func (s *server) getAudiobookJob(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	j, ok := s.loadAudiobookJob(w, r, chi.URLParam(r, "id"))
	if !ok {
		return
	}
	rows, err := s.pool.Query(r.Context(),
		audiobookApplicationSelect+`
		 WHERE a.job_id = $1 AND ($2 OR a.applicant_id = $3)
		 ORDER BY a.created_at ASC`,
		j.ID, j.Writer.ID == u.ID, u.ID)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer rows.Close()
	applications := []audiobookApplication{}
	for rows.Next() {
		a, err := scanAudiobookApplication(rows)
		if err != nil {
			s.serverError(w, err)
			return
		}
		applications = append(applications, a)
	}
	if err := rows.Err(); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"job": j, "applications": applications,
	})
}

type applyAudiobookBody struct {
	Message string `json:"message"`
	// Optional counter-offer matching the job scheme.
	ProposedPriceCoins     *int `json:"proposed_price_coins"`
	ProposedRevenuePercent *int `json:"proposed_revenue_percent"`
}

// applyAudiobookJob: voice_over capability required (saving a voice
// profile grants it), one pending application per voice actor per job.
func (s *server) applyAudiobookJob(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	var body applyAudiobookBody
	if !decodeStrict(w, r, &body, 8192, true) {
		return
	}
	body.Message = strings.TrimSpace(body.Message)
	if utf8.RuneCountInString(body.Message) > 2000 ||
		(body.ProposedPriceCoins != nil &&
			(*body.ProposedPriceCoins < 1 || *body.ProposedPriceCoins > 1000000)) ||
		(body.ProposedRevenuePercent != nil &&
			!validPercent(body.ProposedRevenuePercent)) {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}
	j, ok := s.loadAudiobookJob(w, r, chi.URLParam(r, "id"))
	if !ok {
		return
	}
	if j.Writer.ID == u.ID {
		writeError(w, http.StatusForbidden, "forbidden")
		return
	}
	if err := s.ensureCapability(r.Context(), u.ID, "voice_over"); err != nil {
		s.serverError(w, err)
		return
	}
	if j.Status != "open" {
		writeError(w, http.StatusConflict, "invalid_state")
		return
	}
	// Counter-offer must match the scheme; the other field is dropped.
	if j.Scheme == "direct" {
		body.ProposedRevenuePercent = nil
	} else {
		body.ProposedPriceCoins = nil
	}
	{
		var coins, percent int64
		if body.ProposedPriceCoins != nil {
			coins = int64(*body.ProposedPriceCoins)
		}
		if body.ProposedRevenuePercent != nil {
			percent = int64(*body.ProposedRevenuePercent)
		}
		if !s.enforceCreatorRate(w, r, u.ID, "voice", coins, percent) {
			return
		}
	}
	var appID string
	err := s.pool.QueryRow(r.Context(),
		`INSERT INTO audiobook_applications
		   (job_id, applicant_id, message, proposed_price_coins,
		    proposed_revenue_percent)
		 SELECT $1, $2, $3, $4, $5
		  WHERE EXISTS (SELECT 1 FROM audiobook_jobs
		                 WHERE id = $1 AND status = 'open')
		 RETURNING id::text`,
		j.ID, u.ID, body.Message, body.ProposedPriceCoins,
		body.ProposedRevenuePercent).Scan(&appID)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusConflict, "invalid_state")
		return
	}
	if isUniqueViolation(err) {
		writeError(w, http.StatusConflict, "already_applied")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	a, err := scanAudiobookApplication(s.pool.QueryRow(r.Context(),
		audiobookApplicationSelect+" WHERE a.id = $1", appID))
	if err != nil {
		s.serverError(w, err)
		return
	}
	s.notify(r.Context(), j.Writer.ID, u.ID, "bid_new", "audiobook",
		"/studio/writer?tab=offers&part=audio&job="+j.ID, map[string]any{
			"actor_name": u.DisplayName, "novel_title": j.Novel.Title,
		})
	writeJSON(w, http.StatusCreated, map[string]any{"application": a})
}

type audiobookProject struct {
	ID                  string    `json:"id"`
	JobID               string    `json:"job_id"`
	Writer              partyRef  `json:"writer"`
	VoiceActor          partyRef  `json:"voice_actor"`
	Novel               novelRef  `json:"novel"`
	Scheme              string    `json:"scheme"`
	PriceCoins          *int      `json:"price_coins"`
	RevenueSharePercent *int      `json:"revenue_share_percent"`
	ChaptersCount       int       `json:"chapters_count"`
	DeliveredChapters   int       `json:"delivered_chapters"`
	Language            string    `json:"language"`
	Status              string    `json:"status"`
	EscrowTotal         int64     `json:"escrow_total"`
	EscrowReleased      int64     `json:"escrow_released"`
	EscrowRefunded      int64     `json:"escrow_refunded"`
	PlatformFeePercent  int       `json:"platform_fee_percent"`
	CreatedAt           time.Time `json:"created_at"`
}

const audiobookProjectSelect = `
SELECT p.id::text, p.job_id::text,
       p.writer_id::text, w.display_name,
       p.voice_actor_id::text, v.display_name,
       n.id::text, n.slug, n.title, n.language,
       p.scheme, p.price_coins, p.revenue_share_percent,
       p.chapters_count, p.delivered_chapters, p.language, p.status,
       p.escrow_total, p.escrow_released, p.escrow_refunded,
       p.platform_fee_percent, p.created_at
  FROM audiobook_projects p
  JOIN users w ON w.id = p.writer_id
  JOIN users v ON v.id = p.voice_actor_id
  JOIN novels n ON n.id = p.novel_id`

func scanAudiobookProject(row pgx.Row) (audiobookProject, error) {
	var p audiobookProject
	err := row.Scan(&p.ID, &p.JobID,
		&p.Writer.ID, &p.Writer.DisplayName,
		&p.VoiceActor.ID, &p.VoiceActor.DisplayName,
		&p.Novel.ID, &p.Novel.Slug, &p.Novel.Title, &p.Novel.Language,
		&p.Scheme, &p.PriceCoins, &p.RevenueSharePercent,
		&p.ChaptersCount, &p.DeliveredChapters, &p.Language, &p.Status,
		&p.EscrowTotal, &p.EscrowReleased, &p.EscrowRefunded,
		&p.PlatformFeePercent, &p.CreatedAt)
	return p, err
}

func (s *server) loadAudiobookProject(w http.ResponseWriter, r *http.Request, id string) (audiobookProject, bool) {
	if !uuidRe.MatchString(id) {
		writeError(w, http.StatusNotFound, "project_not_found")
		return audiobookProject{}, false
	}
	p, err := scanAudiobookProject(s.pool.QueryRow(r.Context(),
		audiobookProjectSelect+" WHERE p.id = $1", id))
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "project_not_found")
		return audiobookProject{}, false
	}
	if err != nil {
		s.serverError(w, err)
		return audiobookProject{}, false
	}
	return p, true
}

// acceptAudiobookApplication hires one voice actor: in one transaction
// the application is accepted, every other pending application is
// rejected, the job is filled, and the project snapshots the job terms.
// Writer only (not staff: it is the writer's book and deal).
func (s *server) acceptAudiobookApplication(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	var body struct{}
	if !decodeStrict(w, r, &body, 1024, true) {
		return
	}
	jobID, appID := chi.URLParam(r, "id"), chi.URLParam(r, "appId")
	if !uuidRe.MatchString(jobID) {
		writeError(w, http.StatusNotFound, "job_not_found")
		return
	}
	if !uuidRe.MatchString(appID) {
		writeError(w, http.StatusNotFound, "application_not_found")
		return
	}
	tx, err := s.sqlDB.BeginTx(r.Context(), nil)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer func() { _ = tx.Rollback() }()
	// Lock the job row: concurrent accepts serialise, the loser sees a
	// filled job instead of creating a second project.
	var (
		writerID, novelID, scheme, language, status string
		priceCoins, revenuePercent, deadlineDays    *int
		chaptersCount, revisionsIncluded            int
	)
	err = tx.QueryRowContext(r.Context(),
		`SELECT writer_id::text, novel_id::text, scheme, price_coins,
		        revenue_share_percent, chapters_count, language, status,
		        deadline_days, revisions_included
		   FROM audiobook_jobs WHERE id = $1 FOR UPDATE`, jobID).
		Scan(&writerID, &novelID, &scheme, &priceCoins, &revenuePercent,
			&chaptersCount, &language, &status, &deadlineDays,
			&revisionsIncluded)
	if errors.Is(err, sql.ErrNoRows) {
		writeError(w, http.StatusNotFound, "job_not_found")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	if writerID != u.ID {
		writeError(w, http.StatusForbidden, "forbidden")
		return
	}
	if status != "open" {
		writeError(w, http.StatusConflict, "invalid_state")
		return
	}
	var applicantID, appStatus string
	var proposedPrice, proposedShare *int
	err = tx.QueryRowContext(r.Context(),
		`SELECT applicant_id::text, status, proposed_price_coins,
		        proposed_revenue_percent
		   FROM audiobook_applications
		  WHERE id = $1 AND job_id = $2 FOR UPDATE`, appID, jobID).
		Scan(&applicantID, &appStatus, &proposedPrice, &proposedShare)
	if errors.Is(err, sql.ErrNoRows) {
		writeError(w, http.StatusNotFound, "application_not_found")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	if appStatus != "pending" {
		writeError(w, http.StatusConflict, "invalid_state")
		return
	}
	// Accepted counter-offer terms snapshot onto the project.
	if scheme == "direct" && proposedPrice != nil {
		priceCoins = proposedPrice
	}
	if scheme == "revenue_share" && proposedShare != nil {
		revenuePercent = proposedShare
	}
	if _, err := tx.ExecContext(r.Context(),
		`UPDATE audiobook_applications
		    SET status = 'accepted', updated_at = now() WHERE id = $1`,
		appID); err != nil {
		s.serverError(w, err)
		return
	}
	if _, err := tx.ExecContext(r.Context(),
		`UPDATE audiobook_applications
		    SET status = 'rejected', updated_at = now()
		  WHERE job_id = $1 AND status = 'pending'`, jobID); err != nil {
		s.serverError(w, err)
		return
	}
	if _, err := tx.ExecContext(r.Context(),
		`UPDATE audiobook_jobs SET status = 'filled', updated_at = now()
		  WHERE id = $1`, jobID); err != nil {
		s.serverError(w, err)
		return
	}
	var projectID string
	escrowTotal := int64(0)
	if scheme == "direct" && priceCoins != nil {
		escrowTotal = int64(*priceCoins)
	}
	err = tx.QueryRowContext(r.Context(),
		`INSERT INTO audiobook_projects
		   (job_id, writer_id, voice_actor_id, novel_id, scheme, price_coins,
		    revenue_share_percent, chapters_count, language,
		    escrow_total, platform_fee_percent, revisions_included,
		    deadline_at)
		 VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,
		         CASE WHEN $13::int IS NULL THEN NULL
		              ELSE now() + make_interval(days => $13::int) END)
		 RETURNING id::text`,
		jobID, writerID, applicantID, novelID, scheme, priceCoins,
		revenuePercent, chaptersCount, language,
		escrowTotal, feePercentTx(r.Context(), tx), revisionsIncluded,
		deadlineDays).Scan(&projectID)
	if err != nil {
		s.serverError(w, err)
		return
	}
	if escrowTotal > 0 {
		if _, _, err := coins.GrantCoinsTx(r.Context(), tx, coins.Grant{
			UserID:         writerID,
			Amount:         -escrowTotal,
			Kind:           coins.KindEscrowHold,
			IdempotencyKey: "audiobook-escrow-hold:" + projectID,
			RefType:        "audiobook_project",
			RefID:          projectID,
		}); err != nil {
			if errors.Is(err, coins.ErrInsufficientBalance) {
				writeError(w, http.StatusConflict, "insufficient_balance")
				return
			}
			s.serverError(w, err)
			return
		}
	}
	if err := tx.Commit(); err != nil {
		s.serverError(w, err)
		return
	}
	p, ok := s.loadAudiobookProject(w, r, projectID)
	if !ok {
		return
	}
	s.notify(r.Context(), applicantID, u.ID, "contract_started",
		"audiobook", "/studio/voice", map[string]any{
			"actor_name": u.DisplayName, "novel_title": p.Novel.Title,
		})
	writeJSON(w, http.StatusCreated, map[string]any{"project": p})
}

// myAudiobookProjects lists projects where the caller is the writer or
// the voice actor.
func (s *server) myAudiobookProjects(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	rows, err := s.pool.Query(r.Context(),
		audiobookProjectSelect+`
		 WHERE p.writer_id = $1 OR p.voice_actor_id = $1
		 ORDER BY p.created_at DESC LIMIT 100`, u.ID)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer rows.Close()
	projects := []audiobookProject{}
	for rows.Next() {
		p, err := scanAudiobookProject(rows)
		if err != nil {
			s.serverError(w, err)
			return
		}
		projects = append(projects, p)
	}
	if err := rows.Err(); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"projects": projects})
}

type audiobookProgressBody struct {
	DeliveredChapters *int `json:"delivered_chapters"`
}

// audiobookProgress records delivery progress; voice actor only, while
// the project is active. Progress is a counter, not a payment trigger
// in this slice (no per-chapter release yet).
func (s *server) audiobookProgress(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	var body audiobookProgressBody
	if !decodeStrict(w, r, &body, 1024, false) {
		return
	}
	if body.DeliveredChapters == nil {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}
	p, ok := s.loadAudiobookProject(w, r, chi.URLParam(r, "id"))
	if !ok {
		return
	}
	if p.VoiceActor.ID != u.ID {
		writeError(w, http.StatusForbidden, "forbidden")
		return
	}
	if *body.DeliveredChapters < 0 || *body.DeliveredChapters > p.ChaptersCount {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}
	if p.Status != "active" {
		writeError(w, http.StatusConflict, "invalid_state")
		return
	}
	tag, err := s.pool.Exec(r.Context(),
		`UPDATE audiobook_projects
		    SET delivered_chapters = $2, updated_at = now()
		  WHERE id = $1 AND status = 'active'`,
		p.ID, *body.DeliveredChapters)
	if err != nil {
		s.serverError(w, err)
		return
	}
	if tag.RowsAffected() == 0 {
		writeError(w, http.StatusConflict, "invalid_state")
		return
	}
	p.DeliveredChapters = *body.DeliveredChapters
	writeJSON(w, http.StatusOK, map[string]any{"project": p})
}

// completeAudiobookProject: the writer marks an active project done.
// Any escrow still held (chapters not individually accepted) releases
// to the voice actor in the same transaction — completing must never
// strand held coins with no path out.
func (s *server) completeAudiobookProject(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	var body struct{}
	if !decodeStrict(w, r, &body, 1024, true) {
		return
	}
	p, ok := s.loadAudiobookProject(w, r, chi.URLParam(r, "id"))
	if !ok {
		return
	}
	if p.Writer.ID != u.ID {
		writeError(w, http.StatusForbidden, "forbidden")
		return
	}
	ctx := r.Context()
	tx, err := s.sqlDB.BeginTx(ctx, nil)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer func() { _ = tx.Rollback() }()
	var status string
	var escrowTotal, escrowReleased, escrowRefunded int64
	var feePercent int
	err = tx.QueryRowContext(ctx, `
		SELECT status, escrow_total, escrow_released, escrow_refunded,
		       platform_fee_percent
		  FROM audiobook_projects WHERE id = $1 FOR UPDATE`, p.ID).
		Scan(&status, &escrowTotal, &escrowReleased, &escrowRefunded,
			&feePercent)
	if err != nil {
		s.serverError(w, err)
		return
	}
	if status != "active" {
		writeError(w, http.StatusConflict, "invalid_state")
		return
	}
	held := escrowTotal - escrowReleased - escrowRefunded
	if held > 0 {
		workerAmt, feeAmt := splitFee(held, feePercent)
		if err := coins.EscrowReleaseTx(ctx, tx, coins.EscrowRelease{
			RefType: "audiobook_project", RefID: p.ID, Gross: held,
			WorkerID: p.VoiceActor.ID, WorkerAmt: workerAmt,
			FeeAmt:    feeAmt,
			WorkerKey: "audiobook-complete-release:" + p.ID,
			FeeKey:    "audiobook-complete-fee:" + p.ID,
		}); err != nil {
			s.serverError(w, err)
			return
		}
	}
	if _, err := tx.ExecContext(ctx, `
		UPDATE audiobook_projects
		   SET status = 'completed',
		       escrow_released = escrow_released + $2, updated_at = now()
		 WHERE id = $1 AND status = 'active'`, p.ID, held); err != nil {
		s.serverError(w, err)
		return
	}
	if err := tx.Commit(); err != nil {
		s.serverError(w, err)
		return
	}
	p.Status = "completed"
	p.EscrowReleased += held
	s.notify(ctx, p.VoiceActor.ID, u.ID, "contract_completed",
		"audiobook", "/studio/voice", map[string]any{
			"actor_name": u.DisplayName, "novel_title": p.Novel.Title,
			"amount": held,
		})
	writeJSON(w, http.StatusOK, map[string]any{"project": p})
}

// cancelAudiobookJob: the writer withdraws an open audiobook job;
// pending applications are rejected with it. (No coins move in the
// audiobook slice yet, so there is no escrow to refund.)
func (s *server) cancelAudiobookJob(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	var body struct{}
	if !decodeStrict(w, r, &body, 1024, true) {
		return
	}
	j, ok := s.loadAudiobookJob(w, r, chi.URLParam(r, "id"))
	if !ok {
		return
	}
	if j.Writer.ID != u.ID && !isAdmin(u) {
		writeError(w, http.StatusForbidden, "forbidden")
		return
	}
	tx, err := s.pool.Begin(r.Context())
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer tx.Rollback(r.Context())
	tag, err := tx.Exec(r.Context(),
		`UPDATE audiobook_jobs SET status='cancelled', updated_at=now()
		  WHERE id=$1 AND status='open'`, j.ID)
	if err != nil {
		s.serverError(w, err)
		return
	}
	if tag.RowsAffected() == 0 {
		writeError(w, http.StatusConflict, "invalid_state")
		return
	}
	if _, err := tx.Exec(r.Context(),
		`UPDATE audiobook_applications SET status='rejected', updated_at=now()
		  WHERE job_id=$1 AND status='pending'`, j.ID); err != nil {
		s.serverError(w, err)
		return
	}
	if err := tx.Commit(r.Context()); err != nil {
		s.serverError(w, err)
		return
	}
	j.Status = "cancelled"
	writeJSON(w, http.StatusOK, map[string]any{"job": j})
}

// cancelAudiobookProject: either party may end an active project
// (e.g. the voice actor goes silent). Without this a project could
// only ever sit 'active' or be marked completed by the writer.
func (s *server) cancelAudiobookProject(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	var body struct{}
	if !decodeStrict(w, r, &body, 1024, true) {
		return
	}
	p, ok := s.loadAudiobookProject(w, r, chi.URLParam(r, "id"))
	if !ok {
		return
	}
	if p.Writer.ID != u.ID && p.VoiceActor.ID != u.ID && !isAdmin(u) {
		writeError(w, http.StatusForbidden, "forbidden")
		return
	}
	ctx := r.Context()
	tx, err := s.sqlDB.BeginTx(ctx, nil)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer func() { _ = tx.Rollback() }()
	var escrowTotal, escrowReleased, escrowRefunded int64
	var status string
	err = tx.QueryRowContext(ctx, `
		SELECT escrow_total, escrow_released, escrow_refunded, status
		  FROM audiobook_projects WHERE id = $1 FOR UPDATE`, p.ID).
		Scan(&escrowTotal, &escrowReleased, &escrowRefunded, &status)
	if err != nil {
		s.serverError(w, err)
		return
	}
	if status != "active" {
		writeError(w, http.StatusConflict, "invalid_state")
		return
	}
	// Unreleased escrow returns to the writer; accepted chapters
	// already paid stay paid.
	refund := escrowTotal - escrowReleased - escrowRefunded
	if refund > 0 {
		if err := coins.EscrowRefundTx(ctx, tx, coins.EscrowRefund{
			RefType: "audiobook_project", RefID: p.ID,
			EmployerID: p.Writer.ID, Amount: refund,
			Key: "audiobook-escrow-refund:" + p.ID,
		}); err != nil {
			s.serverError(w, err)
			return
		}
	}
	if _, err := tx.ExecContext(ctx, `
		UPDATE audiobook_projects
		   SET status = 'cancelled', escrow_refunded = escrow_refunded + $2,
		       updated_at = now()
		 WHERE id = $1 AND status = 'active'`, p.ID, refund); err != nil {
		s.serverError(w, err)
		return
	}
	if err := tx.Commit(); err != nil {
		s.serverError(w, err)
		return
	}
	p.Status = "cancelled"
	p.EscrowRefunded += refund
	other := p.VoiceActor.ID
	href := "/studio/voice"
	if u.ID == p.VoiceActor.ID {
		other = p.Writer.ID
		href = "/studio/writer?tab=offers&part=audio&project=" + p.ID
	}
	s.notify(ctx, other, u.ID, "contract_cancelled",
		"audiobook", href, map[string]any{
			"actor_name": u.DisplayName, "novel_title": p.Novel.Title,
		})
	writeJSON(w, http.StatusOK, map[string]any{"project": p})
}
