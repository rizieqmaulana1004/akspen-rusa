package main

import (
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
)

// Pool bounds: one small shared pool (MaxConns 5, one warm
// connection) so a single instance cannot exhaust a Supabase
// transaction pooler's connection budget. Explicit DSN values are
// honoured on direct connections; behind a transaction pooler the
// ceiling is capped and prepared statements are disabled.
func TestPoolConfigBounds(t *testing.T) {
	cfg, err := poolConfig("postgres://user:pass@localhost:5432/db")
	if err != nil {
		t.Fatalf("poolConfig: %v", err)
	}
	if cfg.MaxConns != 5 || cfg.MinConns != 1 || cfg.MinIdleConns != 1 {
		t.Errorf("MaxConns=%d MinConns=%d MinIdleConns=%d, want 5/1/1",
			cfg.MaxConns, cfg.MinConns, cfg.MinIdleConns)
	}
	if cfg.MaxConnIdleTime != 2*time.Minute ||
		cfg.MaxConnLifetime != 15*time.Minute ||
		cfg.HealthCheckPeriod != time.Minute {
		t.Errorf("idle=%v lifetime=%v health=%v",
			cfg.MaxConnIdleTime, cfg.MaxConnLifetime, cfg.HealthCheckPeriod)
	}
	if cfg.ConnConfig.ConnectTimeout != 5*time.Second {
		t.Errorf("ConnectTimeout=%v, want 5s", cfg.ConnConfig.ConnectTimeout)
	}

	// Explicit larger pool on a direct connection is honoured.
	big, err := poolConfig("postgres://user:pass@localhost:5432/db?pool_max_conns=25&pool_min_conns=3")
	if err != nil {
		t.Fatalf("poolConfig big: %v", err)
	}
	if big.MaxConns != 25 || big.MinConns != 3 {
		t.Errorf("explicit DSN became MaxConns=%d MinConns=%d, want 25/3",
			big.MaxConns, big.MinConns)
	}

	// Supabase transaction pooler: capped at 5 even if the DSN
	// asks for more, and no prepared-statement cache.
	pooler, err := poolConfig(
		"postgres://user:pass@aws-0-ap-southeast-1.pooler.supabase.com:6543/postgres?pool_max_conns=25")
	if err != nil {
		t.Fatalf("poolConfig pooler: %v", err)
	}
	if pooler.MaxConns != 5 {
		t.Errorf("pooler MaxConns=%d, want capped 5", pooler.MaxConns)
	}
	if pooler.ConnConfig.DefaultQueryExecMode != pgx.QueryExecModeExec {
		t.Errorf("pooler exec mode=%v, want QueryExecModeExec",
			pooler.ConnConfig.DefaultQueryExecMode)
	}

	if _, err := poolConfig("://not a url"); err == nil {
		t.Error("poolConfig accepted a malformed DSN")
	}
}
