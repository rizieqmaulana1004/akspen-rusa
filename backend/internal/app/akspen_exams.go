package app

// AKSPEN RUSA ujian materi + jalur badge (000101).
//
// Quiz per materi: member membaca soal tanpa kunci jawaban,
// mengirim jawaban, server yang menilai (skor persen lantai,
// lulus bila >= pass_score). Praktik akhir per materi: member
// mengirim tulisan setelah quiz materi itu lulus (bila ada
// quiz), admin menilai per aspek rubrik. Jalur badge: syaratnya
// quiz semua materi published di jalur lulus (materi tanpa soal
// dianggap selesai) plus praktik akhir lulus bila materi final
// published punya praktik aktif; badge diraih sekali dan tidak
// dicabut.
//
// Kontrak API:
//   GET  /akspen-materials/{slug}/quiz            member
//   POST /akspen-materials/{slug}/quiz/submit     member {answers:[int]}
//   GET  /akspen-materials/{slug}/practice        member
//   GET  /akspen-practices                        member (daftar praktik)
//   POST /akspen-materials/{slug}/practice/submit member {body} -> 201
//   GET  /akspen-badge-paths                      publik (optionalAuth)
//   GET/PUT /admin/akspen-materials/{id}/quiz     admin materi
//   GET/PUT /admin/akspen-materials/{id}/practice admin materi
//   GET  /admin/akspen-practice-submissions?status=pending|passed|failed|all
//   POST /admin/akspen-practice-submissions/{id}/review {scores,note,passed}
//   GET/POST /admin/akspen-badge-paths
//   PATCH/DELETE /admin/akspen-badge-paths/{id}
// Admin ujian/praktik = exams_manage, badge = badges_manage
// (Super User + Admin Utama selalu, Admin biasa hanya bila
// diberi izin eksplisit). Dulu numpang izin yang
// sama dengan Studio Materi. Badge profil publik ikut di
// userProfile sebagai field "badges" (lihat profile.go).

import (
	"context"
	"crypto/rand"
	"encoding/binary"
	"encoding/json"
	"errors"
	"net/http"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
)

// akspenExamQuerier dipenuhi *pgxpool.Pool dan pgx.Tx, supaya
// helper yang sama bisa jalan di dalam dan di luar transaksi.
type akspenExamQuerier interface {
	Query(context.Context, string, ...any) (pgx.Rows, error)
	QueryRow(context.Context, string, ...any) pgx.Row
	Exec(context.Context, string, ...any) (pgconn.CommandTag, error)
}

type akspenQuizQuestion struct {
	ID       string   `json:"id,omitempty"`
	Question string   `json:"question"`
	Options  []string `json:"options"`
	// CorrectIndex hanya diisi pada respons admin; respons
	// member selalu nil sehingga kunci tidak pernah bocor.
	CorrectIndex *int `json:"correct_index,omitempty"`
}

type akspenQuiz struct {
	PassScore int                  `json:"pass_score"`
	Questions []akspenQuizQuestion `json:"questions"`
}

type akspenRubricItem struct {
	Label string `json:"label"`
	Max   int    `json:"max"`
}

type akspenPractice struct {
	Enabled  bool               `json:"enabled"`
	Prompt   string             `json:"prompt"`
	Rubric   []akspenRubricItem `json:"rubric"`
	MinWords int                `json:"min_words"`
	MaxWords int                `json:"max_words"`
}

type akspenPracticeSubmission struct {
	ID         string     `json:"id"`
	MaterialID string     `json:"material_id"`
	Body       string     `json:"body"`
	WordCount  int        `json:"word_count"`
	Status     string     `json:"status"` // pending | passed | failed
	Scores     []int      `json:"scores"` // null sebelum dinilai
	TotalScore *int       `json:"total_score"`
	MaxScore   *int       `json:"max_score"`
	Note       string     `json:"note"`
	CreatedAt  time.Time  `json:"created_at"`
	ReviewedAt *time.Time `json:"reviewed_at"`
}

type akspenAdminPracticeSubmission struct {
	ID   string `json:"id"`
	User struct {
		ID          string  `json:"id"`
		DisplayName string  `json:"display_name"`
		Username    *string `json:"username"`
	} `json:"user"`
	Material struct {
		ID    string `json:"id"`
		Slug  string `json:"slug"`
		Title string `json:"title"`
	} `json:"material"`
	Body       string             `json:"body"`
	WordCount  int                `json:"word_count"`
	Status     string             `json:"status"`
	Scores     []int              `json:"scores"`
	TotalScore *int               `json:"total_score"`
	MaxScore   *int               `json:"max_score"`
	Rubric     []akspenRubricItem `json:"rubric"`
	Note       string             `json:"note"`
	CreatedAt  time.Time          `json:"created_at"`
	ReviewedAt *time.Time         `json:"reviewed_at"`
}

type akspenBadgePathMaterial struct {
	ID         string `json:"id"`
	Slug       string `json:"slug"`
	Title      string `json:"title"`
	Status     string `json:"status"`
	HasQuiz    bool   `json:"has_quiz"`
	QuizPassed bool   `json:"quiz_passed"`
}

type akspenBadgePathPractice struct {
	MaterialSlug string `json:"material_slug"`
	// Status kiriman praktik terakhir member untuk materi final:
	// not_started | pending | passed | failed.
	Status string `json:"status"`
}

type akspenBadgePath struct {
	ID              string                    `json:"id"`
	Slug            string                    `json:"slug"`
	Name            string                    `json:"name"`
	Description     string                    `json:"description"`
	TypeID          *string                   `json:"type_id"`
	TypeName        *string                   `json:"type_name"`
	Classification  string                    `json:"classification"`
	Tier            int                       `json:"tier"`
	IsActive        bool                      `json:"is_active"`
	SortOrder       int                       `json:"sort_order"`
	FinalMaterialID *string                   `json:"final_material_id"`
	Materials       []akspenBadgePathMaterial `json:"materials"`
	MaterialIDs     []string                  `json:"material_ids"`
	Practice        *akspenBadgePathPractice  `json:"practice"`
	Earned          bool                      `json:"earned"`
	EarnedAt        *time.Time                `json:"earned_at"`
	ProgressPercent int                       `json:"progress_percent"`
	CreatedAt       time.Time                 `json:"created_at"`
	UpdatedAt       time.Time                 `json:"updated_at"`
}

type akspenNewBadge struct {
	Slug string `json:"slug"`
	Name string `json:"name"`
}

// akspenProfileBadge: satu badge per klasifikasi (tier
// tertinggi) untuk profil publik.
type akspenProfileBadge struct {
	Slug           string    `json:"slug"`
	Name           string    `json:"name"`
	Classification string    `json:"classification"`
	Tier           int       `json:"tier"`
	EarnedAt       time.Time `json:"earned_at"`
}

// ---- Validasi murni (diuji unit) ---------------------------------------

// validateAkspenQuiz memeriksa quiz utuh dari admin dan
// menormalisasi spasi. questions kosong sah (quiz dikosongkan);
// correct_index wajib ada di setiap soal.
// akspenQuizMaxAttemptsPerDay membatasi tebakan kunci lewat
// oracle skor; 20 attempt/hari/materi jauh di atas kebutuhan
// belajar normal.
const akspenQuizMaxAttemptsPerDay = 20

func validateAkspenQuiz(passScore int, questions []akspenQuizQuestion) string {
	if passScore < 1 || passScore > 100 {
		return "invalid_pass_score"
	}
	if len(questions) > 50 {
		return "invalid_question"
	}
	for i := range questions {
		q := &questions[i]
		q.Question = strings.TrimSpace(q.Question)
		if q.Question == "" || utf8.RuneCountInString(q.Question) > 1000 {
			return "invalid_question"
		}
		if len(q.Options) < 2 || len(q.Options) > 6 {
			return "invalid_options"
		}
		seen := map[string]bool{}
		for j := range q.Options {
			q.Options[j] = strings.TrimSpace(q.Options[j])
			if q.Options[j] == "" ||
				utf8.RuneCountInString(q.Options[j]) > 300 {
				return "invalid_options"
			}
			key := strings.ToLower(q.Options[j])
			if seen[key] {
				return "invalid_options"
			}
			seen[key] = true
		}
		if q.CorrectIndex == nil || *q.CorrectIndex < 0 ||
			*q.CorrectIndex >= len(q.Options) {
			return "invalid_correct_index"
		}
	}
	return ""
}

// scoreAkspenQuiz menilai jawaban terhadap kunci. Skor persen
// dibulatkan ke bawah (2/3 = 66), lulus bila >= passScore.
// Pemanggil sudah memastikan len(answers) == len(questions) dan
// tiap jawaban dalam rentang opsinya.
func scoreAkspenQuiz(answers []int, questions []akspenQuizQuestion,
	passScore int) (correct, total, percent int, passed bool) {
	total = len(questions)
	for i, q := range questions {
		if q.CorrectIndex != nil && answers[i] == *q.CorrectIndex {
			correct++
		}
	}
	if total > 0 {
		percent = correct * 100 / total
	}
	return correct, total, percent, total > 0 && percent >= passScore
}

func validateAkspenAnswers(answers []int,
	questions []akspenQuizQuestion) string {
	if len(answers) != len(questions) {
		return "invalid_answers"
	}
	for i, a := range answers {
		if a < 0 || a >= len(questions[i].Options) {
			return "invalid_answers"
		}
	}
	return ""
}

// validateAkspenPractice memeriksa konfigurasi praktik. Saat
// enabled, prompt + rubrik + batas kata wajib masuk akal; saat
// mati konfigurasi boleh kosong tapi yang terisi tetap divalidasi.
func validateAkspenPractice(p *akspenPractice) string {
	p.Prompt = strings.TrimSpace(p.Prompt)
	if utf8.RuneCountInString(p.Prompt) > 2000 {
		return "invalid_practice"
	}
	if p.Rubric == nil {
		p.Rubric = []akspenRubricItem{}
	}
	if len(p.Rubric) > 10 {
		return "invalid_rubric"
	}
	seen := map[string]bool{}
	for i := range p.Rubric {
		item := &p.Rubric[i]
		item.Label = strings.TrimSpace(item.Label)
		if item.Label == "" || utf8.RuneCountInString(item.Label) > 80 ||
			item.Max < 1 || item.Max > 1000 {
			return "invalid_rubric"
		}
		key := strings.ToLower(item.Label)
		if seen[key] {
			return "invalid_rubric"
		}
		seen[key] = true
	}
	if p.MinWords < 0 || p.MinWords > 10000 ||
		p.MaxWords < 0 || p.MaxWords > 20000 ||
		(p.MaxWords > 0 && p.MaxWords < p.MinWords) {
		return "invalid_word_limits"
	}
	if p.Enabled && (p.Prompt == "" || len(p.Rubric) == 0 ||
		p.MaxWords < 1) {
		return "invalid_practice"
	}
	return ""
}

// countAkspenWords menghitung kata dipisah spasi/tab/baris baru
// (unicode whitespace), sama seperti hitungan kasar editor.
func countAkspenWords(body string) int {
	return len(strings.Fields(body))
}

// validateAkspenReviewScores: satu skor per aspek rubrik,
// 0..max aspek itu. Mengembalikan total dan skor maksimum.
func validateAkspenReviewScores(scores []int,
	rubric []akspenRubricItem) (total, max int, code string) {
	if len(scores) != len(rubric) {
		return 0, 0, "invalid_scores"
	}
	for i, s := range scores {
		if s < 0 || s > rubric[i].Max {
			return 0, 0, "invalid_scores"
		}
		total += s
		max += rubric[i].Max
	}
	return total, max, ""
}

type akspenBadgePathInput struct {
	Name            string
	Slug            string
	Description     string
	TypeID          *string
	Classification  string
	Tier            int
	IsActive        bool
	SortOrder       int
	MaterialIDs     []string
	FinalMaterialID *string
}

func validateAkspenBadgePathInput(in *akspenBadgePathInput) string {
	in.Name = strings.TrimSpace(in.Name)
	if in.Name == "" || utf8.RuneCountInString(in.Name) > 120 {
		return "invalid_badge_path"
	}
	in.Slug = strings.TrimSpace(strings.ToLower(in.Slug))
	if in.Slug == "" {
		in.Slug = akspenSlugify(in.Name)
	}
	if !slugRe.MatchString(in.Slug) || len(in.Slug) > 80 {
		return "invalid_badge_path"
	}
	in.Description = strings.TrimSpace(in.Description)
	if utf8.RuneCountInString(in.Description) > 1000 {
		return "invalid_badge_path"
	}
	in.Classification = strings.TrimSpace(strings.ToLower(in.Classification))
	if !slugRe.MatchString(in.Classification) ||
		len(in.Classification) > 60 {
		return "invalid_classification"
	}
	if in.Tier < 1 || in.Tier > 99 ||
		in.SortOrder < -100000 || in.SortOrder > 100000 {
		return "invalid_badge_path"
	}
	if in.TypeID != nil && !uuidRe.MatchString(*in.TypeID) {
		return "invalid_material_type"
	}
	if in.FinalMaterialID != nil &&
		!uuidRe.MatchString(*in.FinalMaterialID) {
		return "invalid_final_material"
	}
	if len(in.MaterialIDs) > 200 {
		return "invalid_material_ids"
	}
	seen := map[string]bool{}
	deduped := in.MaterialIDs[:0]
	for _, id := range in.MaterialIDs {
		id = strings.TrimSpace(id)
		if !uuidRe.MatchString(id) {
			return "invalid_material_ids"
		}
		if !seen[id] {
			seen[id] = true
			deduped = append(deduped, id)
		}
	}
	in.MaterialIDs = deduped
	if in.MaterialIDs == nil {
		in.MaterialIDs = []string{}
	}
	return ""
}

// akspenBadgeProgress: persen lantai dari unit syarat yang
// selesai. Tanpa unit syarat persennya 0 (jalur kosong tidak
// pernah memberi badge, lihat awardAkspenBadges).
func akspenBadgeProgress(done, total int) int {
	if total <= 0 {
		return 0
	}
	if done > total {
		done = total
	}
	return done * 100 / total
}

// ---- Helper DB ----------------------------------------------------------

// akspenPublishedMaterialID: materi published untuk endpoint
// member. Draft/hold/tidak ada semuanya ErrNoRows -> 404, isi
// materi yang belum terbit tidak bocor lewat quiz/praktik.
func akspenPublishedMaterialID(ctx context.Context,
	q akspenExamQuerier, slug string) (string, error) {
	var id string
	err := q.QueryRow(ctx,
		`SELECT id::text FROM akspen_materials
		  WHERE slug = $1 AND status = 'published'
		  AND (scheduled_at IS NULL OR scheduled_at <= now())`, slug).Scan(&id)
	return id, err
}

// loadAkspenQuiz membaca pass_score + soal terurut. Quiz belum
// dikonfigurasi -> pass_score bawaan 70 dan questions kosong
// (pemanggil member menerjemahkannya jadi quiz:null, admin
// tetap dapat objek untuk diedit). includeCorrect hanya untuk
// admin.
func loadAkspenQuiz(ctx context.Context, q akspenExamQuerier,
	materialID string, includeCorrect bool) (akspenQuiz, error) {
	quiz := akspenQuiz{PassScore: 70, Questions: []akspenQuizQuestion{}}
	err := q.QueryRow(ctx,
		`SELECT pass_score FROM akspen_material_quizzes
		  WHERE material_id = $1`, materialID).Scan(&quiz.PassScore)
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		return quiz, err
	}
	rows, err := q.Query(ctx,
		`SELECT id::text, question, options, correct_index
		   FROM akspen_quiz_questions
		  WHERE material_id = $1
		  ORDER BY sort_order, created_at, id`, materialID)
	if err != nil {
		return quiz, err
	}
	defer rows.Close()
	for rows.Next() {
		var question akspenQuizQuestion
		var optionsRaw []byte
		var correct int
		if err := rows.Scan(&question.ID, &question.Question,
			&optionsRaw, &correct); err != nil {
			return quiz, err
		}
		if err := json.Unmarshal(optionsRaw, &question.Options); err != nil {
			return quiz, err
		}
		if question.Options == nil {
			question.Options = []string{}
		}
		if includeCorrect {
			c := correct
			question.CorrectIndex = &c
		}
		quiz.Questions = append(quiz.Questions, question)
	}
	return quiz, rows.Err()
}

// akspenQuizState: apakah materi punya soal, dan riwayat member
// di materi itu. passed = pernah lulus sekali (tidak dicabut
// walau soal/pass_score berubah sesudahnya).
func akspenQuizState(ctx context.Context, q akspenExamQuerier,
	userID, materialID string) (hasQuiz, passed bool, attempts,
	bestScore int, err error) {
	err = q.QueryRow(ctx,
		`SELECT EXISTS (SELECT 1 FROM akspen_quiz_questions
		                 WHERE material_id = $2),
		        COUNT(*), COALESCE(MAX(score_percent), 0),
		        COALESCE(bool_or(passed), false)
		   FROM akspen_quiz_attempts
		  WHERE user_id = $1 AND material_id = $2`,
		userID, materialID).Scan(&hasQuiz, &attempts, &bestScore, &passed)
	return hasQuiz, passed, attempts, bestScore, err
}

func loadAkspenPractice(ctx context.Context, q akspenExamQuerier,
	materialID string) (*akspenPractice, error) {
	var p akspenPractice
	var rubricRaw []byte
	err := q.QueryRow(ctx,
		`SELECT enabled, prompt, rubric, min_words, max_words
		   FROM akspen_material_practice WHERE material_id = $1`,
		materialID).Scan(&p.Enabled, &p.Prompt, &rubricRaw,
		&p.MinWords, &p.MaxWords)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	if err := json.Unmarshal(rubricRaw, &p.Rubric); err != nil {
		return nil, err
	}
	if p.Rubric == nil {
		p.Rubric = []akspenRubricItem{}
	}
	return &p, nil
}

const akspenSubmissionCols = `id::text, material_id::text, body,
	word_count, status, scores, total_score, max_score, note,
	created_at, reviewed_at`

func scanAkspenSubmission(row pgx.Row) (akspenPracticeSubmission, error) {
	var sub akspenPracticeSubmission
	var scoresRaw []byte
	err := row.Scan(&sub.ID, &sub.MaterialID, &sub.Body,
		&sub.WordCount, &sub.Status, &scoresRaw, &sub.TotalScore,
		&sub.MaxScore, &sub.Note, &sub.CreatedAt, &sub.ReviewedAt)
	if err == nil && scoresRaw != nil {
		err = json.Unmarshal(scoresRaw, &sub.Scores)
	}
	return sub, err
}

// awardAkspenBadges memeriksa semua jalur aktif yang belum
// diraih user dan memberi badge yang syaratnya lengkap:
// quiz semua materi published jalur lulus (tanpa soal =
// selesai) + praktik akhir lulus bila materi final published
// punya praktik aktif. Jalur tanpa syarat apa pun tidak pernah
// memberi badge. Mengembalikan badge yang baru diraih saja;
// aman dipanggil berulang/bersamaan (ON CONFLICT DO NOTHING).
func awardAkspenBadges(ctx context.Context, q akspenExamQuerier,
	userID string) ([]akspenNewBadge, error) {
	rows, err := q.Query(ctx,
		`SELECT p.id::text, p.slug, p.name, p.final_material_id::text
		   FROM akspen_badge_paths p
		  WHERE p.is_active
		    AND NOT EXISTS (SELECT 1 FROM akspen_user_badges ub
		                     WHERE ub.user_id = $1 AND ub.path_id = p.id)
		  ORDER BY p.sort_order, p.tier, p.slug`, userID)
	if err != nil {
		return nil, err
	}
	type candidate struct {
		id, slug, name string
		finalID        *string
	}
	candidates := []candidate{}
	for rows.Next() {
		var c candidate
		if err := rows.Scan(&c.id, &c.slug, &c.name, &c.finalID); err != nil {
			rows.Close()
			return nil, err
		}
		candidates = append(candidates, c)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return nil, err
	}

	awarded := []akspenNewBadge{}
	for _, c := range candidates {
		var totalMaterials, unfinished int
		err := q.QueryRow(ctx,
			`SELECT COUNT(*),
			        COUNT(*) FILTER (WHERE
			          EXISTS (SELECT 1 FROM akspen_quiz_questions qq
			                   WHERE qq.material_id = bpm.material_id)
			          AND NOT EXISTS (
			            SELECT 1 FROM akspen_quiz_attempts qa
			             WHERE qa.user_id = $2
			               AND qa.material_id = bpm.material_id
			               AND qa.passed))
			   FROM akspen_badge_path_materials bpm
			   JOIN akspen_materials m ON m.id = bpm.material_id
			  WHERE bpm.path_id = $1 AND m.status = 'published'
			  AND (m.scheduled_at IS NULL OR m.scheduled_at <= now())`,
			c.id, userID).Scan(&totalMaterials, &unfinished)
		if err != nil {
			return nil, err
		}
		practiceRequired, practicePassed := false, false
		if c.finalID != nil {
			err := q.QueryRow(ctx,
				`SELECT EXISTS (
				          SELECT 1 FROM akspen_material_practice pr
				          JOIN akspen_materials m
				            ON m.id = pr.material_id
				           WHERE pr.material_id = $2 AND pr.enabled
				             AND m.status = 'published'
		             AND (m.scheduled_at IS NULL OR m.scheduled_at <= now())),
				        EXISTS (
				          SELECT 1 FROM akspen_practice_submissions ps
				           WHERE ps.user_id = $1
				             AND ps.material_id = $2
				             AND ps.status = 'passed')`,
				userID, *c.finalID).Scan(&practiceRequired, &practicePassed)
			if err != nil {
				return nil, err
			}
		}
		if (totalMaterials == 0 && !practiceRequired) ||
			unfinished > 0 || (practiceRequired && !practicePassed) {
			continue
		}
		var inserted string
		err = q.QueryRow(ctx,
			`INSERT INTO akspen_user_badges (user_id, path_id)
			 VALUES ($1, $2)
			 ON CONFLICT (user_id, path_id) DO NOTHING
			 RETURNING path_id::text`, userID, c.id).Scan(&inserted)
		if errors.Is(err, pgx.ErrNoRows) {
			continue // keburu diraih panggilan bersamaan
		}
		if err != nil {
			return nil, err
		}
		awarded = append(awarded, akspenNewBadge{Slug: c.slug, Name: c.name})
	}
	return awarded, nil
}

// listAkspenBadgePaths merakit jalur + materi + progres untuk
// userID ("" = tamu: earned/quiz_passed false). admin=true
// menyertakan jalur nonaktif dan materi semua status (untuk
// diedit); member hanya jalur aktif + materi published.
// onlyID membatasi ke satu jalur (respons POST/PATCH admin).
func listAkspenBadgePaths(ctx context.Context, q akspenExamQuerier,
	userID string, admin bool, onlyID string) ([]akspenBadgePath, error) {
	var userArg *string
	if userID != "" {
		userArg = &userID
	}
	rows, err := q.Query(ctx,
		`SELECT p.id::text, p.slug, p.name, p.description,
		        p.type_id::text, t.name, p.classification, p.tier,
		        p.is_active, p.sort_order, p.final_material_id::text,
		        ub.earned_at, p.created_at, p.updated_at
		   FROM akspen_badge_paths p
		   LEFT JOIN akspen_material_types t ON t.id = p.type_id
		   LEFT JOIN akspen_user_badges ub
		     ON ub.path_id = p.id AND ub.user_id = $1
		  WHERE ($2 OR p.is_active)
		    AND ($3 = '' OR p.id::text = $3)
		  ORDER BY p.sort_order, p.tier, lower(p.name), p.id`,
		userArg, admin, onlyID)
	if err != nil {
		return nil, err
	}
	paths := []akspenBadgePath{}
	index := map[string]int{}
	for rows.Next() {
		var p akspenBadgePath
		if err := rows.Scan(&p.ID, &p.Slug, &p.Name, &p.Description,
			&p.TypeID, &p.TypeName, &p.Classification, &p.Tier,
			&p.IsActive, &p.SortOrder, &p.FinalMaterialID,
			&p.EarnedAt, &p.CreatedAt, &p.UpdatedAt); err != nil {
			rows.Close()
			return nil, err
		}
		p.Earned = p.EarnedAt != nil
		p.Materials = []akspenBadgePathMaterial{}
		p.MaterialIDs = []string{}
		index[p.ID] = len(paths)
		paths = append(paths, p)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return nil, err
	}
	if len(paths) == 0 {
		return paths, nil
	}

	// Materi syarat + status quiz user per materi.
	mrows, err := q.Query(ctx,
		`SELECT bpm.path_id::text, m.id::text, m.slug, m.title,
		        m.status,
		        EXISTS (SELECT 1 FROM akspen_quiz_questions qq
		                 WHERE qq.material_id = m.id),
		        ($1::uuid IS NOT NULL AND EXISTS (
		           SELECT 1 FROM akspen_quiz_attempts qa
		            WHERE qa.user_id = $1 AND qa.material_id = m.id
		              AND qa.passed))
		   FROM akspen_badge_path_materials bpm
		   JOIN akspen_materials m ON m.id = bpm.material_id
		   JOIN akspen_badge_paths p ON p.id = bpm.path_id
		  WHERE ($2 OR (p.is_active AND m.status = 'published'
		    AND (m.scheduled_at IS NULL OR m.scheduled_at <= now())))
		    AND ($3 = '' OR p.id::text = $3)
		  ORDER BY bpm.sort_order, m.sort_order, m.created_at, m.id`,
		userArg, admin, onlyID)
	if err != nil {
		return nil, err
	}
	done := map[string]int{}
	total := map[string]int{}
	for mrows.Next() {
		var pathID string
		var mat akspenBadgePathMaterial
		if err := mrows.Scan(&pathID, &mat.ID, &mat.Slug, &mat.Title,
			&mat.Status, &mat.HasQuiz, &mat.QuizPassed); err != nil {
			mrows.Close()
			return nil, err
		}
		i, ok := index[pathID]
		if !ok {
			continue
		}
		paths[i].Materials = append(paths[i].Materials, mat)
		paths[i].MaterialIDs = append(paths[i].MaterialIDs, mat.ID)
		// Progres hanya menghitung materi published, sama
		// seperti syarat award.
		if mat.Status == "published" {
			total[pathID]++
			if !mat.HasQuiz || mat.QuizPassed {
				done[pathID]++
			}
		}
	}
	mrows.Close()
	if err := mrows.Err(); err != nil {
		return nil, err
	}

	// Praktik akhir: hanya bila materi final published dan
	// praktiknya aktif.
	prows, err := q.Query(ctx,
		`SELECT p.id::text, m.slug,
		        COALESCE((SELECT ps.status
		                    FROM akspen_practice_submissions ps
		                   WHERE ps.user_id = $1
		                     AND ps.material_id = m.id
		                   ORDER BY ps.created_at DESC, ps.id DESC
		                   LIMIT 1), 'not_started')
		   FROM akspen_badge_paths p
		   JOIN akspen_materials m ON m.id = p.final_material_id
		   JOIN akspen_material_practice pr
		     ON pr.material_id = m.id AND pr.enabled
		  WHERE m.status = 'published'
	    AND (m.scheduled_at IS NULL OR m.scheduled_at <= now())
		    AND ($2 OR p.is_active)
		    AND ($3 = '' OR p.id::text = $3)`,
		userArg, admin, onlyID)
	if err != nil {
		return nil, err
	}
	for prows.Next() {
		var pathID, slug, status string
		if err := prows.Scan(&pathID, &slug, &status); err != nil {
			prows.Close()
			return nil, err
		}
		i, ok := index[pathID]
		if !ok {
			continue
		}
		paths[i].Practice = &akspenBadgePathPractice{
			MaterialSlug: slug, Status: status}
		total[pathID]++
		if status == "passed" {
			done[pathID]++
		}
	}
	prows.Close()
	if err := prows.Err(); err != nil {
		return nil, err
	}

	for i := range paths {
		paths[i].ProgressPercent = akspenBadgeProgress(
			done[paths[i].ID], total[paths[i].ID])
		if paths[i].Earned {
			paths[i].ProgressPercent = 100
		}
	}
	return paths, nil
}

// akspenProfileBadges: badge profil publik, satu per
// klasifikasi dengan tier tertinggi (seri -> yang terbaru).
func akspenProfileBadges(ctx context.Context, q akspenExamQuerier,
	userID string) ([]akspenProfileBadge, error) {
	rows, err := q.Query(ctx,
		`SELECT DISTINCT ON (p.classification)
		        p.slug, p.name, p.classification, p.tier, ub.earned_at
		   FROM akspen_user_badges ub
		   JOIN akspen_badge_paths p ON p.id = ub.path_id
		  WHERE ub.user_id = $1
		  ORDER BY p.classification, p.tier DESC, ub.earned_at DESC`,
		userID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	badges := []akspenProfileBadge{}
	for rows.Next() {
		var b akspenProfileBadge
		if err := rows.Scan(&b.Slug, &b.Name, &b.Classification,
			&b.Tier, &b.EarnedAt); err != nil {
			return nil, err
		}
		badges = append(badges, b)
	}
	return badges, rows.Err()
}

// ---- Handler member -----------------------------------------------------

// akspenQuizForUser adalah inti GET quiz per member: soal
// tanpa kunci jawaban + sesi acak baru + riwayat member.
// Dipakai handler web (getAkspenMaterialQuiz) dan bot WA
// (akspenBotQuiz) supaya sesi/acaknya tidak bercabang.
// quiz:null bila materi belum punya soal. Gagal klien kembali
// sebagai (status, code), gagal server sebagai err.
func (s *server) akspenQuizForUser(ctx context.Context,
	userID, slug string) (map[string]any, int, string, error) {
	materialID, err := akspenPublishedMaterialID(ctx, s.pool, slug)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, http.StatusNotFound, "material_not_found", nil
	}
	if err != nil {
		return nil, 0, "", err
	}
	quiz, err := loadAkspenQuiz(ctx, s.pool, materialID, false)
	if err != nil {
		return nil, 0, "", err
	}
	_, passed, attempts, bestScore, err := akspenQuizState(
		ctx, s.pool, userID, materialID)
	if err != nil {
		return nil, 0, "", err
	}
	var quizOut *akspenQuiz
	sessionID := ""
	if len(quiz.Questions) > 0 {
		// Acak urutan pilihan per sesi di server; pemetaan
		// disimpan supaya penilaian submit memakai urutan
		// yang dilihat member, bukan pola kunci tersimpan.
		order := make([][]int, len(quiz.Questions))
		for i, q := range quiz.Questions {
			perm := make([]int, len(q.Options))
			for j := range perm {
				perm[j] = j
			}
			for j := len(perm) - 1; j > 0; j-- {
				var b [8]byte
				_, _ = rand.Read(b[:])
				k := int(binary.LittleEndian.Uint64(b[:]) % uint64(j+1))
				perm[j], perm[k] = perm[k], perm[j]
			}
			order[i] = perm
			shuffled := make([]string, len(q.Options))
			for pos, orig := range perm {
				shuffled[pos] = q.Options[orig]
			}
			quiz.Questions[i].Options = shuffled
		}
		orderJSON, _ := json.Marshal(order)
		// Satu sesi aktif per member+materi: sesi lama yang
		// belum dipakai dimatikan, dan sesi kedaluwarsa/
		// terpakai lama dibersihkan oportunistik (terbatas
		// 500 baris) supaya tabel sesi tidak tumbuh selamanya
		// dari GET berulang. Best-effort: gagal cleanup tidak
		// menggagalkan quiz.
		_, _ = s.pool.Exec(ctx,
			`DELETE FROM akspen_quiz_sessions
			  WHERE user_id = $1 AND material_id = $2
			    AND used_at IS NULL`, userID, materialID)
		_, _ = s.pool.Exec(ctx,
			`DELETE FROM akspen_quiz_sessions
			  WHERE id IN (SELECT id FROM akspen_quiz_sessions
			                WHERE (used_at IS NULL
			                       AND created_at < now() - interval '2 hours')
			                   OR used_at < now() - interval '7 days'
			                ORDER BY created_at LIMIT 500)`)
		err = s.pool.QueryRow(ctx,
			`INSERT INTO akspen_quiz_sessions (user_id, material_id, option_order)
			 VALUES ($1, $2, $3) RETURNING id::text`,
			userID, materialID, orderJSON).Scan(&sessionID)
		if err != nil {
			return nil, 0, "", err
		}
		quizOut = &quiz
	}
	return map[string]any{
		"quiz": quizOut, "session_id": sessionID,
		"my": map[string]any{
			"attempts": attempts, "best_score": bestScore,
			"passed": passed,
		},
	}, 0, "", nil
}

// GET /akspen-materials/{slug}/quiz — quiz member yang login.
func (s *server) getAkspenMaterialQuiz(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	payload, status, code, err := s.akspenQuizForUser(
		r.Context(), u.ID, chi.URLParam(r, "slug"))
	s.writeAkspenQuizResult(w, payload, status, code, err)
}

// writeAkspenQuizResult menulis hasil inti quiz (web + bot):
// err = 500/503 serverError, code = error klien berkode,
// selain itu payload 200 apa adanya.
func (s *server) writeAkspenQuizResult(w http.ResponseWriter,
	payload map[string]any, status int, code string, err error) {
	if err != nil {
		s.serverError(w, err)
		return
	}
	if code != "" {
		writeError(w, status, code)
		return
	}
	writeJSON(w, http.StatusOK, payload)
}

// submitAkspenQuizForUser adalah inti submit quiz per member:
// dinilai server, dicatat sebagai attempt, lalu badge dicek.
// Dipakai handler web (submitAkspenMaterialQuiz) dan bot WA
// (akspenBotQuizSubmit). Materi dikunci FOR SHARE supaya admin
// tidak mengganti soal di tengah penilaian (PUT admin
// mengambil FOR UPDATE). answers wajib non-nil (pemanggil
// memeriksa); gagal klien kembali sebagai (status, code),
// gagal server sebagai err.
func (s *server) submitAkspenQuizForUser(ctx context.Context,
	userID, slug string, answers []int,
	sessionID string) (map[string]any, int, string, error) {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return nil, 0, "", err
	}
	defer func() { _ = tx.Rollback(ctx) }()
	var materialID string
	err = tx.QueryRow(ctx,
		`SELECT id::text FROM akspen_materials
		  WHERE slug = $1 AND status = 'published'
		  AND (scheduled_at IS NULL OR scheduled_at <= now()) FOR SHARE`,
		slug).Scan(&materialID)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, http.StatusNotFound, "material_not_found", nil
	}
	if err != nil {
		return nil, 0, "", err
	}
	quiz, err := loadAkspenQuiz(ctx, tx, materialID, true)
	if err != nil {
		return nil, 0, "", err
	}
	if len(quiz.Questions) == 0 {
		return nil, http.StatusNotFound, "quiz_not_found", nil
	}
	if code := validateAkspenAnswers(answers, quiz.Questions); code != "" {
		return nil, http.StatusBadRequest, code, nil
	}
	// Batas attempt per materi per 24 jam: tanpa ini, skor
	// per submit adalah oracle untuk menebak kunci satu soal
	// demi satu (ubah satu jawaban, lihat skor berubah).
	var attempts24h int
	if err := tx.QueryRow(ctx,
		`SELECT COUNT(*) FROM akspen_quiz_attempts
		  WHERE user_id = $1 AND material_id = $2
		    AND created_at > now() - interval '24 hours'`,
		userID, materialID).Scan(&attempts24h); err != nil {
		return nil, 0, "", err
	}
	if attempts24h >= akspenQuizMaxAttemptsPerDay {
		return nil, http.StatusTooManyRequests, "quiz_attempt_limit", nil
	}
	// Jawaban member adalah posisi di urutan acak sesi;
	// petakan balik ke indeks asli sebelum dinilai. Sesi wajib
	// milik member+materi ini dan sekali pakai.
	if !uuidRe.MatchString(sessionID) {
		return nil, http.StatusBadRequest, "invalid_session", nil
	}
	var orderRaw []byte
	err = tx.QueryRow(ctx,
		`UPDATE akspen_quiz_sessions SET used_at = now()
		  WHERE id = $1 AND user_id = $2 AND material_id = $3
		    AND used_at IS NULL
		    AND created_at > now() - interval '2 hours'
		  RETURNING option_order`,
		sessionID, userID, materialID).Scan(&orderRaw)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, http.StatusBadRequest, "invalid_session", nil
	}
	if err != nil {
		return nil, 0, "", err
	}
	var order [][]int
	if json.Unmarshal(orderRaw, &order) != nil || len(order) != len(quiz.Questions) {
		return nil, http.StatusBadRequest, "invalid_session", nil
	}
	mapped := make([]int, len(answers))
	for i, pos := range answers {
		if pos < 0 || pos >= len(order[i]) {
			return nil, http.StatusBadRequest, "invalid_answers", nil
		}
		mapped[i] = order[i][pos]
	}
	correct, total, percent, passed := scoreAkspenQuiz(
		mapped, quiz.Questions, quiz.PassScore)
	answersJSON, _ := json.Marshal(answers)
	if _, err := tx.Exec(ctx,
		`INSERT INTO akspen_quiz_attempts
		   (user_id, material_id, score_percent, correct_count,
		    total, passed, answers)
		 VALUES ($1,$2,$3,$4,$5,$6,$7)`,
		userID, materialID, percent, correct, total, passed,
		answersJSON); err != nil {
		return nil, 0, "", err
	}
	newBadges := []akspenNewBadge{}
	if passed {
		newBadges, err = awardAkspenBadges(ctx, tx, userID)
		if err != nil {
			return nil, 0, "", err
		}
	}
	if err := tx.Commit(ctx); err != nil {
		return nil, 0, "", err
	}
	// correct_count sengaja TIDAK dikirim: hitungan benar
	// persis adalah oracle tebakan kunci. Skor persen +
	// lulus/tidak cukup untuk UX hasil tes.
	_ = correct
	return map[string]any{
		"score_percent": percent,
		"total":         total, "passed": passed,
		"pass_score": quiz.PassScore, "new_badges": newBadges,
	}, 0, "", nil
}

// POST /akspen-materials/{slug}/quiz/submit {answers,session_id}
// — submit quiz member yang login.
func (s *server) submitAkspenMaterialQuiz(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	var body struct {
		Answers   []int  `json:"answers"`
		SessionID string `json:"session_id"`
	}
	if !decodeStrict(w, r, &body, 16384, false) {
		return
	}
	if body.Answers == nil {
		writeError(w, http.StatusBadRequest, "invalid_answers")
		return
	}
	payload, status, code, err := s.submitAkspenQuizForUser(
		r.Context(), u.ID, chi.URLParam(r, "slug"),
		body.Answers, body.SessionID)
	s.writeAkspenQuizResult(w, payload, status, code, err)
}

// GET /akspen-materials/{slug}/practice — konfigurasi praktik
// (null bila belum diatur admin) + kiriman member + status
// gerbang quiz. quiz_passed true juga bila materi tidak punya
// quiz (tidak ada yang menghalangi); has_quiz membedakannya.
func (s *server) getAkspenMaterialPractice(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	ctx := r.Context()
	materialID, err := akspenPublishedMaterialID(ctx, s.pool,
		chi.URLParam(r, "slug"))
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "material_not_found")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	practice, err := loadAkspenPractice(ctx, s.pool, materialID)
	if err != nil {
		s.serverError(w, err)
		return
	}
	hasQuiz, quizPassed, _, _, err := akspenQuizState(
		ctx, s.pool, u.ID, materialID)
	if err != nil {
		s.serverError(w, err)
		return
	}
	rows, err := s.pool.Query(ctx,
		`SELECT `+akspenSubmissionCols+`
		   FROM akspen_practice_submissions
		  WHERE user_id = $1 AND material_id = $2
		  ORDER BY created_at DESC, id DESC LIMIT 20`,
		u.ID, materialID)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer rows.Close()
	submissions := []akspenPracticeSubmission{}
	for rows.Next() {
		sub, err := scanAkspenSubmission(rows)
		if err != nil {
			s.serverError(w, err)
			return
		}
		submissions = append(submissions, sub)
	}
	if err := rows.Err(); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"practice": practice, "my_submissions": submissions,
		"has_quiz": hasQuiz, "quiz_passed": !hasQuiz || quizPassed,
	})
}

// GET /akspen-practices — kumpulan Ujian Praktik member: semua
// materi published yang praktiknya aktif + status kiriman
// terakhir member (not_started|pending|passed|failed) +
// gerbang quiz. Halaman /praktik mengklik item ke popup
// praktik materi terkait (?praktik=1).
func (s *server) listAkspenPractices(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	rows, err := s.pool.Query(r.Context(),
		`SELECT m.slug, m.title, m.summary, m.image_url, m.level,
		        COALESCE(t.name, ''), pr.prompt, pr.min_words, pr.max_words,
		        COALESCE(sub.status, 'not_started'),
		        sub.total_score, sub.max_score, sub.created_at,
		        NOT EXISTS (SELECT 1 FROM akspen_quiz_questions q
		                     WHERE q.material_id = m.id)
		        OR EXISTS (SELECT 1 FROM akspen_quiz_attempts qa
		                    WHERE qa.user_id = $1 AND qa.material_id = m.id
		                      AND qa.passed)
		   FROM akspen_materials m
		   JOIN akspen_material_practice pr
		     ON pr.material_id = m.id AND pr.enabled
		   LEFT JOIN akspen_material_types t ON t.id = m.type_id
		   LEFT JOIN LATERAL (
		     SELECT status, total_score, max_score, created_at
		       FROM akspen_practice_submissions
		      WHERE user_id = $1 AND material_id = m.id
		      ORDER BY created_at DESC, id DESC LIMIT 1
		   ) sub ON true
		  WHERE m.status = 'published'
	    AND (m.scheduled_at IS NULL OR m.scheduled_at <= now())
		  ORDER BY m.sort_order, m.title`, u.ID)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer rows.Close()
	type item struct {
		MaterialSlug string     `json:"material_slug"`
		Title        string     `json:"title"`
		Summary      string     `json:"summary"`
		ImageURL     string     `json:"image_url"`
		Level        string     `json:"level"`
		TypeName     string     `json:"type_name"`
		Prompt       string     `json:"prompt"`
		MinWords     int        `json:"min_words"`
		MaxWords     int        `json:"max_words"`
		Status       string     `json:"status"`
		TotalScore   *int       `json:"total_score"`
		MaxScore     *int       `json:"max_score"`
		SubmittedAt  *time.Time `json:"submitted_at"`
		QuizPassed   bool       `json:"quiz_passed"`
	}
	items := []item{}
	for rows.Next() {
		var it item
		if err := rows.Scan(&it.MaterialSlug, &it.Title, &it.Summary,
			&it.ImageURL, &it.Level, &it.TypeName, &it.Prompt,
			&it.MinWords, &it.MaxWords, &it.Status, &it.TotalScore,
			&it.MaxScore, &it.SubmittedAt, &it.QuizPassed); err != nil {
			s.serverError(w, err)
			return
		}
		items = append(items, it)
	}
	if err := rows.Err(); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"practices": items})
}

// POST /akspen-materials/{slug}/practice/submit {body} -> 201.
// Ditolak bila praktik tidak aktif, quiz materi belum lulus,
// jumlah kata di luar batas, atau masih ada kiriman pending.
func (s *server) submitAkspenMaterialPractice(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	var body struct {
		Body string `json:"body"`
	}
	if !decodeStrict(w, r, &body, 262144, false) {
		return
	}
	text := strings.TrimSpace(body.Body)
	if text == "" || utf8.RuneCountInString(text) > 60000 {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}
	wordCount := countAkspenWords(text)
	ctx := r.Context()
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer func() { _ = tx.Rollback(ctx) }()
	var materialID string
	err = tx.QueryRow(ctx,
		`SELECT id::text FROM akspen_materials
		  WHERE slug = $1 AND status = 'published'
		  AND (scheduled_at IS NULL OR scheduled_at <= now()) FOR SHARE`,
		chi.URLParam(r, "slug")).Scan(&materialID)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "material_not_found")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	practice, err := loadAkspenPractice(ctx, tx, materialID)
	if err != nil {
		s.serverError(w, err)
		return
	}
	if practice == nil || !practice.Enabled {
		writeError(w, http.StatusConflict, "practice_not_enabled")
		return
	}
	hasQuiz, quizPassed, _, _, err := akspenQuizState(
		ctx, tx, u.ID, materialID)
	if err != nil {
		s.serverError(w, err)
		return
	}
	if hasQuiz && !quizPassed {
		writeError(w, http.StatusForbidden, "quiz_not_passed")
		return
	}
	if practice.MinWords > 0 && wordCount < practice.MinWords {
		writeErrorFields(w, http.StatusBadRequest, "word_count_too_low",
			map[string]any{"word_count": wordCount,
				"min_words": practice.MinWords,
				"max_words": practice.MaxWords})
		return
	}
	if practice.MaxWords > 0 && wordCount > practice.MaxWords {
		writeErrorFields(w, http.StatusBadRequest, "word_count_too_high",
			map[string]any{"word_count": wordCount,
				"min_words": practice.MinWords,
				"max_words": practice.MaxWords})
		return
	}
	var pending bool
	if err := tx.QueryRow(ctx,
		`SELECT EXISTS (SELECT 1 FROM akspen_practice_submissions
		                 WHERE user_id = $1 AND material_id = $2
		                   AND status = 'pending')`,
		u.ID, materialID).Scan(&pending); err != nil {
		s.serverError(w, err)
		return
	}
	if pending {
		writeError(w, http.StatusConflict, "practice_pending_exists")
		return
	}
	submission, err := scanAkspenSubmission(tx.QueryRow(ctx,
		`INSERT INTO akspen_practice_submissions
		   (user_id, material_id, body, word_count)
		 VALUES ($1,$2,$3,$4)
		 RETURNING `+akspenSubmissionCols,
		u.ID, materialID, text, wordCount))
	if err != nil {
		if isUniqueViolation(err) {
			// Kiriman bersamaan menang indeks satu-pending.
			writeError(w, http.StatusConflict, "practice_pending_exists")
			return
		}
		s.serverError(w, err)
		return
	}
	if err := tx.Commit(ctx); err != nil {
		s.serverError(w, err)
		return
	}
	{
		var slug, title string
		_ = s.pool.QueryRow(ctx,
			`SELECT slug, title FROM akspen_materials WHERE id = $1`,
			materialID).Scan(&slug, &title)
		s.notifyAkspenStaff(ctx, u.ID, "practice_submitted", "praktik",
			"/admin", map[string]any{
				"actor_name": u.DisplayName, "material_title": title,
				"material_slug": slug,
			})
	}
	writeJSON(w, http.StatusCreated,
		map[string]any{"submission": submission})
}

// GET /akspen-badge-paths — publik; member yang login sekalian
// dicek badge-nya (syarat bisa lengkap lewat perubahan admin,
// mis. materi syarat dihapus dari jalur) sebelum daftar dibaca.
func (s *server) listAkspenBadgePathsHandler(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	userID := ""
	if u, signedIn := userFromContext(ctx); signedIn {
		userID = u.ID
		if _, err := awardAkspenBadges(ctx, s.pool, userID); err != nil {
			s.serverError(w, err)
			return
		}
	}
	paths, err := listAkspenBadgePaths(ctx, s.pool, userID, false, "")
	if err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"paths": paths})
}

// ---- Handler admin --------------------------------------------------------

// akspenAdminMaterialID memvalidasi {id} materi untuk endpoint
// admin ujian: materi status apa pun boleh diatur quiz/praktiknya.
func akspenAdminMaterialID(w http.ResponseWriter, r *http.Request) (string, bool) {
	id := chi.URLParam(r, "id")
	if !uuidRe.MatchString(id) {
		writeError(w, http.StatusNotFound, "material_not_found")
		return "", false
	}
	return id, true
}

func akspenMaterialExists(ctx context.Context, q akspenExamQuerier,
	id string) (bool, error) {
	var exists bool
	err := q.QueryRow(ctx,
		`SELECT EXISTS (SELECT 1 FROM akspen_materials WHERE id = $1)`,
		id).Scan(&exists)
	return exists, err
}

// GET /admin/akspen-materials/{id}/quiz — termasuk correct_index.
// Belum dikonfigurasi -> {pass_score:70, questions:[]}.
func (s *server) adminGetAkspenQuiz(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if !requireStaffAction(w, u, actionExamsManage) {
		return
	}
	id, ok := akspenAdminMaterialID(w, r)
	if !ok {
		return
	}
	exists, err := akspenMaterialExists(r.Context(), s.pool, id)
	if err != nil {
		s.serverError(w, err)
		return
	}
	if !exists {
		writeError(w, http.StatusNotFound, "material_not_found")
		return
	}
	quiz, err := loadAkspenQuiz(r.Context(), s.pool, id, true)
	if err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK,
		map[string]any{"material_id": id, "quiz": quiz})
}

// PUT /admin/akspen-materials/{id}/quiz {pass_score, questions}
// — ganti semua soal atomik dalam satu transaksi. questions:[]
// mengosongkan quiz. id soal dari GET boleh ikut terkirim dan
// diabaikan (soal selalu ditulis ulang).
func (s *server) adminPutAkspenQuiz(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if !requireStaffAction(w, u, actionExamsManage) {
		return
	}
	id, ok := akspenAdminMaterialID(w, r)
	if !ok {
		return
	}
	var body struct {
		PassScore int                  `json:"pass_score"`
		Questions []akspenQuizQuestion `json:"questions"`
	}
	if !decodeStrict(w, r, &body, 262144, false) {
		return
	}
	if body.Questions == nil {
		writeError(w, http.StatusBadRequest, "invalid_question")
		return
	}
	if code := validateAkspenQuiz(body.PassScore, body.Questions); code != "" {
		writeError(w, http.StatusBadRequest, code)
		return
	}
	ctx := r.Context()
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer func() { _ = tx.Rollback(ctx) }()
	var locked string
	err = tx.QueryRow(ctx,
		`SELECT id::text FROM akspen_materials WHERE id = $1 FOR UPDATE`,
		id).Scan(&locked)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "material_not_found")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	if _, err := tx.Exec(ctx,
		`INSERT INTO akspen_material_quizzes
		   (material_id, pass_score, updated_by, updated_at)
		 VALUES ($1,$2,$3,now())
		 ON CONFLICT (material_id) DO UPDATE SET
		   pass_score = EXCLUDED.pass_score,
		   updated_by = EXCLUDED.updated_by, updated_at = now()`,
		id, body.PassScore, u.ID); err != nil {
		s.serverError(w, err)
		return
	}
	if _, err := tx.Exec(ctx,
		`DELETE FROM akspen_quiz_questions WHERE material_id = $1`,
		id); err != nil {
		s.serverError(w, err)
		return
	}
	for i, question := range body.Questions {
		optionsJSON, _ := json.Marshal(question.Options)
		if _, err := tx.Exec(ctx,
			`INSERT INTO akspen_quiz_questions
			   (material_id, question, options, correct_index, sort_order)
			 VALUES ($1,$2,$3,$4,$5)`,
			id, question.Question, optionsJSON,
			*question.CorrectIndex, (i+1)*10); err != nil {
			s.serverError(w, err)
			return
		}
	}
	quiz, err := loadAkspenQuiz(ctx, tx, id, true)
	if err != nil {
		s.serverError(w, err)
		return
	}
	if err := tx.Commit(ctx); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK,
		map[string]any{"material_id": id, "quiz": quiz})
}

// GET /admin/akspen-materials/{id}/practice — belum diatur ->
// konfigurasi mati kosong untuk diedit.
func (s *server) adminGetAkspenPractice(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if !requireStaffAction(w, u, actionExamsManage) {
		return
	}
	id, ok := akspenAdminMaterialID(w, r)
	if !ok {
		return
	}
	exists, err := akspenMaterialExists(r.Context(), s.pool, id)
	if err != nil {
		s.serverError(w, err)
		return
	}
	if !exists {
		writeError(w, http.StatusNotFound, "material_not_found")
		return
	}
	practice, err := loadAkspenPractice(r.Context(), s.pool, id)
	if err != nil {
		s.serverError(w, err)
		return
	}
	if practice == nil {
		practice = &akspenPractice{Rubric: []akspenRubricItem{}}
	}
	writeJSON(w, http.StatusOK,
		map[string]any{"material_id": id, "practice": practice})
}

// PUT /admin/akspen-materials/{id}/practice
// {enabled,prompt,rubric,min_words,max_words} — upsert utuh.
func (s *server) adminPutAkspenPractice(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if !requireStaffAction(w, u, actionExamsManage) {
		return
	}
	id, ok := akspenAdminMaterialID(w, r)
	if !ok {
		return
	}
	var practice akspenPractice
	if !decodeStrict(w, r, &practice, 65536, false) {
		return
	}
	if code := validateAkspenPractice(&practice); code != "" {
		writeError(w, http.StatusBadRequest, code)
		return
	}
	exists, err := akspenMaterialExists(r.Context(), s.pool, id)
	if err != nil {
		s.serverError(w, err)
		return
	}
	if !exists {
		writeError(w, http.StatusNotFound, "material_not_found")
		return
	}
	rubricJSON, _ := json.Marshal(practice.Rubric)
	if _, err := s.pool.Exec(r.Context(),
		`INSERT INTO akspen_material_practice
		   (material_id, enabled, prompt, rubric, min_words,
		    max_words, updated_by, updated_at)
		 VALUES ($1,$2,$3,$4,$5,$6,$7,now())
		 ON CONFLICT (material_id) DO UPDATE SET
		   enabled = EXCLUDED.enabled, prompt = EXCLUDED.prompt,
		   rubric = EXCLUDED.rubric, min_words = EXCLUDED.min_words,
		   max_words = EXCLUDED.max_words,
		   updated_by = EXCLUDED.updated_by, updated_at = now()`,
		id, practice.Enabled, practice.Prompt, rubricJSON,
		practice.MinWords, practice.MaxWords, u.ID); err != nil {
		if isForeignKeyViolation(err) {
			writeError(w, http.StatusNotFound, "material_not_found")
			return
		}
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK,
		map[string]any{"material_id": id, "practice": practice})
}

const akspenAdminSubmissionCols = `ps.id::text, ps.user_id::text,
	u.display_name, u.username::text, ps.material_id::text,
	m.slug, m.title, ps.body, ps.word_count, ps.status,
	ps.scores, ps.total_score, ps.max_score,
	COALESCE(pr.rubric, '[]'::jsonb), ps.note, ps.created_at,
	ps.reviewed_at`

const akspenAdminSubmissionFrom = `akspen_practice_submissions ps
	JOIN users u ON u.id = ps.user_id
	JOIN akspen_materials m ON m.id = ps.material_id
	LEFT JOIN akspen_material_practice pr
	  ON pr.material_id = ps.material_id`

func scanAkspenAdminSubmission(row pgx.Row) (akspenAdminPracticeSubmission, error) {
	var sub akspenAdminPracticeSubmission
	var scoresRaw, rubricRaw []byte
	err := row.Scan(&sub.ID, &sub.User.ID, &sub.User.DisplayName,
		&sub.User.Username, &sub.Material.ID, &sub.Material.Slug,
		&sub.Material.Title, &sub.Body, &sub.WordCount, &sub.Status,
		&scoresRaw, &sub.TotalScore, &sub.MaxScore, &rubricRaw,
		&sub.Note, &sub.CreatedAt, &sub.ReviewedAt)
	if err != nil {
		return sub, err
	}
	if scoresRaw != nil {
		if err := json.Unmarshal(scoresRaw, &sub.Scores); err != nil {
			return sub, err
		}
	}
	if err := json.Unmarshal(rubricRaw, &sub.Rubric); err != nil {
		return sub, err
	}
	if sub.Rubric == nil {
		sub.Rubric = []akspenRubricItem{}
	}
	return sub, nil
}

// GET /admin/akspen-practice-submissions?status=pending|all
// (passed/failed juga diterima). Antrean pending urut terlama
// dulu; status lain terbaru dulu. rubric = rubrik konfigurasi
// praktik materi saat ini.
func (s *server) adminListAkspenPracticeSubmissions(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if !requireStaffAction(w, u, actionExamsManage) {
		return
	}
	status := strings.TrimSpace(r.URL.Query().Get("status"))
	if status == "" {
		status = "pending"
	}
	switch status {
	case "pending", "passed", "failed", "all":
	default:
		writeError(w, http.StatusBadRequest, "invalid_status")
		return
	}
	order := "ps.created_at DESC, ps.id DESC"
	if status == "pending" {
		order = "ps.created_at ASC, ps.id ASC"
	}
	rows, err := s.pool.Query(r.Context(),
		`SELECT `+akspenAdminSubmissionCols+`
		   FROM `+akspenAdminSubmissionFrom+`
		  WHERE ($1 = 'all' OR ps.status = $1)
		  ORDER BY `+order+` LIMIT 200`, status)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer rows.Close()
	submissions := []akspenAdminPracticeSubmission{}
	for rows.Next() {
		sub, err := scanAkspenAdminSubmission(rows)
		if err != nil {
			s.serverError(w, err)
			return
		}
		submissions = append(submissions, sub)
	}
	if err := rows.Err(); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK,
		map[string]any{"submissions": submissions})
}

// POST /admin/akspen-practice-submissions/{id}/review
// {scores:[int], note, passed:bool} — scores wajib satu per
// aspek rubrik materi itu. Lulus -> badge member dicek ulang
// dalam transaksi yang sama.
func (s *server) adminReviewAkspenPracticeSubmission(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if !requireStaffAction(w, u, actionExamsManage) {
		return
	}
	id := chi.URLParam(r, "id")
	if !uuidRe.MatchString(id) {
		writeError(w, http.StatusNotFound, "submission_not_found")
		return
	}
	var body struct {
		Scores []int  `json:"scores"`
		Note   string `json:"note"`
		Passed *bool  `json:"passed"`
	}
	if !decodeStrict(w, r, &body, 16384, false) {
		return
	}
	if body.Passed == nil {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}
	note := strings.TrimSpace(body.Note)
	if utf8.RuneCountInString(note) > 1000 {
		writeError(w, http.StatusBadRequest, "invalid_note")
		return
	}
	ctx := r.Context()
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer func() { _ = tx.Rollback(ctx) }()
	var userID, materialID, status string
	err = tx.QueryRow(ctx,
		`SELECT user_id::text, material_id::text, status
		   FROM akspen_practice_submissions
		  WHERE id = $1 FOR UPDATE`, id).
		Scan(&userID, &materialID, &status)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "submission_not_found")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	if status != "pending" {
		writeError(w, http.StatusConflict, "submission_already_reviewed")
		return
	}
	practice, err := loadAkspenPractice(ctx, tx, materialID)
	if err != nil {
		s.serverError(w, err)
		return
	}
	rubric := []akspenRubricItem{}
	if practice != nil {
		rubric = practice.Rubric
	}
	scores := body.Scores
	if scores == nil {
		scores = []int{}
	}
	total, max, code := validateAkspenReviewScores(scores, rubric)
	if code != "" {
		writeError(w, http.StatusBadRequest, code)
		return
	}
	newStatus := "failed"
	if *body.Passed {
		newStatus = "passed"
	}
	scoresJSON, _ := json.Marshal(scores)
	if _, err := tx.Exec(ctx,
		`UPDATE akspen_practice_submissions SET
		   status = $2, scores = $3, total_score = $4,
		   max_score = $5, note = $6, reviewer_id = $7,
		   reviewed_at = now()
		 WHERE id = $1`,
		id, newStatus, scoresJSON, total, max, note, u.ID); err != nil {
		s.serverError(w, err)
		return
	}
	newBadges := []akspenNewBadge{}
	if *body.Passed {
		newBadges, err = awardAkspenBadges(ctx, tx, userID)
		if err != nil {
			s.serverError(w, err)
			return
		}
	}
	submission, err := scanAkspenAdminSubmission(tx.QueryRow(ctx,
		`SELECT `+akspenAdminSubmissionCols+`
		   FROM `+akspenAdminSubmissionFrom+`
		  WHERE ps.id = $1`, id))
	if err != nil {
		s.serverError(w, err)
		return
	}
	if err := tx.Commit(ctx); err != nil {
		s.serverError(w, err)
		return
	}
	{
		var slug, title string
		_ = s.pool.QueryRow(ctx,
			`SELECT slug, title FROM akspen_materials WHERE id = $1`,
			materialID).Scan(&slug, &title)
		s.notify(ctx, userID, u.ID, "practice_reviewed", "praktik",
			"/materi/"+slug, map[string]any{
				"actor_name": u.DisplayName, "material_title": title,
				"material_slug": slug, "passed": *body.Passed,
			})
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"submission": submission, "new_badges": newBadges})
}

// ---- Admin jalur badge ----------------------------------------------------

type akspenBadgePathBody struct {
	Name            optional[string]   `json:"name"`
	Slug            optional[string]   `json:"slug"`
	Description     optional[string]   `json:"description"`
	TypeID          optional[string]   `json:"type_id"`
	Classification  optional[string]   `json:"classification"`
	Tier            optional[int]      `json:"tier"`
	IsActive        optional[bool]     `json:"is_active"`
	SortOrder       optional[int]      `json:"sort_order"`
	MaterialIDs     optional[[]string] `json:"material_ids"`
	FinalMaterialID optional[string]   `json:"final_material_id"`
}

// applyTo menggabungkan body ke input (POST: dari bawaan,
// PATCH: dari baris tersimpan). Field teks non-nullable yang
// dikirim null ditolak; type_id/final_material_id null atau ""
// berarti dikosongkan; material_ids null berarti daftar kosong.
func (b *akspenBadgePathBody) applyTo(in *akspenBadgePathInput) bool {
	str := func(o optional[string], dst *string) bool {
		if !o.Set {
			return true
		}
		if o.Value == nil {
			return false
		}
		*dst = *o.Value
		return true
	}
	nullable := func(o optional[string], dst **string) bool {
		if !o.Set {
			return true
		}
		if o.Value == nil || strings.TrimSpace(*o.Value) == "" {
			*dst = nil
			return true
		}
		v := strings.TrimSpace(*o.Value)
		*dst = &v
		return true
	}
	if !str(b.Name, &in.Name) || !str(b.Slug, &in.Slug) ||
		!str(b.Description, &in.Description) ||
		!str(b.Classification, &in.Classification) ||
		!nullable(b.TypeID, &in.TypeID) ||
		!nullable(b.FinalMaterialID, &in.FinalMaterialID) {
		return false
	}
	if b.Tier.Set {
		if b.Tier.Value == nil {
			return false
		}
		in.Tier = *b.Tier.Value
	}
	if b.IsActive.Set {
		if b.IsActive.Value == nil {
			return false
		}
		in.IsActive = *b.IsActive.Value
	}
	if b.SortOrder.Set {
		if b.SortOrder.Value == nil {
			return false
		}
		in.SortOrder = *b.SortOrder.Value
	}
	if b.MaterialIDs.Set {
		if b.MaterialIDs.Value == nil {
			in.MaterialIDs = []string{}
		} else {
			in.MaterialIDs = *b.MaterialIDs.Value
		}
	}
	return true
}

// checkAkspenBadgePathRefs memastikan type/final/materi syarat
// yang dirujuk benar ada. Mengembalikan kode error atau "".
func checkAkspenBadgePathRefs(ctx context.Context, q akspenExamQuerier,
	in *akspenBadgePathInput) (string, error) {
	if in.TypeID != nil {
		var exists bool
		if err := q.QueryRow(ctx,
			`SELECT EXISTS (SELECT 1 FROM akspen_material_types
			                 WHERE id = $1)`, *in.TypeID).
			Scan(&exists); err != nil {
			return "", err
		}
		if !exists {
			return "invalid_material_type", nil
		}
	}
	if in.FinalMaterialID != nil {
		exists, err := akspenMaterialExists(ctx, q, *in.FinalMaterialID)
		if err != nil {
			return "", err
		}
		if !exists {
			return "invalid_final_material", nil
		}
	}
	if len(in.MaterialIDs) > 0 {
		var count int
		if err := q.QueryRow(ctx,
			`SELECT COUNT(*) FROM akspen_materials
			  WHERE id = ANY($1::uuid[])`, in.MaterialIDs).
			Scan(&count); err != nil {
			return "", err
		}
		if count != len(in.MaterialIDs) {
			return "invalid_material_ids", nil
		}
	}
	return "", nil
}

func writeAkspenBadgePath(w http.ResponseWriter, r *http.Request,
	s *server, status int, id string) {
	paths, err := listAkspenBadgePaths(r.Context(), s.pool, "", true, id)
	if err != nil {
		s.serverError(w, err)
		return
	}
	if len(paths) == 0 {
		writeError(w, http.StatusNotFound, "badge_path_not_found")
		return
	}
	writeJSON(w, status, map[string]any{"path": paths[0]})
}

// GET /admin/akspen-badge-paths — semua jalur termasuk nonaktif,
// materi semua status, bentuk sama dengan daftar member.
func (s *server) adminListAkspenBadgePaths(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if !requireStaffAction(w, u, actionBadgesManage) {
		return
	}
	paths, err := listAkspenBadgePaths(r.Context(), s.pool, "", true, "")
	if err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"paths": paths})
}

// POST /admin/akspen-badge-paths {name, slug?, description?,
// type_id?, classification, tier?, is_active?, sort_order?,
// material_ids?, final_material_id?} -> 201 {path}
func (s *server) adminCreateAkspenBadgePath(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if !requireStaffAction(w, u, actionBadgesManage) {
		return
	}
	var body akspenBadgePathBody
	if !decodeStrict(w, r, &body, 65536, false) {
		return
	}
	in := akspenBadgePathInput{Tier: 1, IsActive: true,
		MaterialIDs: []string{}}
	if !body.applyTo(&in) {
		writeError(w, http.StatusBadRequest, "invalid_badge_path")
		return
	}
	if code := validateAkspenBadgePathInput(&in); code != "" {
		writeError(w, http.StatusBadRequest, code)
		return
	}
	ctx := r.Context()
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer func() { _ = tx.Rollback(ctx) }()
	if code, err := checkAkspenBadgePathRefs(ctx, tx, &in); err != nil {
		s.serverError(w, err)
		return
	} else if code != "" {
		writeError(w, http.StatusBadRequest, code)
		return
	}
	var id string
	err = tx.QueryRow(ctx,
		`INSERT INTO akspen_badge_paths
		   (slug, name, description, type_id, classification, tier,
		    is_active, sort_order, final_material_id, created_by,
		    updated_by)
		 VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$10)
		 RETURNING id::text`,
		in.Slug, in.Name, in.Description, in.TypeID,
		in.Classification, in.Tier, in.IsActive, in.SortOrder,
		in.FinalMaterialID, u.ID).Scan(&id)
	if err != nil {
		if isUniqueViolation(err) {
			writeError(w, http.StatusConflict, "badge_path_slug_taken")
			return
		}
		if isForeignKeyViolation(err) {
			writeError(w, http.StatusBadRequest, "invalid_badge_path")
			return
		}
		s.serverError(w, err)
		return
	}
	for i, materialID := range in.MaterialIDs {
		if _, err := tx.Exec(ctx,
			`INSERT INTO akspen_badge_path_materials
			   (path_id, material_id, sort_order)
			 VALUES ($1,$2,$3)`, id, materialID, (i+1)*10); err != nil {
			s.serverError(w, err)
			return
		}
	}
	if err := tx.Commit(ctx); err != nil {
		s.serverError(w, err)
		return
	}
	writeAkspenBadgePath(w, r, s, http.StatusCreated, id)
}

// PATCH /admin/akspen-badge-paths/{id} — parsial: field yang
// tidak dikirim tidak berubah; material_ids yang dikirim
// mengganti seluruh daftar syarat; type_id/final_material_id
// null mengosongkan. Body utuh seperti POST juga diterima.
func (s *server) adminPatchAkspenBadgePath(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if !requireStaffAction(w, u, actionBadgesManage) {
		return
	}
	id := chi.URLParam(r, "id")
	if !uuidRe.MatchString(id) {
		writeError(w, http.StatusNotFound, "badge_path_not_found")
		return
	}
	var body akspenBadgePathBody
	if !decodeStrict(w, r, &body, 65536, false) {
		return
	}
	ctx := r.Context()
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer func() { _ = tx.Rollback(ctx) }()
	var in akspenBadgePathInput
	err = tx.QueryRow(ctx,
		`SELECT name, slug, description, type_id::text,
		        classification, tier, is_active, sort_order,
		        final_material_id::text
		   FROM akspen_badge_paths WHERE id = $1 FOR UPDATE`, id).
		Scan(&in.Name, &in.Slug, &in.Description, &in.TypeID,
			&in.Classification, &in.Tier, &in.IsActive,
			&in.SortOrder, &in.FinalMaterialID)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "badge_path_not_found")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	rows, err := tx.Query(ctx,
		`SELECT material_id::text FROM akspen_badge_path_materials
		  WHERE path_id = $1 ORDER BY sort_order, material_id`, id)
	if err != nil {
		s.serverError(w, err)
		return
	}
	in.MaterialIDs = []string{}
	for rows.Next() {
		var materialID string
		if err := rows.Scan(&materialID); err != nil {
			rows.Close()
			s.serverError(w, err)
			return
		}
		in.MaterialIDs = append(in.MaterialIDs, materialID)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		s.serverError(w, err)
		return
	}
	if !body.applyTo(&in) {
		writeError(w, http.StatusBadRequest, "invalid_badge_path")
		return
	}
	if code := validateAkspenBadgePathInput(&in); code != "" {
		writeError(w, http.StatusBadRequest, code)
		return
	}
	if code, err := checkAkspenBadgePathRefs(ctx, tx, &in); err != nil {
		s.serverError(w, err)
		return
	} else if code != "" {
		writeError(w, http.StatusBadRequest, code)
		return
	}
	if _, err := tx.Exec(ctx,
		`UPDATE akspen_badge_paths SET slug=$2, name=$3,
		   description=$4, type_id=$5, classification=$6, tier=$7,
		   is_active=$8, sort_order=$9, final_material_id=$10,
		   updated_by=$11, updated_at=now()
		 WHERE id=$1`,
		id, in.Slug, in.Name, in.Description, in.TypeID,
		in.Classification, in.Tier, in.IsActive, in.SortOrder,
		in.FinalMaterialID, u.ID); err != nil {
		if isUniqueViolation(err) {
			writeError(w, http.StatusConflict, "badge_path_slug_taken")
			return
		}
		if isForeignKeyViolation(err) {
			writeError(w, http.StatusBadRequest, "invalid_badge_path")
			return
		}
		s.serverError(w, err)
		return
	}
	if body.MaterialIDs.Set {
		if _, err := tx.Exec(ctx,
			`DELETE FROM akspen_badge_path_materials WHERE path_id = $1`,
			id); err != nil {
			s.serverError(w, err)
			return
		}
		for i, materialID := range in.MaterialIDs {
			if _, err := tx.Exec(ctx,
				`INSERT INTO akspen_badge_path_materials
				   (path_id, material_id, sort_order)
				 VALUES ($1,$2,$3)`, id, materialID, (i+1)*10); err != nil {
				s.serverError(w, err)
				return
			}
		}
	}
	if err := tx.Commit(ctx); err != nil {
		s.serverError(w, err)
		return
	}
	writeAkspenBadgePath(w, r, s, http.StatusOK, id)
}

// DELETE /admin/akspen-badge-paths/{id} — badge yang sudah
// diraih dari jalur ini ikut terhapus (FK cascade).
func (s *server) adminDeleteAkspenBadgePath(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if !requireStaffAction(w, u, actionBadgesManage) {
		return
	}
	id := chi.URLParam(r, "id")
	if !uuidRe.MatchString(id) {
		writeError(w, http.StatusNotFound, "badge_path_not_found")
		return
	}
	tag, err := s.pool.Exec(r.Context(),
		`DELETE FROM akspen_badge_paths WHERE id = $1`, id)
	if err != nil {
		s.serverError(w, err)
		return
	}
	if tag.RowsAffected() == 0 {
		writeError(w, http.StatusNotFound, "badge_path_not_found")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"deleted": true})
}
