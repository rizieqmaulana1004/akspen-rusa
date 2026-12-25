package app

// WebM/Opus sniffing for browser MediaRecorder takes: pure logic,
// no DB. A renamed Matroska or Vorbis-only file must not pass as a
// voice take, and stored .webm names must stream as audio.

import (
	"net/http"
	"net/http/httptest"
	"testing"
)

func ebmlHead(docType, codec string) []byte {
	head := []byte{0x1a, 0x45, 0xdf, 0xa3, 0x42, 0x82}
	head = append(head, []byte(docType)...)
	head = append(head, 0x86)
	head = append(head, []byte(codec)...)
	return append(head, make([]byte, 64)...)
}

func TestAudioExtensionWebmOpus(t *testing.T) {
	webm := ebmlHead("webm", "A_OPUS")
	if ext, ok := audioExtension(webm, "video/webm", "take-1.webm"); !ok || ext != ".webm" {
		t.Fatalf("webm/opus take rejected: %q %v", ext, ok)
	}
	if _, ok := audioExtension(ebmlHead("matroska", "A_OPUS"), "video/webm", "take.webm"); ok {
		t.Fatal("matroska renamed .webm accepted")
	}
	if _, ok := audioExtension(ebmlHead("webm", "A_VORBIS"), "audio/webm", "take.webm"); ok {
		t.Fatal("vorbis-only webm accepted (opus required)")
	}
	if _, ok := audioExtension([]byte("not audio at all"), "audio/webm", "take.webm"); ok {
		t.Fatal("non-EBML bytes accepted as webm")
	}
	if _, ok := audioExtension(webm, "video/webm", "take.mp3"); ok {
		t.Fatal("webm bytes with .mp3 name accepted")
	}
}

func TestAudioNameAndContentTypeWebm(t *testing.T) {
	name := "0123456789abcdef0123456789abcdef.webm"
	if !audioNameRe.MatchString(name) {
		t.Fatal("stored webm name rejected by audioNameRe")
	}
	if got := audioContentType(name); got != "audio/webm; codecs=opus" {
		t.Fatalf("webm content type = %q", got)
	}
	if got := audioContentType("x.mp3"); got != "audio/mpeg" {
		t.Fatalf("mp3 content type = %q", got)
	}
	if audioNameRe.MatchString("../../etc/passwd.webm") {
		t.Fatal("path traversal name accepted")
	}
}

// Real phone/browser formats, decided by magic bytes. Regression:
// Go's DetectContentType reports application/ogg and audio/wave,
// so string-matching audio/ogg / audio/wav rejected every .ogg
// (Firefox Android MediaRecorder) and .wav upload.
func TestAudioExtensionPhoneFormats(t *testing.T) {
	ftyp := func(brand string) []byte {
		b := make([]byte, 64)
		b[3] = 24
		copy(b[4:8], "ftyp")
		copy(b[8:12], brand)
		return b
	}
	oggOpus := append([]byte("OggS\x00"), make([]byte, 32)...)
	oggOpus = append(oggOpus, []byte("OpusHead")...)
	wav := append([]byte("RIFF\x24\x00\x00\x00WAVEfmt "), make([]byte, 32)...)
	cases := []struct {
		name string
		data []byte
		file string
		want string // "" = reject
	}{
		{"safari mp4 brand M4A", ftyp("M4A "), "take.m4a", ".m4a"},
		{"android mp4 brand isom", ftyp("isom"), "take.m4a", ".m4a"},
		{"android recorder .mp4 name", ftyp("mp42"), "REC001.mp4", ".m4a"},
		{"3gp recorder", ftyp("3gp4"), "take.3gp", ".m4a"},
		{"firefox android ogg opus", oggOpus, "bab-1-take-1.ogg", ".ogg"},
		{"whatsapp .opus", oggOpus, "voice.opus", ".ogg"},
		{"wav", wav, "take.wav", ".wav"},
		{"mp3 id3", append([]byte("ID3\x03\x00"), make([]byte, 32)...), "take.mp3", ".mp3"},
		{"mp3 frame sync", append([]byte{0xff, 0xfb, 0x90, 0x00}, make([]byte, 32)...), "take.mp3", ".mp3"},
		{"aac adts", append([]byte{0xff, 0xf1, 0x50, 0x80}, make([]byte, 32)...), "take.aac", ".aac"},
		{"amr", append([]byte("#!AMR\n"), make([]byte, 32)...), "take.amr", ".amr"},
		// Mismatched / fake files stay rejected.
		{"arbitrary binary as m4a", []byte("not audio at all, honestly"), "take.m4a", ""},
		{"ogg bytes as mp3", oggOpus, "take.mp3", ""},
		{"wav bytes as ogg", wav, "take.ogg", ""},
		{"bare ogg container no codec", append([]byte("OggS\x00"), make([]byte, 64)...), "take.ogg", ""},
		{"aac bytes as mp3", append([]byte{0xff, 0xf1, 0x50, 0x80}, make([]byte, 32)...), "take.mp3", ""},
		{"empty", nil, "take.m4a", ""},
	}
	for _, c := range cases {
		// Pass the real sniffed type, as the handlers do, to prove
		// acceptance no longer depends on its exact string.
		ext, ok := audioExtension(c.data, http.DetectContentType(c.data), c.file)
		if c.want == "" {
			if ok {
				t.Errorf("%s: accepted as %q, want reject", c.name, ext)
			}
			continue
		}
		if !ok || ext != c.want {
			t.Errorf("%s: got %q ok=%v, want %q", c.name, ext, ok, c.want)
		}
		// Stored name must pass the serve-side allowlist and map to
		// a playable audio content type.
		stored := "0123456789abcdef0123456789abcdef" + ext
		if !audioNameRe.MatchString(stored) {
			t.Errorf("%s: stored name %q rejected by audioNameRe", c.name, stored)
		}
		if ct := audioContentType(stored); len(ct) < 6 || ct[:6] != "audio/" {
			t.Errorf("%s: content type %q is not audio/*", c.name, ct)
		}
	}
}

// Deadline extension must be a safe no-op on writers that do not
// support it (httptest recorder), never a panic in the handler.
func TestExtendAudioDeadlinesNoPanic(t *testing.T) {
	extendAudioDeadlines(httptest.NewRecorder())
}
