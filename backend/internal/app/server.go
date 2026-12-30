// Package app is the Novelovia Fase 1 HTTP API: auth (JWT access + rotating
// refresh tokens), public novel reads, anti-scrape chapter content
// (paragraph chunks, no-store, locked chapters leak nothing), author
// writes, and the coin endpoints from internal/coins.
//
// Security posture: strict JSON decoding everywhere (unknown fields are
// rejected, so a client can never smuggle an "amount"), server-side
// validation on every input, generic error messages, per-IP/per-user
// rate limiting, strict CORS allowlist, security headers, body size
// limits, and request timeouts.
package app

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"io"
	"log"
	"net/http"
	"strings"
	"sync"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/go-chi/chi/v5/middleware"
	"github.com/jackc/pgx/v5/pgxpool"

	"novelovia/backend/internal/config"
	"novelovia/backend/internal/dberr"
)

type server struct {
	pool            *pgxpool.Pool
	sqlDB           *sql.DB
	cfg             config.Config
	limiter         *rateLimiter
	chapterVelocity *chapterVelocityLimiter
	// aiStoreOverride mengganti store Tanya AI (akspen_ai.go)
	// untuk unit test; nil = Postgres.
	aiStoreOverride akspenAIStore
	// Override config/client API Tools eksternal untuk unit
	// test (akspen_tools_api.go); nil = settings + client asli.
	toolsAPIConfigOverride *akspenToolsAPIConfig
	toolsAPIClientOverride *http.Client
	// Override konfigurasi/client/endpoint R2 gambar bab
	// (akspen_r2.go) untuk unit test; nil/kosong = settings
	// akspen_settings + endpoint R2 asli.
	r2ConfigOverride   *r2EffectiveConfig
	r2ClientOverride   *http.Client
	r2EndpointOverride string
	// Override client verifikasi publik migrasi R2
	// (akspen_r2_migrate.go) untuk unit test; nil = client
	// terjaga anti-SSRF ke host media saja.
	r2VerifyClientOverride *http.Client
	// Override client fetch gambar export (akspen_r2.go)
	// untuk unit test; nil = client terjaga anti-SSRF.
	exportImageClientOverride *http.Client

	// Transient DB failures arrive in bursts (one pooler hiccup
	// fails every in-flight request). Log the first, then at most
	// one summary per interval, instead of a wall of repeats.
	// Cache token bot panel (akspen_bot_token.go).
	botTokenMu         sync.Mutex
	botTokenCache      string
	botTokenCacheUntil time.Time

	transientLogMu         sync.Mutex
	transientLogLast       time.Time
	transientLogSuppressed int
}

// New builds the full HTTP handler. pool serves app queries; sqlDB (pgx
// stdlib) serves the reused coin package.
func New(pool *pgxpool.Pool, sqlDB *sql.DB, cfg config.Config) http.Handler {
	// Console-staged payment config (000045) fills only fields
	// the environment left unset; env always wins. Applied once
	// at startup so a console edit never swaps the live gateway
	// mid-flight (PATCH reports requires_restart).
	cfg = applyStoredPaymentConfig(pool, cfg)
	s := &server{pool: pool, sqlDB: sqlDB, cfg: cfg, limiter: newRateLimiter(),
		chapterVelocity: newChapterVelocityLimiter()}
	mailerServer = s
	if !cfg.IsDev() && len(cfg.TrustedProxies) == 0 {
		// Behind Caddy/Cloudflare Tunnel every visitor then
		// shares the proxy's IP: per-IP rate limits become
		// global limits and abuse signals lose the real IP.
		// Not fatal (direct-exposure deploys are legitimate),
		// but never silent.
		log.Printf("akspen-rusa: WARNING TRUSTED_PROXY is unset outside dev: " +
			"if a reverse proxy/tunnel fronts this API, set TRUSTED_PROXY " +
			"to its IP/CIDR or rate limits and abuse detection key on the proxy")
	}
	// Scheduled plagiarism detection (plagiarism.go): periodic
	// similarity scan + redirect sweep, env-configurable/off-able.
	s.startPlagiarismMonitor()
	// Scheduled anti-abuse detection (abuse.go): periodic detector
	// pass creating review flags only, env-configurable/off-able.
	s.startAbuseMonitor()
	// Scheduled chapters going live (000065): one-minute sweeper
	// notifying library savers, env-configurable/off-able.
	s.startScheduledReleaseNotifier()

	// AKSPEN: coin handler tidak dimount lagi; rute koin 410.

	r := chi.NewRouter()
	r.Use(middleware.RequestID)
	r.Use(middleware.Recoverer)
	r.Use(s.wwwRedirect)
	r.Use(s.securityHeaders)
	r.Use(s.cors)
	r.Use(s.originGuard)
	r.Use(s.novelIDPathRewrite)
	// Body-size floor under every handler (middleware.go) and a
	// generous global per-IP ceiling so unrouted/method-mismatch
	// floods and any route that forgot its own limit still cost
	// the attacker a budget. Per-route limits below are tighter.
	r.Use(s.bodyLimit)
	r.Use(s.rateLimit("global", 3000, time.Minute, ipKey))
	r.Use(requestTimeout(15 * time.Second))
	r.NotFound(func(w http.ResponseWriter, _ *http.Request) {
		writeError(w, http.StatusNotFound, "not_found")
	})
	r.MethodNotAllowed(func(w http.ResponseWriter, _ *http.Request) {
		writeError(w, http.StatusMethodNotAllowed, "method_not_allowed")
	})

	r.With(s.rateLimit("health", 120, time.Minute, ipKey)).Get("/health", s.health)

	// Uploaded novel covers (public, immutable, random names only).
	r.With(s.rateLimit("cover-serve", 600, time.Minute, ipKey)).
		Get("/uploads/covers/{name}", s.serveCover)
	r.With(s.rateLimit("avatar-serve", 600, time.Minute, ipKey)).
		Get("/uploads/avatars/{name}", s.serveAvatar)
	r.With(s.rateLimit("banner-serve", 600, time.Minute, ipKey)).
		Get("/uploads/banners/{name}", s.serveBanner)
	// optionalAuth: gambar post 18+ hanya dilayani ke viewer
	// berhak (gate dewasa menyala/author/staff), dicek handler.
	r.With(s.optionalAuth, s.rateLimit("post-image-serve", 600, time.Minute, ipKey)).
		Get("/uploads/posts/{name}", s.featureGone)
	// optionalAuth: unggahan galeri Ilustrator mengikuti
	// visibilitas itemnya (publik terbuka, pesanan/pribadi
	// hanya pemilik), dicek handler.
	r.With(s.optionalAuth, s.rateLimit("portfolio-image-serve", 600, time.Minute, ipKey)).
		Get("/uploads/portfolio/{name}", s.featureGone)
	// optionalAuth: halaman komik + audio bab adaptasi adalah isi
	// berbayar — handler menggate entitlement bab yang merujuk
	// file (adaptation_media.go), bukan publik seperti cover.
	r.With(s.optionalAuth, s.rateLimit("comic-page-serve", 600, time.Minute, ipKey)).
		Get("/uploads/comics/{name}", s.featureGone)
	r.With(s.optionalAuth, s.rateLimit("adaptation-audio-serve", 600, time.Minute, ipKey)).
		Get("/uploads/audio/{name}", s.featureGone)

	r.Route("/api/v1", func(r chi.Router) {
		// Auth: credential endpoints rate limited per IP (stuffing /
		// signup spam), each in its OWN bucket: register/verify
		// count every request, login counts failures only
		// (rateLimitFailures), so cycling through accounts or
		// re-logging-in during an audit cannot lock the IP out of
		// login, and signup spam cannot either. Refresh/logout get
		// a far higher ceiling: access tokens live 15 minutes, so a
		// busy Studio session (autosave + parallel panels)
		// refreshes often, and a 429 there used to look like a
		// random logout (P0-7).
		// Per-IP plus per-account (email) buckets: IP-only limits
		// miss distributed stuffing against one account and
		// email-bombing one victim (each forgot-password also
		// invalidates the victim's previous reset link). Login
		// email buckets count failures only; the account-wide
		// ceiling is generous so a victim lockout needs sustained
		// effort and self-resets hourly.
		r.With(s.rateLimit("auth-register", 15, time.Minute, ipKey),
			s.rateLimitEmail("auth-register-email", 5, time.Hour, false)).
			Post("/auth/register", s.register)
		// Public username check for the register form.
		r.With(s.rateLimit("auth-username-check", 60, time.Minute, ipKey)).
			Get("/auth/username-available", s.publicUsernameAvailable)
		r.With(s.rateLimit("auth-login-attempts", 120, time.Minute, ipKey),
			s.rateLimitFailures("auth-login", 30, time.Minute, ipKey),
			s.rateLimitEmailFailures("auth-login-email-ip", 10, 15*time.Minute, true),
			s.rateLimitEmailFailures("auth-login-email", 100, time.Hour, false)).
			Post("/auth/login", s.login)
		r.With(s.rateLimit("auth-suspension-appeal", 10, time.Hour, ipKey)).
			Post("/auth/suspension-appeal", s.suspensionAppeal)
		r.With(s.rateLimit("auth-forgot-password", 10, time.Minute, ipKey),
			s.rateLimitEmail("auth-forgot-email", 3, time.Hour, false)).
			Post("/auth/forgot-password", s.forgotPassword)
		r.With(s.rateLimit("auth-reset-password", 10, time.Minute, ipKey)).
			Post("/auth/reset-password", s.resetPassword)
		// Email verification (000021 sybil gate): POST JSON or
		// GET mail-link token; resend needs a session.
		r.Group(func(r chi.Router) {
			r.Use(s.rateLimit("auth-verify", 30, time.Minute, ipKey))
			r.Post("/auth/verify-email", s.verifyEmail)
			r.Get("/auth/verify-email", s.verifyEmail)
		})
		r.With(s.requireAuth, s.rateLimit("auth-resend", 10, time.Hour, userKey)).
			Post("/auth/resend-verification", s.resendVerification)
		r.Group(func(r chi.Router) {
			r.Use(s.rateLimit("auth-refresh", 300, time.Minute, ipKey))
			r.Post("/auth/refresh", s.refresh)
			r.Post("/auth/logout", s.logout)
		})
		// Google OAuth AKSPEN (google_auth.go +
		// akspen_google_oauth.go): config/start/callback/
		// exchange hidup; pending/complete Novelovia sengaja
		// tidak didaftarkan (akun baru dibuat otomatis member
		// di callback). Start/callback/exchange bucket IP
		// sendiri supaya spam OAuth tidak mengunci login biasa.
		r.With(s.rateLimit("auth-google-config", 120, time.Minute, ipKey)).
			Get("/auth/google/config", s.googleConfig)
		r.With(s.rateLimit("auth-google-start", 30, time.Minute, ipKey)).
			Get("/auth/google/start", s.googleStart)
		r.With(s.rateLimit("auth-google-callback", 30, time.Minute, ipKey)).
			Get("/auth/google/callback", s.googleCallback)
		r.With(s.rateLimit("auth-google-exchange", 30, time.Minute, ipKey)).
			Post("/auth/google/exchange", s.googleExchange)

		r.With(s.requireAuth, s.rateLimit("me", 300, time.Minute, userKey)).Get("/me", s.me)
		r.With(s.requireAuth, s.rateLimit("achievements", 60, time.Minute, userKey)).Get("/me/achievements", s.myAchievements)
		r.With(s.requireAuth, s.rateLimit("ad-unlock", 30, time.Minute, userKey)).Post("/me/ad-unlock/chapters/{id}", s.featureGone)
		r.With(s.requireAuth, s.rateLimit("reports", 30, time.Minute, userKey)).
			Post("/reports", s.createReport)
		// Original-author plagiarism claims (plagiarism.go): login
		// required (redirect needs a recipient account), same queue
		// as automatic detections.
		r.With(s.requireAuth, s.rateLimit("reports", 30, time.Minute, userKey)).
			Post("/novels/{slug}/plagiarism-claims", s.createPlagiarismClaim)
		r.With(s.requireAuth, s.rateLimit("reports", 30, time.Minute, userKey)).
			Get("/me/plagiarism-claims", s.myPlagiarismClaims)
		// Behavior deterrent signals (watermark.go): own account
		// only, kind allowlist, tight rate limit so the endpoint
		// cannot be used to flood the review queue.
		r.With(s.requireAuth, s.rateLimit("behavior-signal", 10, time.Minute, userKey)).
			Post("/me/behavior-signal", s.behaviorSignal)
		r.With(s.requireAuth, s.rateLimit("content", 180, time.Minute, userIPKey)).
			Get("/novels/{slug}/audiobook", s.featureGone)
		r.With(s.requireAuth, s.rateLimit("content", 180, time.Minute, userIPKey)).
			Get("/novels/{slug}/audiobook/{number}/audio", s.featureGone)
		// Profile settings (Pengaturan). Credential changes get a
		// tight per-user limit (password guessing against the
		// current-password check).
		r.With(s.requireAuth, s.rateLimit("profile", 60, time.Minute, userKey)).
			Patch("/me/profile", s.patchProfile)
		r.With(s.requireAuth, s.rateLimit("username-check", 60, time.Minute, userKey)).
			Get("/me/username-available", s.usernameAvailable)
		r.Group(func(r chi.Router) {
			r.Use(s.requireAuth)
			r.Use(s.rateLimit("avatar-upload", 30, time.Hour, userKey))
			r.Post("/me/avatar", s.uploadAvatar)
			r.Delete("/me/avatar", s.removeAvatar)
			r.Post("/me/banner", s.uploadBanner)
			r.Delete("/me/banner", s.removeBanner)
		})
		r.Group(func(r chi.Router) {
			r.Use(s.requireAuth)
			r.Use(s.rateLimit("follows", 120, time.Minute, userKey))
			r.Post("/users/{id}/follow", s.featureGone)
			r.Delete("/users/{id}/follow", s.featureGone)
		})
		r.Group(func(r chi.Router) {
			r.Use(s.requireAuth)
			r.Use(s.rateLimit("profile-credentials", 10, time.Minute, userKey))
			r.Post("/me/change-password", s.changePassword)
			r.Patch("/me/email", s.changeEmail)
			r.Delete("/me/email/pending", s.cancelPendingEmail)
		})
		r.With(s.requireAuth,
			s.rateLimit("account-delete", 5, time.Hour, userKey)).
			Delete("/me/account", s.deleteMyAccount)

		// Katalog warisan Novelovia tetap 410: katalog AKSPEN
		// yang hidup adalah /akspen-novels (000127, gratis sesama
		// member). Karya yang tidak diterbitkan penulisnya tetap
		// pribadi di /author/novels/* + export file.
		// /tags tetap hidup: picker genre/tag di form studio.
		r.Group(func(r chi.Router) {
			r.Use(s.rateLimit("public", 600, time.Minute, ipKey))
			r.With(s.optionalAuth).Get("/novels", s.featureGone)
			r.With(s.optionalAuth).Get("/tags", s.listTags)
			r.With(s.optionalAuth).Get("/novels/{slug}", s.featureGone)
			r.With(s.optionalAuth).Get("/novels/{slug}/chapters", s.featureGone)
			// Public creator profile: public-only payload (see
			// userProfile), readable without login for discovery;
			// optionalAuth only lets owner/staff see a suspended
			// account's profile. Same per-IP public rate limit.
			r.With(s.optionalAuth).Get("/users/{id}/profile", s.userProfile)
			r.With(s.optionalAuth, s.rateLimit("akspen-novels-read", 300, time.Minute, ipKey)).Get("/users/{id}/followers", s.listUserFollowers)
			r.With(s.optionalAuth, s.rateLimit("akspen-novels-read", 300, time.Minute, ipKey)).Get("/users/{id}/following", s.listUserFollowing)
			r.With(s.optionalAuth).Get("/users/{id}/portfolio", s.featureGone)
			// Public reading lists (000065): a user's public shelves
			// + one list's novels. Private lists 404 for non-owners
			// inside the handlers; novel visibility re-checked there.
			r.With(s.optionalAuth).Get("/users/{id}/reading-lists", s.featureGone)
			r.With(s.optionalAuth).Get("/reading-lists/{id}", s.featureGone)
			// Komunitas dihapus di AKSPEN RUSA: semua route
			// postingan 410 feature_removed (handler lama tetap
			// di tree, tidak ter-route).
			r.With(s.optionalAuth).Get("/posts", s.featureGone)
			r.With(s.optionalAuth).Get("/posts/{id}", s.featureGone)
			r.With(s.optionalAuth).Get("/posts/{id}/comments", s.featureGone)
			r.With(s.optionalAuth).Get("/hero-slides", s.listPublicHeroSlides)
			r.With(s.optionalAuth).Get("/home-sections", s.listPublicHomeSections)
			// AKSPEN RUSA dynamic content: materials + homepage
			// config are public reads (drafts never leave the
			// server); staff may read them too, unlike the
			// reader catalogue, so /admin previews work.
			r.With(s.optionalAuth).Get("/akspen-material-types", s.listAkspenMaterialTypes)
			r.With(s.optionalAuth).Get("/akspen-materials", s.listAkspenMaterials)
			r.With(s.optionalAuth).Get("/akspen-materials/{slug}", s.getAkspenMaterial)
			r.With(s.optionalAuth).Get("/akspen-home", s.getAkspenHome)
			// Tentang Kami dinamis (000132, akspen_about.go):
			// baca publik, edit admin izin hero_manage.
			r.With(s.optionalAuth).Get("/akspen-about", s.getAkspenAbout)
			r.With(s.optionalAuth).Get("/akspen-announcements", s.listPublicAkspenAnnouncements)
			r.With(s.rateLimit("akspen-announcement-go", 30, time.Minute, ipKey)).
				Get("/akspen-announcements/{id}/go", s.akspenAnnouncementGo)
			r.With(s.optionalAuth).Get("/akspen-tools-config", s.getAkspenToolsConfig)
			r.With(s.optionalAuth, s.rateLimit("akspen-feature-flags", 300, time.Minute, ipKey)).
				Get("/akspen-feature-flags", s.listFeatureFlags)
			r.With(s.optionalAuth, s.rateLimit("akspen-feature-flags", 300, time.Minute, ipKey)).
				Get("/akspen-killed-sources", s.listKilledSources)
			// Kamus Istilah Kepenulisan (000104) + Cek KBBI
			// lokal (dataset GitHub di server, tanpa API luar).
			r.With(s.optionalAuth, s.rateLimit("akspen-glossary", 300, time.Minute, ipKey)).
				Get("/akspen-glossary", s.listAkspenGlossary)
			r.With(s.optionalAuth, s.rateLimit("kbbi-lookup", 300, time.Minute, ipKey)).
				Get("/kbbi", s.lookupKbbi)
			r.With(s.optionalAuth, s.rateLimit("kbbi-autocomplete", 600, time.Minute, ipKey)).
				Get("/kbbi/autocomplete", s.autocompleteKbbi)
			r.With(s.optionalAuth, s.rateLimit("kbbi-list", 300, time.Minute, ipKey)).
				Get("/kbbi/list", s.listKbbi)
			r.With(s.optionalAuth, s.rateLimit("english-dict", 300, time.Minute, ipKey)).
				Get("/english-dict", s.lookupEnglishDict)
			// API Tools eksternal (panel Node terpisah): proxy
			// timeout pendek + fallback subset lokal bila panel
			// mati/belum dikonfigurasi (akspen_tools_api.go).
			r.With(s.optionalAuth, s.rateLimit("akspen-tools-api", 300, time.Minute, ipKey)).
				Get("/tools/registry", s.listToolsRegistry)
			r.With(s.optionalAuth, s.rateLimit("akspen-tools-api", 300, time.Minute, ipKey)).
				Get("/tools/entries", s.listToolsEntries)
			r.With(s.optionalAuth, s.rateLimit("akspen-tools-api", 300, time.Minute, ipKey)).
				Get("/tools/entries/{type}/{term}", s.getToolsEntry)
			// Translate proxy memakai kuota/IP server ke API luar:
			// member login saja + batas per user, bukan publik
			// (sebelumnya tamu bisa membakar kuota MyMemory/IP
			// server lewat 300 req/menit per IP).
			r.With(s.requireAuth, s.rateLimit("translate", 60, time.Minute, userKey),
				s.rateLimit("translate-ip", 120, time.Minute, ipKey)).
				Get("/translate", s.translateProxy)
			// Jalur badge ujian materi (000101, akspen_exams.go):
			// tamu melihat jalurnya, member sekalian progresnya.
			r.With(s.optionalAuth).Get("/akspen-badge-paths", s.listAkspenBadgePathsHandler)
			// Komentar materi (000105): publik membaca di bawah
			// Klasifikasi detail materi.
			r.With(s.optionalAuth, s.rateLimit("akspen-material-comments-read", 300, time.Minute, ipKey)).
				Get("/akspen-materials/{slug}/comments", s.listAkspenMaterialComments)
			// Novel gratis sesama member (000127, akspen_novels.go):
			// katalog/detail/profil penulis boleh dilihat tamu,
			// isi bab + interaksi wajib login (rute di bawah).
			// Rute statis mine/bookmarks/authors didaftarkan di
			// grup member; chi mendahulukan segmen statis atas
			// {slug}.
			r.With(s.optionalAuth, s.rateLimit("akspen-novels-read", 300, time.Minute, ipKey)).
				Get("/akspen-novels", s.listAkspenNovels)
			r.With(s.optionalAuth, s.rateLimit("akspen-novels-read", 300, time.Minute, ipKey)).
				Get("/akspen-novels/authors/{id}", s.getAkspenNovelAuthor)
			// Ikuti penulis (000131): status boleh tamu,
			// follow/unfollow + daftar diikuti wajib login
			// (rute member di bawah).
			r.With(s.optionalAuth, s.rateLimit("akspen-novels-read", 300, time.Minute, ipKey)).
				Get("/akspen-novels/authors/{id}/follow", s.getAkspenAuthorFollow)
			r.With(s.optionalAuth, s.rateLimit("akspen-novels-read", 300, time.Minute, ipKey)).
				Get("/akspen-novels/{slug}", s.getAkspenNovel)
			r.With(s.rateLimit("akspen-email-webhook", 300, time.Hour, ipKey)).
				Post("/webhooks/akspen-email", s.akspenEmailWebhook)
			// Marketplace/jobs/talenta dihapus di AKSPEN RUSA:
			// 410 feature_removed.
			r.With(s.optionalAuth).Get("/marketplace/jobs", s.featureGone)
			r.With(s.optionalAuth).Get("/marketplace/jobs/{id}", s.featureGone)
			r.With(s.optionalAuth).Get("/talent", s.featureGone)
			r.With(s.optionalAuth).Get("/cover-jobs", s.featureGone)
			r.With(s.optionalAuth).Get("/audiobook/jobs", s.featureGone)
			r.With(s.optionalAuth).Get("/voice-samples/{userId}", s.featureGone)
			// /internal/full-catalog-export dihapus (audit
			// 2026-12-27): tidak ada katalog/ekspor publik di
			// AKSPEN dan link tersembunyi di DOM tiap halaman
			// adalah bau SEO/a11y. Hit langsung = 404 biasa
			// dari NotFound, tanpa flag/throttle.
		})

		// Ujian materi AKSPEN (000101): quiz + praktik akhir per
		// materi, member saja. Submit dibatasi per user supaya
		// kunci jawaban tidak bisa ditebak brute-force dan antrean
		// penilaian praktik tidak dibanjiri.
		r.With(s.requireAuth, s.rateLimit("akspen-exam-read", 300, time.Minute, userKey)).
			Get("/akspen-materials/{slug}/quiz", s.getAkspenMaterialQuiz)
		r.With(s.requireAuth, s.rateLimit("akspen-quiz-submit", 60, time.Hour, userKey)).
			Post("/akspen-materials/{slug}/quiz/submit", s.submitAkspenMaterialQuiz)
		r.With(s.requireAuth, s.rateLimit("akspen-exam-read", 300, time.Minute, userKey)).
			Get("/akspen-materials/{slug}/practice", s.getAkspenMaterialPractice)
		r.With(s.requireAuth, s.rateLimit("akspen-exam-read", 300, time.Minute, userKey)).
			Get("/akspen-practices", s.listAkspenPractices)
		r.With(s.requireAuth, s.rateLimit("akspen-practice-submit", 30, time.Hour, userKey)).
			Post("/akspen-materials/{slug}/practice/submit", s.submitAkspenMaterialPractice)

		// Komentar materi (000105): member komentar/balas/hapus
		// miliknya, admin moderasi hapus di handler yang sama.
		r.With(s.requireAuth, s.rateLimit("akspen-material-comments-write", 60, time.Hour, userKey)).
			Post("/akspen-materials/{slug}/comments", s.createAkspenMaterialComment)
		r.With(s.requireAuth, s.rateLimit("akspen-material-comments-write", 60, time.Hour, userKey)).
			Delete("/akspen-materials/{slug}/comments/{commentId}", s.deleteAkspenMaterialComment)

		// Bookmark materi (000129): simpan/lepas + daftar saya,
		// member saja; rute statis bookmarks didahulukan chi
		// atas {slug} publik di atas.
		r.With(s.requireAuth, s.rateLimit("akspen-material-bookmarks-read", 300, time.Minute, userKey)).
			Get("/akspen-materials/bookmarks", s.listMyAkspenMaterialBookmarks)
		r.With(s.requireAuth, s.rateLimit("akspen-material-bookmark", 120, time.Minute, userKey)).
			Post("/akspen-materials/{slug}/bookmark", s.bookmarkAkspenMaterial)
		r.With(s.requireAuth, s.rateLimit("akspen-material-bookmark", 120, time.Minute, userKey)).
			Delete("/akspen-materials/{slug}/bookmark", s.unbookmarkAkspenMaterial)

		// Selesai dibaca materi: ringkasan progres dari Tes
		// Pemahaman yang pernah diluluskan (tanpa tombol/tabel
		// manual), member saja; rute statis completions
		// didahulukan chi atas {slug} publik di atas.
		r.With(s.requireAuth, s.rateLimit("akspen-material-completions-read", 300, time.Minute, userKey)).
			Get("/akspen-materials/completions", s.getAkspenMaterialCompletions)

		// Novel gratis sesama member (000127): baca bab, publish/
		// unpublish karya Studio sendiri, like/bookmark/rating,
		// komentar per bab. Semua gratis, tanpa koin.
		r.With(s.requireAuth, s.rateLimit("akspen-novels-read", 300, time.Minute, userKey)).
			Get("/akspen-novels/mine", s.listMyAkspenNovels)
		r.With(s.requireAuth, s.rateLimit("akspen-novels-read", 300, time.Minute, userKey)).
			Get("/akspen-novels/bookmarks", s.listMyAkspenBookmarks)
		r.With(s.requireAuth, s.rateLimit("akspen-novel-chapter-read", 180, time.Minute, userIPKey)).
			Get("/akspen-novels/{slug}/chapters/{number}", s.readAkspenChapter)
		r.With(s.requireAuth, s.rateLimit("akspen-novel-publish", 120, time.Hour, userKey)).
			Post("/akspen-novels/{slug}/publish", s.publishAkspenNovel)
		r.With(s.requireAuth, s.rateLimit("akspen-novel-publish", 120, time.Hour, userKey)).
			Post("/akspen-novels/{slug}/unpublish", s.unpublishAkspenNovel)
		r.With(s.requireAuth, s.rateLimit("akspen-novel-publish", 120, time.Hour, userKey)).
			Post("/akspen-novels/{slug}/chapters/{number}/publish", s.publishAkspenChapter)
		r.With(s.requireAuth, s.rateLimit("akspen-novel-publish", 120, time.Hour, userKey)).
			Post("/akspen-novels/{slug}/chapters/{number}/unpublish", s.unpublishAkspenChapter)
		r.With(s.requireAuth, s.rateLimit("akspen-novel-publish", 120, time.Hour, userKey)).
			Post("/akspen-novels/{slug}/chapters/{number}/schedule", s.scheduleAkspenChapter)
		r.With(s.requireAuth, s.rateLimit("akspen-novel-publish", 120, time.Hour, userKey)).
			Delete("/akspen-novels/{slug}/chapters/{number}/schedule", s.unscheduleAkspenChapter)
		r.With(s.requireAuth, s.rateLimit("akspen-novel-interact", 120, time.Minute, userKey)).
			Post("/akspen-novels/{slug}/like", s.likeAkspenNovel)
		r.With(s.requireAuth, s.rateLimit("akspen-novel-interact", 120, time.Minute, userKey)).
			Delete("/akspen-novels/{slug}/like", s.unlikeAkspenNovel)
		r.With(s.requireAuth, s.rateLimit("akspen-novel-interact", 120, time.Minute, userKey)).
			Post("/akspen-novels/{slug}/bookmark", s.bookmarkAkspenNovel)
		r.With(s.requireAuth, s.rateLimit("akspen-novel-interact", 120, time.Minute, userKey)).
			Delete("/akspen-novels/{slug}/bookmark", s.unbookmarkAkspenNovel)
		r.With(s.requireAuth, s.rateLimit("akspen-novel-interact", 120, time.Minute, userKey)).
			Put("/akspen-novels/{slug}/rating", s.putAkspenNovelRating)
		r.With(s.requireAuth, s.rateLimit("akspen-novel-interact", 120, time.Minute, userKey)).
			Delete("/akspen-novels/{slug}/rating", s.deleteAkspenNovelRating)
		r.With(s.requireAuth, s.rateLimit("akspen-novel-comments-read", 300, time.Minute, userKey)).
			Get("/akspen-novels/{slug}/chapters/{number}/comments", s.listAkspenChapterComments)
		r.With(s.requireAuth, s.rateLimit("akspen-novel-comments-write", 60, time.Hour, userKey)).
			Post("/akspen-novels/{slug}/chapters/{number}/comments", s.createAkspenChapterComment)
		r.With(s.requireAuth, s.rateLimit("akspen-novel-comments-write", 60, time.Hour, userKey)).
			Delete("/akspen-novels/{slug}/chapters/{number}/comments/{commentId}", s.deleteAkspenChapterComment)
		// Ikuti penulis (000131, akspen_follows.go).
		r.With(s.requireAuth, s.rateLimit("akspen-novel-interact", 120, time.Minute, userKey)).
			Post("/akspen-novels/authors/{id}/follow", s.followAkspenAuthor)
		r.With(s.requireAuth, s.rateLimit("akspen-novel-interact", 120, time.Minute, userKey)).
			Delete("/akspen-novels/authors/{id}/follow", s.unfollowAkspenAuthor)
		r.With(s.requireAuth, s.rateLimit("akspen-novels-read", 300, time.Minute, userKey)).
			Get("/me/following", s.listMyFollowing)

		// Tanya AI AKSPEN (000102, akspen_ai.go): chat member
		// proxy Gemini + riwayatnya. Batas utama adalah kuota
		// harian per member di handler; rate limit di sini hanya
		// rem burst supaya satu member tidak menembak paralel.
		r.With(s.requireAuth, s.rateLimit("akspen-ai-chat", 10, time.Minute, userKey)).
			Post("/akspen-ai/chat", s.akspenAIChat)
		r.With(s.requireAuth, s.rateLimit("akspen-ai-chat", 10, time.Minute, userKey)).
			Post("/akspen-ai/analyze", s.akspenAIAnalyze)
		// Novel AI web (akspen_ai_novel.go): outline + bab
		// utuh member login, kuota harian bersama Tanya AI;
		// step bab beranggaran panjang (requestTimeoutForPath).
		r.With(s.requireAuth, s.rateLimit("akspen-ai-chat", 10, time.Minute, userKey)).
			Post("/akspen-ai/novel", s.akspenAINovel)
		// AI Studio Sastra (akspen_ai_studio.go): panel AI
		// editor berkkonteks karya/bab/tokoh/worldbuilding,
		// pemilik/staff saja di handler, kuota bersama.
		r.With(s.requireAuth, s.rateLimit("akspen-ai-chat", 10, time.Minute, userKey)).
			Post("/author/novels/{slug}/studio-ai", s.akspenAIStudio)
		r.With(s.requireAuth, s.rateLimit("akspen-ai-history", 120, time.Minute, userKey)).
			Get("/akspen-ai/history", s.akspenAIHistory)

		// Bot WA Rinara-MD (akspen_bot.go): token bersama env
		// AKSPEN_BOT_TOKEN dicek paling luar (requireAkspenBotToken)
		// sebelum rate limit, supaya permintaan tanpa token sah
		// tidak menghabiskan jatah bot. Semua pemanggil sah datang
		// dari satu IP bot, jadi batas per-IP di sini rem kasar;
		// batas per member/akun ditegakkan di handler/DB (attempt
		// quiz harian, kegagalan tautan per email).
		r.With(s.requireAkspenBotToken,
			s.rateLimit("akspen-bot-analyze", 10, time.Minute, ipKey)).
			Post("/bot/analyze", s.akspenBotAnalyze)
		// Cover premium (akspen_bot_cover.go): generate gambar
		// jauh lebih mahal/lambat dari teks, rem per IP bot
		// lebih ketat; kuota per member premium di bot.
		r.With(s.requireAkspenBotToken,
			s.rateLimit("akspen-bot-cover", 5, time.Minute, ipKey)).
			Post("/bot/cover", s.akspenBotCover)
		// Tautan akun: endpoint kredensial, ketat di kegagalan —
		// 5 gagal/15 menit per email (tebakan kata sandi satu akun
		// berhenti) + 20 gagal/15 menit per IP bot + rem percobaan
		// 120/jam per IP bot (biaya bcrypt). Sukses tidak menghabiskan
		// ember kegagalan.
		r.With(s.requireAkspenBotToken,
			s.rateLimit("akspen-bot-link", 120, time.Hour, ipKey),
			s.rateLimitFailures("akspen-bot-link-fail", 20, 15*time.Minute, ipKey),
			s.rateLimitEmailFailures("akspen-bot-link-email", 5, 15*time.Minute, false)).
			Post("/bot/link", s.akspenBotLink)
		r.With(s.requireAkspenBotToken,
			s.rateLimit("akspen-bot-unlink", 60, time.Hour, ipKey)).
			Delete("/bot/link", s.akspenBotUnlink)
		r.With(s.requireAkspenBotToken,
			s.rateLimit("akspen-bot-me", 600, time.Minute, ipKey)).
			Get("/bot/me", s.akspenBotMe)
		r.With(s.requireAkspenBotToken,
			s.rateLimit("akspen-bot-quiz-read", 300, time.Minute, ipKey)).
			Get("/bot/quiz/{slug}", s.akspenBotQuiz)
		r.With(s.requireAkspenBotToken,
			s.rateLimit("akspen-bot-quiz-submit", 300, time.Hour, ipKey)).
			Post("/bot/quiz/{slug}/submit", s.akspenBotQuizSubmit)

		// Analisis Admin (000120, akspen_analysis_admin.go):
		// member mengajukan analisis bab/dialog/narasi ke AI/
		// admin/keduanya + riwayat + penilaian ulang. Batas
		// antrean menunggu ditegakkan di handler; rate limit
		// di sini rem burst pembuatan riwayat mode ai.
		r.With(s.requireAuth, s.rateLimit("akspen-analysis-create", 30, time.Hour, userKey)).
			Post("/akspen-analysis-requests", s.createAkspenAnalysisRequest)
		r.With(s.requireAuth, s.rateLimit("akspen-analysis-read", 300, time.Minute, userKey)).
			Get("/akspen-analysis-requests", s.listAkspenAnalysisRequests)
		r.With(s.requireAuth, s.rateLimit("akspen-analysis-read", 300, time.Minute, userKey)).
			Get("/akspen-analysis-requests/{id}", s.getAkspenAnalysisRequest)
		r.With(s.requireAuth, s.rateLimit("akspen-analysis-create", 30, time.Hour, userKey)).
			Post("/akspen-analysis-requests/{id}/reassess", s.reassessAkspenAnalysisRequest)

		// Flashcard SRS + catatan kosakata pribadi (000121,
		// akspen_flashcards.go): member saja, baris milik
		// sendiri; jadwal SM-2 dihitung server.
		r.With(s.requireAuth, s.rateLimit("akspen-flashcard-write", 120, time.Hour, userKey)).
			Post("/akspen-flashcards", s.createAkspenFlashcard)
		r.With(s.requireAuth, s.rateLimit("akspen-flashcard-read", 300, time.Minute, userKey)).
			Get("/akspen-flashcards", s.listAkspenFlashcards)
		r.With(s.requireAuth, s.rateLimit("akspen-flashcard-write", 120, time.Hour, userKey)).
			Patch("/akspen-flashcards/{id}", s.updateAkspenFlashcard)
		r.With(s.requireAuth, s.rateLimit("akspen-flashcard-write", 120, time.Hour, userKey)).
			Delete("/akspen-flashcards/{id}", s.deleteAkspenFlashcard)
		r.With(s.requireAuth, s.rateLimit("akspen-flashcard-review", 600, time.Hour, userKey)).
			Post("/akspen-flashcards/{id}/review", s.reviewAkspenFlashcard)
		r.With(s.requireAuth, s.rateLimit("akspen-vocab-note-write", 120, time.Hour, userKey)).
			Post("/akspen-vocab-notes", s.createAkspenVocabNote)
		r.With(s.requireAuth, s.rateLimit("akspen-flashcard-read", 300, time.Minute, userKey)).
			Get("/akspen-vocab-notes", s.listAkspenVocabNotes)
		r.With(s.requireAuth, s.rateLimit("akspen-vocab-note-write", 120, time.Hour, userKey)).
			Patch("/akspen-vocab-notes/{id}", s.updateAkspenVocabNote)
		r.With(s.requireAuth, s.rateLimit("akspen-vocab-note-write", 120, time.Hour, userKey)).
			Delete("/akspen-vocab-notes/{id}", s.deleteAkspenVocabNote)
		// Kerangka tools + SRS lanjutan (000123).
		r.With(s.requireAuth, s.rateLimit("akspen-flashcard-read", 300, time.Minute, userKey)).
			Get("/akspen-srs-settings", s.getSrsSettings)
		r.With(s.requireAuth, s.rateLimit("akspen-flashcard-write", 120, time.Hour, userKey)).
			Put("/akspen-srs-settings", s.putSrsSettings)
		r.With(s.requireAuth, s.rateLimit("akspen-flashcard-import", 20, time.Hour, userKey)).
			Post("/akspen-flashcards/import", s.importAkspenFlashcards)
		r.With(s.requireAuth, s.rateLimit("akspen-flashcard-read", 300, time.Minute, userKey)).
			Get("/akspen-flashcards/export", s.exportAkspenFlashcards)
		r.With(s.requireAuth, s.rateLimit("akspen-tool-shell-read", 300, time.Minute, userKey)).
			Get("/akspen-tool-favorites", s.listToolFavorites)
		r.With(s.requireAuth, s.rateLimit("akspen-tool-shell-write", 300, time.Hour, userKey)).
			Put("/akspen-tool-favorites/{slug}", s.putToolFavorite)
		r.With(s.requireAuth, s.rateLimit("akspen-tool-shell-write", 300, time.Hour, userKey)).
			Delete("/akspen-tool-favorites/{slug}", s.deleteToolFavorite)
		r.With(s.requireAuth, s.rateLimit("akspen-tool-shell-read", 300, time.Minute, userKey)).
			Get("/akspen-tool-saves", s.listToolSaves)
		r.With(s.requireAuth, s.rateLimit("akspen-tool-shell-write", 300, time.Hour, userKey)).
			Post("/akspen-tool-saves", s.createToolSave)
		r.With(s.requireAuth, s.rateLimit("akspen-tool-shell-write", 60, time.Hour, userKey)).
			Post("/akspen-tool-saves/claim", s.claimToolSaves)
		r.With(s.requireAuth, s.rateLimit("akspen-tool-shell-write", 300, time.Hour, userKey)).
			Delete("/akspen-tool-saves/{id}", s.deleteToolSave)

		// Novel likes: idempotent like/unlike, rate limited per user
		// like comments/coins.
		r.Group(func(r chi.Router) {
			r.Use(s.requireAuth)
			r.Use(s.rateLimit("likes", 60, time.Minute, userKey))
			r.Post("/novels/{slug}/like", s.featureGone)
			r.Delete("/novels/{slug}/like", s.featureGone)
		})

		// Komunitas writes: 410 feature_removed (lihat di atas).
		r.With(s.requireAuth,
			s.rateLimit("post-image-upload", 30, time.Hour, userKey)).
			Post("/posts/image", s.featureGone)
		r.With(s.requireAuth,
			s.rateLimit("posts-write", 60, time.Minute, userKey)).
			Post("/posts", s.featureGone)
		r.With(s.requireAuth,
			s.rateLimit("post-likes", 60, time.Minute, userKey)).
			Post("/posts/{id}/like", s.featureGone)
		r.With(s.requireAuth,
			s.rateLimit("post-comments", 60, time.Minute, userKey)).
			Post("/posts/{id}/comments", s.featureGone)
		// Share counting: guests may share the public feed; the
		// per-IP ceiling keeps the counter from being flooded.
		r.With(s.optionalAuth,
			s.rateLimit("post-shares", 30, time.Minute, ipKey)).
			Post("/posts/{id}/share", s.featureGone)
		r.With(s.requireAuth,
			s.rateLimit("reports", 30, time.Minute, userKey)).
			Post("/posts/{id}/report", s.featureGone)
		// Gift fansart/cosplay (fansart_gift.go): split platform/
		// penulis novel asal/pembuat, ledger server-side.
		r.With(s.requireAuth,
			s.rateLimit("gift", 30, time.Hour, userKey)).
			Post("/posts/{id}/gift", s.featureGone)
		r.With(s.requireAuth,
			s.rateLimit("posts-write", 60, time.Minute, userKey)).
			Delete("/posts/{id}", s.featureGone)
		r.With(s.requireAuth,
			s.rateLimit("post-comments", 60, time.Minute, userKey)).
			Delete("/posts/{id}/comments/{commentId}", s.featureGone)

		// Search card: popular terms (public) + query logging
		// (anonymous allowed, attributed when logged in). Rate limited
		// per IP so the ranking cannot be flooded cheaply.
		r.With(s.optionalAuth, s.rateLimit("search", 120, time.Minute, ipKey)).
			Get("/search/popular", s.popularSearches)
		r.With(s.optionalAuth, s.rateLimit("search", 120, time.Minute, ipKey)).
			Get("/search/authors", s.searchAuthors)
		r.With(s.optionalAuth, s.rateLimit("search-log", 10, time.Minute, ipKey)).
			Post("/search/log", s.logSearch)

		// Chapter content: reading requires login (Maulana's
		// final rule) — anonymous free AND locked chapters get a
		// clean 401 with zero content; locked chapters then stay
		// paywalled inside the handler (403 chapter_locked).
		// Staff read chapters like members. This per-minute
		// ceiling is only a coarse backstop (120/min is still
		// 2 requests/second sustained — far above infinite
		// scroll + prefetch + several tabs); the real
		// anti-scraper gate is the inline distinct-chapter
		// velocity limit in the handler (chapter_velocity.go),
		// backed by the hourly detectors (abuse.go). Own bucket
		// name so chapter reads never share a counter with the
		// audiobook routes above.
		// Isi bab publik juga tertutup (karya pribadi, lihat di
		// atas); pemilik membaca babnya lewat Studio.
		r.With(s.requireAuth, s.rateLimit("chapter-content", 120, time.Minute, userIPKey)).
			Get("/novels/{slug}/chapters/{number}", s.featureGone)

		// Chapter + paragraph comments (reader). Same read-access rule
		// as chapter content, enforced inside the handlers: locked
		// chapters leak no comments.
		r.Group(func(r chi.Router) {
			r.Use(s.requireAuth)
			r.Use(s.rateLimit("comments", 300, time.Minute, userKey))
			r.Get("/chapters/{id}/comments", s.listComments)
			r.Post("/chapters/{id}/comments", s.createComment)
			r.Delete("/chapters/{id}/comments/{commentId}", s.deleteComment)
		})

		// Author writes. Roles are automatic: writing a first book
		// makes you a writer, so no role gate — ownership is checked
		// inside every handler.
		r.Group(func(r chi.Router) {
			r.Use(s.requireAuth)
			r.Use(s.rateLimit("author", 300, time.Minute, userKey))
			r.Post("/author/novels", s.createNovel)
			r.Patch("/author/novels/{slug}", s.patchNovel)
			// Hapus karya sendiri (soft-delete, hanya pemilik,
			// tercatat audit): batas lebih ketat dari mutasi
			// author biasa.
			r.With(s.rateLimit("author-novel-delete", 30, time.Hour, userKey)).
				Delete("/author/novels/{slug}", s.deleteAuthorNovel)
			r.Patch("/author/novels/{slug}/share-card", s.patchShareCard)
			r.Post("/author/novels/{slug}/chapters", s.createChapter)
			r.Get("/author/novels/{slug}/termbase", s.listTermbase)
			r.Get("/author/novels/{slug}/manuscript-check", s.manuscriptCheck)
			r.Get("/author/novels/{slug}/reader-series", s.authorReaderSeries)
			r.Get("/author/novels/{slug}/earnings-series", s.featureGone)
			r.Put("/author/novels/{slug}/termbase", s.upsertTermbase)
			r.Delete("/author/novels/{slug}/termbase/{entryId}", s.deleteTermbase)
			r.Delete("/author/novels/{slug}/cover", s.removeNovelCover)
		})
		// Manual cover upload (writer already has a cover):
		// upload-then-attach for create, direct attach for the novel
		// manager. Ownership checked in handlers. Tight per-user
		// limit: each upload is up to 5MB of disk, and orphan files
		// are not cleaned up yet, so this must not be a disk-fill
		// vector at the generic author rate.
		r.Group(func(r chi.Router) {
			r.Use(s.requireAuth)
			r.Use(s.rateLimit("cover-upload", 30, time.Hour, userKey))
			r.Post("/author/cover-upload", s.uploadCover)
			r.Post("/author/novels/{slug}/cover", s.uploadNovelCover)
		})
		// Gambar sisipan bab -> R2 (akspen_r2.go): bucket
		// rate-limit sendiri 30/jam, pola cover-upload.
		r.Group(func(r chi.Router) {
			r.Use(s.requireAuth)
			r.Use(s.rateLimit("chapter-image-upload", 30, time.Hour, userKey))
			r.Post("/author/chapter-image-upload", s.uploadChapterImage)
		})

		// Marketplace/jobs/bids/contracts + self-assign
		// capability dihapus di AKSPEN RUSA: 410 feature_removed.
		// Edit bab Studio Sastra di grup ini tetap hidup.
		r.Group(func(r chi.Router) {
			r.Use(s.requireAuth)
			r.Use(s.rateLimit("marketplace", 300, time.Minute, userKey))
			r.Post("/me/capabilities", s.featureGone)
			r.Post("/marketplace/jobs/{id}/bids", s.featureGone)
			r.Post("/marketplace/jobs/{id}/bids/{bidId}/accept", s.featureGone)
			r.Post("/marketplace/jobs/{id}/bids/{bidId}/withdraw", s.featureGone)
			r.Post("/marketplace/jobs/{id}/cancel", s.featureGone)
			r.Get("/me/contracts", s.featureGone)
			r.Get("/me/earnings", s.featureGone)
			r.With(s.rateLimit("export", 30, time.Hour, userKey)).
				Get("/me/earnings/export.csv", s.featureGone)
			r.Get("/marketplace/contracts/{id}", s.featureGone)
			r.Post("/marketplace/contracts/{id}/deliver", s.featureGone)
			r.Post("/marketplace/contracts/{id}/editor-reviews", s.featureGone)
			r.Post("/marketplace/contracts/{id}/editor-reviews/{reviewId}/review", s.featureGone)
			r.Get("/marketplace/contracts/{id}/messages", s.featureGone)
			r.Post("/marketplace/contracts/{id}/messages", s.featureGone)
			r.Get("/marketplace/contracts/{id}/chapters/{number}/source", s.featureGone)
			r.Get("/marketplace/contracts/{id}/drafts/{number}", s.featureGone)
			r.Put("/marketplace/contracts/{id}/drafts/{number}", s.featureGone)
			r.Get("/marketplace/contracts/{id}/drafts/{number}/versions", s.featureGone)
			r.Get("/marketplace/contracts/{id}/drafts/{number}/versions/{vid}", s.featureGone)
			// Accept milestone menerbitkan bab terjemahan: tertutup di
			// Studio Nulis pribadi (tidak ada publish).
			r.Post("/marketplace/contracts/{id}/milestones/{milestoneId}/accept", s.featureGone)
			r.Post("/marketplace/contracts/{id}/milestones/{milestoneId}/reject", s.featureGone)
			r.Post("/marketplace/contracts/{id}/complete", s.featureGone)
			r.Post("/marketplace/contracts/{id}/cancel", s.featureGone)
			r.Post("/marketplace/contracts/{id}/dispute", s.featureGone)
			r.Post("/marketplace/contracts/{id}/retainer/charge", s.featureGone)
			r.Post("/marketplace/contracts/{id}/ratings", s.featureGone)
			r.Get("/marketplace/contracts/{id}/document", s.featureGone)
			r.Get("/marketplace/contracts/{id}/history", s.featureGone)
			r.Post("/marketplace/contracts/{id}/report", s.featureGone)
			r.Get("/marketplace/contracts/{id}/deadline-extensions", s.featureGone)
			r.Post("/marketplace/contracts/{id}/deadline-extension", s.featureGone)
			r.Post("/marketplace/contracts/{id}/deadline-extension/{eid}/approve", s.featureGone)
			r.Post("/marketplace/contracts/{id}/deadline-extension/{eid}/reject", s.featureGone)
			// Editor chapter editing (author/admin/active editor checked
			// inside the handler, so no role middleware here).
			r.Patch("/author/novels/{slug}/chapters/{number}", s.editChapter)
			// Draf perubahan bab terbit (000082): publish/discard
			// the pending edit of a live chapter (author/staff
			// only, checked inside the handlers).
			// Terbitkan Perubahan tertutup: Studio Nulis pribadi tidak
			// punya versi terbit; autosave menyimpan draf pribadi.
			r.Post("/author/novels/{slug}/chapters/{number}/pending-edit/publish", s.featureGone)
			r.Delete("/author/novels/{slug}/chapters/{number}/pending-edit", s.discardPendingEdit)
		})
		// Posting job: 410 feature_removed.
		r.With(s.requireAuth,
			s.rateLimit("marketplace", 300, time.Minute, userKey)).
			Post("/marketplace/jobs", s.featureGone)
		// Resolusi sengketa marketplace: 410 feature_removed.
		r.With(s.requireAuth,
			s.rateLimit("marketplace", 300, time.Minute, userKey)).
			Post("/marketplace/contracts/{id}/resolve", s.featureGone)

		// Creator Studio: own novels/chapters (drafts
		// included), earnings breakdown, voice profile + audiobook
		// hiring. Ownership/editor authz is checked inside handlers.
		// Notifications stay available to console accounts.
		r.Group(func(r chi.Router) {
			r.Use(s.requireAuth)
			r.Use(s.rateLimit("studio", 600, time.Minute, userKey))
			r.Get("/me/notifications", s.listNotifications)
			// Pesan/chat dihapus total di AKSPEN (Rizieq,
			// 2026-12-25): semua pintu chat 410 feature_removed.
			// Komentar tetap hidup di rute komentar.
			r.With(s.rateLimit("chat", 120, time.Minute, userKey)).
				Get("/chat/conversations", s.featureGone)
			r.With(s.rateLimit("chat", 120, time.Minute, userKey)).
				Get("/chat/unread-count", s.featureGone)
			r.With(s.rateLimit("chat", 120, time.Minute, userKey)).
				Get("/chat/people", s.featureGone)
			r.With(s.rateLimit("chat-send", 30, time.Minute, userKey)).
				Post("/chat/support", s.featureGone)
			r.With(s.rateLimit("chat-send", 30, time.Minute, userKey)).
				Post("/chat/direct", s.featureGone)
			r.With(s.rateLimit("chat", 120, time.Minute, userKey)).
				Get("/chat/conversations/{id}/messages", s.featureGone)
			r.With(s.rateLimit("chat-send", 30, time.Minute, userKey)).
				Post("/chat/conversations/{id}/messages", s.featureGone)
			r.Post("/chat/conversations/{id}/read", s.featureGone)
			r.Post("/chat/users/{id}/block", s.featureGone)
			r.Delete("/chat/users/{id}/block", s.featureGone)
			r.With(s.rateLimit("reports", 30, time.Minute, userKey)).
				Post("/chat/conversations/{id}/report", s.featureGone)
			r.Post("/me/notifications/read", s.markNotificationsRead)
			r.Get("/me/notification-preferences", s.getNotificationPreferences)
			r.Put("/me/notification-preferences/{category}", s.updateNotificationPreference)
		})
		r.Group(func(r chi.Router) {
			r.Use(s.requireAuth)
			r.Use(s.rateLimit("studio", 600, time.Minute, userKey))
			r.Get("/me/capabilities", s.myCapabilities)
			r.Post("/me/become-author", s.becomeAuthor)
			r.Get("/me/earnings/breakdown", s.featureGone)
			r.Get("/me/earnings/series", s.featureGone)
			r.Get("/me/studio-tools/{kind}", s.getStudioTool)
			r.Put("/me/studio-tools/{kind}", s.putStudioTool)
			// Role-studio extras warisan Novelovia (editor/
			// translator/illustrator/voice) dimatikan di AKSPEN
			// RUSA: semua 410 feature_removed, handler lama tetap
			// di tree tidak ter-route.
			r.Get("/me/editor/queue", s.featureGone)
			r.Get("/me/editor/notes", s.featureGone)
			r.Post("/me/editor/notes", s.featureGone)
			r.Get("/me/editor/stats", s.featureGone)
			r.Get("/me/translator/stats", s.featureGone)
			r.Get("/me/translator/glossary", s.featureGone)
			r.Post("/me/translator/glossary", s.featureGone)
			r.Delete("/me/translator/glossary/{id}", s.featureGone)
			r.Get("/me/illustrator/portfolio", s.featureGone)
			r.With(s.rateLimit("portfolio-image-upload", 30, time.Hour, userKey)).
				Post("/me/illustrator/portfolio/image", s.featureGone)
			r.Post("/me/illustrator/portfolio", s.featureGone)
			r.Patch("/me/illustrator/portfolio/{id}", s.featureGone)
			r.Delete("/me/illustrator/portfolio/{id}", s.featureGone)
			r.Get("/me/illustrator/stats", s.featureGone)
			r.Get("/me/voice/sessions", s.featureGone)
			r.Post("/me/voice/sessions", s.featureGone)
			r.Get("/me/voice/stats", s.featureGone)
			r.Get("/me/voice/pronunciation", s.featureGone)
			r.Post("/me/voice/pronunciation", s.featureGone)
			r.Delete("/me/voice/pronunciation/{id}", s.featureGone)
			r.Get("/author/novels/{slug}/guest-detail", s.guestNovelDetail)
			r.Get("/author/novels/{slug}/chapters", s.myAuthorChapters)
			r.Get("/author/novels/{slug}/chapters/{number}", s.myAuthorChapter)
			r.Delete("/author/novels/{slug}/chapters/{number}", s.deleteAuthorChapter)
			// Studio perfection (000017): author-owner only, checked
			// in handlers. Version routes carry the chapter UUID in
			// the {number} segment (chi wildcard-name constraint).
			r.Get("/author/novels/{slug}/chapters/{number}/versions",
				s.listChapterVersions)
			r.Get("/author/novels/{slug}/chapters/{number}/versions/{vid}",
				s.getChapterVersion)
			r.Post("/author/novels/{slug}/chapters/{number}/versions/{vid}/restore",
				s.restoreChapterVersion)
			r.With(s.rateLimit("export", 30, time.Hour, userKey)).
				Get("/author/novels/{slug}/export", s.exportManuscript)
			r.Post("/author/novels/{slug}/find-replace", s.findReplace)
			r.Post("/author/novels/{slug}/chapters/reorder", s.reorderChapters)
			r.Post("/author/novels/{slug}/chapters/bulk", s.bulkChapters)
			r.With(s.requireDerivedRole("author")).Get("/author/stats", s.authorStats)
			r.With(s.requireDerivedRole("author")).Get("/author/analytics", s.authorAnalytics)
			r.With(s.requireDerivedRole("author")).Get("/author/release-calendar", s.authorReleaseCalendar)
			// Editor per-sentence suggestions (000018): author or
			// actively contracted editor/translator propose + list
			// (chapter UUID in the {number} segment, like versions);
			// decide/accept-all are novel-author only, replies are
			// author-or-proposer, cancel is proposer-only while
			// pending — all checked in handlers.
			r.Post("/author/novels/{slug}/chapters/{number}/suggestions",
				s.createSuggestion)
			r.Get("/author/novels/{slug}/chapters/{number}/suggestions",
				s.listSuggestions)
			r.Post("/author/novels/{slug}/suggestions/accept-all",
				s.acceptAllSuggestions)
			r.Post("/author/suggestions/{id}/decide", s.decideSuggestion)
			r.Post("/author/suggestions/{id}/reply", s.replySuggestion)
			r.Delete("/author/suggestions/{id}", s.cancelSuggestion)
			// Editor comments per novel target (000083): cover,
			// synopsis, title, structure, outline, detail — author
			// or active editor contract, checked in handlers.
			r.Get("/author/novels/{slug}/target-comments",
				s.listTargetComments)
			r.Post("/author/novels/{slug}/target-comments",
				s.createTargetComment)
			r.Post("/author/target-comments/{id}/reply",
				s.replyTargetComment)
			r.Get("/author/editor-dashboard", s.featureGone)
			r.With(s.requireDerivedRole("author")).Get("/author/comments", s.authorComments)
			r.With(s.requireDerivedRole("author")).Post("/author/comments/{id}/reply", s.replyToComment)
			r.With(s.requireDerivedRole("author")).Post("/author/comments/{id}/read", s.markCommentRead)
			// Tokoh & Kata: owner/staff CRUD; actively contracted
			// editors/translators read-only (checked in handlers).
			r.Get("/author/novels/{slug}/bible", s.listBibleEntries)
			r.Post("/author/novels/{slug}/bible", s.createBibleEntry)
			r.Patch("/author/novels/{slug}/bible/{id}", s.patchBibleEntry)
			r.Delete("/author/novels/{slug}/bible/{id}", s.deleteBibleEntry)
			// Tokoh per karya (000131): daftar banyak tokoh +
			// autocomplete @, baris bible_entries character yang
			// sama dengan Tokoh & Kata.
			r.Get("/author/novels/{slug}/characters", s.listCharacters)
			r.Post("/author/novels/{slug}/characters", s.createCharacter)
			r.Get("/author/novels/{slug}/characters/{id}", s.getCharacter)
			r.Patch("/author/novels/{slug}/characters/{id}", s.patchCharacter)
			r.Delete("/author/novels/{slug}/characters/{id}", s.deleteCharacter)
			// Private document pages (outline/structure/notes/
			// worldbuilding):
			// same authz as Tokoh & Kata, never public.
			r.Get("/author/novels/{slug}/documents", s.listDocuments)
			r.Post("/author/novels/{slug}/documents", s.createDocument)
			r.Get("/author/novels/{slug}/documents/{id}", s.getDocument)
			r.Patch("/author/novels/{slug}/documents/{id}", s.patchDocument)
			r.Delete("/author/novels/{slug}/documents/{id}", s.deleteDocument)
			// Fanfic licensing (Fase 3): license settings on the
			// author's own novel + negotiation inbox for both sides.
			r.Get("/author/novels/{slug}/fanfic-license", s.featureGone)
			r.Put("/author/novels/{slug}/fanfic-license", s.featureGone)
			r.Get("/me/fanfic-offers", s.featureGone)
			r.Post("/fanfic-offers/{id}/respond", s.featureGone)
			r.Get("/me/worker-profile/{capability}", s.featureGone)
			r.Put("/me/worker-profile/{capability}", s.featureGone)
			r.With(s.rateLimit("voice-sample-upload", 10, time.Hour, userKey)).
				Post("/me/voice-sample", s.featureGone)
			r.Delete("/me/voice-sample", s.featureGone)
			r.Get("/audiobook/projects/{id}/chapters/{number}", s.featureGone)
			r.Put("/audiobook/projects/{id}/pronunciation", s.featureGone)
			r.Get("/me/voice-profile", s.featureGone)
			r.Put("/me/voice-profile", s.featureGone)
			r.Get("/audiobook/jobs/{id}", s.featureGone)
			r.Post("/audiobook/jobs/{id}/apply", s.featureGone)
			r.Post("/audiobook/jobs/{id}/cancel", s.featureGone)
			r.Post("/audiobook/jobs/{id}/applications/{appId}/withdraw", s.featureGone)
			r.Post("/audiobook/projects/{id}/cancel", s.featureGone)
			r.Post("/audiobook/jobs/{id}/applications/{appId}/accept",
				s.featureGone)
			r.Get("/me/audiobook-applications", s.featureGone)
			r.Get("/me/audiobook-projects", s.featureGone)
			r.Post("/audiobook/projects/{id}/progress", s.featureGone)
			r.Post("/audiobook/projects/{id}/complete", s.featureGone)
			r.Get("/audiobook/projects/{id}/deliveries", s.featureGone)
			r.With(s.rateLimit("audio-delivery-upload", 30, time.Hour, userKey)).
				Post("/audiobook/projects/{id}/deliveries", s.featureGone)
			r.Get("/audiobook/projects/{id}/deliveries/{deliveryId}/audio", s.featureGone)
			r.Post("/audiobook/projects/{id}/deliveries/{deliveryId}/review", s.featureGone)
			// Library: saved novels + last-read (reuses Fase 1 tables).
			r.Get("/library", s.myLibrary)
			r.Post("/library/{slug}", s.saveToLibrary)
			r.Delete("/library/{slug}", s.removeFromLibrary)
			r.Post("/reading/progress", s.recordReadingProgress)
			// Reading list novel warisan dimatikan (410);
			// rekomendasi + ekspor data sendiri tetap hidup.
			r.With(s.rateLimit("reading-lists", 120, time.Minute, userKey)).
				Get("/me/reading-lists", s.featureGone)
			r.With(s.rateLimit("reading-lists-write", 60, time.Minute, userKey)).
				Post("/me/reading-lists", s.featureGone)
			r.With(s.rateLimit("reading-lists-write", 60, time.Minute, userKey)).
				Patch("/me/reading-lists/{id}", s.featureGone)
			r.With(s.rateLimit("reading-lists-write", 60, time.Minute, userKey)).
				Delete("/me/reading-lists/{id}", s.featureGone)
			r.With(s.rateLimit("reading-lists-write", 120, time.Minute, userKey)).
				Post("/me/reading-lists/{id}/novels/{slug}", s.featureGone)
			r.With(s.rateLimit("reading-lists-write", 120, time.Minute, userKey)).
				Delete("/me/reading-lists/{id}/novels/{slug}", s.featureGone)
			r.With(s.rateLimit("recommendations", 120, time.Minute, userKey)).
				Get("/me/recommendations", s.myRecommendations)
			// Export assembles the whole account: tight per-user cap.
			r.With(s.rateLimit("data-export", 5, time.Hour, userKey)).
				Get("/me/export", s.exportMyData)
			// Illustrator profile + cover commissions (escrow via the
			// coin ledger, ref_type='cover_contract').
			r.Get("/me/illustrator-profile", s.featureGone)
			r.Put("/me/illustrator-profile", s.featureGone)
			r.Get("/cover-jobs/{id}", s.featureGone)
			r.Post("/cover-jobs/{id}/bids", s.featureGone)
			r.Post("/cover-jobs/{id}/cancel", s.featureGone)
			r.Post("/cover-jobs/{id}/bids/{bidId}/accept", s.featureGone)
			r.Post("/cover-jobs/{id}/bids/{bidId}/withdraw", s.featureGone)
			r.Get("/me/cover-bids", s.featureGone)
			r.Get("/me/cover-contracts", s.featureGone)
			r.Post("/cover-contracts/{id}/deliver", s.featureGone)
			r.Post("/cover-contracts/{id}/sketch", s.featureGone)
			r.Post("/cover-contracts/{id}/sketch/review", s.featureGone)
			r.Post("/cover-contracts/{id}/accept", s.featureGone)
			r.Post("/cover-contracts/{id}/reject", s.featureGone)
			r.Post("/cover-contracts/{id}/cancel", s.featureGone)
			r.Post("/cover-contracts/{id}/dispute", s.featureGone)
			r.Post("/audiobook/projects/{id}/dispute", s.featureGone)
			r.Post("/studio-deals/{refType}/{id}/rate", s.featureGone)
			r.Get("/studio-deals/{refType}/{id}/messages", s.featureGone)
			r.Post("/studio-deals/{refType}/{id}/messages", s.featureGone)
			r.Get("/studio-deals/{refType}/{id}/deadline-extensions", s.featureGone)
			r.Post("/studio-deals/{refType}/{id}/deadline-extension", s.featureGone)
			r.Post("/studio-deals/{refType}/{id}/deadline-extension/{eid}/approve", s.featureGone)
			r.Post("/studio-deals/{refType}/{id}/deadline-extension/{eid}/reject", s.featureGone)
			r.Get("/studio-deals/{refType}/{id}/document", s.featureGone)
			r.Get("/studio-deals/{refType}/{id}/history", s.featureGone)
			// Watermarked delivered-cover preview (party-only;
			// final URL hidden from writer until acceptance).
			r.Get("/cover-contracts/{id}/preview", s.featureGone)
		})
		// Studio novel list + posting jobs/fanfic: no role gate
		// (roles derive from activity); own-novel checks in handlers.
		r.Group(func(r chi.Router) {
			r.Use(s.requireAuth)
			r.Use(s.rateLimit("studio", 600, time.Minute, userKey))
			r.Get("/author/novels", s.myAuthorNovels)
			r.Get("/author/studio-trash", s.listStudioTrash)
			r.Post("/author/studio-trash/{id}/restore", s.restoreStudioTrash)
			r.Delete("/author/studio-trash/{id}", s.deleteStudioTrash)
			r.Get("/author/novels/analysis", s.authorNovelsAnalysis)
			r.Get("/author/scheduled-chapters", s.authorScheduledChapters)
			r.Post("/audiobook/jobs", s.featureGone)
			r.Post("/cover-jobs", s.featureGone)
			// Creating a fanfic; license state checked in handler.
			r.Post("/author/novels/{slug}/fanfic", s.featureGone)
		})
		// Adaptasi (000091 fondasi lisensi, adaptations.go +
		// adaptations_audio.go + adaptations_catalog.go): penulis
		// membuka izin audiobook/comic/fanfic/translation per buku,
		// siapa pun membuat adaptasi selama izin menyala, split
		// penulis maks 20% (translation 50) / platform 30% /
		// pembuat sisanya. Publik = metadata + lisensi yang
		// menyala; isi bab adaptasi tetap login + entitlement.
		// Mutasi requireAuth (staff ikut seperti member),
		// kepemilikan/negosiasi dicek handler.
		r.Group(func(r chi.Router) {
			r.Use(s.optionalAuth)
			r.Use(s.rateLimit("public", 600, time.Minute, ipKey))
			r.Get("/catalog", s.featureGone)
			r.Get("/novels/{slug}/adaptation-licenses", s.featureGone)
			r.Get("/novels/{slug}/adaptations", s.featureGone)
			r.Get("/adaptations/{id}", s.featureGone)
			r.Get("/adaptations/{id}/chapters", s.featureGone)
			r.Get("/users/{username}/vo-subscription-plan", s.featureGone)
		})
		r.Group(func(r chi.Router) {
			r.Use(s.requireAuth)
			r.Use(s.rateLimit("adaptations", 300, time.Minute, userKey))
			r.Get("/author/novels/{slug}/adaptation-licenses", s.featureGone)
			r.Put("/author/novels/{slug}/adaptation-licenses/{kind}", s.featureGone)
			r.Post("/author/novels/{slug}/adaptations/{id}/recommend", s.featureGone)
			r.Post("/novels/{slug}/adaptations", s.featureGone)
			r.Get("/me/adaptation-offers", s.featureGone)
			r.Post("/adaptation-offers/{id}/respond", s.featureGone)
			r.Get("/me/adaptations", s.featureGone)
			r.Patch("/adaptations/{id}", s.featureGone)
			r.Post("/adaptations/{id}/chapters", s.featureGone)
			r.Patch("/adaptations/{id}/chapters/{number}", s.featureGone)
			// Jalur 2 audio: paket hemat + langganan VO.
			r.Post("/adaptations/{id}/bundle-config", s.featureGone)
			r.Get("/novels/{slug}/audiobook-options", s.featureGone)
			r.Put("/me/vo-subscription-plan", s.featureGone)
			r.Post("/users/{username}/vo-subscribe", s.featureGone)
			r.Get("/me/vo-subscriptions", s.featureGone)
		})
		// Unlock bab adaptasi + paket hemat memindahkan koin:
		// bucket sendiri seperti chapter-unlock.
		r.Group(func(r chi.Router) {
			r.Use(s.requireAuth)
			r.Use(s.rateLimit("adaptation-unlock", 60, time.Minute, userKey))
			r.Post("/adaptations/{id}/chapters/{number}/unlock", s.featureGone)
			r.Post("/adaptations/{id}/chapters/{number}/bundle-unlock", s.featureGone)
		})

		// Retainer batch processing moves coins for many accounts at
		// once: owner/cron only, never an employee.
		r.With(s.requireAuth, requireRole("super_admin"),
			s.rateLimitAdmin(),
			s.auditStaff("retainer.process", "retainers")).
			Post("/marketplace/retainers/process", s.featureGone)

		// Admin operations (employee admin + owner super_admin):
		// hero slides, report/dispute/hold/flag queues, overview,
		// audit log. Account-touching actions live in the owner-only
		// group below — hiding them in the UI is not the guard.
		r.Group(func(r chi.Router) {
			r.Use(s.requireAuth)
			r.Use(requireRole("admin"))
			r.Use(s.rateLimitAdmin())
			r.Get("/admin/hero-slides", s.listAdminHeroSlides)
			r.Get("/admin/home-sections", s.adminListHomeSections)
			r.Post("/admin/home-sections", s.adminCreateHomeSection)
			r.Patch("/admin/home-sections/{id}", s.adminPatchHomeSection)
			r.Delete("/admin/home-sections/{id}", s.adminDeleteHomeSection)
			r.Post("/admin/home-sections/{id}/move", s.adminMoveHomeSection)
			r.Get("/admin/chat/conversations", s.featureGone)
			r.Get("/admin/chat/unread-count", s.featureGone)
			r.Post("/admin/chat/conversations/{id}/report", s.featureGone)
			r.Get("/admin/chat/conversations/{id}/messages", s.featureGone)
			r.Post("/admin/chat/conversations/{id}/messages", s.featureGone)
			r.Post("/admin/chat/conversations/{id}/status", s.featureGone)
			r.Get("/admin/chat/reports", s.featureGone)
			r.Post("/admin/chat/reports/{id}/resolve", s.featureGone)
			// Moderasi Komunitas: 410 feature_removed.
			r.Get("/admin/posts/reports", s.featureGone)
			r.Post("/admin/posts/reports/{id}/resolve", s.featureGone)
			r.Get("/admin/posts", s.featureGone)
			r.Post("/admin/posts/{id}/status", s.featureGone)
			r.Post("/admin/hero-slides", s.createHeroSlide)
			r.With(s.rateLimit("hero-banner-upload", 30, time.Hour, userKey)).
				Post("/admin/hero-slides/banner-upload", s.uploadHeroBanner)
			r.Patch("/admin/hero-slides/{id}", s.patchHeroSlide)
			r.Delete("/admin/hero-slides/{id}", s.deleteHeroSlide)
			r.Post("/admin/hero-slides/{id}/move", s.moveHeroSlide)
			r.Get("/admin/coin-abuse-flags", s.featureGone)
			r.Post("/admin/coin-abuse-flags/{id}/resolve", s.featureGone)
			r.Post("/admin/contracts/{id}/dispute-holds/release", s.featureGone)
			r.With(s.auditStaff("studio_dispute.resolve", "studio_dispute")).
				Post("/admin/studio-disputes/{refType}/{id}/resolve", s.featureGone)
			// Audit: mutasi AKSPEN di bawah dicatat auditStaff
			// (method/path/status, tanpa body) ke admin_audit_log.
			// AKSPEN RUSA: materi artikel + konfigurasi Beranda,
			// dikelola dari /admin (permission dicek di handler).
			// Studio Materi: Super User + Admin Utama selalu,
			// Admin biasa hanya izin can_write_materials.
			r.Get("/admin/akspen-materials/access", s.getAkspenMaterialsAccess)
			r.With(s.rateLimit("akspen-material-image-upload", 60, time.Hour, userKey)).
				Post("/admin/akspen-materials/image-upload", s.uploadAkspenMaterialImage)
			r.Get("/admin/akspen-materials", s.adminListAkspenMaterials)
			r.With(s.auditStaff("akspen_material.create", "akspen_material")).Post("/admin/akspen-materials", s.adminCreateAkspenMaterial)
			r.With(s.auditStaff("akspen_material.update", "akspen_material")).Patch("/admin/akspen-materials/{id}", s.adminPatchAkspenMaterial)
			r.With(s.auditStaff("akspen_material.delete", "akspen_material")).Delete("/admin/akspen-materials/{id}", s.adminDeleteAkspenMaterial)
			// Tipe materi dinamis (000099): izin yang sama
			// dengan Studio Materi, dicek di handler.
			r.Get("/admin/akspen-material-types", s.adminListAkspenMaterialTypes)
			r.With(s.auditStaff("akspen_material_type.create", "akspen_material_type")).Post("/admin/akspen-material-types", s.adminCreateAkspenMaterialType)
			r.With(s.auditStaff("akspen_material_type.update", "akspen_material_type")).Patch("/admin/akspen-material-types/{id}", s.adminPatchAkspenMaterialType)
			r.With(s.auditStaff("akspen_material_type.delete", "akspen_material_type")).Delete("/admin/akspen-material-types/{id}", s.adminDeleteAkspenMaterialType)
			// Kamus Istilah Kepenulisan: izin Studio Materi.
			r.Get("/admin/akspen-glossary", s.adminListAkspenGlossary)
			r.With(s.auditStaff("akspen_glossary.create", "akspen_glossary")).Post("/admin/akspen-glossary", s.adminCreateAkspenGlossary)
			r.With(s.auditStaff("akspen_glossary.update", "akspen_glossary")).Patch("/admin/akspen-glossary/{id}", s.adminPatchAkspenGlossary)
			r.With(s.auditStaff("akspen_glossary.delete", "akspen_glossary")).Delete("/admin/akspen-glossary/{id}", s.adminDeleteAkspenGlossary)
			// Dataset impor-validasi-rollback + feature flag (000123).
			r.Post("/admin/akspen-glossary/import", s.adminImportGlossary)
			r.Get("/admin/akspen-dataset-snapshots", s.adminListDatasetSnapshots)
			r.Post("/admin/akspen-dataset-snapshots/{id}/rollback", s.adminRollbackDatasetSnapshot)
			r.Get("/admin/akspen-feature-flags", s.adminListFeatureFlags)
			r.With(s.auditStaff("akspen_feature_flag.update", "akspen_feature_flag")).Put("/admin/akspen-feature-flags/{key}", s.adminPutFeatureFlag)
			r.With(s.auditStaff("akspen_source_kill_switch.update", "akspen_source")).Put("/admin/akspen-source-kill-switch/{sourceId}", s.adminPutSourceKillSwitch)
			// Ujian materi + jalur badge (000101): izin
			// exams_manage / badges_manage, dicek di handler.
			r.Get("/admin/akspen-materials/{id}/quiz", s.adminGetAkspenQuiz)
			r.With(s.auditStaff("akspen_quiz.update", "akspen_material")).Put("/admin/akspen-materials/{id}/quiz", s.adminPutAkspenQuiz)
			r.Get("/admin/akspen-materials/{id}/practice", s.adminGetAkspenPractice)
			r.With(s.auditStaff("akspen_practice_config.update", "akspen_material")).Put("/admin/akspen-materials/{id}/practice", s.adminPutAkspenPractice)
			r.Get("/admin/akspen-practice-submissions", s.adminListAkspenPracticeSubmissions)
			r.With(s.auditStaff("akspen_practice.review", "akspen_practice_submission")).Post("/admin/akspen-practice-submissions/{id}/review", s.adminReviewAkspenPracticeSubmission)
			r.Get("/admin/akspen-badge-paths", s.adminListAkspenBadgePaths)
			r.With(s.auditStaff("akspen_badge_path.create", "akspen_badge_path")).Post("/admin/akspen-badge-paths", s.adminCreateAkspenBadgePath)
			r.With(s.auditStaff("akspen_badge_path.update", "akspen_badge_path")).Patch("/admin/akspen-badge-paths/{id}", s.adminPatchAkspenBadgePath)
			r.With(s.auditStaff("akspen_badge_path.delete", "akspen_badge_path")).Delete("/admin/akspen-badge-paths/{id}", s.adminDeleteAkspenBadgePath)
			// Analisis Admin (000120): antrean penilaian tulisan
			// member, izin analysis_manage dicek di handler;
			// audit in-transaction di handler (tanpa auditStaff
			// supaya tidak dobel).
			r.Get("/admin/akspen-analysis-requests", s.adminListAkspenAnalysisRequests)
			r.Get("/admin/akspen-analysis-requests/{id}", s.adminGetAkspenAnalysisRequest)
			r.Patch("/admin/akspen-analysis-requests/{id}", s.adminPatchAkspenAnalysisRequest)
			r.With(s.rateLimit("admin-email-send", 60, time.Hour, userKey),
				s.auditStaff("akspen_email.send", "akspen_email")).
				Post("/admin/email/send", s.adminSendEmail)
			r.Get("/admin/email/messages", s.adminListEmails)
			r.With(s.auditStaff("akspen_email.mark_read", "akspen_email_message")).Patch("/admin/email/messages/{id}/read", s.adminMarkEmailRead)
			r.With(s.auditStaff("akspen_tools_config.update", "akspen_tools_config")).Put("/admin/akspen-tools-config", s.adminPutAkspenToolsConfig)
			r.Get("/admin/akspen-ai-config", s.adminGetAkspenAIConfig)
			r.With(s.auditStaff("akspen_ai_config.update", "akspen_ai_config")).Put("/admin/akspen-ai-config", s.adminPutAkspenAIConfig)
			// Config R2 gambar bab: Super User saja (guard di
			// handler), key write-only terenkripsi.
			r.Get("/admin/akspen-r2-config", s.adminGetAkspenR2Config)
			r.With(s.auditStaff("akspen_r2_config.update", "akspen_r2_config")).Put("/admin/akspen-r2-config", s.adminPutAkspenR2Config)
			// Config Google OAuth: Super User saja (guard di
			// handler), secret write-only terenkripsi, PUT
			// diaudit tanpa body.
			r.Get("/admin/akspen-google-config", s.adminGetAkspenGoogleConfig)
			r.With(s.auditStaff("akspen_google_config.update", "akspen_google_config")).Put("/admin/akspen-google-config", s.adminPutAkspenGoogleConfig)
			// Token bot Rinara-MD: Super User saja (guard di
			// handler), GET menampilkan token untuk disalin ke
			// bot jadi ikut diaudit; audit tanpa body/token.
			r.With(s.auditStaff("akspen_bot_token.view", "akspen_bot_token")).Get("/admin/akspen-bot-token", s.adminGetAkspenBotToken)
			r.With(s.auditStaff("akspen_bot_token.update", "akspen_bot_token")).Put("/admin/akspen-bot-token", s.adminPutAkspenBotToken)
			// Migrasi gambar lama lokal -> R2: Super User saja
			// (guard di handler), audit in-handler dengan angka
			// laporan (tanpa auditStaff supaya tidak dobel).
			r.Get("/admin/akspen-r2-migrate", s.adminGetAkspenR2Migrate)
			r.Post("/admin/akspen-r2-migrate", s.adminPostAkspenR2Migrate)
			// Config API Tools eksternal: Super User + Admin
			// Utama saja (guard di handler), token write-only.
			r.Get("/admin/tools-api/config", s.adminGetToolsAPIConfig)
			r.With(s.auditStaff("akspen_tools_api_config.update", "akspen_tools_api_config")).Put("/admin/tools-api/config", s.adminPutToolsAPIConfig)
			r.Get("/admin/tools-api/status", s.adminToolsAPIStatus)
			r.With(s.rateLimit("admin-tools-api-test", 30, time.Minute, userKey)).
				Post("/admin/tools-api/test", s.adminTestToolsAPI)
			r.Get("/admin/akspen-kamus-custom", s.adminListKamusCustom)
			r.With(s.auditStaff("akspen_kamus_custom.upsert", "akspen_kamus_custom")).Post("/admin/akspen-kamus-custom", s.adminUpsertKamusCustom)
			r.With(s.auditStaff("akspen_kamus_custom.delete", "akspen_kamus_custom")).Delete("/admin/akspen-kamus-custom/{id}", s.adminDeleteKamusCustom)
			// Moderasi novel member (000127): daftar + takedown/
			// restore, izin content_moderation dicek di handler.
			r.Get("/admin/akspen-novels", s.adminListAkspenNovels)
			r.With(s.auditStaff("akspen_novel.takedown", "akspen_novel")).
				Post("/admin/akspen-novels/{slug}/takedown", s.adminTakedownAkspenNovel)
			r.With(s.auditStaff("akspen_novel.restore", "akspen_novel")).
				Post("/admin/akspen-novels/{slug}/restore", s.adminRestoreAkspenNovel)
			// Penilaian admin novel (000128): izin
			// content_moderation ATAU analysis_manage dicek di
			// handler; GET termasuk draf, mutasi diaudit.
			r.Get("/admin/akspen-novels/{slug}/admin-review", s.adminGetAkspenNovelAdminReview)
			r.With(s.auditStaff("akspen_novel_admin_review.update", "akspen_novel")).
				Put("/admin/akspen-novels/{slug}/admin-review", s.adminPutAkspenNovelAdminReview)
			r.With(s.auditStaff("akspen_novel_admin_review.delete", "akspen_novel")).
				Delete("/admin/akspen-novels/{slug}/admin-review", s.adminDeleteAkspenNovelAdminReview)
			r.Get("/admin/akspen-dashboard", s.adminAkspenDashboard)
			r.Get("/admin/akspen-dashboard/members", s.adminAkspenDashboardMembers)
			r.Get("/admin/akspen-bank", s.adminListAkspenBank)
			r.With(s.auditStaff("akspen_bank.create", "akspen_bank_item")).Post("/admin/akspen-bank", s.adminCreateAkspenBank)
			r.With(s.auditStaff("akspen_bank.update", "akspen_bank_item")).Patch("/admin/akspen-bank/{id}", s.adminPatchAkspenBank)
			r.With(s.auditStaff("akspen_bank.delete", "akspen_bank_item")).Delete("/admin/akspen-bank/{id}", s.adminDeleteAkspenBank)
			r.Get("/admin/akspen-home", s.getAkspenHome)
			r.With(s.auditStaff("akspen_home.update", "akspen_home_config")).Put("/admin/akspen-home", s.adminPutAkspenHome)
			r.With(s.auditStaff("akspen_home.hero_image", "akspen_home_config")).Post("/admin/akspen-home/hero-image", s.uploadAkspenHeroImage)
			r.Get("/admin/akspen-about", s.getAkspenAbout)
			r.With(s.auditStaff("akspen_about.update", "akspen_about_config")).Put("/admin/akspen-about", s.adminPutAkspenAbout)
			r.With(s.auditStaff("akspen_about.image", "akspen_about_config")).Post("/admin/akspen-about/image", s.uploadAkspenAboutImage)
			r.Get("/admin/overview", s.adminOverview)
			r.Get("/admin/reports", s.listAdminReports)
			r.Post("/admin/reports/{id}/resolve", s.resolveReport)
			r.Get("/admin/audit-log", s.listAdminAuditLog)
		})

		// Owner only (super_admin): everything that lists accounts or
		// touches an account's role, partner status, coin balance, or
		// suspension. Employees get 403 here even with a direct API
		// call. A super_admin account can only be minted by a Super
		// User creating a fresh account (POST /admin/users, handler
		// guard in createAdminUser) — never by role patch.
		r.Group(func(r chi.Router) {
			r.Use(s.requireAuth)
			r.Use(requireRole("super_admin"))
			r.Use(s.rateLimitAdmin())
			// Revenue IDR + order list: owner only (Batch B).
			r.Get("/admin/coin-orders", s.featureGone)
			r.Post("/admin/coin-orders/{id}/refund", s.featureGone)
			r.Get("/admin/coin-ledger", s.featureGone)
			r.Get("/admin/finance", s.featureGone)
			// Money policy: package pricing, fee rate, gateway.
			r.Post("/admin/coin-packages", s.featureGone)
			r.Patch("/admin/coin-packages/{id}", s.featureGone)
			r.Delete("/admin/coin-packages/{id}", s.featureGone)
			r.Patch("/admin/platform-settings", s.patchPlatformSettings)
			r.Patch("/admin/rates", s.patchPlatformSettings)
			r.Get("/admin/payment-config", s.featureGone)
			r.Patch("/admin/payment-config", s.featureGone)
			// Integrations (SMTP/WhatsApp) + admin management:
			// owner only, secrets masked/encrypted (000047).
			// AKSPEN: setting Cloudflare (status + Email Routing)
			// hanya Super User; Admin Utama/Admin biasa 403.
			r.Get("/admin/email/status", s.adminEmailStatus)
			r.Get("/admin/email/routing", s.adminEmailRouting)
			r.With(s.auditStaff("akspen_email_routing.destination_create", "akspen_email_routing")).Post("/admin/email/routing/destinations", s.adminCreateRoutingDestination)
			r.With(s.auditStaff("akspen_email_routing.destination_delete", "akspen_email_routing")).Delete("/admin/email/routing/destinations/{id}", s.adminDeleteRoutingDestination)
			r.With(s.auditStaff("akspen_email_routing.rule_create", "akspen_email_routing")).Post("/admin/email/routing/rules", s.adminCreateRoutingRule)
			r.With(s.auditStaff("akspen_email_routing.rule_update", "akspen_email_routing")).Put("/admin/email/routing/rules/{id}", s.adminUpdateRoutingRule)
			r.With(s.auditStaff("akspen_email_routing.rule_delete", "akspen_email_routing")).Delete("/admin/email/routing/rules/{id}", s.adminDeleteRoutingRule)
			r.Get("/admin/integrations", s.getIntegrations)
			r.Patch("/admin/integrations", s.patchIntegrations)
			r.Post("/admin/integrations/smtp/test", s.testSMTP)
			r.Post("/admin/integrations/whatsapp/test", s.testWhatsApp)
			r.Get("/admin/admins", s.listAdmins)
			r.Post("/admin/admins", s.createAdmin)
			r.Patch("/admin/admins/{id}/permissions", s.patchAdminPermissions)
			r.Delete("/admin/admins/{id}", s.deleteAdmin)
			r.Patch("/admin/users/{id}/role", s.patchUserRole)
			// Partner is owner-verified only: this is its grant path.
			r.Patch("/admin/users/{id}/partner", s.patchUserPartner)
		})

		// Economy (000042): coin packages/orders (Midtrans Snap or
		// local sandbox), events, referral, streak/timezone. The
		// package catalogue is public; everything else needs auth.
		// The payment webhook is session-less by design — provider
		// signature verification inside the handler is the auth —
		// and rate limited per IP.
		r.With(s.optionalAuth, s.rateLimit("public", 600, time.Minute, ipKey)).
			Get("/coins/packages", s.featureGone)
		r.With(s.rateLimit("payment-webhook", 300, time.Minute, ipKey)).
			Post("/payments/webhook/{provider}", s.featureGone)
		r.With(s.requireAuth, s.rateLimit("coins", 120, time.Minute, userKey)).
			Patch("/me/timezone", s.patchMyTimezone)
		r.Group(func(r chi.Router) {
			r.Use(s.requireAuth)
			r.Use(s.rateLimit("coins", 120, time.Minute, userKey))
			r.With(s.rateLimit("coin-orders", 30, time.Minute, userKey)).
				Post("/coins/orders", s.featureGone)
			r.With(s.rateLimit("coin-orders", 30, time.Minute, userKey)).
				Post("/coins/orders/{id}/sandbox-pay", s.featureGone)
			r.With(s.rateLimit("coin-orders", 30, time.Minute, userKey)).
				Post("/coins/orders/{id}/sync-status", s.featureGone)
			r.Get("/me/coin-orders", s.featureGone)
			r.With(s.rateLimit("gift", 30, time.Hour, userKey)).Post("/coins/gift", s.featureGone)
			r.Get("/events", s.featureGone)
			r.Get("/coins/events", s.featureGone)
			r.With(s.rateLimit("event-claim", 30, time.Minute, userKey)).
				Post("/coins/events/{id}/claim", s.featureGone)
			r.With(s.rateLimit("event-join", 30, time.Minute, userKey)).
				Post("/events/{id}/join", s.featureGone)
			r.With(s.rateLimit("event-join", 30, time.Minute, userKey)).
				Post("/coins/events/{id}/join", s.featureGone)
			r.Get("/events/{id}/contest", s.featureGone)
			r.Get("/coins/events/{id}/contest", s.featureGone)
			r.Get("/me/referral", s.featureGone)
			r.With(s.rateLimit("referral-redeem", 10, time.Hour, userKey)).
				Post("/me/referral/redeem", s.featureGone)
			r.Get("/me/streak", s.featureGone)
			r.Post("/me/streak/check-in", s.featureGone)
			r.With(s.rateLimit("payout-create", 20, time.Hour, userKey)).
				Post("/me/payouts", s.featureGone)
			r.Get("/me/payouts", s.featureGone)
			r.Post("/me/payouts/{id}/cancel", s.featureGone)
			r.Put("/me/payout-destination", s.featureGone)
		})

		// Admin economy + dashboard (000042): employee admin +
		// owner super_admin. Balance-touching refund and the full
		// ledger trail are owner-only (handler-enforced, like the
		// coin adjust group above).
		r.Group(func(r chi.Router) {
			r.Use(s.requireAuth)
			r.Use(requireRole("admin"))
			r.Use(s.rateLimitAdmin())
			r.Get("/admin/dashboard", s.adminDashboardConsole)
			r.Get("/admin/events", s.featureGone)
			r.Post("/admin/events", s.featureGone)
			r.Patch("/admin/events/{id}", s.featureGone)
			r.Delete("/admin/events/{id}", s.featureGone)
			r.Get("/admin/events/{id}/contest", s.featureGone)
			r.Get("/admin/coin-events", s.featureGone)
			r.Post("/admin/coin-events", s.featureGone)
			r.Patch("/admin/coin-events/{id}", s.featureGone)
			r.Delete("/admin/coin-events/{id}", s.featureGone)
			r.Get("/admin/coin-events/{id}/contest", s.featureGone)
			r.Post("/admin/coin-events/{id}/pay-winners", s.featureGone)
			r.Get("/admin/coin-packages", s.featureGone)
			r.Get("/admin/platform-settings", s.getPlatformSettings)
			r.Get("/admin/achievements", s.adminAchievementConfig)
			r.Patch("/admin/achievements", s.patchAchievementConfig)
			r.Get("/admin/rates", s.getPlatformSettings)
			r.Get("/admin/novels", s.listAdminNovels)
			r.Post("/admin/novels/{slug}/takedown", s.adminNovelTakedown)
			r.Post("/admin/novels/{slug}/restore", s.adminNovelRestore)
			r.Delete("/admin/novels/{slug}", s.adminDeleteNovel)
			r.Get("/admin/comments", s.listAdminComments)
			r.Delete("/admin/comments/{id}", s.deleteAdminComment)
			// Dynamic dashboard (Maulana 2026-12-15): taxonomy,
			// user management, ban, coin adjust, payout queue,
			// content moderation — admin + super_admin, granular
			// per-admin permissions enforced in handlers.
			r.Get("/admin/taxonomy", s.listTaxonomy)
			r.Post("/admin/taxonomy/facets", s.createFacet)
			r.Patch("/admin/taxonomy/facets/{slug}", s.patchFacet)
			r.Delete("/admin/taxonomy/facets/{slug}", s.deleteFacet)
			r.Post("/admin/taxonomy/tags", s.createTag)
			r.Patch("/admin/taxonomy/tags/{id}", s.patchTag)
			r.Delete("/admin/taxonomy/tags/{id}", s.deleteTag)
			r.Get("/admin/users", s.listAdminUsers)
			r.Post("/admin/users", s.createAdminUser)
			r.Get("/admin/users/{id}", s.adminUserDetail)
			r.Delete("/admin/users/{id}", s.deleteAdminUser)
			r.Patch("/admin/users/{id}/full-name", s.patchUserFullName)
			r.Post("/admin/users/{id}/suspend", s.suspendUser)
			r.Post("/admin/users/{id}/unsuspend", s.unsuspendUser)
			r.Post("/admin/coins/adjust", s.featureGone)
			r.Get("/admin/payouts", s.featureGone)
			r.Post("/admin/payouts/{id}/approve", s.featureGone)
			r.Post("/admin/payouts/{id}/reject", s.featureGone)
			r.Post("/admin/payouts/{id}/mark-paid", s.featureGone)
			r.Post("/admin/payouts/{id}/reveal-destination", s.featureGone)
			r.Get("/admin/payout-settings", s.featureGone)
			r.Patch("/admin/payout-settings", s.featureGone)
			r.Get("/admin/moderation/content", s.listModerationContent)
			r.Get("/admin/moderation/novels/{slug}", s.moderationNovelDetail)
			r.Get("/admin/moderation/chapters/{id}", s.moderationChapterDetail)
			r.Post("/admin/moderation/users/{id}/warn", s.moderationWarnUser)
			r.Post("/admin/moderation/{type}/{id}/takedown", s.moderationTakedown)
			r.Post("/admin/moderation/{type}/{id}/restore", s.moderationRestore)
			r.Post("/admin/moderation/{type}/{id}/delete", s.moderationDelete)
			r.Get("/admin/abuse/watermark/{token}", s.adminWatermarkLookup)
			r.Get("/admin/abuse/queue", s.listAbuseQueue)
			r.Get("/admin/abuse/stats", s.abuseStats)
			r.Post("/admin/abuse/flags/{id}/action", s.abuseFlagAction)
			r.Post("/admin/abuse/scan", s.abuseScan)
			r.Get("/admin/abuse/clusters", s.listAbuseClusters)
			r.Post("/admin/abuse/clusters/review", s.reviewAbuseCluster)
			r.Post("/admin/abuse/pending-claims/{id}/decide", s.decidePendingClaim)
			r.Post("/admin/abuse/appeals/{id}/decide", s.decideSuspensionAppeal)
			// Plagiarism cases + monitoring (plagiarism.go):
			// detection queue, verdicts, takedown, earnings
			// redirect, manual scan, dashboard statistics.
			r.Get("/admin/plagiarism/cases", s.listPlagiarismCases)
			r.Get("/admin/plagiarism/cases/{id}", s.getPlagiarismCase)
			r.Post("/admin/plagiarism/cases/{id}/decide", s.decidePlagiarismCase)
			r.Post("/admin/plagiarism/cases/{id}/takedown", s.takedownPlagiarismCase)
			r.Post("/admin/plagiarism/cases/{id}/redirect-earnings", s.featureGone)
			r.Post("/admin/plagiarism/scan", s.scanPlagiarismNow)
			r.Get("/admin/plagiarism/stats", s.plagiarismStats)
		})

		// Reading heartbeat: own generous bucket (a heartbeat every
		// few seconds across tabs must never share the coins
		// ceiling and 429 a normal reader). Guests are refused:
		// progress/rewards need an account.
		r.With(s.requireAuth, s.fanficEarningGuard,
			s.rateLimit("reading-heartbeat", 300, time.Minute, userKey)).
			Post("/reading/heartbeat", s.featureGone)

		// Coin endpoints (internal/coins), authenticated + rate limited.
		r.Group(func(r chi.Router) {
			r.Use(s.requireAuth)
			r.Use(s.rateLimit("coins", 120, time.Minute, userKey))
			// One check-in path (Batch A): both check-in
			// endpoints and /me/coins run the app core
			// (performCheckIn / meCoins, user-timezone day),
			// not the coins package's WIB-day handler, so the
			// two routes can never both pay one local day.
			r.Post("/coins/check-in", s.featureGone)
			r.Get("/me/coins", s.featureGone)
			// Unapproved fanfic earns nothing: guard unlock +
			// read-reward paths (incl. the original-author
			// preview exemption in internal/coins).
			r.With(s.fanficEarningGuard).
				Post("/reading/complete", s.featureGone)
			r.With(s.fanficEarningGuard,
				s.rateLimit("chapter-unlock", 60, time.Minute, userKey)).
				Post("/chapters/{id}/unlock", s.featureGone)
		})
	})
	return r
}

// requestTimeoutForPath: most requests get the tight default, but
// cover uploads (up to 5MB on a slow connection) and manuscript
// export (a whole novel assembled + streamed) legitimately run
// longer; the flat 15s cap cancelled them mid-flight, which read
// as a hung/failed upload. Those paths get a minute. Audio chapter
// uploads (up to 50MiB) and audio streaming get the full audio
// transfer window: on a phone uplink a 60s context cancelled the
// DB insert after the body arrived / cut playback mid-stream.
// Everything else stays tight so a stuck query cannot pin a
// connection.
func requestTimeoutForPath(method, path string) time.Duration {
	if (method == http.MethodPost &&
		(strings.HasSuffix(path, "/deliveries") ||
			strings.HasSuffix(path, "/voice-sample"))) ||
		(method == http.MethodGet &&
			(strings.HasSuffix(path, "/audio") ||
				strings.HasPrefix(path, "/uploads/audio/") ||
				strings.Contains(path, "/voice-samples/"))) {
		return audioTransferWindow
	}
	if method == http.MethodPost && strings.HasSuffix(path, "/bot/cover") {
		// Cover premium: generate gambar muse2api async
		// teramati 30-120 detik, anggaran cover backend 200
		// detik (akspenBotCoverTotalTimeout); handler juga
		// memperpanjang deadline koneksinya sendiri.
		return akspenBotCoverTotalTimeout + 20*time.Second
	}
	if method == http.MethodPost && strings.HasSuffix(path, "/bot/analyze") {
		// Tools AI bot: kind biasa anggaran totalnya 85
		// detik, tapi gen-novel-bab (satu bab utuh
		// 1000-3000 kata) memakai anggaran panjang 240
		// detik (akspenAILongTotalTimeout) dan handler
		// memperpanjang deadline koneksinya sendiri, sama
		// pola dengan cover. Path ini tidak tahu kind-nya,
		// jadi jendelanya mengikuti kind terpanjang; kind
		// lain tetap dipotong anggaran AI-nya sendiri.
		return akspenAILongTotalTimeout + 20*time.Second
	}
	if method == http.MethodPost && (strings.HasSuffix(path, "/akspen-ai/novel") ||
		strings.HasSuffix(path, "/studio-ai")) {
		// Novel AI web: step outline anggaran AI-nya normal
		// (85 detik), tapi step bab (satu bab utuh
		// 1000-3000 kata) memakai anggaran panjang 240
		// detik (akspenAILongTotalTimeout) dan handler
		// memperpanjang deadline koneksinya sendiri, sama
		// pola dengan /bot/analyze. Path ini tidak tahu
		// step-nya, jadi jendelanya mengikuti step
		// terpanjang (260 detik); outline tetap dipotong
		// anggaran AI-nya sendiri.
		return akspenAILongTotalTimeout + 20*time.Second
	}
	if strings.HasSuffix(path, "/akspen-ai/chat") || strings.HasSuffix(path, "/akspen-ai/analyze") {
		// Proxy AI web: provider utama bisa 20-40 detik
		// (thread baru); anggaran total backend 85 detik, di
		// bawah batas proxy ~100 detik.
		return 95 * time.Second
	}
	if method == http.MethodPost &&
		strings.HasSuffix(path, "/akspen-r2-migrate") {
		// Satu batch migrasi gambar (maks 50 referensi,
		// salin+verifikasi per referensi) butuh jendela
		// lebih panjang dari 15 detik; batch berikutnya
		// melanjutkan sisanya (resume).
		return 95 * time.Second
	}
	if method == http.MethodGet &&
		strings.HasSuffix(path, "/auth/google/callback") {
		// Callback Google: tukar code + verifikasi tokeninfo
		// dua panggilan upstream berurutan (klien 10 detik
		// per panggilan); 15 detik bisa memotong di tengah.
		return 30 * time.Second
	}
	if strings.HasSuffix(path, "/export") ||
		strings.HasSuffix(path, "/posts/image") ||
		strings.HasSuffix(path, "/portfolio/image") ||
		strings.HasSuffix(path, "/cover-upload") ||
		strings.HasSuffix(path, "/chapter-image-upload") ||
		strings.HasSuffix(path, "/banner-upload") ||
		strings.HasSuffix(path, "/akspen-materials/image-upload") ||
		strings.HasSuffix(path, "/cover") ||
		strings.HasSuffix(path, "/avatar") ||
		strings.HasSuffix(path, "/banner") ||
		strings.HasSuffix(path, "/hero-image") {
		return 60 * time.Second
	}
	return 15 * time.Second
}

func requestTimeout(d time.Duration) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			timeout := d
			if long := requestTimeoutForPath(r.Method, r.URL.Path); long > timeout {
				timeout = long
			}
			ctx, cancel := context.WithTimeout(r.Context(), timeout)
			defer cancel()
			next.ServeHTTP(w, r.WithContext(ctx))
		})
	}
}

func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(v)
}

// errorMessagesID: human Indonesian message per error code, sent
// alongside the machine code so every client can show something
// clearer than a raw code ({"error": code, "message": "..."}).
// Unknown codes fall back to a generic retry message.
var errorMessagesID = map[string]string{
	"not_found":                        "Data tidak ditemukan.",
	"novel_not_found":                  "Novel tidak ditemukan.",
	"material_not_found":               "Materi tidak ditemukan.",
	"material_type_not_found":          "Tipe materi tidak ditemukan.",
	"invalid_material_type":            "Tipe materi tidak valid. Periksa nama, slug, dan urutannya.",
	"glossary_term_not_found":          "Istilah tidak ditemukan.",
	"invalid_glossary_term":            "Istilah tidak valid. Periksa istilah, kategori, penjelasan, dan contohnya.",
	"glossary_term_taken":              "Istilah itu sudah ada di kamus istilah.",
	"material_type_name_taken":         "Nama tipe materi tersebut sudah digunakan.",
	"material_type_slug_taken":         "Slug tipe materi tersebut sudah digunakan.",
	"material_type_in_use":             "Tipe materi masih dipakai materi. Pindahkan materinya ke tipe lain dulu sebelum menghapus.",
	"flashcard_exists":                 "Kartu kata itu sudah ada di flashcard kamu.",
	"flashcard_not_found":              "Kartu flashcard tidak ditemukan.",
	"flashcard_limit_reached":          "Flashcard kamu sudah mencapai batas. Hapus kartu lama dulu.",
	"invalid_flashcard":                "Kartu flashcard belum valid. Periksa kata, arti, dan bahasanya.",
	"invalid_grade":                    "Nilai ulasan flashcard tidak valid.",
	"invalid_q":                        "Kata pencarian terlalu panjang.",
	"vocab_note_not_found":             "Catatan kosakata tidak ditemukan.",
	"vocab_note_limit_reached":         "Catatan kosakata kamu sudah mencapai batas.",
	"invalid_vocab_note":               "Catatan kosakata belum valid. Periksa judul dan isinya.",
	"invalid_tools":                    "Konfigurasi tools belum valid. Periksa daftar tools-nya.",
	"invalid_ai_config":                "Konfigurasi AI belum valid. Periksa provider, model, dan alamat API-nya.",
	"invalid_r2_config":                "Konfigurasi penyimpanan gambar belum valid. Periksa Account ID, bucket, domain publik, dan kuncinya.",
	"image_storage_not_configured":     "Penyimpanan gambar belum diatur admin. Gambar bab belum bisa diunggah.",
	"image_storage_failed":             "Gambar gagal disimpan ke penyimpanan. Coba lagi beberapa saat lagi.",
	"chapter_image_too_large":          "Gambar terlalu besar. Ukuran maksimal 8 MB.",
	"too_many_chapter_images":          "Gambar di bab ini sudah mencapai batas maksimal 10 gambar. Hapus gambar lain dulu.",
	"invalid_tools_api_config":         "Konfigurasi API Tools belum valid. Periksa alamat panel dan tokennya.",
	"invalid_tools_api_query":          "Jenis kamus tidak dikenal. Pilih idiom, kosakata, IPA, atau konjugasi.",
	"invalid_entry":                    "Entri kamus belum valid. Periksa kata dan penjelasannya.",
	"invalid_tema":                     "Tema wajib diisi, maksimal 200 karakter.",
	"invalid_step":                     "Langkah tidak dikenal. Pilih outline atau bab.",
	"invalid_genre":                    "Genre wajib diisi, maksimal 100 karakter.",
	"invalid_judul":                    "Judul wajib diisi, maksimal 200 karakter.",
	"invalid_outline":                  "Outline wajib diisi untuk menulis bab, maksimal 12000 karakter.",
	"invalid_words":                    "Target kata bab harus 1000 sampai 3000 kata.",
	"invalid_text":                     "Teks analisis harus 50 sampai 12000 karakter.",
	"analysis_not_found":               "Pengajuan analisis tidak ditemukan.",
	"analysis_queue_full":              "Antrean analisis adminmu sudah penuh (maksimal 3 menunggu). Tunggu hasil sebelumnya dulu.",
	"invalid_mode":                     "Mode analisis tidak dikenal. Pilih AI, admin, atau keduanya.",
	"invalid_analysis_title":           "Judul analisis, karya, dan bab maksimal 200 karakter.",
	"invalid_analysis_text":            "Teks yang dianalisis harus 50 sampai 30000 karakter.",
	"invalid_analysis_note":            "Catatan untuk admin maksimal 1000 karakter.",
	"invalid_ai_result":                "Hasil AI belum valid untuk mode analisis ini.",
	"invalid_analysis_rubric":          "Rubrik penilaian belum valid. Setiap aspek butuh nama, skor, dan skor maksimum.",
	"invalid_section_comments":         "Komentar per bagian belum valid. Setiap komentar butuh kutipan dan isi komentar.",
	"invalid_analysis_result":          "Hasil penilaian admin belum lengkap. Isi rubrik atau catatan penilaian dulu.",
	"invalid_session":                  "Sesi tes sudah tidak berlaku. Muat ulang soal lalu coba lagi.",
	"invalid_parent":                   "Komentar induk tidak ditemukan.",
	"google_not_configured":            "Masuk dengan Google belum aktif.",
	"invalid_google_config":            "Konfigurasi Google tidak valid. Periksa Client ID dan Client Secret-nya.",
	"invalid_google_token":             "Token Google tidak valid. Coba masuk kembali.",
	"google_token_expired":             "Sesi Google sudah kedaluwarsa. Coba masuk kembali.",
	"invalid_google_code":              "Kode masuk Google tidak valid. Coba masuk kembali.",
	"password_change_required":         "Ganti kata sandi awal dari admin dulu sebelum melanjutkan.",
	"email_unchanged":                  "Alamat email baru sama dengan email saat ini.",
	"quiz_attempt_limit":               "Batas percobaan tes hari ini sudah tercapai. Coba lagi besok.",
	"bot_not_configured":               "Bot WhatsApp belum aktif. Hubungi admin.",
	"not_linked":                       "Nomor WhatsApp ini belum tertaut ke akun AKSPEN. Tautkan dulu lewat bot.",
	"invalid_phone":                    "Nomor WhatsApp tidak valid.",
	"upload_quota_exceeded":            "Kuota unggahan sudah penuh. Hapus unggahan lama atau hubungi admin.",
	"quiz_not_found":                   "Materi ini belum punya quiz.",
	"ai_not_configured":                "Tanya AI belum aktif. Admin perlu mengatur GEMINI_API_KEY di server dulu.",
	"ai_daily_limit_reached":           "Kuota Tanya AI hari ini sudah habis. Coba lagi besok.",
	"ai_upstream_error":                "Tanya AI sedang tidak bisa menjawab. Coba lagi beberapa saat lagi.",
	"ai_image_unavailable":             "Generate cover sedang tidak bisa. Pakai prompt cover-nya untuk membuat gambar manual, atau coba lagi beberapa saat lagi.",
	"invalid_cover_prompt":             "Bahan cover belum valid. Isi prompt, atau judul/sinopsis cerita, secukupnya.",
	"invalid_message":                  "Pesan tidak boleh kosong dan maksimal 4000 karakter.",
	"invalid_pass_score":               "Nilai kelulusan quiz harus antara 1 dan 100.",
	"invalid_question":                 "Ada soal quiz yang belum valid. Periksa kembali soalnya.",
	"invalid_options":                  "Setiap soal harus punya 2 sampai 6 pilihan jawaban yang berbeda.",
	"invalid_correct_index":            "Jawaban benar setiap soal harus dipilih dari pilihan yang ada.",
	"invalid_answers":                  "Jawaban quiz belum lengkap atau tidak valid.",
	"quiz_not_passed":                  "Luluskan quiz materi ini dulu sebelum mengirim praktik.",
	"practice_not_enabled":             "Praktik untuk materi ini belum dibuka.",
	"practice_pending_exists":          "Kiriman praktikmu sebelumnya masih menunggu penilaian.",
	"word_count_too_low":               "Tulisanmu masih kurang dari batas kata minimum.",
	"word_count_too_high":              "Tulisanmu melebihi batas kata maksimum.",
	"invalid_practice":                 "Konfigurasi praktik belum valid. Periksa prompt, rubrik, dan batas katanya.",
	"invalid_rubric":                   "Rubrik praktik belum valid. Setiap aspek butuh nama dan skor maksimum.",
	"invalid_word_limits":              "Batas kata praktik belum valid.",
	"submission_not_found":             "Kiriman praktik tidak ditemukan.",
	"submission_already_reviewed":      "Kiriman praktik ini sudah dinilai.",
	"invalid_scores":                   "Skor penilaian harus satu per aspek rubrik dan tidak melebihi skor maksimumnya.",
	"invalid_note":                     "Catatan penilaian terlalu panjang.",
	"badge_path_not_found":             "Jalur badge tidak ditemukan.",
	"badge_path_slug_taken":            "Slug jalur badge tersebut sudah digunakan.",
	"invalid_badge_path":               "Jalur badge belum valid. Periksa nama, slug, tier, dan urutannya.",
	"invalid_classification":           "Klasifikasi jalur badge belum valid.",
	"invalid_material_ids":             "Ada materi syarat yang tidak ditemukan.",
	"invalid_final_material":           "Materi final tidak ditemukan.",
	"chapter_not_found":                "Bab tidak ditemukan.",
	"document_not_found":               "Halaman tidak ditemukan.",
	"entry_not_found":                  "Data tidak ditemukan.",
	"unauthorized":                     "Sesi berakhir. Masuk kembali untuk melanjutkan.",
	"invalid_refresh_token":            "Sesi berakhir. Masuk kembali untuk melanjutkan.",
	"invalid_credentials":              "Email atau kata sandi salah.",
	"forbidden":                        "Akun ini tidak memiliki akses untuk tindakan tersebut.",
	"csrf_failed":                      "Sesi keamanan kedaluwarsa. Muat ulang halaman lalu coba lagi.",
	"forbidden_origin":                 "Permintaan dari situs lain ditolak demi keamanan akun.",
	"staff_cannot_join_event":          "Akun staf tidak dapat mengikuti Event sebagai peserta.",
	"watermark_not_found":              "Tanda air tidak ditemukan.",
	"invalid_body":                     "Ada isian yang belum valid. Periksa kembali.",
	"ad_provider_unavailable":          "Iklan belum tersedia. Bab ini belum bisa dibuka lewat iklan.",
	"rate_above_tier_cap":              "Tarif melebihi batas gelar kamu. Naik tingkat untuk tarif lebih tinggi.",
	"suspicious_link":                  "Tautan itu mencurigakan dan tidak bisa diposting. Periksa kembali alamatnya.",
	"invalid_query":                    "Permintaan tidak valid.",
	"invalid_filter":                   "Filter tidak dikenal.",
	"bank_item_not_found":              "Data tidak ditemukan.",
	"invalid_status":                   "Status tidak dikenal.",
	"invalid_sort":                     "Urutan Event tidak dikenal.",
	"invalid_format":                   "Format berkas tidak didukung. Gunakan PDF, DOC, TXT, MD, atau EPUB.",
	"private_studio_publish_disabled":  "Jalur terbit lama tidak tersedia. Terbitkan karya lewat menu Terbitkan di Studio supaya bisa dibaca sesama member.",
	"invalid_rating":                   "Rating harus bintang 1 sampai 5.",
	"chapter_not_publishable":          "Bab itu belum bisa diterbitkan. Pastikan judul dan isinya sudah terisi.",
	"no_publishable_chapters":          "Belum ada bab yang bisa diterbitkan. Isi judul dan isi bab dulu.",
	"fanfic_not_accepted":              "Karya turunan ini belum mendapat izin penulis aslinya, jadi belum bisa diterbitkan.",
	"invalid_href":                     "Tautan tujuan tidak valid.",
	"invalid_category":                 "Kategori tidak dikenal.",
	"invalid_kind":                     "Jenis tidak dikenal.",
	"invalid_error_type":               "Tipe kesalahan tidak dikenal.",
	"invalid_limit":                    "Jumlah data yang diminta tidak valid.",
	"invalid_month":                    "Format bulan tidak valid. Gunakan format YYYY-MM.",
	"invalid_days":                     "Rentang hari tidak valid. Pilih 14 atau 30 hari.",
	"invalid_decision":                 "Keputusan tidak dikenal.",
	"invalid_transition":               "Perubahan status tersebut tidak dapat dilakukan dari status saat ini.",
	"invalid_state":                    "Tindakan tersebut tidak dapat dilakukan pada status saat ini.",
	"invalid_action":                   "Tindakan tersebut tidak berlaku untuk laporan ini.",
	"invalid_outcome":                  "Hasil keputusan tidak dikenal.",
	"invalid_ref_type":                 "Jenis kontrak tidak dikenal.",
	"invalid_capability":               "Peran Kreator tidak dikenal.",
	"role_not_active":                  "Peran ini belum aktif di akunmu.",
	"empty_profile":                    "Isi profil dulu sebelum menyimpan; profil kosong tidak mengaktifkan peran.",
	"invalid_permission":               "Izin yang dipilih tidak valid.",
	"invalid_scope":                    "Cakupan data terlalu panjang. Maksimal 200 karakter.",
	"invalid_payload":                  "Data yang dikirim tidak valid.",
	"invalid_tool_kind":                "Alat Studio tidak dikenal.",
	"invalid_timezone":                 "Zona waktu tidak valid.",
	"invalid_language":                 "Pilihan bahasa tidak valid. Pilih Bahasa Indonesia atau Inggris.",
	"invalid_role":                     "Pilihan peran tidak valid. Pilih Member, Admin, Admin Utama, atau Super User.",
	"invalid_account_type":             "Pilih jenis akun terlebih dahulu: Pembaca atau Kreator.",
	"invalid_full_name":                "Nama lengkap wajib diisi sesuai nama pemilik rekening.",
	"full_name_too_long":               "Nama lengkap terlalu panjang.",
	"invalid_display_name":             "Nama tampilan wajib diisi.",
	"display_name_too_long":            "Nama tampilan maksimal 80 karakter.",
	"invalid_username":                 "Username harus 3–30 karakter: huruf kecil, angka, atau garis bawah, diawali huruf.",
	"username_taken":                   "Username tersebut sudah digunakan. Pilih username lain.",
	"email_taken":                      "Email tersebut sudah terdaftar. Silakan masuk.",
	"invalid_email":                    "Format email tidak valid.",
	"invalid_social_link":              "Tautan media sosial harus berupa alamat https yang valid.",
	"password_too_short":               "Kata sandi minimal 8 karakter.",
	"password_too_long":                "Kata sandi maksimal 72 karakter.",
	"password_too_weak":                "Kata sandi terlalu mudah ditebak. Gunakan kombinasi yang lebih kuat.",
	"password_confirmation_mismatch":   "Konfirmasi kata sandi tidak sama.",
	"password_unchanged":               "Kata sandi baru sama dengan kata sandi lama.",
	"payment_required":                 "Kreator wajib mengisi data pembayaran.",
	"payment_not_allowed":              "Data pembayaran hanya untuk akun Kreator.",
	"payment_name_mismatch":            "Nama pemilik pembayaran harus sama dengan nama lengkap. Hubungi admin untuk mengubahnya.",
	"invalid_reset_token":              "Tautan atur ulang kata sandi tidak valid atau sudah kedaluwarsa. Minta tautan baru.",
	"invalid_verification_token":       "Tautan verifikasi tidak valid atau sudah kedaluwarsa. Minta tautan baru.",
	"email_verification_required":      "Verifikasi email terlebih dahulu untuk membuka Bab berbayar, atau tunggu hingga akun berusia 24 jam.",
	"rate_limited":                     "Terlalu banyak permintaan. Tunggu sebentar, lalu coba lagi.",
	"account_suspended":                "Akun ini sedang ditangguhkan. Hubungi dukungan untuk bantuan.",
	"cannot_suspend_self":              "Akun sendiri tidak dapat ditangguhkan.",
	"cannot_change_own_role":           "Peran akun sendiri tidak dapat diubah.",
	"cannot_change_own_partner":        "Status partner akun sendiri tidak dapat diubah.",
	"cannot_delete_self":               "Akun sendiri tidak dapat dihapus.",
	"not_an_admin":                     "Pengguna tersebut bukan admin.",
	"user_not_found":                   "Pengguna tidak ditemukan.",
	"author_not_found":                 "Penulis tidak ditemukan.",
	"cannot_follow_self":               "Akun sendiri tidak dapat diikuti.",
	"body_too_large":                   "Isian terlalu besar. Kurangi ukurannya, lalu coba lagi.",
	"invalid_upload":                   "Berkas unggahan gagal dibaca. Coba kirim kembali.",
	"limit_reached":                    "Batas jumlah data tercapai. Hapus data lama terlebih dahulu.",
	"internal":                         "Server mengalami gangguan. Coba lagi beberapa saat lagi.",
	"database_unavailable":             "Database tidak terjangkau. Coba lagi beberapa saat lagi.",
	"method_not_allowed":               "Permintaan tidak didukung.",
	"config_encryption_not_configured": "Enkripsi konfigurasi belum diatur di server (PLATFORM_CONFIG_ENCRYPTION_KEY).",
	"smtp_not_configured":              "SMTP belum dikonfigurasi. Lengkapi pengaturan email terlebih dahulu.",
	"smtp_send_failed":                 "Email gagal terkirim. Periksa host, port, dan kredensial SMTP.",
	"whatsapp_not_configured":          "WhatsApp Business belum dikonfigurasi.",
	"whatsapp_send_failed":             "Pesan WhatsApp gagal terkirim. Periksa konfigurasi WhatsApp Business.",
	"title_required":                   "Judul Bab wajib diisi sebelum diterbitkan.",
	"body_required":                    "Isi Bab masih kosong. Tulis isi Bab sebelum diterbitkan.",
	"chapter_too_short":                "Bab belum mencapai 700 kata. Perubahan belum disimpan.",
	"no_pending_edit":                  "Tidak ada perubahan yang belum diterbitkan.",
	"chapter_not_live":                 "Bab ini tidak sedang terbit, jadi perubahannya tidak bisa diterbitkan.",
	"title_too_long":                   "Judul Novel maksimal 15 kata.",
	"synopsis_too_long":                "Sinopsis maksimal 200 kata.",
	"invalid_title":                    "Judul Koleksi Baca wajib diisi, maksimal 80 karakter.",
	"invalid_description":              "Deskripsi Koleksi Baca maksimal 300 karakter.",
	"invalid_chapter_number":           "Nomor Bab tidak valid.",
	"invalid_paragraph":                "Paragraf yang dipilih tidak valid.",
	"chapter_exists":                   "Nomor Bab tersebut sudah digunakan. Gunakan nomor lain.",
	"slug_taken":                       "Alamat Novel tersebut sudah digunakan. Ubah judul atau alamatnya.",
	"conflict":                         "Isi berubah di tempat lain. Muat ulang untuk melihat versi terbaru.",
	"chapter_has_unlocks":              "Bab ini sudah dibuka Pembaca, sehingga tidak dapat diubah atau ditarik.",
	"chapter_quarantined":              "Bab terjemahan ini belum diterima, sehingga belum dapat diterbitkan.",
	"chapter_locked":                   "Bab ini Terkunci.",
	"chapter_taken_down":               "Bab ini sedang diturunkan oleh moderator dan belum dapat diterbitkan kembali.",
	"novel_taken_down":                 "Novel ini sedang diturunkan oleh moderator dan belum dapat diterbitkan kembali.",
	"adult_content_hidden":             "Cerita 18+ disembunyikan. Aktifkan “Tampilkan cerita dewasa (18+)” di Pengaturan Akun.",
	"invalid_schedule":                 "Jadwal terbit tidak valid. Maksimal 5 tahun dari sekarang.",
	"invalid_unlock_price":             "Harga Buka Bab harus 1–1.000 Koin.",
	"price_changed":                    "Harga Bab ini baru saja berubah. Periksa harga terbarunya.",
	"insufficient_balance":             "Saldo Koin belum mencukupi.",
	"own_novel":                        "Tindakan tersebut tidak dapat dilakukan pada Novel sendiri.",
	"character_not_found":              "Tokoh tidak ditemukan.",
	"bible_entry_not_found":            "Data Dunia Cerita tidak ditemukan.",
	"version_not_found":                "Versi naskah tidak ditemukan.",
	"anchor_not_found":                 "Teks yang ditandai sudah berubah atau tidak ditemukan di Bab ini.",
	"suggestion_not_found":             "Saran tidak ditemukan.",
	"suggestion_not_pending":           "Saran tersebut sudah diputuskan.",
	"editor_suggestion_only":           "Mode tamu editor: naskah hanya bisa dilihat dan disarankan ubah, tidak bisa diedit langsung.",
	"suggestion_orphaned":              "Teks yang disarankan sudah tidak ada di Bab ini. Saran ditandai tidak berlaku.",
	"share_headline_too_long":          "Judul kartu bagikan maksimal 80 karakter.",
	"share_quote_too_long":             "Kutipan kartu bagikan maksimal 200 karakter.",
	"invalid_share_theme":              "Tema kartu bagikan tidak valid. Pilih tema yang tersedia.",
	"invalid_share_layout":             "Tata letak kartu bagikan tidak valid. Pilih tata letak yang tersedia.",
	"invalid_image_url":                "Gambar harus berasal dari unggahan AKSPEN RUSA. Unggah kembali gambar tersebut.",
	"invalid_about_animation":          "Animasi halaman Tentang tidak dikenal.",
	"invalid_about_image":              "Gambar Tentang Kami harus berasal dari unggahan AKSPEN RUSA. Unggah kembali gambar tersebut.",
	"invalid_about_link":               "Link tombol Tentang Kami harus diawali https:// atau path internal (/...).",
	"cover_too_large":                  "Gambar terlalu besar. Ukuran maksimal 5 MB.",
	"invalid_cover_type":               "Format gambar tidak didukung. Gunakan JPG, PNG, atau WebP.",
	"cover_not_delivered":              "Cover belum dikirim ilustrator.",
	"cover_preview_unavailable":        "Pratinjau cover belum tersedia. Minta ilustrator mengirimkannya melalui unggahan.",
	"sketch_not_approved":              "Sketsa belum disetujui Penulis, sehingga cover final belum dapat dikirim.",
	"sketch_not_found":                 "Sketsa belum dikirim ilustrator.",
	"review_not_found":                 "Serah terima Bab editor tidak ditemukan.",
	"already_accepted":                 "Bab ini sudah diterima, sehingga tidak dapat diubah lagi.",
	"revisions_exhausted":              "Kuota revisi sudah habis. Terima hasil ini atau ajukan sengketa.",
	"revision_reason_required":         "Alasan permintaan revisi wajib diisi (3–1.000 karakter).",
	"invalid_sample":                   "Contoh karya terlalu panjang. Judul maksimal 140 karakter, isi sebelum/sesudah maksimal 2.000 karakter.",
	"invalid_reject_category":          "Kategori penolakan tidak dikenal.",
	"not_enough_chapters":              "Jumlah Bab terbit belum mencukupi untuk kontrak ini.",
	"reading_list_not_found":           "Koleksi Baca tidak ditemukan.",
	"reading_list_limit":               "Batas Koleksi Baca tercapai (maksimal 50 koleksi).",
	"reading_list_full":                "Koleksi Baca ini sudah penuh (maksimal 200 Novel).",
	"unknown_tags":                     "Tag tidak dikenal.",
	"tag_not_found":                    "Tag tidak ditemukan.",
	"tag_exists":                       "Tag dengan alamat tersebut sudah ada.",
	"tag_in_use":                       "Tag masih digunakan Novel, sehingga tidak dapat dihapus.",
	"facet_not_found":                  "Kategori klasifikasi tidak ditemukan.",
	"facet_exists":                     "Kategori klasifikasi dengan alamat tersebut sudah ada.",
	"facet_has_tags":                   "Kategori ini masih memiliki tag, sehingga tidak dapat dihapus.",
	"facet_is_system":                  "Kategori bawaan sistem tidak dapat dihapus.",
	"hero_slide_not_found":             "Slide banner utama tidak ditemukan.",
	"home_section_not_found":           "Bagian beranda tidak ditemukan.",
	"comment_not_found":                "Komentar tidak ditemukan.",
	"invalid_comment":                  "Komentar wajib diisi, maksimal 1.000 karakter.",
	"comment_rate_limited":             "Komentar dikirim terlalu cepat. Tunggu sebentar, lalu coba lagi.",
	"post_not_found":                   "Postingan tidak ditemukan.",
	"post_rate_limited":                "Postingan dikirim terlalu cepat. Tunggu sebentar, lalu coba lagi.",
	"chat_not_found":                   "Percakapan tidak ditemukan.",
	"admin_utama_always_can_write":     "Admin Utama selalu bisa menulis materi.",
	"chat_unavailable":                 "Pengguna ini sedang tidak dapat menerima pesan.",
	"chat_blocked":                     "Percakapan ini diblokir.",
	"chat_closed":                      "Percakapan ini sudah ditutup.",
	"chat_creator_required":            "Chat hanya tersedia bila salah satu pihak adalah Kreator.",
	"chat_rate_limited":                "Pesan dikirim terlalu cepat. Tunggu sebentar, lalu coba lagi.",
	"self_gift":                        "Hadiah Koin tidak dapat dikirim ke akun sendiri.",
	"job_not_found":                    "Lowongan tidak ditemukan.",
	"bid_not_found":                    "Penawaran tidak ditemukan.",
	"application_not_found":            "Lamaran tidak ditemukan.",
	"already_applied":                  "Lamaran untuk lowongan ini sudah terkirim.",
	"project_not_found":                "Proyek tidak ditemukan.",
	"contract_not_found":               "Kontrak tidak ditemukan.",
	"contract_not_active":              "Kontrak tidak sedang aktif.",
	"contract_still_disputed":          "Kontrak masih dalam sengketa. Dana tahanan belum dapat dilepas.",
	"outcome_mismatch":                 "Hasil pelepasan dana tidak sesuai dengan status kontrak.",
	"milestone_not_found":              "Tahap pekerjaan tidak ditemukan.",
	"offer_not_found":                  "Penawaran lisensi tidak ditemukan.",
	"extension_not_found":              "Permintaan perpanjangan tenggat tidak ditemukan.",
	"extension_pending":                "Masih ada permintaan perpanjangan tenggat yang menunggu keputusan.",
	"extension_already_pending":        "Permintaan perpanjangan tenggat sebelumnya masih menunggu keputusan.",
	"extension_already_decided":        "Permintaan perpanjangan tenggat tersebut sudah diputuskan.",
	"invalid_extension":                "Perpanjangan harus 1–180 hari dan disertai alasan (3–1.000 karakter).",
	"dispute_reason_required":          "Alasan sengketa wajib diisi (3–1.000 karakter).",
	"resolver_is_party":                "Pihak yang terlibat kontrak tidak dapat memutuskan sengketa kontrak tersebut.",
	"already_rated":                    "Penilaian untuk kontrak ini sudah dikirim.",
	"audio_not_found":                  "Audio Bab ini tidak ditemukan.",
	"delivery_not_found":               "Audio Bab tersebut tidak ditemukan.",
	"sample_not_found":                 "Contoh suara tidak ditemukan.",
	"invalid_audio_type":               "Format audio tidak dikenali. Gunakan MP3, M4A, WAV, OGG/Opus, WebM, AAC, atau AMR.",
	"audio_too_large":                  "Berkas audio terlalu besar (maksimal 50 MB per Bab).",
	"fanfic_not_eligible":              "Lisensi fanfic dapat dibuka setelah Novel asli memiliki 20 Bab terbit.",
	"fanfic_of_fanfic":                 "Fanfic dari fanfic tidak dapat dilisensikan.",
	"fanfic_license_pending":           "Fanfic ini belum memperoleh izin terbit dari Penulis aslinya.",
	"fanfic_license_closed":            "Penulis asli tidak membuka lisensi fanfic untuk Novel ini.",
	"invalid_license_share":            "Bagian Penulis asli melebihi batas yang diizinkan untuk jenis karya ini.",
	"adaptation_not_found":             "Adaptasi ini tidak ditemukan.",
	"adaptation_chapter_not_found":     "Bab adaptasi ini tidak ditemukan.",
	"adaptation_license_closed":        "Penulis asli tidak membuka izin adaptasi jenis ini untuk Novel tersebut.",
	"adaptation_license_pending":       "Adaptasi ini masih menunggu keputusan Penulis asli atas penawaran persennya.",
	"adaptation_not_published":         "Adaptasi ini belum diterbitkan.",
	"adaptation_of_fanfic":             "Fanfic tidak dapat diadaptasi lagi; izin hanya dibuka pada Novel asli.",
	"fanfic_not_recommendable":         "Fanfic tidak dapat dijadikan rekomendasi Penulis.",
	"chapter_number_taken":             "Nomor Bab tersebut sudah dipakai.",
	"invalid_pages":                    "Halaman komik tidak valid.",
	"invalid_offer_percent":            "Persen penawaran tidak valid untuk jenis adaptasi ini.",
	"invalid_chapter":                  "Bab yang diminta tidak valid.",
	"not_audiobook":                    "Adaptasi ini bukan audiobook.",
	"bundle_not_enabled":               "Paket hemat untuk audiobook ini belum diaktifkan.",
	"discount_not_yours":               "Diskon paket hemat hanya dapat diatur oleh pihak yang berhak atas bagiannya.",
	"invalid_discount_percent":         "Persen diskon harus 0–100%.",
	"invalid_subscription_plan":        "Rencana langganan tidak valid.",
	"self_subscription":                "Kamu tidak dapat berlangganan ke akunmu sendiri.",
	"subscription_plan_unavailable":    "Rencana langganan pengisi suara ini belum tersedia.",
	"claim_already_open":               "Klaim untuk karya ini sudah diajukan dan masih ditinjau.",
	"plagiarism_case_not_found":        "Kasus plagiarisme tidak ditemukan.",
	"plagiarism_recipient_required":    "Penerima pengalihan Penghasilan wajib ditentukan.",
	"plagiarism_debt":                  "Masih ada utang pengalihan Penghasilan plagiarisme yang belum lunas.",
	"moderation_reason_required":       "Alasan tindakan wajib diisi (minimal 3 karakter).",
	"suspend_reason_required":          "Alasan penangguhan wajib diisi.",
	"already_suspended":                "Akun tersebut sudah ditangguhkan.",
	"not_suspended":                    "Akun tersebut tidak sedang ditangguhkan.",
	"flag_not_found":                   "Tanda pelanggaran tidak ditemukan.",
	"content_not_found":                "Konten tidak ditemukan.",
	"target_mismatch":                  "Konten tersebut bukan milik pengguna yang ditandai.",
	"no_throttle_signal":               "Akun ini belum memiliki sinyal IP/perangkat tercatat, sehingga belum dapat dibatasi. Gunakan tindakan lain atau tunggu hingga akun aktif kembali.",
	"invalid_report":                   "Laporan tidak valid. Periksa kembali isinya.",
	"target_not_found":                 "Konten yang dilaporkan tidak ditemukan.",
	"cannot_report_own_content":        "Konten sendiri tidak dapat dilaporkan.",
	"report_already_open":              "Laporan untuk konten ini sudah diterima dan sedang ditinjau.",
	"report_not_found":                 "Laporan tidak ditemukan.",
	"event_not_found":                  "Event tidak ditemukan.",
	"event_not_started":                "Event ini belum dimulai.",
	"event_ended":                      "Event ini sudah berakhir.",
	"event_inactive":                   "Event ini sedang tidak aktif.",
	"event_already_claimed":            "Hadiah Event ini sudah diklaim.",
	"event_fully_claimed":              "Kuota hadiah Event ini sudah habis.",
	"event_not_eligible":               "Syarat Event belum terpenuhi.",
	"event_target_not_reached":         "Target Event belum tercapai.",
	"staff_cannot_claim_event":         "Akun staff tidak dapat mengklaim hadiah Event.",
	"invalid_referral_code":            "Kode undangan tidak valid.",
	"referral_not_found":               "Kode undangan tidak ditemukan.",
	"referral_already_used":            "Akun ini sudah pernah memakai kode undangan.",
	"delete_confirm_required":          "Ketik HAPUS untuk mengonfirmasi penghapusan akun.",
	"username_locked":                  "Username tidak bisa diganti.",
	"invalid_phone_number":             "Nomor telepon tidak valid.",
	"order_not_found":                  "Pesanan tidak ditemukan.",
	"order_not_payable":                "Pesanan ini tidak dapat dibayar lagi.",
	"order_not_paid":                   "Pesanan ini belum lunas, sehingga belum dapat dikembalikan dananya.",
	"package_not_found":                "Paket Koin tidak ditemukan.",
	"package_code_taken":               "Kode paket Koin tersebut sudah digunakan.",
	"payment_not_configured":           "Pembayaran belum dikonfigurasi. Coba lagi nanti.",
	"payment_provider_error":           "Penyedia pembayaran sedang bermasalah. Coba lagi beberapa saat lagi.",
	"sandbox_disabled":                 "Mode sandbox tidak aktif.",
	"invalid_signature":                "Tanda tangan pembayaran tidak valid.",
	"amount_mismatch":                  "Jumlah pembayaran tidak sesuai. Hubungi admin.",
	"cannot_adjust_own_coins":          "Admin tidak dapat mengubah saldo Koin sendiri.",
	"below_minimum":                    "Jumlah Penarikan di bawah batas minimum. Naikkan jumlah Koin.",
	"insufficient_earned":              "Koin Penghasilan yang sudah matang belum mencukupi untuk jumlah tersebut.",
	"payout_disabled":                  "Penarikan sedang dinonaktifkan sementara oleh admin.",
	"payout_not_found":                 "Permintaan Penarikan tidak ditemukan.",
	"destination_required":             "Tujuan Penarikan wajib diisi.",
	"invalid_destination":              "Tujuan Penarikan tidak valid. Periksa metode, nama rekening, dan nomornya.",
	"destination_unavailable":          "Tujuan Penarikan tersimpan tidak tersedia. Minta Kreator mengisinya kembali.",
	"destination_undecryptable":        "Tujuan Penarikan tersimpan tidak dapat dibuka. Minta Kreator menyimpannya kembali.",
	"reject_reason_required":           "Alasan penolakan Penarikan wajib diisi.",
	"transfer_reference_required":      "Referensi transfer wajib diisi sebagai bukti pembayaran.",
	"amount_snapshot_mismatch":         "Jumlah rupiah tidak sesuai dengan tarif pada permintaan Penarikan ini.",
	"legacy_payout_request":            "Permintaan Penarikan lama harus ditolak dan diajukan ulang oleh Kreator.",
	"chargeback_debt":                  "Masih ada utang chargeback/refund yang belum lunas, sehingga Penarikan ditahan atau dikurangi.",
	"idempotency_mismatch":             "Kunci idempotensi tersebut sudah digunakan untuk permintaan yang berbeda.",
	"auth_not_configured":              "Autentikasi belum dikonfigurasi di server ini.",
	"session_not_found":                "Sesi baca tidak ditemukan.",
	"session_closed":                   "Sesi baca sudah ditutup.",
	"session_expired":                  "Sesi baca kedaluwarsa. Muat ulang Bab untuk memulai sesi baru.",
	"heartbeat_too_fast":               "Sinyal baca dikirim terlalu cepat.",
	"scroll_regressed":                 "Posisi baca tidak valid.",
	"cluster_not_found":                "Kelompok akun terkait tidak ditemukan.",
	"claim_not_found":                  "Klaim yang ditahan tidak ditemukan.",
	"account_not_suspended":            "Akun ini tidak sedang ditangguhkan.",
	"appeal_rate_limited":              "Terlalu banyak pengajuan banding. Tunggu sebentar, lalu coba lagi.",
	"appeal_not_found":                 "Pengajuan banding tidak ditemukan.",
	"adult_content_locked":             "Konten dewasa ini terkunci. Aktifkan tampilan cerita dewasa (18+) di pengaturan untuk melihatnya.",
	"fanwork_image_required":           "Fansart/cosplay wajib menyertakan gambar.",
	"fanwork_novel_required":           "Fansart/cosplay wajib menautkan Novel sumbernya.",
	"invalid_audience":                 "Pilihan peserta Event tidak dikenal.",
	"event_full":                       "Kuota peserta Event ini sudah penuh.",
	"contest_paid_by_admin":            "Hadiah kontes ini sudah dibayar admin.",
	"contest_novel_not_found":          "Novel kontes tidak ditemukan.",
	"referral_disabled":                "Program undang teman sedang tidak aktif.",
	"not_a_contest":                    "Event ini bukan kontes.",
	"contest_not_ended":                "Kontes belum berakhir, pemenang belum bisa dibayar.",
	"not_fanwork_post":                 "Postingan ini bukan fansart/cosplay.",
	"gift_held_review":                 "Hadiah ini ditahan untuk ditinjau admin. Koin tetap bisa dipakai, penghasilan belum bisa ditarik.",
	"earned_frozen":                    "Penghasilan akun ini sedang dibekukan untuk ditinjau admin, penarikan belum bisa dilakukan.",
	"invalid_import_size":              "Ukuran impor dataset tidak valid atau terlalu besar.",
	"snapshot_not_found":               "Snapshot dataset tidak ditemukan.",
	"trash_not_found":                  "Item sampah Studio tidak ditemukan.",
	"trash_novel_gone":                 "Karya asal item sampah sudah tidak ada.",
	"invalid_kill_switch":              "Sumber data untuk kill switch tidak dikenal.",
	"invalid_deck":                     "Nama deck flashcard tidak valid.",
	"srs_daily_new_limit":              "Batas kartu baru hari ini sudah tercapai.",
	"srs_daily_review_limit":           "Batas ulasan flashcard hari ini sudah tercapai.",
	"invalid_claim_size":               "Jumlah hasil tamu yang diklaim tidak valid.",
	"invalid_feature_flag":             "Feature flag tidak dikenal.",
	"invalid_srs_settings":             "Pengaturan batas harian SRS tidak valid.",
	"invalid_tool_slug":                "Tool tidak dikenal.",
	"tool_save_not_found":              "Hasil tool tersimpan tidak ditemukan.",
}

// writeError sends the contract error shape:
// {"error": "<code>", "message": "<Indonesian message>"}.
// featureGone: AKSPEN RUSA has no coins, gifts, top-ups, paid
// unlocks, payouts, adaptations, or chat/Pesan (Rizieq,
// 2026-12-25). Comments stay. The
// ledger engine stays in the tree unused (migration risk), but
// every door that could move coins or serve an adaptation
// answers 410 Gone instead of running its old handler.
func (s *server) featureGone(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, http.StatusGone, map[string]any{
		"error":   "feature_removed",
		"message": "Fitur ini tidak tersedia di AKSPEN RUSA.",
	})
}

func writeError(w http.ResponseWriter, status int, code string) {
	writeErrorFields(w, status, code, nil)
}

// writeErrorFields is writeError plus extra machine-readable fields
// (e.g. published_chapters/min_chapters on fanfic_not_eligible).
func writeErrorFields(w http.ResponseWriter, status int, code string, fields map[string]any) {
	msg, ok := errorMessagesID[code]
	if !ok {
		msg = "Terjadi kesalahan. Coba lagi beberapa saat lagi."
	}
	body := map[string]any{"error": code, "message": msg}
	for k, v := range fields {
		body[k] = v
	}
	writeJSON(w, status, body)
}

// health: probe monitoring publik. Sengaja miskin detail —
// hanya status + database ok/unavailable, TANPA versi migrasi/
// jumlah migrasi (fingerprint versi buat penyerang) dan tanpa
// pesan error DB. DB mati = 503 supaya monitoring (ops/
// healthcheck.sh, uptime eksternal) benar-benar alarm, bukan
// 200 palsu. Detail migrasi tetap terlihat dari log deploy /
// akses DB langsung, bukan endpoint publik.
func (s *server) health(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	ctx, cancel := context.WithTimeout(r.Context(), 2*time.Second)
	defer cancel()
	var one int
	if s.pool == nil || s.pool.QueryRow(ctx, `SELECT 1`).Scan(&one) != nil {
		writeJSON(w, http.StatusServiceUnavailable, map[string]any{
			"status": "degraded", "database": "unavailable"})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"status": "ok", "database": "ok"})
}

func (s *server) serverError(w http.ResponseWriter, err error) {
	// Client disconnect / frontend abort: the peer is gone and
	// pgx reports context.Canceled. Not a server fault — stay
	// silent instead of spamming "internal error: context
	// canceled" for every closed tab and superseded fetch.
	if dberr.IsCanceled(err) {
		w.WriteHeader(499) // client closed request; no log, no body
		return
	}
	// Pooler/database outage, exhausted connections, deadline:
	// retryable 503 so the client keeps its session and retries,
	// logged as transient (throttled) rather than internal.
	if dberr.IsTransient(err) {
		s.logTransient(err)
		w.Header().Set("Retry-After", "2")
		writeError(w, http.StatusServiceUnavailable, "database_unavailable")
		return
	}
	// Log the detail server-side; the client only ever sees "internal".
	log.Printf("akspen-rusa: internal error: %v", err)
	writeError(w, http.StatusInternalServerError, "internal")
}

func (s *server) logTransient(err error) {
	const interval = 30 * time.Second
	now := time.Now()
	s.transientLogMu.Lock()
	defer s.transientLogMu.Unlock()
	if now.Sub(s.transientLogLast) < interval {
		s.transientLogSuppressed++
		return
	}
	if s.transientLogSuppressed > 0 {
		log.Printf("akspen-rusa: transient database error: %v (+%d suppressed in last %s)",
			err, s.transientLogSuppressed, interval)
	} else {
		log.Printf("akspen-rusa: transient database error: %v", err)
	}
	s.transientLogLast = now
	s.transientLogSuppressed = 0
}

// decodeStrict decodes one JSON object with a size cap and unknown-field
// rejection. An empty body is allowed only when allowEmpty is true.
func decodeStrict(w http.ResponseWriter, r *http.Request, dst any, maxBytes int64, allowEmpty bool) bool {
	r.Body = http.MaxBytesReader(w, r.Body, maxBytes)
	dec := json.NewDecoder(r.Body)
	dec.DisallowUnknownFields()
	if err := dec.Decode(dst); err != nil {
		if allowEmpty && errors.Is(err, io.EOF) {
			return true
		}
		writeError(w, http.StatusBadRequest, "invalid_body")
		return false
	}
	if dec.More() {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return false
	}
	return true
}
