package app

import "testing"

// Paket hemat contoh Rizieq: novel 1000 potong 10% = 900, audio
// 2000 potong 50% = 1000, total paket 1900. Masing-masing pihak
// hanya memotong harga babnya sendiri.
func TestBundlePrices(t *testing.T) {
	novelPart, audioPart, total := bundlePrices(1000, 2000, 10, 50)
	if novelPart != 900 || audioPart != 1000 || total != 1900 {
		t.Fatalf("bundlePrices(1000,2000,10,50) = %d/%d/%d, want 900/1000/1900",
			novelPart, audioPart, total)
	}
	// Tanpa potongan = harga penuh masing-masing.
	novelPart, audioPart, total = bundlePrices(1000, 2000, 0, 0)
	if novelPart != 1000 || audioPart != 2000 || total != 3000 {
		t.Fatalf("no discount = %d/%d/%d, want 1000/2000/3000",
			novelPart, audioPart, total)
	}
	// Potongan 100% satu sisi tidak menyentuh sisi lain.
	novelPart, audioPart, total = bundlePrices(1000, 2000, 100, 0)
	if novelPart != 0 || audioPart != 2000 || total != 2000 {
		t.Fatalf("author 100%% = %d/%d/%d, want 0/2000/2000",
			novelPart, audioPart, total)
	}
	// Bab gratis tetap 0 berapa pun potongannya.
	novelPart, audioPart, total = bundlePrices(0, 2000, 10, 50)
	if novelPart != 0 || audioPart != 1000 || total != 1000 {
		t.Fatalf("free novel = %d/%d/%d, want 0/1000/1000",
			novelPart, audioPart, total)
	}
	// Pembulatan: potongan di-floor, harga tidak pernah negatif,
	// persen di luar 0..100 di-clamp.
	if got := bundleDiscountedPrice(7, 10); got != 7 {
		t.Fatalf("bundleDiscountedPrice(7,10) = %d, want 7 (floor 0.7)", got)
	}
	if got := bundleDiscountedPrice(999, 33); got != 670 {
		t.Fatalf("bundleDiscountedPrice(999,33) = %d, want 670", got)
	}
	if got := bundleDiscountedPrice(1000, 150); got != 0 {
		t.Fatalf("clamp >100 = %d, want 0", got)
	}
	if got := bundleDiscountedPrice(1000, -5); got != 1000 {
		t.Fatalf("clamp <0 = %d, want 1000", got)
	}
	if got := bundleDiscountedPrice(0, 50); got != 0 {
		t.Fatalf("free chapter = %d, want 0", got)
	}
}

// Split langganan VO: platform 30%, penulis asli sesuai persen
// lisensi adaptasi audiobook-nya, VO sisanya. Satu adaptasi di
// katalog = sama seperti penjualan audiobook biasa.
func TestVOSubscriptionSplit(t *testing.T) {
	vo, platform, authors := voSubscriptionSplit(1000,
		[]voSubscriptionCatalogEntry{{
			AdaptationID: "a1", SourceNovelID: "n1",
			AuthorID: "author1", AuthorSharePercent: 20, Weight: 3,
		}})
	if vo != 500 || platform != 300 || len(authors) != 1 ||
		authors[0].AuthorID != "author1" || authors[0].Amount != 200 {
		t.Fatalf("split lisensi 20%% = vo %d platform %d authors %+v, "+
			"want 500/300/author1:200", vo, platform, authors)
	}

	// Katalog beberapa penulis: bagian penulis proporsional bobot
	// bab terbit x persen lisensi masing-masing. Harga 1000:
	// A 3/4 katalog x 20% = 150, B 1/4 katalog x 10% = 25,
	// platform 300, VO sisa 525.
	vo, platform, authors = voSubscriptionSplit(1000,
		[]voSubscriptionCatalogEntry{
			{AdaptationID: "a1", SourceNovelID: "n1",
				AuthorID: "authorA", AuthorSharePercent: 20, Weight: 3},
			{AdaptationID: "a2", SourceNovelID: "n2",
				AuthorID: "authorB", AuthorSharePercent: 10, Weight: 1},
		})
	if vo != 525 || platform != 300 || len(authors) != 2 ||
		authors[0].Amount != 150 || authors[1].Amount != 25 {
		t.Fatalf("split katalog = vo %d platform %d authors %+v, "+
			"want 525/300/150/25", vo, platform, authors)
	}

	// Penulis yang sama dari dua adaptasi digabung satu kredit,
	// persen lisensi tiap adaptasi tetap dihormati:
	// 1000 x (1/2 x 20% + 1/2 x 0%) = 100.
	vo, platform, authors = voSubscriptionSplit(1000,
		[]voSubscriptionCatalogEntry{
			{AdaptationID: "a1", SourceNovelID: "n1",
				AuthorID: "authorA", AuthorSharePercent: 20, Weight: 1},
			{AdaptationID: "a2", SourceNovelID: "n2",
				AuthorID: "authorA", AuthorSharePercent: 0, Weight: 1},
		})
	if vo != 600 || platform != 300 || len(authors) != 1 ||
		authors[0].Amount != 100 ||
		len(authors[0].AdaptationIDs) != 1 {
		t.Fatalf("split penulis sama = vo %d platform %d authors %+v, "+
			"want 600/300/satu kredit 100", vo, platform, authors)
	}

	// Tanpa katalog terbit tidak ada penulis yang bisa dibayar:
	// VO menerima sisa setelah platform.
	vo, platform, authors = voSubscriptionSplit(1000, nil)
	if vo != 700 || platform != 300 || len(authors) != 0 {
		t.Fatalf("split katalog kosong = %d/%d/%+v, want 700/300/none",
			vo, platform, authors)
	}

	// Jumlah selalu = harga, platform tepat floor 30%, sisa
	// pembulatan ke VO, tidak ada bagian negatif.
	catalog := []voSubscriptionCatalogEntry{
		{AdaptationID: "a1", SourceNovelID: "n1",
			AuthorID: "authorA", AuthorSharePercent: 15, Weight: 2},
		{AdaptationID: "a2", SourceNovelID: "n2",
			AuthorID: "authorB", AuthorSharePercent: 20, Weight: 1},
	}
	for _, price := range []int64{1, 3, 7, 99, 101, 999, 12345} {
		vo, platform, authors := voSubscriptionSplit(price, catalog)
		total := vo + platform
		for _, author := range authors {
			total += author.Amount
			if author.Amount < 0 {
				t.Fatalf("split %d author negative: %+v", price, author)
			}
		}
		if total != price {
			t.Fatalf("split %d total %d, must sum to price", price, total)
		}
		if vo < 0 || platform < 0 {
			t.Fatalf("split %d negative: %d/%d", price, vo, platform)
		}
		if want := price * 30 / 100; platform != want {
			t.Fatalf("split %d platform = %d, want floor30 %d",
				price, platform, want)
		}
	}
	if vo, platform, authors := voSubscriptionSplit(0, catalog); vo != 0 ||
		platform != 0 || len(authors) != 0 {
		t.Fatalf("split 0 = %d/%d/%+v, want 0/0/none",
			vo, platform, authors)
	}
}

func TestValidVOSubscriptionPlan(t *testing.T) {
	if !validVOSubscriptionPlan(500, 30) {
		t.Fatal("500 coins / 30 days must be valid")
	}
	for _, tc := range [][2]int{
		{0, 30}, {-1, 30}, {maxVOSubscriptionPriceCoins + 1, 30},
		{500, 0}, {500, -1}, {500, maxVOSubscriptionDurationDays + 1},
	} {
		if validVOSubscriptionPlan(tc[0], tc[1]) {
			t.Fatalf("plan %v must be invalid", tc)
		}
	}
	if !validDiscountPercent(0) || !validDiscountPercent(100) ||
		validDiscountPercent(-1) || validDiscountPercent(101) {
		t.Fatal("discount percent bounds wrong")
	}
}
