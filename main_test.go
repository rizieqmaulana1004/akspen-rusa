package main

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func testServer(t *testing.T) (*Server, http.Handler) {
	t.Helper()
	s := &Server{sessions: map[string]string{}, dataFile: t.TempDir() + "/data.json"}
	s.load()
	return s, s.routes()
}

func call(t *testing.T, h http.Handler, method, path, body string, cookies []*http.Cookie) *httptest.ResponseRecorder {
	t.Helper()
	req := httptest.NewRequest(method, path, strings.NewReader(body))
	for _, c := range cookies {
		req.AddCookie(c)
	}
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	return rec
}

func login(t *testing.T, h http.Handler, username string) []*http.Cookie {
	t.Helper()
	rec := call(t, h, "POST", "/api/login", `{"username":"`+username+`","password":"akspen123"}`, nil)
	if rec.Code != 200 {
		t.Fatalf("login %s: %d %s", username, rec.Code, rec.Body)
	}
	return rec.Result().Cookies()
}

func TestRolePermissions(t *testing.T) {
	cases := []struct {
		actor, target Role
		want          bool
	}{
		{RoleSuper, RoleAdminUtama, true},
		{RoleSuper, RoleSuper, true},
		{RoleAdminUtama, RoleAdmin, true},
		{RoleAdminUtama, RoleSuper, false},
		{RoleAdmin, RoleMember, true},
		{RoleAdmin, RolePengunjung, true},
		{RoleAdmin, RoleAdmin, false},
		{RoleAdmin, RoleAdminUtama, false},
		{RoleMember, RoleMember, false},
	}
	for _, c := range cases {
		if got := canManageUser(c.actor, c.target); got != c.want {
			t.Errorf("canManageUser(%s,%s)=%v want %v", c.actor, c.target, got, c.want)
		}
	}
}

func TestAdminCannotManageAdminViaAPI(t *testing.T) {
	_, h := testServer(t)
	admin := login(t, h, "admin")
	rec := call(t, h, "PUT", "/api/admin/users/u-utama", `{"name":"X","role":"member"}`, admin)
	if rec.Code != 403 {
		t.Fatalf("admin mengelola admin utama harus 403, dapat %d", rec.Code)
	}
	rec = call(t, h, "PUT", "/api/admin/users/u-sinta", `{"name":"Sinta Laras","bio":"Penulis"}`, admin)
	if rec.Code != 200 {
		t.Fatalf("admin mengelola member harus 200, dapat %d %s", rec.Code, rec.Body)
	}
	member := login(t, h, "sinta")
	if rec := call(t, h, "GET", "/api/admin", "", member); rec.Code != 403 {
		t.Fatalf("member membuka bank data harus 403, dapat %d", rec.Code)
	}
}

func TestRegistrationNeedsApproval(t *testing.T) {
	_, h := testServer(t)
	rec := call(t, h, "POST", "/api/register-request",
		`{"name":"Calon","username":"calon","email":"c@x.id","password":"rahasia123","reason":"sudah gabung grup"}`, nil)
	if rec.Code != 201 {
		t.Fatalf("pengajuan: %d %s", rec.Code, rec.Body)
	}
	// belum bisa login sebelum disetujui
	rec = call(t, h, "POST", "/api/login", `{"username":"calon","password":"rahasia123"}`, nil)
	if rec.Code != 401 {
		t.Fatalf("login sebelum persetujuan harus 401, dapat %d", rec.Code)
	}
	admin := login(t, h, "admin")
	rec = call(t, h, "GET", "/api/admin", "", admin)
	var data struct {
		Applications []Application `json:"applications"`
	}
	json.NewDecoder(bytes.NewReader(rec.Body.Bytes())).Decode(&data)
	if len(data.Applications) != 1 {
		t.Fatalf("pengajuan di bank data: %d", len(data.Applications))
	}
	rec = call(t, h, "POST", "/api/admin/applications/"+data.Applications[0].ID+"/approve", `{}`, admin)
	if rec.Code != 200 {
		t.Fatalf("setujui: %d %s", rec.Code, rec.Body)
	}
	rec = call(t, h, "POST", "/api/login", `{"username":"calon","password":"rahasia123"}`, nil)
	if rec.Code != 200 {
		t.Fatalf("login setelah persetujuan: %d", rec.Code)
	}
}

func TestSmokePagesAndBootstrap(t *testing.T) {
	_, h := testServer(t)
	for _, path := range []string{"/", "/materi", "/novel", "/event", "/admin", "/api/health", "/styles.css", "/app.js"} {
		if rec := call(t, h, "GET", path, "", nil); rec.Code != 200 {
			t.Errorf("GET %s: %d", path, rec.Code)
		}
	}
	rec := call(t, h, "GET", "/api/bootstrap", "", nil)
	var boot struct {
		Materi []Materi `json:"materi"`
		Novels []Novel  `json:"novels"`
		Events []Event  `json:"events"`
	}
	json.NewDecoder(bytes.NewReader(rec.Body.Bytes())).Decode(&boot)
	terbit, hold := 0, 0
	for _, m := range boot.Materi {
		if m.Status == "terbit" {
			terbit++
		} else {
			hold++
		}
	}
	if terbit != 4 || hold != 3 {
		t.Errorf("materi terbit/hold = %d/%d, want 4/3", terbit, hold)
	}
	if len(boot.Novels) == 0 || len(boot.Events) == 0 {
		t.Error("seed novel/event kosong")
	}
	// draf bab tidak bocor ke pengunjung
	for _, n := range boot.Novels {
		for _, c := range n.Chapters {
			if c.Status != "terbit" {
				t.Errorf("draf bab %s bocor ke pengunjung", c.ID)
			}
		}
	}
	// tidak ada jejak monetisasi di bootstrap publik
	if strings.Contains(rec.Body.String(), "koin") {
		t.Error("bootstrap mengandung koin")
	}
}

func TestMemberWritesNovelChapter(t *testing.T) {
	_, h := testServer(t)
	member := login(t, h, "sinta")
	rec := call(t, h, "POST", "/api/novels", `{"title":"Novel Uji","synopsis":"uji","tags":["Uji"]}`, member)
	if rec.Code != 201 {
		t.Fatalf("buat novel: %d %s", rec.Code, rec.Body)
	}
	var n Novel
	json.NewDecoder(bytes.NewReader(rec.Body.Bytes())).Decode(&n)
	rec = call(t, h, "POST", "/api/novels/"+n.ID+"/chapters",
		`{"title":"Bab Uji","body":"Isi.","status":"terbit","number":1}`, member)
	if rec.Code != 201 {
		t.Fatalf("buat bab: %d %s", rec.Code, rec.Body)
	}
	other := login(t, h, "bimo")
	rec = call(t, h, "PUT", "/api/novels/"+n.ID, `{"title":"Dibajak"}`, other)
	if rec.Code != 403 {
		t.Fatalf("member lain mengubah novel harus 403, dapat %d", rec.Code)
	}
}
