package app

// Unit test Analisis Admin (000120): validasi pengajuan,
// rubrik/komentar admin, rencana transisi PATCH (draf vs
// publish vs tolak), penyembunyian draf dari member, dan izin
// granular analysis_manage. Alur DB diuji integrasi bila
// TEST_DATABASE_URL tersedia.

import (
	"strings"
	"testing"
)

func validAnalysisInput() akspenAnalysisInput {
	return akspenAnalysisInput{
		Kind: "bab", Mode: "both", Title: "Bab pembuka",
		WorkTitle: "Karya Tes", ChapterTitle: "Bab 1",
		Text:     strings.Repeat("Kalimat pembuka yang cukup panjang. ", 3),
		Note:     "Fokus ke hook.",
		AIResult: "Skor: 70/100",
	}
}

func TestAkspenAnalysisValidateInput(t *testing.T) {
	in := validAnalysisInput()
	if code := validateAkspenAnalysisInput(&in); code != "" {
		t.Fatalf("valid input rejected: %s", code)
	}
	// Judul kosong diisi berurutan bab -> karya -> jenis.
	in = validAnalysisInput()
	in.Title = "  "
	if code := validateAkspenAnalysisInput(&in); code != "" ||
		in.Title != "Bab 1" {
		t.Fatalf("title default chapter: %q %s", in.Title, code)
	}
	in = validAnalysisInput()
	in.Title, in.ChapterTitle, in.WorkTitle = "", "", ""
	if code := validateAkspenAnalysisInput(&in); code != "" ||
		in.Title != "Analisis Bab" {
		t.Fatalf("title default kind: %q %s", in.Title, code)
	}
	cases := []struct {
		name   string
		mutate func(*akspenAnalysisInput)
		code   string
	}{
		{"kind", func(in *akspenAnalysisInput) { in.Kind = "puisi" },
			"invalid_kind"},
		{"mode", func(in *akspenAnalysisInput) { in.Mode = "editor" },
			"invalid_mode"},
		{"title long", func(in *akspenAnalysisInput) {
			in.Title = strings.Repeat("a", 201)
		}, "invalid_analysis_title"},
		{"text short", func(in *akspenAnalysisInput) {
			in.Text = "terlalu pendek"
		}, "invalid_analysis_text"},
		{"text long", func(in *akspenAnalysisInput) {
			in.Text = strings.Repeat("a", akspenAnalysisMaxTextRunes+1)
		}, "invalid_analysis_text"},
		{"note long", func(in *akspenAnalysisInput) {
			in.Note = strings.Repeat("a", 1001)
		}, "invalid_analysis_note"},
		{"ai without result", func(in *akspenAnalysisInput) {
			in.Mode, in.AIResult = "ai", ""
		}, "invalid_ai_result"},
		{"admin with ai result", func(in *akspenAnalysisInput) {
			in.Mode = "admin"
		}, "invalid_ai_result"},
		{"ai result long", func(in *akspenAnalysisInput) {
			in.AIResult = strings.Repeat("a",
				akspenAnalysisMaxAIResultRunes+1)
		}, "invalid_ai_result"},
	}
	for _, tc := range cases {
		in := validAnalysisInput()
		tc.mutate(&in)
		if code := validateAkspenAnalysisInput(&in); code != tc.code {
			t.Errorf("%s: got %q want %q", tc.name, code, tc.code)
		}
	}
	// Mode admin tanpa hasil AI dan mode ai dengan hasil: sah.
	in = validAnalysisInput()
	in.Mode, in.AIResult = "admin", ""
	if code := validateAkspenAnalysisInput(&in); code != "" {
		t.Errorf("admin mode rejected: %s", code)
	}
	in = validAnalysisInput()
	in.Mode = "ai"
	if code := validateAkspenAnalysisInput(&in); code != "" {
		t.Errorf("ai mode rejected: %s", code)
	}
}

func TestAkspenAnalysisValidateRubricAndComments(t *testing.T) {
	rubric := []akspenAnalysisRubricScore{
		{Aspect: "Struktur", Score: 8, Max: 10},
		{Aspect: "Ritme", Score: 0, Max: 10},
	}
	if code := validateAkspenAnalysisRubric(rubric); code != "" {
		t.Fatalf("valid rubric rejected: %s", code)
	}
	for name, bad := range map[string][]akspenAnalysisRubricScore{
		"empty aspect": {{Aspect: " ", Score: 1, Max: 10}},
		"score over":   {{Aspect: "A", Score: 11, Max: 10}},
		"score neg":    {{Aspect: "A", Score: -1, Max: 10}},
		"max zero":     {{Aspect: "A", Score: 0, Max: 0}},
		"duplicate": {
			{Aspect: "Ritme", Score: 1, Max: 10},
			{Aspect: "ritme", Score: 2, Max: 10},
		},
	} {
		if code := validateAkspenAnalysisRubric(bad); code !=
			"invalid_analysis_rubric" {
			t.Errorf("rubric %s: got %q", name, code)
		}
	}
	comments := []akspenAnalysisSectionComment{
		{Quote: "Ia pergi.", Comment: "Hook-nya kuat."},
	}
	if code := validateAkspenAnalysisSectionComments(comments); code != "" {
		t.Fatalf("valid comments rejected: %s", code)
	}
	for name, bad := range map[string][]akspenAnalysisSectionComment{
		"empty quote":   {{Quote: "", Comment: "x"}},
		"empty comment": {{Quote: "x", Comment: " "}},
		"quote long": {{Quote: strings.Repeat("a", 501),
			Comment: "x"}},
	} {
		if code := validateAkspenAnalysisSectionComments(bad); code !=
			"invalid_section_comments" {
			t.Errorf("comments %s: got %q", name, code)
		}
	}
	if akspenAnalysisResultComplete(nil, "", " ", "", nil) {
		t.Error("empty result must not be complete")
	}
	if !akspenAnalysisResultComplete(rubric, "", "", "", nil) ||
		!akspenAnalysisResultComplete(nil, "", "masalah", "", nil) {
		t.Error("filled result must be complete")
	}
}

func TestAkspenAnalysisPatchPlan(t *testing.T) {
	yes, no := true, false
	cases := []struct {
		name        string
		mode        string
		current     string
		published   bool
		requested   string
		publish     *bool
		wantStatus  string
		wantPublish bool
		wantNotify  string
		wantCode    string
	}{
		{"draft save", "admin", "menunggu", false, "", &no,
			"menunggu", false, "", ""},
		{"draft dinilai", "both", "menunggu", false, "dinilai", &no,
			"dinilai", false, "", ""},
		{"publish", "admin", "dinilai", false, "", &yes,
			"selesai", true, "analysis_reviewed", ""},
		{"publish explicit selesai", "admin", "menunggu", false,
			"selesai", &yes, "selesai", true, "analysis_reviewed", ""},
		{"publish conflict", "admin", "menunggu", false, "dinilai",
			&yes, "", false, "", "invalid_status"},
		{"selesai without publish", "admin", "dinilai", false,
			"selesai", &no, "", false, "", "invalid_status"},
		{"edit published", "admin", "selesai", true, "selesai", &no,
			"selesai", true, "", ""},
		{"republish edit no notify", "admin", "selesai", true, "",
			&yes, "selesai", true, "", ""},
		{"reject", "admin", "menunggu", false, "ditolak", nil,
			"ditolak", true, "analysis_rejected", ""},
		{"reject again no notify", "admin", "ditolak", true,
			"ditolak", &no, "ditolak", true, "", ""},
		{"reopen unpublishes", "admin", "selesai", true, "dinilai",
			&no, "dinilai", false, "", ""},
		{"back to queue", "admin", "dinilai", false, "menunggu",
			nil, "menunggu", false, "", ""},
		{"ai mode closed", "ai", "selesai", false, "", &yes,
			"", false, "", "invalid_state"},
		{"unknown status", "admin", "menunggu", false, "pending",
			nil, "", false, "", "invalid_status"},
	}
	for _, tc := range cases {
		status, published, notify, code := akspenAnalysisPatchPlan(
			tc.mode, tc.current, tc.published, tc.requested, tc.publish)
		if code != tc.wantCode || status != tc.wantStatus ||
			published != tc.wantPublish || notify != tc.wantNotify {
			t.Errorf("%s: got (%q,%v,%q,%q) want (%q,%v,%q,%q)",
				tc.name, status, published, notify, code,
				tc.wantStatus, tc.wantPublish, tc.wantNotify,
				tc.wantCode)
		}
	}
}

func TestAkspenAnalysisMemberViewHidesDraft(t *testing.T) {
	reviewer := "admin-1"
	req := akspenAnalysisRequest{
		Status: "dinilai", AdminPublished: false,
		Rubric: []akspenAnalysisRubricScore{
			{Aspect: "Struktur", Score: 8, Max: 10}},
		Strengths: "kuat", Problems: "lemah", Suggestions: "saran",
		SectionComments: []akspenAnalysisSectionComment{
			{Quote: "q", Comment: "c"}},
		ReviewerID: &reviewer,
	}
	req.memberView()
	if len(req.Rubric) != 0 || req.Strengths != "" ||
		req.Problems != "" || req.Suggestions != "" ||
		len(req.SectionComments) != 0 || req.ReviewerID != nil ||
		req.TotalScore != nil || req.MaxScore != nil {
		t.Fatalf("draft leaked to member: %+v", req)
	}
	// Sesudah terbit hasil + total terlihat.
	req.AdminPublished = true
	req.Rubric = []akspenAnalysisRubricScore{
		{Aspect: "Struktur", Score: 8, Max: 10},
		{Aspect: "Ritme", Score: 7, Max: 10},
	}
	req.Strengths = "kuat"
	req.memberView()
	if req.Strengths != "kuat" || req.TotalScore == nil ||
		*req.TotalScore != 15 || req.MaxScore == nil ||
		*req.MaxScore != 20 {
		t.Fatalf("published result hidden: %+v", req)
	}
}

func TestAkspenAnalysisManagePermission(t *testing.T) {
	utama := user{ID: "u", Role: "admin"} // nil = Admin Utama
	superUser := user{ID: "s", Role: "super_admin"}
	biasaKosong := user{ID: "b", Role: "admin", Permissions: []string{}}
	biasaBerizin := user{ID: "b", Role: "admin",
		Permissions: []string{"analysis_manage"}}
	member := user{ID: "m", Role: "author"}
	if !userCan(utama, actionAnalysisManage) ||
		!userCan(superUser, actionAnalysisManage) ||
		!userCan(biasaBerizin, actionAnalysisManage) {
		t.Error("utama/super/berizin must pass analysis_manage")
	}
	if userCan(biasaKosong, actionAnalysisManage) ||
		userCan(member, actionAnalysisManage) {
		t.Error("admin biasa tanpa izin / member must be denied")
	}
	if !grantableToEmployee(actionAnalysisManage) ||
		!knownAdminAction(actionAnalysisManage) {
		t.Error("analysis_manage must be known + grantable")
	}
	if _, ok := validateGrantSet([]string{"analysis_manage"}); !ok {
		t.Error("analysis_manage must validate as grant set")
	}
	if permissionLabels[actionAnalysisManage][0] == "" {
		t.Error("analysis_manage must have a console label")
	}
}
