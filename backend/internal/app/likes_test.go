package app_test

// Novel likes + rating tests (000013): idempotent like/unlike, auth
// required, likes_count/liked_by_me/rating_percent/like_rating in novel
// responses (anonymous vs attributed), null rating at reads = 0, caps,
// seed base_likes backfill range, and sort=rating Wilson ordering
// (9,000/10,000 beats 1/1; reads = 0 last).

import (
	"context"
	"fmt"
	"math"
	"testing"
	"time"
)

// insertLikeTestNovel creates a novel with exact reads/base_likes via
// the pool (the API rightly never lets clients set either) and removes
// it when the test ends so catalogue-count tests stay valid.
func insertLikeTestNovel(t *testing.T, title string, reads, baseLikes int64) string {
	t.Helper()
	slug := fmt.Sprintf("uji-suka-%d", time.Now().UnixNano())
	_, err := testPool.Exec(context.Background(), `
		INSERT INTO novels (slug, title, author_id, genre, language, synopsis,
		                    status, reads_count, base_likes, is_public)
		VALUES ($1, $2,
		        (SELECT id FROM users WHERE email = 'ratna.kumala@novelovia.dev'),
		        'fantasy', 'id', 'novel uji suka', 'ongoing', $3, $4, true)`,
		slug, title, reads, baseLikes)
	if err != nil {
		t.Fatalf("insert test novel: %v", err)
	}
	t.Cleanup(func() {
		_, _ = testPool.Exec(context.Background(),
			`DELETE FROM novels WHERE slug = $1`, slug)
	})
	return slug
}

func novelOf(t *testing.T, res response) map[string]any {
	t.Helper()
	if res.status != 200 {
		t.Fatalf("novel response: %d %s", res.status, res.raw)
	}
	novel, _ := res.body["novel"].(map[string]any)
	if novel == nil {
		t.Fatalf("novel field: %s", res.raw)
	}
	return novel
}

func approx(t *testing.T, novel map[string]any, field string, want float64) {
	t.Helper()
	got, ok := novel[field].(float64)
	if !ok || math.Abs(got-want) > 0.001 {
		t.Fatalf("%s = %v, want %v (%v)", field, novel[field], want, novel["slug"])
	}
}

func TestNovelLikesToggleAndRating(t *testing.T) {
	t.Skip("stale Novelovia: fitur warisan ini dimatikan di AKSPEN RUSA (410/dihapus); test integrasi lama tidak lagi sesuai produk")
	setup(t)
	access, _, _ := register(t, "reader", "id")
	title := fmt.Sprintf("UjiSuka%d", time.Now().UnixNano())
	// 920/1000 = 92% => like_rating 4.6 (Maulana's example).
	slug := insertLikeTestNovel(t, title, 1000, 920)
	likePath := "/api/v1/novels/" + slug + "/like"

	// Anonymous detail: counts + rating present, liked_by_me false.
	novel := novelOf(t, do(t, "GET", "/api/v1/novels/"+slug, "", nil))
	if novel["likes_count"] != float64(920) || novel["liked_by_me"] != false {
		t.Fatalf("anon detail likes: %s", novel)
	}
	approx(t, novel, "rating_percent", 92)
	approx(t, novel, "like_rating", 4.6)

	// Auth required; unknown novel is a clean 404.
	if res := do(t, "POST", likePath, "", nil); res.status != 401 {
		t.Fatalf("like without token: %d, want 401", res.status)
	}
	if res := do(t, "DELETE", likePath, "", nil); res.status != 401 {
		t.Fatalf("unlike without token: %d, want 401", res.status)
	}
	if res := do(t, "POST", "/api/v1/novels/tidak-ada-novel-ini/like", access, nil); res.status != 404 {
		t.Fatalf("like unknown novel: %d %s, want 404", res.status, res.raw)
	}

	// Like: +1 exactly, fresh rating in the response.
	res := do(t, "POST", likePath, access, nil)
	if res.status != 200 || res.body["likes_count"] != float64(921) ||
		res.body["liked_by_me"] != true {
		t.Fatalf("like: %d %s", res.status, res.raw)
	}
	approx(t, res.body, "rating_percent", 92.1)
	approx(t, res.body, "like_rating", 4.61) // 921/1000*5 = 4.605 -> 4.61

	// Idempotent: liking again does not double-count.
	res = do(t, "POST", likePath, access, nil)
	if res.status != 200 || res.body["likes_count"] != float64(921) {
		t.Fatalf("like twice: %d %s", res.status, res.raw)
	}

	// Detail + search list attribute liked_by_me when a token rides
	// along, and stay false anonymously.
	novel = novelOf(t, do(t, "GET", "/api/v1/novels/"+slug, access, nil))
	if novel["liked_by_me"] != true || novel["likes_count"] != float64(921) {
		t.Fatalf("authed detail: %v", novel)
	}
	found := novelsOf(t, do(t, "GET", "/api/v1/novels?q="+title, access, nil))
	if len(found) != 1 || found[0]["liked_by_me"] != true {
		t.Fatalf("search liked_by_me: %v", found)
	}
	found = novelsOf(t, do(t, "GET", "/api/v1/novels?q="+title, "", nil))
	if len(found) != 1 || found[0]["liked_by_me"] != false ||
		found[0]["likes_count"] != float64(921) {
		t.Fatalf("anon search likes: %v", found)
	}
	approx(t, found[0], "like_rating", 4.61)

	// Unlike: back to base; unliking again is a no-op success.
	res = do(t, "DELETE", likePath, access, nil)
	if res.status != 200 || res.body["likes_count"] != float64(920) ||
		res.body["liked_by_me"] != false {
		t.Fatalf("unlike: %d %s", res.status, res.raw)
	}
	res = do(t, "DELETE", likePath, access, nil)
	if res.status != 200 || res.body["likes_count"] != float64(920) {
		t.Fatalf("unlike twice: %d %s", res.status, res.raw)
	}

	// Seed backfill: senja's base_likes land in 55-95% of its reads.
	seed := novelOf(t, do(t, "GET", "/api/v1/novels/senja-di-pelabuhan-sunda", "", nil))
	reads, likes := seed["reads_count"].(float64), seed["likes_count"].(float64)
	if likes < reads*0.55 || likes > reads*0.95+10 {
		t.Fatalf("seed likes %v of reads %v, want 55-95%%", likes, reads)
	}
	approx(t, seed, "like_rating", math.Round(likes/reads*5*100)/100)

	// Reader: chapter content carries the real like + comment counts
	// sejak halaman dibuka (bukan 0 sampai tombol Suka diklik).
	ch := do(t, "GET", "/api/v1/novels/senja-di-pelabuhan-sunda/chapters/1", access, nil)
	if ch.status != 200 {
		t.Fatalf("chapter content: %d %s", ch.status, ch.raw)
	}
	chNovel, _ := ch.body["novel"].(map[string]any)
	if chNovel["likes_count"] != likes {
		t.Fatalf("chapter likes_count = %v, want %v", chNovel["likes_count"], likes)
	}
	if _, ok := chNovel["liked_by_me"].(bool); !ok {
		t.Fatalf("chapter liked_by_me missing: %v", chNovel)
	}
	chChapter, _ := ch.body["chapter"].(map[string]any)
	if _, ok := chChapter["comments_count"].(float64); !ok {
		t.Fatalf("chapter comments_count missing: %v", chChapter)
	}
}

func TestLikeRatingNullAndCap(t *testing.T) {
	t.Skip("stale Novelovia: fitur warisan ini dimatikan di AKSPEN RUSA (410/dihapus); test integrasi lama tidak lagi sesuai produk")
	setup(t)
	access, _, _ := register(t, "reader", "id")

	// reads = 0: rating_percent and like_rating are null, even after a
	// like lands (likes can precede counted reads).
	zeroSlug := insertLikeTestNovel(t, "Uji Suka Nol", 0, 0)
	novel := novelOf(t, do(t, "GET", "/api/v1/novels/"+zeroSlug, "", nil))
	if novel["rating_percent"] != nil || novel["like_rating"] != nil ||
		novel["likes_count"] != float64(0) {
		t.Fatalf("zero-reads novel: %v", novel)
	}
	res := do(t, "POST", "/api/v1/novels/"+zeroSlug+"/like", access, nil)
	if res.status != 200 || res.body["likes_count"] != float64(1) ||
		res.body["rating_percent"] != nil || res.body["like_rating"] != nil {
		t.Fatalf("like zero-reads novel: %d %s", res.status, res.raw)
	}

	// Likes beyond reads cap at 100% / 5.0, never above.
	capSlug := insertLikeTestNovel(t, "Uji Suka Cap", 10, 10)
	res = do(t, "POST", "/api/v1/novels/"+capSlug+"/like", access, nil)
	if res.status != 200 || res.body["likes_count"] != float64(11) {
		t.Fatalf("like capped novel: %d %s", res.status, res.raw)
	}
	approx(t, res.body, "rating_percent", 100)
	approx(t, res.body, "like_rating", 5)
}

func TestSortRatingWilson(t *testing.T) {
	t.Skip("stale Novelovia: fitur warisan ini dimatikan di AKSPEN RUSA (410/dihapus); test integrasi lama tidak lagi sesuai produk")
	setup(t)
	bigSlug := insertLikeTestNovel(t, "Uji Suka Besar", 10000, 9000) // 90%, proven
	tinySlug := insertLikeTestNovel(t, "Uji Suka Kecil", 1, 1)       // 100%, 1 read
	zeroSlug := insertLikeTestNovel(t, "Uji Suka Kosong", 0, 0)      // no reads

	novels := novelsOf(t, do(t, "GET", "/api/v1/novels?sort=rating&limit=100", "", nil))
	index := map[string]int{}
	for i, n := range novels {
		index[n["slug"].(string)] = i
	}
	big, tiny, zero := index[bigSlug], index[tinySlug], index[zeroSlug]
	if !(big < tiny && tiny < zero) {
		t.Fatalf("sort=rating order big=%d tiny=%d zero=%d, want big < tiny < zero",
			big, tiny, zero)
	}
}
