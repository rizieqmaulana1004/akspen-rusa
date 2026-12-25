package app

// Purchased-chapter protection (backend area A).
//
// A chapter readers have paid to unlock (rows in chapter_unlocks) must
// not be pulled out from under them: unpublishing it, bulk-scheduling
// it into the future, changing its lock/price, or emptying its content
// would take away something already bought. Those changes are blocked
// with 409 chapter_has_unlocks (the same code deleteChapter already
// uses). A refund path (refund every unlocker price_paid_coins, claw
// back splits, then allow) is deliberately NOT implemented here: split
// clawback can drive author/worker balances negative, so it needs a
// product decision first. Until then, block.
//
// The chapter-mutation handlers live in files owned by other areas
// (editChapter in marketplace.go, bulkChapters/restoreChapterVersion/
// findReplace in studio_tools.go, deleteChapter in studio.go), so this
// file provides the guard for them to call inside their transaction,
// after locking the chapter row(s) FOR UPDATE (the unlock path takes
// the same lock, so guard-vs-unlock races serialise):
//
//	// editChapter (marketplace.go), before applying the UPDATE,
//	// when body unpublishes / reschedules into the future / changes
//	// is_locked or unlock_cost_coins / empties the body:
//	if err := guardPurchasedChapter(ctx, tx, chapterID); err != nil {
//	    if errors.Is(err, errChapterHasUnlocks) {
//	        writeError(w, http.StatusConflict, "chapter_has_unlocks")
//	        return
//	    }
//	    s.serverError(w, err); return
//	}
//
//	// bulkChapters (studio_tools.go), for action "draft" or
//	// "schedule" (both take a live chapter away from buyers):
//	if err := guardPurchasedChapters(ctx, tx, body.IDs); ... same mapping
//
//	// restoreChapterVersion / findReplace: guard when the restored /
//	// replaced body empties the chapter (chapterBodyEmptied below).
//
// Normal content edits (fixing typos, rewriting a paragraph) stay
// allowed: only removal/emptying and commercial-term changes block.

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/jackc/pgx/v5"

	"novelovia/backend/internal/config"
)

// errChapterHasUnlocks means the chapter has paying readers and the
// requested change is blocked (map to 409 chapter_has_unlocks).
var errChapterHasUnlocks = errors.New("chapter has unlocks")

// minChapterPublishWords is the word floor for a published
// chapter (Maulana: minimum 700 words per chapter since
// 2026-12-16, lowered from 1,000; prolog/epilog included).
// Drafts may be shorter. The gate runs on the transition into
// published/scheduled AND on every later body edit of a chapter
// that stays published (live or scheduled): shrinking a live
// chapter under the floor is rejected on every path (direct
// edit, editor suggestion, find & replace, version restore,
// bulk/schedule, translator milestone). A legacy live chapter
// already under the floor is never pulled back, and edits that
// touch neither body nor publication state (title, price, note)
// stay open; any body change must land at or above the floor.
// A zero config value (handlers built without config.Load) still
// gets the default, so the rule cannot silently vanish.
func (s *server) minChapterPublishWords() int {
	if s.cfg.MinChapterWords > 0 {
		return s.cfg.MinChapterWords
	}
	return config.DefaultMinChapterWords
}

// chapterPublishWordsOK counts body words the same way word_count
// is stored and reports whether they clear the publish floor.
func chapterPublishWordsOK(body string, min int) (words int, ok bool) {
	words = countChapterWords(body)
	return words, words >= min
}

// writeChapterTooShort sends 400 chapter_too_short with the counts
// the editor needs to show "kurang N kata lagi" without guessing.
// The human message carries the same counts, so a client that only
// surfaces `message` still tells the author exactly how far short
// the chapter is (and that nothing was saved).
func writeChapterTooShort(w http.ResponseWriter, words, min int) {
	writeErrorFields(w, http.StatusBadRequest, "chapter_too_short",
		map[string]any{
			"message": fmt.Sprintf(
				"Bab ini %d kata dari minimal %d kata, kurang %d kata. "+
					"Perubahan belum disimpan.",
				words, min, min-words),
			"word_count":    words,
			"min_words":     min,
			"missing_words": min - words,
		})
}

// guardPurchasedChapter returns errChapterHasUnlocks when the chapter
// has any chapter_unlocks rows. Call inside the mutation transaction
// with the chapter row locked FOR UPDATE.
func guardPurchasedChapter(ctx context.Context, tx pgx.Tx, chapterID string) error {
	var has bool
	if err := tx.QueryRow(ctx,
		`SELECT EXISTS (SELECT 1 FROM chapter_unlocks WHERE chapter_id = $1)`,
		chapterID).Scan(&has); err != nil {
		return err
	}
	if has {
		return errChapterHasUnlocks
	}
	return nil
}

// guardPurchasedChapters is guardPurchasedChapter for a bulk action:
// blocked when ANY of the chapters has paying readers (all-or-nothing,
// matching bulkChapters semantics).
func guardPurchasedChapters(ctx context.Context, tx pgx.Tx, chapterIDs []string) error {
	if len(chapterIDs) == 0 {
		return nil
	}
	var has bool
	if err := tx.QueryRow(ctx,
		`SELECT EXISTS (SELECT 1 FROM chapter_unlocks
		                 WHERE chapter_id = ANY($1::uuid[]))`,
		chapterIDs).Scan(&has); err != nil {
		return err
	}
	if has {
		return errChapterHasUnlocks
	}
	return nil
}

// chapterBodyEmptied reports whether replacing oldBody with newBody
// empties the chapter a reader paid for: the new body is blank, or it
// shrinks to under a tenth of the old length (bait-and-switch stub).
// Ordinary edits and rewrites of comparable length return false.
func chapterBodyEmptied(oldBody, newBody string) bool {
	oldTrimmed := strings.TrimSpace(oldBody)
	if oldTrimmed == "" {
		return false
	}
	newTrimmed := strings.TrimSpace(newBody)
	if newTrimmed == "" {
		return true
	}
	return utf8.RuneCountInString(newTrimmed)*10 < utf8.RuneCountInString(oldTrimmed)
}

// publishedChapterEditWordsOK is the word-floor gate for the
// body-rewriting paths that keep a chapter's publication state
// (version restore, find & replace, accepting editor
// suggestions — singly or accept-all). A published chapter —
// already live or scheduled to go live — may not be edited under
// the floor through any of them; drafts stay free to be short.
// A no-op rewrite (newBody identical to oldBody, e.g. restoring
// the current text or a same-text replacement) is not an edit
// into shortness, so a legacy short live chapter is not frozen
// by it; the first real body change must clear the floor.
func (s *server) publishedChapterEditWordsOK(published bool, oldBody, newBody string) (words, min int, ok bool) {
	min = s.minChapterPublishWords()
	words = countChapterWords(newBody)
	if !published || newBody == oldBody {
		return words, min, true
	}
	return words, min, words >= min
}

// chapterEditWordsOK is the same gate for editChapter, where one
// request can change body and publication state together. The
// floor applies whenever the result stays published and the
// request either moves the chapter into published/scheduled
// (draft or scheduled chapter publishing, scheduling, or being
// edited while scheduled), moves a live chapter back into a
// future schedule, or changes the body of a live chapter.
// Unpublishing to draft in the same edit is exempt (the result
// is a draft; republishing re-checks), as are non-body edits
// (title/price/note) on an already-live chapter.
func (s *server) chapterEditWordsOK(cur, result chapterSchedule, curBody, resultBody string, now time.Time) (words, min int, ok bool) {
	min = s.minChapterPublishWords()
	words = countChapterWords(resultBody)
	if !result.published || words >= min {
		return words, min, true
	}
	gateApplies := !cur.liveVisible(now) || // into published/scheduled, or editing while scheduled
		resultBody != curBody || // body edit on a live chapter
		!result.liveVisible(now) // live chapter pushed back into a future schedule
	return words, min, !gateApplies
}
