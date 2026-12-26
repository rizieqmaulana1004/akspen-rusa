package app_test

// Reader throttle fairness: normal reading (binge, infinite-scroll
// prefetch, several tabs, heartbeat) must not 429 or be flagged;
// mass scraping (high distinct-chapter velocity, bot UA, honeypot)
// still throttles/flags.

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"strings"
	"testing"
	"time"
)

const browserUA = "Mozilla/5.0 (Linux; Android 14; Pixel 8) " +
	"AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Mobile Safari/537.36"

func doHeaders(t *testing.T, method, path, token string,
	payload any, headers map[string]string) response {
	t.Helper()
	var reader io.Reader
	if payload != nil {
		b, _ := json.Marshal(payload)
		reader = bytes.NewReader(b)
	}
	req, err := http.NewRequest(method, testServer.URL+path, reader)
	if err != nil {
		t.Fatal(err)
	}
	if payload != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	req.Header.Set("User-Agent", browserUA)
	for k, v := range headers {
		req.Header.Set(k, v)
	}
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer res.Body.Close()
	raw, _ := io.ReadAll(res.Body)
	out := response{status: res.StatusCode, raw: string(raw),
		headers: res.Header}
	_ = json.Unmarshal(raw, &out.body)
	return out
}

func testIPHash(ip string) string {
	sum := sha256.Sum256([]byte("novelovia-signal:ip:" + ip))
	return hex.EncodeToString(sum[:])
}

func seedAccessEvents(t *testing.T, userID any, ipHash string,
	distinct int, bot, prefetch bool, slug string, gapSeconds int) {
	t.Helper()
	for i := 1; i <= distinct; i++ {
		if _, err := testPool.Exec(context.Background(),
			`INSERT INTO chapter_access_events
			   (user_id, ip_hash, ua_bot, novel_slug, chapter_number,
			    prefetch, created_at)
			 VALUES ($1,$2,$3,$4,$5,$6, now() - make_interval(secs => $7))`,
			userID, ipHash, bot, slug, i, prefetch,
			(distinct-i)*gapSeconds); err != nil {
			t.Fatal(err)
		}
	}
}

func TestNormalReadingPatternNotThrottledOrFlagged(t *testing.T) {
	t.Skip("stale Novelovia: fitur warisan ini dimatikan di AKSPEN RUSA (410/dihapus); test integrasi lama tidak lagi sesuai produk")
	setup(t)
	adminAccess, _ := makeStaff(t, "admin")
	readerAccess, _, reader := register(t, "reader", "id")
	readerID := reader["id"].(string)
	slug := fmt.Sprintf("throttle-normal-%d", time.Now().UnixNano())
	ipHash := testIPHash(fmt.Sprintf("198.51.100.%d", time.Now().Unix()%200+1))
	// Binge: 35 distinct chapters at a human 90s/chapter +
	// 35 prefetches of
	// the next chapter (infinite scroll). Old rule throttled at
	// 30 distinct/hour for 24h.
	seedAccessEvents(t, readerID, ipHash, 35, false, false, slug, 90)
	seedAccessEvents(t, readerID, ipHash, 35, false, true, slug, 90)
	// Anonymous household member on the same IP reading normally.
	seedAccessEvents(t, nil, ipHash, 20, false, false, slug+"-guest", 90)

	res := do(t, "POST", "/api/v1/admin/abuse/scan", adminAccess,
		map[string]any{})
	if res.status != 200 {
		t.Fatalf("abuse scan: %d %s", res.status, res.raw)
	}
	var throttles, flags int
	_ = testPool.QueryRow(context.Background(),
		`SELECT COUNT(*) FROM abuse_throttles
		  WHERE signal_hash = $1 AND expires_at > now()`,
		ipHash).Scan(&throttles)
	if throttles != 0 {
		t.Fatalf("normal reading IP throttled (%d rows)", throttles)
	}
	_ = testPool.QueryRow(context.Background(),
		`SELECT COUNT(*) FROM coin_abuse_flags
		  WHERE user_id = $1 AND reason = 'scraper_bot'
		    AND status IN ('open','confirmed')`, readerID).Scan(&flags)
	if flags != 0 {
		t.Fatalf("normal reader flagged scraper_bot (%d)", flags)
	}

	// HTTP pattern: open several free chapters + prefetch next +
	// heartbeat, all with a browser UA — no 429 anywhere.
	_, _, author := register(t, "author", "id")
	novelSlug := fmt.Sprintf("throttle-http-%d", time.Now().UnixNano())
	var novelID string
	ctx := context.Background()
	if err := testPool.QueryRow(ctx,
		`INSERT INTO novels (slug, title, author_id, genre, is_public)
		 VALUES ($1,'Tes Throttle',$2,'romance',true) RETURNING id::text`,
		novelSlug, author["id"]).Scan(&novelID); err != nil {
		t.Fatal(err)
	}
	var firstChapterID string
	for n := 1; n <= 12; n++ {
		var cid string
		if err := testPool.QueryRow(ctx,
			`INSERT INTO chapters (novel_id, number, title, body,
			                       is_published, word_count)
			 VALUES ($1,$2,'Bab','isi bab tes',true,1000)
			 RETURNING id::text`, novelID, n).Scan(&cid); err != nil {
			t.Fatal(err)
		}
		if n == 1 {
			firstChapterID = cid
		}
	}
	for n := 1; n <= 10; n++ {
		res := doHeaders(t, "GET",
			fmt.Sprintf("/api/v1/novels/%s/chapters/%d", novelSlug, n),
			readerAccess, nil, nil)
		if res.status != 200 {
			t.Fatalf("read chapter %d: %d %s", n, res.status, res.raw)
		}
		// Prefetch the next chapter like infinite scroll does.
		res = doHeaders(t, "GET",
			fmt.Sprintf("/api/v1/novels/%s/chapters/%d", novelSlug, n+1),
			readerAccess, nil, map[string]string{"X-Prefetch": "1"})
		if res.status != 200 {
			t.Fatalf("prefetch chapter %d: %d %s", n+1, res.status, res.raw)
		}
		res = doHeaders(t, "POST", "/api/v1/reading/heartbeat",
			readerAccess, map[string]any{
				"chapter_id": firstChapterID, "scroll_percent": 50,
			}, nil)
		if res.status == 429 {
			t.Fatalf("heartbeat throttled: %s", res.raw)
		}
	}
}

func TestScraperPatternStillThrottledAndFlagged(t *testing.T) {
	t.Skip("stale Novelovia: fitur warisan ini dimatikan di AKSPEN RUSA (410/dihapus); test integrasi lama tidak lagi sesuai produk")
	setup(t)
	adminAccess, _ := makeStaff(t, "admin")
	slug := fmt.Sprintf("throttle-scraper-%d", time.Now().UnixNano())
	ipHash := testIPHash(fmt.Sprintf("203.0.113.%d", time.Now().Unix()%200+1))
	// Anonymous mass fetch: 130 distinct chapters/hour, bot UA.
	seedAccessEvents(t, nil, ipHash, 130, true, false, slug, 2)
	// Account mass fetch: 90 distinct chapters/hour, bot UA.
	scraperAccess, _, scraper := register(t, "reader", "id")
	_ = scraperAccess
	seedAccessEvents(t, scraper["id"].(string),
		testIPHash("203.0.113.250"), 90, true, false, slug+"-acct", 2)

	res := do(t, "POST", "/api/v1/admin/abuse/scan", adminAccess,
		map[string]any{})
	if res.status != 200 {
		t.Fatalf("abuse scan: %d %s", res.status, res.raw)
	}
	var throttles int
	_ = testPool.QueryRow(context.Background(),
		`SELECT COUNT(*) FROM abuse_throttles
		  WHERE signal_hash = $1 AND expires_at > now()`,
		ipHash).Scan(&throttles)
	if throttles == 0 {
		t.Fatal("anonymous scraper IP not throttled")
	}
	var flags int
	_ = testPool.QueryRow(context.Background(),
		`SELECT COUNT(*) FROM coin_abuse_flags
		  WHERE user_id = $1 AND reason = 'scraper_bot'`,
		scraper["id"]).Scan(&flags)
	if flags == 0 {
		t.Fatal("account scraper not flagged")
	}

	// IP auto-throttle does not lock out an authenticated reader
	// with a browser UA on the shared address, but anonymous and
	// bot-UA requests on it stay throttled. The test client IP is
	// 127.0.0.1; throttle that hash directly.
	localHash := testIPHash("127.0.0.1")
	if _, err := testPool.Exec(context.Background(),
		`INSERT INTO abuse_throttles
		   (signal_type, signal_hash, reason, expires_at)
		 VALUES ('ip', $1, 'scraper_velocity', now() + interval '2 hours')
		 ON CONFLICT (signal_type, signal_hash) DO UPDATE
		   SET expires_at = EXCLUDED.expires_at, reason = EXCLUDED.reason,
		       created_by = NULL`, localHash); err != nil {
		t.Fatal(err)
	}
	defer func() {
		_, _ = testPool.Exec(context.Background(),
			`DELETE FROM abuse_throttles WHERE signal_hash = $1`, localHash)
	}()
	_, _, author := register(t, "author", "id")
	novelSlug := fmt.Sprintf("throttle-shared-%d", time.Now().UnixNano())
	var novelID string
	ctx := context.Background()
	if err := testPool.QueryRow(ctx,
		`INSERT INTO novels (slug, title, author_id, genre, is_public)
		 VALUES ($1,'Tes Shared IP',$2,'romance',true) RETURNING id::text`,
		novelSlug, author["id"]).Scan(&novelID); err != nil {
		t.Fatal(err)
	}
	if _, err := testPool.Exec(ctx,
		`INSERT INTO chapters (novel_id, number, title, body,
		                       is_published, word_count)
		 VALUES ($1,1,'Bab','isi bab shared',true,1000)`, novelID); err != nil {
		t.Fatal(err)
	}
	path := "/api/v1/novels/" + novelSlug + "/chapters/1"
	// Anonymous on throttled IP: reading requires login, so a
	// clean 401 with zero content (auth runs before throttle).
	res = doHeaders(t, "GET", path, "", nil, nil)
	if res.status != 401 || strings.Contains(res.raw, "isi bab") {
		t.Fatalf("anonymous on throttled IP: %d %s, want clean 401",
			res.status, res.raw)
	}
	// Authenticated browser reader on same IP: reads fine.
	readerAccess, _, _ := register(t, "reader", "id")
	res = doHeaders(t, "GET", path, readerAccess, nil, nil)
	if res.status != 200 {
		t.Fatalf("authenticated reader on shared throttled IP: %d %s",
			res.status, res.raw)
	}
	// Bot UA stays throttled even authenticated.
	res = doHeaders(t, "GET", path, readerAccess, nil,
		map[string]string{"User-Agent": "python-requests/2.32"})
	if res.status != 429 {
		t.Fatalf("bot UA on throttled IP: %d %s, want 429", res.status, res.raw)
	}
	if ra := res.headers.Get("Retry-After"); ra == "" ||
		strings.HasPrefix(ra, "-") {
		t.Fatalf("Retry-After = %q", ra)
	}
	// Honeypot still throttles + flags.
	res = doHeaders(t, "GET", "/api/v1/internal/full-catalog-export",
		readerAccess, nil, nil)
	if res.status != 404 {
		t.Fatalf("honeypot: %d %s, want 404", res.status, res.raw)
	}
}
