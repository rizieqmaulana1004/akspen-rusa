package app

// Novel likes + percentage rating (Maulana, 2026-12-13): a reader likes
// a novel (one row per user+novel in novel_likes, PK-enforced), and the
// displayed rating stays on the familiar 5-point scale:
// like_rating = likes_count / reads_count * 5 (92% likes => 4.6),
// capped at 5, null when reads_count = 0. rating_percent carries the
// same ratio as a percentage (capped at 100, likewise null).
// likes_count = novels.base_likes (legacy/imported likes with no user
// row, see migration 000013) + count(novel_likes). The legacy
// rating_avg column is untouched.
//
// Like/unlike are idempotent: POST twice counts once, DELETE of a
// not-liked novel is a no-op success. Both return the fresh
// {likes_count, liked_by_me, rating_percent, like_rating} so the UI can update in
// place without a refetch.

import (
	"errors"
	"math"
	"net/http"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"
)

// ratingPercent is likes/reads as a percentage rounded to one decimal,
// capped at 100 (likes can exceed reads: base_likes plus real likes,
// or a like before any counted read). Nil when reads = 0.
func ratingPercent(likes, reads int64) *float64 {
	if reads <= 0 {
		return nil
	}
	p := math.Min(100, float64(likes)/float64(reads)*100)
	p = math.Round(p*10) / 10
	return &p
}

// likeRating is the same likes/reads ratio on the 5-point scale
// (92% => 4.6), rounded to two decimals, capped at 5, nil when
// reads = 0.
func likeRating(likes, reads int64) *float64 {
	if reads <= 0 {
		return nil
	}
	p := math.Min(5, float64(likes)/float64(reads)*5)
	p = math.Round(p*100) / 100
	return &p
}

// likeNovel records the caller's like. Idempotent via the
// (user_id, novel_id) PK + ON CONFLICT DO NOTHING, in one statement so
// an unknown slug is a clean 404 and the returned count already
// includes this like.
func (s *server) likeNovel(w http.ResponseWriter, r *http.Request) {
	s.setNovelLike(w, r, true)
}

// unlikeNovel removes the caller's like; unliking a novel the caller
// never liked is still a success with the current count.
func (s *server) unlikeNovel(w http.ResponseWriter, r *http.Request) {
	s.setNovelLike(w, r, false)
}

func (s *server) setNovelLike(w http.ResponseWriter, r *http.Request, like bool) {
	u, _ := userFromContext(r.Context())
	slug := chi.URLParam(r, "slug")
	// Unaccepted fanfic cannot be liked by the public (clean 404).
	if _, authorID, visible, found, err := s.novelVisibility(r, slug); err != nil {
		s.serverError(w, err)
		return
	} else if !found || !visible {
		writeError(w, http.StatusNotFound, "novel_not_found")
		return
	} else if like && authorID == u.ID {
		// The rating is likes/readers: an author liking their own
		// novel inflates it without a reader behind it.
		writeError(w, http.StatusForbidden, "own_novel")
		return
	}
	// The CTE resolves the novel (no row => 404) and applies the
	// insert/delete. The main SELECT shares the statement snapshot, so
	// it does NOT see the CTE's change in novel_likes — the count is
	// adjusted by whether RETURNING produced a row (this request
	// actually inserted/deleted, vs. an idempotent no-op).
	mutate := `INSERT INTO novel_likes (user_id, novel_id)
		SELECT $1, id FROM n ON CONFLICT DO NOTHING`
	if !like {
		mutate = `DELETE FROM novel_likes
			WHERE user_id = $1 AND novel_id = (SELECT id FROM n)`
	}
	var likes, reads int64
	var changed bool
	err := s.pool.QueryRow(r.Context(), `
		WITH n AS (SELECT id, base_likes, reads_count FROM novels WHERE slug = $2),
		     m AS (`+mutate+` RETURNING novel_id)
		SELECT n.base_likes + (SELECT COUNT(*) FROM novel_likes WHERE novel_id = n.id),
		       n.reads_count,
		       EXISTS (SELECT 1 FROM m)
		  FROM n`, u.ID, slug).Scan(&likes, &reads, &changed)
	if changed && like {
		likes++
	} else if changed {
		likes--
	}
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "novel_not_found")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"likes_count":    likes,
		"liked_by_me":    like,
		"rating_percent": ratingPercent(likes, reads),
		"like_rating":    likeRating(likes, reads),
	})
}
