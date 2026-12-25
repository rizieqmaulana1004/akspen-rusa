package app_test

import (
	"context"
	"fmt"
	"strings"
	"testing"
	"time"
)

// Klaster tuyul satu perangkat di-auto-suspend (akun tertua
// dikecualikan), wifi bersama beda perangkat tidak kena, banding
// masuk, dan admin menandai aman membatalkan suspend.
func TestTuyulClusterAutoSuspendWifiAppeal(t *testing.T) {
	setup(t)
	ctx := context.Background()
	adminAccess, _ := makeStaff(t, "admin")
	suffix := fmt.Sprintf("%d", time.Now().UnixNano()%100000000)

	// --- Klaster tuyul: 5 akun, device_id sama ---
	tuyul := []map[string]any{}
	for i := 0; i < 5; i++ {
		_, _, u := register(t, "reader", "id")
		tuyul = append(tuyul, u)
	}
	deviceHash := strings.Repeat("b", 60) + suffix[len(suffix)-4:]
	for i, u := range tuyul {
		id := u["id"].(string)
		// Akun utama tertua, tuyul dibuat berurutan.
		age := time.Duration(30-i*5) * 24 * time.Hour
		if _, err := testPool.Exec(ctx,
			`UPDATE users SET created_at = now() - $2::interval WHERE id = $1`,
			id, age.String()); err != nil {
			t.Fatal(err)
		}
		if _, err := testPool.Exec(ctx,
			`INSERT INTO user_signals (user_id, signal_type, signal_hash)
			 VALUES ($1, 'device_id', $2) ON CONFLICT DO NOTHING`,
			id, deviceHash); err != nil {
			t.Fatal(err)
		}
		// Check-in berurutan dalam 10 menit (klaim terkoordinasi).
		if _, err := testPool.Exec(ctx,
			`INSERT INTO coin_ledger
			   (user_id, amount, balance_after, kind, idempotency_key, created_at)
			 VALUES ($1, 10, 10, 'checkin', $2, now() - interval '1 hour' + $3::interval)`,
			id, "tuyul-checkin-"+suffix+"-"+id,
			fmt.Sprintf("%d minutes", i)); err != nil {
			t.Fatal(err)
		}
	}
	// Pergantian akun cepat di perangkat sama.
	for i := 0; i < 10; i++ {
		uid := tuyul[i%5]["id"].(string)
		if _, err := testPool.Exec(ctx,
			`INSERT INTO auth_device_events
			   (user_id, kind, device_id_hash, created_at)
			 VALUES ($1, 'login', $2, now() - interval '2 hours' + $3::interval)`,
			uid, deviceHash, fmt.Sprintf("%d minutes", i)); err != nil {
			t.Fatal(err)
		}
	}

	// --- Wifi bersama: 5 akun, IP sama, perangkat berbeda ---
	wifi := []map[string]any{}
	ipHash := strings.Repeat("c", 60) + suffix[len(suffix)-4:]
	for i := 0; i < 5; i++ {
		_, _, u := register(t, "reader", "id")
		wifi = append(wifi, u)
		id := u["id"].(string)
		for _, sig := range [][2]string{
			{"ip", ipHash},
			{"device_id", fmt.Sprintf("%s%04d", strings.Repeat("d", 60), i)},
		} {
			if _, err := testPool.Exec(ctx,
				`INSERT INTO user_signals (user_id, signal_type, signal_hash)
				 VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`,
				id, sig[0], sig[1]); err != nil {
				t.Fatal(err)
			}
		}
		if _, err := testPool.Exec(ctx,
			`INSERT INTO coin_ledger
			   (user_id, amount, balance_after, kind, idempotency_key, created_at)
			 VALUES ($1, 10, 10, 'checkin', $2, now() - interval '1 hour' + $3::interval)`,
			id, "wifi-checkin-"+suffix+"-"+id,
			fmt.Sprintf("%d minutes", i)); err != nil {
			t.Fatal(err)
		}
	}

	res := do(t, "POST", "/api/v1/admin/abuse/scan", adminAccess, map[string]any{})
	if res.status != 200 {
		t.Fatalf("scan: %d %s", res.status, res.raw)
	}
	suspended := func(id string) (bool, bool, bool) {
		var susp, auto, frozen bool
		if err := testPool.QueryRow(ctx,
			`SELECT suspended_at IS NOT NULL, auto_suspended_at IS NOT NULL,
			        earned_frozen_at IS NOT NULL
			   FROM users WHERE id = $1`, id).Scan(&susp, &auto, &frozen); err != nil {
			t.Fatal(err)
		}
		return susp, auto, frozen
	}
	if susp, _, _ := suspended(tuyul[0]["id"].(string)); susp {
		t.Fatal("akun utama tertua ikut ke-suspend")
	}
	for _, u := range tuyul[1:] {
		susp, auto, frozen := suspended(u["id"].(string))
		if !susp || !auto || !frozen {
			t.Fatalf("tuyul %v susp=%v auto=%v frozen=%v", u["email"], susp, auto, frozen)
		}
	}
	for _, u := range wifi {
		if susp, _, _ := suspended(u["id"].(string)); susp {
			t.Fatalf("wifi bersama %v ikut ke-suspend", u["email"])
		}
	}
	// Audit auto-suspend tercatat.
	var audits int
	if err := testPool.QueryRow(ctx,
		`SELECT COUNT(*) FROM admin_audit_log WHERE action = 'abuse.auto_suspend'`,
	).Scan(&audits); err != nil || audits < 4 {
		t.Fatalf("audit auto_suspend = %d err=%v", audits, err)
	}

	// Banding dari akun tuyul tersuspend (form publik + password).
	res = do(t, "POST", "/api/v1/auth/suspension-appeal", "", map[string]any{
		"email":    tuyul[1]["email"],
		"password": "password-tes-123",
		"message":  "Ini perangkat keluarga yang dipakai bersama, mohon ditinjau ulang.",
	})
	if res.status != 201 {
		t.Fatalf("appeal: %d %s", res.status, res.raw)
	}

	// Dashboard klaster: ada klaster auto_suspend + banding.
	res = do(t, "GET", "/api/v1/admin/abuse/clusters", adminAccess, nil)
	if res.status != 200 || !strings.Contains(res.raw, "auto_suspend") ||
		!strings.Contains(res.raw, "perangkat keluarga") {
		t.Fatalf("clusters: %d %s", res.status, res.raw)
	}
	var clusterKey string
	for _, raw := range res.body["clusters"].([]any) {
		c := raw.(map[string]any)
		if c["tier"] == "auto_suspend" {
			clusterKey = c["cluster_key"].(string)
		}
		if c["kind"] == "ip" && c["tier"] != "low" {
			t.Fatalf("klaster IP wifi tier %v, harus low", c["tier"])
		}
	}
	if clusterKey == "" {
		t.Fatal("klaster auto_suspend tidak ditemukan")
	}

	// Admin menandai aman: suspend dibatalkan, earned cair.
	res = do(t, "POST", "/api/v1/admin/abuse/clusters/review", adminAccess,
		map[string]any{
			"cluster_key": clusterKey, "verdict": "shared_wifi",
			"note": "perangkat keluarga bersama, banding diterima",
		})
	if res.status != 200 {
		t.Fatalf("review: %d %s", res.status, res.raw)
	}
	for _, u := range tuyul {
		if susp, _, frozen := suspended(u["id"].(string)); susp || frozen {
			t.Fatalf("setelah tandai aman %v masih susp=%v frozen=%v",
				u["email"], susp, frozen)
		}
	}
}
