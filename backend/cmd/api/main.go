// Command api runs the Novelovia Fase 1 backend HTTP server.
package main

import (
	"context"
	"fmt"
	"log"
	"net/http"
	"net/url"
	"os"
	"os/signal"
	"strings"
	"syscall"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/jackc/pgx/v5/stdlib"

	"novelovia/backend/internal/app"
	"novelovia/backend/internal/config"
	"novelovia/backend/internal/migrate"
)

func main() {
	if err := run(); err != nil {
		log.Fatalf("akspen-rusa api: %v", err)
	}
}

func run() error {
	if err := config.LoadDotEnv(); err != nil {
		return err
	}
	cfg, err := config.Load()
	if err != nil {
		return err
	}
	ctx := context.Background()
	poolCfg, err := poolConfig(cfg.DatabaseURL)
	if err != nil {
		return fmt.Errorf("connect database: %w", err)
	}
	pool, err := pgxpool.NewWithConfig(ctx, poolCfg)
	if err != nil {
		return fmt.Errorf("connect database: %w", err)
	}
	defer pool.Close()
	// Bounded startup ping: with an unreachable database the old
	// context.Background() ping hung forever and the API simply
	// never came up ("loading" with no error anywhere).
	pingCtx, cancelPing := context.WithTimeout(ctx, 10*time.Second)
	err = pool.Ping(pingCtx)
	cancelPing()
	if err != nil {
		return fmt.Errorf("ping database: %w", err)
	}
	// The reused coin package works on *sql.DB. Borrow connections
	// from the same pgxpool instead of opening a second pool:
	// app pool + coin pool together used to hold up to 15 client
	// connections against a small Supabase pooler budget, which
	// surfaced as random slow/cancelled requests. One pool means
	// poolConfig's ceiling is the process-wide ceiling. Closing
	// sqlDB does not close the underlying pool.
	sqlDB := stdlib.OpenDBFromPool(pool)
	defer sqlDB.Close()

	if cfg.AutoMigrate {
		applied, err := migrate.Up(ctx, pool)
		if err != nil {
			return fmt.Errorf("auto-migrate: %w", err)
		}
		if len(applied) > 0 {
			log.Printf("akspen-rusa: applied migrations %v", applied)
		}
	}

	srv := &http.Server{
		Addr:    fmt.Sprintf(":%d", cfg.Port),
		Handler: app.New(pool, sqlDB, cfg),
		// ReadHeaderTimeout stays tight (slowloris); Read/Write
		// must cover the slowest legitimate request — a 5MB
		// cover upload or a manuscript export on a poor
		// connection — or the server kills it mid-flight even
		// though the handler context allows 60s
		// (requestTimeoutForPath). Per-request context timeouts
		// still bound handler work.
		ReadHeaderTimeout: 5 * time.Second,
		ReadTimeout:       60 * time.Second,
		WriteTimeout:      60 * time.Second,
		IdleTimeout:       60 * time.Second,
		MaxHeaderBytes:    1 << 20,
	}

	errCh := make(chan error, 1)
	go func() {
		log.Printf("akspen-rusa: listening on :%d", cfg.Port)
		errCh <- srv.ListenAndServe()
	}()

	sigCh := make(chan os.Signal, 1)
	signal.Notify(sigCh, syscall.SIGINT, syscall.SIGTERM)
	select {
	case sig := <-sigCh:
		log.Printf("akspen-rusa: %s received, shutting down", sig)
		shutdownCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		return srv.Shutdown(shutdownCtx)
	case err := <-errCh:
		if err == http.ErrServerClosed {
			return nil
		}
		return err
	}
}

// poolConfig parses DATABASE_URL and applies explicit, small pool
// bounds. This process runs against a Supabase transaction pooler
// in local dev (and a small managed Postgres in production), where
// connection budget — not CPU — is the scarce resource: the old
// MaxConns=10 app pool plus a second coin pool could pin 15 client
// connections and starve/cancel each other. One shared pool capped
// at 5 with a single warm connection is plenty for one instance;
// queueing briefly in Acquire beats exhausting the pooler.
//
// Explicit pool_* settings in the DSN are honoured for direct
// connections. Behind a transaction pooler MaxConns is capped at 5
// regardless: prepared statements do not survive transaction-mode
// pooling either, so those connections use QueryExecModeExec
// (unnamed statements) instead of pgx's statement cache.
func poolConfig(databaseURL string) (*pgxpool.Config, error) {
	cfg, err := pgxpool.ParseConfig(databaseURL)
	if err != nil {
		return nil, err
	}
	explicit := explicitDSNKeys(databaseURL)
	pooler := isTransactionPooler(cfg, databaseURL)

	if pooler {
		// Prisma-style hints are not PostgreSQL parameters; never
		// forward them to Supavisor/PgBouncer as startup params.
		delete(cfg.ConnConfig.RuntimeParams, "pgbouncer")
		delete(cfg.ConnConfig.RuntimeParams, "connection_limit")
		cfg.ConnConfig.DefaultQueryExecMode = pgx.QueryExecModeExec
		if cfg.MaxConns > 5 {
			cfg.MaxConns = 5
		}
	} else if !explicit["pool_max_conns"] {
		cfg.MaxConns = 5
	}
	if cfg.MaxConns < 1 {
		cfg.MaxConns = 1
	}
	if !explicit["pool_min_conns"] {
		cfg.MinConns = 1
	}
	if cfg.MinConns > cfg.MaxConns {
		cfg.MinConns = cfg.MaxConns
	}
	if !explicit["pool_min_idle_conns"] {
		cfg.MinIdleConns = 1
	}
	if cfg.MinIdleConns > cfg.MaxConns {
		cfg.MinIdleConns = cfg.MaxConns
	}
	if !explicit["pool_max_conn_idle_time"] {
		cfg.MaxConnIdleTime = 2 * time.Minute
	}
	if !explicit["pool_max_conn_lifetime"] {
		cfg.MaxConnLifetime = 15 * time.Minute
		cfg.MaxConnLifetimeJitter = 2 * time.Minute
	}
	if !explicit["pool_health_check_period"] {
		cfg.HealthCheckPeriod = time.Minute
	}
	// Bound each fresh handshake so a sick pooler fails fast and
	// retryably instead of pinning the request until its 15s
	// context deadline (which then logs as a cancellation).
	if cfg.ConnConfig.ConnectTimeout <= 0 {
		cfg.ConnConfig.ConnectTimeout = 5 * time.Second
	}
	return cfg, nil
}

// isTransactionPooler detects Supabase's transaction pooler
// (…pooler.supabase.com:6543) and generic PgBouncer-style DSNs.
func isTransactionPooler(cfg *pgxpool.Config, databaseURL string) bool {
	host := strings.ToLower(cfg.ConnConfig.Host)
	if strings.Contains(host, "pooler.supabase.com") || cfg.ConnConfig.Port == 6543 {
		return true
	}
	lower := strings.ToLower(databaseURL)
	return strings.Contains(lower, "pgbouncer=true") ||
		strings.Contains(lower, "pool_mode=transaction")
}

// explicitDSNKeys reports which pool_* keys the operator set in the
// DSN (URL query or keyword form), so defaults never silently
// override an intentional value on a direct connection.
func explicitDSNKeys(databaseURL string) map[string]bool {
	keys := map[string]bool{}
	if u, err := url.Parse(databaseURL); err == nil && u.Scheme != "" {
		for k := range u.Query() {
			keys[strings.ToLower(k)] = true
		}
		return keys
	}
	for _, field := range strings.Fields(databaseURL) {
		if k, _, ok := strings.Cut(field, "="); ok {
			keys[strings.ToLower(k)] = true
		}
	}
	return keys
}
