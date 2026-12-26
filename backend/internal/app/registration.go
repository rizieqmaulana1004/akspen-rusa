package app

// Shared account-creation core for the new registration contract
// (000059): password register and Google completion both land
// here so username/full-name/payment/referral rules can never
// drift between the two doors.
//
// AKSPEN RUSA contract: registration is invite-only — a valid
// access code is mandatory (000098, akspen_access_codes.go) and
// is consumed in the same transaction as the account. Every new
// account is a member: pembaca + penulis from day one. That is
// stored as account_type 'reader' + role 'author' (the explicit-
// writer shape composeRoles turns into roles [author, reader]),
// whatever account_type the client sent — the reader/creator
// choice no longer splits members, and no payout destination is
// collected (AKSPEN has no coins/payouts).

import (
	"context"
	"errors"
	"strings"
	"unicode"
	"unicode/utf8"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
)

// paymentBody is the creator payout destination sent at
// registration. AccountName is optional: empty means "my full
// name"; when sent it must equal the full name (spacing/case
// normalised) or the registration is refused.
type paymentBody struct {
	Method      string `json:"method"`
	Destination string `json:"destination"`
	AccountName string `json:"account_name"`
}

// normalizePersonName collapses whitespace for storage; the
// comparison form additionally lower-cases.
func normalizePersonName(raw string) string {
	return strings.Join(strings.Fields(raw), " ")
}

func personNameKey(raw string) string {
	return strings.ToLower(normalizePersonName(raw))
}

// validateFullName cleans a registration full name and returns a
// specific error code ("" = ok). Display name mirrors it and the
// column caps at 80 runes, hence the same ceiling here.
func validateFullName(raw string) (string, string) {
	name := normalizePersonName(raw)
	if utf8.RuneCountInString(name) > 80 {
		return "", "full_name_too_long"
	}
	hasLetter := false
	for _, r := range name {
		if unicode.IsLetter(r) {
			hasLetter = true
			break
		}
	}
	if utf8.RuneCountInString(name) < 3 || !hasLetter {
		return "", "invalid_full_name"
	}
	return name, ""
}

// validateRegistrationPayment enforces the payment side of the
// contract and returns the canonical (method, accountName,
// destination) to store. accountName stored is always the full
// name itself, never the client's casing/spacing variant.
func validateRegistrationPayment(accountType, fullName string,
	payment *paymentBody) (method, accountName, destination, errCode string) {
	// AKSPEN has no coins or payouts: registration never collects
	// or stores a payout destination. A legacy client that still
	// sends one is ignored, not rejected.
	_, _, _ = accountType, fullName, payment
	return "", "", "", ""
}

func accountTypeForRole(role string) *string {
	switch role {
	case "author":
		v := "creator"
		return &v
	case "reader":
		v := "reader"
		return &v
	}
	return nil
}

// applyReferralTx records a pending referral inside the register
// transaction. Unknown code rejects the registration (client can
// retry without it); rewards pay later after qualification.
func applyReferralTx(ctx context.Context, tx pgx.Tx,
	userID, referralCode string) (errCode string, err error) {
	if referralCode == "" {
		return "", nil
	}
	var referrerID string
	err = tx.QueryRow(ctx,
		`SELECT id::text FROM users
		  WHERE referral_code = $1 AND id <> $2
		    AND deleted_at IS NULL AND suspended_at IS NULL
		    AND role NOT IN ('admin', 'super_admin')`,
		referralCode, userID).Scan(&referrerID)
	if errors.Is(err, pgx.ErrNoRows) {
		return "invalid_referral_code", nil
	}
	if err != nil {
		return "", err
	}
	if _, err := tx.Exec(ctx,
		`INSERT INTO referrals (referrer_id, referee_id, code)
		 VALUES ($1, $2, $3)`, referrerID, userID, referralCode); err != nil {
		return "", err
	}
	return "", nil
}

// uniqueViolationCode maps a 23505 to the specific taken-code by
// constraint name, so username/email/google collisions never
// collapse into one vague conflict.
func uniqueViolationCode(err error) string {
	var pgErr *pgconn.PgError
	if !errors.As(err, &pgErr) || pgErr.Code != "23505" {
		return ""
	}
	switch {
	case strings.Contains(pgErr.ConstraintName, "username"):
		return "username_taken"
	case strings.Contains(pgErr.ConstraintName, "google_sub"):
		return "google_account_exists"
	case strings.Contains(pgErr.ConstraintName, "email"):
		return "email_taken"
	}
	return "email_taken"
}

type newAccountParams struct {
	AccountType       string
	FullName          string
	Username          string
	Email             string
	PasswordHash      *string // nil for Google accounts
	GoogleSub         *string // nil for password accounts
	EmailVerified     bool
	PreferredLanguage string
	ReferralCode      string // already normalised, "" = none
	Payment           *paymentBody
	// AccessCode is the raw AKSPEN invite code; mandatory.
	// Validated + consumed inside createAccountTx so no
	// registration door can forget it.
	AccessCode string
}

// createAccountTx inserts the user (+ referral + creator payout
// destination) inside tx. Client-facing failures come back as
// errCode (username_taken / email_taken / google_account_exists
// are 409, the rest 400); err is a server failure. Nothing is
// committed here — the caller adds session issuance and commits,
// so an account never exists half-registered.
func (s *server) createAccountTx(ctx context.Context, tx pgx.Tx,
	p newAccountParams) (user, string, error) {
	if _, _, _, code :=
		validateRegistrationPayment(p.AccountType, p.FullName, p.Payment); code != "" {
		return user{}, code, nil
	}
	// Access code first: without a valid code the caller learns
	// nothing about taken usernames/emails, and the locked code
	// row serialises concurrent registrations on the same code.
	codeID, code, err := lockAccessCodeTx(ctx, tx, p.AccessCode)
	if err != nil {
		return user{}, "", err
	}
	if code != "" {
		return user{}, code, nil
	}
	// Deterministic taken-errors before the insert (the unique
	// constraints remain the race-proof backstop below).
	var usernameTaken, emailTaken, googleTaken bool
	if err := tx.QueryRow(ctx,
		`SELECT EXISTS (SELECT 1 FROM users WHERE username = $1),
		        EXISTS (SELECT 1 FROM users
		                 WHERE email = $2 OR pending_email = $2),
		        EXISTS (SELECT 1 FROM users
		                 WHERE $3::text IS NOT NULL AND google_sub = $3)`,
		p.Username, p.Email, p.GoogleSub).
		Scan(&usernameTaken, &emailTaken, &googleTaken); err != nil {
		return user{}, "", err
	}
	switch {
	case usernameTaken:
		return user{}, "username_taken", nil
	case emailTaken:
		return user{}, "email_taken", nil
	case googleTaken:
		return user{}, "google_account_exists", nil
	}
	var u user
	err = tx.QueryRow(ctx,
		`INSERT INTO users (display_name, full_name, account_type, username,
		                    email, password_hash, google_sub, role,
		                    preferred_language, email_verified_at)
		 VALUES ($1, $1, $2, $3, $4, $5, $6, $7, $8,
		         CASE WHEN $9 THEN now() END)
		 RETURNING id::text, display_name, full_name, account_type,
		           username::text, email::text, role, preferred_language,
		           show_adult_content`,
		// Member = pembaca + penulis: account_type 'reader' with
		// stored role 'author' (explicit writer), regardless of
		// the account_type the client asked for.
		p.FullName, "reader", p.Username, p.Email, p.PasswordHash,
		p.GoogleSub, "author",
		p.PreferredLanguage, p.EmailVerified).
		Scan(&u.ID, &u.DisplayName, &u.FullName, &u.AccountType,
			&u.Username, &u.Email, &u.Role, &u.PreferredLanguage,
			&u.ShowAdultContent)
	if err != nil {
		if code := uniqueViolationCode(err); code != "" {
			return user{}, code, nil
		}
		return user{}, "", err
	}
	if code, err := applyReferralTx(ctx, tx, u.ID, p.ReferralCode); err != nil {
		return user{}, "", err
	} else if code != "" {
		return user{}, code, nil
	}
	// Consume the access code last, still inside the transaction:
	// any failure above rolls the whole registration back and the
	// code keeps its use.
	if err := recordAccessCodeUseTx(ctx, tx, codeID, u.ID); err != nil {
		return user{}, "", err
	}
	return decorateUser(u), "", nil
}

// registrationErrorStatus: taken/exists conflicts are 409, a
// presented-but-unusable access code is 403 (registration is
// closed to this caller), everything else validation is 400 —
// including a missing access_code field.
func registrationErrorStatus(code string) int {
	switch code {
	case "username_taken", "email_taken", "google_account_exists":
		return 409
	case errAccessCodeInvalid, errAccessCodeInactive,
		errAccessCodeExpired, errAccessCodeExhausted:
		return 403
	}
	return 400
}
