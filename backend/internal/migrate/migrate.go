// Package migrate applies the embedded SQL migrations in order, tracking
// applied versions in schema_migrations. Each migration runs in its own
// transaction together with its schema_migrations row, and a session
// advisory lock serialises concurrent runners (e.g. two API replicas
// booting with AUTO_MIGRATE=true).
package migrate

import (
	"context"
	"fmt"
	"sort"
	"strings"

	"github.com/jackc/pgx/v5/pgxpool"

	"novelovia/backend/migrations"
)

const advisoryLockKey = 727272001

type file struct {
	version string // e.g. 000001_init
	up      string
	down    string
}

func listFiles() ([]file, error) {
	entries, err := migrations.Files.ReadDir(".")
	if err != nil {
		return nil, err
	}
	byVersion := map[string]*file{}
	for _, e := range entries {
		name := e.Name()
		var version, kind string
		switch {
		case strings.HasSuffix(name, ".up.sql"):
			version, kind = strings.TrimSuffix(name, ".up.sql"), "up"
		case strings.HasSuffix(name, ".down.sql"):
			version, kind = strings.TrimSuffix(name, ".down.sql"), "down"
		default:
			continue
		}
		f := byVersion[version]
		if f == nil {
			f = &file{version: version}
			byVersion[version] = f
		}
		if kind == "up" {
			f.up = name
		} else {
			f.down = name
		}
	}
	files := make([]file, 0, len(byVersion))
	for _, f := range byVersion {
		files = append(files, *f)
	}
	sort.Slice(files, func(i, j int) bool { return files[i].version < files[j].version })
	return files, nil
}

func appliedVersions(ctx context.Context, pool *pgxpool.Pool) (map[string]bool, error) {
	if _, err := pool.Exec(ctx,
		`CREATE TABLE IF NOT EXISTS schema_migrations (
		   version TEXT PRIMARY KEY,
		   applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
		 )`); err != nil {
		return nil, err
	}
	rows, err := pool.Query(ctx, `SELECT version FROM schema_migrations`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	applied := map[string]bool{}
	for rows.Next() {
		var v string
		if err := rows.Scan(&v); err != nil {
			return nil, err
		}
		applied[v] = true
	}
	return applied, rows.Err()
}

// withLock runs fn while holding the migration advisory lock on one conn.
func withLock(ctx context.Context, pool *pgxpool.Pool, fn func() error) error {
	conn, err := pool.Acquire(ctx)
	if err != nil {
		return err
	}
	defer conn.Release()
	if _, err := conn.Exec(ctx, `SELECT pg_advisory_lock($1)`, advisoryLockKey); err != nil {
		return err
	}
	defer func() { _, _ = conn.Exec(context.Background(), `SELECT pg_advisory_unlock($1)`, advisoryLockKey) }()
	return fn()
}

// Up applies every pending migration in order and returns the versions
// applied by this call.
func Up(ctx context.Context, pool *pgxpool.Pool) ([]string, error) {
	files, err := listFiles()
	if err != nil {
		return nil, err
	}
	var done []string
	err = withLock(ctx, pool, func() error {
		applied, err := appliedVersions(ctx, pool)
		if err != nil {
			return err
		}
		for _, f := range files {
			if applied[f.version] || f.up == "" {
				continue
			}
			sqlBytes, err := migrations.Files.ReadFile(f.up)
			if err != nil {
				return err
			}
			tx, err := pool.Begin(ctx)
			if err != nil {
				return err
			}
			if _, err := tx.Exec(ctx, string(sqlBytes)); err != nil {
				_ = tx.Rollback(ctx)
				return fmt.Errorf("migration %s: %w", f.version, err)
			}
			if _, err := tx.Exec(ctx,
				`INSERT INTO schema_migrations (version) VALUES ($1)`, f.version); err != nil {
				_ = tx.Rollback(ctx)
				return fmt.Errorf("migration %s: %w", f.version, err)
			}
			if err := tx.Commit(ctx); err != nil {
				return fmt.Errorf("migration %s: %w", f.version, err)
			}
			done = append(done, f.version)
		}
		return nil
	})
	return done, err
}

// Down rolls back the most recently applied migration and returns its
// version ("" when nothing is applied).
func Down(ctx context.Context, pool *pgxpool.Pool) (string, error) {
	files, err := listFiles()
	if err != nil {
		return "", err
	}
	var rolled string
	err = withLock(ctx, pool, func() error {
		applied, err := appliedVersions(ctx, pool)
		if err != nil {
			return err
		}
		for i := len(files) - 1; i >= 0; i-- {
			f := files[i]
			if !applied[f.version] {
				continue
			}
			if f.down == "" {
				return fmt.Errorf("migration %s has no down file", f.version)
			}
			sqlBytes, err := migrations.Files.ReadFile(f.down)
			if err != nil {
				return err
			}
			tx, err := pool.Begin(ctx)
			if err != nil {
				return err
			}
			if _, err := tx.Exec(ctx, string(sqlBytes)); err != nil {
				_ = tx.Rollback(ctx)
				return fmt.Errorf("rollback %s: %w", f.version, err)
			}
			if _, err := tx.Exec(ctx,
				`DELETE FROM schema_migrations WHERE version = $1`, f.version); err != nil {
				_ = tx.Rollback(ctx)
				return fmt.Errorf("rollback %s: %w", f.version, err)
			}
			if err := tx.Commit(ctx); err != nil {
				return fmt.Errorf("rollback %s: %w", f.version, err)
			}
			rolled = f.version
			return nil
		}
		return nil
	})
	return rolled, err
}

// Status returns "version applied|pending" lines in migration order.
func Status(ctx context.Context, pool *pgxpool.Pool) ([]string, error) {
	files, err := listFiles()
	if err != nil {
		return nil, err
	}
	applied, err := appliedVersions(ctx, pool)
	if err != nil {
		return nil, err
	}
	lines := make([]string, 0, len(files))
	for _, f := range files {
		state := "pending"
		if applied[f.version] {
			state = "applied"
		}
		lines = append(lines, f.version+" "+state)
	}
	return lines, nil
}
