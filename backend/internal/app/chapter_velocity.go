package app

// Inline distinct-chapter velocity limit for chapter content.
//
// Why this exists: the route rate limit alone (600/min) and the
// hourly abuse detectors (flag-only, periodic scan) let a scraper
// pull 64 chapters back-to-back with every request returning 200.
// Enforcement has to happen on the request path, before the body
// is served — but it must not punish normal reading, which Maulana
// already hit once ("Terlalu cepat" while reading normally).
//
// The signal that separates the two is DISTINCT chapters over
// time, not raw requests:
//   - A chapter is at least 1,000 words. Even skimming dialogue a
//     human needs tens of seconds per chapter; binge reading is
//     ~1 chapter/minute at the extreme.
//   - Infinite scroll loads the next chapter only after the reader
//     scrolled to near the end of the current one (plus a 400ms
//     debounce in the reader), and a next-chapter prefetch is one
//     chapter ahead of the read — both track reading pace.
//   - Several tabs / reloads / back-forward navigation re-open
//     chapters already seen, or burst a handful of distinct
//     chapters once and then stop while the human reads.
//   - A scraper walks many distinct chapters with near-zero gaps,
//     sustained.
//
// So: token buckets over distinct chapters (repeat opens of a
// chapter seen in the last 10 minutes are free), with a burst
// allowance for tabs/flicking and a refill far above reading pace
// but far below scraping pace. Two windows per identity: a short
// bucket stops the fast walk, a long bucket caps the paced walk
// that waits out Retry-After. Bot/automation user-agents get a
// much tighter bucket (a spoofed browser UA still faces the
// normal one). A generous per-IP bucket catches multi-account
// scraping from one address without punishing a household NAT.
// Prefetch requests count as distinct chapters here (the read
// that follows is then a free repeat): exempting them would let
// a scraper evade the whole limit with one header. The hourly
// detectors in abuse.go still exclude prefetch from flagging.
//
// A denial is a short 429 + Retry-After (seconds until the next
// token), never a throttle row or a flag: a reader who flicks
// through too many chapters pauses briefly, nothing more.
//
// In-memory like the route limiter: single instance, resets on
// restart, multiplies per replica. Move to Redis with the rest
// of the limiter before scaling out.

import (
	"math"
	"net/http"
	"strconv"
	"sync"
	"time"
)

type velocityBudget struct {
	burst  float64       // tokens available after a quiet period
	refill time.Duration // time to earn one token back
}

// Budgets, sized against the patterns above:
//   - browser UA: burst 16 distinct chapters at once (tabs +
//     prefetch + flick-hunting), then 1 per 10s sustained
//     (6/min — a 1,000-word chapter per 10s is not reading),
//     and at most ~60/hour sustained.
//   - bot UA: burst 5, then 1 per 30s, ~20/hour sustained. A
//     misclassified legitimate UA still reads, just slowly.
//   - per IP (all accounts, shared NAT): burst 45, 1 per 4s,
//     ~180/hour sustained — several household readers bingeing
//     at once stay well under this.
var (
	chapterVelocityBrowserShort = velocityBudget{burst: 16, refill: 10 * time.Second}
	chapterVelocityBrowserLong  = velocityBudget{burst: 60, refill: time.Minute}
	chapterVelocityBotShort     = velocityBudget{burst: 5, refill: 30 * time.Second}
	chapterVelocityBotLong      = velocityBudget{burst: 20, refill: 3 * time.Minute}
	chapterVelocityIPShort      = velocityBudget{burst: 45, refill: 4 * time.Second}
	chapterVelocityIPLong       = velocityBudget{burst: 180, refill: 20 * time.Second}
)

// chapterSeenWindow: re-opening a chapter served within this
// window costs no token (reload, back/forward, tab re-focus,
// prefetch-then-read).
const chapterSeenWindow = 10 * time.Minute

// maxVelocityKeys bounds limiter memory the same way
// maxRateBuckets does: keys are attacker-influenced (accounts,
// source IPs), so at the cap idle entries are swept and a brand
// new key is refused rather than evicting a live bucket.
const maxVelocityKeys = 100000

type velocityBucket struct {
	shortTokens float64
	longTokens  float64
	lastRefill  time.Time
	lastSeen    time.Time
	seen        map[string]time.Time // chapter key -> last served
}

type chapterVelocityLimiter struct {
	mu      sync.Mutex
	buckets map[string]*velocityBucket
	now     func() time.Time
}

func newChapterVelocityLimiter() *chapterVelocityLimiter {
	return &chapterVelocityLimiter{
		buckets: map[string]*velocityBucket{},
		now:     time.Now,
	}
}

// bucketFor returns the bucket for key, creating it full if the
// cap allows. ok=false means the map is full of live buckets.
func (l *chapterVelocityLimiter) bucketFor(key string, short, long velocityBudget, now time.Time) (*velocityBucket, bool) {
	if b := l.buckets[key]; b != nil {
		return b, true
	}
	if len(l.buckets) >= maxVelocityKeys {
		// Sweep entries idle long enough to be full again and
		// with no fresh seen-chapters; they carry no state.
		for k, b := range l.buckets {
			if now.Sub(b.lastSeen) > chapterSeenWindow {
				delete(l.buckets, k)
			}
		}
		if len(l.buckets) >= maxVelocityKeys {
			return nil, false
		}
	}
	b := &velocityBucket{
		shortTokens: short.burst,
		longTokens:  long.burst,
		lastRefill:  now,
		lastSeen:    now,
		seen:        map[string]time.Time{},
	}
	l.buckets[key] = b
	return b, true
}

func (b *velocityBucket) refill(short, long velocityBudget, now time.Time) {
	elapsed := now.Sub(b.lastRefill)
	if elapsed <= 0 {
		return
	}
	b.shortTokens = math.Min(short.burst,
		b.shortTokens+float64(elapsed)/float64(short.refill))
	b.longTokens = math.Min(long.burst,
		b.longTokens+float64(elapsed)/float64(long.refill))
	b.lastRefill = now
}

// waitFor is how long until this bucket holds a token in both
// windows (0 when it already does).
func (b *velocityBucket) waitFor(short, long velocityBudget) time.Duration {
	var wait time.Duration
	if b.shortTokens < 1 {
		wait = max(wait, time.Duration((1-b.shortTokens)*float64(short.refill)))
	}
	if b.longTokens < 1 {
		wait = max(wait, time.Duration((1-b.longTokens)*float64(long.refill)))
	}
	return wait
}

func (b *velocityBucket) pruneSeen(now time.Time) {
	for k, at := range b.seen {
		if now.Sub(at) > chapterSeenWindow {
			delete(b.seen, k)
		}
	}
}

// allowChapter reports whether serving chapterKey to this user
// from this IP fits the velocity budgets, consuming one token
// from every bucket when it does and none when it does not.
// Repeats of a recently served chapter are always allowed and
// free. retry is the wait until the next token when denied.
func (l *chapterVelocityLimiter) allowChapter(userID, ip string, botUA bool, chapterKey string) (bool, time.Duration) {
	short, long := chapterVelocityBrowserShort, chapterVelocityBrowserLong
	if botUA {
		short, long = chapterVelocityBotShort, chapterVelocityBotLong
	}
	now := l.now()
	l.mu.Lock()
	defer l.mu.Unlock()

	user, ok := l.bucketFor("u:"+userID, short, long, now)
	if !ok {
		return false, time.Minute
	}
	// A bot-UA bucket starts from the tighter budget; if the same
	// account previously read with a browser UA its tokens may
	// exceed the bot burst — clamp so switching UA class never
	// grants more than that class's burst. (The reverse switch
	// only refills at the browser rate from wherever it was.)
	user.shortTokens = math.Min(user.shortTokens, short.burst)
	user.longTokens = math.Min(user.longTokens, long.burst)
	user.refill(short, long, now)
	user.lastSeen = now

	if at, seen := user.seen[chapterKey]; seen && now.Sub(at) <= chapterSeenWindow {
		user.seen[chapterKey] = now
		return true, 0
	}

	ipBucket, ok := l.bucketFor("ip:"+ip, chapterVelocityIPShort, chapterVelocityIPLong, now)
	if !ok {
		return false, time.Minute
	}
	ipBucket.refill(chapterVelocityIPShort, chapterVelocityIPLong, now)
	ipBucket.lastSeen = now

	retry := max(user.waitFor(short, long),
		ipBucket.waitFor(chapterVelocityIPShort, chapterVelocityIPLong))
	if retry > 0 {
		return false, retry
	}
	user.shortTokens--
	user.longTokens--
	ipBucket.shortTokens--
	ipBucket.longTokens--
	user.pruneSeen(now)
	user.seen[chapterKey] = now
	return true, 0
}

// chapterVelocityOK is the handler-side gate: called after the
// paywall/adult checks (only content that would actually be
// served counts — paywall probes never consume budget) and
// before the body is written. Author/staff preview is exempt,
// matching recordChapterAccess. Writes the 429 itself.
func (s *server) chapterVelocityOK(w http.ResponseWriter, r *http.Request, userID, slug string, number int) bool {
	if s.cfg.RateLimitDisabled || s.chapterVelocity == nil {
		return true
	}
	allowed, retry := s.chapterVelocity.allowChapter(
		userID, clientIP(r, trustedProxies()), isBotUA(r.UserAgent()),
		slug+"/"+strconv.Itoa(number))
	if allowed {
		return true
	}
	secs := int(math.Ceil(retry.Seconds()))
	if secs < 1 {
		secs = 1
	}
	w.Header().Set("Retry-After", strconv.Itoa(secs))
	writeError(w, http.StatusTooManyRequests, "rate_limited")
	return false
}
