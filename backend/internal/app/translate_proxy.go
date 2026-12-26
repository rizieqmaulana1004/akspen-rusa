package app

// Proxy terjemahan Kamus Bahasa Dunia + Translate: browser
// member kadang kena blokir/kuota API gratis (Google gtx
// "Sorry", MyMemory habis), IP server AKSPEN bersih. Server
// mencoba Google lalu MyMemory, hasil di-cache di memori.

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/url"
	"regexp"
	"strings"
	"sync"
	"time"
)

var translateLangRe = regexp.MustCompile(`^[a-z]{2,3}(-[A-Z]{2})?$`)

var (
	translateCacheMu sync.Mutex
	translateCache   = map[string]string{}
)

var translateHTTPClient = &http.Client{Timeout: 8 * time.Second}

func fetchTranslateURL(rawURL string) ([]byte, bool) {
	// Anggaran total per panggilan upstream; dua provider
	// berurutan tetap di bawah timeout request 15 detik.
	ctx, cancel := context.WithTimeout(context.Background(), 6*time.Second)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, rawURL, nil)
	if err != nil {
		return nil, false
	}
	req.Header.Set("User-Agent", "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36")
	res, err := translateHTTPClient.Do(req)
	if err != nil {
		return nil, false
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusOK {
		return nil, false
	}
	body, err := io.ReadAll(io.LimitReader(res.Body, 1<<20))
	return body, err == nil
}

func translateViaGoogle(text, from, to string) string {
	body, ok := fetchTranslateURL("https://translate.googleapis.com/translate_a/single?client=gtx&sl=" +
		url.QueryEscape(from) + "&tl=" + url.QueryEscape(to) + "&dt=t&q=" + url.QueryEscape(text))
	if !ok {
		return ""
	}
	var data []json.RawMessage
	if json.Unmarshal(body, &data) != nil || len(data) == 0 {
		return ""
	}
	var segments [][]json.RawMessage
	if json.Unmarshal(data[0], &segments) != nil {
		return ""
	}
	var out strings.Builder
	for _, seg := range segments {
		if len(seg) == 0 {
			continue
		}
		var part string
		if json.Unmarshal(seg[0], &part) == nil {
			out.WriteString(part)
		}
	}
	return strings.TrimSpace(out.String())
}

func translateViaMyMemory(text, from, to string) string {
	body, ok := fetchTranslateURL("https://api.mymemory.translated.net/get?q=" +
		url.QueryEscape(text) + "&langpair=" + url.QueryEscape(from+"|"+to))
	if !ok {
		return ""
	}
	var data struct {
		ResponseData struct {
			TranslatedText string `json:"translatedText"`
		} `json:"responseData"`
	}
	if json.Unmarshal(body, &data) != nil {
		return ""
	}
	out := strings.TrimSpace(data.ResponseData.TranslatedText)
	if strings.Contains(strings.ToUpper(out), "MYMEMORY WARNING") {
		return ""
	}
	return out
}

// GET /translate?q=akhir&from=id&to=bn
func (s *server) translateProxy(w http.ResponseWriter, r *http.Request) {
	q := strings.TrimSpace(r.URL.Query().Get("q"))
	from := strings.TrimSpace(r.URL.Query().Get("from"))
	to := strings.TrimSpace(r.URL.Query().Get("to"))
	if q == "" || len([]rune(q)) > 2000 ||
		!translateLangRe.MatchString(from) || !translateLangRe.MatchString(to) {
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": "parameter tidak valid"})
		return
	}
	if from == to {
		writeJSON(w, http.StatusOK, map[string]any{"translated": q})
		return
	}
	key := from + "|" + to + "|" + q
	translateCacheMu.Lock()
	cached, hit := translateCache[key]
	translateCacheMu.Unlock()
	if hit {
		writeJSON(w, http.StatusOK, map[string]any{"translated": cached, "source": "cache"})
		return
	}
	out := translateViaGoogle(q, from, to)
	source := "google"
	if out == "" {
		out = translateViaMyMemory(q, from, to)
		source = "mymemory"
	}
	if out == "" {
		writeJSON(w, http.StatusBadGateway, map[string]any{"error": "terjemahan belum bisa"})
		return
	}
	translateCacheMu.Lock()
	if len(translateCache) >= 2000 {
		translateCache = map[string]string{}
	}
	translateCache[key] = out
	translateCacheMu.Unlock()
	writeJSON(w, http.StatusOK, map[string]any{"translated": out, "source": source})
}
