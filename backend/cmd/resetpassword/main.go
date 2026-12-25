// Command resetpassword sets a new password for one account
// directly in the database — the operator escape hatch when the
// super_admin (or any account) password is forgotten and email
// reset is not available. There is no default password anywhere;
// this command is how the owner sets one.
//
// Usage (from backend/, DATABASE_URL is read from backend/.env):
//
//	go run ./cmd/resetpassword -email admin@akspenrusa.my.id
//	# prompts for the new password on stdin (typed twice to confirm)
//
// The password is read from stdin only — never from a flag or
// argument, so it cannot land in shell history or the process
// list — and it is never printed back. It is hashed with bcrypt
// cost 12, exactly like register/login (internal/app auth.go),
// and in the same transaction every refresh session of the user
// is revoked (reason 'password_change') and outstanding
// password-reset tokens are invalidated, mirroring the web
// reset-password flow. The user then logs in with the new
// password; existing access tokens expire within 15 minutes.
package main

import (
	"bufio"
	"context"
	"errors"
	"flag"
	"fmt"
	"io"
	"log"
	"os"
	"strings"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"golang.org/x/crypto/bcrypt"

	"novelovia/backend/internal/config"
)

// bcryptCost mirrors internal/app/auth.go.
const bcryptCost = 12

func main() {
	email := flag.String("email", "", "email of the account whose password is reset (required)")
	flag.Parse()
	if err := run(*email, os.Stdin, os.Stdout); err != nil {
		log.Fatalf("resetpassword: %v", err)
	}
}

func run(email string, stdin io.Reader, stdout io.Writer) error {
	email = strings.ToLower(strings.TrimSpace(email))
	if email == "" || !strings.Contains(email, "@") {
		return errors.New("usage: go run ./cmd/resetpassword -email admin@akspenrusa.my.id")
	}
	password, err := readPassword(stdin, stdout)
	if err != nil {
		return err
	}
	if err := validatePassword(password); err != nil {
		return err
	}
	databaseURL, err := config.DatabaseURL() // loads backend/.env
	if err != nil {
		return err
	}
	ctx := context.Background()
	pool, err := pgxpool.New(ctx, databaseURL)
	if err != nil {
		return err
	}
	defer pool.Close()
	role, revoked, err := resetPassword(ctx, pool, email, password)
	if err != nil {
		return err
	}
	fmt.Fprintf(stdout, "resetpassword: password updated for %s (role %s); %d session(s) revoked — login with the new password\n",
		email, role, revoked)
	return nil
}

// validatePassword mirrors the register rule (8–72 bytes; 72 is
// bcrypt's input ceiling).
func validatePassword(password string) error {
	if len(password) < 8 || len(password) > 72 {
		return errors.New("password must be 8-72 characters")
	}
	return nil
}

// readPassword reads the new password from stdin. On a terminal
// it prompts and asks twice; piped input is a single line.
// The password itself is never echoed by this program.
func readPassword(stdin io.Reader, stdout io.Writer) (string, error) {
	reader := bufio.NewReader(stdin)
	interactive := false
	if f, ok := stdin.(*os.File); ok {
		if info, err := f.Stat(); err == nil && info.Mode()&os.ModeCharDevice != 0 {
			interactive = true
		}
	}
	readLine := func(prompt string) (string, error) {
		if interactive {
			fmt.Fprint(stdout, prompt)
		}
		line, err := reader.ReadString('\n')
		if err != nil && line == "" {
			return "", fmt.Errorf("read password: %w", err)
		}
		return strings.TrimRight(line, "\r\n"), nil
	}
	password, err := readLine("New password (8-72 chars, input is visible — clear the terminal after): ")
	if err != nil {
		return "", err
	}
	if interactive {
		confirm, err := readLine("Repeat new password: ")
		if err != nil {
			return "", err
		}
		if confirm != password {
			return "", errors.New("passwords do not match; nothing changed")
		}
	}
	return password, nil
}

// resetPassword replaces the password hash and revokes every
// refresh session + outstanding reset token in one transaction.
// Returns the account role and how many sessions were revoked.
func resetPassword(ctx context.Context, pool *pgxpool.Pool, email, password string) (string, int64, error) {
	hash, err := bcrypt.GenerateFromPassword([]byte(password), bcryptCost)
	if err != nil {
		return "", 0, err
	}
	tx, err := pool.Begin(ctx)
	if err != nil {
		return "", 0, err
	}
	defer tx.Rollback(ctx)

	var userID, role string
	err = tx.QueryRow(ctx,
		`SELECT id::text, role FROM users WHERE email = $1 FOR UPDATE`, email).
		Scan(&userID, &role)
	if errors.Is(err, pgx.ErrNoRows) {
		return "", 0, fmt.Errorf("no account with email %s (register it first, then promote via SQL if it must be super_admin)", email)
	}
	if err != nil {
		return "", 0, err
	}
	if _, err := tx.Exec(ctx,
		`UPDATE users SET password_hash = $2, updated_at = now() WHERE id = $1`,
		userID, string(hash)); err != nil {
		return "", 0, err
	}
	// Kick out whoever held the old credentials (all devices).
	tag, err := tx.Exec(ctx,
		`UPDATE refresh_tokens
		    SET revoked_at = now(), revoked_reason = 'password_change'
		  WHERE user_id = $1 AND revoked_at IS NULL`, userID)
	if err != nil {
		return "", 0, err
	}
	// No outstanding reset link may survive the reset
	// (password_reset_tokens exists since migration 000038).
	if _, err := tx.Exec(ctx,
		`UPDATE password_reset_tokens SET used_at = now()
		  WHERE user_id = $1 AND used_at IS NULL`, userID); err != nil {
		return "", 0, err
	}
	if err := tx.Commit(ctx); err != nil {
		return "", 0, err
	}
	return role, tag.RowsAffected(), nil
}
