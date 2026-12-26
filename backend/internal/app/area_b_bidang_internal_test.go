package app

// Izin per bidang AKSPEN (2026-12-27): can_write_materials
// tidak lagi membuka kamus/tools/dataset/cover/pengumuman.

import "testing"

func TestBidangPermissionsTerpisah(t *testing.T) {
	bidang := []adminAction{
		actionMaterialsWrite, actionEditorCoverManage,
		actionKamusManage, actionToolsManage, actionDatasetManage,
		actionAnnouncementsManage, actionBankManage,
		actionExamsManage, actionBadgesManage, actionEmailManage,
		actionAccessCodesManage, actionAnalysisManage,
		actionDashboardRead, actionUsersList, actionUsersManage,
		actionSuspendUser, actionHeroManage,
	}
	utama := user{ID: "u", Role: "admin"} // nil = Admin Utama
	superUser := user{ID: "s", Role: "super_admin"}
	kosong := user{ID: "b", Role: "admin", Permissions: []string{}}
	for _, a := range bidang {
		if !userCan(utama, a) || !userCan(superUser, a) {
			t.Errorf("utama/super harus boleh %s", a)
		}
		if userCan(kosong, a) {
			t.Errorf("admin biasa tanpa izin harus ditolak %s", a)
		}
		if !grantableToEmployee(a) {
			t.Errorf("%s harus bisa diberikan ke admin biasa", a)
		}
		satu := user{ID: "b", Role: "admin", Permissions: []string{string(a)}}
		if !userCan(satu, a) {
			t.Errorf("admin biasa berizin %s harus boleh", a)
		}
		for _, lain := range bidang {
			if lain != a && userCan(satu, lain) {
				t.Errorf("izin %s tidak boleh membuka %s", a, lain)
			}
		}
	}
	// AI tetap Super User saja: tidak ada izin bidangnya.
	if _, ok := validateGrantSet([]string{"ai_manage"}); ok {
		t.Error("ai_manage tidak boleh jadi izin yang bisa diberikan")
	}
	if _, ok := validateGrantSet([]string{
		"editor_cover_manage", "kamus_manage", "tools_manage",
		"dataset_manage", "announcements_manage",
	}); !ok {
		t.Error("izin bidang baru harus valid sebagai grant set")
	}
}

func TestBankActionForKind(t *testing.T) {
	if bankActionForKind("pengumuman") != actionAnnouncementsManage {
		t.Error("pengumuman harus bidang announcements_manage")
	}
	for _, kind := range []string{"pengajuan", "arsip", "event"} {
		if bankActionForKind(kind) != actionBankManage {
			t.Errorf("%s harus tetap bank_manage", kind)
		}
	}
}

func TestMaterialCoverOnlyChange(t *testing.T) {
	base := akspenMaterial{
		Slug: "dialog", Title: "Dialog", Theme: "Fondasi",
		Summary: "Ringkasan", Body: "Isi", ImageURL: "/uploads/a.jpg",
		Level: "Dasar", Duration: "5 menit",
		Keywords: []string{"dialog"}, Status: "published", SortOrder: 10,
	}
	cover := base
	cover.ImageURL = "/uploads/b.jpg"
	if !materialCoverOnlyChange(base, cover) {
		t.Error("ganti cover saja harus lolos")
	}
	judul := base
	judul.Title = "Judul lain"
	if materialCoverOnlyChange(base, judul) {
		t.Error("ganti judul bukan cover-only")
	}
	isi := base
	isi.Body = "Isi lain"
	if materialCoverOnlyChange(base, isi) {
		t.Error("ganti isi bukan cover-only")
	}
	urutan := base
	urutan.SortOrder = 20
	if materialCoverOnlyChange(base, urutan) {
		t.Error("ganti urutan bukan cover-only")
	}
}

func TestDashboardMemberOrderWhitelist(t *testing.T) {
	for _, sort := range []string{"", "rajin", "aktif", "nama", "baru", "x; DROP TABLE users"} {
		got := dashboardMemberOrder(sort)
		if got == "" {
			t.Errorf("sort %q menghasilkan urutan kosong", sort)
		}
		for _, bad := range []string{"DROP", ";", "--"} {
			if len(got) > 0 && containsStr(got, bad) {
				t.Errorf("sort %q bocor ke SQL: %s", sort, got)
			}
		}
	}
}

func containsStr(s, sub string) bool {
	for i := 0; i+len(sub) <= len(s); i++ {
		if s[i:i+len(sub)] == sub {
			return true
		}
	}
	return false
}
