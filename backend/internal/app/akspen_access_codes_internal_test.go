package app

// Unit test hash kode akses (000118): bentuk hash/hint/masker,
// aturan minimal 8 untuk kode baru vs kode lama pendek yang
// tetap diterima registrasi dan tetap bisa di-patch.

import (
	"strings"
	"testing"
)

func TestAccessCodeHashHintMask(t *testing.T) {
	hash := hashAccessCode("AKSPEN-ABCDE-FGHJK")
	if len(hash) != 64 || strings.Contains(hash, "AKSPEN") {
		t.Fatalf("hash shape: %q", hash)
	}
	if hash != hashAccessCode("AKSPEN-ABCDE-FGHJK") ||
		hash == hashAccessCode("AKSPEN-ABCDE-FGHJM") {
		t.Fatal("hash must be deterministic and code-specific")
	}
	if got := accessCodeHint("AKSPEN-ABCDE-FGHJK"); got != "GHJK" {
		t.Fatalf("hint = %q", got)
	}
	// Kode pendek lama: hint hanya 2 karakter.
	if got := accessCodeHint("GRUP1"); got != "P1" {
		t.Fatalf("short hint = %q", got)
	}
	if got := maskedAccessCode("GHJK"); got != "••••GHJK" {
		t.Fatalf("masked = %q", got)
	}
	if got := maskedAccessCode(""); got != "••••" {
		t.Fatalf("masked empty = %q", got)
	}
}

func TestAccessCodeMinLengthNewOnly(t *testing.T) {
	// Registrasi tetap menerima kode lama 4-7 karakter.
	for _, code := range []string{"ABCD", "GRUP-12", "AKSPEN-ABCDE-FGHJK"} {
		if !akspenAccessCodeRe.MatchString(code) {
			t.Errorf("presented %q must stay accepted", code)
		}
	}
	// Kode baru minimal 8.
	for _, code := range []string{"ABCD", "GRUP-12", "ABCDEFG"} {
		if akspenAccessCodeNewRe.MatchString(code) {
			t.Errorf("new %q must be rejected (<8)", code)
		}
	}
	if !akspenAccessCodeNewRe.MatchString("ABCDEFGH") {
		t.Error("new 8-char code must pass")
	}

	// Create/patch-ganti-kode pendek ditolak validate…
	short := &akspenAccessCode{Code: "GRUP-12", codeChanged: true}
	if got := validateAkspenAccessCode(short, true); got != "invalid_access_code_format" {
		t.Fatalf("validate short new = %q", got)
	}
	// …tapi patch label kode lama pendek (kode tidak diganti,
	// Code berisi bentuk termasker dari scan) lolos.
	legacy := &akspenAccessCode{Code: "••••P1", Label: "Grup lama"}
	if got := validateAkspenAccessCode(legacy, false); got != "" {
		t.Fatalf("validate legacy patch = %q", got)
	}
}
