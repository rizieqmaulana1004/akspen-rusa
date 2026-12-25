package app

// Keamanan Komunitas (Rizieq 2026-12-20): spam/phishing/deface.
// Yang sudah ada sebelumnya: rate limit route, anti-spam
// post/komentar (harian/burst/dupe), upload gambar sniffing +
// sanitasi metadata + nama acak, teks user tidak pernah
// dirender sebagai HTML. Di sini ditambah: blokir link
// menyamar domain Novelovia + trik userinfo, batas lebih ketat
// akun baru, deteksi link berulang, dan sinyal anti-abuse
// (bukti untuk admin — tidak pernah auto-ban).

import (
	"context"
	"net"
	"net/url"
	"regexp"
	"strings"
)

var communityLinkRe = regexp.MustCompile(
	`(?i)\b(?:https?://|www\.)[^\s<>"']+`)

// Domain resmi yang tidak boleh disamarkan link lain.
var officialHostSuffixes = []string{
	"novelovia.com",
	"dunianaskah.my.id",
}

func extractCommunityLinks(text string) []string {
	return communityLinkRe.FindAllString(text, -1)
}

func linkHost(raw string) string {
	candidate := raw
	if strings.HasPrefix(strings.ToLower(candidate), "www.") {
		candidate = "https://" + candidate
	}
	parsed, err := url.Parse(candidate)
	if err != nil {
		return ""
	}
	return strings.ToLower(parsed.Hostname())
}

func isOfficialHost(host string) bool {
	for _, suffix := range officialHostSuffixes {
		if host == suffix || strings.HasSuffix(host, "."+suffix) {
			return true
		}
	}
	return false
}

// suspiciousCommunityLink returns a reason when a link is
// clearly deceptive: impersonating Novelovia's domains, or
// hiding the real host behind userinfo (https://novelovia.com@evil).
func suspiciousCommunityLink(raw string) string {
	candidate := raw
	if strings.HasPrefix(strings.ToLower(candidate), "www.") {
		candidate = "https://" + candidate
	}
	parsed, err := url.Parse(candidate)
	if err != nil || parsed.Hostname() == "" {
		return "malformed"
	}
	if parsed.User != nil {
		return "userinfo_trick"
	}
	host := strings.ToLower(parsed.Hostname())
	if isOfficialHost(host) {
		return ""
	}
	// Menyamar: mengandung nama resmi tapi bukan domain resmi
	// (novelovia-login.com, novelovia.com.evil.id, dunianaskah.xyz).
	compact := strings.ReplaceAll(host, "-", "")
	if strings.Contains(compact, "novelovia") ||
		strings.Contains(compact, "dunianaskah") {
		return "impersonation"
	}
	if ip := net.ParseIP(host); ip != nil {
		return "ip_host"
	}
	return ""
}

// validateCommunityLinks rejects clearly deceptive links.
// Ordinary external links stay allowed; the frontend warns
// with the destination domain before opening them.
func validateCommunityLinks(text string) (host string, suspicious string) {
	for _, raw := range extractCommunityLinks(text) {
		if reason := suspiciousCommunityLink(raw); reason != "" {
			return linkHost(raw), reason
		}
		if host == "" {
			host = linkHost(raw)
		}
	}
	return host, ""
}

// accountAgeHours: umur akun untuk batas akun baru.
func (s *server) accountIsNew(ctx context.Context, userID string) bool {
	var isNew bool
	err := s.pool.QueryRow(ctx,
		`SELECT created_at > now() - interval '24 hours'
		   FROM users WHERE id = $1`, userID).Scan(&isNew)
	return err == nil && isNew
}

// flagCommunitySpam records evidence for the anti-abuse queue.
// Admin decides; nothing here bans or hides automatically.
func (s *server) flagCommunitySpam(
	ctx context.Context, userID, signal string, evidence map[string]any,
) {
	evidence["signal"] = signal
	createAbuseFlag(ctx, poolExec{s}, userID,
		"community_spam_signal", 40, evidence)
}
