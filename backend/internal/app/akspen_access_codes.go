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
// biasa only when granted). Sejak 000118 kode hanya tersimpan
// sebagai hash SHA-256 (pola token existing) + hint ekor untuk
// identifikasi admin; plaintext hanya tampil sekali di respons
// POST create, daftar/patch menampilkan bentuk termasker, dan
// audit log tidak pernah menulis plaintext. Baris plaintext lama
// (code_hash NULL) tetap bisa dipakai dan ter-upgrade ke hash
// saat pertama kali cocok/patch.
// Existing accounts are untouched: login/Google login never ask
// for a code, only account creation does.

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/hex"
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

// Codes are typed by humans from a group chat, so they are
// compared upper-cased with surrounding space trimmed (hash
// dihitung dari bentuk ternormalisasi ini).
// akspenAccessCodeRe = bentuk yang diterima saat registrasi
// (4-64, termasuk kode lama yang pendek supaya tidak rusak);
// kode BARU (create / patch ganti kode) wajib minimal 8 karakter
// (akspenAccessCodeNewRe) karena hash tanpa salt hanya sekuat
// entropi kodenya.
var akspenAccessCodeRe = regexp.MustCompile(`^[A-Z0-9][A-Z0-9_-]{3,63}$`)
var akspenAccessCodeNewRe = regexp.MustCompile(`^[A-Z0-9][A-Z0-9_-]{7,63}$`)

func normalizeAccessCode(raw string) string {
	return strings.ToUpper(strings.TrimSpace(raw))
}

// hashAccessCode: satu-satunya bentuk kode yang tersimpan
// (000118), domain-separated seperti signalHash. Lookup
// registrasi mencari hash ini, sama seperti refresh/reset token.
func hashAccessCode(normalized string) string {
	sum := sha256.Sum256([]byte("akspen-access-code:v1:" + normalized))
	return hex.EncodeToString(sum[:])
}

// accessCodeHint: ekor kode untuk identifikasi di daftar admin
// (4 karakter terakhir; 2 untuk kode pendek lama supaya tidak
// membocorkan separuh kode).
func accessCodeHint(normalized string) string {
	n := 4
	if len(normalized) < 12 {
		n = 2
	}
	if len(normalized) <= n {
		return normalized
	}
	return normalized[len(normalized)-n:]
}

// maskedAccessCode adalah satu-satunya bentuk kode di respons
// daftar/patch: plaintext tidak bisa ditampilkan lagi.
func maskedAccessCode(hint string) string {
	if hint == "" {
		return "••••"
	}
	return "••••" + hint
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
	var legacyCode, storedHash *string
	hash := hashAccessCode(code)
	err = tx.QueryRow(ctx,
		`SELECT id::text, max_uses, used_count, is_active,
		        expires_at IS NOT NULL AND expires_at <= now(),
		        code, code_hash
		   FROM akspen_access_codes
		  WHERE code_hash = $1
		     OR (code_hash IS NULL AND code = $2)
		  FOR UPDATE`,
		hash, code).Scan(&codeID, &maxUses, &usedCount, &isActive,
		&expired, &legacyCode, &storedHash)
	if errors.Is(err, pgx.ErrNoRows) {
		return "", errAccessCodeInvalid, nil
	}
	if err != nil {
		return "", "", err
	}
	if storedHash != nil {
		// Baris ter-hash: cocokkan ulang constant-time (lookup
		// DB sudah menyaring, ini sabuk pengaman).
		if subtle.ConstantTimeCompare([]byte(*storedHash),
			[]byte(hash)) != 1 {
			return "", errAccessCodeInvalid, nil
		}
	} else if legacyCode != nil {
		// Baris plaintext lama: cocok constant-time, lalu
		// upgrade ke hash di transaksi yang sama (rollback
		// registrasi ikut membatalkan upgrade, plaintext
		// bertahan sampai pemakaian sukses/patch berikutnya;
		// migrasi 000118 sudah meng-hash baris live).
		if subtle.ConstantTimeCompare(
			[]byte(normalizeAccessCode(*legacyCode)),
			[]byte(code)) != 1 {
			return "", errAccessCodeInvalid, nil
		}
		if _, err := tx.Exec(ctx,
			`UPDATE akspen_access_codes
			    SET code = NULL, code_hash = $2, code_hint = $3,
			        updated_at = now()
			  WHERE id = $1`,
			codeID, hash, accessCodeHint(code)); err != nil {
			return "", "", err
		}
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
	ID string `json:"id"`
	// Code: plaintext HANYA di respons POST create (sekali,
	// untuk dibagikan admin); daftar/patch berisi bentuk
	// termasker (maskedAccessCode) karena DB hanya menyimpan
	// hash. CodeHint = ekor kode untuk identifikasi.
	Code           string                `json:"code"`
	CodeHint       string                `json:"code_hint"`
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

	// Internal, tidak pernah diserialisasi: hash tersimpan,
	// plaintext baris lama (sebelum 000118, untuk upgrade saat
	// patch), dan penanda body patch mengganti kode.
	codeHash    string `json:"-"`
	legacyCode  string `json:"-"`
	codeChanged bool   `json:"-"`
}

const akspenAccessCodeCols = `c.id::text, c.code, c.code_hash,
	c.code_hint, c.label, c.max_uses,
	c.used_count, c.expires_at, c.is_active, c.created_by::text,
	creator.username::text, creator.email::text, c.created_at, c.updated_at`

const akspenAccessCodeFrom = `FROM akspen_access_codes c
	LEFT JOIN users creator ON creator.id = c.created_by`

func scanAkspenAccessCode(row pgx.Row) (akspenAccessCode, error) {
	var c akspenAccessCode
	var legacyCode, codeHash *string
	err := row.Scan(&c.ID, &legacyCode, &codeHash, &c.CodeHint,
		&c.Label, &c.MaxUses, &c.UsedCount,
		&c.ExpiresAt, &c.IsActive, &c.CreatedBy, &c.CreatedByName,
		&c.CreatedByEmail, &c.CreatedAt, &c.UpdatedAt)
	if err == nil {
		if codeHash != nil {
			c.codeHash = *codeHash
		}
		if legacyCode != nil {
			// Plaintext lama tidak pernah keluar API; hanya
			// dipakai internal untuk upgrade ke hash.
			c.legacyCode = normalizeAccessCode(*legacyCode)
			if c.CodeHint == "" {
				c.CodeHint = accessCodeHint(c.legacyCode)
			}
		}
		c.Code = maskedAccessCode(c.CodeHint)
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
		c.codeChanged = true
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
// forced to extend its expiry first. Format kode hanya dicek
// bila kode baru/diganti (create selalu, patch bila body.code
// dikirim) dengan aturan minimal 8 karakter; kode lama yang
// lebih pendek tetap bisa di-relabel/dinonaktifkan dan tetap
// bisa dipakai registrasi.
func validateAkspenAccessCode(c *akspenAccessCode, checkExpiry bool) string {
	if c.codeChanged && !akspenAccessCodeNewRe.MatchString(c.Code) {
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

// accessCodeTakenTx: kode yang sama sudah ada dalam bentuk hash
// maupun plaintext lama (unique index hanya menutup sesama hash,
// jadi baris legacy harus dicek eksplisit supaya tidak lahir
// dua baris untuk kode yang sama).
func accessCodeTakenTx(ctx context.Context, tx pgx.Tx,
	plain, excludeID string) (bool, error) {
	var taken bool
	err := tx.QueryRow(ctx,
		`SELECT EXISTS (SELECT 1 FROM akspen_access_codes
		  WHERE (code_hash = $1 OR code = $2)
		    AND ($3 = '' OR id::text <> $3))`,
		hashAccessCode(plain), plain, excludeID).Scan(&taken)
	return taken, err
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
	c.codeChanged = true // create selalu kode baru (min 8)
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
		if taken, err := accessCodeTakenTx(ctx, tx, c.Code, ""); err != nil {
			_ = tx.Rollback(ctx)
			s.serverError(w, err)
			return
		} else if taken {
			_ = tx.Rollback(ctx)
			if generated && attempt < 4 {
				continue
			}
			writeError(w, http.StatusConflict, "access_code_taken")
			return
		}
		// Hanya hash + hint yang tersimpan; plaintext c.Code
		// hidup di memori request ini saja.
		created, err := scanAkspenAccessCode(tx.QueryRow(ctx,
			`INSERT INTO akspen_access_codes
			   (code, code_hash, code_hint, label, max_uses,
			    expires_at, is_active, created_by)
			 VALUES (NULL, $1, $2, $3, $4, $5, $6, $7)
			 RETURNING id::text, code, code_hash, code_hint, label,
			           max_uses, used_count,
			           expires_at, is_active, created_by::text,
			           NULL::text, NULL::text, created_at, updated_at`,
			hashAccessCode(c.Code), accessCodeHint(c.Code),
			c.Label, c.MaxUses, c.ExpiresAt, c.IsActive, u.ID))
		if err == nil {
			err = auditAdminTx(ctx, tx, u.ID, "access_code.create",
				"akspen_access_code", created.ID,
				map[string]any{"code_hint": created.CodeHint,
					"label":    created.Label,
					"max_uses": created.MaxUses, "is_active": created.IsActive})
		}
		if err == nil {
			err = tx.Commit(ctx)
		} else {
			_ = tx.Rollback(ctx)
		}
		if err == nil {
			// Satu-satunya penampilan plaintext: respons
			// create ini, untuk disalin admin ke grup.
			created.Code = c.Code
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
	// Hash/hint efektif: kode baru bila diganti, upgrade dari
	// plaintext lama bila barisnya masih legacy, selain itu
	// hash tersimpan dipertahankan. Kolom code selalu NULL.
	codeHash, codeHint := c.codeHash, c.CodeHint
	switch {
	case c.codeChanged:
		codeHash = hashAccessCode(c.Code)
		codeHint = accessCodeHint(c.Code)
	case codeHash == "" && c.legacyCode != "":
		codeHash = hashAccessCode(c.legacyCode)
		codeHint = accessCodeHint(c.legacyCode)
	}
	if codeHash == "" {
		s.serverError(w, errors.New("access code row without hash or legacy code"))
		return
	}
	if c.codeChanged {
		taken, err := accessCodeTakenTx(ctx, tx, c.Code, id)
		if err != nil {
			s.serverError(w, err)
			return
		}
		if taken {
			writeError(w, http.StatusConflict, "access_code_taken")
			return
		}
	}
	if _, err := tx.Exec(ctx,
		`UPDATE akspen_access_codes
		    SET code = NULL, code_hash = $2, code_hint = $3,
		        label = $4, max_uses = $5, expires_at = $6,
		        is_active = $7, updated_at = now()
		  WHERE id = $1`,
		id, codeHash, codeHint, c.Label, c.MaxUses, c.ExpiresAt,
		c.IsActive); err != nil {
		if isUniqueViolation(err) {
			writeError(w, http.StatusConflict, "access_code_taken")
			return
		}
		s.serverError(w, err)
		return
	}
	if err := auditAdminTx(ctx, tx, u.ID, "access_code.update",
		"akspen_access_code", id,
		map[string]any{"code_hint": codeHint, "label": c.Label,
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
	var codeHint string
	err = tx.QueryRow(ctx,
		`DELETE FROM akspen_access_codes WHERE id = $1
		 RETURNING code_hint`,
		id).Scan(&codeHint)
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
		map[string]any{"code_hint": codeHint}); err != nil {
		s.serverError(w, err)
		return
	}
	if err := tx.Commit(ctx); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"deleted": true})
}
