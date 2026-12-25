package app

// Public novel URLs carry the novel ID, not the title slug
// (Rizieq, 2026-12-19: "novel jangan pake slug ganti pake id aja
// biar aman"). Novel IDs are random UUIDs (gen_random_uuid), so
// they are opaque and not sequential. Internal author/studio
// endpoints keep slug addressing; this middleware only translates
// the public novel paths (/novels/<uuid>/..., /library/<uuid>,
// reading-list add/remove) to the slug the handlers already use.
// Slug paths keep working unchanged (old links). Real security
// stays server-side: login, paywall, throttling, anti-scraper.

import (
	"net/http"
	"regexp"
	"strings"
)

var novelIDPathPatterns = []*regexp.Regexp{
	regexp.MustCompile(`^(/api/v1/novels/)([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})(/.*)?$`),
	regexp.MustCompile(`^(/api/v1/library/)([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})$`),
	regexp.MustCompile(`^(/api/v1/me/reading-lists/[^/]+/novels/)([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})$`),
}

// novelIDPathParts splits a public novel-ID path into
// prefix, uuid, suffix. ok=false for slug paths and everything else.
func novelIDPathParts(path string) (prefix, id, suffix string, ok bool) {
	for _, re := range novelIDPathPatterns {
		m := re.FindStringSubmatch(path)
		if m == nil {
			continue
		}
		suffix = ""
		if len(m) > 3 {
			suffix = m[3]
		}
		return m[1], strings.ToLower(m[2]), suffix, true
	}
	return "", "", "", false
}

func (s *server) novelIDPathRewrite(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		prefix, id, suffix, ok := novelIDPathParts(r.URL.Path)
		if ok && s.pool != nil {
			var slug string
			err := s.pool.QueryRow(r.Context(),
				`SELECT slug FROM novels WHERE id = $1::uuid`, id).Scan(&slug)
			if err == nil && slug != "" {
				r.URL.Path = prefix + slug + suffix
			}
			// Unknown ID: pass through; the handler 404s as before.
		}
		next.ServeHTTP(w, r)
	})
}
