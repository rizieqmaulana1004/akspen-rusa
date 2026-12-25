package app

// Plagiarism cases (migration 000052): automatic similarity
// detection at publish time + original-author claims, staff review,
// takedown, and earnings redirect to the original author.
//
// How it works:
//   - Publishing a chapter (createChapter) fingerprints it (sampled
//     8-word shingles, abuse.go) and compares it against fingerprinted
//     chapters of OTHER authors. A match over the threshold opens a
//     review case with evidence (chapter pair, similarity, shared
//     shingles, capped overlap excerpts) and an abuse-queue flag.
//     Publishing is NEVER blocked and similarity is NEVER a verdict:
//     staff decide confirmed/rejected with a reason, audit-logged.
//   - A scheduled monitor (ticker, default every 6h, env-configurable
//     and off-able — see loadPlagiarismMonitorSettings) plus the
//     staff abuse/manual scans run the same comparison over all
//     chapter pairs, covering publish paths without a hook here
//     (edit/bulk/scheduled go-live) and sweeping redirect debt.

//   - A logged-in user who claims to be the original author files a
//     claim against a novel (link/quote/original novel on platform);
//     it lands in the same case queue.
//   - Detection NEVER acts on its own: no auto-takedown, no
//     auto-redirect, no warning/suspension. Every action happens
//     only through an admin decision with a reason, audit-logged.
//   - On an admin "confirmed" decision (reason required): the
//     plagiarist's writer-share
//     earnings from that novel are clawed back as far as their
//     balance allows and credited to the original author; the novel
//     is taken down only if the admin explicitly asks for it in the
//     same decision (takedown_novel=true) or via the takedown
//     endpoint. The rest
//     is recorded as debt on the case and swept later from future
//     balance/earnings (admin endpoint + abuse scan) — balances
//     never go silently negative and no coins are minted: the
//     original author is credited exactly what was clawed back.
//
// False-positive guards: same author, seed/demo novels (is_dev_seed),
// licensed fanfic vs its original, and translation pairs are excluded
// from auto-detection. Checked 2026-12-15: the 000002 seed catalogue
// is 7 distinct authors with short original chapters (not public-
// domain classics), and dev-seed novels carry is_dev_seed. There is
// no public-domain flag on novels yet, so two uploads of the same
// public-domain classic WILL open a case for staff to reject.
//
// Honest limits:
//   - Similarity only sees works on this platform, and only verbatim
//     overlap (sampled 8-word shingles): paraphrase, translation of a
//     stolen work, and heavily edited copies are not detected.
//   - Off-platform originals need a logged-in claimant; there is no
//     anonymous external report form, and staff verify ownership
//     from claimant evidence — the platform cannot prove it.
//   - Redirect covers the plagiarist's writer share of unlock
//     revenue_share. Platform fee, translator/editor/voice shares
//     (real work by third parties), escrow/retainer income, and
//     dispute-held coins are not redirected.
//   - Future earnings stop only if the admin takes the novel down;
//     if staff keep a confirmed novel up, redirect happens per
//     sweep (admin action or scheduled scan), not inside the unlock
//     split itself.
//   - Recorded debt does not yet block the payout queue (payout
//     engine is not live); sweeps are the collection mechanism.

import (
	"context"
	"encoding/json"
	"errors"
	"log"
	"net/http"
	"os"
	"sort"
	"strconv"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"

	"novelovia/backend/internal/coins"
)

const (
	// Auto-detection threshold. Shingles are sampled 1-in-16, so 8
	// shared sampled shingles ≈ 128 words of exact 8-word sequences
	// in common, and containment similarity (shared / smaller
	// chapter's sampled count) >= 0.20 means at least a fifth of the
	// shorter chapter appears verbatim in the other. Both chapters
	// need >= 8 sampled shingles (≈128+ words) so short seed/boiler-
	// plate chapters cannot match. Deliberately review-oriented:
	// a false positive costs staff a glance, a miss costs the
	// original author their income.
	plagiarismMinSharedShingles = 8
	plagiarismMinSimilarity     = 0.20
	plagiarismMinSampled        = 8

	plagiarismMaxExcerpts     = 3
	plagiarismExcerptMaxWords = 40
	plagiarismMinRunWords     = 12

	plagiarismMaxOpenClaims = 5
)

// plagiarismMatch is one detected chapter pair above threshold.
type plagiarismMatch struct {
	source           string // auto_publish | auto_scan
	accusedNovelID   string
	accusedChapterID string
	accusedAuthorID  string
	accusedSlug      string
	accusedNumber    int
	sourceNovelID    string
	sourceChapterID  string
	sourceAuthorID   string
	sourceSlug       string
	sourceNumber     int
	sharedShingles   int
	accusedSampled   int
	sourceSampled    int
	similarity       float64
	accusedBody      string
	sourceBody       string
}

// recordPlagiarismMatch opens a review case (+ abuse flag) for one
// detected pair. Deduped by the auto-pair unique index: publish hook
// and scan, or a staff rejection, can never reopen the same pair.
// Returns whether a case / flag was newly created.
func (s *server) recordPlagiarismMatch(ctx context.Context, m plagiarismMatch) (caseCreated, flagCreated bool) {
	evidence := map[string]any{
		"detector":        "shingle_similarity",
		"similarity":      m.similarity,
		"shared_shingles": m.sharedShingles,
		"accused_sampled": m.accusedSampled,
		"source_sampled":  m.sourceSampled,
		"accused_novel":   m.accusedSlug,
		"accused_chapter": m.accusedNumber,
		"source_novel":    m.sourceSlug,
		"source_chapter":  m.sourceNumber,
		"overlap_excerpts": overlappingExcerpts(m.accusedBody, m.sourceBody,
			plagiarismMaxExcerpts, plagiarismExcerptMaxWords),
		"threshold": map[string]any{
			"min_shared_shingles": plagiarismMinSharedShingles,
			"min_similarity":      plagiarismMinSimilarity,
		},
	}
	raw, _ := json.Marshal(evidence)
	var caseID string
	err := s.pool.QueryRow(ctx,
		`INSERT INTO plagiarism_cases
		   (source, accused_novel_id, accused_chapter_id, accused_author_id,
		    source_novel_id, source_chapter_id, original_author_id,
		    similarity, shared_shingles, evidence)
		 VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb)
		 ON CONFLICT DO NOTHING
		 RETURNING id::text`,
		m.source, m.accusedNovelID, m.accusedChapterID, m.accusedAuthorID,
		m.sourceNovelID, m.sourceChapterID, m.sourceAuthorID,
		m.similarity, m.sharedShingles, string(raw)).Scan(&caseID)
	if errors.Is(err, pgx.ErrNoRows) {
		return false, false // pair already has a case (any status)
	}
	if err != nil {
		log.Printf("novelovia: plagiarism case insert: %v", err)
		return false, false
	}
	score := int(40 + m.similarity*60)
	if score > 100 {
		score = 100
	}
	evidence["case_id"] = caseID
	flagCreated = createAbuseFlag(ctx, poolExec{s}, m.accusedAuthorID,
		"plagiarism", score, evidence)
	return true, flagCreated
}

// plagiarismPairExclusions is the shared SQL fragment excluding
// pairs that must never auto-flag: same author (checked by caller
// aliases na/nb), seed/demo novels, licensed fanfic vs its original
// (either direction), and translation pairs (a translation vs its
// source, or two translations of one source). Aliases: na = accused
// novel, nb = source novel.
const plagiarismPairExclusions = `
  AND na.id <> nb.id
  AND na.author_id <> nb.author_id
  AND NOT na.is_dev_seed AND NOT nb.is_dev_seed
  AND na.deleted_at IS NULL AND nb.deleted_at IS NULL
  AND NOT (na.fanfic_of_novel_id = nb.id AND na.fanfic_status = 'accepted')
  AND NOT (nb.fanfic_of_novel_id = na.id AND nb.fanfic_status = 'accepted')
  AND NOT (na.original_novel_id IS NOT NULL AND na.original_novel_id = nb.id)
  AND NOT (nb.original_novel_id IS NOT NULL AND nb.original_novel_id = na.id)
  AND NOT (na.original_novel_id IS NOT NULL
           AND na.original_novel_id = nb.original_novel_id)`

// checkPlagiarismOnPublish fingerprints a freshly published chapter
// and opens review cases for any chapter of another author it
// overlaps above threshold. Best-effort by design: it runs after the
// publish commit and must never fail or block publishing — errors
// are logged and the staff scan remains the backstop.
func (s *server) checkPlagiarismOnPublish(ctx context.Context, chapterID string) {
	// WithoutCancel: detection must finish even if the publishing
	// client disconnects or the request deadline fires.
	ctx, cancel := context.WithTimeout(
		context.WithoutCancel(ctx), 30*time.Second)
	defer cancel()
	var accusedBody, accusedNovelID, accusedAuthorID, accusedSlug string
	var accusedNumber int
	var accusedPublished, accusedSeed bool
	err := s.pool.QueryRow(ctx,
		`SELECT c.body, c.number, c.is_published, n.id::text,
		        n.author_id::text, n.slug, n.is_dev_seed
		   FROM chapters c JOIN novels n ON n.id = c.novel_id
		  WHERE c.id = $1 AND c.deleted_at IS NULL`, chapterID).
		Scan(&accusedBody, &accusedNumber, &accusedPublished,
			&accusedNovelID, &accusedAuthorID, &accusedSlug, &accusedSeed)
	if err != nil || !accusedPublished || accusedSeed {
		return
	}
	s.fingerprintChapter(ctx, chapterID, accusedBody)
	var accusedSampled int
	if err := s.pool.QueryRow(ctx,
		`SELECT COUNT(*) FROM chapter_fingerprints WHERE chapter_id = $1`,
		chapterID).Scan(&accusedSampled); err != nil ||
		accusedSampled < plagiarismMinSampled {
		return
	}
	rows, err := s.pool.Query(ctx,
		`SELECT cb.id::text, cb.number, cb.body, nb.id::text, nb.slug,
		        nb.author_id::text, s.shared,
		        (SELECT COUNT(*) FROM chapter_fingerprints f
		          WHERE f.chapter_id = cb.id) AS source_sampled
		   FROM (
		     SELECT f.chapter_id, COUNT(*) AS shared
		       FROM chapter_fingerprints f
		       JOIN chapter_fingerprints mine
		         ON mine.shingle_hash = f.shingle_hash
		        AND mine.chapter_id = $1
		      WHERE f.chapter_id <> $1
		      GROUP BY f.chapter_id
		     HAVING COUNT(*) >= $2
		   ) s
		   JOIN chapters cb ON cb.id = s.chapter_id
		   JOIN novels nb ON nb.id = cb.novel_id
		   JOIN novels na ON na.id = $3
		  WHERE cb.is_published AND cb.deleted_at IS NULL`+
			plagiarismPairExclusions+`
		  ORDER BY s.shared DESC
		  LIMIT 20`,
		chapterID, plagiarismMinSharedShingles, accusedNovelID)
	if err != nil {
		log.Printf("novelovia: plagiarism publish check: %v", err)
		return
	}
	defer rows.Close()
	matches := []plagiarismMatch{}
	for rows.Next() {
		m := plagiarismMatch{
			source: "auto_publish", accusedNovelID: accusedNovelID,
			accusedChapterID: chapterID, accusedAuthorID: accusedAuthorID,
			accusedSlug: accusedSlug, accusedNumber: accusedNumber,
			accusedSampled: accusedSampled, accusedBody: accusedBody,
		}
		if err := rows.Scan(&m.sourceChapterID, &m.sourceNumber,
			&m.sourceBody, &m.sourceNovelID, &m.sourceSlug,
			&m.sourceAuthorID, &m.sharedShingles, &m.sourceSampled); err != nil {
			continue
		}
		matches = append(matches, m)
	}
	if err := rows.Err(); err != nil {
		log.Printf("novelovia: plagiarism publish check: %v", err)
		return
	}
	for _, m := range matches {
		if m.sourceSampled < plagiarismMinSampled {
			continue
		}
		m.similarity = float64(m.sharedShingles) /
			float64(min(m.accusedSampled, m.sourceSampled))
		if m.similarity < plagiarismMinSimilarity {
			continue
		}
		s.recordPlagiarismMatch(ctx, m)
	}
}

// normalizeWord folds a word for overlap matching: lowercase, letters
// and digits only (punctuation/quotes dropped).
func normalizeWord(w string) string {
	var b strings.Builder
	for _, c := range strings.ToLower(w) {
		if unicode.IsLetter(c) || unicode.IsDigit(c) {
			b.WriteRune(c)
		}
	}
	return b.String()
}

// overlappingExcerpts returns up to maxExcerpts verbatim runs of at
// least plagiarismMinRunWords words shared by both bodies, longest
// first, each capped at maxWords words (from the accused text, so
// staff see exactly what was published). Evidence is deliberately
// capped: enough to judge, never a chapter copy.
func overlappingExcerpts(accusedBody, sourceBody string, maxExcerpts, maxWords int) []string {
	accusedWords := strings.Fields(accusedBody)
	sourceWords := strings.Fields(sourceBody)
	if len(accusedWords) > 60000 {
		accusedWords = accusedWords[:60000]
	}
	if len(sourceWords) > 60000 {
		sourceWords = sourceWords[:60000]
	}
	norm := func(words []string) []string {
		out := make([]string, len(words))
		for i, w := range words {
			out[i] = normalizeWord(w)
		}
		return out
	}
	accusedNorm, sourceNorm := norm(accusedWords), norm(sourceWords)
	const shingle = 8
	if len(accusedNorm) < shingle || len(sourceNorm) < shingle {
		return []string{}
	}
	sourceAt := map[string]int{}
	for i := 0; i+shingle <= len(sourceNorm); i++ {
		key := strings.Join(sourceNorm[i:i+shingle], " ")
		if _, ok := sourceAt[key]; !ok {
			sourceAt[key] = i
		}
	}
	type run struct{ start, length int }
	runs := []run{}
	for i := 0; i+shingle <= len(accusedNorm); {
		j, ok := sourceAt[strings.Join(accusedNorm[i:i+shingle], " ")]
		if !ok {
			i++
			continue
		}
		length := shingle
		for i+length < len(accusedNorm) && j+length < len(sourceNorm) &&
			accusedNorm[i+length] == sourceNorm[j+length] &&
			accusedNorm[i+length] != "" {
			length++
		}
		if length >= plagiarismMinRunWords {
			runs = append(runs, run{i, length})
			i += length
		} else {
			i++
		}
	}
	sort.Slice(runs, func(a, b int) bool { return runs[a].length > runs[b].length })
	out := []string{}
	for _, r := range runs {
		if len(out) >= maxExcerpts {
			break
		}
		n := min(r.length, maxWords)
		excerpt := strings.Join(accusedWords[r.start:r.start+n], " ")
		if r.length > n {
			excerpt += " …"
		}
		out = append(out, excerpt)
	}
	return out
}

// --- Case view ---------------------------------------------------------------

type plagiarismCase struct {
	ID                 string          `json:"id"`
	Source             string          `json:"source"`
	Status             string          `json:"status"`
	AccusedNovelID     string          `json:"accused_novel_id"`
	AccusedNovelSlug   string          `json:"accused_novel_slug"`
	AccusedNovelTitle  string          `json:"accused_novel_title"`
	AccusedChapterID   *string         `json:"accused_chapter_id"`
	AccusedChapterNum  *int            `json:"accused_chapter_number"`
	AccusedAuthorID    string          `json:"accused_author_id"`
	AccusedAuthorName  string          `json:"accused_author_name"`
	SourceNovelID      *string         `json:"source_novel_id"`
	SourceNovelSlug    *string         `json:"source_novel_slug"`
	SourceNovelTitle   *string         `json:"source_novel_title"`
	SourceChapterID    *string         `json:"source_chapter_id"`
	SourceChapterNum   *int            `json:"source_chapter_number"`
	OriginalAuthorID   *string         `json:"original_author_id"`
	OriginalAuthorName *string         `json:"original_author_name"`
	ClaimantID         *string         `json:"claimant_id"`
	ClaimantName       *string         `json:"claimant_name"`
	Similarity         *float64        `json:"similarity"`
	SharedShingles     int             `json:"shared_shingles"`
	Evidence           json.RawMessage `json:"evidence,omitempty"`
	DecisionReason     string          `json:"decision_reason"`
	DecidedBy          *string         `json:"decided_by"`
	DecidedAt          *time.Time      `json:"decided_at"`
	TakedownApplied    bool            `json:"takedown_applied"`
	EarningsTotalCoins int64           `json:"earnings_total_coins"`
	RedirectedCoins    int64           `json:"redirected_coins"`
	RedirectDebtCoins  int64           `json:"redirect_debt_coins"`
	CreatedAt          time.Time       `json:"created_at"`
	UpdatedAt          time.Time       `json:"updated_at"`
}

const plagiarismCaseSelect = `
	SELECT pc.id::text, pc.source, pc.status,
	       pc.accused_novel_id::text, an.slug, an.title,
	       pc.accused_chapter_id::text, ac.number,
	       pc.accused_author_id::text, au.display_name,
	       pc.source_novel_id::text, sn.slug, sn.title,
	       pc.source_chapter_id::text, sc.number,
	       pc.original_author_id::text, ou.display_name,
	       pc.claimant_id::text, cu.display_name,
	       pc.similarity::float8, pc.shared_shingles, pc.evidence,
	       pc.decision_reason, pc.decided_by::text, pc.decided_at,
	       pc.takedown_applied, pc.earnings_total_coins,
	       pc.redirected_coins, pc.redirect_debt_coins,
	       pc.created_at, pc.updated_at
	  FROM plagiarism_cases pc
	  JOIN novels an ON an.id = pc.accused_novel_id
	  JOIN users au ON au.id = pc.accused_author_id
	  LEFT JOIN chapters ac ON ac.id = pc.accused_chapter_id
	  LEFT JOIN novels sn ON sn.id = pc.source_novel_id
	  LEFT JOIN chapters sc ON sc.id = pc.source_chapter_id
	  LEFT JOIN users ou ON ou.id = pc.original_author_id
	  LEFT JOIN users cu ON cu.id = pc.claimant_id`

func scanPlagiarismCase(row pgx.Row) (plagiarismCase, error) {
	var c plagiarismCase
	err := row.Scan(&c.ID, &c.Source, &c.Status,
		&c.AccusedNovelID, &c.AccusedNovelSlug, &c.AccusedNovelTitle,
		&c.AccusedChapterID, &c.AccusedChapterNum,
		&c.AccusedAuthorID, &c.AccusedAuthorName,
		&c.SourceNovelID, &c.SourceNovelSlug, &c.SourceNovelTitle,
		&c.SourceChapterID, &c.SourceChapterNum,
		&c.OriginalAuthorID, &c.OriginalAuthorName,
		&c.ClaimantID, &c.ClaimantName,
		&c.Similarity, &c.SharedShingles, &c.Evidence,
		&c.DecisionReason, &c.DecidedBy, &c.DecidedAt,
		&c.TakedownApplied, &c.EarningsTotalCoins,
		&c.RedirectedCoins, &c.RedirectDebtCoins,
		&c.CreatedAt, &c.UpdatedAt)
	return c, err
}

func (s *server) plagiarismCaseByID(ctx context.Context, id string) (plagiarismCase, error) {
	return scanPlagiarismCase(s.pool.QueryRow(ctx,
		plagiarismCaseSelect+` WHERE pc.id = $1`, id))
}

// --- Original-author claim ---------------------------------------------------

type plagiarismClaimBody struct {
	OriginalWorkTitle string `json:"original_work_title"`
	OriginalWorkURL   string `json:"original_work_url"`
	OriginalNovelSlug string `json:"original_novel_slug"`
	Description       string `json:"description"`
	EvidenceExcerpt   string `json:"evidence_excerpt"`
}

// createPlagiarismClaim: POST /novels/{slug}/plagiarism-claims.
// A logged-in user claiming to be the original author files against
// a novel; the claim enters the same staff case queue as automatic
// detections. There is deliberately no anonymous external form:
// without an account there is nobody to credit a redirect to and no
// accountability for false claims — external authors register first.
func (s *server) createPlagiarismClaim(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	slug := chi.URLParam(r, "slug")
	var body plagiarismClaimBody
	if !decodeStrict(w, r, &body, 16384, false) {
		return
	}
	body.OriginalWorkTitle = strings.TrimSpace(body.OriginalWorkTitle)
	body.OriginalWorkURL = strings.TrimSpace(body.OriginalWorkURL)
	body.OriginalNovelSlug = strings.TrimSpace(body.OriginalNovelSlug)
	body.Description = strings.TrimSpace(body.Description)
	body.EvidenceExcerpt = strings.TrimSpace(body.EvidenceExcerpt)
	if utf8.RuneCountInString(body.OriginalWorkTitle) > 200 ||
		len(body.OriginalWorkURL) > 2048 ||
		utf8.RuneCountInString(body.OriginalNovelSlug) > 200 ||
		utf8.RuneCountInString(body.Description) < 20 ||
		utf8.RuneCountInString(body.Description) > 5000 ||
		utf8.RuneCountInString(body.EvidenceExcerpt) > 2000 ||
		(body.OriginalWorkURL == "" && body.OriginalNovelSlug == "" &&
			body.EvidenceExcerpt == "") ||
		(body.OriginalWorkURL != "" &&
			!strings.HasPrefix(body.OriginalWorkURL, "https://")) {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}
	ctx := r.Context()
	var novelID, authorID string
	err := s.pool.QueryRow(ctx,
		`SELECT id::text, author_id::text FROM novels
		  WHERE slug = $1 AND deleted_at IS NULL`, slug).
		Scan(&novelID, &authorID)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "novel_not_found")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	if authorID == u.ID {
		writeError(w, http.StatusBadRequest, "cannot_report_own_content")
		return
	}
	// Optional on-platform original: link it as the source work.
	// Ownership is NOT assumed from the slug — staff verify; the
	// claimant stays the presumptive redirect recipient until a
	// staff decision names a verified original_author_id.
	var sourceNovelID any
	ownedByClaimant := false
	if body.OriginalNovelSlug != "" {
		var srcID, srcAuthor string
		err := s.pool.QueryRow(ctx,
			`SELECT id::text, author_id::text FROM novels
			  WHERE slug = $1 AND deleted_at IS NULL`,
			body.OriginalNovelSlug).Scan(&srcID, &srcAuthor)
		if errors.Is(err, pgx.ErrNoRows) {
			writeError(w, http.StatusBadRequest, "invalid_body")
			return
		}
		if err != nil {
			s.serverError(w, err)
			return
		}
		sourceNovelID = srcID
		ownedByClaimant = srcAuthor == u.ID
	}
	var openClaims int
	if err := s.pool.QueryRow(ctx,
		`SELECT COUNT(*) FROM plagiarism_cases
		  WHERE claimant_id = $1 AND status IN ('open', 'reviewing')`,
		u.ID).Scan(&openClaims); err != nil {
		s.serverError(w, err)
		return
	}
	if openClaims >= plagiarismMaxOpenClaims {
		writeError(w, http.StatusConflict, "limit_reached")
		return
	}
	evidence, _ := json.Marshal(map[string]any{
		"detector":                         "author_claim",
		"original_work_title":              body.OriginalWorkTitle,
		"original_work_url":                body.OriginalWorkURL,
		"original_novel_slug":              body.OriginalNovelSlug,
		"original_novel_owned_by_claimant": ownedByClaimant,
		"description":                      body.Description,
		"evidence_excerpt":                 body.EvidenceExcerpt,
	})
	var caseID string
	err = s.pool.QueryRow(ctx,
		`INSERT INTO plagiarism_cases
		   (source, accused_novel_id, accused_author_id, source_novel_id,
		    original_author_id, claimant_id, evidence)
		 VALUES ('claim', $1, $2, $3, $4, $4, $5::jsonb)
		 RETURNING id::text`,
		novelID, authorID, sourceNovelID, u.ID, string(evidence)).Scan(&caseID)
	if err != nil {
		var pgErr *pgconn.PgError
		if errors.As(err, &pgErr) && pgErr.Code == "23505" {
			writeError(w, http.StatusConflict, "claim_already_open")
			return
		}
		s.serverError(w, err)
		return
	}
	created, err := s.plagiarismCaseByID(ctx, caseID)
	if err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{
		"case": created,
		"note": "Klaim masuk antrean peninjauan staff. Klaim dari luar " +
			"platform wajib menggunakan akun Novelovia agar Penghasilan " +
			"yang dialihkan memiliki penerima. Kepemilikan karya asli " +
			"diverifikasi staff berdasarkan bukti yang dikirim.",
	})
}

// myPlagiarismClaims: GET /me/plagiarism-claims — claimant's own
// claims and their status (never other people's cases/evidence).
func (s *server) myPlagiarismClaims(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	rows, err := s.pool.Query(r.Context(),
		plagiarismCaseSelect+`
		 WHERE pc.claimant_id = $1
		 ORDER BY pc.created_at DESC LIMIT 50`, u.ID)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer rows.Close()
	cases := []plagiarismCase{}
	for rows.Next() {
		c, err := scanPlagiarismCase(rows)
		if err != nil {
			s.serverError(w, err)
			return
		}
		cases = append(cases, c)
	}
	if err := rows.Err(); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"cases": cases})
}

// --- Admin: list / detail ----------------------------------------------------

// listPlagiarismCases: GET /admin/plagiarism/cases?status=open|
// reviewing|confirmed|rejected|all (default: open+reviewing queue).
// Evidence excerpts are detail-only; the list stays light.
func (s *server) listPlagiarismCases(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if !requireStaffAction(w, u, actionContentModeration) {
		return
	}
	status := strings.ToLower(strings.TrimSpace(r.URL.Query().Get("status")))
	switch status {
	case "", "open", "reviewing", "confirmed", "rejected", "all":
	default:
		writeError(w, http.StatusBadRequest, "invalid_query")
		return
	}
	rows, err := s.pool.Query(r.Context(),
		plagiarismCaseSelect+`
		 WHERE ($1 = 'all' OR pc.status = $1
		        OR ($1 = '' AND pc.status IN ('open', 'reviewing')))
		 ORDER BY CASE pc.status WHEN 'open' THEN 0 WHEN 'reviewing' THEN 1
		                         ELSE 2 END,
		          pc.similarity DESC NULLS LAST, pc.created_at DESC
		 LIMIT 100`, status)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer rows.Close()
	cases := []plagiarismCase{}
	for rows.Next() {
		c, err := scanPlagiarismCase(rows)
		if err != nil {
			s.serverError(w, err)
			return
		}
		c.Evidence = nil
		cases = append(cases, c)
	}
	if err := rows.Err(); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"cases": cases})
}

// getPlagiarismCase: GET /admin/plagiarism/cases/{id} (with evidence).
func (s *server) getPlagiarismCase(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if !requireStaffAction(w, u, actionContentModeration) {
		return
	}
	id := chi.URLParam(r, "id")
	if !uuidRe.MatchString(id) {
		writeError(w, http.StatusNotFound, "plagiarism_case_not_found")
		return
	}
	c, err := s.plagiarismCaseByID(r.Context(), id)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "plagiarism_case_not_found")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"case": c})
}

// --- Earnings redirect core --------------------------------------------------

// plagiarismRedirectResult is one sweep's outcome.
type plagiarismRedirectResult struct {
	EarningsTotal int64 `json:"earnings_total_coins"`
	Moved         int64 `json:"moved_coins"`
	Debt          int64 `json:"redirect_debt_coins"`
}

// redirectPlagiarismEarningsTx claws back the plagiarist's writer-
// share earnings from the accused novel and credits the original
// author, inside tx (caller locks the case row FOR UPDATE first and
// owns commit/rollback). Only what the plagiarist's balance covers
// moves — never negative, never minted; the remainder stays as case
// debt for a later sweep. Novel-level ledger accounting (penalty
// rows tagged with the novel) prevents double-clawing the same
// earnings through two confirmed cases on one novel.
func redirectPlagiarismEarningsTx(ctx context.Context, tx pgx.Tx,
	caseID, accusedNovelID, accusedAuthorID, recipientID string,
	sweeps int) (plagiarismRedirectResult, error) {
	var res plagiarismRedirectResult
	// Writer-share unlock earnings of the accused novel. Legacy rows
	// without a role tag count as writer share; translator/editor/
	// voice/original shares are third-party income, untouched.
	if err := tx.QueryRow(ctx,
		`SELECT COALESCE(SUM(amount), 0) FROM coin_ledger
		  WHERE user_id = $1 AND kind = 'revenue_share' AND amount > 0
		    AND ref_type = 'chapter'
		    AND ref_id IN (SELECT id::text FROM chapters
		                    WHERE novel_id = $2)
		    AND COALESCE(metadata->>'role', 'writer') = 'writer'`,
		accusedAuthorID, accusedNovelID).Scan(&res.EarningsTotal); err != nil {
		return res, err
	}
	var already int64
	if err := tx.QueryRow(ctx,
		`SELECT COALESCE(-SUM(amount), 0) FROM coin_ledger
		  WHERE user_id = $1 AND kind = 'penalty' AND amount < 0
		    AND metadata->>'plagiarism' = 'true'
		    AND metadata->>'novel_id' = $2`,
		accusedAuthorID, accusedNovelID).Scan(&already); err != nil {
		return res, err
	}
	remaining := res.EarningsTotal - already
	if remaining <= 0 {
		res.Debt = 0
		_, err := tx.Exec(ctx,
			`UPDATE plagiarism_cases
			    SET earnings_total_coins = $2, redirect_debt_coins = 0,
			        updated_at = now()
			  WHERE id = $1`, caseID, res.EarningsTotal)
		return res, err
	}
	// Lock the plagiarist's balance row before reading the balance,
	// so the claw amount cannot race a concurrent spend (grantCoinsTx
	// re-takes the same lock inside this transaction).
	if _, err := tx.Exec(ctx,
		`INSERT INTO coin_balances (user_id, balance) VALUES ($1, 0)
		 ON CONFLICT (user_id) DO NOTHING`, accusedAuthorID); err != nil {
		return res, err
	}
	if _, err := tx.Exec(ctx,
		`SELECT balance FROM coin_balances WHERE user_id = $1 FOR UPDATE`,
		accusedAuthorID); err != nil {
		return res, err
	}
	balance, err := coinBalance(ctx, tx, accusedAuthorID)
	if err != nil {
		return res, err
	}
	claw := min(balance, remaining)
	if claw < 0 {
		claw = 0
	}
	res.Moved = claw
	res.Debt = remaining - claw
	if claw > 0 {
		seq := sweeps + 1
		// Earned tracing (000054): claw the earned part of the
		// stolen earnings first, then purchased, then free; the
		// recipient inherits exactly that composition, so only
		// genuinely-earned coins become cashable for them.
		var earningsEarned, alreadyEarned int64
		if err := tx.QueryRow(ctx,
			`SELECT COALESCE(SUM(earned_amount), 0) FROM coin_ledger
			  WHERE user_id = $1 AND kind = 'revenue_share' AND amount > 0
			    AND ref_type = 'chapter'
			    AND ref_id IN (SELECT id::text FROM chapters
			                    WHERE novel_id = $2)
			    AND COALESCE(metadata->>'role', 'writer') = 'writer'`,
			accusedAuthorID, accusedNovelID).Scan(&earningsEarned); err != nil {
			return res, err
		}
		if err := tx.QueryRow(ctx,
			`SELECT COALESCE(-SUM(earned_amount), 0) FROM coin_ledger
			  WHERE user_id = $1 AND kind = 'penalty' AND amount < 0
			    AND metadata->>'plagiarism' = 'true'
			    AND metadata->>'novel_id' = $2`,
			accusedAuthorID, accusedNovelID).Scan(&alreadyEarned); err != nil {
			return res, err
		}
		_, paidBal, freeBal, earnedBal, err :=
			coinBalanceSplitEarned(ctx, tx, accusedAuthorID)
		if err != nil {
			return res, err
		}
		clawEarned := min(claw, max(earningsEarned-alreadyEarned, 0), earnedBal)
		rest := claw - clawEarned
		clawPurchased := min(rest, max(paidBal-earnedBal, 0))
		clawFree := rest - clawPurchased
		if clawFree > freeBal {
			// Balance composition shifted under us; take the
			// remainder from earned beyond the traced part
			// rather than failing the redirect.
			extra := min(clawFree-freeBal, earnedBal-clawEarned)
			clawEarned += extra
			clawFree -= extra
		}
		debit := coins.BucketDelta{
			Paid: -(clawEarned + clawPurchased), Free: -clawFree,
			Earned: -clawEarned,
		}
		if _, _, _, err := grantCoinsTxBucket(ctx, tx, accusedAuthorID, -claw,
			"penalty",
			"plagiarism:"+caseID+":clawback:"+strconv.Itoa(seq),
			"plagiarism_case", caseID,
			map[string]any{"plagiarism": "true", "novel_id": accusedNovelID,
				"case_id": caseID, "recipient_id": recipientID,
				"role": "plagiarism_clawback"}, &debit); err != nil {
			return res, err
		}
		credit := coins.BucketDelta{
			Paid: clawEarned + clawPurchased, Free: clawFree,
			Earned: clawEarned,
		}
		if _, _, _, err := grantCoinsTxBucket(ctx, tx, recipientID, claw,
			"revenue_share",
			"plagiarism:"+caseID+":redirect:"+strconv.Itoa(seq),
			"plagiarism_case", caseID,
			map[string]any{"plagiarism": "true", "novel_id": accusedNovelID,
				"case_id": caseID, "accused_author_id": accusedAuthorID,
				"role": "plagiarism_redirect"}, &credit); err != nil {
			return res, err
		}
	}
	if _, err := tx.Exec(ctx,
		`UPDATE plagiarism_cases
		    SET earnings_total_coins = $2,
		        redirected_coins = redirected_coins + $3,
		        redirect_debt_coins = $4,
		        redirect_sweeps = redirect_sweeps + $5,
		        updated_at = now()
		  WHERE id = $1`,
		caseID, res.EarningsTotal, claw, res.Debt,
		boolToInt(claw > 0)); err != nil {
		return res, err
	}
	return res, nil
}

func boolToInt(b bool) int {
	if b {
		return 1
	}
	return 0
}

// sweepConfirmedPlagiarismRedirects re-runs the redirect for every
// confirmed case that still owes debt or whose novel is back up
// (future earnings to redirect). Called by the scheduled monitor and
// the staff abuse scan. Returns how many cases moved coins.
func (s *server) sweepConfirmedPlagiarismRedirects(ctx context.Context) int {
	rows, err := s.pool.Query(ctx,
		`SELECT pc.id::text FROM plagiarism_cases pc
		   JOIN novels n ON n.id = pc.accused_novel_id
		  WHERE pc.status = 'confirmed'
		    AND pc.original_author_id IS NOT NULL
		    AND (pc.redirect_debt_coins > 0 OR n.takedown_at IS NULL)
		  ORDER BY pc.created_at
		  LIMIT 50`)
	if err != nil {
		return 0
	}
	ids := []string{}
	for rows.Next() {
		var id string
		if err := rows.Scan(&id); err == nil {
			ids = append(ids, id)
		}
	}
	rows.Close()
	moved := 0
	for _, id := range ids {
		res, err := s.sweepPlagiarismCase(ctx, id)
		if err != nil {
			log.Printf("novelovia: plagiarism sweep %s: %v", id, err)
			continue
		}
		if res.Moved > 0 {
			moved++
		}
	}
	return moved
}

// sweepPlagiarismCase runs one redirect sweep in its own transaction.
func (s *server) sweepPlagiarismCase(ctx context.Context, caseID string) (plagiarismRedirectResult, error) {
	var res plagiarismRedirectResult
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return res, err
	}
	defer func() { _ = tx.Rollback(ctx) }()
	var status, novelID, accusedID string
	var recipientID *string
	var sweeps int
	err = tx.QueryRow(ctx,
		`SELECT status, accused_novel_id::text, accused_author_id::text,
		        original_author_id::text, redirect_sweeps
		   FROM plagiarism_cases WHERE id = $1 FOR UPDATE`, caseID).
		Scan(&status, &novelID, &accusedID, &recipientID, &sweeps)
	if err != nil {
		return res, err
	}
	if status != "confirmed" || recipientID == nil {
		return res, errors.New("plagiarism: case not confirmed")
	}
	res, err = redirectPlagiarismEarningsTx(ctx, tx, caseID, novelID,
		accusedID, *recipientID, sweeps)
	if err != nil {
		return res, err
	}
	if err := tx.Commit(ctx); err != nil {
		return res, err
	}
	return res, nil
}

// --- Admin: decide / takedown / redirect -------------------------------------

type plagiarismDecideBody struct {
	Decision         string `json:"decision"` // reviewing | confirmed | rejected
	Reason           string `json:"reason"`
	TakedownNovel    *bool  `json:"takedown_novel"` // confirmed only; explicit opt-in, default false
	OriginalAuthorID string `json:"original_author_id"`
}

// takedownNovelTx applies the standard moderation takedown state
// (same columns/semantics as dynamic_moderation_apply.go) inside tx.
func takedownNovelTx(ctx context.Context, tx pgx.Tx, novelID string) error {
	_, err := tx.Exec(ctx,
		`UPDATE novels
		    SET is_public = false,
		        takedown_was_public = CASE
		          WHEN takedown_at IS NULL THEN is_public
		          ELSE takedown_was_public END,
		        takedown_at = COALESCE(takedown_at, now()),
		        updated_at = now()
		  WHERE id = $1`, novelID)
	return err
}

// decidePlagiarismCase: POST /admin/plagiarism/cases/{id}/decide.
// open -> reviewing/confirmed/rejected; reviewing -> confirmed/
// rejected; terminal states never reopen. Confirming moves money,
// so it additionally requires the coin_adjust permission; the whole
// decision (status, takedown, clawback, credit, audit) is one tx.
func (s *server) decidePlagiarismCase(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if !requireStaffAction(w, u, actionContentModeration) {
		return
	}
	id := chi.URLParam(r, "id")
	if !uuidRe.MatchString(id) {
		writeError(w, http.StatusNotFound, "plagiarism_case_not_found")
		return
	}
	var body plagiarismDecideBody
	if !decodeStrict(w, r, &body, 8192, false) {
		return
	}
	body.Decision = strings.ToLower(strings.TrimSpace(body.Decision))
	body.Reason = strings.TrimSpace(body.Reason)
	body.OriginalAuthorID = strings.TrimSpace(body.OriginalAuthorID)
	switch body.Decision {
	case "reviewing", "confirmed", "rejected":
	default:
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}
	if body.Decision != "reviewing" &&
		(utf8.RuneCountInString(body.Reason) < 3 ||
			utf8.RuneCountInString(body.Reason) > 2000) {
		writeError(w, http.StatusBadRequest, "moderation_reason_required")
		return
	}
	if body.OriginalAuthorID != "" && !uuidRe.MatchString(body.OriginalAuthorID) {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}
	if body.Decision == "confirmed" &&
		!requireStaffAction(w, u, actionCoinAdjust) {
		return
	}
	ctx := r.Context()
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer func() { _ = tx.Rollback(ctx) }()
	var status, novelID, novelSlug, accusedID, accusedRole string
	var originalID, claimantID *string
	var sweeps int
	err = tx.QueryRow(ctx,
		`SELECT pc.status, pc.accused_novel_id::text, n.slug,
		        pc.accused_author_id::text, au.role,
		        pc.original_author_id::text, pc.claimant_id::text,
		        pc.redirect_sweeps
		   FROM plagiarism_cases pc
		   JOIN novels n ON n.id = pc.accused_novel_id
		   JOIN users au ON au.id = pc.accused_author_id
		  WHERE pc.id = $1 FOR UPDATE OF pc`, id).
		Scan(&status, &novelID, &novelSlug, &accusedID, &accusedRole,
			&originalID, &claimantID, &sweeps)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "plagiarism_case_not_found")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	if status == "confirmed" || status == "rejected" ||
		(status == "reviewing" && body.Decision == "reviewing") {
		writeError(w, http.StatusConflict, "invalid_state")
		return
	}
	if !employeeMayTargetAccount(u.Role, accusedRole) {
		writeError(w, http.StatusForbidden, "forbidden")
		return
	}

	var redirect *plagiarismRedirectResult
	takedown := false
	recipientID := ""
	switch body.Decision {
	case "reviewing":
		if _, err := tx.Exec(ctx,
			`UPDATE plagiarism_cases
			    SET status = 'reviewing', decision_reason = $2,
			        updated_at = now()
			  WHERE id = $1`, id, body.Reason); err != nil {
			s.serverError(w, err)
			return
		}
	case "rejected":
		if _, err := tx.Exec(ctx,
			`UPDATE plagiarism_cases
			    SET status = 'rejected', decision_reason = $2,
			        decided_by = $3, decided_at = now(), updated_at = now()
			  WHERE id = $1`, id, body.Reason, u.ID); err != nil {
			s.serverError(w, err)
			return
		}
	default: // confirmed
		recipientID = body.OriginalAuthorID
		if recipientID == "" && originalID != nil {
			recipientID = *originalID
		}
		if recipientID == "" && claimantID != nil {
			recipientID = *claimantID
		}
		if recipientID == "" {
			writeError(w, http.StatusBadRequest, "plagiarism_recipient_required")
			return
		}
		if recipientID == accusedID {
			writeError(w, http.StatusBadRequest, "invalid_body")
			return
		}
		var recipientRole string
		err := tx.QueryRow(ctx,
			`SELECT role FROM users WHERE id = $1`, recipientID).
			Scan(&recipientRole)
		if errors.Is(err, pgx.ErrNoRows) {
			writeError(w, http.StatusBadRequest, "invalid_body")
			return
		}
		if err != nil {
			s.serverError(w, err)
			return
		}
		if !employeeMayTargetAccount(u.Role, recipientRole) {
			writeError(w, http.StatusForbidden, "forbidden")
			return
		}
		// Takedown is an explicit admin choice in the decision,
		// never a side effect of detection or confirmation alone.
		takedown = body.TakedownNovel != nil && *body.TakedownNovel
		if takedown {
			if err := takedownNovelTx(ctx, tx, novelID); err != nil {
				s.serverError(w, err)
				return
			}
		}
		if _, err := tx.Exec(ctx,
			`UPDATE plagiarism_cases
			    SET status = 'confirmed', decision_reason = $2,
			        decided_by = $3, decided_at = now(),
			        original_author_id = $4,
			        takedown_applied = takedown_applied OR $5,
			        updated_at = now()
			  WHERE id = $1`,
			id, body.Reason, u.ID, recipientID, takedown); err != nil {
			s.serverError(w, err)
			return
		}
		res, err := redirectPlagiarismEarningsTx(ctx, tx, id, novelID,
			accusedID, recipientID, sweeps)
		if err != nil {
			s.serverError(w, err)
			return
		}
		redirect = &res
	}
	auditDetails := map[string]any{
		"decision": body.Decision, "reason": body.Reason,
		"accused_novel_id": novelID, "accused_novel_slug": novelSlug,
		"accused_author_id": accusedID, "previous_status": status,
	}
	if redirect != nil {
		auditDetails["recipient_id"] = recipientID
		auditDetails["takedown_novel"] = takedown
		auditDetails["earnings_total_coins"] = redirect.EarningsTotal
		auditDetails["redirected_coins"] = redirect.Moved
		auditDetails["redirect_debt_coins"] = redirect.Debt
	}
	if err := auditAdminTx(ctx, tx, u.ID, "plagiarism_case."+body.Decision,
		"plagiarism_case", id, auditDetails); err != nil {
		s.serverError(w, err)
		return
	}
	if err := tx.Commit(ctx); err != nil {
		s.serverError(w, err)
		return
	}
	// Best-effort notifications after commit (never fail the decision).
	if body.Decision == "confirmed" {
		s.notify(ctx, accusedID, u.ID, "plagiarism_confirmed", "system",
			"/studio", map[string]any{
				"novel_slug": novelSlug, "reason": body.Reason,
				"takedown":            takedown,
				"redirected_coins":    redirect.Moved,
				"redirect_debt_coins": redirect.Debt,
			})
		s.notify(ctx, recipientID, u.ID, "plagiarism_redirect", "system",
			"/studio", map[string]any{
				"novel_slug":          novelSlug,
				"redirected_coins":    redirect.Moved,
				"redirect_debt_coins": redirect.Debt,
			})
	}
	if body.Decision == "rejected" && claimantID != nil {
		s.notify(ctx, *claimantID, u.ID, "plagiarism_claim_rejected",
			"system", "/", map[string]any{
				"novel_slug": novelSlug, "reason": body.Reason})
	}
	updated, err := s.plagiarismCaseByID(ctx, id)
	if err != nil {
		s.serverError(w, err)
		return
	}
	out := map[string]any{"case": updated}
	if redirect != nil {
		out["redirect"] = redirect
	}
	writeJSON(w, http.StatusOK, out)
}

type plagiarismTakedownBody struct {
	Reason string `json:"reason"`
}

// takedownPlagiarismCase: POST /admin/plagiarism/cases/{id}/takedown.
// Precautionary or post-confirmation takedown of the accused novel
// without deciding the case. A rejected case cannot take down.
func (s *server) takedownPlagiarismCase(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if !requireStaffAction(w, u, actionContentModeration) {
		return
	}
	id := chi.URLParam(r, "id")
	if !uuidRe.MatchString(id) {
		writeError(w, http.StatusNotFound, "plagiarism_case_not_found")
		return
	}
	var body plagiarismTakedownBody
	if !decodeStrict(w, r, &body, 4096, false) {
		return
	}
	body.Reason = strings.TrimSpace(body.Reason)
	if !validModerationReason(body.Reason) {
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
	var status, novelID, novelSlug, accusedID, accusedRole string
	err = tx.QueryRow(ctx,
		`SELECT pc.status, pc.accused_novel_id::text, n.slug,
		        pc.accused_author_id::text, au.role
		   FROM plagiarism_cases pc
		   JOIN novels n ON n.id = pc.accused_novel_id
		   JOIN users au ON au.id = pc.accused_author_id
		  WHERE pc.id = $1 FOR UPDATE OF pc`, id).
		Scan(&status, &novelID, &novelSlug, &accusedID, &accusedRole)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "plagiarism_case_not_found")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	if status == "rejected" {
		writeError(w, http.StatusConflict, "invalid_state")
		return
	}
	if !employeeMayTargetAccount(u.Role, accusedRole) {
		writeError(w, http.StatusForbidden, "forbidden")
		return
	}
	if err := takedownNovelTx(ctx, tx, novelID); err != nil {
		s.serverError(w, err)
		return
	}
	if _, err := tx.Exec(ctx,
		`UPDATE plagiarism_cases
		    SET takedown_applied = true, updated_at = now()
		  WHERE id = $1`, id); err != nil {
		s.serverError(w, err)
		return
	}
	if err := auditAdminTx(ctx, tx, u.ID, "plagiarism_case.takedown",
		"plagiarism_case", id, map[string]any{
			"reason": body.Reason, "accused_novel_id": novelID,
			"accused_novel_slug": novelSlug, "case_status": status,
		}); err != nil {
		s.serverError(w, err)
		return
	}
	if err := tx.Commit(ctx); err != nil {
		s.serverError(w, err)
		return
	}
	s.notify(ctx, accusedID, u.ID, "plagiarism_takedown", "system",
		"/studio", map[string]any{
			"novel_slug": novelSlug, "reason": body.Reason})
	updated, err := s.plagiarismCaseByID(ctx, id)
	if err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"case": updated})
}

// redirectPlagiarismCaseEarnings: POST
// /admin/plagiarism/cases/{id}/redirect-earnings — manual sweep of a
// confirmed case (debt collection / future earnings while the novel
// stays up). The scheduled monitor sweeps automatically too.
func (s *server) redirectPlagiarismCaseEarnings(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if !requireStaffAction(w, u, actionContentModeration) ||
		!requireStaffAction(w, u, actionCoinAdjust) {
		return
	}
	id := chi.URLParam(r, "id")
	if !uuidRe.MatchString(id) {
		writeError(w, http.StatusNotFound, "plagiarism_case_not_found")
		return
	}
	var body struct{}
	if !decodeStrict(w, r, &body, 4096, true) {
		return
	}
	ctx := r.Context()
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer func() { _ = tx.Rollback(ctx) }()
	var status, novelID, accusedID, accusedRole string
	var recipientID *string
	var sweeps int
	err = tx.QueryRow(ctx,
		`SELECT pc.status, pc.accused_novel_id::text,
		        pc.accused_author_id::text, au.role,
		        pc.original_author_id::text, pc.redirect_sweeps
		   FROM plagiarism_cases pc
		   JOIN users au ON au.id = pc.accused_author_id
		  WHERE pc.id = $1 FOR UPDATE OF pc`, id).
		Scan(&status, &novelID, &accusedID, &accusedRole, &recipientID, &sweeps)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "plagiarism_case_not_found")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	if status != "confirmed" || recipientID == nil {
		writeError(w, http.StatusConflict, "invalid_state")
		return
	}
	if !employeeMayTargetAccount(u.Role, accusedRole) {
		writeError(w, http.StatusForbidden, "forbidden")
		return
	}
	res, err := redirectPlagiarismEarningsTx(ctx, tx, id, novelID,
		accusedID, *recipientID, sweeps)
	if err != nil {
		s.serverError(w, err)
		return
	}
	if err := auditAdminTx(ctx, tx, u.ID, "plagiarism_case.redirect_earnings",
		"plagiarism_case", id, map[string]any{
			"accused_novel_id": novelID, "recipient_id": *recipientID,
			"earnings_total_coins": res.EarningsTotal,
			"redirected_coins":     res.Moved,
			"redirect_debt_coins":  res.Debt,
		}); err != nil {
		s.serverError(w, err)
		return
	}
	if err := tx.Commit(ctx); err != nil {
		s.serverError(w, err)
		return
	}
	updated, err := s.plagiarismCaseByID(ctx, id)
	if err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"case": updated, "redirect": res})
}

// --- Scheduled detection monitor ---------------------------------------------
//
// Detection must actually run, not wait for a staff click: besides
// the publish hook, a background ticker re-scans all chapter pairs
// (backfilling fingerprints for chapters published through paths
// without a hook) and sweeps confirmed-case redirect debt.
//
// Configuration (environment, read once at startup):
//   PLAGIARISM_SCAN_INTERVAL  Go duration, default 6h, clamped to
//                             [1m, 7d]. "0"/"off"/"disabled" turns
//                             the scheduled scan off.
//   PLAGIARISM_SCAN_DISABLED  "1"/"true"/"yes" turns it off.
// The first run happens 2 minutes after startup (not at boot, so a
// restart loop cannot hammer the DB), then every interval. A
// PostgreSQL advisory lock makes concurrent instances safe: only one
// runs a scan at a time, and the case dedup index prevents double
// cases even if two scans somehow overlap. Every run (including
// empty ones) is logged to plagiarism_scan_runs for the monitoring
// dashboard. The monitor never starts in tests (RateLimitDisabled
// is test-only and never set from the environment).

const plagiarismScanInitialDelay = 2 * time.Minute

type plagiarismMonitorSettings struct {
	Enabled  bool
	Interval time.Duration
}

// loadScanMonitorSettings reads <PREFIX>_SCAN_INTERVAL /
// <PREFIX>_SCAN_DISABLED for a scheduled scan (plagiarism, abuse).
// Defaults: enabled, every 6h, clamped to [1m, 7d];
// "0"/"off"/"disabled"/"none" or <PREFIX>_SCAN_DISABLED=1 turns
// the scheduled scan off (manual staff scans stay available).
func loadScanMonitorSettings(prefix string) plagiarismMonitorSettings {
	settings := plagiarismMonitorSettings{Enabled: true, Interval: 6 * time.Hour}
	switch strings.ToLower(strings.TrimSpace(os.Getenv(prefix + "_SCAN_DISABLED"))) {
	case "1", "true", "yes", "on":
		settings.Enabled = false
		return settings
	}
	raw := strings.TrimSpace(os.Getenv(prefix + "_SCAN_INTERVAL"))
	if raw == "" {
		return settings
	}
	switch strings.ToLower(raw) {
	case "0", "off", "disabled", "none":
		settings.Enabled = false
		return settings
	}
	interval, err := time.ParseDuration(raw)
	if err != nil || interval <= 0 {
		log.Printf("novelovia: invalid %s_SCAN_INTERVAL %q, using %s",
			prefix, raw, settings.Interval)
		return settings
	}
	if interval < time.Minute {
		interval = time.Minute
	}
	if interval > 7*24*time.Hour {
		interval = 7 * 24 * time.Hour
	}
	settings.Interval = interval
	return settings
}

func loadPlagiarismMonitorSettings() plagiarismMonitorSettings {
	return loadScanMonitorSettings("PLAGIARISM")
}

// tryAdvisoryLock takes a session-level PostgreSQL advisory lock
// without blocking. locked=false means another instance/scan holds
// it. The returned release must be called exactly once when
// locked=true; a connection whose unlock fails is hijacked and
// closed so a lock-holding connection never returns to the pool.
func (s *server) tryAdvisoryLock(ctx context.Context, key string) (
	release func(), locked bool, err error) {
	if s == nil || s.pool == nil {
		return nil, false, errors.New("novelovia: scan without database pool")
	}
	conn, err := s.pool.Acquire(ctx)
	if err != nil {
		return nil, false, err
	}
	if err := conn.QueryRow(ctx,
		`SELECT pg_try_advisory_lock(hashtext($1))`, key).Scan(&locked); err != nil {
		conn.Release()
		return nil, false, err
	}
	if !locked {
		conn.Release()
		return nil, false, nil
	}
	release = func() {
		var unlocked bool
		uerr := conn.QueryRow(context.Background(),
			`SELECT pg_advisory_unlock(hashtext($1))`, key).Scan(&unlocked)
		if uerr != nil || !unlocked {
			raw := conn.Hijack()
			_ = raw.Close(context.Background())
			return
		}
		conn.Release()
	}
	return release, true, nil
}

// startPlagiarismMonitor launches the scheduled scan goroutine.
// Called once from New(); safe to call when disabled (logs and
// returns). The goroutine lives for the process lifetime.
func (s *server) startPlagiarismMonitor() {
	if s == nil || s.pool == nil {
		// New(nil, nil, ...) in header/CORS tests: no database, so
		// no monitor. Without this guard the goroutine panicked on
		// s.pool.Acquire once the initial delay elapsed.
		return
	}
	if s.cfg.RateLimitDisabled {
		return // tests drive scans explicitly
	}
	settings := loadPlagiarismMonitorSettings()
	if !settings.Enabled {
		log.Printf("novelovia: plagiarism scheduled scan disabled " +
			"(PLAGIARISM_SCAN_DISABLED / PLAGIARISM_SCAN_INTERVAL=off); " +
			"publish hook + manual scan still active")
		return
	}
	log.Printf("novelovia: plagiarism scheduled scan every %s "+
		"(first run in %s)", settings.Interval, plagiarismScanInitialDelay)
	go func() {
		timer := time.NewTimer(plagiarismScanInitialDelay)
		defer timer.Stop()
		for {
			<-timer.C
			ctx, cancel := context.WithTimeout(
				context.Background(), 15*time.Minute)
			cases, flags, swept, skipped, err :=
				s.runPlagiarismScan(ctx, "scheduled")
			cancel()
			if err != nil {
				log.Printf("novelovia: plagiarism scheduled scan: %v", err)
			} else if !skipped {
				log.Printf("novelovia: plagiarism scheduled scan: "+
					"%d cases, %d flags, %d redirects swept",
					cases, flags, swept)
			}
			timer.Reset(settings.Interval)
		}
	}()
}

// runPlagiarismScan executes one full detection pass (pair scan +
// redirect sweep) under an advisory lock and logs the run for
// monitoring. skipped=true when another instance holds the lock.
func (s *server) runPlagiarismScan(ctx context.Context, source string) (
	casesCreated, flagsCreated, swept int, skipped bool, err error) {
	release, locked, err := s.tryAdvisoryLock(ctx, "novelovia-plagiarism-scan")
	if err != nil {
		return 0, 0, 0, false, err
	}
	if !locked {
		return 0, 0, 0, true, nil
	}
	defer release()
	started := time.Now()
	casesCreated, flagsCreated = s.scanPlagiarism(ctx)
	swept = s.sweepConfirmedPlagiarismRedirects(ctx)
	if _, err := s.pool.Exec(ctx,
		`INSERT INTO plagiarism_scan_runs
		   (source, cases_created, flags_created, redirects_swept,
		    started_at, finished_at)
		 VALUES ($1,$2,$3,$4,$5,now())`,
		source, casesCreated, flagsCreated, swept, started); err != nil {
		log.Printf("novelovia: plagiarism scan run log: %v", err)
	}
	return casesCreated, flagsCreated, swept, false, nil
}

// scanPlagiarismNow: POST /admin/plagiarism/scan — staff-triggered
// detection pass (same code as the scheduled monitor), audit-logged.
func (s *server) scanPlagiarismNow(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if !requireStaffAction(w, u, actionContentModeration) {
		return
	}
	var body struct{}
	if !decodeStrict(w, r, &body, 4096, true) {
		return
	}
	// WithoutCancel: a full scan outlives the 15s request deadline;
	// it completes and logs even if the staff client disconnects.
	ctx, cancel := context.WithTimeout(
		context.WithoutCancel(r.Context()), 15*time.Minute)
	defer cancel()
	cases, flags, swept, skipped, err := s.runPlagiarismScan(ctx, "manual")
	if err != nil {
		s.serverError(w, err)
		return
	}
	_ = auditAdmin(r.Context(), s.pool, u.ID, "plagiarism.scan",
		"plagiarism_cases", "", map[string]any{
			"cases_created": cases, "flags_created": flags,
			"redirects_swept": swept, "skipped_locked": skipped,
		})
	writeJSON(w, http.StatusOK, map[string]any{
		"ok": true, "cases_created": cases, "flags_created": flags,
		"redirects_swept": swept, "skipped_locked": skipped,
	})
}

// --- Monitoring statistics ---------------------------------------------------

// plagiarismStats: GET /admin/plagiarism/stats?days=30 — dashboard
// monitoring: case counts by status/source (period + all time),
// daily trend, most-flagged novels, last detection/scan times,
// redirect totals, and the monitor configuration actually in force.
func (s *server) plagiarismStats(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if !requireStaffAction(w, u, actionContentModeration) {
		return
	}
	days := 30
	if raw := r.URL.Query().Get("days"); raw != "" {
		n, err := strconv.Atoi(raw)
		if err != nil || n < 1 || n > 365 {
			writeError(w, http.StatusBadRequest, "invalid_query")
			return
		}
		days = n
	}
	ctx := r.Context()
	since := time.Now().AddDate(0, 0, -days)

	byStatus := map[string]int{"open": 0, "reviewing": 0, "confirmed": 0, "rejected": 0}
	byStatusPeriod := map[string]int{"open": 0, "reviewing": 0, "confirmed": 0, "rejected": 0}
	bySource := map[string]int{"auto_publish": 0, "auto_scan": 0, "claim": 0}
	rows, err := s.pool.Query(ctx,
		`SELECT status, source, COUNT(*),
		        COUNT(*) FILTER (WHERE created_at >= $1)
		   FROM plagiarism_cases GROUP BY status, source`, since)
	if err != nil {
		s.serverError(w, err)
		return
	}
	for rows.Next() {
		var status, source string
		var total, period int
		if err := rows.Scan(&status, &source, &total, &period); err != nil {
			rows.Close()
			s.serverError(w, err)
			return
		}
		byStatus[status] += total
		byStatusPeriod[status] += period
		bySource[source] += total
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		s.serverError(w, err)
		return
	}

	// Daily trend, zero-filled: opened by created_at, verdicts by
	// decided_at.
	type dayStat struct {
		Date      string `json:"date"`
		Opened    int    `json:"opened"`
		Confirmed int    `json:"confirmed"`
		Rejected  int    `json:"rejected"`
	}
	trendByDate := map[string]*dayStat{}
	trend := []dayStat{}
	for i := days - 1; i >= 0; i-- {
		date := time.Now().AddDate(0, 0, -i).Format("2006-01-02")
		trend = append(trend, dayStat{Date: date})
		trendByDate[date] = &trend[len(trend)-1]
	}
	rows, err = s.pool.Query(ctx,
		`SELECT d::date::text,
		        (SELECT COUNT(*) FROM plagiarism_cases
		          WHERE created_at::date = d::date),
		        (SELECT COUNT(*) FROM plagiarism_cases
		          WHERE status = 'confirmed' AND decided_at::date = d::date),
		        (SELECT COUNT(*) FROM plagiarism_cases
		          WHERE status = 'rejected' AND decided_at::date = d::date)
		   FROM generate_series($1::date, CURRENT_DATE, interval '1 day') d`,
		since)
	if err != nil {
		s.serverError(w, err)
		return
	}
	for rows.Next() {
		var date string
		var opened, confirmed, rejected int
		if err := rows.Scan(&date, &opened, &confirmed, &rejected); err != nil {
			rows.Close()
			s.serverError(w, err)
			return
		}
		if ds, ok := trendByDate[date]; ok {
			ds.Opened, ds.Confirmed, ds.Rejected = opened, confirmed, rejected
		}
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		s.serverError(w, err)
		return
	}

	// Most-flagged novels (all time, by case count).
	type flaggedNovel struct {
		NovelID       string    `json:"novel_id"`
		Slug          string    `json:"slug"`
		Title         string    `json:"title"`
		AuthorID      string    `json:"author_id"`
		AuthorName    string    `json:"author_name"`
		Cases         int       `json:"cases"`
		OpenCases     int       `json:"open_cases"`
		Confirmed     int       `json:"confirmed_cases"`
		MaxSimilarity *float64  `json:"max_similarity"`
		LastFlaggedAt time.Time `json:"last_flagged_at"`
	}
	topNovels := []flaggedNovel{}
	rows, err = s.pool.Query(ctx,
		`SELECT n.id::text, n.slug, n.title, n.author_id::text,
		        au.display_name, COUNT(*),
		        COUNT(*) FILTER (WHERE pc.status IN ('open', 'reviewing')),
		        COUNT(*) FILTER (WHERE pc.status = 'confirmed'),
		        MAX(pc.similarity)::float8, MAX(pc.created_at)
		   FROM plagiarism_cases pc
		   JOIN novels n ON n.id = pc.accused_novel_id
		   JOIN users au ON au.id = pc.accused_author_id
		  GROUP BY n.id, n.slug, n.title, n.author_id, au.display_name
		  ORDER BY COUNT(*) DESC, MAX(pc.created_at) DESC
		  LIMIT 10`)
	if err != nil {
		s.serverError(w, err)
		return
	}
	for rows.Next() {
		var fn flaggedNovel
		if err := rows.Scan(&fn.NovelID, &fn.Slug, &fn.Title, &fn.AuthorID,
			&fn.AuthorName, &fn.Cases, &fn.OpenCases, &fn.Confirmed,
			&fn.MaxSimilarity, &fn.LastFlaggedAt); err != nil {
			rows.Close()
			s.serverError(w, err)
			return
		}
		topNovels = append(topNovels, fn)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		s.serverError(w, err)
		return
	}

	var lastDetectionAt, lastClaimAt *time.Time
	var avgSimilarity *float64
	var redirectedTotal, debtTotal, earningsTotal int64
	if err := s.pool.QueryRow(ctx,
		`SELECT MAX(created_at) FILTER (WHERE source LIKE 'auto%'),
		        MAX(created_at) FILTER (WHERE source = 'claim'),
		        AVG(similarity)::float8,
		        COALESCE(SUM(redirected_coins) FILTER
		          (WHERE status = 'confirmed'), 0),
		        COALESCE(SUM(redirect_debt_coins) FILTER
		          (WHERE status = 'confirmed'), 0),
		        COALESCE(SUM(earnings_total_coins) FILTER
		          (WHERE status = 'confirmed'), 0)
		   FROM plagiarism_cases`).
		Scan(&lastDetectionAt, &lastClaimAt, &avgSimilarity,
			&redirectedTotal, &debtTotal, &earningsTotal); err != nil {
		s.serverError(w, err)
		return
	}
	var lastScan map[string]any
	{
		var source string
		var cases, flags, swept int
		var started, finished time.Time
		err := s.pool.QueryRow(ctx,
			`SELECT source, cases_created, flags_created,
			        redirects_swept, started_at, finished_at
			   FROM plagiarism_scan_runs
			  ORDER BY finished_at DESC LIMIT 1`).
			Scan(&source, &cases, &flags, &swept, &started, &finished)
		if err == nil {
			lastScan = map[string]any{
				"source": source, "cases_created": cases,
				"flags_created": flags, "redirects_swept": swept,
				"started_at": started, "finished_at": finished,
			}
		} else if !errors.Is(err, pgx.ErrNoRows) {
			s.serverError(w, err)
			return
		}
	}
	settings := loadPlagiarismMonitorSettings()
	writeJSON(w, http.StatusOK, map[string]any{
		"period_days":        days,
		"by_status":          byStatus,
		"by_status_period":   byStatusPeriod,
		"by_source":          bySource,
		"daily_trend":        trend,
		"top_flagged_novels": topNovels,
		"last_detection_at":  lastDetectionAt,
		"last_claim_at":      lastClaimAt,
		"last_scan":          lastScan,
		"avg_similarity":     avgSimilarity,
		"redirect": map[string]any{
			"earnings_total_coins": earningsTotal,
			"redirected_coins":     redirectedTotal,
			"debt_coins":           debtTotal,
		},
		"monitor": map[string]any{
			"enabled":          settings.Enabled,
			"interval_seconds": int(settings.Interval.Seconds()),
			"initial_delay_seconds": int(
				plagiarismScanInitialDelay.Seconds()),
			"env": "PLAGIARISM_SCAN_INTERVAL (default 6h, " +
				"\"off\" disables) / PLAGIARISM_SCAN_DISABLED=1",
		},
		"thresholds": map[string]any{
			"min_shared_shingles":  plagiarismMinSharedShingles,
			"min_similarity":       plagiarismMinSimilarity,
			"min_sampled_shingles": plagiarismMinSampled,
			"shingle_words":        8,
			"sample_rate":          "1/16",
		},
	})
}
