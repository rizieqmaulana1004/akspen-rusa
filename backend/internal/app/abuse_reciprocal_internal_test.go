package app

import "testing"

// Anti-tuba thresholds: Maulana's ~100-readers-mostly-creators
// case flags; a healthy book with some author friends does not.
func TestReciprocalReadingVerdict(t *testing.T) {
	cases := []struct {
		name string
		m    reciprocalMetrics
		flag bool
	}{
		{"seratus pembaca rata-rata creator", reciprocalMetrics{
			UniqueReaders: 100, CreatorReaders: 85,
			UniqueUnlockers: 60, CreatorUnlockers: 50,
			UnlockCoinsTotal: 600, UnlockCoinsCreators: 500,
			ReciprocalPairs: 12}, true},
		{"pembaca sehat campur", reciprocalMetrics{
			UniqueReaders: 100, CreatorReaders: 10,
			UniqueUnlockers: 60, CreatorUnlockers: 5,
			UnlockCoinsTotal: 600, UnlockCoinsCreators: 50,
			ReciprocalPairs: 2}, false},
		{"kecil tapi timbal-balik rapat", reciprocalMetrics{
			UniqueReaders: 12, CreatorReaders: 9,
			ReciprocalPairs: 6}, true},
		{"penghasilan dari creator", reciprocalMetrics{
			UniqueReaders: 30, CreatorReaders: 12,
			UniqueUnlockers: 12, CreatorUnlockers: 10,
			UnlockCoinsTotal: 120, UnlockCoinsCreators: 110}, true},
		{"terlalu sedikit pembaca", reciprocalMetrics{
			UniqueReaders: 9, CreatorReaders: 9,
			ReciprocalPairs: 9}, false},
		{"creator 60 persen tanpa timbal-balik", reciprocalMetrics{
			UniqueReaders: 25, CreatorReaders: 15}, false},
		{"kosong", reciprocalMetrics{}, false},
	}
	for _, tc := range cases {
		flag, score := reciprocalReadingVerdict(tc.m)
		if flag != tc.flag {
			t.Errorf("%s: flag=%v, want %v", tc.name, flag, tc.flag)
		}
		if flag && (score < 40 || score > 95) {
			t.Errorf("%s: score %d out of range", tc.name, score)
		}
		if !flag && score != 0 {
			t.Errorf("%s: unflagged score %d, want 0", tc.name, score)
		}
	}
	if label := flagReasonLabelID("reciprocal_reading"); label == "" ||
		label == "reciprocal_reading" {
		t.Errorf("reciprocal label missing: %q", label)
	}
}
