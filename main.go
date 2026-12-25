package main

import (
	"crypto/rand"
	"crypto/sha256"
	"embed"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io/fs"
	"log"
	"net/http"
	"os"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"
)

//go:embed web
var webFS embed.FS

type Role string

const (
	RoleSuper      Role = "super_user"
	RoleAdminUtama Role = "admin_utama"
	RoleAdmin      Role = "admin"
	RoleMember     Role = "member"
	RolePengunjung Role = "pengunjung"
)

func roleRank(r Role) int {
	switch r {
	case RoleSuper:
		return 5
	case RoleAdminUtama:
		return 4
	case RoleAdmin:
		return 3
	case RoleMember:
		return 2
	default:
		return 1
	}
}
func isAdmin(r Role) bool { return roleRank(r) >= 3 }

// canManageUser: Super & Admin Utama manage everyone incl. admins;
// Admin only manages Member/Pengunjung. Nobody manages a higher rank,
// and Super User accounts are only manageable by Super User.
func canManageUser(actor, target Role) bool {
	if actor == RoleSuper {
		return true
	}
	if actor == RoleAdminUtama {
		return target != RoleSuper
	}
	if actor == RoleAdmin {
		return target == RoleMember || target == RolePengunjung
	}
	return false
}

type User struct {
	ID       string `json:"id"`
	Name     string `json:"name"`
	Username string `json:"username"`
	Email    string `json:"email,omitempty"`
	Role     Role   `json:"role"`
	Bio      string `json:"bio"`
	PassHash string `json:"-"`
	Salt     string `json:"-"`
	JoinedAt string `json:"joined_at"`
}
type Materi struct {
	ID        string `json:"id"`
	Title     string `json:"title"`
	Theme     string `json:"theme"`
	Summary   string `json:"summary"`
	Body      string `json:"body"`
	AuthorID  string `json:"author_id"`
	Status    string `json:"status"` // terbit | hold
	CreatedAt string `json:"created_at"`
}
type Chapter struct {
	ID        string `json:"id"`
	NovelID   string `json:"novel_id"`
	Number    int    `json:"number"`
	Title     string `json:"title"`
	Body      string `json:"body"`
	Status    string `json:"status"` // terbit | draf
	UpdatedAt string `json:"updated_at"`
}
type Novel struct {
	ID        string    `json:"id"`
	Title     string    `json:"title"`
	AuthorID  string    `json:"author_id"`
	Synopsis  string    `json:"synopsis"`
	Tags      []string  `json:"tags"`
	Status    string    `json:"status"` // berjalan | tamat
	CoverHue  int       `json:"cover_hue"`
	Chapters  []Chapter `json:"chapters"`
	CreatedAt string    `json:"created_at"`
}
type Event struct {
	ID           string   `json:"id"`
	Title        string   `json:"title"`
	Kind         string   `json:"kind"`
	Description  string   `json:"description"`
	Deadline     string   `json:"deadline"`
	HowTo        string   `json:"how_to"`
	HandlerID    string   `json:"handler_id"`
	Participants []string `json:"participants"`
	Winners      []string `json:"winners"`
	Status       string   `json:"status"` // berjalan | selesai
}
type Note struct { // pengumuman & arsip
	ID        string `json:"id"`
	Title     string `json:"title"`
	Body      string `json:"body"`
	Kind      string `json:"kind"` // pengumuman | arsip | hasil
	CreatedAt string `json:"created_at"`
}
type Application struct {
	ID        string `json:"id"`
	Name      string `json:"name"`
	Username  string `json:"username"`
	Email     string `json:"email"`
	Reason    string `json:"reason"`
	Status    string `json:"status"` // menunggu | disetujui | ditolak
	PassHash  string `json:"-"`
	Salt      string `json:"-"`
	CreatedAt string `json:"created_at"`
}
type Reading struct {
	UserID    string `json:"user_id"`
	NovelID   string `json:"novel_id"`
	ChapterID string `json:"chapter_id"`
	Progress  int    `json:"progress"`
	Bookmark  bool   `json:"bookmark"`
}

type DB struct {
	Users        []User        `json:"users"`
	Materi       []Materi      `json:"materi"`
	Novels       []Novel       `json:"novels"`
	Events       []Event       `json:"events"`
	Notes        []Note        `json:"notes"`
	Applications []Application `json:"applications"`
	Readings     []Reading     `json:"readings"`
	// password hashes persisted separately so User JSON stays clean
	Secrets map[string][2]string `json:"secrets"`
}

type Server struct {
	mu       sync.Mutex
	db       *DB
	sessions map[string]string // token -> userID
	dataFile string
}

func hashPass(salt, pass string) string {
	h := sha256.Sum256([]byte(salt + ":" + pass))
	return hex.EncodeToString(h[:])
}
func randHex(n int) string {
	b := make([]byte, n)
	rand.Read(b)
	return hex.EncodeToString(b)
}
func newID(prefix string) string { return prefix + "-" + randHex(4) }
func now() string                { return time.Now().Format("2006-01-02") }

func seed() *DB {
	db := &DB{Secrets: map[string][2]string{}}
	mkUser := func(id, name, username string, role Role, bio string) User {
		salt := randHex(8)
		db.Secrets[id] = [2]string{salt, hashPass(salt, "akspen123")}
		return User{ID: id, Name: name, Username: username, Email: username + "@akspen.local", Role: role, Bio: bio, JoinedAt: "2026-12-25"}
	}
	db.Users = []User{
		mkUser("u-super", "Rizieq", "rizieq", RoleSuper, "Pemilik dan pengawas web AKSPEN RUSA."),
		mkUser("u-utama", "Admin Utama AKSPEN", "adminutama", RoleAdminUtama, "Mengelola admin dan member AKSPEN RUSA."),
		mkUser("u-admin", "Admin Materi", "admin", RoleAdmin, "Menyusun materi kepenulisan dan bahasa."),
		mkUser("u-sinta", "Sinta Laras", "sinta", RoleMember, "Menulis fiksi remaja dan puisi."),
		mkUser("u-bimo", "Bimo Prasetyo", "bimo", RoleMember, "Suka fantasi dan dialog yang hidup."),
	}
	db.Materi = []Materi{
		{ID: "m-pov", Title: "POV Ruangan", Theme: "Sudut Pandang", Summary: "Memilih sudut pandang dari posisi tokoh di dalam ruangan.", AuthorID: "u-admin", Status: "terbit", CreatedAt: "2026-12-20",
			Body: "Sudut pandang menentukan apa yang boleh diketahui pembaca.\n\nBayangkan ruangan sebagai panggung. Tokoh yang berdiri di dekat jendela melihat halaman, tokoh di dekat pintu mendengar langkah di koridor. Penulis yang sadar posisi tokohnya tidak akan menulis hal yang mustahil dilihat tokoh itu.\n\nLatihan: tulis satu adegan dapur dari tiga posisi berbeda. Perhatikan detail apa yang berubah, dan detail apa yang hilang."},
		{ID: "m-dialog-natural", Title: "Dialog Natural", Theme: "Dialog", Summary: "Dialog yang terdengar seperti orang bicara, bukan seperti pidato.", AuthorID: "u-admin", Status: "terbit", CreatedAt: "2026-12-21",
			Body: "Orang jarang berkata persis seperti yang mereka maksud.\n\nDialog natural punya jeda, potongan, dan maksud tersembunyi. Dua tokoh bisa membicarakan cuaca padahal yang mereka perdebatkan adalah keberangkatan.\n\nBaca dialogmu keras-keras. Kalau lidahmu tersandung, kemungkinan besar pembaca juga."},
		{ID: "m-dialog-aksi", Title: "Dialog Aksi dan Dialog Tag", Theme: "Dialog", Summary: "Kapan memakai kata dia, kapan memakai aksi sebagai penanda pembicara.", AuthorID: "u-utama", Status: "terbit", CreatedAt: "2026-12-22",
			Body: "Dialog tag yang sederhana tidak mengganggu. Kata dia, tanya, dan jawab hampir tidak terlihat mata pembaca.\n\nDialog aksi bekerja lain: tokoh melakukan sesuatu, lalu bicara. Aksi itu memberi napas dan menunjukkan emosi tanpa perlu kata sifat.\n\nCampur keduanya. Terlalu banyak tag terasa kaku, terlalu banyak aksi terasa sibuk."},
		{ID: "m-deskripsi", Title: "Deskripsi", Theme: "Deskripsi", Summary: "Deskripsi yang dipilih, bukan ditumpuk.", AuthorID: "u-admin", Status: "terbit", CreatedAt: "2026-12-23",
			Body: "Deskripsi yang baik memilih dua atau tiga detail yang paling bercerita.\n\nKamar yang berantakan cukup ditunjukkan lewat cangkir kopi semalam dan baju di sandaran kursi. Pembaca mengisi sisanya sendiri, dan justru di situlah ruangan itu terasa hidup.\n\nTanya setiap detail: apa yang detail ini katakan tentang tokohnya?"},
		{ID: "m-paragraf", Title: "Paragraf dan Narasi", Theme: "Narasi", Summary: "Menyusul setelah dibuka dari status hold.", AuthorID: "u-admin", Status: "hold", CreatedAt: "2026-12-23", Body: ""},
		{ID: "m-plot", Title: "Plot", Theme: "Struktur", Summary: "Menyusul setelah dibuka dari status hold.", AuthorID: "u-admin", Status: "hold", CreatedAt: "2026-12-23", Body: ""},
		{ID: "m-kbbi", Title: "KBBI", Theme: "Bahasa", Summary: "Menyusul setelah dibuka dari status hold.", AuthorID: "u-admin", Status: "hold", CreatedAt: "2026-12-23", Body: ""},
	}
	db.Novels = []Novel{
		{ID: "n-senja", Title: "Senja di Beranda Perpustakaan", AuthorID: "u-sinta", Status: "berjalan", CoverHue: 222, CreatedAt: "2026-12-18",
			Synopsis: "Nara menemukan catatan margin di buku pinjaman yang seolah menjawab tulisannya sendiri. Setiap sore, satu halaman baru terisi.",
			Tags:     []string{"Remaja", "Misteri ringan"},
			Chapters: []Chapter{
				{ID: "c-senja-1", NovelID: "n-senja", Number: 1, Title: "Catatan di Margin", Status: "terbit", UpdatedAt: "2026-12-18",
					Body: "Perpustakaan hampir tutup ketika Nara menemukan tulisan itu.\n\nDi margin halaman empat puluh dua, dengan pensil yang sangat tipis, seseorang menulis: jangan percaya bab berikutnya.\n\nNara menoleh. Beranda perpustakaan kosong, hanya kursi plastik dan sisa hujan di lantai. Ia menutup buku itu perlahan, lalu membukanya lagi, berharap tulisan itu hilang.\n\nTulisan itu tidak hilang. Di bawahnya kini ada baris kedua, masih basah seperti baru ditulis: kamu terlambat menutupnya."},
				{ID: "c-senja-2", NovelID: "n-senja", Number: 2, Title: "Sore Kedua", Status: "terbit", UpdatedAt: "2026-12-20",
					Body: "Besoknya Nara datang lebih awal, membawa pensil sendiri.\n\nIa menulis di margin yang sama: siapa kamu?\n\nTidak ada jawaban sore itu. Tetapi ketika ia hendak pulang, halaman berikutnya sudah terlipat rapi, dan di lipatan itu terselip selembar kartu anggota perpustakaan tahun 1998, atas nama yang sama dengan namanya."},
				{ID: "c-senja-3", NovelID: "n-senja", Number: 3, Title: "Kartu Tahun 1998", Status: "draf", UpdatedAt: "2026-12-24", Body: "Draf bab ketiga, belum diterbitkan."},
			}},
		{ID: "n-pasar", Title: "Pasar yang Hanya Buka Saat Hujan", AuthorID: "u-bimo", Status: "berjalan", CoverHue: 200, CreatedAt: "2026-12-15",
			Synopsis: "Di gang belakang stasiun ada pasar yang hanya muncul ketika hujan turun lebih dari satu jam. Yang dijual bukan barang, melainkan kenangan yang ingin ditukar pemiliknya.",
			Tags:     []string{"Fantasi", "Cerita pendek berseri"},
			Chapters: []Chapter{
				{ID: "c-pasar-1", NovelID: "n-pasar", Number: 1, Title: "Hujan Satu Jam", Status: "terbit", UpdatedAt: "2026-12-15",
					Body: "Hujan sudah turun satu jam lebih ketika Dimas melihat lampu-lampu itu.\n\nGang belakang stasiun yang biasanya gelap kini penuh tenda. Tidak ada suara, hanya bau tanah basah dan jahe.\n\nDi tenda pertama, seorang nenek menata botol-botol kecil berisi cahaya. Ia menatap Dimas dan berkata, mau tukar yang mana, Nak? Yang paling berat, atau yang paling kamu sayang?"},
				{ID: "c-pasar-2", NovelID: "n-pasar", Number: 2, Title: "Botol Paling Berat", Status: "terbit", UpdatedAt: "2026-12-19",
					Body: "Dimas memilih botol paling berat, dan nenek itu menggeleng.\n\nYang berat tidak selalu yang menyakitkan, katanya. Kadang yang paling ringan justru yang tidak pernah kamu letakkan.\n\nHujan mulai reda. Satu per satu tenda melipat dirinya sendiri, seperti tidak pernah ada."},
			}},
	}
	db.Events = []Event{
		{ID: "e-dialog", Title: "Tantangan Dialog 7 Hari", Kind: "Tantangan menulis", HandlerID: "u-utama", Status: "berjalan", Deadline: "2027-01-05",
			Description:  "Tulis satu adegan dialog setiap hari selama tujuh hari, memakai materi Dialog Natural dan Dialog Aksi.",
			HowTo:        "Member menulis di editor, lalu menekan Ikut Event. Karya dinilai admin dari kealamian dialog dan kejelasan pembicara.",
			Participants: []string{"u-sinta"}, Winners: []string{}},
		{ID: "e-cerpen", Title: "Lomba Cerpen Akhir Tahun", Kind: "Lomba menulis", HandlerID: "u-admin", Status: "selesai", Deadline: "2026-12-20",
			Description:  "Cerpen bertema pulang, maksimal 1500 kata.",
			HowTo:        "Kirim lewat editor sebelum tenggat.",
			Participants: []string{"u-sinta", "u-bimo"}, Winners: []string{"Juara 1: Sinta Laras", "Juara 2: Bimo Prasetyo"}},
	}
	db.Notes = []Note{
		{ID: "note-1", Kind: "pengumuman", Title: "Web AKSPEN RUSA dibuka", Body: "Materi, novel member, dan event kini terkumpul di satu tempat. Pendaftaran tetap lewat grup dan persetujuan admin.", CreatedAt: "2026-12-25"},
		{ID: "note-2", Kind: "hasil", Title: "Hasil Lomba Cerpen Akhir Tahun", Body: "Juara 1 Sinta Laras, Juara 2 Bimo Prasetyo. Selamat, dan terima kasih untuk semua peserta.", CreatedAt: "2026-12-21"},
		{ID: "note-3", Kind: "arsip", Title: "Arsip materi Desember 2026", Body: "Empat materi pertama: POV Ruangan, Dialog Natural, Dialog Aksi dan Dialog Tag, Deskripsi.", CreatedAt: "2026-12-24"},
	}
	return db
}

func (s *Server) load() {
	if s.dataFile != "" {
		if b, err := os.ReadFile(s.dataFile); err == nil {
			var db DB
			if json.Unmarshal(b, &db) == nil && len(db.Users) > 0 {
				if db.Secrets == nil {
					db.Secrets = map[string][2]string{}
				}
				s.db = &db
				return
			}
		}
	}
	s.db = seed()
	s.save()
}
func (s *Server) save() {
	if s.dataFile == "" {
		return
	}
	b, _ := json.MarshalIndent(s.db, "", "  ")
	tmp := s.dataFile + ".tmp"
	if os.WriteFile(tmp, b, 0o600) == nil {
		os.Rename(tmp, s.dataFile)
	}
}

func (s *Server) userByID(id string) *User {
	for i := range s.db.Users {
		if s.db.Users[i].ID == id {
			return &s.db.Users[i]
		}
	}
	return nil
}
func (s *Server) me(r *http.Request) *User {
	c, err := r.Cookie("akspen_session")
	if err != nil {
		return nil
	}
	uid, ok := s.sessions[c.Value]
	if !ok {
		return nil
	}
	return s.userByID(uid)
}
func writeJSON(w http.ResponseWriter, code int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(code)
	json.NewEncoder(w).Encode(v)
}
func fail(w http.ResponseWriter, code int, msg string) {
	writeJSON(w, code, map[string]string{"error": msg})
}
func decode(r *http.Request, v any) bool {
	return json.NewDecoder(http.MaxBytesReader(nil, r.Body, 1<<20)).Decode(v) == nil
}

func publicUser(u User) User { u.Email = ""; return u }

func (s *Server) bootstrap(w http.ResponseWriter, r *http.Request) {
	s.mu.Lock()
	defer s.mu.Unlock()
	me := s.me(r)
	users := make([]User, 0, len(s.db.Users))
	for _, u := range s.db.Users {
		if me != nil && (me.ID == u.ID || isAdmin(me.Role)) {
			users = append(users, u)
		} else {
			users = append(users, publicUser(u))
		}
	}
	novels := make([]Novel, 0, len(s.db.Novels))
	for _, n := range s.db.Novels {
		chs := []Chapter{}
		for _, c := range n.Chapters {
			if c.Status == "terbit" || (me != nil && (me.ID == n.AuthorID || isAdmin(me.Role))) {
				chs = append(chs, c)
			}
		}
		sort.Slice(chs, func(i, j int) bool { return chs[i].Number < chs[j].Number })
		n.Chapters = chs
		novels = append(novels, n)
	}
	var readings []Reading
	if me != nil {
		for _, rd := range s.db.Readings {
			if rd.UserID == me.ID {
				readings = append(readings, rd)
			}
		}
	}
	writeJSON(w, 200, map[string]any{
		"me": me, "users": users, "materi": s.db.Materi, "novels": novels,
		"events": s.db.Events, "notes": s.db.Notes, "readings": readings,
	})
}

func (s *Server) login(w http.ResponseWriter, r *http.Request) {
	var in struct{ Username, Password string }
	if !decode(r, &in) {
		fail(w, 400, "Data tidak valid")
		return
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	for _, u := range s.db.Users {
		if strings.EqualFold(u.Username, strings.TrimSpace(in.Username)) {
			sec := s.db.Secrets[u.ID]
			if sec[1] == hashPass(sec[0], in.Password) {
				tok := randHex(24)
				s.sessions[tok] = u.ID
				http.SetCookie(w, &http.Cookie{Name: "akspen_session", Value: tok, Path: "/", HttpOnly: true, SameSite: http.SameSiteLaxMode, MaxAge: 7 * 24 * 3600})
				writeJSON(w, 200, map[string]any{"me": u})
				return
			}
		}
	}
	fail(w, 401, "Username atau kata sandi salah")
}
func (s *Server) logout(w http.ResponseWriter, r *http.Request) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if c, err := r.Cookie("akspen_session"); err == nil {
		delete(s.sessions, c.Value)
	}
	http.SetCookie(w, &http.Cookie{Name: "akspen_session", Value: "", Path: "/", HttpOnly: true, MaxAge: -1})
	writeJSON(w, 200, map[string]bool{"ok": true})
}

// Pendaftaran tidak bebas: pengajuan masuk antrean, admin menyetujui.
func (s *Server) registerRequest(w http.ResponseWriter, r *http.Request) {
	var in struct{ Name, Username, Email, Password, Reason string }
	if !decode(r, &in) || strings.TrimSpace(in.Name) == "" || strings.TrimSpace(in.Username) == "" || len(in.Password) < 8 {
		fail(w, 400, "Nama, username, dan kata sandi minimal 8 karakter wajib diisi")
		return
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	for _, u := range s.db.Users {
		if strings.EqualFold(u.Username, in.Username) {
			fail(w, 409, "Username sudah dipakai")
			return
		}
	}
	salt := randHex(8)
	app := Application{ID: newID("app"), Name: in.Name, Username: strings.ToLower(strings.TrimSpace(in.Username)),
		Email: in.Email, Reason: in.Reason, Status: "menunggu", CreatedAt: now(),
		Salt: salt, PassHash: hashPass(salt, in.Password)}
	// simpan hash di Secrets dengan kunci aplikasi agar persisten
	s.db.Secrets[app.ID] = [2]string{salt, app.PassHash}
	s.db.Applications = append(s.db.Applications, app)
	s.save()
	writeJSON(w, 201, map[string]string{"status": "menunggu", "message": "Pengajuan terkirim. Akun aktif setelah admin menyetujui."})
}

func (s *Server) requireMember(w http.ResponseWriter, r *http.Request) *User {
	me := s.me(r)
	if me == nil || roleRank(me.Role) < 2 {
		fail(w, 401, "Masuk sebagai member dulu")
		return nil
	}
	return me
}
func (s *Server) requireAdmin(w http.ResponseWriter, r *http.Request) *User {
	me := s.me(r)
	if me == nil || !isAdmin(me.Role) {
		fail(w, 403, "Hanya admin")
		return nil
	}
	return me
}

func (s *Server) saveNovel(w http.ResponseWriter, r *http.Request, id string) {
	var in struct {
		Title, Synopsis, Status string
		Tags                    []string
	}
	if !decode(r, &in) || strings.TrimSpace(in.Title) == "" {
		fail(w, 400, "Judul wajib diisi")
		return
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	me := s.requireMember(w, r)
	if me == nil {
		return
	}
	if id == "" {
		n := Novel{ID: newID("n"), Title: in.Title, Synopsis: in.Synopsis, Tags: in.Tags, AuthorID: me.ID,
			Status: "berjalan", CoverHue: 210 + len(s.db.Novels)*12%40, Chapters: []Chapter{}, CreatedAt: now()}
		if in.Status == "tamat" {
			n.Status = "tamat"
		}
		s.db.Novels = append(s.db.Novels, n)
		s.save()
		writeJSON(w, 201, n)
		return
	}
	for i := range s.db.Novels {
		if s.db.Novels[i].ID == id {
			if s.db.Novels[i].AuthorID != me.ID && !isAdmin(me.Role) {
				fail(w, 403, "Bukan novelmu")
				return
			}
			s.db.Novels[i].Title, s.db.Novels[i].Synopsis, s.db.Novels[i].Tags = in.Title, in.Synopsis, in.Tags
			if in.Status == "berjalan" || in.Status == "tamat" {
				s.db.Novels[i].Status = in.Status
			}
			s.save()
			writeJSON(w, 200, s.db.Novels[i])
			return
		}
	}
	fail(w, 404, "Novel tidak ditemukan")
}

func (s *Server) saveChapter(w http.ResponseWriter, r *http.Request, novelID, chapterID string) {
	var in struct {
		Title, Body, Status string
		Number              int
	}
	if !decode(r, &in) || strings.TrimSpace(in.Title) == "" {
		fail(w, 400, "Judul bab wajib diisi")
		return
	}
	if in.Status != "terbit" {
		in.Status = "draf"
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	me := s.requireMember(w, r)
	if me == nil {
		return
	}
	for i := range s.db.Novels {
		if s.db.Novels[i].ID != novelID {
			continue
		}
		if s.db.Novels[i].AuthorID != me.ID && !isAdmin(me.Role) {
			fail(w, 403, "Bukan novelmu")
			return
		}
		if chapterID == "" {
			num := in.Number
			if num <= 0 {
				num = len(s.db.Novels[i].Chapters) + 1
			}
			c := Chapter{ID: newID("c"), NovelID: novelID, Number: num, Title: in.Title, Body: in.Body, Status: in.Status, UpdatedAt: now()}
			s.db.Novels[i].Chapters = append(s.db.Novels[i].Chapters, c)
			s.save()
			writeJSON(w, 201, c)
			return
		}
		for j := range s.db.Novels[i].Chapters {
			if s.db.Novels[i].Chapters[j].ID == chapterID {
				c := &s.db.Novels[i].Chapters[j]
				c.Title, c.Body, c.Status, c.UpdatedAt = in.Title, in.Body, in.Status, now()
				if in.Number > 0 {
					c.Number = in.Number
				}
				s.save()
				writeJSON(w, 200, *c)
				return
			}
		}
		fail(w, 404, "Bab tidak ditemukan")
		return
	}
	fail(w, 404, "Novel tidak ditemukan")
}

func (s *Server) reading(w http.ResponseWriter, r *http.Request) {
	var in Reading
	if !decode(r, &in) || in.NovelID == "" {
		fail(w, 400, "Data bacaan tidak valid")
		return
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	me := s.requireMember(w, r)
	if me == nil {
		return
	}
	in.UserID = me.ID
	for i := range s.db.Readings {
		if s.db.Readings[i].UserID == me.ID && s.db.Readings[i].NovelID == in.NovelID {
			s.db.Readings[i] = in
			s.save()
			writeJSON(w, 200, in)
			return
		}
	}
	s.db.Readings = append(s.db.Readings, in)
	s.save()
	writeJSON(w, 200, in)
}

func (s *Server) joinEvent(w http.ResponseWriter, r *http.Request, id string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	me := s.requireMember(w, r)
	if me == nil {
		return
	}
	for i := range s.db.Events {
		if s.db.Events[i].ID == id {
			for _, p := range s.db.Events[i].Participants {
				if p == me.ID {
					writeJSON(w, 200, s.db.Events[i])
					return
				}
			}
			s.db.Events[i].Participants = append(s.db.Events[i].Participants, me.ID)
			s.save()
			writeJSON(w, 200, s.db.Events[i])
			return
		}
	}
	fail(w, 404, "Event tidak ditemukan")
}

// ---- Admin bank data ----
func (s *Server) adminData(w http.ResponseWriter, r *http.Request) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.requireAdmin(w, r) == nil {
		return
	}
	writeJSON(w, 200, map[string]any{"applications": s.db.Applications, "users": s.db.Users,
		"materi": s.db.Materi, "events": s.db.Events, "notes": s.db.Notes})
}

func (s *Server) adminMateri(w http.ResponseWriter, r *http.Request, id string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	me := s.requireAdmin(w, r)
	if me == nil {
		return
	}
	if r.Method == http.MethodDelete {
		for i := range s.db.Materi {
			if s.db.Materi[i].ID == id {
				s.db.Materi = append(s.db.Materi[:i], s.db.Materi[i+1:]...)
				s.save()
				writeJSON(w, 200, map[string]bool{"ok": true})
				return
			}
		}
		fail(w, 404, "Materi tidak ditemukan")
		return
	}
	var in Materi
	if !decode(r, &in) || strings.TrimSpace(in.Title) == "" {
		fail(w, 400, "Judul materi wajib diisi")
		return
	}
	if in.Status != "hold" {
		in.Status = "terbit"
	}
	if id == "" {
		in.ID, in.AuthorID, in.CreatedAt = newID("m"), me.ID, now()
		s.db.Materi = append(s.db.Materi, in)
		s.save()
		writeJSON(w, 201, in)
		return
	}
	for i := range s.db.Materi {
		if s.db.Materi[i].ID == id {
			in.ID, in.AuthorID, in.CreatedAt = id, s.db.Materi[i].AuthorID, s.db.Materi[i].CreatedAt
			s.db.Materi[i] = in
			s.save()
			writeJSON(w, 200, in)
			return
		}
	}
	fail(w, 404, "Materi tidak ditemukan")
}

func (s *Server) adminEvent(w http.ResponseWriter, r *http.Request, id string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	me := s.requireAdmin(w, r)
	if me == nil {
		return
	}
	var in Event
	if !decode(r, &in) || strings.TrimSpace(in.Title) == "" {
		fail(w, 400, "Judul event wajib diisi")
		return
	}
	if in.Status != "selesai" {
		in.Status = "berjalan"
	}
	if id == "" {
		in.ID, in.HandlerID = newID("e"), me.ID
		if in.Participants == nil {
			in.Participants = []string{}
		}
		if in.Winners == nil {
			in.Winners = []string{}
		}
		s.db.Events = append(s.db.Events, in)
		s.save()
		writeJSON(w, 201, in)
		return
	}
	for i := range s.db.Events {
		if s.db.Events[i].ID == id {
			in.ID = id
			if in.Participants == nil {
				in.Participants = s.db.Events[i].Participants
			}
			if in.HandlerID == "" {
				in.HandlerID = s.db.Events[i].HandlerID
			}
			s.db.Events[i] = in
			s.save()
			writeJSON(w, 200, in)
			return
		}
	}
	fail(w, 404, "Event tidak ditemukan")
}

func (s *Server) adminNote(w http.ResponseWriter, r *http.Request) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.requireAdmin(w, r) == nil {
		return
	}
	var in Note
	if !decode(r, &in) || strings.TrimSpace(in.Title) == "" {
		fail(w, 400, "Judul wajib diisi")
		return
	}
	if in.Kind != "arsip" && in.Kind != "hasil" {
		in.Kind = "pengumuman"
	}
	in.ID, in.CreatedAt = newID("note"), now()
	s.db.Notes = append([]Note{in}, s.db.Notes...)
	s.save()
	writeJSON(w, 201, in)
}

func (s *Server) adminApplication(w http.ResponseWriter, r *http.Request, id, action string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	me := s.requireAdmin(w, r)
	if me == nil {
		return
	}
	for i := range s.db.Applications {
		if s.db.Applications[i].ID != id {
			continue
		}
		app := &s.db.Applications[i]
		if app.Status != "menunggu" {
			fail(w, 409, "Pengajuan sudah diputuskan")
			return
		}
		if action == "reject" {
			app.Status = "ditolak"
			s.save()
			writeJSON(w, 200, app)
			return
		}
		uid := newID("u")
		s.db.Users = append(s.db.Users, User{ID: uid, Name: app.Name, Username: app.Username,
			Email: app.Email, Role: RoleMember, Bio: app.Reason, JoinedAt: now()})
		s.db.Secrets[uid] = s.db.Secrets[app.ID]
		delete(s.db.Secrets, app.ID)
		app.Status = "disetujui"
		s.save()
		writeJSON(w, 200, map[string]any{"application": app, "approved_by": me.Username})
		return
	}
	fail(w, 404, "Pengajuan tidak ditemukan")
}

func (s *Server) adminUser(w http.ResponseWriter, r *http.Request, id string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	me := s.requireAdmin(w, r)
	if me == nil {
		return
	}
	target := s.userByID(id)
	if target == nil {
		fail(w, 404, "Pengguna tidak ditemukan")
		return
	}
	if !canManageUser(me.Role, target.Role) {
		fail(w, 403, "Role kamu tidak boleh mengelola pengguna ini")
		return
	}
	if r.Method == http.MethodDelete {
		if target.ID == me.ID {
			fail(w, 400, "Tidak bisa menghapus akun sendiri")
			return
		}
		for i := range s.db.Users {
			if s.db.Users[i].ID == id {
				s.db.Users = append(s.db.Users[:i], s.db.Users[i+1:]...)
				break
			}
		}
		delete(s.db.Secrets, id)
		s.save()
		writeJSON(w, 200, map[string]bool{"ok": true})
		return
	}
	var in struct {
		Name, Bio string
		Role      Role
	}
	if !decode(r, &in) {
		fail(w, 400, "Data tidak valid")
		return
	}
	if in.Role != "" && in.Role != target.Role {
		// memberi role baru juga harus dalam kewenangan pengelola
		if !canManageUser(me.Role, in.Role) || (me.Role != RoleSuper && in.Role == RoleSuper) {
			fail(w, 403, "Role kamu tidak boleh memberi role itu")
			return
		}
		target.Role = in.Role
	}
	if strings.TrimSpace(in.Name) != "" {
		target.Name = in.Name
	}
	target.Bio = in.Bio
	s.save()
	writeJSON(w, 200, *target)
}

func (s *Server) routes() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /api/health", func(w http.ResponseWriter, r *http.Request) {
		writeJSON(w, 200, map[string]string{"status": "ok", "app": "akspen-rusa"})
	})
	mux.HandleFunc("GET /api/bootstrap", s.bootstrap)
	mux.HandleFunc("POST /api/login", s.login)
	mux.HandleFunc("POST /api/logout", s.logout)
	mux.HandleFunc("POST /api/register-request", s.registerRequest)
	mux.HandleFunc("POST /api/readings", s.reading)
	mux.HandleFunc("POST /api/novels", func(w http.ResponseWriter, r *http.Request) { s.saveNovel(w, r, "") })
	mux.HandleFunc("PUT /api/novels/{id}", func(w http.ResponseWriter, r *http.Request) { s.saveNovel(w, r, r.PathValue("id")) })
	mux.HandleFunc("POST /api/novels/{id}/chapters", func(w http.ResponseWriter, r *http.Request) {
		s.saveChapter(w, r, r.PathValue("id"), "")
	})
	mux.HandleFunc("PUT /api/novels/{id}/chapters/{cid}", func(w http.ResponseWriter, r *http.Request) {
		s.saveChapter(w, r, r.PathValue("id"), r.PathValue("cid"))
	})
	mux.HandleFunc("POST /api/events/{id}/join", func(w http.ResponseWriter, r *http.Request) {
		s.joinEvent(w, r, r.PathValue("id"))
	})
	mux.HandleFunc("GET /api/admin", s.adminData)
	mux.HandleFunc("POST /api/admin/materi", func(w http.ResponseWriter, r *http.Request) { s.adminMateri(w, r, "") })
	mux.HandleFunc("PUT /api/admin/materi/{id}", func(w http.ResponseWriter, r *http.Request) { s.adminMateri(w, r, r.PathValue("id")) })
	mux.HandleFunc("DELETE /api/admin/materi/{id}", func(w http.ResponseWriter, r *http.Request) { s.adminMateri(w, r, r.PathValue("id")) })
	mux.HandleFunc("POST /api/admin/events", func(w http.ResponseWriter, r *http.Request) { s.adminEvent(w, r, "") })
	mux.HandleFunc("PUT /api/admin/events/{id}", func(w http.ResponseWriter, r *http.Request) { s.adminEvent(w, r, r.PathValue("id")) })
	mux.HandleFunc("POST /api/admin/notes", s.adminNote)
	mux.HandleFunc("POST /api/admin/applications/{id}/approve", func(w http.ResponseWriter, r *http.Request) {
		s.adminApplication(w, r, r.PathValue("id"), "approve")
	})
	mux.HandleFunc("POST /api/admin/applications/{id}/reject", func(w http.ResponseWriter, r *http.Request) {
		s.adminApplication(w, r, r.PathValue("id"), "reject")
	})
	mux.HandleFunc("PUT /api/admin/users/{id}", func(w http.ResponseWriter, r *http.Request) { s.adminUser(w, r, r.PathValue("id")) })
	mux.HandleFunc("DELETE /api/admin/users/{id}", func(w http.ResponseWriter, r *http.Request) { s.adminUser(w, r, r.PathValue("id")) })

	sub, _ := fs.Sub(webFS, "web")
	fileServer := http.FileServer(http.FS(sub))
	mux.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
		if strings.HasPrefix(r.URL.Path, "/api/") {
			fail(w, 404, "Endpoint tidak ditemukan")
			return
		}
		// SPA: semua rute halaman dilayani index.html
		if !strings.Contains(r.URL.Path, ".") {
			r.URL.Path = "/"
		}
		fileServer.ServeHTTP(w, r)
	})
	return mux
}

func main() {
	port := os.Getenv("PORT")
	if port == "" {
		port = "8080"
	}
	if _, err := strconv.Atoi(port); err != nil {
		log.Fatalf("PORT tidak valid: %s", port)
	}
	dataFile := os.Getenv("DATA_FILE")
	if dataFile == "" {
		dataFile = "data.json"
	}
	s := &Server{sessions: map[string]string{}, dataFile: dataFile}
	s.load()
	fmt.Printf("AKSPEN RUSA jalan di http://localhost:%s (data: %s)\n", port, dataFile)
	log.Fatal(http.ListenAndServe(":"+port, s.routes()))
}
