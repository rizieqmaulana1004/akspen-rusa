// Package migrations embeds the SQL migration files so the API binary
// (AUTO_MIGRATE) and cmd/migrate apply exactly the files in this folder.
package migrations

import "embed"

// Files contains every *.up.sql / *.down.sql migration, named
// NNNNNN_name.up.sql / NNNNNN_name.down.sql.
//
//go:embed *.sql
var Files embed.FS
