package app

// Dynamic people management (Maulana 2026-12-15):
//   - super_admin adds/removes admins and sets granular per-admin
//     permissions (admin_permissions; enforced per request in
//     requireAuth + userCan). Owner-only actions are never grantable.
//   - admin+super_admin add/delete users, ban (suspend), adjust
//     coins (existing handler, now employee-allowed for non-staff
//     targets), and confirm withdrawal requests.
//   - Creator payout (earned bucket, hold, approve/paid) lives in
//     payout.go (migration 000054).

import (
	"context"
	"errors"
	"net/http"
	"sort"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"golang.org/x/crypto/bcrypt"

	"novelovia/backend/internal/coins"
)

// permissionLabels: bilingual console labels for every action key.
var permissionLabels = map[adminAction][2]string{
	actionAdminOverview:          {"Ringkasan konsol", "Console overview"},
	actionReportsRead:            {"Lihat laporan", "View reports"},
	actionReportsResolve:         {"Selesaikan laporan", "Resolve reports"},
	actionDisputesResolve:        {"Selesaikan sengketa", "Resolve disputes"},
	actionHoldsRelease:           {"Lepas dana sengketa", "Release dispute holds"},
	actionFlagsResolve:           {"Tinjau tanda pelanggaran Koin", "Review coin flags"},
	actionHeroManage:             {"Kelola banner utama", "Manage hero"},
	actionAuditLogRead:           {"Lihat log audit", "View audit log"},
	actionCoinPackagesRead:       {"Lihat paket Koin", "View coin packages"},
	actionPlatformSettingsRead:   {"Lihat tarif Koin", "View coin rates"},
	actionUsersList:              {"Lihat daftar pengguna", "View user list"},
	actionUsersManage:            {"Tambah/hapus pengguna", "Add/delete users"},
	actionCoinAdjust:             {"Ubah saldo Koin pengguna", "Adjust user coins"},
	actionSuspendUser:            {"Tangguhkan pengguna", "Ban/suspend users"},
	actionTaxonomyManage:         {"Kelola kategori Novel", "Manage novel categories"},
	actionContentModeration:      {"Moderasi konten", "Content moderation"},
	actionMaterialsWrite:         {"Tulis materi (Studio Materi)", "Write materials (Materials Studio)"},
	actionPayoutsManage:          {"Konfirmasi Penarikan", "Confirm withdrawals"},
	actionChatManage:             {"Kelola chat dukungan", "Manage support chat"},
	actionRoleChange:             {"Ubah peran pengguna", "Change user roles"},
	actionPartnerChange:          {"Ubah status partner", "Change partner status"},
	actionRetainersBatch:         {"Proses retainer", "Process retainers"},
	actionAdminsManage:           {"Kelola admin & izin", "Manage admins & permissions"},
	actionCoinPackagesManage:     {"Ubah harga paket Koin", "Change coin package prices"},
	actionPlatformSettingsManage: {"Ubah tarif Koin", "Change coin rates"},
	actionPaymentConfigManage:    {"Konfigurasi gerbang pembayaran", "Payment gateway config"},
	actionIntegrationsManage:     {"Konfigurasi SMTP/WhatsApp", "SMTP/WhatsApp config"},
	actionFinanceRead:            {"Lihat keuangan", "View finance"},
	actionOrdersRead:             {"Lihat pesanan & buku besar", "View orders & ledger"},
}

func availablePermissionsView() []map[string]any {
	out := []map[string]any{}
	for _, a := range allAdminActionsList {
		labels := permissionLabels[a]
		out = append(out, map[string]any{
			"key": string(a), "label_id": labels[0], "label_en": labels[1],
			"grantable": grantableToEmployee(a),
			"default":   defaultEmployeeActions[a],
		})
	}
	return out
}

// validateGrantSet checks a requested custom permission set: every
// key known and grantable to an employee. Returns deduped sorted.
func validateGrantSet(raw []string) ([]string, bool) {
	seen := map[string]bool{}
	out := []string{}
	for _, p := range raw {
		p = strings.TrimSpace(p)
		if p == "" || seen[p] {
			continue
		}
		if !grantableToEmployee(adminAction(p)) {
			return nil, false
		}
		seen[p] = true
		out = append(out, p)
	}
	sort.Strings(out)
	return out, true
}

// setAdminPermissionsTx replaces an admin's grant set inside tx.
// reset=true clears rows (back to default set); otherwise the
// sentinel row marks a custom set even when empty.
func setAdminPermissionsTx(ctx context.Context, tx pgx.Tx, actorID, userID string, perms []string, reset bool) error {
	if _, err := tx.Exec(ctx, `DELETE FROM admin_permissions WHERE user_id = $1`, userID); err != nil {
		return err
	}
	if reset {
		return nil
	}
	if _, err := tx.Exec(ctx,
		`INSERT INTO admin_permissions (user_id, permission, granted_by)
		 VALUES ($1, $2, $3)`, userID, customPermissionSentinel, actorID); err != nil {
		return err
	}
	for _, p := range perms {
		if _, err := tx.Exec(ctx,
			`INSERT INTO admin_permissions (user_id, permission, granted_by)
			 VALUES ($1, $2, $3)`, userID, p, actorID); err != nil {
			return err
		}
	}
	return nil
}

type adminAccount struct {
	ID                string    `json:"id"`
	DisplayName       string    `json:"display_name"`
	Email             string    `json:"email"`
	Role              string    `json:"role"`
	CreatedAt         time.Time `json:"created_at"`
	Permissions       []string  `json:"permissions"`
	PermissionsCustom bool      `json:"permissions_custom"`
}

// listAdmins: GET /admin/admins (super_admin only).
func (s *server) listAdmins(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if !requireStaffAction(w, u, actionAdminsManage) {
		return
	}
	rows, err := s.pool.Query(r.Context(),
		`SELECT id::text, display_name, email::text, role, created_at
		   FROM users
		  WHERE role IN ('admin', 'super_admin') AND deleted_at IS NULL
		    AND id <> $1
		  ORDER BY CASE role WHEN 'super_admin' THEN 0 ELSE 1 END,
		           created_at ASC`, coins.PlatformUserID)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer rows.Close()
	admins := []adminAccount{}
	for rows.Next() {
		var a adminAccount
		if err := rows.Scan(&a.ID, &a.DisplayName, &a.Email, &a.Role, &a.CreatedAt); err != nil {
			s.serverError(w, err)
			return
		}
		a.Permissions = []string{}
		admins = append(admins, a)
	}
	if err := rows.Err(); err != nil {
		s.serverError(w, err)
		return
	}
	for i := range admins {
		if admins[i].Role == "super_admin" {
			for _, a := range allAdminActionsList {
				admins[i].Permissions = append(admins[i].Permissions, string(a))
			}
			continue
		}
		perms, err := s.loadAdminPermissions(r.Context(), admins[i].ID)
		if err != nil {
			s.serverError(w, err)
			return
		}
		if perms == nil {
			for _, a := range allAdminActionsList {
				if defaultEmployeeActions[a] {
					admins[i].Permissions = append(admins[i].Permissions, string(a))
				}
			}
		} else {
			admins[i].Permissions = perms
			admins[i].PermissionsCustom = true
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"admins":                admins,
		"available_permissions": availablePermissionsView(),
	})
}

type createAccountBody struct {
	Email       string   `json:"email"`
	Password    string   `json:"password"`
	DisplayName string   `json:"display_name"`
	Role        string   `json:"role"`
	Permissions []string `json:"permissions"`
}

func validNewAccount(body createAccountBody) (email, name string, ok bool) {
	email = strings.ToLower(strings.TrimSpace(body.Email))
	name = strings.TrimSpace(body.DisplayName)
	ok = emailRe.MatchString(email) && len(email) <= 254 &&
		utf8.RuneCountInString(name) >= 1 && utf8.RuneCountInString(name) <= 80 &&
		len(body.Password) >= 8 && len(body.Password) <= 72 &&
		// Staff/created accounts get the register guessability
		// bar too: an admin account with "admin123" is the
		// whole platform.
		!weakPassword(body.Password, email, name)
	return email, name, ok
}

// createAdmin: POST /admin/admins (super_admin only). Creates an
// employee admin account, optionally with a custom permission set.
// Never creates a super_admin.
func (s *server) createAdmin(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if !requireStaffAction(w, u, actionAdminsManage) {
		return
	}
	var body createAccountBody
	if !decodeStrict(w, r, &body, 8192, false) {
		return
	}
	email, name, ok := validNewAccount(body)
	if !ok {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}
	var perms []string
	custom := body.Permissions != nil
	if custom {
		var valid bool
		perms, valid = validateGrantSet(body.Permissions)
		if !valid {
			writeError(w, http.StatusBadRequest, "invalid_permission")
			return
		}
	}
	hash, err := bcrypt.GenerateFromPassword([]byte(body.Password), bcryptCost)
	if err != nil {
		s.serverError(w, err)
		return
	}
	ctx := r.Context()
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer func() { _ = tx.Rollback(ctx) }()
	var id string
	var createdAt time.Time
	err = tx.QueryRow(ctx,
		`INSERT INTO users (display_name, full_name, email, password_hash, role,
		                    preferred_language, email_verified_at)
		 VALUES ($1, $1, $2, $3, 'admin', 'id', now())
		 RETURNING id::text, created_at`, name, email, string(hash)).
		Scan(&id, &createdAt)
	if err != nil {
		var pgErr *pgconn.PgError
		if errors.As(err, &pgErr) && pgErr.Code == "23505" {
			writeError(w, http.StatusConflict, "email_taken")
			return
		}
		s.serverError(w, err)
		return
	}
	if custom {
		if err := setAdminPermissionsTx(ctx, tx, u.ID, id, perms, false); err != nil {
			s.serverError(w, err)
			return
		}
	}
	if err := auditAdminTx(ctx, tx, u.ID, "admin.create", "user", id,
		map[string]any{"email": email, "permissions_custom": custom,
			"permissions": perms}); err != nil {
		s.serverError(w, err)
		return
	}
	if err := tx.Commit(ctx); err != nil {
		s.serverError(w, err)
		return
	}
	if perms == nil {
		perms = []string{}
		for _, a := range allAdminActionsList {
			if defaultEmployeeActions[a] {
				perms = append(perms, string(a))
			}
		}
	}
	writeJSON(w, http.StatusCreated, map[string]any{"admin": adminAccount{
		ID: id, DisplayName: name, Email: email, Role: "admin",
		CreatedAt: createdAt, Permissions: perms, PermissionsCustom: custom,
	}})
}

type patchPermissionsBody struct {
	Permissions []string `json:"permissions"`
	Reset       bool     `json:"reset"`
}

// patchAdminPermissions: PATCH /admin/admins/{id}/permissions
// (super_admin only). Takes effect on the admin's next request.
func (s *server) patchAdminPermissions(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if !requireStaffAction(w, u, actionAdminsManage) {
		return
	}
	id := chi.URLParam(r, "id")
	if !uuidRe.MatchString(id) {
		writeError(w, http.StatusNotFound, "user_not_found")
		return
	}
	var body patchPermissionsBody
	if !decodeStrict(w, r, &body, 8192, false) {
		return
	}
	perms, valid := validateGrantSet(body.Permissions)
	if !valid {
		writeError(w, http.StatusBadRequest, "invalid_permission")
		return
	}
	ctx := r.Context()
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer func() { _ = tx.Rollback(ctx) }()
	var role string
	err = tx.QueryRow(ctx,
		`SELECT role FROM users WHERE id = $1 AND deleted_at IS NULL FOR UPDATE`,
		id).Scan(&role)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "user_not_found")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	if role != "admin" {
		writeError(w, http.StatusBadRequest, "not_an_admin")
		return
	}
	if err := setAdminPermissionsTx(ctx, tx, u.ID, id, perms, body.Reset); err != nil {
		s.serverError(w, err)
		return
	}
	if err := auditAdminTx(ctx, tx, u.ID, "admin.permissions_change",
		"user", id, map[string]any{
			"permissions": perms, "reset_to_default": body.Reset}); err != nil {
		s.serverError(w, err)
		return
	}
	if err := tx.Commit(ctx); err != nil {
		s.serverError(w, err)
		return
	}
	effective := perms
	if body.Reset {
		effective = []string{}
		for _, a := range allAdminActionsList {
			if defaultEmployeeActions[a] {
				effective = append(effective, string(a))
			}
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"id": id, "permissions": effective,
		"permissions_custom": !body.Reset,
	})
}

// deleteAdmin: DELETE /admin/admins/{id} (super_admin only) removes
// admin access: demote to reader, clear grants, revoke sessions.
// The account itself stays (delete the user separately if wanted).
func (s *server) deleteAdmin(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if !requireStaffAction(w, u, actionAdminsManage) {
		return
	}
	id := chi.URLParam(r, "id")
	if !uuidRe.MatchString(id) || strings.EqualFold(id, u.ID) {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}
	ctx := r.Context()
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer func() { _ = tx.Rollback(ctx) }()
	var role string
	err = tx.QueryRow(ctx,
		`SELECT role FROM users WHERE id = $1 AND deleted_at IS NULL FOR UPDATE`,
		id).Scan(&role)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "user_not_found")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	if role != "admin" {
		writeError(w, http.StatusBadRequest, "not_an_admin")
		return
	}
	if _, err := tx.Exec(ctx,
		`UPDATE users SET role = 'reader', account_type = 'reader', updated_at = now() WHERE id = $1`, id); err != nil {
		s.serverError(w, err)
		return
	}
	if _, err := tx.Exec(ctx,
		`DELETE FROM admin_permissions WHERE user_id = $1`, id); err != nil {
		s.serverError(w, err)
		return
	}
	if _, err := tx.Exec(ctx,
		`UPDATE refresh_tokens SET revoked_at = now()
		  WHERE user_id = $1 AND revoked_at IS NULL`, id); err != nil {
		s.serverError(w, err)
		return
	}
	if err := auditAdminTx(ctx, tx, u.ID, "admin.remove", "user", id,
		map[string]any{"from_role": "admin", "to_role": "reader"}); err != nil {
		s.serverError(w, err)
		return
	}
	if err := tx.Commit(ctx); err != nil {
		s.serverError(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// createAdminUser: POST /admin/users (admin + super_admin). Role is
// reader/author only — staff accounts go through /admin/admins.
func (s *server) createAdminUser(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if !requireStaffAction(w, u, actionUsersManage) {
		return
	}
	var body createAccountBody
	if !decodeStrict(w, r, &body, 8192, false) {
		return
	}
	email, name, ok := validNewAccount(body)
	role := strings.ToLower(strings.TrimSpace(body.Role))
	if role == "" {
		role = "reader"
	}
	if !ok || (role != "reader" && role != "author") {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}
	hash, err := bcrypt.GenerateFromPassword([]byte(body.Password), bcryptCost)
	if err != nil {
		s.serverError(w, err)
		return
	}
	ctx := r.Context()
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer func() { _ = tx.Rollback(ctx) }()
	usr, err := scanAdminUser(tx.QueryRow(ctx,
		`INSERT INTO users (display_name, full_name, account_type, email,
		                    password_hash, role,
		                    preferred_language, email_verified_at)
		 VALUES ($1, $1, $5, $2, $3, $4, 'id', now())
		 RETURNING id::text, display_name, full_name, account_type,
		           email::text, role, '{}'::text[], created_at`,
		name, email, string(hash), role, accountTypeForRole(role)))
	if err != nil {
		var pgErr *pgconn.PgError
		if errors.As(err, &pgErr) && pgErr.Code == "23505" {
			writeError(w, http.StatusConflict, "email_taken")
			return
		}
		s.serverError(w, err)
		return
	}
	if err := auditAdminTx(ctx, tx, u.ID, "user.create", "user", usr.ID,
		map[string]any{"email": email, "role": role}); err != nil {
		s.serverError(w, err)
		return
	}
	if err := tx.Commit(ctx); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"user": usr})
}

// deleteAdminUser: DELETE /admin/users/{id} (admin + super_admin).
// Soft delete: the row stays for ledger/audit integrity, login and
// sessions die immediately, the account vanishes from lists.
// Employees may not delete staff accounts; nobody deletes
// themselves or the platform user.
func (s *server) deleteAdminUser(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if !requireStaffAction(w, u, actionUsersManage) {
		return
	}
	id := chi.URLParam(r, "id")
	if !uuidRe.MatchString(id) || strings.EqualFold(id, coins.PlatformUserID) {
		writeError(w, http.StatusNotFound, "user_not_found")
		return
	}
	if strings.EqualFold(id, u.ID) {
		writeError(w, http.StatusBadRequest, "cannot_delete_self")
		return
	}
	ctx := r.Context()
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer func() { _ = tx.Rollback(ctx) }()
	var role, email string
	err = tx.QueryRow(ctx,
		`SELECT role, email::text FROM users
		  WHERE id = $1 AND deleted_at IS NULL FOR UPDATE`, id).
		Scan(&role, &email)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "user_not_found")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	if !employeeMayTargetAccount(u.Role, role) {
		writeError(w, http.StatusForbidden, "forbidden")
		return
	}
	if _, err := tx.Exec(ctx,
		`UPDATE users SET deleted_at = now(), suspended_at = now(),
		   suspend_reason = 'account deleted by staff', updated_at = now()
		  WHERE id = $1`, id); err != nil {
		s.serverError(w, err)
		return
	}
	if _, err := tx.Exec(ctx,
		`UPDATE refresh_tokens SET revoked_at = now()
		  WHERE user_id = $1 AND revoked_at IS NULL`, id); err != nil {
		s.serverError(w, err)
		return
	}
	if _, err := tx.Exec(ctx,
		`DELETE FROM admin_permissions WHERE user_id = $1`, id); err != nil {
		s.serverError(w, err)
		return
	}
	if err := auditAdminTx(ctx, tx, u.ID, "user.delete", "user", id,
		map[string]any{"email": email, "role": role}); err != nil {
		s.serverError(w, err)
		return
	}
	if err := tx.Commit(ctx); err != nil {
		s.serverError(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}
