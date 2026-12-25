package app

// Unit test validasi ujian materi AKSPEN (000101): quiz, skor,
// praktik/rubrik, jalur badge, progres. Alur DB (attempt,
// award, antrean penilaian) diuji lewat integrasi bila
// TEST_DATABASE_URL tersedia.

import (
	"strings"
	"testing"
)

func validExamQuestions() []akspenQuizQuestion {
	return []akspenQuizQuestion{
		{Question: "Soal satu?", Options: []string{"A", "B", "C"},
			CorrectIndex: intPtr(0)},
		{Question: "Soal dua?", Options: []string{"A", "B"},
			CorrectIndex: intPtr(1)},
		{Question: "Soal tiga?", Options: []string{"A", "B", "C", "D"},
			CorrectIndex: intPtr(2)},
	}
}

func TestAkspenExamValidateQuiz(t *testing.T) {
	if code := validateAkspenQuiz(70, validExamQuestions()); code != "" {
		t.Fatalf("valid quiz rejected: %s", code)
	}
	if code := validateAkspenQuiz(70, []akspenQuizQuestion{}); code != "" {
		t.Fatalf("empty quiz (clear) rejected: %s", code)
	}
	for _, pass := range []int{0, -1, 101} {
		if code := validateAkspenQuiz(pass, validExamQuestions()); code != "invalid_pass_score" {
			t.Fatalf("pass %d: got %q", pass, code)
		}
	}
	cases := []struct {
		name   string
		mutate func([]akspenQuizQuestion)
		code   string
	}{
		{"empty question", func(q []akspenQuizQuestion) {
			q[0].Question = "  "
		}, "invalid_question"},
		{"one option", func(q []akspenQuizQuestion) {
			q[0].Options = []string{"A"}
			q[0].CorrectIndex = intPtr(0)
		}, "invalid_options"},
		{"seven options", func(q []akspenQuizQuestion) {
			q[0].Options = []string{"A", "B", "C", "D", "E", "F", "G"}
		}, "invalid_options"},
		{"duplicate options", func(q []akspenQuizQuestion) {
			q[0].Options = []string{"Sama", "sama", "Beda"}
		}, "invalid_options"},
		{"blank option", func(q []akspenQuizQuestion) {
			q[0].Options = []string{"A", " "}
		}, "invalid_options"},
		{"missing correct", func(q []akspenQuizQuestion) {
			q[0].CorrectIndex = nil
		}, "invalid_correct_index"},
		{"correct out of range", func(q []akspenQuizQuestion) {
			q[0].CorrectIndex = intPtr(3)
		}, "invalid_correct_index"},
		{"correct negative", func(q []akspenQuizQuestion) {
			q[0].CorrectIndex = intPtr(-1)
		}, "invalid_correct_index"},
	}
	for _, tc := range cases {
		questions := validExamQuestions()
		tc.mutate(questions)
		if code := validateAkspenQuiz(70, questions); code != tc.code {
			t.Errorf("%s: got %q want %q", tc.name, code, tc.code)
		}
	}
	// Normalisasi spasi soal/opsi.
	questions := validExamQuestions()
	questions[0].Question = "  Soal satu?  "
	questions[0].Options[0] = " A "
	if code := validateAkspenQuiz(70, questions); code != "" ||
		questions[0].Question != "Soal satu?" ||
		questions[0].Options[0] != "A" {
		t.Fatalf("trim: code=%q q=%+v", code, questions[0])
	}
}

func TestAkspenExamScoreQuiz(t *testing.T) {
	questions := validExamQuestions() // kunci 0,1,2
	correct, total, percent, passed := scoreAkspenQuiz(
		[]int{0, 1, 2}, questions, 70)
	if correct != 3 || total != 3 || percent != 100 || !passed {
		t.Fatalf("all correct: %d/%d %d%% passed=%v",
			correct, total, percent, passed)
	}
	// 2/3 = 66 (lantai), belum lulus di pass 70, lulus di 66.
	correct, _, percent, passed = scoreAkspenQuiz(
		[]int{0, 1, 0}, questions, 70)
	if correct != 2 || percent != 66 || passed {
		t.Fatalf("2/3 pass70: %d %d%% passed=%v", correct, percent, passed)
	}
	if _, _, _, passed = scoreAkspenQuiz(
		[]int{0, 1, 0}, questions, 66); !passed {
		t.Fatal("2/3 at pass 66 should pass")
	}
	if _, _, percent, passed = scoreAkspenQuiz(
		[]int{1, 0, 0}, questions, 1); percent != 0 || passed {
		t.Fatalf("all wrong: %d%% passed=%v", percent, passed)
	}
}

func TestAkspenExamValidateAnswers(t *testing.T) {
	questions := validExamQuestions()
	if code := validateAkspenAnswers([]int{0, 1, 3}, questions); code != "" {
		t.Fatalf("valid answers rejected: %s", code)
	}
	for _, answers := range [][]int{
		{0, 1}, {0, 1, 2, 0}, {0, 2, 0}, {0, -1, 0}, {},
	} {
		if code := validateAkspenAnswers(answers, questions); code != "invalid_answers" {
			t.Errorf("answers %v: got %q", answers, code)
		}
	}
}

func TestAkspenExamValidatePractice(t *testing.T) {
	seed := akspenPractice{
		Enabled: true, Prompt: "Tulis adegan pendek.",
		Rubric: []akspenRubricItem{
			{Label: "Kesesuaian materi", Max: 40},
			{Label: "Kejelasan", Max: 30},
			{Label: "Bahasa", Max: 30},
		},
		MinWords: 100, MaxWords: 400,
	}
	if code := validateAkspenPractice(&seed); code != "" {
		t.Fatalf("seed practice rejected: %s", code)
	}
	disabled := akspenPractice{}
	if code := validateAkspenPractice(&disabled); code != "" ||
		disabled.Rubric == nil {
		t.Fatalf("disabled empty: code=%q rubric=%v", code, disabled.Rubric)
	}
	cases := []struct {
		name   string
		mutate func(*akspenPractice)
		code   string
	}{
		{"enabled no prompt", func(p *akspenPractice) {
			p.Prompt = " "
		}, "invalid_practice"},
		{"enabled no rubric", func(p *akspenPractice) {
			p.Rubric = nil
		}, "invalid_practice"},
		{"enabled no max words", func(p *akspenPractice) {
			p.MinWords, p.MaxWords = 0, 0
		}, "invalid_practice"},
		{"rubric max zero", func(p *akspenPractice) {
			p.Rubric[0].Max = 0
		}, "invalid_rubric"},
		{"rubric duplicate label", func(p *akspenPractice) {
			p.Rubric[1].Label = "bahasa"
		}, "invalid_rubric"},
		{"rubric blank label", func(p *akspenPractice) {
			p.Rubric[0].Label = ""
		}, "invalid_rubric"},
		{"max below min", func(p *akspenPractice) {
			p.MinWords, p.MaxWords = 400, 100
		}, "invalid_word_limits"},
		{"negative min", func(p *akspenPractice) {
			p.MinWords = -1
		}, "invalid_word_limits"},
	}
	for _, tc := range cases {
		p := seed
		p.Rubric = append([]akspenRubricItem{}, seed.Rubric...)
		tc.mutate(&p)
		if code := validateAkspenPractice(&p); code != tc.code {
			t.Errorf("%s: got %q want %q", tc.name, code, tc.code)
		}
	}
}

func TestAkspenExamWordCountAndReviewScores(t *testing.T) {
	if got := countAkspenWords("satu dua\n tiga\t empat  "); got != 4 {
		t.Fatalf("word count: %d", got)
	}
	if got := countAkspenWords("   "); got != 0 {
		t.Fatalf("blank word count: %d", got)
	}
	rubric := []akspenRubricItem{
		{Label: "Kesesuaian materi", Max: 40},
		{Label: "Kejelasan", Max: 30},
		{Label: "Bahasa", Max: 30},
	}
	total, max, code := validateAkspenReviewScores(
		[]int{35, 25, 30}, rubric)
	if code != "" || total != 90 || max != 100 {
		t.Fatalf("scores: total=%d max=%d code=%q", total, max, code)
	}
	for _, scores := range [][]int{{35, 25}, {41, 0, 0}, {-1, 0, 0}, {}} {
		if _, _, code := validateAkspenReviewScores(scores, rubric); code != "invalid_scores" {
			t.Errorf("scores %v: got %q", scores, code)
		}
	}
	if total, max, code := validateAkspenReviewScores(
		[]int{}, nil); code != "" || total != 0 || max != 0 {
		t.Fatalf("empty rubric: %d %d %q", total, max, code)
	}
}

func TestAkspenExamValidateBadgePath(t *testing.T) {
	const uuidA = "11111111-1111-4111-8111-111111111111"
	const uuidB = "22222222-2222-4222-8222-222222222222"
	in := akspenBadgePathInput{
		Name: "Kepenulisan Dasar", Classification: "Kepenulisan",
		Tier: 1, IsActive: true,
		MaterialIDs: []string{uuidA, uuidA, uuidB},
	}
	if code := validateAkspenBadgePathInput(&in); code != "" {
		t.Fatalf("valid path rejected: %s", code)
	}
	if in.Slug != "kepenulisan-dasar" ||
		in.Classification != "kepenulisan" ||
		len(in.MaterialIDs) != 2 {
		t.Fatalf("normalized: %+v", in)
	}
	base := func() akspenBadgePathInput {
		return akspenBadgePathInput{
			Name: "Jalur", Slug: "jalur", Classification: "bahasa",
			Tier: 2, MaterialIDs: []string{},
		}
	}
	cases := []struct {
		name   string
		mutate func(*akspenBadgePathInput)
		code   string
	}{
		{"blank name", func(in *akspenBadgePathInput) {
			in.Name = " "
		}, "invalid_badge_path"},
		{"bad slug", func(in *akspenBadgePathInput) {
			in.Slug = "Jalur Bagus!"
		}, "invalid_badge_path"},
		{"bad classification", func(in *akspenBadgePathInput) {
			in.Classification = "dua kata"
		}, "invalid_classification"},
		{"tier zero", func(in *akspenBadgePathInput) {
			in.Tier = 0
		}, "invalid_badge_path"},
		{"bad type id", func(in *akspenBadgePathInput) {
			bad := "bukan-uuid"
			in.TypeID = &bad
		}, "invalid_material_type"},
		{"bad final id", func(in *akspenBadgePathInput) {
			bad := "bukan-uuid"
			in.FinalMaterialID = &bad
		}, "invalid_final_material"},
		{"bad material id", func(in *akspenBadgePathInput) {
			in.MaterialIDs = []string{"bukan-uuid"}
		}, "invalid_material_ids"},
		{"long description", func(in *akspenBadgePathInput) {
			in.Description = strings.Repeat("a", 1001)
		}, "invalid_badge_path"},
	}
	for _, tc := range cases {
		in := base()
		tc.mutate(&in)
		if code := validateAkspenBadgePathInput(&in); code != tc.code {
			t.Errorf("%s: got %q want %q", tc.name, code, tc.code)
		}
	}
}

func TestAkspenExamBadgeProgress(t *testing.T) {
	for _, tc := range []struct{ done, total, want int }{
		{0, 0, 0}, {0, 4, 0}, {1, 4, 25}, {2, 3, 66},
		{4, 4, 100}, {5, 4, 100},
	} {
		if got := akspenBadgeProgress(tc.done, tc.total); got != tc.want {
			t.Errorf("progress %d/%d: got %d want %d",
				tc.done, tc.total, got, tc.want)
		}
	}
}
