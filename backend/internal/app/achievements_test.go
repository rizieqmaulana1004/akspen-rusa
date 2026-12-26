package app_test

// Regression coverage for the 2026-12-24 backend audit:
// /me/achievements 500'd for every role (rating columns missing
// from the metrics query), every creator read as role "author",
// and the login payload carried empty bio/avatar_url until /me.

import (
	"context"
	"net/http"
	"testing"
)

func TestAchievementsEndpointAndCreatorRolePayload(t *testing.T) {
	t.Skip("stale Novelovia: fitur warisan ini dimatikan di AKSPEN RUSA (410/dihapus); test integrasi lama tidak lagi sesuai produk")
	setup(t)
	body := registerBodyFor("creator")
	email := body["email"].(string)
	res := do(t, "POST", "/api/v1/auth/register", "", body)
	if res.status != http.StatusCreated {
		t.Fatalf("register creator: %d %s", res.status, res.raw)
	}
	token, _ := res.body["access_token"].(string)
	user, _ := res.body["user"].(map[string]any)
	userID := user["id"].(string)

	// Editor capability on an AKSPEN member: pembaca + penulis
	// stays (author first, reader last), editor rides between —
	// never collapsed to a single role.
	res = do(t, "PUT", "/api/v1/me/worker-profile/editor", token,
		map[string]any{"headline": "Editor tes", "specialties": "fiksi"})
	if res.status != http.StatusOK {
		t.Fatalf("editor profile: %d %s", res.status, res.raw)
	}
	res = do(t, "PATCH", "/api/v1/me/profile", token, map[string]any{
		"bio": "editor yang teliti", "phone_number": "0812.3456.7890",
	})
	patched, _ := res.body["user"].(map[string]any)
	if res.status != http.StatusOK || patched["phone_number"] != "081234567890" ||
		patched["bio"] != "editor yang teliti" || patched["role"] != "author" {
		t.Fatalf("patch profile: %d %s", res.status, res.raw)
	}
	if _, err := testPool.Exec(context.Background(),
		`UPDATE users SET avatar_url = 'https://example.com/avatar.png'
		  WHERE id = $1`, userID); err != nil {
		t.Fatalf("set avatar: %v", err)
	}

	// The 500: metrics query/scan column mismatch.
	res = do(t, "GET", "/api/v1/me/achievements", token, nil)
	items, _ := res.body["items"].([]any)
	if res.status != http.StatusOK || len(items) == 0 {
		t.Fatalf("achievements: %d %s", res.status, res.raw)
	}

	assertEditorPayload := func(where string, u map[string]any) {
		t.Helper()
		roles, _ := u["roles"].([]any)
		if u["role"] != "author" || len(roles) != 3 ||
			roles[0] != "author" || roles[1] != "editor" ||
			roles[2] != "reader" {
			t.Fatalf("%s role/roles = %v/%v, want author/[author editor reader]",
				where, u["role"], roles)
		}
		if u["bio"] != "editor yang teliti" ||
			u["avatar_url"] != "https://example.com/avatar.png" ||
			u["phone_number"] != "081234567890" {
			t.Fatalf("%s profile fields = bio %v avatar %v phone %v",
				where, u["bio"], u["avatar_url"], u["phone_number"])
		}
	}
	me := do(t, "GET", "/api/v1/me", token, nil)
	assertEditorPayload("/me", me.body["user"].(map[string]any))

	login := do(t, "POST", "/api/v1/auth/login", "", map[string]any{
		"email": email, "password": "password-tes-123",
	})
	if login.status != http.StatusOK {
		t.Fatalf("login: %d %s", login.status, login.raw)
	}
	assertEditorPayload("login", login.body["user"].(map[string]any))

	profile := getProfile(t, "", userID)
	profileRoles, _ := profile["roles"].([]any)
	if profile["role"] != "author" || len(profileRoles) != 3 ||
		profileRoles[0] != "author" || profileRoles[1] != "editor" ||
		profileRoles[2] != "reader" {
		t.Fatalf("public profile role/roles = %v/%v", profile["role"], profileRoles)
	}

	// Multi-role: once a book exists the member shape is the
	// same — author first, editor kept, reader last.
	makeNovel(t, token, []int{100}, []bool{false})
	me = do(t, "GET", "/api/v1/me", token, nil)
	multi := me.body["user"].(map[string]any)
	roles, _ := multi["roles"].([]any)
	if multi["role"] != "author" || len(roles) != 3 ||
		roles[0] != "author" || roles[1] != "editor" ||
		roles[2] != "reader" {
		t.Fatalf("multi-role /me = role %v roles %v", multi["role"], roles)
	}
}

// The writer Penawaran badge sums pending bids/applications only.
// bid_count/application_count stay all-time totals for listings;
// pending_*_count is the awaiting-decision subset.
func TestPendingBidAndApplicationCounts(t *testing.T) {
	t.Skip("stale Novelovia: fitur warisan ini dimatikan di AKSPEN RUSA (410/dihapus); test integrasi lama tidak lagi sesuai produk")
	setup(t)
	authorToken, _, _ := register(t, "author", "id")
	slug := makeStudioNovel(t, authorToken)

	illustratorToken, _ := makeIllustrator(t)
	illustrator2Token, _ := makeIllustrator(t)
	coverJob := postCoverJob(t, authorToken, slug, 300)
	coverJobID := coverJob["id"].(string)
	for _, tok := range []string{illustratorToken, illustrator2Token} {
		res := do(t, "POST", "/api/v1/cover-jobs/"+coverJobID+"/bids", tok,
			map[string]any{"price_coins": 150, "message": "bisa"})
		if res.status != http.StatusCreated {
			t.Fatalf("cover bid: %d %s", res.status, res.raw)
		}
	}
	if _, err := testPool.Exec(context.Background(),
		`UPDATE cover_bids SET status = 'rejected'
		  WHERE id = (SELECT id FROM cover_bids WHERE job_id = $1 LIMIT 1)`,
		coverJobID); err != nil {
		t.Fatalf("reject one cover bid: %v", err)
	}
	mine := itemsOf(t, do(t, "GET", "/api/v1/cover-jobs?mine=1", authorToken, nil), "jobs")
	if len(mine) != 1 || mine[0]["bid_count"] != float64(2) ||
		mine[0]["pending_bid_count"] != float64(1) {
		t.Fatalf("cover counts = %v, want bid_count 2 pending_bid_count 1", mine)
	}

	voiceToken, _ := makeVoiceActor(t)
	voice2Token, _ := makeVoiceActor(t)
	res := do(t, "POST", "/api/v1/audiobook/jobs", authorToken, map[string]any{
		"novel_slug": slug, "scheme": "direct", "price_coins": 500,
		"chapters_count": 3, "language": "id", "description": "narasi",
	})
	audioJob, _ := res.body["job"].(map[string]any)
	if res.status != http.StatusCreated {
		t.Fatalf("audiobook job: %d %s", res.status, res.raw)
	}
	audioJobID := audioJob["id"].(string)
	for _, tok := range []string{voiceToken, voice2Token} {
		res := do(t, "POST", "/api/v1/audiobook/jobs/"+audioJobID+"/apply", tok,
			map[string]any{"message": "bisa"})
		if res.status != http.StatusCreated {
			t.Fatalf("audiobook apply: %d %s", res.status, res.raw)
		}
	}
	if _, err := testPool.Exec(context.Background(),
		`UPDATE audiobook_applications SET status = 'withdrawn'
		  WHERE id = (SELECT id FROM audiobook_applications WHERE job_id = $1 LIMIT 1)`,
		audioJobID); err != nil {
		t.Fatalf("withdraw one application: %v", err)
	}
	mine = itemsOf(t, do(t, "GET", "/api/v1/audiobook/jobs?mine=1", authorToken, nil), "jobs")
	if len(mine) != 1 || mine[0]["application_count"] != float64(2) ||
		mine[0]["pending_application_count"] != float64(1) {
		t.Fatalf("audio counts = %v, want application_count 2 pending_application_count 1", mine)
	}
}
