package app_test

// Own-offers integration tests for Studio Ilustrator / Voice Over
// Statistik Tawaran & Penerimaan Job: GET /me/cover-bids and
// GET /me/audiobook-applications (frontend/lib/creatorOffersApi.ts
// consumes {offers:[{id,job_id,status,created_at,updated_at,
// novel:{id,slug,title}}]}). Covers own-only visibility across
// accepted/rejected/withdrawn/pending, decision time in updated_at,
// empty state as [] (never null), and unauthenticated rejection
// matching the sibling /me endpoints.

import (
	"context"
	"strings"
	"testing"
	"time"
)

func offerByID(t *testing.T, offers []map[string]any, id string) map[string]any {
	t.Helper()
	for _, o := range offers {
		if o["id"] == id {
			return o
		}
	}
	t.Fatalf("offer %s missing from %v", id, offers)
	return nil
}

// checkOfferShape asserts the exact fields creatorOffersApi.ts maps,
// plus that updated_at (decision time) is after created_at for a
// decided offer and equal for a still-pending one. Fixtures backdate
// both timestamps before the decision, so a handler that forgot
// updated_at (or a decision path that never bumps it) fails here.
func checkOfferShape(t *testing.T, o map[string]any, jobID, status, slug string) {
	t.Helper()
	if o["job_id"] != jobID || o["status"] != status {
		t.Fatalf("offer = %v, want job %s status %s", o, jobID, status)
	}
	novel, _ := o["novel"].(map[string]any)
	if novel == nil || novel["id"] == "" || novel["id"] == nil ||
		novel["slug"] != slug || novel["title"] != "Studio Novel "+slug {
		t.Fatalf("offer novel = %v, want slug %s", o["novel"], slug)
	}
	created, err1 := time.Parse(time.RFC3339Nano, o["created_at"].(string))
	updated, err2 := time.Parse(time.RFC3339Nano, o["updated_at"].(string))
	if err1 != nil || err2 != nil {
		t.Fatalf("offer times created=%v updated=%v", o["created_at"], o["updated_at"])
	}
	if status == "pending" {
		if !updated.Equal(created) {
			t.Fatalf("pending offer updated_at %v != created_at %v", updated, created)
		}
	} else if !updated.After(created) {
		t.Fatalf("%s offer updated_at %v not after created_at %v (decision time)",
			status, updated, created)
	}
}

func backdateOffers(t *testing.T, table string, ids ...string) {
	t.Helper()
	if _, err := testPool.Exec(context.Background(),
		`UPDATE `+table+` SET created_at = now() - interval '2 days',
		 updated_at = now() - interval '2 days'
		 WHERE id = ANY($1::uuid[])`, ids); err != nil {
		t.Fatalf("backdate %s: %v", table, err)
	}
}

func placeCoverBid(t *testing.T, token, jobID string, price int) string {
	t.Helper()
	res := do(t, "POST", "/api/v1/cover-jobs/"+jobID+"/bids", token,
		map[string]any{"price_coins": price, "message": "gaya anime hangat"})
	bid, _ := res.body["bid"].(map[string]any)
	if res.status != 201 || bid == nil {
		t.Fatalf("place cover bid: %d %s", res.status, res.raw)
	}
	return bid["id"].(string)
}

func TestMyCoverBidsOwnOffersOnly(t *testing.T) {
	t.Skip("stale Novelovia: fitur warisan ini dimatikan di AKSPEN RUSA (410/dihapus); test integrasi lama tidak lagi sesuai produk")
	setup(t)
	authorToken, _, author := register(t, "author", "id")
	illustratorToken, _ := makeIllustrator(t)
	otherToken, _ := makeIllustrator(t)
	plainToken, _, _ := register(t, "reader", "id")

	// Empty state: [] not null, so frontend stats render from zero.
	res := do(t, "GET", "/api/v1/me/cover-bids", illustratorToken, nil)
	if res.status != 200 || !strings.Contains(res.raw, `"offers":[]`) {
		t.Fatalf("empty cover bids: %d %s", res.status, res.raw)
	}
	// Unauthenticated: same rejection as sibling /me/cover-contracts.
	anon := do(t, "GET", "/api/v1/me/cover-bids", "", nil)
	sibling := do(t, "GET", "/api/v1/me/cover-contracts", "", nil)
	if anon.status != 401 || anon.status != sibling.status ||
		anon.body["error"] != sibling.body["error"] {
		t.Fatalf("anon cover bids: %d %s (sibling %d %s)",
			anon.status, anon.raw, sibling.status, sibling.raw)
	}

	slug := makeStudioNovel(t, authorToken)
	fund(t, author["id"].(string), 1000)

	// Job 1: illustrator accepted, other illustrator rejected.
	// Bids stay at/under the tier-0 illustrator rate cap (200).
	job1 := postCoverJob(t, authorToken, slug, 300)["id"].(string)
	acceptedID := placeCoverBid(t, illustratorToken, job1, 200)
	rejectedID := placeCoverBid(t, otherToken, job1, 190)

	// Job 2: illustrator withdraws. Job 3: illustrator still pending.
	job2 := postCoverJob(t, authorToken, slug, 300)["id"].(string)
	withdrawnID := placeCoverBid(t, illustratorToken, job2, 180)
	job3 := postCoverJob(t, authorToken, slug, 300)["id"].(string)
	pendingID := placeCoverBid(t, illustratorToken, job3, 170)

	backdateOffers(t, "cover_bids", acceptedID, rejectedID, withdrawnID, pendingID)
	if res := do(t, "POST", "/api/v1/cover-jobs/"+job1+"/bids/"+acceptedID+"/accept",
		authorToken, map[string]any{}); res.status != 201 {
		t.Fatalf("accept bid: %d %s", res.status, res.raw)
	}
	if res := do(t, "POST", "/api/v1/cover-jobs/"+job2+"/bids/"+withdrawnID+"/withdraw",
		illustratorToken, map[string]any{}); res.status != 200 {
		t.Fatalf("withdraw bid: %d %s", res.status, res.raw)
	}

	offers := itemsOf(t, do(t, "GET", "/api/v1/me/cover-bids", illustratorToken, nil), "offers")
	if len(offers) != 3 {
		t.Fatalf("own cover bids = %d, want 3: %v", len(offers), offers)
	}
	checkOfferShape(t, offerByID(t, offers, acceptedID), job1, "accepted", slug)
	checkOfferShape(t, offerByID(t, offers, withdrawnID), job2, "withdrawn", slug)
	checkOfferShape(t, offerByID(t, offers, pendingID), job3, "pending", slug)
	if got := offerByID(t, offers, acceptedID)["price_coins"]; got != float64(200) {
		t.Fatalf("accepted price_coins = %v, want 200", got)
	}

	// The other illustrator sees only their own rejected bid; the
	// writer and a plain reader (no illustrator role) see none of
	// them — same own-only contract as /me/cover-contracts.
	other := itemsOf(t, do(t, "GET", "/api/v1/me/cover-bids", otherToken, nil), "offers")
	if len(other) != 1 {
		t.Fatalf("other illustrator bids = %v, want only own", other)
	}
	checkOfferShape(t, offerByID(t, other, rejectedID), job1, "rejected", slug)
	for _, tok := range []string{authorToken, plainToken} {
		res := do(t, "GET", "/api/v1/me/cover-bids", tok, nil)
		if res.status != 200 || !strings.Contains(res.raw, `"offers":[]`) {
			t.Fatalf("non-bidder cover bids: %d %s", res.status, res.raw)
		}
	}
}

func postAudiobookJob(t *testing.T, authorToken, slug string) string {
	t.Helper()
	res := do(t, "POST", "/api/v1/audiobook/jobs", authorToken, map[string]any{
		"novel_slug": slug, "scheme": "direct", "price_coins": 500,
		"chapters_count": 3, "language": "id", "description": "narasi hangat",
	})
	job, _ := res.body["job"].(map[string]any)
	if res.status != 201 || job == nil {
		t.Fatalf("post audiobook job: %d %s", res.status, res.raw)
	}
	return job["id"].(string)
}

func applyAudiobook(t *testing.T, token, jobID string) string {
	t.Helper()
	res := do(t, "POST", "/api/v1/audiobook/jobs/"+jobID+"/apply", token,
		map[string]any{"message": "suara saya cocok"})
	app, _ := res.body["application"].(map[string]any)
	if res.status != 201 || app == nil {
		t.Fatalf("apply audiobook: %d %s", res.status, res.raw)
	}
	return app["id"].(string)
}

func TestMyAudiobookApplicationsOwnOffersOnly(t *testing.T) {
	t.Skip("stale Novelovia: fitur warisan ini dimatikan di AKSPEN RUSA (410/dihapus); test integrasi lama tidak lagi sesuai produk")
	setup(t)
	authorToken, _, author := register(t, "author", "id")
	voiceToken, _ := makeVoiceActor(t)
	otherToken, _ := makeVoiceActor(t)
	plainToken, _, _ := register(t, "reader", "id")

	res := do(t, "GET", "/api/v1/me/audiobook-applications", voiceToken, nil)
	if res.status != 200 || !strings.Contains(res.raw, `"offers":[]`) {
		t.Fatalf("empty audiobook applications: %d %s", res.status, res.raw)
	}
	anon := do(t, "GET", "/api/v1/me/audiobook-applications", "", nil)
	sibling := do(t, "GET", "/api/v1/me/audiobook-projects", "", nil)
	if anon.status != 401 || anon.status != sibling.status ||
		anon.body["error"] != sibling.body["error"] {
		t.Fatalf("anon audiobook applications: %d %s (sibling %d %s)",
			anon.status, anon.raw, sibling.status, sibling.raw)
	}

	slug := makeStudioNovel(t, authorToken)
	fund(t, author["id"].(string), 2000)

	job1 := postAudiobookJob(t, authorToken, slug)
	acceptedID := applyAudiobook(t, voiceToken, job1)
	rejectedID := applyAudiobook(t, otherToken, job1)
	job2 := postAudiobookJob(t, authorToken, slug)
	withdrawnID := applyAudiobook(t, voiceToken, job2)
	job3 := postAudiobookJob(t, authorToken, slug)
	pendingID := applyAudiobook(t, voiceToken, job3)

	backdateOffers(t, "audiobook_applications", acceptedID, rejectedID, withdrawnID, pendingID)
	if res := do(t, "POST",
		"/api/v1/audiobook/jobs/"+job1+"/applications/"+acceptedID+"/accept",
		authorToken, map[string]any{}); res.status != 201 {
		t.Fatalf("accept application: %d %s", res.status, res.raw)
	}
	if res := do(t, "POST",
		"/api/v1/audiobook/jobs/"+job2+"/applications/"+withdrawnID+"/withdraw",
		voiceToken, map[string]any{}); res.status != 200 {
		t.Fatalf("withdraw application: %d %s", res.status, res.raw)
	}

	offers := itemsOf(t,
		do(t, "GET", "/api/v1/me/audiobook-applications", voiceToken, nil), "offers")
	if len(offers) != 3 {
		t.Fatalf("own audiobook applications = %d, want 3: %v", len(offers), offers)
	}
	checkOfferShape(t, offerByID(t, offers, acceptedID), job1, "accepted", slug)
	checkOfferShape(t, offerByID(t, offers, withdrawnID), job2, "withdrawn", slug)
	checkOfferShape(t, offerByID(t, offers, pendingID), job3, "pending", slug)

	other := itemsOf(t,
		do(t, "GET", "/api/v1/me/audiobook-applications", otherToken, nil), "offers")
	if len(other) != 1 {
		t.Fatalf("other voice applications = %v, want only own", other)
	}
	checkOfferShape(t, offerByID(t, other, rejectedID), job1, "rejected", slug)
	for _, tok := range []string{authorToken, plainToken} {
		res := do(t, "GET", "/api/v1/me/audiobook-applications", tok, nil)
		if res.status != 200 || !strings.Contains(res.raw, `"offers":[]`) {
			t.Fatalf("non-applicant applications: %d %s", res.status, res.raw)
		}
	}
}
