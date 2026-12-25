package app

import (
	"reflect"
	"testing"
)

// Stored users.role is "author" for every creator registration/seed
// row, so composeRoles must not surface Penulis for a creator whose
// only activity is a non-writer capability — while keeping author
// for real writers, multi-role users, fresh-creator "creator" (never Penulis), and
// staff console-only accounts.
func TestComposeRoles(t *testing.T) {
	creator, reader := "creator", "reader"
	cases := []struct {
		name        string
		storedRole  string
		accountType *string
		hasBook     bool
		caps        []string
		want        []string
	}{
		{"editor seed", "author", &creator, false, []string{"editor"}, []string{"editor"}},
		{"translator seed", "author", &creator, false, []string{"translator"}, []string{"translator"}},
		{"illustrator seed", "author", &creator, false, []string{"illustrator"}, []string{"illustrator"}},
		{"voice seed", "author", &creator, false, []string{"voice_over"}, []string{"voice_over"}},
		{"reader turned editor", "reader", &reader, false, []string{"editor"}, []string{"editor"}},
		{"author plus editor", "author", &creator, true, []string{"editor"}, []string{"author", "editor"}},
		{"editor plus translator no book", "author", &creator, false,
			[]string{"editor", "translator"}, []string{"editor", "translator"}},
		{"become-author translator", "author", &reader, false,
			[]string{"translator"}, []string{"author", "translator"}},
		{"fresh creator onboarding", "author", &creator, false, nil, []string{"creator"}},
		{"legacy stored author no activity", "author", nil, false, nil, []string{"creator"}},
		{"creator account type stored reader", "reader", &creator, false, nil, []string{"creator"}},
		{"fresh reader", "reader", &reader, false, nil, []string{"reader"}},
		{"reader with book", "reader", &reader, true, nil, []string{"author"}},
		{"legacy editor no account type", "author", nil, false, []string{"editor"}, []string{"editor"}},
		{"staff console only", "admin", nil, true, []string{"editor"}, []string{"admin"}},
		{"super admin console only", "super_admin", nil, false, nil, []string{"super_admin"}},
	}
	for _, tc := range cases {
		if got := composeRoles(tc.storedRole, tc.accountType, tc.hasBook, tc.caps); !reflect.DeepEqual(got, tc.want) {
			t.Fatalf("%s: composeRoles(%q, %v, %v) = %v, want %v",
				tc.name, tc.storedRole, tc.hasBook, tc.caps, got, tc.want)
		}
	}
}

func TestNormalizePhoneNumberFormats(t *testing.T) {
	valid := map[string]string{
		"+6281234567890":    "+6281234567890",
		"+62 812-3456-7890": "+6281234567890",
		"0812.3456.7890":    "081234567890",
		"(0812) 3456 7890":  "081234567890",
		"":                  "",
	}
	for raw, want := range valid {
		got, ok := normalizePhoneNumber(raw)
		if !ok || got != want {
			t.Fatalf("normalizePhoneNumber(%q) = %q, %v; want %q, true", raw, got, ok, want)
		}
	}
	for _, raw := range []string{"0812", "bukan-nomor", "+62-812-abc", "1234567890123456"} {
		if _, ok := normalizePhoneNumber(raw); ok {
			t.Fatalf("normalizePhoneNumber(%q) accepted, want rejected", raw)
		}
	}
}
