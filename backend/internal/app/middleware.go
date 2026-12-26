package app

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"log"
	"net"
	"net/http"
	"net/netip"
	"os"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"

	"novelovia/backend/internal/config"
)

type ctxKey int

const (
	userCtxKey ctxKey = iota
	sessionFamilyCtxKey
)

type profileStats struct {
	Followers int64 `json:"followers"`
	Following int64 `json:"following"`
	Likes     int64 `json:"likes"`
	Novels    int64 `json:"novels"`
	// AKSPEN: lulus ujian praktik + rating penilaian keseluruhan
	// (rata-rata persen skor praktik yang sudah dinilai).
	PracticePassed int64   `json:"practice_passed"`
	PracticeRating float64 `json:"practice_rating"`
}

type user struct {
	ID          string `json:"id"`
	DisplayName string `json:"display_name"`
	// FullName is the legal name from registration (000059); the
	// payout destination account name is locked to it. Private:
	// only self (/me, auth responses) and staff payloads carry
	// it — public profile shapes never include it.
	FullName string `json:"full_name"`
	// AccountType is the reader/creator choice from registration;
	// nil for staff and pre-000059 rows the backfill could not
	// classify. Classification is the derived grouping
	// (reader/creator/staff) filled by decorateUser.
	AccountType    *string `json:"account_type"`
	Classification string  `json:"classification"`
	Username       *string `json:"username"`
	PenName        string  `json:"pen_name"`
	Bio            string  `json:"bio"`
	AvatarURL      *string `json:"avatar_url"`
	BannerURL      *string `json:"banner_url"`
	// PhoneNumber is private: only enrichProfileUser (self
	// payloads) fills it; public shapes never carry it.
	PhoneNumber       *string           `json:"phone_number,omitempty"`
	SocialLinks       map[string]string `json:"social_links"`
	Stats             *profileStats     `json:"stats,omitempty"`
	Email             string            `json:"email"`
	Role              string            `json:"role"`
	PreferredLanguage string            `json:"preferred_language"`
	// ShowAdultContent is the "Tampilkan cerita dewasa" opt-in
	// (000050): false (default) hides age_rating/age-18 novels from
	// catalogue/search/detail/reader; guests never see them.
	ShowAdultContent bool `json:"show_adult_content"`
	// Roles is the activity-derived display list, populated by /me.
	Roles []string `json:"roles,omitempty"`
	// EmailVerified mirrors users.email_verified_at. Pointer +
	// omitempty: only handlers that actually loaded it (/me, auth
	// responses) expose it, so other user payloads never claim a
	// false "unverified".
	EmailVerified *bool `json:"email_verified,omitempty"`
	// PendingEmail: alamat baru yang belum terverifikasi (000119).
	// Email utama tetap Email sampai token ke alamat baru dipakai.
	PendingEmail *string `json:"pending_email,omitempty"`
	// MustChangePassword: akun buatan admin wajib ganti password
	// awal sebelum memakai fitur lain (000119, gate di requireAuth).
	MustChangePassword bool `json:"must_change_password,omitempty"`
	// Staff shape: admin/super_admin are members like everyone
	// (landing Beranda, console_only always false). Filled by
	// decorateUser on every auth load.
	// Permissions is the granular admin grant set (000047), loaded
	// per request for admin accounts. nil = default employee set;
	// non-nil (possibly empty) = exactly these grants.
	Permissions []string `json:"permissions,omitempty"`
	// PermissionsCustom membedakan Admin biasa (set kustom,
	// mungkin kosong) dari Admin Utama (set default) di /me:
	// permissions kosong/absen saja ambigu (omitempty).
	PermissionsCustom bool                `json:"permissions_custom,omitempty"`
	IsStaff           bool                `json:"is_staff,omitempty"`
	ConsoleOnly       bool                `json:"console_only,omitempty"`
	LandingPath       string              `json:"landing_path,omitempty"`
	Achievements      *achievementSummary `json:"achievements,omitempty"`
}

func userFromContext(ctx context.Context) (user, bool) {
	u, ok := ctx.Value(userCtxKey).(user)
	return u, ok && u.ID != ""
}

// sessionFamilyFromContext is the refresh-token family of the
// access token that authenticated this request ("" for legacy
// tokens minted before the family claim existed).
// passwordChangeExemptPath: rute yang tetap boleh dipakai akun
// must_change_password supaya dia bisa keluar dari gerbangnya.
func passwordChangeExemptPath(r *http.Request) bool {
	switch r.URL.Path {
	case "/api/v1/me", "/api/v1/me/change-password",
		"/api/v1/auth/logout":
		return true
	}
	return false
}

func sessionFamilyFromContext(ctx context.Context) string {
	family, _ := ctx.Value(sessionFamilyCtxKey).(string)
	return family
}

// requireAuth verifies the access token (httpOnly SSO cookie, or
// an explicit Bearer header for legacy/API clients) and loads the
// current user row, so role changes / deleted accounts take
// effect immediately instead of waiting for token expiry.
// Cookie-authenticated mutations must pass the double-submit CSRF
// check (session_cookie.go); Bearer requests present an explicit
// credential and are not ambient, so they skip it.
func (s *server) requireAuth(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		token, viaCookie := requestAccessToken(r)
		if token == "" {
			writeError(w, http.StatusUnauthorized, "unauthorized")
			return
		}
		if viaCookie && isMutatingMethod(r.Method) && !csrfOK(r) {
			writeError(w, http.StatusForbidden, "csrf_failed")
			return
		}
		claims, err := verifyAccessToken(s.cfg.JWTSecret, token)
		if err != nil {
			writeError(w, http.StatusUnauthorized, "unauthorized")
			return
		}
		var u user
		var suspendedUntil *time.Time
		var sessionAlive bool
		err = s.pool.QueryRow(r.Context(),
			`SELECT id::text, display_name, full_name, account_type,
			        email::text, role, preferred_language,
			        show_adult_content, suspended_until,
			        pending_email::text, must_change_password,
			        ($2 = '' OR EXISTS (
			           SELECT 1 FROM refresh_tokens
			            WHERE family_id::text = $2
			              AND user_id = users.id
			              AND revoked_at IS NULL))
			   FROM users WHERE id = $1 AND deleted_at IS NULL`,
			claims.Subject, claims.Family).
			Scan(&u.ID, &u.DisplayName, &u.FullName, &u.AccountType,
				&u.Email, &u.Role, &u.PreferredLanguage,
				&u.ShowAdultContent, &suspendedUntil,
				&u.PendingEmail, &u.MustChangePassword, &sessionAlive)
		if errors.Is(err, pgx.ErrNoRows) {
			// Account deleted: session really is over.
			writeError(w, http.StatusUnauthorized, "unauthorized")
			return
		}
		if err == nil && !sessionAlive {
			// Family revoked (logout, refresh reuse, suspend,
			// password change): the access token dies now, not
			// at its 15-minute expiry.
			writeError(w, http.StatusUnauthorized, "unauthorized")
			return
		}
		if err != nil {
			// Transient DB failure is not an expired session:
			// 401 sends the client into refresh/logout, 500 lets
			// it retry with the same token once the API is back.
			s.serverError(w, err)
			return
		}
		if suspendedUntil != nil && time.Now().After(*suspendedUntil) {
			// Temporary suspension lapsed: clear it lazily so
			// requireNotSuspended and every other suspended_at
			// check see the account as active again. Idempotent
			// under concurrent requests; failure just means the
			// next request retries the clear.
			_, _ = s.pool.Exec(r.Context(),
				`UPDATE users SET suspended_at = NULL, suspended_until = NULL,
				        suspend_reason = '', updated_at = now()
				  WHERE id = $1 AND suspended_until IS NOT NULL
				    AND suspended_until <= now()`, u.ID)
		}
		if u.Role == "admin" {
			// Granular permissions (000047): rows present = custom
			// set; a read failure fails closed to no grants beyond
			// overview rather than widening access.
			perms, perr := s.loadAdminPermissions(r.Context(), u.ID)
			if perr != nil {
				perms = []string{}
			}
			u.Permissions = perms
			u.PermissionsCustom = perms != nil
		}
		u = decorateUser(u)
		// Akun buatan admin: password awal diketahui pembuatnya.
		// Sampai diganti, hanya /me (buat UI tahu statusnya),
		// ganti password, dan logout yang boleh; sisanya 403
		// password_change_required, termasuk panel admin.
		if u.MustChangePassword && !passwordChangeExemptPath(r) {
			writeError(w, http.StatusForbidden, "password_change_required")
			return
		}
		go s.recordRequestSignals(r, u)
		ctx := context.WithValue(r.Context(), userCtxKey, u)
		ctx = context.WithValue(ctx, sessionFamilyCtxKey, claims.Family)
		s.requireNotSuspended(next).ServeHTTP(w, r.WithContext(ctx))
	})
}

// optionalAuth attaches the user when a valid access token
// (cookie or Bearer) is present and otherwise lets the request
// through anonymously. Used by the search log: no login required,
// but a logged-in search is attributed. An invalid/expired token
// never blocks the request. A cookie-authenticated mutation that
// fails CSRF is downgraded to anonymous instead of attaching the
// user (the search log must not become a CSRF oracle).
func (s *server) optionalAuth(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		token, viaCookie := requestAccessToken(r)
		if viaCookie && isMutatingMethod(r.Method) && !csrfOK(r) {
			token = ""
		}
		if token != "" {
			if claims, err := verifyAccessToken(s.cfg.JWTSecret, token); err == nil {
				var u user
				var sessionAlive bool
				err = s.pool.QueryRow(r.Context(),
					`SELECT id::text, display_name, email::text, role, preferred_language,
					        show_adult_content,
					        ($2 = '' OR EXISTS (
					           SELECT 1 FROM refresh_tokens
					            WHERE family_id::text = $2
					              AND user_id = users.id
					              AND revoked_at IS NULL))
					   FROM users WHERE id = $1 AND deleted_at IS NULL`,
					claims.Subject, claims.Family).
					Scan(&u.ID, &u.DisplayName, &u.Email, &u.Role, &u.PreferredLanguage,
						&u.ShowAdultContent, &sessionAlive)
				if err == nil && sessionAlive {
					r = r.WithContext(context.WithValue(r.Context(), userCtxKey, decorateUser(u)))
				}
			}
		}
		next.ServeHTTP(w, r)
	})
}

// isAdmin reports staff status: admin (employee) or super_admin
// (platform owner). Employee powers are a strict subset of the
// owner's — see staffCan. Clara's hierarchy (2026-12-14):
// super_admin owns the website, admin is staff.
func isAdmin(u user) bool { return u.Role == "admin" || u.Role == "super_admin" }

func isSuperAdmin(u user) bool { return u.Role == "super_admin" }

// adminAction names one staff capability for the permission matrix.
// Route guards (server.go) are the first line; handlers re-check via
// requireStaffAction so a mis-wired route cannot widen access.
type adminAction string

const (
	// Employee (admin) + owner. Maulana 2026-12-15 loosened the old
	// owner-only set: user management (list/create/delete), ban,
	// coin adjustment, payout confirmation, taxonomy, and content
	// moderation are admin work too. Money policy (pricing, rates,
	// gateway/integration secrets, finance/orders), role/partner
	// changes, retainers, and admin management stay owner-only and
	// can never be granted to an employee.
	actionAdminOverview        adminAction = "overview"
	actionReportsRead          adminAction = "reports_read"
	actionReportsResolve       adminAction = "reports_resolve"
	actionDisputesResolve      adminAction = "disputes_resolve"
	actionHoldsRelease         adminAction = "holds_release"
	actionFlagsResolve         adminAction = "flags_resolve"
	actionHeroManage           adminAction = "hero_manage"
	actionAuditLogRead         adminAction = "audit_log_read"
	actionCoinPackagesRead     adminAction = "coin_packages_read"
	actionPlatformSettingsRead adminAction = "platform_settings_read"
	actionUsersList            adminAction = "users_list"
	actionUsersManage          adminAction = "users_manage"
	actionCoinAdjust           adminAction = "coin_adjust"
	actionSuspendUser          adminAction = "suspend_user"
	actionTaxonomyManage       adminAction = "taxonomy_manage"
	actionContentModeration    adminAction = "content_moderation"
	// Area sensitif AKSPEN RUSA: Super User + Admin Utama
	// (set default, tanpa baris admin_permissions) selalu
	// boleh; Admin biasa (set kustom/sentinel) hanya bila
	// izin eksplisit ini ada di grant set-nya. Semua masuk
	// defaultEmployeeActions supaya Admin Utama lolos dan
	// izinnya bisa diberikan ke Admin biasa.
	// Studio Materi: menulis/mengelola materi, tipe, kamus.
	actionMaterialsWrite adminAction = "can_write_materials"
	// Ujian/praktik: soal tes, konfigurasi praktik, antrean
	// penilaian praktik member.
	actionExamsManage adminAction = "exams_manage"
	// Jalur badge ujian.
	actionBadgesManage adminAction = "badges_manage"
	// Panel Email: kirim + inbox (isi email member/orang luar).
	// Status/routing Cloudflare tetap Super User saja (route).
	actionEmailManage adminAction = "email_manage"
	// Bank data panel: pengumuman/pengajuan/arsip.
	actionBankManage adminAction = "bank_manage"
	// Dashboard Ringkasan: nama/email member + deteksi copas.
	// Bukan "overview" (itu selalu boleh buat landing konsol).
	actionDashboardRead adminAction = "dashboard_read"
	// Kode akses registrasi AKSPEN RUSA: membuat/mengubah/
	// menonaktifkan kode undangan member. Pola sama: Super
	// User + Admin Utama selalu, Admin biasa hanya bila
	// diberi izin manage_access_codes ini.
	actionAccessCodesManage adminAction = "manage_access_codes"
	// Analisis Admin (000120): antrean penilaian tulisan
	// member (bab/dialog/narasi) + hasil rubrik admin.
	actionAnalysisManage adminAction = "analysis_manage"
	// Bidang terpisah (2026-12-27): can_write_materials tidak
	// lagi membuka kamus/tools/dataset/pengumuman/cover.
	// Editor cover: unggah + ganti cover materi saja.
	actionEditorCoverManage adminAction = "editor_cover_manage"
	// Kamus: istilah/kosakata/ungkapan + entri kustom KBBI.
	actionKamusManage adminAction = "kamus_manage"
	// Tools: tampil/urutan tools + feature flag tools.
	actionToolsManage adminAction = "tools_manage"
	// Dataset: impor/snapshot/rollback, kill switch sumber,
	// config API panel dataset.
	actionDatasetManage adminAction = "dataset_manage"
	// Pengumuman popup Beranda saja (pengajuan/arsip tetap
	// bank_manage).
	actionAnnouncementsManage adminAction = "announcements_manage"
	actionPayoutsManage       adminAction = "payouts_manage"
	actionChatManage          adminAction = "chat_manage"
	// Owner (super_admin) only, never grantable.
	actionRoleChange     adminAction = "role_change"
	actionPartnerChange  adminAction = "partner_change"
	actionRetainersBatch adminAction = "retainers_batch"
	actionAdminsManage   adminAction = "admins_manage"
	// Console money policy: pricing, rates, gateway/integration
	// config, revenue/orders — owner only.
	actionCoinPackagesManage     adminAction = "coin_packages_manage"
	actionPlatformSettingsManage adminAction = "platform_settings_manage"
	actionPaymentConfigManage    adminAction = "payment_config_manage"
	actionIntegrationsManage     adminAction = "integrations_manage"
	actionFinanceRead            adminAction = "finance_read"
	actionOrdersRead             adminAction = "orders_read"
)

// allAdminActionsList is every known permission key, in console
// display order. Unknown keys are denied for everyone.
var allAdminActionsList = []adminAction{
	actionAdminOverview, actionReportsRead, actionReportsResolve,
	actionDisputesResolve, actionHoldsRelease, actionFlagsResolve,
	actionHeroManage, actionAuditLogRead, actionCoinPackagesRead,
	actionPlatformSettingsRead, actionUsersList, actionUsersManage,
	actionCoinAdjust, actionSuspendUser, actionTaxonomyManage,
	actionContentModeration, actionMaterialsWrite,
	actionExamsManage, actionBadgesManage, actionEmailManage,
	actionBankManage, actionDashboardRead,
	actionAccessCodesManage, actionAnalysisManage,
	actionEditorCoverManage, actionKamusManage, actionToolsManage,
	actionDatasetManage, actionAnnouncementsManage,
	actionPayoutsManage,
	actionChatManage,
	actionRoleChange, actionPartnerChange, actionRetainersBatch,
	actionAdminsManage, actionCoinPackagesManage,
	actionPlatformSettingsManage, actionPaymentConfigManage,
	actionIntegrationsManage, actionFinanceRead, actionOrdersRead,
}

// defaultEmployeeActions is what an admin may do when the owner has
// not set a custom grant set (no admin_permissions rows). In AKSPEN
// terms that admin IS Admin Utama: full employee set. An Admin
// biasa always carries a custom set (sentinel row, possibly empty)
// and may do only what is explicitly granted. This map doubles as
// the grantable set (grantableToEmployee).
var defaultEmployeeActions = map[adminAction]bool{
	actionAdminOverview: true, actionReportsRead: true,
	actionReportsResolve: true, actionDisputesResolve: true,
	actionHoldsRelease: true, actionFlagsResolve: true,
	actionHeroManage: true, actionAuditLogRead: true,
	actionCoinPackagesRead: true, actionPlatformSettingsRead: true,
	actionUsersList: true, actionUsersManage: true,
	actionCoinAdjust: true, actionSuspendUser: true,
	actionTaxonomyManage: true, actionContentModeration: true,
	actionMaterialsWrite: true, actionExamsManage: true,
	actionBadgesManage: true, actionEmailManage: true,
	actionBankManage: true, actionDashboardRead: true,
	actionAccessCodesManage: true, actionAnalysisManage: true,
	actionEditorCoverManage: true, actionKamusManage: true,
	actionToolsManage: true, actionDatasetManage: true,
	actionAnnouncementsManage: true,
	actionPayoutsManage:       true, actionChatManage: true,
}

// grantableToEmployee reports whether the owner may put this
// permission in an admin's custom set. Owner-only actions are not
// grantable: granting one would silently make an employee an owner.
func grantableToEmployee(action adminAction) bool {
	return defaultEmployeeActions[action]
}

func knownAdminAction(action adminAction) bool {
	for _, a := range allAdminActionsList {
		if a == action {
			return true
		}
	}
	return false
}

// staffCan is the pure role-level permission matrix (unit-tested
// without a DB): owner = everything known, employee = the default
// set. Per-admin custom grants narrow/widen within the grantable
// set via userCan below.
func staffCan(actorRole string, action adminAction) bool {
	if !knownAdminAction(action) {
		return false
	}
	switch actorRole {
	case "super_admin":
		return true
	case "admin":
		return defaultEmployeeActions[action]
	}
	return false
}

// userCan applies the actor's custom grant set when present
// (admin_permissions rows loaded in requireAuth). Overview is
// always allowed for staff so a stripped admin can still land on
// the console and see why everything else is closed.
func userCan(u user, action adminAction) bool {
	if u.Role == "super_admin" {
		return knownAdminAction(action)
	}
	if u.Role != "admin" {
		return false
	}
	if u.Permissions == nil {
		return defaultEmployeeActions[action]
	}
	if action == actionAdminOverview {
		return true
	}
	for _, p := range u.Permissions {
		if adminAction(p) == action {
			return grantableToEmployee(action)
		}
	}
	return false
}

// customPermissionSentinel marks "owner set a custom grant set"
// even when that set is empty (no rows would mean default set).
const customPermissionSentinel = "custom_set"

// loadAdminPermissions returns nil,nil when the admin has no custom
// rows (default set), else the exact granted keys.
func (s *server) loadAdminPermissions(ctx context.Context, userID string) ([]string, error) {
	rows, err := s.pool.Query(ctx,
		`SELECT permission FROM admin_permissions WHERE user_id = $1
		  ORDER BY permission`, userID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var perms []string
	custom := false
	for rows.Next() {
		var p string
		if err := rows.Scan(&p); err != nil {
			return nil, err
		}
		if p == customPermissionSentinel {
			custom = true
			continue
		}
		perms = append(perms, p)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	if custom && perms == nil {
		perms = []string{}
	}
	return perms, nil
}

// requireStaffAction writes 403 forbidden and returns false when the
// actor's role may not perform action.
func requireStaffAction(w http.ResponseWriter, u user, action adminAction) bool {
	if !userCan(u, action) {
		writeError(w, http.StatusForbidden, "forbidden")
		return false
	}
	return true
}

// userCanAny / requireAnyStaffAction: satu dari beberapa izin
// bidang cukup (mis. unggah gambar: materi ATAU editor cover
// ATAU pengumuman).
func userCanAny(u user, actions ...adminAction) bool {
	for _, a := range actions {
		if userCan(u, a) {
			return true
		}
	}
	return false
}

func requireAnyStaffAction(w http.ResponseWriter, u user, actions ...adminAction) bool {
	if !userCanAny(u, actions...) {
		writeError(w, http.StatusForbidden, "forbidden")
		return false
	}
	return true
}

// employeeMayTargetAccount guards the employee-allowed actions: an
// employee may never act on a staff account (super_admin or another
// admin, including themselves through a staff endpoint). The owner
// may target staff accounts; self-target bans for adjust/suspend/
// partner live in those handlers. Non-staff actors never pass.
func employeeMayTargetAccount(actorRole, targetRole string) bool {
	switch actorRole {
	case "super_admin":
		return true
	case "admin":
		return targetRole != "admin" && targetRole != "super_admin"
	}
	return false
}

func requireRole(roles ...string) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			u, ok := userFromContext(r.Context())
			if !ok {
				writeError(w, http.StatusUnauthorized, "unauthorized")
				return
			}
			if u.Role == "super_admin" {
				next.ServeHTTP(w, r)
				return
			}
			for _, role := range roles {
				if u.Role == role {
					next.ServeHTTP(w, r)
					return
				}
			}
			writeError(w, http.StatusForbidden, "forbidden")
		})
	}
}

func (s *server) securityHeaders(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		h := w.Header()
		h.Set("X-Content-Type-Options", "nosniff")
		h.Set("X-Frame-Options", "DENY")
		h.Set("Referrer-Policy", "no-referrer")
		h.Set("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'")
		h.Set("Cross-Origin-Resource-Policy", "same-site")
		h.Set("Cross-Origin-Opener-Policy", "same-origin")
		h.Set("X-Permitted-Cross-Domain-Policies", "none")
		// The API is never a document that needs device APIs;
		// deny them all so an uploaded file served from this
		// origin cannot ask for camera/mic/location either.
		h.Set("Permissions-Policy",
			"accelerometer=(), camera=(), geolocation=(), gyroscope=(), "+
				"magnetometer=(), microphone=(), payment=(), usb=()")
		// API JSON (tokens, balances, chapter bodies) must never
		// sit in a browser or shared-proxy cache. Handlers with a
		// deliberate cache policy (public hero/catalogue is not
		// one today; uploads live outside /api/v1) override this
		// by setting Cache-Control themselves after this runs.
		if strings.HasPrefix(r.URL.Path, "/api/v1/") {
			h.Set("Cache-Control", "no-store")
		}
		// HSTS only when this request really arrived over HTTPS:
		// direct TLS, or a trusted proxy asserting
		// X-Forwarded-Proto: https (Caddy / Cloudflare Tunnel
		// terminate TLS and talk plain http to us). Sending it
		// over plain http is ignored by browsers but pins
		// localhost/LAN dev hosts if a dev ever proxies https to
		// them, so loopback hosts are skipped too. No
		// includeSubDomains/preload yet: that is a one-way door
		// for every subdomain and belongs to the deploy decision,
		// not a middleware default.
		if requestIsHTTPS(r) && !isLoopbackRequestHost(r.Host) {
			h.Set("Strict-Transport-Security", "max-age=31536000")
		}
		next.ServeHTTP(w, r)
	})
}

// peerAddr parses the direct TCP peer (never a forwarded header).
func peerAddr(r *http.Request) (netip.Addr, bool) {
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		host = r.RemoteAddr
	}
	addr, err := netip.ParseAddr(host)
	if err != nil {
		return netip.Addr{}, false
	}
	return addr.Unmap(), true
}

// requestIsHTTPS: direct TLS, or X-Forwarded-Proto from a trusted
// proxy peer only. An untrusted client asserting "https" must not
// be able to make us emit HSTS (or, later, secure-cookie flags)
// for a cleartext request. With several proto values the LAST one
// is the hop our trusted proxy appended; earlier ones are
// client-supplied.
func requestIsHTTPS(r *http.Request) bool {
	if r.TLS != nil {
		return true
	}
	peer, ok := peerAddr(r)
	if !ok || !isTrustedProxy(peer, trustedProxies()) {
		return false
	}
	proto := r.Header.Get("X-Forwarded-Proto")
	if i := strings.LastIndex(proto, ","); i >= 0 {
		proto = proto[i+1:]
	}
	return strings.EqualFold(strings.TrimSpace(proto), "https")
}

func isLoopbackRequestHost(hostPort string) bool {
	host, _, err := net.SplitHostPort(hostPort)
	if err != nil {
		host = hostPort
	}
	host = strings.Trim(host, "[]")
	if strings.EqualFold(host, "localhost") ||
		strings.HasSuffix(strings.ToLower(host), ".localhost") {
		return true
	}
	addr, err := netip.ParseAddr(host)
	return err == nil && addr.Unmap().IsLoopback()
}

// cors is a strict allowlist: only exact origins from CORS_ALLOWED_ORIGINS
// get CORS headers. No wildcard, no reflection of arbitrary origins.
// One derived exception (Rizieq, 2026-12-19): the studio subdomain
// of an allowed origin (studio.<allowed host>, same scheme+port)
// is allowed too, so studio.dunianaskah.my.id works without a
// second env entry; listing it explicitly also works.
func (s *server) cors(next http.Handler) http.Handler {
	allowed := s.allowedOrigins()
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		origin := r.Header.Get("Origin")
		if origin != "" {
			// Vary even for a refused origin: without it a shared
			// cache could replay this response (with or without
			// the CORS grant) to a different origin.
			h := w.Header()
			h.Add("Vary", "Origin")
			h.Add("Vary", "Access-Control-Request-Method")
			h.Add("Vary", "Access-Control-Request-Headers")
			if allowed[origin] {
				h.Set("Access-Control-Allow-Origin", origin)
				h.Set("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS")
				// X-Device-Fingerprint / X-Adblock-Suspected are the
				// anti-abuse signal headers lib/deviceSignals.ts sends
				// on every authFetch; without them here the browser
				// preflight fails and every authenticated page (e.g.
				// Marketplace) dies as "cannot reach the API" while
				// public pages keep working.
				h.Set("Access-Control-Allow-Headers", "Authorization, Content-Type, X-CSRF-Token, X-Device-Fingerprint, X-Device-Id, X-Adblock-Suspected, X-DevTools-Suspected")
				// Export downloads read the filename from here; without
				// exposing it the browser hides it cross-origin.
				h.Set("Access-Control-Expose-Headers", "Content-Disposition")
				h.Set("Access-Control-Max-Age", "600")
				// SSO session cookies ride on credentialed
				// fetches from the root and studio origins.
				// The grant is exact-origin only (never a
				// wildcard), so no other site can read
				// credentialed responses.
				h.Set("Access-Control-Allow-Credentials", "true")
			}
		}
		// Preflight (and bare OPTIONS, the long-standing contract
		// clients/tests rely on) answered here: allowed origins
		// got the grant above, others get a bare 204 with no
		// grant so the browser blocks them.
		if r.Method == http.MethodOptions {
			w.WriteHeader(http.StatusNoContent)
			return
		}
		next.ServeHTTP(w, r)
	})
}

// --- In-memory rate limiting (Fase 1) -----------------------------------
//
// Fixed-window counters in process memory. This is acceptable for a
// single Fase 1 instance and is documented as such in backend/README.md:
// with multiple replicas the effective limit multiplies per replica, and
// counters reset on restart. Move to Redis (already in docker-compose)
// before scaling out. Keys use the client IP: the TCP peer, unless the
// peer is a configured trusted proxy (TRUSTED_PROXY), in which case
// X-Forwarded-For is honoured. Without TRUSTED_PROXY, XFF is ignored
// entirely — a client could otherwise spoof it to dodge every limit.

type rateLimiter struct {
	mu        sync.Mutex
	buckets   map[string]*bucket
	lastSweep time.Time
}

type bucket struct {
	count int
	reset time.Time
}

func newRateLimiter() *rateLimiter {
	return &rateLimiter{buckets: map[string]*bucket{}}
}

// maxRateBuckets bounds limiter memory. Keys are attacker-chosen
// (source IPs, hashed emails), so an unbounded map is a memory
// DoS: a botnet spraying unique keys grows it until OOM. At the
// cap, expired buckets are swept; if it is still full, NEW keys
// are refused (429) rather than evicting live buckets — eviction
// would hand a stuffer a fresh budget, while refusal only affects
// newcomers during an active flood. Existing keys keep counting.
const maxRateBuckets = 100000

// sweepLocked drops expired buckets, at most once per interval
// unless forced (cap reached). Sweeping on every request once the
// map is large would make the limiter itself the DoS (full-map
// scan per request under the mutex).
func (l *rateLimiter) sweepLocked(now time.Time, force bool) {
	if len(l.buckets) <= 10000 && !force {
		return
	}
	if !force && now.Sub(l.lastSweep) < 10*time.Second {
		return
	}
	l.lastSweep = now
	for k, b := range l.buckets {
		if now.After(b.reset) {
			delete(l.buckets, k)
		}
	}
}

// claimLocked returns the live bucket for key, creating it if the
// cap allows. ok=false means the map is full of live buckets and
// this new key must be refused.
func (l *rateLimiter) claimLocked(key string, now time.Time, window time.Duration) (b *bucket, ok bool) {
	b = l.buckets[key]
	if b != nil && !now.After(b.reset) {
		return b, true
	}
	if b == nil && len(l.buckets) >= maxRateBuckets {
		l.sweepLocked(now, true)
		if len(l.buckets) >= maxRateBuckets {
			return nil, false
		}
	}
	b = &bucket{reset: now.Add(window)}
	l.buckets[key] = b
	return b, true
}

// allow reports whether one more request fits in the window, and how long
// to wait when it does not.
func (l *rateLimiter) allow(key string, limit int, window time.Duration) (bool, time.Duration) {
	now := time.Now()
	l.mu.Lock()
	defer l.mu.Unlock()
	l.sweepLocked(now, false)
	b, ok := l.claimLocked(key, now, window)
	if !ok {
		return false, time.Minute
	}
	if b.count >= limit {
		return false, time.Until(b.reset)
	}
	b.count++
	return true, 0
}

type keyFunc func(r *http.Request) string

// trustedProxies parses TRUSTED_PROXY once: a comma-separated list
// of proxy IPs or CIDRs (e.g. "127.0.0.1,172.16.0.0/12"). Empty/
// unset (the default) trusts nobody. config.Load validates the
// same value strictly at startup (wildcard/broad ranges refused
// outside dev, typos fatal); if parsing still fails here the
// process was started without config.Load, so trust nobody and
// say so loudly instead of silently sharing one bucket.
var trustedProxies = sync.OnceValue(func() []netip.Prefix {
	prefixes, err := config.ParseTrustedProxies(os.Getenv("TRUSTED_PROXY"))
	if err != nil {
		log.Printf("akspen-rusa: %v — trusting no proxy (X-Forwarded-For ignored)", err)
		return nil
	}
	return prefixes
})

// parseTrustedProxies is the strict config parser without the
// error (nil on failure = trust nobody). config.Load is where a
// bad value is fatal; this shape exists for tests/callers that
// only need the resulting list.
func parseTrustedProxies(raw string) []netip.Prefix {
	prefixes, err := config.ParseTrustedProxies(raw)
	if err != nil {
		return nil
	}
	return prefixes
}

func isTrustedProxy(addr netip.Addr, trusted []netip.Prefix) bool {
	addr = addr.Unmap()
	for _, prefix := range trusted {
		if prefix.Contains(addr) {
			return true
		}
	}
	return false
}

// clientIP resolves the rate-limit IP. X-Forwarded-For is consulted
// ONLY when the direct peer is a trusted proxy; then the chain is
// walked right-to-left past trusted hops and the first untrusted
// address is the client (spoofed entries left of the real client
// are ignored).
func clientIP(r *http.Request, trusted []netip.Prefix) string {
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		host = r.RemoteAddr
	}
	peer, err := netip.ParseAddr(host)
	if err != nil {
		return host
	}
	// Normalise ::ffff:127.0.0.1 -> 127.0.0.1: a dual-stack
	// listener (or cloudflared dialling "localhost") otherwise
	// presents an IPv4-mapped peer that an IPv4 TRUSTED_PROXY
	// entry never matches, silently collapsing every visitor
	// into the proxy bucket. Zones (fe80::1%eth0) are dropped
	// for the same reason: they are link-local plumbing, not
	// identity.
	peer = peer.Unmap().WithZone("")
	if len(trusted) == 0 || !isTrustedProxy(peer, trusted) {
		return peer.String()
	}
	xff := r.Header.Get("X-Forwarded-For")
	if xff == "" {
		return peer.String()
	}
	parts := strings.Split(xff, ",")
	for i := len(parts) - 1; i >= 0; i-- {
		addr, err := netip.ParseAddr(strings.TrimSpace(parts[i]))
		if err != nil {
			// A malformed hop means the chain cannot be trusted
			// past this point; key on the peer instead of
			// guessing which entries are real.
			return peer.String()
		}
		addr = addr.Unmap().WithZone("")
		if !isTrustedProxy(addr, trusted) {
			return addr.String()
		}
		if i == 0 {
			return addr.String()
		}
	}
	return peer.String()
}

func ipKey(r *http.Request) string {
	return clientIP(r, trustedProxies())
}

func userKey(r *http.Request) string {
	if u, ok := userFromContext(r.Context()); ok {
		return "u:" + u.ID
	}
	return "ip:" + ipKey(r)
}

func userIPKey(r *http.Request) string {
	return userKey(r) + "|" + ipKey(r)
}

func (s *server) rateLimit(name string, limit int, window time.Duration, key keyFunc) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if s.cfg.RateLimitDisabled {
				next.ServeHTTP(w, r)
				return
			}
			ok, retry := s.limiter.allow(name+":"+key(r), limit, window)
			if !ok {
				secs := int(retry.Seconds()) + 1
				w.Header().Set("Retry-After", strconv.Itoa(secs))
				writeError(w, http.StatusTooManyRequests, "rate_limited")
				return
			}
			next.ServeHTTP(w, r)
		})
	}
}

// rateLimitAdmin bounds staff-console traffic per staff account.
// Reads get a generous bucket (600/min, like studio): jumping
// between console sections fires several GETs per section plus
// the badge poll, and the old shared 120/min 429'd legitimate
// staff mid-audit. Mutations keep the tighter 120/min ceiling.
// Staff-only routes either way — public buckets are untouched.
func (s *server) rateLimitAdmin() func(http.Handler) http.Handler {
	read := s.rateLimit("admin-read", 600, time.Minute, userKey)
	write := s.rateLimit("admin", 120, time.Minute, userKey)
	return func(next http.Handler) http.Handler {
		readHandler := read(next)
		writeHandler := write(next)
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if r.Method == http.MethodGet || r.Method == http.MethodHead {
				readHandler.ServeHTTP(w, r)
				return
			}
			writeHandler.ServeHTTP(w, r)
		})
	}
}

// blocked reports whether key is already at limit in its current
// window, without consuming a slot. Paired with record for
// failure-only limiting (login): successes never consume, so a
// busy legitimate session (or an audit cycling through accounts)
// cannot lock itself out, while credential stuffing still hits
// the ceiling on failures alone.
func (l *rateLimiter) blocked(key string, limit int) (bool, time.Duration) {
	now := time.Now()
	l.mu.Lock()
	defer l.mu.Unlock()
	b := l.buckets[key]
	if b == nil || now.After(b.reset) || b.count < limit {
		return false, 0
	}
	return true, time.Until(b.reset)
}

// record consumes one slot in key's window (starting it if needed).
// At the bucket cap a brand-new key is dropped (see
// maxRateBuckets): the failure simply is not counted, which is
// the safe direction for memory; the IP bucket, claimed earlier
// in the chain, still bounds the flood.
func (l *rateLimiter) record(key string, window time.Duration) {
	now := time.Now()
	l.mu.Lock()
	defer l.mu.Unlock()
	l.sweepLocked(now, false)
	if b, ok := l.claimLocked(key, now, window); ok {
		b.count++
	}
}

type statusRecorder struct {
	http.ResponseWriter
	status int
}

func (r *statusRecorder) WriteHeader(status int) {
	r.status = status
	r.ResponseWriter.WriteHeader(status)
}

// Unwrap lets http.ResponseController reach the real connection
// (per-request read/write deadlines for audio transfers).
func (r *statusRecorder) Unwrap() http.ResponseWriter { return r.ResponseWriter }

func (r *statusRecorder) Write(b []byte) (int, error) {
	if r.status == 0 {
		r.status = http.StatusOK
	}
	return r.ResponseWriter.Write(b)
}

// rateLimitFailures is rateLimit for credential endpoints: only
// 401 responses consume the budget. A client already at the
// failure ceiling gets 429 even with the right password (that is
// the stuffing lockout), but successful logins are free, so
// normal use and multi-account auditing never trip it.
func (s *server) rateLimitFailures(name string, limit int, window time.Duration, key keyFunc) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if s.cfg.RateLimitDisabled {
				next.ServeHTTP(w, r)
				return
			}
			k := name + ":" + key(r)
			if blocked, retry := s.limiter.blocked(k, limit); blocked {
				secs := int(retry.Seconds()) + 1
				w.Header().Set("Retry-After", strconv.Itoa(secs))
				writeError(w, http.StatusTooManyRequests, "rate_limited")
				return
			}
			rec := &statusRecorder{ResponseWriter: w}
			next.ServeHTTP(rec, r)
			if rec.status == http.StatusUnauthorized {
				s.limiter.record(k, window)
			}
		})
	}
}

// --- Per-account (email) rate limiting ----------------------------------
//
// Per-IP limits alone do not stop credential stuffing against ONE
// account from many IPs, nor email-bombing one victim through
// forgot-password (each request also invalidates the victim's
// previous reset link). These middlewares peek at the JSON body's
// "email" field — bounded read, body restored byte-for-byte — and
// key on its SHA-256 (raw emails never sit in the limiter map).
// An unparseable body skips the email bucket: the handler answers
// 400 and the per-IP bucket in front still bounds the flood.

func peekBodyEmail(r *http.Request) (string, bool) {
	if r.Body == nil {
		return "", false
	}
	raw, err := io.ReadAll(io.LimitReader(r.Body, 8192+1))
	if err != nil {
		return "", false
	}
	// Restore exactly what was read plus whatever remains, so the
	// handler's strict decoder sees the original body (including
	// an over-long one it will reject itself).
	r.Body = io.NopCloser(io.MultiReader(bytes.NewReader(raw), r.Body))
	if len(raw) > 8192 {
		return "", false
	}
	var body struct {
		Email string `json:"email"`
	}
	if err := json.Unmarshal(raw, &body); err != nil {
		return "", false
	}
	email := strings.ToLower(strings.TrimSpace(body.Email))
	if email == "" || len(email) > 254 {
		return "", false
	}
	sum := sha256.Sum256([]byte(email))
	return hex.EncodeToString(sum[:]), true
}

// rateLimitEmail counts every request for one email address
// (forgot-password / register mail-bombing and token-invalidation
// defence). withIP additionally scopes the bucket to the source
// IP, so one attacker cannot lock a victim out from everywhere.
func (s *server) rateLimitEmail(name string, limit int, window time.Duration, withIP bool) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if s.cfg.RateLimitDisabled {
				next.ServeHTTP(w, r)
				return
			}
			if emailKey, ok := peekBodyEmail(r); ok {
				k := name + ":" + emailKey
				if withIP {
					k += "|" + ipKey(r)
				}
				if allowed, retry := s.limiter.allow(k, limit, window); !allowed {
					w.Header().Set("Retry-After", strconv.Itoa(int(retry.Seconds())+1))
					writeError(w, http.StatusTooManyRequests, "rate_limited")
					return
				}
			}
			next.ServeHTTP(w, r)
		})
	}
}

// rateLimitEmailFailures is rateLimitEmail for login: only 401s
// consume the budget, so the legitimate owner signing in fine
// never locks themselves out, while guessing against their
// account hits the ceiling. withIP=false is the distributed-
// stuffing cap for the account as a whole; keep it generous
// enough that sustaining a victim lockout costs an attacker
// continuous effort (and the fixed window resets on its own).
func (s *server) rateLimitEmailFailures(name string, limit int, window time.Duration, withIP bool) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if s.cfg.RateLimitDisabled {
				next.ServeHTTP(w, r)
				return
			}
			emailKey, ok := peekBodyEmail(r)
			if !ok {
				next.ServeHTTP(w, r)
				return
			}
			k := name + ":" + emailKey
			if withIP {
				k += "|" + ipKey(r)
			}
			if blocked, retry := s.limiter.blocked(k, limit); blocked {
				w.Header().Set("Retry-After", strconv.Itoa(int(retry.Seconds())+1))
				writeError(w, http.StatusTooManyRequests, "rate_limited")
				return
			}
			rec := &statusRecorder{ResponseWriter: w}
			next.ServeHTTP(rec, r)
			if rec.status == http.StatusUnauthorized {
				s.limiter.record(k, window)
			}
		})
	}
}

// --- Global body-size backstop ------------------------------------------
//
// Every handler caps its own body (decodeStrict / MaxBytesReader),
// but that is per-handler discipline: one handler that forgets
// (notification preferences decoded JSON with no cap at all) is an
// unbounded-read DoS. This middleware is the floor: 1MiB for JSON
// (the largest strict-decoded body in the API is 512KiB), more
// only for the known multipart upload paths, each still capped
// tighter by its handler. Oversize Content-Length is refused
// before auth or handler work; chunked bodies are cut by
// MaxBytesReader while reading.

func bodyLimitForPath(method, path string) int64 {
	if method == http.MethodPost {
		switch {
		case strings.HasSuffix(path, "/deliveries"):
			return 51 << 20 // audio delivery, handler cap 50MiB
		case strings.HasSuffix(path, "/voice-sample"):
			return 21 << 20 // voice sample, handler cap 20MiB
		case strings.HasSuffix(path, "/cover-upload"),
			strings.HasSuffix(path, "/banner-upload"),
			strings.HasSuffix(path, "/akspen-materials/image-upload"),
			strings.HasSuffix(path, "/portfolio/image"),
			strings.HasSuffix(path, "/posts/image"),
			strings.HasSuffix(path, "/cover"),
			strings.HasSuffix(path, "/avatar"),
			strings.HasSuffix(path, "/banner"):
			return 6 << 20 // cover/avatar, handler cap 5MiB
		}
	}
	return 1 << 20
}

func (s *server) bodyLimit(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		limit := bodyLimitForPath(r.Method, r.URL.Path)
		if r.ContentLength > limit {
			writeError(w, http.StatusRequestEntityTooLarge, "body_too_large")
			return
		}
		if r.Body != nil {
			r.Body = http.MaxBytesReader(w, r.Body, limit)
		}
		next.ServeHTTP(w, r)
	})
}

// --- Staff audit backstop ------------------------------------------------
//
// Almost every staff mutation writes its admin_audit_log row in
// the same transaction as the change (admin.go). Two did not:
// studio-dispute resolution and the retainer batch, both of which
// move escrowed coins, in files whose handlers have no audit
// call. This middleware records those actions after a successful
// response. It is a backstop, not a replacement for in-transaction
// auditing: a handler that moves coins and then 500s, or an audit
// insert that fails after the response, leaves a gap — moving
// the audit call into those handlers' transactions is the proper
// fix and is noted for their owners. Details carry only method,
// path, and status; never request bodies (secrets live there).

func (s *server) auditStaff(action, targetType string) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			u, _ := userFromContext(r.Context())
			rec := &statusRecorder{ResponseWriter: w}
			next.ServeHTTP(rec, r)
			if u.ID == "" || rec.status < 200 || rec.status >= 300 {
				return
			}
			// Best-effort with a fresh short context: the request
			// context may already be cancelled by the timeout
			// middleware, and the action has committed either way.
			ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
			defer cancel()
			targetID := chi.URLParam(r, "id")
			if targetID == "" {
				if i := strings.LastIndex(r.URL.Path, "/"); i >= 0 {
					// /admin/studio-disputes/{refType}/{id}/resolve:
					// the id is the segment before the verb.
					parts := strings.Split(strings.Trim(r.URL.Path, "/"), "/")
					if len(parts) >= 2 {
						targetID = parts[len(parts)-2]
					}
				}
			}
			if err := auditAdmin(ctx, s.pool, u.ID, action, targetType, targetID,
				map[string]any{"method": r.Method, "path": r.URL.Path, "status": rec.status}); err != nil {
				log.Printf("akspen-rusa: staff audit backstop %s failed: %v", action, err)
			}
		})
	}
}
