// Package dberr classifies database failures for HTTP handling.
//
// The distinction matters operationally: a browser tab closing or a
// frontend AbortController firing cancels the request context and
// pgx surfaces "context canceled". That is not a server fault and
// must not spam the log as an internal error. A pooler/database
// outage or an exhausted connection budget is transient instead:
// callers should get a retryable 503 (so the client keeps its
// session and retries) rather than a generic 500.
package dberr

import (
	"context"
	"database/sql"
	"errors"
	"io"
	"net"
	"strings"

	"github.com/jackc/pgx/v5/pgconn"
)

// IsCanceled reports whether err is a client/request cancellation.
// The peer is gone, so handlers should stop quietly instead of
// logging an internal error or trying to write a response.
func IsCanceled(err error) bool {
	return errors.Is(err, context.Canceled)
}

// IsTransient reports whether err is a temporary database/pooler
// failure that may succeed on retry: connection loss, pool
// exhaustion, server shutdown/restart, serialization/deadlock, or
// a query/request deadline. Cancellation is deliberately excluded;
// check IsCanceled first.
func IsTransient(err error) bool {
	if err == nil || IsCanceled(err) {
		return false
	}
	if errors.Is(err, context.DeadlineExceeded) ||
		errors.Is(err, sql.ErrConnDone) ||
		errors.Is(err, io.EOF) ||
		errors.Is(err, io.ErrUnexpectedEOF) {
		return true
	}

	var netErr net.Error
	if errors.As(err, &netErr) && netErr.Timeout() {
		return true
	}

	// pgx marks some connection errors safe to retry.
	var retryable interface{ SafeToRetry() bool }
	if errors.As(err, &retryable) && retryable.SafeToRetry() {
		return true
	}

	var pgErr *pgconn.PgError
	if errors.As(err, &pgErr) {
		switch pgErr.Code {
		case "40001", // serialization_failure
			"40P01", // deadlock_detected
			"53300", // too_many_connections
			"55P03", // lock_not_available
			"57014", // query_canceled (statement timeout / cancel request)
			"57P01", // admin_shutdown
			"57P02", // crash_shutdown
			"57P03": // cannot_connect_now
			return true
		}
		// SQLSTATE class 08 is connection_exception.
		if strings.HasPrefix(pgErr.Code, "08") {
			return true
		}
	}

	// database/sql and pooler errors do not always preserve the
	// typed pgx error. Keep this fallback narrow and specific to
	// connection-budget/transport failures, never generic errors.
	msg := strings.ToLower(err.Error())
	for _, fragment := range []string{
		"connection refused",
		"connection reset",
		"connection closed",
		"server closed the connection",
		"broken pipe",
		"too many clients",
		"remaining connection slots",
		"timeout expired",
		"i/o timeout",
	} {
		if strings.Contains(msg, fragment) {
			return true
		}
	}
	return false
}
