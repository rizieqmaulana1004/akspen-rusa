package app

// Distinct-chapter velocity gate (chapter_velocity.go): the fast
// scraper walk must 429 well before 64 chapters, while normal
// reading patterns — binge at reading pace, infinite-scroll
// prefetch, several tabs, re-opens, a household sharing one IP —
// must never be denied. Fake clock, no database: the HTTP suite
// runs with RateLimitDisabled, which disables this gate too.

import (
	"fmt"
	"testing"
	"time"
)

type velocityClock struct{ t time.Time }

func newVelocityTestLimiter() (*chapterVelocityLimiter, *velocityClock) {
	clock := &velocityClock{t: time.Unix(1_700_000_000, 0)}
	l := newChapterVelocityLimiter()
	l.now = func() time.Time { return clock.t }
	return l, clock
}

func chapterKey(n int) string { return fmt.Sprintf("novel/%d", n) }

// The reported hole: 64 fast distinct-chapter requests all
// returned 200. With a browser UA the burst allowance passes
// first, then every further fast request is denied with a
// Retry-After until a token refills.
func TestChapterVelocityScraper64FastDenied(t *testing.T) {
	l, clock := newVelocityTestLimiter()
	allowed, denied := 0, 0
	for n := 1; n <= 64; n++ {
		ok, retry := l.allowChapter("scraper", "203.0.113.9", false, chapterKey(n))
		if ok {
			allowed++
			continue
		}
		denied++
		if retry <= 0 || retry > 10*time.Second {
			t.Fatalf("chapter %d: retry = %v, want (0, 10s]", n, retry)
		}
		clock.t = clock.t.Add(100 * time.Millisecond) // fast walk
	}
	if allowed != 16 || denied != 48 {
		t.Fatalf("64 fast distinct: allowed %d denied %d, want 16/48",
			allowed, denied)
	}
	// Waiting out the refill earns exactly the next chapter:
	// the gate slows a scraper, it does not lock anyone out.
	clock.t = clock.t.Add(10 * time.Second)
	if ok, _ := l.allowChapter("scraper", "203.0.113.9", false, chapterKey(65)); !ok {
		t.Fatal("after 10s refill the next chapter must pass")
	}
}

// Automation UA: much tighter burst, same 64-request walk.
func TestChapterVelocityBotUA64FastDenied(t *testing.T) {
	l, _ := newVelocityTestLimiter()
	allowed := 0
	for n := 1; n <= 64; n++ {
		if ok, _ := l.allowChapter("bot", "203.0.113.10", true, chapterKey(n)); ok {
			allowed++
		}
	}
	if allowed != 5 {
		t.Fatalf("bot UA 64 fast distinct: allowed %d, want 5", allowed)
	}
	// Switching to a browser UA afterwards does not hand back a
	// fresh burst: tokens refill from where the bot bucket left
	// them, they are not reset.
	if ok, _ := l.allowChapter("bot", "203.0.113.10", false, chapterKey(65)); ok {
		t.Fatal("UA switch must not reset the velocity budget")
	}
}

// Normal reading must never be denied: binge at 90s/chapter with
// a next-chapter prefetch before each read (prefetch counts as
// the distinct chapter, the read itself is a free repeat), then
// a several-tabs burst with reloads, then fast infinite scroll
// at one new chapter per 20s.
func TestChapterVelocityNormalReadingAllowed(t *testing.T) {
	l, clock := newVelocityTestLimiter()
	const user, ip = "reader", "198.51.100.7"
	mustAllow := func(n int, what string) {
		t.Helper()
		if ok, retry := l.allowChapter(user, ip, false, chapterKey(n)); !ok {
			t.Fatalf("%s chapter %d denied (retry %v)", what, n, retry)
		}
	}
	// Binge + prefetch: 35 chapters, 90s apart.
	for n := 1; n <= 35; n++ {
		mustAllow(n, "binge read")
		clock.t = clock.t.Add(5 * time.Second)
		mustAllow(n+1, "prefetch next") // distinct, counts once
		clock.t = clock.t.Add(85 * time.Second)
		mustAllow(n+1, "read prefetched") // repeat, free
	}
	// Several tabs at once after a pause: 10 distinct chapters
	// in the same second, each reloaded twice.
	clock.t = clock.t.Add(5 * time.Minute)
	for n := 100; n < 110; n++ {
		mustAllow(n, "tab burst")
		mustAllow(n, "tab reload")
		mustAllow(n, "tab reload")
	}
	// Fast infinite scroll / skimming: a new chapter every 20s
	// sustained for 30 chapters.
	for n := 200; n < 230; n++ {
		clock.t = clock.t.Add(20 * time.Second)
		mustAllow(n, "fast scroll")
	}
	// Re-opening recently read chapters is always free, even in
	// a burst (back/forward navigation, tab re-focus).
	for i := 0; i < 64; i++ {
		mustAllow(200+i%30, "re-open")
	}
}

// A household behind one NAT IP: four readers bingeing at once
// stay under the per-IP budget; ten fresh accounts scraping
// from one IP hit the per-IP burst even though each account is
// individually under its own.
func TestChapterVelocitySharedIP(t *testing.T) {
	l, clock := newVelocityTestLimiter()
	const ip = "198.51.100.20"
	for round := 0; round < 35; round++ {
		for reader := 0; reader < 4; reader++ {
			user := fmt.Sprintf("household-%d", reader)
			if ok, retry := l.allowChapter(user, ip, false,
				chapterKey(round+1)); !ok {
				t.Fatalf("household reader %d chapter %d denied (retry %v)",
					reader, round+1, retry)
			}
		}
		clock.t = clock.t.Add(90 * time.Second)
	}

	l2, _ := newVelocityTestLimiter()
	allowed := 0
	for acct := 0; acct < 10; acct++ {
		for n := 1; n <= 16; n++ {
			user := fmt.Sprintf("farm-%d", acct)
			key := fmt.Sprintf("farm-novel-%d/%d", acct, n)
			if ok, _ := l2.allowChapter(user, ip, false, key); ok {
				allowed++
			}
		}
	}
	if allowed != 45 {
		t.Fatalf("multi-account same-IP walk: allowed %d, want IP burst 45",
			allowed)
	}
}

// A paced scraper that waits out Retry-After is capped by the
// long window: after the first hour it cannot sustain more
// than ~60 distinct chapters/hour with a browser UA.
func TestChapterVelocityPacedScraperCappedHourly(t *testing.T) {
	l, clock := newVelocityTestLimiter()
	allowedSecondHour := 0
	n := 0
	// One attempt every 10s for two hours (the short refill
	// rate); count what the second hour actually serves.
	for step := 0; step < 720; step++ {
		n++
		ok, _ := l.allowChapter("paced", "203.0.113.11", false, chapterKey(n))
		if ok && step >= 360 {
			allowedSecondHour++
		}
		clock.t = clock.t.Add(10 * time.Second)
	}
	if allowedSecondHour > 61 {
		t.Fatalf("paced scraper second hour: %d chapters, want <= 61",
			allowedSecondHour)
	}
	if allowedSecondHour == 0 {
		t.Fatal("paced reader must still make progress, not lock out")
	}
}
