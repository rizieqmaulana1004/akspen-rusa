package app

// AKSPEN RUSA access codes (000098): registration is invite-only.
// Every new account — password register and Google completion
// alike — must present a valid access code; the code is consumed
// inside the same transaction that creates the account, so a
// failed registration never burns a use and concurrent
// registrations can never overshoot max_uses (the code row is
// locked FOR UPDATE before the account insert).
//
// Admins manage codes at /admin/akspen-access-codes (permission
// manage_access_codes: Super User + Admin Utama by default, Admin
// biasa only when granted — same shape as can_write_materials).
// Existing accounts are untouched: login/Google login never ask
// for a code, only account creation does.

import (
	"context"
	"crypto/rand"
	"errors"
	"math/big"
	"net/http"
	"regexp"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"
)

// Registration access-code error codes. access_code_required is a
// missing field (400); the rest mean "this code does not open
// registration" (403). See registrationErrorStatus.
const (
	errAccessCodeRequired  = "access_code_required"
	errAccessCodeInvalid   = "access_code_invalid"
	errAccessCodeInactive  = "access_code_inactive"
	errAccessCodeExpired   = "access_code_expired"
	errAccessCodeExhausted = "access_code_exhausted"
)

// Codes are typed by humans from a group chat, so they are stored
// and compared upper-cased with surrounding space trimmed.
var akspenAccessCodeRe = regexp.MustCompile(`^[A-Z0-9][A-Z0-9_-]{3,63}$`)

func normalizeAccessCode(raw string) string {
	return strings.ToUpper(strings.TrimSpace(raw))
}

// Generated codes avoid look-alike characters (0/O, 1/I/L) so a
// code read off a screenshot still types correctly.
const akspenAccessCodeAlphabet = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"

func generateAccessCode() (string, error) {
	group := func() (string, error) {
		var b strings.Builder
		for i := 0; i < 5; i++ {
			n, err := rand.Int(rand.Reader,
				big.NewInt(int64(len(akspenAccessCodeAlphabet))))
			if err != nil {
				return "", err
			}
			b.WriteByte(akspenAccessCodeAlphabet[n.Int64()])
		}
		return b.String(), nil
	}
	a, err := group()
	if err != nil {
		return "", err
	}
	b, err := group()
	if err != nil {
		return "", err
	}
	return "AKSPEN-" + a + "-" + b, nil
}

// lockAccessCodeTx validates a presented code and locks its row
// until the registration transaction commits/rolls back. It does
// NOT consume a use yet: recordAccessCodeUseTx does that after
// the account row exists (the uses row references the user).
// Client failures return errCode; err is a server failure.
func lockAccessCodeTx(ctx context.Context, tx pgx.Tx,
	raw string) (codeID, errCode string, err error) {
	code := normalizeAccessCode(raw)
	if code == "" {
		return "", errAccessCodeRequired, nil
	}
	if !akspenAccessCodeRe.MatchString(code) {
		return "", errAccessCodeInvalid, nil
	}
	var maxUses *int
	var usedCount int
	var isActive, expired bool
	err = tx.QueryRow(ctx,
		`SELECT id::text, max_uses, used_count, is_active,
		        expires_at IS NOT NULL AND expires_at <= now()
		   FROM akspen_access_codes WHERE code = $1 FOR UPDATE`,
		code).Scan(&codeID, &maxUses, &usedCount, &isActive, &expired)
	if errors.Is(err, pgx.ErrNoRows) {
		return "", errAccessCodeInvalid, nil
	}
	if err != nil {
		return "", "", err
	}
	switch {
	case !isActive:
		return "", errAccessCodeInactive, nil
	case expired:
		return "", errAccessCodeExpired, nil
	case maxUses != nil && usedCount >= *maxUses:
		return "", errAccessCodeExhausted, nil
	}
	return codeID, "", nil
}

// recordAccessCodeUseTx consumes one use for the just-created
// account. The row lock from lockAccessCodeTx is still held, so
// used_count can never pass max_uses; the CHECK constraint is
// the backstop.
func recordAccessCodeUseTx(ctx context.Context, tx pgx.Tx,
	codeID, userID string) error {
	if _, err := tx.Exec(ctx,
		`UPDATE akspen_access_codes
		    SET used_count = used_count + 1, updated_at = now()
		  WHERE id = $1`, codeID); err != nil {
		return err
	}
	_, err := tx.Exec(ctx,
		`INSERT INTO akspen_access_code_uses (code_id, user_id)
		 VALUES ($1, $2)`, codeID, userID)
	return err
}

// --- Admin CRUD -------------------------------------------------------------

type akspenAccessCodeUse struct {
	UserID      string    `json:"user_id"`
	Username    *string   `json:"username"`
	Email       string    `json:"email"`
	DisplayName string    `json:"display_name"`
	UsedAt      time.Time `json:"used_at"`
}

type akspenAccessCode struct {
	ID             string                `json:"id"`
	Code           string                `json:"code"`
	Label          string                `json:"label"`
	MaxUses        *int                  `json:"max_uses"` // null = tanpa batas
	UsedCount      int                   `json:"used_count"`
	RemainingUses  *int                  `json:"remaining_uses"` // null = tanpa batas
	ExpiresAt      *time.Time            `json:"expires_at"`
	IsActive       bool                  `json:"is_active"`
	CreatedBy      *string               `json:"created_by"`
	CreatedByName  *string               `json:"created_by_username"`
	CreatedByEmail *string               `json:"created_by_email"`
	CreatedAt      time.Time             `json:"created_at"`
	UpdatedAt      time.Time             `json:"updated_at"`
	Uses           []akspenAccessCodeUse `json:"uses"`
}

const akspenAccessCodeCols = `c.id::text, c.code, c.label, c.max_uses,
	c.used_count, c.expires_at, c.is_active, c.created_by::text,
	creator.username::text, creator.email::text, c.created_at, c.updated_at`

const akspenAccessCodeFrom = `FROM akspen_access_codes c
	LEFT JOIN users creator ON creator.id = c.created_by`

func scanAkspenAccessCode(row pgx.Row) (akspenAccessCode, error) {
	var c akspenAccessCode
	err := row.Scan(&c.ID, &c.Code, &c.Label, &c.MaxUses, &c.UsedCount,
		&c.ExpiresAt, &c.IsActive, &c.CreatedBy, &c.CreatedByName,
		&c.CreatedByEmail, &c.CreatedAt, &c.UpdatedAt)
	if err == nil {
		if c.MaxUses != nil {
			remaining := *c.MaxUses - c.UsedCount
			if remaining < 0 {
				remaining = 0
			}
			c.RemainingUses = &remaining
		}
		c.Uses = []akspenAccessCodeUse{}
	}
	return c, err
}

// attachAccessCodeUses fills Uses (newest first, capped per code;
// used_count stays the true total) for a page of codes.
func (s *server) attachAccessCodeUses(ctx context.Context,
	codes []akspenAccessCode) error {
	if len(codes) == 0 {
		return nil
	}
	ids := make([]string, len(codes))
	byID := make(map[string]int, len(codes))
	for i, c := range codes {
		ids[i] = c.ID
		byID[c.ID] = i
	}
	rows, err := s.pool.Query(ctx,
		`SELECT code_id::text, user_id::text, username::text,
		        email::text, display_name, used_at
		   FROM (
		     SELECT u.code_id, u.user_id, usr.username, usr.email,
		            usr.display_name, u.used_at,
		            row_number() OVER (PARTITION BY u.code_id
		                               ORDER BY u.used_at DESC) AS rn
		       FROM akspen_access_code_uses u
		       JOIN users usr ON usr.id = u.user_id
		      WHERE u.code_id = ANY($1::uuid[])
		   ) ranked
		  WHERE rn <= 100
		  ORDER BY used_at DESC`, ids)
	if err != nil {
		return err
	}
	defer rows.Close()
	for rows.Next() {
		var codeID string
		var use akspenAccessCodeUse
		if err := rows.Scan(&codeID, &use.UserID, &use.Username,
			&use.Email, &use.DisplayName, &use.UsedAt); err != nil {
			return err
		}
		if i, ok := byID[codeID]; ok {
			codes[i].Uses = append(codes[i].Uses, use)
		}
	}
	return rows.Err()
}

// GET /admin/akspen-access-codes — newest first, with who used
// each code.
func (s *server) adminListAkspenAccessCodes(w http.ResponseWriter,
	r *http.Request) {
	u, _ := userFromContext(r.Context())
	if !requireStaffAction(w, u, actionAccessCodesManage) {
		return
	}
	rows, err := s.pool.Query(r.Context(),
		`SELECT `+akspenAccessCodeCols+` `+akspenAccessCodeFrom+`
		  ORDER BY c.created_at DESC, c.id DESC LIMIT 500`)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer rows.Close()
	codes := []akspenAccessCode{}
	for rows.Next() {
		c, err := scanAkspenAccessCode(rows)
		if err != nil {
			s.serverError(w, err)
			return
		}
		codes = append(codes, c)
	}
	if err := rows.Err(); err != nil {
		s.serverError(w, err)
		return
	}
	if err := s.attachAccessCodeUses(r.Context(), codes); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"codes": codes})
}

type akspenAccessCodeBody struct {
	Code      optional[string] `json:"code"`
	Label     optional[string] `json:"label"`
	MaxUses   optional[int]    `json:"max_uses"`
	ExpiresAt optional[string] `json:"expires_at"`
	IsActive  optional[bool]   `json:"is_active"`
}

// applyTo merges a create/patch body into c. Create starts from
// defaults (max_uses 1 = sekali pakai, active, no expiry);
// max_uses explicitly null means tanpa batas, expires_at null or
// "" clears the expiry. Returns an error code ("" = ok).
func (b *akspenAccessCodeBody) applyTo(c *akspenAccessCode) string {
	if b.Code.Set {
		if b.Code.Value == nil {
			return "invalid_access_code_format"
		}
		c.Code = normalizeAccessCode(*b.Code.Value)
	}
	if b.Label.Set {
		if b.Label.Value == nil {
			return "invalid_label"
		}
		c.Label = strings.TrimSpace(*b.Label.Value)
	}
	if b.MaxUses.Set {
		c.MaxUses = b.MaxUses.Value // nil = tanpa batas
	}
	if b.ExpiresAt.Set {
		if b.ExpiresAt.Value == nil ||
			strings.TrimSpace(*b.ExpiresAt.Value) == "" {
			c.ExpiresAt = nil
		} else {
			parsed, err := time.Parse(time.RFC3339,
				strings.TrimSpace(*b.ExpiresAt.Value))
			if err != nil {
				return "invalid_expires_at"
			}
			c.ExpiresAt = &parsed
		}
	}
	if b.IsActive.Set {
		if b.IsActive.Value == nil {
			return "invalid_body"
		}
		c.IsActive = *b.IsActive.Value
	}
	return ""
}

// validateAkspenAccessCode checks the merged row. checkExpiry is
// false on a PATCH that does not touch expires_at, so an already
// expired code can still be relabelled/deactivated without being
// forced to extend its expiry first.
func validateAkspenAccessCode(c *akspenAccessCode, checkExpiry bool) string {
	if !akspenAccessCodeRe.MatchString(c.Code) {
		return "invalid_access_code_format"
	}
	if utf8.RuneCountInString(c.Label) > 120 {
		return "invalid_label"
	}
	if c.MaxUses != nil &&
		(*c.MaxUses < 1 || *c.MaxUses > 100000 || *c.MaxUses < c.UsedCount) {
		return "invalid_max_uses"
	}
	if checkExpiry && c.ExpiresAt != nil &&
		!c.ExpiresAt.After(time.Now()) {
		return "invalid_expires_at"
	}
	return ""
}

// POST /admin/akspen-access-codes — code kosong dibuatkan acak
// (AKSPEN-XXXXX-XXXXX); max_uses kosong = 1 (sekali pakai),
// max_uses null = tanpa batas.
func (s *server) adminCreateAkspenAccessCode(w http.ResponseWriter,
	r *http.Request) {
	u, _ := userFromContext(r.Context())
	if !requireStaffAction(w, u, actionAccessCodesManage) {
		return
	}
	var body akspenAccessCodeBody
	if !decodeStrict(w, r, &body, 8192, true) {
		return
	}
	one := 1
	c := akspenAccessCode{MaxUses: &one, IsActive: true}
	if code := body.applyTo(&c); code != "" {
		writeError(w, http.StatusBadRequest, code)
		return
	}
	generated := c.Code == ""
	// A generated code that collides is retried with a fresh one;
	// a hand-picked duplicate is a 409 for the admin to fix.
	for attempt := 0; ; attempt++ {
		if generated {
			code, err := generateAccessCode()
			if err != nil {
				s.serverError(w, err)
				return
			}
			c.Code = code
		}
		if code := validateAkspenAccessCode(&c, true); code != "" {
			writeError(w, http.StatusBadRequest, code)
			return
		}
		ctx := r.Context()
		tx, err := s.pool.Begin(ctx)
		if err != nil {
			s.serverError(w, err)
			return
		}
		created, err := scanAkspenAccessCode(tx.QueryRow(ctx,
			`INSERT INTO akspen_access_codes
			   (code, label, max_uses, expires_at, is_active, created_by)
			 VALUES ($1, $2, $3, $4, $5, $6)
			 RETURNING id::text, code, label, max_uses, used_count,
			           expires_at, is_active, created_by::text,
			           NULL::text, NULL::text, created_at, updated_at`,
			c.Code, c.Label, c.MaxUses, c.ExpiresAt, c.IsActive, u.ID))
		if err == nil {
			err = auditAdminTx(ctx, tx, u.ID, "access_code.create",
				"akspen_access_code", created.ID,
				map[string]any{"code": created.Code, "label": created.Label,
					"max_uses": created.MaxUses, "is_active": created.IsActive})
		}
		if err == nil {
			err = tx.Commit(ctx)
		} else {
			_ = tx.Rollback(ctx)
		}
		if err == nil {
			created.CreatedByName = u.Username
			email := u.Email
			created.CreatedByEmail = &email
			writeJSON(w, http.StatusCreated,
				map[string]any{"code": created})
			return
		}
		if isUniqueViolation(err) {
			if generated && attempt < 4 {
				continue
			}
			writeError(w, http.StatusConflict, "access_code_taken")
			return
		}
		s.serverError(w, err)
		return
	}
}

// PATCH /admin/akspen-access-codes/{id} — label, batas pakai,
// kedaluwarsa, aktif/nonaktif (dan kode itu sendiri bila perlu
// dikoreksi). max_uses tidak boleh di bawah used_count.
func (s *server) adminPatchAkspenAccessCode(w http.ResponseWriter,
	r *http.Request) {
	u, _ := userFromContext(r.Context())
	if !requireStaffAction(w, u, actionAccessCodesManage) {
		return
	}
	id := chi.URLParam(r, "id")
	if !uuidRe.MatchString(id) {
		writeError(w, http.StatusNotFound, "access_code_not_found")
		return
	}
	var body akspenAccessCodeBody
	if !decodeStrict(w, r, &body, 8192, false) {
		return
	}
	ctx := r.Context()
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer func() { _ = tx.Rollback(ctx) }()
	c, err := scanAkspenAccessCode(tx.QueryRow(ctx,
		`SELECT `+akspenAccessCodeCols+` `+akspenAccessCodeFrom+`
		  WHERE c.id = $1 FOR UPDATE OF c`, id))
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "access_code_not_found")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	if code := body.applyTo(&c); code != "" {
		writeError(w, http.StatusBadRequest, code)
		return
	}
	if code := validateAkspenAccessCode(&c, body.ExpiresAt.Set); code != "" {
		writeError(w, http.StatusBadRequest, code)
		return
	}
	if _, err := tx.Exec(ctx,
		`UPDATE akspen_access_codes
		    SET code = $2, label = $3, max_uses = $4, expires_at = $5,
		        is_active = $6, updated_at = now()
		  WHERE id = $1`,
		id, c.Code, c.Label, c.MaxUses, c.ExpiresAt, c.IsActive); err != nil {
		if isUniqueViolation(err) {
			writeError(w, http.StatusConflict, "access_code_taken")
			return
		}
		s.serverError(w, err)
		return
	}
	if err := auditAdminTx(ctx, tx, u.ID, "access_code.update",
		"akspen_access_code", id,
		map[string]any{"code": c.Code, "label": c.Label,
			"max_uses": c.MaxUses, "is_active": c.IsActive}); err != nil {
		s.serverError(w, err)
		return
	}
	if err := tx.Commit(ctx); err != nil {
		s.serverError(w, err)
		return
	}
	// Re-read so remaining_uses/uses reflect the stored row.
	updated, err := scanAkspenAccessCode(s.pool.QueryRow(ctx,
		`SELECT `+akspenAccessCodeCols+` `+akspenAccessCodeFrom+`
		  WHERE c.id = $1`, id))
	if err != nil {
		s.serverError(w, err)
		return
	}
	codes := []akspenAccessCode{updated}
	if err := s.attachAccessCodeUses(ctx, codes); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"code": codes[0]})
}

// DELETE /admin/akspen-access-codes/{id} — menghapus kode beserta
// jejak pakainya. Untuk menutup kode tanpa menghapus riwayat,
// PATCH is_active=false.
func (s *server) adminDeleteAkspenAccessCode(w http.ResponseWriter,
	r *http.Request) {
	u, _ := userFromContext(r.Context())
	if !requireStaffAction(w, u, actionAccessCodesManage) {
		return
	}
	id := chi.URLParam(r, "id")
	if !uuidRe.MatchString(id) {
		writeError(w, http.StatusNotFound, "access_code_not_found")
		return
	}
	ctx := r.Context()
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer func() { _ = tx.Rollback(ctx) }()
	var code string
	err = tx.QueryRow(ctx,
		`DELETE FROM akspen_access_codes WHERE id = $1 RETURNING code`,
		id).Scan(&code)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "access_code_not_found")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	if err := auditAdminTx(ctx, tx, u.ID, "access_code.delete",
		"akspen_access_code", id,
		map[string]any{"code": code}); err != nil {
		s.serverError(w, err)
		return
	}
	if err := tx.Commit(ctx); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"deleted": true})
}
