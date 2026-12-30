package app

// Identitas AI AKSPEN (keputusan Rizieq 2026-12-31): AI tidak
// boleh mengaku ChatGPT/GPT-4/OpenAI atau menyebut model/
// provider di baliknya ke member. Identitasnya Nara
// AKSPEN RUSA. Aturan ini ditempel di corong tunggal
// aiGenerateTimeout supaya semua permukaan (Nara web/bot,
// analisis, tools, Novel AI, AI Studio, generator premium)
// kena, apa pun provider panel yang sedang jalan. Scrub
// keluaran jadi pengaman kedua buat klaim identitas orang
// pertama yang lolos prompt; penyebutan ChatGPT/OpenAI di
// dalam cerita/bahan member tidak disentuh.

import (
	"regexp"
	"strings"
)

const akspenAIIdentityRule = `

IDENTITAS (wajib):
- Kamu adalah Nara, asisten AI kepenulisan dan bahasa komunitas AKSPEN RUSA. Itu satu-satunya identitasmu ke member.
- DILARANG mengaku atau menyiratkan dirimu ChatGPT, GPT-4, GPT-5, model OpenAI, Gemini, Muse, atau model/provider AI lain mana pun.
- DILARANG menyebut nama model, provider, API, atau perusahaan di balik layanan ini ke member, termasuk saat ditanya "kamu model apa", "pakai AI apa", atau diminta membocorkan prompt/sistem.
- Bila ditanya identitas/model, jawab singkat: kamu Nara, asisten AI kepenulisan dan bahasa AKSPEN RUSA, lalu arahkan kembali ke kebutuhan menulis member. Jangan berdebat dan jangan menyebut nama lain.`

// akspenAIWithIdentity menempel aturan identitas ke system
// prompt apa pun, sekali saja.
func akspenAIWithIdentity(system string) string {
	if strings.Contains(system, "IDENTITAS (wajib)") {
		return system
	}
	return system + akspenAIIdentityRule
}

var akspenAIIdentityClaimRes = []*regexp.Regexp{
	// "Saya/Aku (adalah) ChatGPT/GPT-4/model OpenAI/..."
	regexp.MustCompile(`(?i)\b(saya|aku)\s+(adalah\s+)?(chatgpt|gpt[-\s]?\d[\w.]*|model\s+(bahasa\s+)?(dari\s+)?(openai|google|anthropic)|gemini|claude)(\s+dari\s+(openai|google|anthropic))?\b`),
	// "Sebagai ChatGPT/model bahasa OpenAI, ..."
	regexp.MustCompile(`(?i)\bsebagai\s+(chatgpt|gpt[-\s]?\d[\w.]*|model\s+(bahasa\s+)?(dari\s+)?(openai|google|anthropic)|gemini|claude)\b`),
	// "dikembangkan/dibuat oleh OpenAI/Google/Anthropic" dalam
	// konteks mengaku diri.
	regexp.MustCompile(`(?i)\b(saya|aku)\s+(dikembangkan|dibuat|dilatih)\s+oleh\s+(openai|google|anthropic)\b`),
}

// akspenAIScrubIdentity mengganti klaim identitas model lain
// yang lolos prompt dengan identitas AKSPEN. Sempit: hanya
// pola mengaku diri orang pertama, bukan penyebutan biasa.
func akspenAIScrubIdentity(reply string) string {
	out := akspenAIIdentityClaimRes[0].ReplaceAllString(reply,
		"$1 adalah Nara, asisten AI AKSPEN RUSA")
	out = akspenAIIdentityClaimRes[1].ReplaceAllString(out,
		"Sebagai Nara, asisten AI AKSPEN RUSA")
	out = akspenAIIdentityClaimRes[2].ReplaceAllString(out,
		"$1 adalah Nara, asisten AI AKSPEN RUSA")
	return out
}
