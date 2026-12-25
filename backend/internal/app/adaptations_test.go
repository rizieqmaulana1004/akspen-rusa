package app

// Unit test fondasi adaptasi (000091): split bagi hasil, cap persen
// penulis per kind, dan state machine negosiasi penawaran. Logika
// murni saja — jalur DB/ledger mengikuti pola unlock existing yang
// sudah teruji di internal/coins + fansart gift.

import "testing"

func TestAdaptationSplit(t *testing.T) {
	cases := []struct {
		price, authorPct          int
		author, platform, creator int
	}{
		// Aturan Rizieq: penulis maks 20, platform 30, pembuat sisa.
		{100, 20, 20, 30, 50},
		{100, 0, 0, 30, 70},   // lisensi publik
		{100, 50, 50, 30, 20}, // translation maks
		{100, 10, 10, 30, 60},
		// Floor: sisa pembulatan ke pembuat, jumlah selalu = harga.
		{10, 20, 2, 3, 5},
		{7, 20, 1, 2, 4},
		{3, 50, 1, 0, 2},
		{1, 20, 0, 0, 1},
		{99, 33, 32, 29, 38},
		// Harga 0/negatif tidak membagi apa pun.
		{0, 20, 0, 0, 0},
		{-5, 20, 0, 0, 0},
		// Persen di luar rentang di-clamp: pembuat tidak pernah
		// negatif walau snapshot lama di atas cap sekarang.
		{100, -10, 0, 30, 70},
		{100, 80, 70, 30, 0},
		{100, 100, 70, 30, 0},
	}
	for _, c := range cases {
		author, platform, creator := adaptationSplit(c.price, c.authorPct)
		if author != c.author || platform != c.platform || creator != c.creator {
			t.Errorf("adaptationSplit(%d, %d) = (%d, %d, %d), want (%d, %d, %d)",
				c.price, c.authorPct, author, platform, creator,
				c.author, c.platform, c.creator)
		}
		if c.price > 0 && author+platform+creator != c.price {
			t.Errorf("adaptationSplit(%d, %d) sum = %d, want %d",
				c.price, c.authorPct, author+platform+creator, c.price)
		}
	}
}

func TestMaxAuthorShareAndKinds(t *testing.T) {
	for kind, want := range map[string]int{
		"audiobook": 20, "comic": 20, "fanfic": 20, "translation": 50,
	} {
		if !validAdaptationKind(kind) {
			t.Errorf("validAdaptationKind(%q) = false", kind)
		}
		if got := maxAuthorShare(kind); got != want {
			t.Errorf("maxAuthorShare(%q) = %d, want %d", kind, got, want)
		}
	}
	for _, kind := range []string{"", "novel", "editor", "Audiobook", "manga"} {
		if validAdaptationKind(kind) {
			t.Errorf("validAdaptationKind(%q) = true, want false", kind)
		}
	}
	// Default lisensi: tertutup, terdaftar di cap kind-nya.
	lic := defaultAdaptationLicense("novel-1", "translation")
	if lic.Enabled || lic.AuthorSharePercent != 50 || lic.MaxAuthorSharePercent != 50 {
		t.Errorf("default translation license = %+v", lic)
	}
	lic = defaultAdaptationLicense("novel-1", "comic")
	if lic.Enabled || lic.AuthorSharePercent != 20 || lic.MaxAuthorSharePercent != 20 {
		t.Errorf("default comic license = %+v", lic)
	}
}

func adaptationIntPtr(n int) *int { return &n }

func TestAdaptationOfferTransition(t *testing.T) {
	// pending: hanya penulis sumber yang bergerak.
	if st, _, _, agreed, ok := adaptationOfferTransition(
		"pending", true, false, "accept", 10, nil, nil); !ok ||
		st != "accepted" || agreed == nil || *agreed != 10 {
		t.Errorf("pending author accept = %q agreed %v ok %v", st, agreed, ok)
	}
	if st, _, _, _, ok := adaptationOfferTransition(
		"pending", true, false, "reject", 10, nil, nil); !ok || st != "rejected" {
		t.Errorf("pending author reject = %q ok %v", st, ok)
	}
	if st, _, counter, _, ok := adaptationOfferTransition(
		"pending", true, false, "counter", 10, nil, adaptationIntPtr(15)); !ok ||
		st != "countered" || counter == nil || *counter != 15 {
		t.Errorf("pending author counter = %q counter %v ok %v", st, counter, ok)
	}
	for _, action := range []string{"accept", "reject", "counter"} {
		if _, _, _, _, ok := adaptationOfferTransition(
			"pending", false, true, action, 10, nil, adaptationIntPtr(5)); ok {
			t.Errorf("pending creator %s should be invalid", action)
		}
	}
	// countered: hanya pembuat yang bergerak; accept mengambil
	// persen counter penulis.
	if st, _, _, agreed, ok := adaptationOfferTransition(
		"countered", false, true, "accept", 10, adaptationIntPtr(15), nil); !ok ||
		st != "accepted" || agreed == nil || *agreed != 15 {
		t.Errorf("countered creator accept = %q agreed %v ok %v", st, agreed, ok)
	}
	if st, proposed, counter, _, ok := adaptationOfferTransition(
		"countered", false, true, "counter", 10, adaptationIntPtr(15), adaptationIntPtr(12)); !ok ||
		st != "pending" || proposed != 12 || counter != nil {
		t.Errorf("countered creator counter = %q proposed %d counter %v ok %v",
			st, proposed, counter, ok)
	}
	if st, _, _, _, ok := adaptationOfferTransition(
		"countered", false, true, "reject", 10, adaptationIntPtr(15), nil); !ok || st != "rejected" {
		t.Errorf("countered creator reject = %q ok %v", st, ok)
	}
	if _, _, _, _, ok := adaptationOfferTransition(
		"countered", true, false, "accept", 10, adaptationIntPtr(15), nil); ok {
		t.Error("countered author accept should be invalid")
	}
	// rejected: pembuat boleh menawar ulang, penulis tidak.
	if st, proposed, _, _, ok := adaptationOfferTransition(
		"rejected", false, true, "counter", 10, nil, adaptationIntPtr(8)); !ok ||
		st != "pending" || proposed != 8 {
		t.Errorf("rejected creator re-offer = %q proposed %d ok %v", st, proposed, ok)
	}
	if _, _, _, _, ok := adaptationOfferTransition(
		"rejected", true, false, "accept", 10, nil, nil); ok {
		t.Error("rejected author accept should be invalid")
	}
	// accepted adalah terminal; counter tanpa persen invalid.
	for _, action := range []string{"accept", "reject", "counter"} {
		if _, _, _, _, ok := adaptationOfferTransition(
			"accepted", true, false, action, 10, nil, adaptationIntPtr(5)); ok {
			t.Errorf("accepted author %s should be invalid", action)
		}
		if _, _, _, _, ok := adaptationOfferTransition(
			"accepted", false, true, action, 10, nil, adaptationIntPtr(5)); ok {
			t.Errorf("accepted creator %s should be invalid", action)
		}
	}
	if _, _, _, _, ok := adaptationOfferTransition(
		"pending", true, false, "counter", 10, nil, nil); ok {
		t.Error("counter without percent should be invalid")
	}
	// Orang luar tidak pernah bisa bergerak.
	if _, _, _, _, ok := adaptationOfferTransition(
		"pending", false, false, "accept", 10, nil, nil); ok {
		t.Error("outsider accept should be invalid")
	}
}

func TestAdaptationPublishBlocked(t *testing.T) {
	if adaptationPublishBlocked(false, "") {
		t.Error("no offer row must not block publishing")
	}
	if adaptationPublishBlocked(true, "accepted") {
		t.Error("accepted offer must not block publishing")
	}
	for _, st := range []string{"pending", "countered", "rejected"} {
		if !adaptationPublishBlocked(true, st) {
			t.Errorf("offer %q must block publishing", st)
		}
	}
}

func TestValidAdaptationPagesAndAudio(t *testing.T) {
	if _, ok := validAdaptationPages(nil); !ok {
		t.Error("absent pages should be valid")
	}
	if _, ok := validAdaptationPages([]byte(`[]`)); !ok {
		t.Error("empty pages should be valid")
	}
	if _, ok := validAdaptationPages([]byte(`["https://cdn.example.com/p1.jpg"]`)); !ok {
		t.Error("https image page should be valid")
	}
	for _, raw := range []string{
		`{"a":1}`, `[123]`, `["javascript:alert(1)"]`,
		`["http://cdn.example.com/p1.jpg"]`, `["/uploads/../secret.jpg"]`,
	} {
		if _, ok := validAdaptationPages([]byte(raw)); ok {
			t.Errorf("pages %s should be invalid", raw)
		}
	}
	for _, raw := range []string{
		"https://cdn.example.com/a.mp3", "/uploads/audio/abc.mp3",
	} {
		if !validAdaptationAudioURL(raw) {
			t.Errorf("audio %q should be valid", raw)
		}
	}
	for _, raw := range []string{
		"javascript:alert(1)", "data:audio/mp3;base64,x",
		"/uploads/../secret", "/etc/passwd", "https://exa mple.com/a.mp3",
	} {
		if validAdaptationAudioURL(raw) {
			t.Errorf("audio %q should be invalid", raw)
		}
	}
}
