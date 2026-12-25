// Command migrate applies or rolls back the embedded SQL migrations.
//
// Usage:
//
//	DATABASE_URL=postgres://... go run ./cmd/migrate [up|down|status]
//
// "up" (default) applies all pending migrations; "down" rolls back the
// most recently applied one; "status" lists applied/pending versions.
package main

import (
	"context"
	"fmt"
	"log"
	"os"

	"github.com/jackc/pgx/v5/pgxpool"

	"novelovia/backend/internal/config"
	"novelovia/backend/internal/migrate"
)

func main() {
	if err := run(); err != nil {
		log.Fatalf("migrate: %v", err)
	}
}

func run() error {
	cmd := "up"
	if len(os.Args) > 1 {
		cmd = os.Args[1]
	}
	if err := config.LoadDotEnv(); err != nil {
		return err
	}
	databaseURL, err := config.DatabaseURL()
	if err != nil {
		return err
	}
	ctx := context.Background()
	pool, err := pgxpool.New(ctx, databaseURL)
	if err != nil {
		return err
	}
	defer pool.Close()

	switch cmd {
	case "up":
		applied, err := migrate.Up(ctx, pool)
		if err != nil {
			return err
		}
		if len(applied) == 0 {
			fmt.Println("migrations: already up to date")
		}
		for _, v := range applied {
			fmt.Println("applied", v)
		}
	case "down":
		rolled, err := migrate.Down(ctx, pool)
		if err != nil {
			return err
		}
		if rolled == "" {
			fmt.Println("migrations: nothing to roll back")
		} else {
			fmt.Println("rolled back", rolled)
		}
	case "status":
		lines, err := migrate.Status(ctx, pool)
		if err != nil {
			return err
		}
		for _, line := range lines {
			fmt.Println(line)
		}
	default:
		return fmt.Errorf("unknown command %q (want up, down, or status)", cmd)
	}
	return nil
}
