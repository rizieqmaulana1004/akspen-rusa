package main

import (
	"strings"
	"testing"
)

func TestSeedGuard(t *testing.T) {
	if err := seedGuardError("", "dev"); err == nil {
		t.Fatal("missing SEED_ALL must refuse")
	}
	if err := seedGuardError("true", "production"); err == nil {
		t.Fatal("production APP_ENV must refuse")
	}
	if err := seedGuardError("true", ""); err == nil {
		t.Fatal("unset APP_ENV must refuse")
	}
	if err := seedGuardError("true", "dev"); err != nil {
		t.Fatalf("dev must pass: %v", err)
	}
}

func TestAkspenRoleMapping(t *testing.T) {
	want := map[string]string{
		"akspen_superuser":  "super_admin",
		"akspen_adminutama": "admin",
		"akspen_admin":      "admin",
		"akspen_member1":    "author",
		"akspen_member2":    "author",
		"akspen_pengunjung": "reader",
	}
	if len(seedUsers) != len(want) {
		t.Fatalf("want %d seed users, got %d", len(want), len(seedUsers))
	}
	for _, u := range seedUsers {
		if want[u.username] != u.role {
			t.Fatalf("%s role = %s, want %s", u.username, u.role, want[u.username])
		}
		if strings.Contains(u.username, "novelovia") {
			t.Fatalf("legacy Novelovia marker in %s", u.username)
		}
	}
	// Restricted Admin must never carry money/suspend grants.
	for _, p := range adminPermissions {
		switch p {
		case "coin_adjust", "payouts_manage", "suspend_user", "role_change":
			t.Fatalf("admin permission %s must not be seeded", p)
		}
	}
}

func TestSeedNovelsFreeAndMarked(t *testing.T) {
	members := map[string]bool{}
	for _, u := range seedUsers {
		if u.role == "author" {
			members[u.username] = true
		}
	}
	for _, n := range seedNovels {
		if !strings.HasPrefix(n.slug, slugPrefix) {
			t.Fatalf("slug %s missing AKSPEN seed prefix", n.slug)
		}
		if !members[n.author] {
			t.Fatalf("novel %s author %s is not a seeded Member", n.slug, n.author)
		}
		for i := range n.chapters {
			if w := len(strings.Fields(chapterBody(i + 1))); w < 700 {
				t.Fatalf("%s chapter %d has %d words < 700", n.slug, i+1, w)
			}
		}
	}
}
