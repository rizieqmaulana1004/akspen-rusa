package app

// Unit tests for area B helpers: schedule normalization, trusted
// proxy client IP, fee split, cover watermark preview.

import (
	"image"
	"image/color"
	"net/http"
	"testing"
	"time"
)

func TestNormalizeChapterSchedule(t *testing.T) {
	now := time.Date(2026, 12, 14, 12, 0, 0, 0, time.UTC)
	future := now.Add(48 * time.Hour)
	past := now.Add(-time.Hour)
	tru, fls := true, false

	// Draft + future schedule (no explicit publish) => scheduled,
	// published_at = go-live.
	got := normalizeChapterSchedule(chapterSchedule{}, nil, true, &future, now)
	if !got.published || got.scheduledAt == nil ||
		!got.scheduledAt.Equal(future) || got.publishedAt == nil ||
		!got.publishedAt.Equal(future) {
		t.Fatalf("draft+future schedule: %+v", got)
	}
	// Explicit draft wins over a future schedule.
	got = normalizeChapterSchedule(
		chapterSchedule{published: true, scheduledAt: &future, publishedAt: &future},
		&fls, true, &future, now)
	if got.published || got.scheduledAt != nil || got.publishedAt != nil {
		t.Fatalf("explicit draft: %+v", got)
	}
	// Past schedule => live now, schedule cleared.
	got = normalizeChapterSchedule(
		chapterSchedule{published: true, scheduledAt: &future, publishedAt: &future},
		nil, true, &past, now)
	if !got.published || got.scheduledAt != nil ||
		got.publishedAt == nil || !got.publishedAt.Equal(now) {
		t.Fatalf("past schedule: %+v", got)
	}
	// Already live: text save keeps original published_at.
	liveAt := now.Add(-24 * time.Hour)
	got = normalizeChapterSchedule(
		chapterSchedule{published: true, publishedAt: &liveAt},
		nil, false, nil, now)
	if got.publishedAt == nil || !got.publishedAt.Equal(liveAt) {
		t.Fatalf("live keep published_at: %+v", got)
	}
	// Draft publish now.
	got = normalizeChapterSchedule(chapterSchedule{}, &tru, false, nil, now)
	if !got.published || got.publishedAt == nil ||
		!got.publishedAt.Equal(now) || got.scheduledAt != nil {
		t.Fatalf("publish now: %+v", got)
	}
}

func TestClientIPTrustedProxy(t *testing.T) {
	req := func(remote, xff string) *http.Request {
		r, _ := http.NewRequest("GET", "/", nil)
		r.RemoteAddr = remote
		if xff != "" {
			r.Header.Set("X-Forwarded-For", xff)
		}
		return r
	}
	// No trusted proxies: XFF ignored (spoof-proof default).
	if got := clientIP(req("203.0.113.9:1234", "1.2.3.4"), nil); got != "203.0.113.9" {
		t.Fatalf("untrusted XFF honoured: %s", got)
	}
	trusted := parseTrustedProxies("127.0.0.1, 10.0.0.0/8")
	// Trusted peer: first untrusted hop from the right is client;
	// spoofed entries to its left are ignored.
	if got := clientIP(req("127.0.0.1:80", "9.9.9.9, 198.51.100.7, 10.0.0.2"),
		trusted); got != "198.51.100.7" {
		t.Fatalf("trusted chain: %s", got)
	}
	// Untrusted peer with trusted config elsewhere: XFF ignored.
	if got := clientIP(req("203.0.113.9:1234", "1.2.3.4"),
		trusted); got != "203.0.113.9" {
		t.Fatalf("untrusted peer: %s", got)
	}
	// Garbage XFF falls back to peer.
	if got := clientIP(req("127.0.0.1:80", "bukan-ip"),
		trusted); got != "127.0.0.1" {
		t.Fatalf("garbage XFF: %s", got)
	}
}

func TestSplitFee30(t *testing.T) {
	worker, fee := splitFee(250, defaultPlatformFeePercent)
	if worker != 175 || fee != 75 || worker+fee != 250 {
		t.Fatalf("splitFee 250@30%% = %d/%d", worker, fee)
	}
	worker, fee = splitFee(5, defaultPlatformFeePercent)
	if worker != 3 || fee != 2 {
		t.Fatalf("splitFee 5@30%% = %d/%d", worker, fee)
	}
	// Legacy snapshot still splits at the old fee.
	worker, fee = splitFee(250, legacyPlatformFeePercent)
	if worker != 225 || fee != 25 {
		t.Fatalf("splitFee legacy = %d/%d", worker, fee)
	}
}

func TestWatermarkPreviewDownscalesAndBands(t *testing.T) {
	src := image.NewRGBA(image.Rect(0, 0, 800, 1200))
	for y := 0; y < 1200; y++ {
		for x := 0; x < 800; x++ {
			src.SetRGBA(x, y, color.RGBA{R: 200, G: 100, B: 50, A: 255})
		}
	}
	out := watermarkPreview(src, 240)
	b := out.Bounds()
	if b.Dx() != 240 || b.Dy() != 360 {
		t.Fatalf("preview size = %dx%d, want 240x360", b.Dx(), b.Dy())
	}
	// Banded pixels differ from the flat source colour.
	changed := 0
	for y := 0; y < b.Dy(); y += 7 {
		for x := 0; x < b.Dx(); x += 7 {
			r, g, bl, _ := out.At(x, y).RGBA()
			if uint8(r>>8) != 200 || uint8(g>>8) != 100 || uint8(bl>>8) != 50 {
				changed++
			}
		}
	}
	if changed == 0 {
		t.Fatal("watermark bands missing")
	}
}
