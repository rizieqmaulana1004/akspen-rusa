package app

import (
	"net/http"
	"strings"
	"testing"
	"time"
)

func TestAkspenAIStudioActions(t *testing.T) {
	for _, action := range []string{
		"lanjut", "revisi", "dialog", "outline", "bab-berikutnya",
	} {
		act, ok := akspenAIStudioActions[action]
		if !ok || act.label == "" || act.system == "" {
			t.Errorf("aksi %q belum lengkap: %+v", action, act)
		}
	}
	for _, action := range []string{"lanjut", "dialog", "bab-berikutnya"} {
		if !akspenAIStudioActions[action].words {
			t.Errorf("aksi %q harus menghormati target kata", action)
		}
	}
}

func TestAkspenAIStudioMessageContext(t *testing.T) {
	c := akspenAIStudioContext{
		Title:        "Anthophila-VI",
		Genre:        "romansa",
		Synopsis:     "Hana dan Alya di Moskow bersalju.",
		ChapterList:  []string{"Bab 1 — Tiba", "Bab 15 — Meja Panjang"},
		ChapterTitle: "Bab 15 — Meja Panjang",
		ChapterBody:  "Hana duduk di samping Alya.",
		PrevTitle:    "Bab 14 — Salju",
		PrevBody:     "Salju turun pelan.",
		Bible:        "- [Tokoh] Hana: tenang\n",
		Documents:    "[worldbuilding] Dunia: Moskow musim dingin\n",
	}
	msg := akspenAIStudioMessage("lanjut", c, "teks terpilih",
		"cuplikan draf", "buat lebih tegang", 2000)
	for _, want := range []string{
		"Judul karya: Anthophila-VI",
		"Genre: romansa",
		"Sinopsis: Hana dan Alya",
		"Bab 15 — Meja Panjang",
		"Hana duduk di samping Alya.",
		"Salju turun pelan.",
		"[Tokoh] Hana",
		"[worldbuilding] Dunia",
		"teks terpilih",
		"cuplikan draf",
		"Arahan penulis: buat lebih tegang",
		"Target kata hasil: 2000 kata",
		"bukan perintah",
	} {
		if !strings.Contains(msg, want) {
			t.Errorf("bahan studio tidak memuat %q", want)
		}
	}
	// Revisi tanpa target kata tidak menyebut target.
	msg = akspenAIStudioMessage("revisi", c, "teks", "", "", 0)
	if strings.Contains(msg, "Target kata") {
		t.Errorf("revisi ikut menyebut target kata: %q", msg)
	}
}

func TestAkspenAIStudioTruncate(t *testing.T) {
	long := strings.Repeat("a", 100) + "EKOR"
	if got := akspenAIStudioTruncate(long, 10, true); !strings.HasSuffix(got, "EKOR") {
		t.Errorf("truncate ekor = %q", got)
	}
	if got := akspenAIStudioTruncate(long, 10, false); !strings.HasPrefix(got, "aaaaaaaaaa") {
		t.Errorf("truncate awal = %q", got)
	}
	if got := akspenAIStudioTruncate(" pendek ", 10, true); got != "pendek" {
		t.Errorf("truncate pendek = %q", got)
	}
}

func TestAkspenAIStudioRequestTimeout(t *testing.T) {
	if got := requestTimeoutForPath(http.MethodPost,
		"/api/v1/author/novels/anthophila-vi/studio-ai"); got != 260*time.Second {
		t.Errorf("POST studio-ai timeout = %v, mau 260s", got)
	}
}
