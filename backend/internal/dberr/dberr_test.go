package dberr

import (
	"context"
	"errors"
	"fmt"
	"testing"

	"github.com/jackc/pgx/v5/pgconn"
)

func TestClassify(t *testing.T) {
	canceled := fmt.Errorf("query: %w", context.Canceled)
	if !IsCanceled(canceled) || IsTransient(canceled) {
		t.Errorf("canceled classified canceled=%v transient=%v", IsCanceled(canceled), IsTransient(canceled))
	}

	transient := []error{
		fmt.Errorf("query: %w", context.DeadlineExceeded),
		&pgconn.PgError{Code: "08006"},
		&pgconn.PgError{Code: "53300"},
		&pgconn.PgError{Code: "57P03"},
		&pgconn.PgError{Code: "40001"},
		errors.New("dial tcp: connection refused"),
		errors.New("FATAL: remaining connection slots are reserved"),
	}
	for _, err := range transient {
		if IsCanceled(err) || !IsTransient(err) {
			t.Errorf("%v classified canceled=%v transient=%v, want transient only", err, IsCanceled(err), IsTransient(err))
		}
	}

	for _, err := range []error{nil, errors.New("syntax error"), &pgconn.PgError{Code: "23505"}} {
		if IsCanceled(err) || IsTransient(err) {
			t.Errorf("%v classified canceled=%v transient=%v, want neither", err, IsCanceled(err), IsTransient(err))
		}
	}
}
