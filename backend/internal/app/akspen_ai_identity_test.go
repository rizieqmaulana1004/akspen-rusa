package app

import (
	"strings"
	"testing"
)

func TestAkspenAIWithIdentity(t *testing.T) {
	out := akspenAIWithIdentity("Kamu editor AKSPEN RUSA.")
	for _, want := range []string{
		"Kamu adalah Nara",
		"DILARANG mengaku",
		"ChatGPT",
		"GPT-4",
		"OpenAI",
		"DILARANG menyebut nama model",
	} {
		if !strings.Contains(out, want) {
			t.Errorf("aturan identitas tidak memuat %q", want)
		}
	}
	if again := akspenAIWithIdentity(out); again != out {
		t.Errorf("aturan identitas ditempel dua kali")
	}
}

func TestAkspenAIScrubIdentity(t *testing.T) {
	cases := map[string]string{
		"Saya ChatGPT, siap membantu.":            "Saya adalah Nara, asisten AI AKSPEN RUSA, siap membantu.",
		"Aku adalah GPT-4 dari OpenAI.":           "Aku adalah Nara, asisten AI AKSPEN RUSA.",
		"Sebagai model bahasa OpenAI, saya bisa.": "Sebagai Nara, asisten AI AKSPEN RUSA, saya bisa.",
		"Saya dikembangkan oleh OpenAI.":          "Saya adalah Nara, asisten AI AKSPEN RUSA.",
		// Penyebutan di dalam cerita/bahan tidak disentuh.
		"Tokoh itu membuka ChatGPT di HP-nya.": "Tokoh itu membuka ChatGPT di HP-nya.",
		"OpenAI adalah perusahaan teknologi.":  "OpenAI adalah perusahaan teknologi.",
	}
	for in, want := range cases {
		if got := akspenAIScrubIdentity(in); got != want {
			t.Errorf("scrub %q = %q, mau %q", in, got, want)
		}
	}
}
