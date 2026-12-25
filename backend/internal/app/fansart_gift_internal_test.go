package app

import "testing"

func TestFansartGiftSplit(t *testing.T) {
	// Default Rizieq: platform 30, penulis asal 20, pembuat 50.
	shares := fansartGiftSplit(100, 30, 20, "creator", "author")
	want := map[string]int64{"creator": 50, "novel_author": 20, "platform": 30}
	var total int64
	for _, s := range shares {
		total += s.amount
		if want[s.role] != s.amount {
			t.Fatalf("share %s = %d, want %d (%v)", s.role, s.amount, want[s.role], shares)
		}
	}
	if total != 100 {
		t.Fatalf("total = %d, want 100", total)
	}
	// Pembuat == penulis asal: menyatu 70.
	shares = fansartGiftSplit(100, 30, 20, "same", "same")
	if len(shares) != 2 || shares[0].role != "creator" ||
		shares[0].amount != 70 || shares[0].percent != 70 {
		t.Fatalf("merged split: %v", shares)
	}
	// Pembulatan: sisa ke pembuat, jumlah tetap gross.
	shares = fansartGiftSplit(7, 30, 20, "creator", "author")
	total = 0
	for _, s := range shares {
		total += s.amount
	}
	if total != 7 {
		t.Fatalf("rounding total = %d (%v)", total, shares)
	}
	// Fee+author > 100 tidak membuat pembuat negatif.
	shares = fansartGiftSplit(100, 90, 70, "creator", "author")
	total = 0
	for _, s := range shares {
		if s.amount < 0 {
			t.Fatalf("negative share: %v", shares)
		}
		total += s.amount
	}
	if total != 100 {
		t.Fatalf("capped total = %d (%v)", total, shares)
	}
}
