package app

// Reader audiobook player backend:
//
//   - GET /novels/{slug}/audiobook            (auth) accepted audio
//     chapters for the novel with per-chapter locked/entitled flags.
//     audio_url is present ONLY for chapters the caller may listen
//     to; a locked, unentitled chapter leaks no URL and no bytes.
//   - GET /novels/{slug}/audiobook/{number}/audio (auth) range
//     streaming of the accepted delivery, same entitlement rule as
//     chapter text: free chapter, existing chapter_unlocks row, the
//     novel's author, or staff. Everyone else gets 403
//     chapter_locked with zero audio bytes.
//
// Source data is the existing studio pipeline: audiobook_projects
// (per novel) + audiobook_deliveries (status='accepted', audio file
// on disk under audioDir(), random name — see voice_deliveries.go).
// Cancelled projects never serve reader audio; a chapter with no
// matching published chapter row is fail-closed (not listed, 404).
// If several projects delivered the same chapter (re-record, another
// language), the most recently reviewed accepted delivery wins.

import (
	"errors"
	"net/http"
	"os"
	"path/filepath"
	"strconv"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"
)

// audioEntitlement is the pure listening predicate, mirroring
// getChapterContent: paywalled = is_locked OR priced (fail-closed,
// migration 000024), and only an unlock, the author, or staff pass
// a paywall. Unit-tested without a DB.
type audioEntitlement struct {
	IsLocked      bool
	UnlockCost    int
	Unlocked      bool
	IsNovelAuthor bool
	IsStaff       bool
}

func (e audioEntitlement) locked() bool { return e.IsLocked || e.UnlockCost > 0 }

func (e audioEntitlement) entitled() bool {
	if e.IsNovelAuthor || e.IsStaff || e.Unlocked {
		return true
	}
	return !e.locked()
}

type audiobookChapter struct {
	ChapterNumber   int    `json:"chapter_number"`
	ChapterID       string `json:"chapter_id"`
	Title           string `json:"title"`
	DurationSeconds int    `json:"duration_seconds"`
	Locked          bool   `json:"locked"`
	UnlockCostCoins int    `json:"unlock_cost_coins"`
	Entitled        bool   `json:"entitled"`
	// AudioURL is nil unless Entitled — locked audio is never
	// addressable by a caller without entitlement. It is an
	// authenticated API path (Bearer token required), not a
	// public file URL.
	AudioURL *string `json:"audio_url"`
}

// audiobookNovel resolves slug under the same visibility rule as
// chapter content (public + accepted fanfic, or author, original
// fanfic author, staff). ok=false after writing 404.
func (s *server) audiobookNovel(w http.ResponseWriter, r *http.Request, u user) (novelID, slug, title, authorID string, ok bool) {
	slug = chi.URLParam(r, "slug")
	var isAdult bool
	err := s.pool.QueryRow(r.Context(),
		`SELECT n.id::text, n.title, n.author_id::text,
		        `+adultNovelPredicate+`
		   FROM novels n
		   LEFT JOIN novels fo ON fo.id = n.fanfic_of_novel_id
		  WHERE n.slug = $1 AND n.deleted_at IS NULL
		    AND (n.takedown_at IS NULL OR n.author_id = $2
		         OR EXISTS (SELECT 1 FROM users su WHERE su.id = $2
		                      AND su.role IN ('admin', 'super_admin')))
		    AND ((n.is_public AND (n.fanfic_of_novel_id IS NULL
		                           OR n.fanfic_status = 'accepted'))
		         OR n.author_id = $2 OR fo.author_id = $2
		         OR EXISTS (SELECT 1 FROM users su WHERE su.id = $2
		                      AND su.role IN ('admin', 'super_admin')))`,
		slug, u.ID).Scan(&novelID, &title, &authorID, &isAdult)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "novel_not_found")
		return "", "", "", "", false
	}
	if err != nil {
		s.serverError(w, err)
		return "", "", "", "", false
	}
	if adultBlockedFor(isAdult, u.ShowAdultContent, authorID == u.ID, isAdmin(u)) {
		writeError(w, http.StatusForbidden, "adult_content_hidden")
		return "", "", "", "", false
	}
	return novelID, slug, title, authorID, true
}

// acceptedAudioQuery: one row per chapter number — the newest
// accepted delivery across the novel's non-cancelled projects,
// joined to the chapter row that carries the paywall. $1 novel id,
// $2 caller id, $3 chapter number (0 = all chapters).
const acceptedAudioQuery = `
	SELECT DISTINCT ON (d.chapter_number)
	       d.chapter_number, c.id::text, c.title, d.duration_seconds,
	       c.is_locked, c.unlock_cost_coins,
	       EXISTS (SELECT 1 FROM chapter_unlocks cu
	                WHERE cu.user_id = $2 AND cu.chapter_id = c.id),
	       d.audio_name
	  FROM audiobook_deliveries d
	  JOIN audiobook_projects p ON p.id = d.project_id
	  JOIN chapters c
	    ON c.novel_id = p.novel_id AND c.number = d.chapter_number
	 WHERE p.novel_id = $1
	   AND p.status <> 'cancelled'
   AND NOT EXISTS (SELECT 1 FROM content_moderation cm
                    WHERE cm.content_type = 'audiobook'
                      AND cm.content_id = p.id::text)
	   AND d.status = 'accepted'
	   AND c.is_published AND c.deleted_at IS NULL
	   AND (c.moderation_hidden_at IS NULL
	        OR EXISTS (SELECT 1 FROM novels n
	                    WHERE n.id = $1 AND n.author_id = $2)
	        OR EXISTS (SELECT 1 FROM users su WHERE su.id = $2
	                     AND su.role IN ('admin', 'super_admin')))
	   AND (c.scheduled_at IS NULL OR c.scheduled_at <= now()
	        OR EXISTS (SELECT 1 FROM novels n
	                    WHERE n.id = $1 AND n.author_id = $2)
	        OR EXISTS (SELECT 1 FROM users su WHERE su.id = $2
	                     AND su.role IN ('admin', 'super_admin')))
	   AND ($3 = 0 OR d.chapter_number = $3)
	 ORDER BY d.chapter_number ASC,
	          d.reviewed_at DESC NULLS LAST, d.submitted_at DESC`

type acceptedAudioRow struct {
	chapter   audiobookChapter
	audioName string
	ent       audioEntitlement
}

func scanAcceptedAudio(rows pgx.Rows, slug, authorID string, u user) ([]acceptedAudioRow, error) {
	out := []acceptedAudioRow{}
	for rows.Next() {
		var row acceptedAudioRow
		var unlocked bool
		if err := rows.Scan(&row.chapter.ChapterNumber,
			&row.chapter.ChapterID, &row.chapter.Title,
			&row.chapter.DurationSeconds,
			&row.ent.IsLocked, &row.ent.UnlockCost,
			&unlocked, &row.audioName); err != nil {
			return nil, err
		}
		row.ent.Unlocked = unlocked
		row.ent.IsNovelAuthor = authorID == u.ID
		row.ent.IsStaff = isAdmin(u)
		row.chapter.Locked = row.ent.locked()
		row.chapter.UnlockCostCoins = row.ent.UnlockCost
		row.chapter.Entitled = row.ent.entitled()
		if row.chapter.Entitled {
			url := "/api/v1/novels/" + slug + "/audiobook/" +
				strconv.Itoa(row.chapter.ChapterNumber) + "/audio"
			row.chapter.AudioURL = &url
		}
		out = append(out, row)
	}
	return out, rows.Err()
}

// listNovelAudiobook: GET /novels/{slug}/audiobook (auth).
func (s *server) listNovelAudiobook(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "private, no-store")
	u, _ := userFromContext(r.Context())
	novelID, slug, title, authorID, ok := s.audiobookNovel(w, r, u)
	if !ok {
		return
	}
	rows, err := s.pool.Query(r.Context(), acceptedAudioQuery,
		novelID, u.ID, 0)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer rows.Close()
	found, err := scanAcceptedAudio(rows, slug, authorID, u)
	if err != nil {
		s.serverError(w, err)
		return
	}
	chapters := make([]audiobookChapter, 0, len(found))
	for _, row := range found {
		chapters = append(chapters, row.chapter)
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"novel":    map[string]any{"slug": slug, "title": title},
		"chapters": chapters,
	})
}

// serveNovelAudiobookChapter: GET
// /novels/{slug}/audiobook/{number}/audio (auth, range streaming).
// Entitlement is checked BEFORE the file is opened; a locked,
// unentitled chapter returns 403 with no audio bytes.
func (s *server) serveNovelAudiobookChapter(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "private, no-store")
	u, _ := userFromContext(r.Context())
	number, err := strconv.Atoi(chi.URLParam(r, "number"))
	if err != nil || number < 1 {
		writeError(w, http.StatusNotFound, "chapter_not_found")
		return
	}
	novelID, slug, _, authorID, ok := s.audiobookNovel(w, r, u)
	if !ok {
		return
	}
	rows, err := s.pool.Query(r.Context(), acceptedAudioQuery,
		novelID, u.ID, number)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer rows.Close()
	found, err := scanAcceptedAudio(rows, slug, authorID, u)
	if err != nil {
		s.serverError(w, err)
		return
	}
	if len(found) == 0 {
		writeError(w, http.StatusNotFound, "audio_not_found")
		return
	}
	row := found[0]
	if !row.chapter.Entitled {
		writeErrorFields(w, http.StatusForbidden, "chapter_locked",
			map[string]any{
				"chapter_id":        row.chapter.ChapterID,
				"unlock_cost_coins": row.chapter.UnlockCostCoins,
			})
		return
	}
	if !audioNameRe.MatchString(row.audioName) {
		writeError(w, http.StatusNotFound, "audio_not_found")
		return
	}
	file, err := os.Open(filepath.Join(s.audioDir(), row.audioName))
	if err != nil {
		writeError(w, http.StatusNotFound, "audio_not_found")
		return
	}
	defer file.Close()
	info, err := file.Stat()
	if err != nil {
		s.serverError(w, err)
		return
	}
	extendAudioDeadlines(w)
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Header().Set("Content-Type", audioContentType(row.audioName))
	// ServeContent handles Range / If-Modified-Since; content type
	// is derived from the stored extension, never client input.
	http.ServeContent(w, r, row.audioName, info.ModTime(), file)
}
