package app

import "testing"

func TestNovelIDPathParts(t *testing.T) {
	id := "123e4567-e89b-12d3-a456-426614174000"
	cases := []struct {
		path       string
		prefix     string
		suffix     string
		ok         bool
	}{
		{"/api/v1/novels/" + id, "/api/v1/novels/", "", true},
		{"/api/v1/novels/" + id + "/chapters/3", "/api/v1/novels/", "/chapters/3", true},
		{"/api/v1/novels/" + id + "/like", "/api/v1/novels/", "/like", true},
		{"/api/v1/library/" + id, "/api/v1/library/", "", true},
		{"/api/v1/me/reading-lists/abc/novels/" + id, "/api/v1/me/reading-lists/abc/novels/", "", true},
		{"/api/v1/novels/judul-novel", "", "", false},
		{"/api/v1/novels/judul-novel/chapters/3", "", "", false},
		{"/api/v1/author/novels/" + id, "", "", false},
		{"/api/v1/novels/123", "", "", false},
	}
	for _, c := range cases {
		prefix, gotID, suffix, ok := novelIDPathParts(c.path)
		if ok != c.ok || prefix != c.prefix || suffix != c.suffix {
			t.Errorf("%s: got (%q,%q,%q,%v) want (%q,,%q,%v)",
				c.path, prefix, gotID, suffix, ok, c.prefix, c.suffix, c.ok)
		}
		if ok && gotID != id {
			t.Errorf("%s: id %q", c.path, gotID)
		}
	}
}
