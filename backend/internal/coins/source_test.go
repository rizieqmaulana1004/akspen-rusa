package coins

import "testing"

// Source registry semantics (000068): QRIS/VA/Google Play are paid
// purchases, AdMob reward is a free ad_reward, unknown sources and
// kind/bucket mismatches fail closed.
func TestSourceRegistry(t *testing.T) {
	paid := []Source{SourceQRIS, SourceVA, SourceEWallet, SourceCard,
		SourceConvenienceStore, SourcePaylater, SourceOther,
		SourceGooglePlay, SourceSandbox}
	for _, s := range paid {
		info, ok := LookupSource(s)
		if !ok {
			t.Fatalf("source %s not registered", s)
		}
		if info.Kind != KindPurchase || info.Class != SourceClassPaid {
			t.Errorf("%s: kind=%s class=%d, want purchase/paid", s, info.Kind, info.Class)
		}
		if got := info.RequiredBucket(50); got != (BucketDelta{Paid: 50}) {
			t.Errorf("%s bucket = %+v, want paid 50 earned 0", s, got)
		}
		if err := ValidateSourceGrant(s, KindPurchase, 50, nil); err != nil {
			t.Errorf("%s valid grant rejected: %v", s, err)
		}
	}
	// Reserved flags: only the two future sources.
	for _, s := range []Source{SourceGooglePlay, SourceAdMobReward} {
		if info, _ := LookupSource(s); !info.Reserved {
			t.Errorf("%s must be marked reserved", s)
		}
	}
	if info, _ := LookupSource(SourceQRIS); info.Reserved {
		t.Error("QRIS is active, not reserved")
	}

	ad, ok := LookupSource(SourceAdMobReward)
	if !ok || ad.Kind != KindAdReward || ad.Class != SourceClassFree {
		t.Fatalf("ADMOB_REWARD = %+v ok=%v, want ad_reward/free", ad, ok)
	}
	if got := ad.RequiredBucket(5); got != (BucketDelta{Free: 5}) {
		t.Errorf("admob bucket = %+v, want free 5 earned 0", got)
	}
	if !validKinds[KindAdReward] || BucketKindPaid(KindAdReward) {
		t.Error("ad_reward must be a valid free-bucket kind")
	}
}

func TestValidateSourceGrantRejects(t *testing.T) {
	cases := []struct {
		name   string
		source Source
		kind   string
		amount int64
		bucket *BucketDelta
	}{
		{"unknown source", "BITCOIN", KindPurchase, 10, nil},
		{"admob as purchase", SourceAdMobReward, KindPurchase, 10, nil},
		{"google play as ad reward", SourceGooglePlay, KindAdReward, 10, nil},
		{"qris as checkin", SourceQRIS, KindCheckin, 10, nil},
		{"negative amount", SourceVA, KindPurchase, -10, nil},
		{"zero amount", SourceVA, KindPurchase, 0, nil},
		{"admob into paid bucket", SourceAdMobReward, KindAdReward, 10,
			&BucketDelta{Paid: 10}},
		{"admob with earned", SourceAdMobReward, KindAdReward, 10,
			&BucketDelta{Free: 10, Earned: 10}},
		{"google play into free bucket", SourceGooglePlay, KindPurchase, 10,
			&BucketDelta{Free: 10}},
		{"purchase with earned", SourceQRIS, KindPurchase, 10,
			&BucketDelta{Paid: 10, Earned: 10}},
	}
	for _, c := range cases {
		if err := ValidateSourceGrant(c.source, c.kind, c.amount, c.bucket); err == nil {
			t.Errorf("%s: accepted, want rejection", c.name)
		}
	}
	// Empty source = legacy/kind-named origin: always allowed.
	if err := ValidateSourceGrant("", KindCheckin, 10, nil); err != nil {
		t.Errorf("empty source rejected: %v", err)
	}
	// Exact required bucket is accepted.
	b := BucketDelta{Free: 5}
	if err := ValidateSourceGrant(SourceAdMobReward, KindAdReward, 5, &b); err != nil {
		t.Errorf("exact admob bucket rejected: %v", err)
	}
}
