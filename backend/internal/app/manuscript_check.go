package app

// Server-side manuscript checker: scans every chapter of a novel in
// one query (the browser checker capped at 40 chapters fetched one
// by one). Author or actively contracted editor/translator.

import (
	"net/http"
	"regexp"
	"strings"
	"unicode"
)

type manuscriptFinding struct {
	ChapterNumber int    `json:"chapter_number"`
	Kind          string `json:"kind"`
	Excerpt       string `json:"excerpt"`
}

var (
	// Go's RE2 has no backreferences, so repeated words are found
	// by scanning word tokens (repeatedWordIndexes below).
	wordTokenRe    = regexp.MustCompile(`\p{L}{2,}`)
	doubleSpaceRe  = regexp.MustCompile(`[^\s]  +[^\s]`)
	noSpacePunctRe = regexp.MustCompile(`[.!?][\p{Lu}]`)
)

// repeatedWordIndexes returns byte offsets where the same word
// (case-insensitive) appears twice in a row separated only by
// whitespace — "yang yang", "Dia dia".
func repeatedWordIndexes(body string, limit int) []int {
	matches := wordTokenRe.FindAllStringIndex(body, -1)
	indexes := []int{}
	for i := 1; i < len(matches) && len(indexes) < limit; i++ {
		prev, curr := matches[i-1], matches[i]
		between := body[prev[1]:curr[0]]
		if strings.TrimSpace(between) != "" {
			continue
		}
		if strings.EqualFold(body[prev[0]:prev[1]], body[curr[0]:curr[1]]) {
			indexes = append(indexes, prev[0])
		}
	}
	return indexes
}

func excerptAround(body string, index int) string {
	runes := []rune(body)
	// index is a byte offset; convert approximately.
	pos := len([]rune(body[:index]))
	start := pos - 40
	if start < 0 {
		start = 0
	}
	end := pos + 60
	if end > len(runes) {
		end = len(runes)
	}
	return strings.Join(strings.Fields(string(runes[start:end])), " ")
}

func checkChapterText(number int, body string) []manuscriptFinding {
	findings := []manuscriptFinding{}
	add := func(kind string, index int) {
		if len(findings) < 20 {
			findings = append(findings, manuscriptFinding{
				ChapterNumber: number, Kind: kind,
				Excerpt: excerptAround(body, index),
			})
		}
	}
	for _, index := range repeatedWordIndexes(body, 5) {
		add("repeated_word", index)
	}
	for _, match := range doubleSpaceRe.FindAllStringIndex(body, 3) {
		add("double_space", match[0])
	}
	for _, match := range noSpacePunctRe.FindAllStringIndex(body, 5) {
		add("missing_space_after_punctuation", match[0])
	}
	if strings.Count(body, "“") != strings.Count(body, "”") {
		add("unbalanced_quotes", 0)
	}
	for _, paragraph := range strings.Split(body, "\n") {
		if len([]rune(strings.TrimSpace(paragraph))) > 1200 {
			add("very_long_paragraph",
				strings.Index(body, strings.TrimSpace(paragraph)[:20]))
			break
		}
	}
	// Sentence starting lowercase after a period + space.
	runes := []rune(body)
	for i := 2; i < len(runes); i++ {
		if runes[i-2] == '.' && runes[i-1] == ' ' &&
			unicode.IsLower(runes[i]) {
			add("lowercase_sentence_start", len(string(runes[:i])))
			break
		}
	}
	return findings
}

// manuscriptCheck: GET /author/novels/{slug}/manuscript-check
func (s *server) manuscriptCheck(w http.ResponseWriter, r *http.Request) {
	novelID, _, ok := s.termbaseNovel(w, r)
	if !ok {
		return
	}
	rows, err := s.pool.Query(r.Context(), `
		SELECT number, body FROM chapters
		 WHERE novel_id = $1
		 ORDER BY number ASC
		 LIMIT 2000`, novelID)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer rows.Close()
	findings := []manuscriptFinding{}
	chaptersChecked := 0
	for rows.Next() {
		var number int
		var body string
		if err := rows.Scan(&number, &body); err != nil {
			s.serverError(w, err)
			return
		}
		chaptersChecked++
		findings = append(findings, checkChapterText(number, body)...)
		if len(findings) >= 500 {
			findings = findings[:500]
			break
		}
	}
	if err := rows.Err(); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"chapters_checked": chaptersChecked,
		"findings":         findings,
	})
}
