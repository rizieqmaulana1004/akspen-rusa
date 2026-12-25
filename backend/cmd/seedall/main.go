// Command seedall inserts a minimal AKSPEN RUSA example dataset for
// local development: one account per AKSPEN role, two member novels
// with free published chapters, and one writing-contest (lomba) event.
//
// This replaces the Novelovia seedall (35 users, coin ledger activity,
// marketplace jobs, adaptations). AKSPEN RUSA has no coins, contracts,
// payout, or marketplace, so none of that is seeded. The legacy
// seeddev (60-novel Novelovia filler catalog) and seedaudit (Novelovia
// role/coin/marketplace audit accounts) commands were removed for the
// same reason; this command is the only seed command.
//
// AKSPEN role -> backend role mapping (backend users.role only knows
// reader/author/admin/super_admin):
//
//	Super User   -> super_admin (owner, full access)
//	Admin Utama  -> admin, no admin_permissions rows (full employee set)
//	Admin        -> admin + granular admin_permissions (restricted set)
//	Member       -> author + account_type=creator (can publish novels)
//	Pengunjung   -> no account in real use; the seeded reader account
//	                only exists so the guest/reader view can be checked
//	                while logged in as the lowest-privilege user.
//
// Markers: emails end with @seed.akspen-rusa.local, novel slugs start
// with akspen-contoh-, the event title starts with "[Contoh]".
// -clean removes exactly those rows. It does NOT remove legacy
// Novelovia seed rows (@seed.novelovia.local, seed-* slugs, or the
// 7 novels from migration 000002_seed); clean those manually.
//
// Safety rails (all required, fail closed): SEED_ALL=true, APP_ENV
// explicitly dev/development/local/test, and AKSPEN_SEED_PASSWORD set
// (>= 12 chars) for seeding. The password is never hardcoded or
// printed; it is bcrypt-hashed like registration. -clean does not
// need the password. Run -clean before any real deployment: the
// seeded Super User is a full super_admin account.
//
// Usage (from backend/, after `go run ./cmd/migrate up`):
//
//	SEED_ALL=true APP_ENV=dev AKSPEN_SEED_PASSWORD='<pilih sendiri>' go run ./cmd/seedall
//	SEED_ALL=true APP_ENV=dev AKSPEN_SEED_PASSWORD='<pilih sendiri>' go run ./cmd/seedall -accounts
//	SEED_ALL=true APP_ENV=dev go run ./cmd/seedall -clean
//
// -accounts seeds only the login accounts (Super User, Admin Utama,
// Admin, Member x2, Pengunjung), skipping example novels/event.
// Re-running with a new AKSPEN_SEED_PASSWORD resets every seed
// account's password to it.
package main

import (
	"context"
	"errors"
	"flag"
	"fmt"
	"log"
	"os"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"golang.org/x/crypto/bcrypt"

	"novelovia/backend/internal/config"
)

const (
	seedDomain  = "@seed.akspen-rusa.local"
	slugPrefix  = "akspen-contoh-"
	eventTitle  = "[Contoh] Lomba Cerpen AKSPEN RUSA"
	minPassword = 12
)

// adminPermissions is the restricted grant set for the seeded Admin
// (not Admin Utama). "custom_set" is the sentinel that switches an
// admin from the default employee set to exactly these grants (see
// internal/app/middleware.go). No coin/payout/suspend grants: AKSPEN
// admins moderate content and members, they do not move money.
var adminPermissions = []string{
	"custom_set", "overview", "reports_read", "reports_resolve",
	"users_list", "content_moderation", "chat_manage",
}

type seedUser struct {
	akspenRole  string // label used in logs/bio
	username    string
	displayName string
	role        string // backend users.role
	accountType string // "" = NULL (staff)
	bio         string
}

var seedUsers = []seedUser{
	{"Super User", "akspen_superuser", "Super User AKSPEN", "super_admin", "",
		"Akun contoh Super User AKSPEN RUSA (seed lokal, hapus sebelum produksi)."},
	{"Admin Utama", "akspen_adminutama", "Admin Utama AKSPEN", "admin", "",
		"Akun contoh Admin Utama AKSPEN RUSA (seed lokal)."},
	{"Admin", "akspen_admin", "Admin AKSPEN", "admin", "",
		"Akun contoh Admin AKSPEN RUSA dengan izin terbatas (seed lokal)."},
	{"Member", "akspen_member1", "Member Satu", "author", "creator",
		"Member contoh AKSPEN RUSA, suka menulis cerpen dan novel pendek."},
	{"Member", "akspen_member2", "Member Dua", "author", "creator",
		"Member contoh AKSPEN RUSA, sedang belajar dialog natural."},
	{"Pengunjung", "akspen_pengunjung", "Pengunjung Contoh", "reader", "reader",
		"Akun contoh untuk mengecek tampilan pengunjung/pembaca (seed lokal)."},
}

type seedNovel struct {
	slug     string
	title    string
	author   string // username of a Member seed user
	genre    string
	synopsis string
	chapters []string // chapter titles; bodies are generated examples
}

var seedNovels = []seedNovel{
	{
		slug:   slugPrefix + "ruang-tunggu",
		title:  "Ruang Tunggu",
		author: "akspen_member1",
		genre:  "drama",
		synopsis: "Novel contoh member AKSPEN RUSA. Dua orang asing bertemu " +
			"di ruang tunggu yang sama setiap Selasa, dan percakapan kecil " +
			"mereka pelan-pelan mengubah cara keduanya pulang.",
		chapters: []string{"Selasa Pertama", "Kursi di Pojok"},
	},
	{
		slug:   slugPrefix + "dialog-di-dapur",
		title:  "Dialog di Dapur",
		author: "akspen_member2",
		genre:  "contemporary",
		synopsis: "Novel contoh member AKSPEN RUSA. Satu dapur kecil, tiga " +
			"generasi, dan semua hal penting yang hanya berani diucapkan " +
			"sambil menunggu air mendidih.",
		chapters: []string{"Air Mendidih", "Resep yang Hilang"},
	},
}

func main() {
	clean := flag.Bool("clean", false, "remove AKSPEN seed rows")
	accounts := flag.Bool("accounts", false, "seed only login accounts, skip example novels/event")
	flag.Parse()
	if err := run(*clean, *accounts); err != nil {
		log.Fatalf("seedall: %v", err)
	}
}

func seedGuardError(seedAll, appEnv string) error {
	if seedAll != "true" {
		return fmt.Errorf("refusing to run: set SEED_ALL=true to confirm this is a development database")
	}
	switch strings.ToLower(strings.TrimSpace(appEnv)) {
	case "dev", "development", "local", "test":
		return nil
	}
	return fmt.Errorf("refusing to run: APP_ENV must be explicitly dev/development/local/test (got %q); seed must never touch a real production database", appEnv)
}

func run(clean, accountsOnly bool) error {
	if err := config.LoadDotEnv(); err != nil {
		return err
	}
	if err := seedGuardError(os.Getenv("SEED_ALL"), os.Getenv("APP_ENV")); err != nil {
		return err
	}
	password := os.Getenv("AKSPEN_SEED_PASSWORD")
	if !clean && len(password) < minPassword {
		return fmt.Errorf("refusing to seed: set AKSPEN_SEED_PASSWORD (>= %d chars); it becomes the password of every seeded account, including Super User", minPassword)
	}
	databaseURL, err := config.DatabaseURL()
	if err != nil {
		return err
	}
	ctx := context.Background()
	pool, err := pgxpool.New(ctx, databaseURL)
	if err != nil {
		return err
	}
	defer pool.Close()
	if clean {
		return cleanSeed(ctx, pool)
	}
	return seed(ctx, pool, password, accountsOnly)
}

func seed(ctx context.Context, pool *pgxpool.Pool, password string, accountsOnly bool) error {
	hash, err := bcrypt.GenerateFromPassword([]byte(password), bcrypt.DefaultCost)
	if err != nil {
		return err
	}
	tx, err := pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)

	ids := map[string]string{} // username -> user id
	for _, u := range seedUsers {
		email := u.username + seedDomain
		var accountType any
		if u.accountType != "" {
			accountType = u.accountType
		}
		penName := ""
		if u.role == "author" {
			penName = u.displayName
		}
		var id string
		// Collision guard: an existing account with a seed email that
		// is not itself a seed row aborts the whole seed.
		err := tx.QueryRow(ctx, `
			INSERT INTO users (display_name, full_name, pen_name, username, email,
				password_hash, role, account_type, preferred_language, bio,
				email_verified_at, is_dev_seed)
			VALUES ($1,$1,$2,$3,$4,$5,$6,$7,'id',$8,now(),true)
			ON CONFLICT (email) DO UPDATE SET
				display_name = EXCLUDED.display_name, pen_name = EXCLUDED.pen_name,
				username = EXCLUDED.username, password_hash = EXCLUDED.password_hash,
				role = EXCLUDED.role, account_type = EXCLUDED.account_type,
				bio = EXCLUDED.bio, is_dev_seed = true, email_verified_at = now(),
				suspended_at = NULL, suspended_until = NULL, updated_at = now()
			WHERE users.email LIKE '%`+seedDomain+`'
			RETURNING id`,
			u.displayName, penName, u.username, email, string(hash),
			u.role, accountType, u.bio).Scan(&id)
		if errors.Is(err, pgx.ErrNoRows) {
			return fmt.Errorf("user %s: email exists and is not a seed row; aborting", email)
		}
		if err != nil {
			return fmt.Errorf("user %s: %w", email, err)
		}
		ids[u.username] = id
	}

	// Admin (restricted) gets exactly adminPermissions; Admin Utama
	// must have no rows so the default employee set applies.
	if _, err := tx.Exec(ctx,
		`DELETE FROM admin_permissions WHERE user_id IN ($1, $2)`,
		ids["akspen_admin"], ids["akspen_adminutama"]); err != nil {
		return err
	}
	for _, perm := range adminPermissions {
		if _, err := tx.Exec(ctx, `
			INSERT INTO admin_permissions (user_id, permission, granted_by)
			VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`,
			ids["akspen_admin"], perm, ids["akspen_superuser"]); err != nil {
			return err
		}
	}

	if accountsOnly {
		if err := tx.Commit(ctx); err != nil {
			return err
		}
		printSeedAccounts()
		return nil
	}

	chapterCount := 0
	for _, n := range seedNovels {
		var novelID string
		err := tx.QueryRow(ctx, `
			INSERT INTO novels (slug, title, author_id, genre, language, country,
				synopsis, status, is_public, is_dev_seed)
			VALUES ($1,$2,$3,$4,'id','ID',$5,'ongoing',true,true)
			ON CONFLICT (slug) DO UPDATE SET
				title = EXCLUDED.title, author_id = EXCLUDED.author_id,
				genre = EXCLUDED.genre, synopsis = EXCLUDED.synopsis,
				is_public = true, is_dev_seed = true, updated_at = now()
			WHERE novels.slug LIKE '`+slugPrefix+`%'
			RETURNING id`,
			n.slug, n.title, ids[n.author], n.genre, n.synopsis).Scan(&novelID)
		if errors.Is(err, pgx.ErrNoRows) {
			return fmt.Errorf("novel %s: slug exists and is not a seed row; aborting", n.slug)
		}
		if err != nil {
			return fmt.Errorf("novel %s: %w", n.slug, err)
		}
		for i, title := range n.chapters {
			body := chapterBody(i + 1)
			// Free chapters only: is_locked=false, unlock cost 0.
			// AKSPEN has no coin unlock.
			if _, err := tx.Exec(ctx, `
				INSERT INTO chapters (novel_id, number, title, body, is_locked,
					unlock_cost_coins, is_published, published_at, word_count,
					sort_order, release_notified_at)
				VALUES ($1,$2,$3,$4,false,0,true,now(),$5,$2,now())
				ON CONFLICT (novel_id, number) DO UPDATE SET
					title = EXCLUDED.title, body = EXCLUDED.body,
					is_locked = false, unlock_cost_coins = 0,
					is_published = true, word_count = EXCLUDED.word_count,
					updated_at = now()`,
				novelID, i+1, title, body, len(strings.Fields(body))); err != nil {
				return fmt.Errorf("chapter %s/%d: %w", n.slug, i+1, err)
			}
			chapterCount++
		}
	}

	// Lomba event. coin_events is the legacy table name and
	// reward_coins is CHECK > 0, so it is set to 1 as a schema
	// placeholder only: AKSPEN lomba has no coin prize and the UI
	// must not present it as one. category='lomba' + audience=
	// 'creator' is how writing contests are classified today.
	now := time.Now()
	var eventID string
	err = tx.QueryRow(ctx,
		`SELECT id FROM coin_events WHERE title_id = $1`, eventTitle).Scan(&eventID)
	if errors.Is(err, pgx.ErrNoRows) {
		err = tx.QueryRow(ctx, `
			INSERT INTO coin_events (title_id, title_en, description_id,
				description_en, event_type, target, reward_coins, starts_at,
				ends_at, is_active, category, audience, template, created_by)
			VALUES ($1,$1,$2,$2,'post_fanwork',1,1,$3,$4,true,'lomba',
				'creator','card',$5)
			RETURNING id`,
			eventTitle,
			"Lomba cerpen contoh untuk member AKSPEN RUSA. Tulis cerpen "+
				"dengan dialog natural, lalu daftarkan karyamu lewat admin.",
			now.AddDate(0, 0, -1), now.AddDate(0, 0, 30),
			ids["akspen_adminutama"]).Scan(&eventID)
	}
	if err != nil {
		return fmt.Errorf("event: %w", err)
	}
	for _, username := range []string{"akspen_member1", "akspen_member2"} {
		if _, err := tx.Exec(ctx, `
			INSERT INTO coin_event_participants (event_id, user_id)
			VALUES ($1, $2) ON CONFLICT DO NOTHING`,
			eventID, ids[username]); err != nil {
			return err
		}
	}

	if err := tx.Commit(ctx); err != nil {
		return err
	}
	fmt.Printf("seedall: %d novel member, %d bab gratis, 1 event lomba\n",
		len(seedNovels), chapterCount)
	printSeedAccounts()
	return nil
}

// printSeedAccounts lists the login accounts (never the password).
func printSeedAccounts() {
	fmt.Println("seedall: akun login contoh (password = AKSPEN_SEED_PASSWORD yang tadi dipakai):")
	for _, u := range seedUsers {
		fmt.Printf("  %-14s %s%s\n", u.akspenRole, u.username, seedDomain)
	}
	fmt.Println("seedall: idempotent; jalankan ulang untuk refresh/ganti password. Hapus dengan -clean sebelum produksi.")
}

func cleanSeed(ctx context.Context, pool *pgxpool.Pool) error {
	tx, err := pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	// Event first (participants cascade), then novels (chapters
	// cascade; novels.author_id has no cascade), then users
	// (admin_permissions cascade).
	steps := []struct {
		name string
		sql  string
	}{
		{"event", `DELETE FROM coin_events WHERE title_id = $1`},
		{"novels", `DELETE FROM novels WHERE slug LIKE '` + slugPrefix + `%'`},
		{"users", `DELETE FROM users WHERE email LIKE '%` + seedDomain + `'`},
	}
	for _, step := range steps {
		var tag interface{ RowsAffected() int64 }
		var err error
		if step.name == "event" {
			tag, err = tx.Exec(ctx, step.sql, eventTitle)
		} else {
			tag, err = tx.Exec(ctx, step.sql)
		}
		if err != nil {
			return fmt.Errorf("clean %s: %w", step.name, err)
		}
		fmt.Printf("seedall -clean: %s terhapus %d baris\n", step.name, tag.RowsAffected())
	}
	return tx.Commit(ctx)
}

// chapterBody builds an original example chapter of at least 700
// words (the publish floor) from rotating sentence banks, so seeded
// chapters look like real member chapters in the reader.
func chapterBody(chapter int) string {
	openings := []string{
		"Pagi itu datang tanpa banyak suara, hanya cahaya tipis yang menyelinap dari celah jendela dan jatuh di lantai yang masih dingin.",
		"Ada hari-hari yang dimulai dari hal kecil: bunyi sendok menyentuh gelas, langkah pelan di lorong, dan nama yang dipanggil setengah berbisik.",
		"Di luar, jalanan mulai ramai, tetapi di dalam ruangan waktu berjalan lebih lambat, seolah menunggu seseorang berani memulai percakapan.",
	}
	middles := []string{
		"\"Kamu selalu datang lebih dulu,\" katanya sambil meletakkan tas di kursi sebelah, dan kalimat sederhana itu terdengar seperti pengakuan yang sudah lama disimpan.",
		"Ia tertawa kecil, bukan karena lucu, melainkan karena gugup yang akhirnya menemukan jalan keluar lewat suara yang tidak direncanakan.",
		"Dialog yang baik, pikirnya, bukan soal kata yang indah, melainkan soal jeda yang tepat sebelum seseorang mengatakan hal yang sebenarnya.",
		"Mereka membicarakan cuaca, harga beras, dan rencana akhir pekan, padahal yang ingin dibicarakan sejak tadi adalah hal lain yang jauh lebih dekat.",
		"Setiap orang membawa ceritanya sendiri ke ruangan itu, dan tidak satu pun dari cerita tersebut benar-benar selesai diceritakan.",
		"\"Dulu aku kira diam itu aman,\" ujarnya, \"ternyata diam cuma membuat pertanyaan pulang bersamaku setiap malam.\"",
		"Suara dari dapur, bunyi air mendidih, dan aroma teh yang baru diseduh membuat percakapan terasa lebih mudah daripada yang dibayangkan.",
		"Ia memperhatikan cara lawan bicaranya memegang gelas dengan dua tangan, seolah kehangatan kecil itu cukup untuk menahan gugup.",
		"Kadang yang dibutuhkan seseorang bukan nasihat panjang, melainkan satu kalimat pendek yang diucapkan pada waktu yang tepat.",
		"Di antara dua kalimat selalu ada ruang kosong, dan di ruang kosong itulah perasaan yang tidak terucap biasanya bersembunyi.",
	}
	closings := []string{
		"Ketika akhirnya mereka berpisah di depan pintu, tidak ada janji besar yang diucapkan, hanya anggukan kecil yang terasa cukup untuk hari itu.",
		"Ia pulang dengan langkah lebih ringan, membawa satu kalimat yang akan diingatnya lama setelah ruangan itu kosong kembali.",
		"Hari itu tidak mengubah segalanya, tetapi cukup untuk membuat besok terasa mungkin dihadapi dengan cara yang berbeda.",
	}
	pick := func(bank []string, i int) string {
		return bank[(chapter*7+i*3)%len(bank)]
	}
	var paras []string
	paras = append(paras, pick(openings, 0))
	words := len(strings.Fields(paras[0]))
	for i := 1; words < 700; i++ {
		p := pick(middles, i) + " " + pick(middles, i+4) + " " + pick(middles, i+7)
		paras = append(paras, p)
		words += len(strings.Fields(p))
	}
	paras = append(paras, pick(closings, chapter))
	return strings.Join(paras, "\n\n")
}
