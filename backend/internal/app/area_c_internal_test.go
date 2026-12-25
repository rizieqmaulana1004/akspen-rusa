package app

// Unit tests Area C: default visibilitas galeri Pribadi, URL
// unggahan galeri, body limit upload galeri.

import (
	"net/http"
	"strings"
	"testing"
)

func TestNormalizePortfolioDefaultsPrivate(t *testing.T) {
	b := portfolioBody{Title: "Cover", ImageURL: "https://example.com/a.jpg"}
	if !normalizePortfolio(&b) {
		t.Fatal("valid portfolio rejected")
	}
	if b.Visibility != "private" {
		t.Fatalf("visibility = %q, want private", b.Visibility)
	}
	b.Visibility = "public"
	if !normalizePortfolio(&b) || b.Visibility != "public" {
		t.Fatalf("explicit public changed: %+v", b)
	}
	b.Visibility = "semua"
	if normalizePortfolio(&b) {
		t.Fatal("unknown visibility accepted")
	}
}

func TestValidPortfolioImageURL(t *testing.T) {
	uploaded := "/uploads/portfolio/" + strings.Repeat("a", 32) + ".jpg"
	if !validPortfolioImageURL(uploaded) {
		t.Fatal("own upload path rejected")
	}
	for _, bad := range []string{
		"http://example.com/a.jpg",
		"javascript:alert(1)",
		"/uploads/portfolio/../covers/" + strings.Repeat("a", 32) + ".jpg",
		"/uploads/covers/" + strings.Repeat("a", 32) + ".jpg",
		"/uploads/portfolio/" + strings.Repeat("a", 32) + ".svg",
	} {
		if validPortfolioImageURL(bad) {
			t.Fatalf("bad image URL accepted: %s", bad)
		}
	}
}

func TestBodyLimitPortfolioImageUpload(t *testing.T) {
	if got := bodyLimitForPath(http.MethodPost,
		"/api/v1/me/illustrator/portfolio/image"); got != 6<<20 {
		t.Fatalf("portfolio image body limit = %d, want %d", got, 6<<20)
	}
	if got := bodyLimitForPath(http.MethodPost,
		"/api/v1/posts/image"); got != 6<<20 {
		t.Fatalf("post image body limit = %d, want %d", got, 6<<20)
	}
}
