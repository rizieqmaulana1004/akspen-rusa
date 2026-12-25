package app

// Pure tests for the staff console (Batch B): landing flags,
// rejectStaff, dashboard revenue stripping, gateway-secret crypto,
// and the new permission-matrix actions. HTTP-level permission
// tests live in staff_console_test.go (integration).

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestLandingPathAndDecorateUser(t *testing.T) {
	for role, want := range map[string]string{
		"admin": "/admin", "super_admin": "/admin",
		"reader": "/", "author": "/", "": "/",
	} {
		if got := landingPathForRole(role); got != want {
			t.Errorf("landingPathForRole(%q) = %q, want %q", role, got, want)
		}
	}
	staff := decorateUser(user{Role: "admin"})
	if !staff.IsStaff || !staff.ConsoleOnly || staff.LandingPath != "/admin" {
		t.Errorf("staff decorate = %+v", staff)
	}
	reader := decorateUser(user{Role: "reader"})
	if reader.IsStaff || reader.ConsoleOnly || reader.LandingPath != "/" {
		t.Errorf("reader decorate = %+v", reader)
	}
}

func TestRejectStaffMiddleware(t *testing.T) {
	next := http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusOK)
	})
	handler := rejectStaff(next)

	// Anonymous (public catalogue) passes.
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, httptest.NewRequest("GET", "/api/v1/novels", nil))
	if rec.Code != http.StatusOK {
		t.Errorf("anonymous = %d, want 200", rec.Code)
	}
	// Ordinary user passes.
	for _, role := range []string{"reader", "author"} {
		rec = httptest.NewRecorder()
		req := httptest.NewRequest("GET", "/api/v1/novels", nil)
		req = req.WithContext(context.WithValue(req.Context(),
			userCtxKey, decorateUser(user{ID: "u1", Role: role})))
		handler.ServeHTTP(rec, req)
		if rec.Code != http.StatusOK {
			t.Errorf("%s = %d, want 200", role, rec.Code)
		}
	}
	// Staff is closed out with the console pointer.
	for _, role := range []string{"admin", "super_admin"} {
		rec = httptest.NewRecorder()
		req := httptest.NewRequest("GET", "/api/v1/novels", nil)
		req = req.WithContext(context.WithValue(req.Context(),
			userCtxKey, decorateUser(user{ID: "s1", Role: role})))
		handler.ServeHTTP(rec, req)
		if rec.Code != http.StatusForbidden {
			t.Fatalf("%s = %d, want 403", role, rec.Code)
		}
		var body map[string]any
		if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil {
			t.Fatal(err)
		}
		if body["error"] != "staff_console_only" ||
			body["landing_path"] != "/admin" ||
			body["console_only"] != true {
			t.Errorf("%s body = %v", role, body)
		}
	}
}

func TestStripDashboardRevenue(t *testing.T) {
	body := map[string]any{
		"totals": map[string]any{
			"users": float64(3), "orders_paid": float64(2),
			"orders_paid_idr": float64(50000),
		},
		"series_14d": []any{
			map[string]any{"date": "2026-12-15", "registrations": float64(1),
				"orders_paid": float64(1), "revenue_idr": float64(15000)},
		},
		"recent_orders":  []any{map[string]any{"id": "o1"}},
		"recent_reports": []any{},
	}
	stripDashboardRevenue(body)
	raw, _ := json.Marshal(body)
	for _, banned := range []string{
		"orders_paid", "orders_paid_idr", "revenue_idr", "recent_orders",
	} {
		if strings.Contains(string(raw), banned) {
			t.Errorf("stripped dashboard still contains %q: %s", banned, raw)
		}
	}
	if body["revenue_visible"] != false {
		t.Errorf("revenue_visible = %v, want false", body["revenue_visible"])
	}
	totals := body["totals"].(map[string]any)
	if totals["users"] != float64(3) {
		t.Errorf("operational totals must survive: %v", totals)
	}
}

func TestPaymentSecretCrypto(t *testing.T) {
	const key = "test-encryption-key-at-least-32-chars!!"
	const secret = "SB-Mid-server-abcdef123456"
	stored, err := encryptPaymentSecret(key, "midtrans", secret)
	if err != nil {
		t.Fatal(err)
	}
	if strings.Contains(stored, secret) || stored == secret {
		t.Fatal("ciphertext must not contain the plaintext secret")
	}
	got, err := decryptPaymentSecret(key, "midtrans", stored)
	if err != nil || got != secret {
		t.Fatalf("round trip = %q, %v", got, err)
	}
	// Wrong key and wrong provider (AAD) both fail closed.
	if _, err := decryptPaymentSecret(
		"another-key-that-is-also-32-chars-long", "midtrans", stored); err == nil {
		t.Error("wrong key must not decrypt")
	}
	if _, err := decryptPaymentSecret(key, "xendit", stored); err == nil {
		t.Error("wrong provider AAD must not decrypt")
	}
	if maskedSecret(secretLast4(secret)) != "••••3456" {
		t.Errorf("masked = %q", maskedSecret(secretLast4(secret)))
	}
	if maskedSecret("") != "" {
		t.Error("empty last4 must mask to empty")
	}
}

func TestStaffCanConsoleActions(t *testing.T) {
	employeeAllowed := []adminAction{
		actionCoinPackagesRead, actionPlatformSettingsRead,
	}
	ownerOnly := []adminAction{
		actionCoinPackagesManage, actionPlatformSettingsManage,
		actionPaymentConfigManage, actionFinanceRead, actionOrdersRead,
	}
	for _, action := range employeeAllowed {
		if !staffCan("admin", action) || !staffCan("super_admin", action) {
			t.Errorf("%s must allow admin + super_admin", action)
		}
		if staffCan("reader", action) {
			t.Errorf("%s must deny reader", action)
		}
	}
	for _, action := range ownerOnly {
		if staffCan("admin", action) {
			t.Errorf("%s must deny employee admin", action)
		}
		if !staffCan("super_admin", action) {
			t.Errorf("%s must allow super_admin", action)
		}
		if staffCan("author", action) {
			t.Errorf("%s must deny author", action)
		}
	}
}

func TestValidCoinPackage(t *testing.T) {
	good := adminCoinPackage{
		Code: "coins-50", NameID: "50 Koin", NameEN: "50 Coins",
		Coins: 50, PriceIDR: 15000,
	}
	if !validCoinPackage(good) {
		t.Fatal("seed-shaped package must validate")
	}
	for name, mutate := range map[string]func(*adminCoinPackage){
		"bad code":   func(p *adminCoinPackage) { p.Code = "Coins 50!" },
		"zero coins": func(p *adminCoinPackage) { p.Coins = 0 },
		"free":       func(p *adminCoinPackage) { p.PriceIDR = 0 },
		"no name":    func(p *adminCoinPackage) { p.NameID = "" },
	} {
		p := good
		mutate(&p)
		if validCoinPackage(p) {
			t.Errorf("%s must not validate", name)
		}
	}
}
