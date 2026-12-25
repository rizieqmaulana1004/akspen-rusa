package app

import "testing"

// Wifi bersama: banyak akun, IP sama, perangkat berbeda-beda,
// bahkan kompak klaim event yang sama — tidak boleh ditandai
// tinggi apalagi auto-suspend.
func TestClusterSharedWifiNotFlaggedHigh(t *testing.T) {
	in := clusterSignals{
		Accounts: 8, SameIPOnly: true, DistinctDevices: 8,
		CoordinatedClaims: 6, Switches24h: 8,
	}
	score, _ := scoreAccountCluster(in)
	if score >= clusterFlagThreshold {
		t.Fatalf("wifi bersama skor %d, harus di bawah ambang flag %d",
			score, clusterFlagThreshold)
	}
	if tier := clusterTier(score, in); tier != "low" {
		t.Fatalf("wifi bersama tier %q, harus low", tier)
	}
	// IP+UA/browser sama tanpa perangkat sama juga dibatasi.
	if got := riskScoreForShared(map[string]int{"ip": 10, "ip_ua": 10}); got >= 25 {
		t.Fatalf("IP saja skor %d, harus < 25", got)
	}
}

// Keluarga berbagi satu HP tanpa perilaku terkoordinasi: rendah.
func TestClusterFamilySharedDeviceLow(t *testing.T) {
	in := clusterSignals{Accounts: 2, SameDeviceID: true, DistinctDevices: 1}
	score, _ := scoreAccountCluster(in)
	if tier := clusterTier(score, in); tier != "low" {
		t.Fatalf("keluarga satu HP skor %d tier %q, harus low", score, tier)
	}
}

// Nuyul satu perangkat: pergantian cepat + klaim berurutan +
// akun hanya-klaim = sangat tinggi, auto-suspend.
func TestClusterTuyulAutoSuspend(t *testing.T) {
	in := clusterSignals{
		Accounts: 5, SameDeviceID: true, DistinctDevices: 1,
		RapidSwitches: 8, CoordinatedClaims: 5,
		ClaimOnlyAccounts: 4, NewAccounts24h: 4,
	}
	score, reasons := scoreAccountCluster(in)
	if score < clusterAutoSuspendScore {
		t.Fatalf("nuyul skor %d, harus >= %d (%v)", score, clusterAutoSuspendScore, reasons)
	}
	if tier := clusterTier(score, in); tier != "auto_suspend" {
		t.Fatalf("nuyul tier %q, harus auto_suspend", tier)
	}
}

// Perangkat sama + satu pola saja belum cukup auto-suspend:
// masuk review/tahan klaim.
func TestClusterMediumTierReview(t *testing.T) {
	in := clusterSignals{
		Accounts: 3, SameDeviceID: true, DistinctDevices: 1,
		CoordinatedClaims: 3,
	}
	score, _ := scoreAccountCluster(in)
	if tier := clusterTier(score, in); tier != "review" {
		t.Fatalf("sedang skor %d tier %q, harus review", score, tier)
	}
}

// Skor tinggi tanpa perangkat sama tidak pernah auto-suspend.
func TestClusterNoDeviceNoAutoSuspend(t *testing.T) {
	in := clusterSignals{
		Accounts: 6, SameFingerprint: true, DistinctDevices: 6,
		RapidSwitches: 9, CoordinatedClaims: 6, CircularGifts: 2,
		MutualReferrals: 2,
	}
	score, _ := scoreAccountCluster(in)
	if tier := clusterTier(score, in); tier == "auto_suspend" {
		t.Fatalf("tanpa perangkat sama tidak boleh auto_suspend (skor %d)", score)
	}
}
