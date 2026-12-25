package app

// Anti-tuba detector (Maulana, 2026-12-16): reciprocal reading
// between creators — "tukar baca antar penulis". A book whose
// readers / coin income come overwhelmingly from other creator
// accounts (e.g. ~100 readers who are on average creators, authors
// unlocking each other's chapters in a ring) is flagged for staff
// review with the ratio evidence. Detection NEVER bans, throttles,
// or holds rewards by itself: admin/super-admin decide punishment
// from the queue, like every other detector here.
//
// "Creator" follows the registration account_type (000059) plus
// the existing classification fallback: role author, or a reader
// account that actually publishes novels. Staff never count.
//
// Window is 30 days. Readers = distinct accounts that unlocked a
// chapter, ran a heartbeat reading session, or finished >=80% of
// a chapter of the author. Income = chapter_unlocks
// price_paid_coins (the author's revenue share is proportional,
// so the creator share of gross unlock coins is the creator
// share of income).

import (
	"context"
	"encoding/json"
	"fmt"
	"sort"
)

const reciprocalWindowDays = 30

// creatorUserPredicateSQL reports whether user alias x classifies
// as a creator (account_type first, legacy/activity fallback).
// Staff are excluded by the caller where needed.
func creatorUserPredicateSQL(x string) string {
	return "(" + x + ".account_type = 'creator' OR " + x + ".role = 'author'" +
		" OR EXISTS (SELECT 1 FROM novels nv WHERE nv.author_id = " + x + ".id" +
		" AND nv.deleted_at IS NULL))"
}

type reciprocalMetrics struct {
	AuthorID            string
	UniqueReaders       int
	CreatorReaders      int
	UniqueUnlockers     int
	CreatorUnlockers    int
	UnlockCoinsTotal    int64
	UnlockCoinsCreators int64
	ReciprocalPairs     int
	ReciprocalIDs       []string
}

func (m reciprocalMetrics) creatorReaderPercent() float64 {
	if m.UniqueReaders == 0 {
		return 0
	}
	return float64(m.CreatorReaders) * 100 / float64(m.UniqueReaders)
}

func (m reciprocalMetrics) creatorIncomePercent() float64 {
	if m.UnlockCoinsTotal == 0 {
		return 0
	}
	return float64(m.UnlockCoinsCreators) * 100 / float64(m.UnlockCoinsTotal)
}

// reciprocalReadingVerdict is the pure threshold/score rule,
// unit-tested without a database. Any one pattern flags:
//
//   - broad creator audience: >=20 unique readers, >=70% creators
//     (Maulana's ~100-readers-mostly-creators case lands here);
//   - creator-funded income: >=10 unlockers, >=8 of them
//     creators, >=80% of unlock coins from creators;
//   - reciprocal ring: >=10 readers, >=60% creators, >=5
//     creators who read this author AND are read back by them.
//
// A healthy book with a few author friends reading it stays far
// below every line. Score only orders the review queue.
func reciprocalReadingVerdict(m reciprocalMetrics) (bool, int) {
	readerPct := m.creatorReaderPercent()
	incomePct := m.creatorIncomePercent()
	flag := (m.UniqueReaders >= 20 && readerPct >= 70) ||
		(m.UniqueUnlockers >= 10 && m.CreatorUnlockers >= 8 &&
			incomePct >= 80) ||
		(m.UniqueReaders >= 10 && readerPct >= 60 &&
			m.ReciprocalPairs >= 5)
	if !flag {
		return false, 0
	}
	score := 40
	switch {
	case readerPct >= 90:
		score += 25
	case readerPct >= 80:
		score += 15
	case readerPct >= 70:
		score += 10
	}
	if incomePct >= 80 && m.UnlockCoinsTotal > 0 {
		score += 15
	}
	switch {
	case m.ReciprocalPairs >= 10:
		score += 15
	case m.ReciprocalPairs >= 5:
		score += 10
	case m.ReciprocalPairs >= 1:
		score += 5
	}
	switch {
	case m.UniqueReaders >= 100:
		score += 10
	case m.UniqueReaders >= 50:
		score += 5
	}
	if score > 95 {
		score = 95
	}
	return true, score
}

// scanReciprocalReading flags authors whose audience/income is
// dominated by other creators (anti-tuba). Flag-only: no ban, no
// throttle, no reward hold — staff decide from the queue.
func (s *server) scanReciprocalReading(ctx context.Context) int {
	rows, err := s.pool.Query(ctx, `
		WITH reader_events AS (
		  SELECT n.author_id, cu.user_id AS reader_id
		    FROM chapter_unlocks cu
		    JOIN chapters c ON c.id = cu.chapter_id
		    JOIN novels n ON n.id = c.novel_id
		   WHERE cu.created_at > now() - interval '30 days'
		     AND cu.user_id <> n.author_id
		  UNION
		  SELECT n.author_id, rs.user_id
		    FROM reading_sessions rs
		    JOIN chapters c ON c.id = rs.chapter_id
		    JOIN novels n ON n.id = c.novel_id
		   WHERE rs.started_at > now() - interval '30 days'
		     AND rs.heartbeat_count >= 2
		     AND rs.user_id <> n.author_id
		  UNION
		  SELECT n.author_id, rp.user_id
		    FROM reading_progress rp
		    JOIN chapters c ON c.id = rp.chapter_id
		    JOIN novels n ON n.id = c.novel_id
		   WHERE rp.updated_at > now() - interval '30 days'
		     AND rp.percent >= 80
		     AND rp.user_id <> n.author_id
		),
		reader_agg AS (
		  SELECT re.author_id,
		         COUNT(DISTINCT re.reader_id) AS unique_readers,
		         COUNT(DISTINCT re.reader_id) FILTER (
		           WHERE `+creatorUserPredicateSQL("ru")+`) AS creator_readers
		    FROM reader_events re
		    JOIN users ru ON ru.id = re.reader_id
		   WHERE ru.role NOT IN ('admin', 'super_admin')
		     AND ru.deleted_at IS NULL
		   GROUP BY re.author_id
		  HAVING COUNT(DISTINCT re.reader_id) >= 10
		),
		unlock_agg AS (
		  SELECT n.author_id,
		         COUNT(DISTINCT cu.user_id) AS unique_unlockers,
		         COUNT(DISTINCT cu.user_id) FILTER (
		           WHERE `+creatorUserPredicateSQL("uu")+`) AS creator_unlockers,
		         COALESCE(SUM(cu.price_paid_coins), 0) AS coins_total,
		         COALESCE(SUM(cu.price_paid_coins) FILTER (
		           WHERE `+creatorUserPredicateSQL("uu")+`), 0) AS coins_creators
		    FROM chapter_unlocks cu
		    JOIN chapters c ON c.id = cu.chapter_id
		    JOIN novels n ON n.id = c.novel_id
		    JOIN users uu ON uu.id = cu.user_id
		   WHERE cu.created_at > now() - interval '30 days'
		     AND cu.user_id <> n.author_id
		     AND uu.role NOT IN ('admin', 'super_admin')
		     AND uu.deleted_at IS NULL
		   GROUP BY n.author_id
		),
		reciprocal AS (
		  SELECT a.author_id,
		         COUNT(DISTINCT a.reader_id) AS pairs,
		         COALESCE(array_agg(DISTINCT a.reader_id::text),
		                  '{}') AS partner_ids
		    FROM reader_events a
		    JOIN reader_events b
		      ON b.author_id = a.reader_id
		     AND b.reader_id = a.author_id
		   GROUP BY a.author_id
		)
		SELECT ra.author_id::text, ra.unique_readers, ra.creator_readers,
		       COALESCE(ua.unique_unlockers, 0),
		       COALESCE(ua.creator_unlockers, 0),
		       COALESCE(ua.coins_total, 0),
		       COALESCE(ua.coins_creators, 0),
		       COALESCE(rc.pairs, 0),
		       COALESCE(rc.partner_ids, '{}')
		  FROM reader_agg ra
		  JOIN users au ON au.id = ra.author_id
		  LEFT JOIN unlock_agg ua ON ua.author_id = ra.author_id
		  LEFT JOIN reciprocal rc ON rc.author_id = ra.author_id
		 WHERE au.role NOT IN ('admin', 'super_admin')
		   AND au.deleted_at IS NULL
		 LIMIT 500`)
	if err != nil {
		return 0
	}
	var candidates []reciprocalMetrics
	for rows.Next() {
		var m reciprocalMetrics
		if err := rows.Scan(&m.AuthorID, &m.UniqueReaders,
			&m.CreatorReaders, &m.UniqueUnlockers, &m.CreatorUnlockers,
			&m.UnlockCoinsTotal, &m.UnlockCoinsCreators,
			&m.ReciprocalPairs, &m.ReciprocalIDs); err != nil {
			continue
		}
		if ok, _ := reciprocalReadingVerdict(m); ok {
			candidates = append(candidates, m)
		}
	}
	rows.Close()
	if rows.Err() != nil || len(candidates) == 0 {
		return 0
	}

	created := 0
	for _, m := range candidates {
		_, score := reciprocalReadingVerdict(m)
		related := append([]string{}, m.ReciprocalIDs...)
		sort.Strings(related)
		if len(related) > 20 {
			related = related[:20]
		}
		evidence := map[string]any{
			"detector":                   "reciprocal_reading",
			"label_id":                   "Dugaan tukar baca antar-Penulis",
			"window_days":                reciprocalWindowDays,
			"unique_readers":             m.UniqueReaders,
			"creator_readers":            m.CreatorReaders,
			"creator_reader_percent":     roundPercent(m.creatorReaderPercent()),
			"unique_unlockers":           m.UniqueUnlockers,
			"creator_unlockers":          m.CreatorUnlockers,
			"unlock_coins_total":         m.UnlockCoinsTotal,
			"unlock_coins_from_creators": m.UnlockCoinsCreators,
			"creator_income_percent":     roundPercent(m.creatorIncomePercent()),
			"reciprocal_pairs":           m.ReciprocalPairs,
			"related_user_ids":           related,
			"novels":                     s.reciprocalNovelEvidence(ctx, m.AuthorID),
			"auto_action":                "none",
		}
		evidence["explanation_id"] = reciprocalExplanationID(m)
		if createAbuseFlag(ctx, poolExec{s}, m.AuthorID,
			"reciprocal_reading", score, evidence) {
			created++
		}
	}
	return created
}

// reciprocalNovelEvidence is the per-book breakdown behind an
// author flag: top novels by unique readers with creator share.
func (s *server) reciprocalNovelEvidence(ctx context.Context,
	authorID string) []map[string]any {
	rows, err := s.pool.Query(ctx, `
		WITH reader_events AS (
		  SELECT n.id AS novel_id, n.slug, cu.user_id AS reader_id
		    FROM chapter_unlocks cu
		    JOIN chapters c ON c.id = cu.chapter_id
		    JOIN novels n ON n.id = c.novel_id
		   WHERE n.author_id = $1
		     AND cu.created_at > now() - interval '30 days'
		     AND cu.user_id <> n.author_id
		  UNION
		  SELECT n.id, n.slug, rs.user_id
		    FROM reading_sessions rs
		    JOIN chapters c ON c.id = rs.chapter_id
		    JOIN novels n ON n.id = c.novel_id
		   WHERE n.author_id = $1
		     AND rs.started_at > now() - interval '30 days'
		     AND rs.heartbeat_count >= 2
		     AND rs.user_id <> n.author_id
		  UNION
		  SELECT n.id, n.slug, rp.user_id
		    FROM reading_progress rp
		    JOIN chapters c ON c.id = rp.chapter_id
		    JOIN novels n ON n.id = c.novel_id
		   WHERE n.author_id = $1
		     AND rp.updated_at > now() - interval '30 days'
		     AND rp.percent >= 80
		     AND rp.user_id <> n.author_id
		)
		SELECT re.slug,
		       COUNT(DISTINCT re.reader_id),
		       COUNT(DISTINCT re.reader_id) FILTER (
		         WHERE `+creatorUserPredicateSQL("ru")+`)
		  FROM reader_events re
		  JOIN users ru ON ru.id = re.reader_id
		 WHERE ru.role NOT IN ('admin', 'super_admin')
		   AND ru.deleted_at IS NULL
		 GROUP BY re.novel_id, re.slug
		 ORDER BY COUNT(DISTINCT re.reader_id) DESC
		 LIMIT 3`, authorID)
	if err != nil {
		return []map[string]any{}
	}
	defer rows.Close()
	out := []map[string]any{}
	for rows.Next() {
		var slug string
		var readers, creators int
		if err := rows.Scan(&slug, &readers, &creators); err != nil {
			continue
		}
		pct := 0.0
		if readers > 0 {
			pct = float64(creators) * 100 / float64(readers)
		}
		out = append(out, map[string]any{
			"novel_slug": slug, "unique_readers": readers,
			"creator_readers":        creators,
			"creator_reader_percent": roundPercent(pct),
		})
	}
	return out
}

func roundPercent(p float64) float64 {
	return float64(int(p*10+0.5)) / 10
}

// reciprocalExplanationID is the staff-facing Indonesian summary
// stored in evidence so the console never has to guess what the
// numbers mean.
func reciprocalExplanationID(m reciprocalMetrics) string {
	return fmt.Sprintf(
		"Dalam %d hari terakhir, %d dari %d Pembaca unik (%.1f%%) "+
			"adalah akun Kreator, dan %.1f%% Koin Buka Bab berasal dari "+
			"Kreator (%d dari %d Koin). Ada %d pasangan timbal balik "+
			"(Kreator yang membaca Penulis ini dan dibaca kembali). "+
			"Dugaan tukar baca antar-Penulis. Periksa manual; "+
			"tidak ada hukuman otomatis.",
		reciprocalWindowDays, m.CreatorReaders, m.UniqueReaders,
		m.creatorReaderPercent(), m.creatorIncomePercent(),
		m.UnlockCoinsCreators, m.UnlockCoinsTotal, m.ReciprocalPairs)
}

// flagReasonLabelID is the Indonesian console label per flag
// reason (backend-owned so every client shows the same words).
func flagReasonLabelID(reason string) string {
	switch reason {
	case "reciprocal_reading":
		return "Dugaan tukar baca antar-Penulis"
	case "multi_account":
		return "Dugaan multi-akun"
	case "device_sharing":
		return "Perangkat dipakai banyak akun"
	case "identity_match":
		return "Identitas/tujuan pembayaran sama"
	case "referral_farming":
		return "Dugaan penyalahgunaan undangan"
	case "coin_farming":
		return "Dugaan pengumpulan Koin tidak wajar"
	case "like_manipulation":
		return "Dugaan manipulasi tanda suka"
	case "rating_manipulation":
		return "Dugaan manipulasi rating"
	case "scraper_bot":
		return "Dugaan scraper/bot"
	case "bot_activity":
		return "Aktivitas mirip bot"
	case "impossible_reading":
		return "Kecepatan baca tidak wajar"
	case "plagiarism":
		return "Dugaan plagiarisme"
	case "account_cluster":
		return "Klaster akun baru satu perangkat/IP"
	case "behavior":
		return "Perilaku pengumpulan hadiah tidak wajar"
	case "velocity", "network", "replay":
		return "Pola akses tidak wajar"
	case "manual":
		return "Tanda manual admin"
	}
	return reason
}

// flagExplanationID pulls the stored Indonesian explanation from
// evidence when the detector wrote one.
func flagExplanationID(evidence []byte) string {
	var ev struct {
		ExplanationID string `json:"explanation_id"`
	}
	if json.Unmarshal(evidence, &ev) == nil {
		return ev.ExplanationID
	}
	return ""
}
