package app

import (
	"encoding/json"
	"strings"
	"testing"
)

func TestValidateAkspenNovelAdminReview(t *testing.T) {
	valid := func() akspenNovelAdminReviewBody {
		return akspenNovelAdminReviewBody{
			Rubric: []akspenNovelAdminReviewItem{
				{Aspect: " Alur ", Score: 8, Max: 10},
				{Aspect: "Bahasa", Score: 0, Max: 100},
			},
			Strengths: "  Kuat. ",
			Published: true,
		}
	}
	body := valid()
	if code := validateAkspenNovelAdminReview(&body); code != "" {
		t.Fatalf("valid body rejected: %s", code)
	}
	if body.Rubric[0].Aspect != "Alur" || body.Strengths != "Kuat." {
		t.Fatalf("normalisasi spasi gagal: %+v", body)
	}

	// Draf kosong dan published teks-saja / rubrik-saja sah.
	for name, b := range map[string]akspenNovelAdminReviewBody{
		"draft_kosong":   {},
		"published_teks": {Suggestions: "Perbaiki ejaan.", Published: true},
		"published_rubrik": {Published: true, Rubric: []akspenNovelAdminReviewItem{
			{Aspect: "Alur", Score: 5, Max: 5}}},
	} {
		if code := validateAkspenNovelAdminReview(&b); code != "" {
			t.Errorf("%s ditolak: %s", name, code)
		}
		if b.Rubric == nil {
			t.Errorf("%s: rubric nil harus jadi []", name)
		}
	}

	tooMany := valid()
	for len(tooMany.Rubric) <= akspenNovelAdminReviewMaxAspects {
		tooMany.Rubric = append(tooMany.Rubric,
			akspenNovelAdminReviewItem{Aspect: "X", Score: 1, Max: 1})
	}
	longText := valid()
	longText.Problems = strings.Repeat("a",
		akspenNovelAdminReviewMaxTextRunes+1)
	cases := map[string]struct {
		body akspenNovelAdminReviewBody
		code string
	}{
		"published_kosong": {
			akspenNovelAdminReviewBody{Published: true},
			"admin_review_empty"},
		"published_spasi_saja": {
			akspenNovelAdminReviewBody{Published: true, Strengths: "  "},
			"admin_review_empty"},
		"aspek_terlalu_banyak": {tooMany, "invalid_admin_review_rubric"},
		"aspek_kosong": {akspenNovelAdminReviewBody{Rubric: []akspenNovelAdminReviewItem{
			{Aspect: " ", Score: 1, Max: 10}}}, "invalid_admin_review_rubric"},
		"score_melebihi_max": {akspenNovelAdminReviewBody{Rubric: []akspenNovelAdminReviewItem{
			{Aspect: "Alur", Score: 11, Max: 10}}}, "invalid_admin_review_rubric"},
		"score_negatif": {akspenNovelAdminReviewBody{Rubric: []akspenNovelAdminReviewItem{
			{Aspect: "Alur", Score: -1, Max: 10}}}, "invalid_admin_review_rubric"},
		"max_nol": {akspenNovelAdminReviewBody{Rubric: []akspenNovelAdminReviewItem{
			{Aspect: "Alur", Score: 0, Max: 0}}}, "invalid_admin_review_rubric"},
		"max_melebihi_100": {akspenNovelAdminReviewBody{Rubric: []akspenNovelAdminReviewItem{
			{Aspect: "Alur", Score: 0, Max: 101}}}, "invalid_admin_review_rubric"},
		"teks_terlalu_panjang": {longText, "invalid_admin_review_text"},
	}
	for name, tc := range cases {
		b := tc.body
		if code := validateAkspenNovelAdminReview(&b); code != tc.code {
			t.Errorf("%s: code = %q, want %q", name, code, tc.code)
		}
	}

	// Batas tepat 2000 rune (multibyte dihitung rune, bukan byte).
	exact := valid()
	exact.Suggestions = strings.Repeat("é",
		akspenNovelAdminReviewMaxTextRunes)
	if code := validateAkspenNovelAdminReview(&exact); code != "" {
		t.Errorf("teks tepat 2000 rune ditolak: %s", code)
	}
}

func TestAkspenNovelAdminReviewFinalizeAndJSON(t *testing.T) {
	rev := akspenNovelAdminReview{Rubric: []akspenNovelAdminReviewItem{
		{Aspect: "Alur", Score: 8, Max: 10},
		{Aspect: "Bahasa", Score: 17, Max: 20},
	}, Published: true}
	rev.finalize()
	if rev.Total != 25 || rev.MaxTotal != 30 {
		t.Fatalf("total/max_total = %d/%d, want 25/30",
			rev.Total, rev.MaxTotal)
	}
	raw, err := json.Marshal(map[string]any{"admin_review": &rev})
	if err != nil {
		t.Fatal(err)
	}
	for _, want := range []string{`"rubric":[{"aspect":"Alur","score":8,"max":10}`,
		`"total":25`, `"max_total":30`, `"reviewer_name":""`,
		`"published":true`, `"updated_at":`} {
		if !strings.Contains(string(raw), want) {
			t.Errorf("JSON %s tidak memuat %s", raw, want)
		}
	}

	// Tanpa penilaian: kartu dan respons admin sama-sama null,
	// bukan objek kosong / field hilang.
	cardRaw, err := json.Marshal(akspenNovelCard{})
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(string(cardRaw), `"admin_review":null`) {
		t.Errorf("kartu tanpa penilaian harus admin_review null: %s", cardRaw)
	}
	var nilRev *akspenNovelAdminReview
	raw, _ = json.Marshal(map[string]any{"admin_review": nilRev})
	if string(raw) != `{"admin_review":null}` {
		t.Errorf("respons kosong = %s", raw)
	}

	// Rubrik kosong tetap [] dengan total 0/0.
	empty := akspenNovelAdminReview{}
	empty.finalize()
	raw, _ = json.Marshal(&empty)
	if !strings.Contains(string(raw), `"rubric":[]`) ||
		!strings.Contains(string(raw), `"total":0,"max_total":0`) {
		t.Errorf("penilaian teks-saja JSON salah: %s", raw)
	}
}
