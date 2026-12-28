package app

// Export naskah Studio Sastra pribadi: PDF, DOCX, EPUB, TXT, MD.
//
// Isi bab diparse menjadi blok terstruktur (paragraf, judul bagian,
// kutipan, pemisah, dan kotak teks chat/dokumen/sistem/catatan/
// status) supaya kotak teks tidak melebur jadi satu paragraf polos:
//   - PDF: kartu bergaya digambar vektor (latar, border, pill level,
//     bar HP/MP) mengikuti warna/model pilihan penulis.
//   - DOCX: OpenXML asli, kartu tabel berarsir (manuscript_docx.go).
//   - EPUB: kartu HTML bergaya inline (tabel bar untuk status).
//   - TXT/MD: kotak teks berbingkai / blockquote dengan bar teks.
// Semua dibangun hanya dari stdlib (tanpa dependensi baru).

import (
	"archive/zip"
	"bytes"
	"fmt"
	"html"
	"math"
	"sort"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"
)

// exportStat is one status-sheet row ready for export.
type exportStat struct {
	Label   string
	Display string
	Percent float64
	HasBar  bool
}

// exportBubble is one chat bubble ready for export.
type exportBubble struct {
	From string
	Side string // left | right | center
	Text string
}

// exportBlock is one structured block of a chapter body.
// Kind: paragraph | heading | quote | divider | image |
// chat | document | system | note | status.
// Blok image: Text = keterangan, ImageURL = URL media kita;
// ImageJPEG/ImageW/ImageH terisi hanya untuk export PDF/DOCX
// sesudah fetch terjaga (akspen_r2.go), kosong = placeholder.
type exportBlock struct {
	Kind      string
	Text      string
	Title     string
	Lines     []string
	Bubbles   []exportBubble
	Name      string
	Level     string // "Lv. 12" or ""
	Subtitle  string
	Stats     []exportStat
	Color     string
	TextColor string
	Variant   string
	Align     string
	ImageURL  string
	// ImageWidthPct: lebar tampil persen lebar teks
	// (10-100, bawaan 85 dari title markdown "65%").
	ImageWidthPct int
	// ImageTitle: title markdown mentah, dipertahankan
	// apa adanya di export MD.
	ImageTitle string
	ImageJPEG  []byte
	ImageW     int
	ImageH     int
}

func (b exportBlock) isBox() bool {
	switch b.Kind {
	case "chat", "document", "system", "note", "status":
		return true
	}
	return false
}

// exportChapterData is one chapter ready for file export.
type exportChapterData struct {
	Heading string
	Body    string
	Blocks  []exportBlock
}

// blocks returns structured blocks, falling back to plain
// paragraphs when only Body was supplied (older callers/tests).
func (ch exportChapterData) blocks() []exportBlock {
	if len(ch.Blocks) > 0 {
		return ch.Blocks
	}
	var out []exportBlock
	for _, para := range exportParagraphs(ch.Body) {
		out = append(out, exportBlock{Kind: "paragraph", Text: para})
	}
	return out
}

// exportParagraphs splits a plain body into paragraphs on blank
// lines; single newlines inside a paragraph become spaces.
func exportParagraphs(body string) []string {
	var out []string
	for _, block := range strings.Split(strings.ReplaceAll(body, "\r\n", "\n"), "\n\n") {
		para := strings.TrimSpace(strings.Join(strings.Fields(block), " "))
		if para != "" {
			out = append(out, para)
		}
	}
	if len(out) == 0 && strings.TrimSpace(body) != "" {
		out = append(out, strings.TrimSpace(body))
	}
	return out
}

// --- Palet kotak teks (cermin frontend lib/textBoxStyle.ts) -----------------

type exportPalette struct {
	Accent   string
	Strong   string
	Tint     string
	Border   string
	DarkBg   string
	OnAccent string
	Text     string
}

var exportPalettes = map[string]exportPalette{
	"ice":      {"#2563c4", "#0a2a5e", "#e8f4fd", "#9cc8e8", "#0b2a3f", "#082f49", "#0a2a5e"},
	"graphite": {"#64748b", "#334155", "#eef1f5", "#b6c0cf", "#1c1c1f", "#f8fafc", "#334155"},
	"sand":     {"#c8a165", "#8a6d3b", "#f7efe0", "#dcc39a", "#2e2417", "#2e2417", "#8a6d3b"},
	"sage":     {"#7d9b76", "#4c6b4f", "#edf3ec", "#b9cdb4", "#1e2a20", "#1e2a20", "#4c6b4f"},
	"rose":     {"#c98a94", "#96505e", "#f9edee", "#e2bcc2", "#2f1e23", "#2f1e23", "#96505e"},
	"plum":     {"#9a7bb8", "#6d4c7d", "#f2ecf7", "#cdb8dd", "#271d33", "#271d33", "#6d4c7d"},
}

func paletteForBlock(b exportBlock) exportPalette {
	p, ok := exportPalettes[b.Color]
	if !ok {
		p = exportPalettes["ice"]
	}
	if tc, ok := exportPalettes[b.TextColor]; ok {
		p.Text = tc.Strong
		p.Strong = tc.Strong
	}
	return p
}

// boxSurface resolves background/border/text for a box variant.
// plain = tanpa kartu, lined = garis aksen kiri, dark = panel
// gelap teks terang, selain itu kartu tint (bawaan).
func boxSurface(b exportBlock) (bg, border, text, title string) {
	p := paletteForBlock(b)
	switch b.Variant {
	case "plain", "lined":
		return "transparent", "transparent", "#1f2937", p.Strong
	case "dark":
		t := "#f5f2ea"
		if b.TextColor != "" {
			// Warna teks pilihan penulis tetap dihormati, tapi
			// pakai nada terang paletnya agar terbaca di gelap.
			t = "#f5f2ea"
		}
		return p.DarkBg, p.Border, t, t
	default:
		text = "#1f2937"
		if b.TextColor != "" {
			text = p.Text
		}
		return p.Tint, p.Border, text, p.Strong
	}
}

func boxLabel(kind string) string {
	switch kind {
	case "chat":
		return "Chat"
	case "document":
		return "Dokumen"
	case "system":
		return "Notifikasi Sistem"
	case "note":
		return "Catatan"
	case "status":
		return "Status"
	}
	return ""
}

// --- HTML bersama DOC + EPUB -------------------------------------------------

func esc(s string) string { return html.EscapeString(s) }

func alignCSS(align, fallback string) string {
	switch align {
	case "left", "center", "right", "justify":
		return align
	}
	return fallback
}

// exportBoxHTML renders one text box as a styled card for EPUB.
// Inline styles only; status bars are table cells.
func exportBoxHTML(b exportBlock) string {
	p := paletteForBlock(b)
	bg, border, text, titleColor := boxSurface(b)
	align := alignCSS(b.Align, "left")
	style := "margin:1em 0;padding:14px 18px;border-radius:12px;" +
		"font-family:Helvetica,Arial,sans-serif;color:" + text + ";" +
		"text-align:" + align + ";page-break-inside:avoid;"
	switch b.Variant {
	case "plain":
		style += "background:transparent;border:none;padding-left:0;padding-right:0;"
	case "lined":
		style += "background:transparent;border:none;border-left:3px solid " + p.Accent + ";border-radius:0;"
	default:
		style += "background:" + bg + ";border:1.5px solid " + border + ";"
	}
	var s strings.Builder
	fmt.Fprintf(&s, "<div class=\"aks-box aks-box-%s\" style=\"%s\">\n", b.Kind, style)

	switch b.Kind {
	case "status":
		name := b.Name
		if strings.TrimSpace(name) == "" {
			name = boxLabel("status")
		}
		s.WriteString("<p style=\"margin:0;text-indent:0;text-align:left;\">")
		fmt.Fprintf(&s, "<strong style=\"font-size:15pt;color:%s;\">%s</strong>",
			titleColor, esc(name))
		if b.Level != "" {
			fmt.Fprintf(&s, " <span style=\"background:%s;color:%s;border-radius:999px;"+
				"padding:1px 10px;font-size:9pt;font-weight:bold;\">%s</span>",
				p.Accent, p.OnAccent, esc(b.Level))
		}
		s.WriteString("</p>\n")
		if b.Subtitle != "" {
			fmt.Fprintf(&s, "<p style=\"margin:2px 0 0;text-indent:0;text-align:left;"+
				"font-size:10.5pt;font-weight:bold;color:%s;\">%s</p>\n",
				titleColor, esc(b.Subtitle))
		}
		s.WriteString("<table style=\"width:100%;border-collapse:collapse;margin-top:10px;\" " +
			"cellspacing=\"0\" cellpadding=\"0\">\n")
		for _, st := range b.Stats {
			s.WriteString("<tr>")
			fmt.Fprintf(&s, "<td style=\"width:64px;padding:4px 8px 4px 0;font-size:10.5pt;"+
				"font-weight:bold;color:%s;white-space:nowrap;\">%s</td>",
				titleColor, esc(st.Label))
			if st.HasBar {
				pct := math.Min(100, math.Max(0, st.Percent))
				track := "#ffffff"
				if b.Variant == "dark" {
					track = "rgba(245,242,234,0.18)"
				}
				fmt.Fprintf(&s, "<td style=\"padding:4px 8px;\">"+
					"<table style=\"width:100%%;border-collapse:collapse;\" cellspacing=\"0\" cellpadding=\"0\"><tr>"+
					"<td style=\"width:%.1f%%;background:%s;height:9px;border-radius:5px;font-size:1px;\">&#160;</td>"+
					"<td style=\"width:%.1f%%;background:%s;height:9px;border-radius:5px;font-size:1px;\">&#160;</td>"+
					"</tr></table></td>", pct, p.Accent, 100-pct, track)
			} else {
				s.WriteString("<td style=\"padding:4px 8px;\"></td>")
			}
			fmt.Fprintf(&s, "<td style=\"width:76px;padding:4px 0 4px 8px;text-align:right;"+
				"font-size:10.5pt;font-weight:bold;color:%s;white-space:nowrap;\">%s</td>",
				text, esc(st.Display))
			s.WriteString("</tr>\n")
		}
		s.WriteString("</table>\n")

	case "chat":
		for _, bubble := range b.Bubbles {
			side := bubble.Side
			if side != "right" && side != "center" {
				side = "left"
			}
			bubbleBg, bubbleText := "#ffffff", text
			if b.Variant == "dark" {
				bubbleBg = "rgba(245,242,234,0.10)"
			}
			if side == "right" {
				bubbleBg, bubbleText = p.Accent, "#ffffff"
			}
			fmt.Fprintf(&s, "<table style=\"width:100%%;border-collapse:collapse;margin:6px 0;\" "+
				"cellspacing=\"0\" cellpadding=\"0\"><tr><td align=\"%s\" style=\"text-align:%s;\">",
				side, side)
			if strings.TrimSpace(bubble.From) != "" {
				fmt.Fprintf(&s, "<div style=\"font-size:9pt;font-weight:bold;color:%s;margin-bottom:2px;\">%s</div>",
					titleColor, esc(bubble.From))
			}
			fmt.Fprintf(&s, "<div style=\"display:inline-block;max-width:85%%;background:%s;color:%s;"+
				"border:1px solid %s;border-radius:14px;padding:8px 13px;font-size:11pt;"+
				"line-height:1.5;text-align:left;\">%s</div>",
				bubbleBg, bubbleText, border, esc(bubble.Text))
			s.WriteString("</td></tr></table>\n")
		}

	default:
		title := strings.TrimSpace(b.Title)
		if title == "" {
			title = boxLabel(b.Kind)
		}
		titleAlign := align
		if b.Kind == "document" && b.Align == "" {
			titleAlign = "center"
		}
		extra := ""
		if b.Kind == "document" {
			extra = "border-bottom:1px solid " + border + ";padding-bottom:8px;"
		}
		fmt.Fprintf(&s, "<p style=\"margin:0 0 8px;text-indent:0;text-align:%s;"+
			"font-size:10.5pt;font-weight:bold;letter-spacing:0.14em;"+
			"text-transform:uppercase;color:%s;%s\">%s</p>\n",
			titleAlign, titleColor, extra, esc(title))
		for _, line := range b.Lines {
			italic := ""
			if b.Kind == "note" {
				italic = "font-style:italic;"
			}
			fmt.Fprintf(&s, "<p style=\"margin:0 0 6px;text-indent:0;text-align:%s;"+
				"font-size:11pt;line-height:1.6;%s\">%s</p>\n",
				alignCSS(b.Align, "justify"), italic, esc(line))
		}
	}
	s.WriteString("</div>\n")
	return s.String()
}

// exportBlocksHTML renders chapter blocks for EPUB.
func exportBlocksHTML(blocks []exportBlock) string {
	if len(blocks) == 0 {
		return "<p><em>(bab kosong)</em></p>\n"
	}
	var s strings.Builder
	prevKind := ""
	for _, b := range blocks {
		switch {
		case b.isBox():
			s.WriteString(exportBoxHTML(b))
		case b.Kind == "heading":
			fmt.Fprintf(&s, "<h3 style=\"text-align:%s;font-size:13pt;letter-spacing:0.16em;"+
				"text-transform:uppercase;color:#0a2a5e;margin:1.4em 0 0.8em;\">%s</h3>\n",
				alignCSS(b.Align, "center"), esc(b.Text))
		case b.Kind == "quote":
			fmt.Fprintf(&s, "<blockquote style=\"margin:1em 0 1em 0.4em;padding-left:16px;"+
				"border-left:3px solid #38bdf8;font-style:italic;text-align:%s;\">%s</blockquote>\n",
				alignCSS(b.Align, "justify"), esc(b.Text))
		case b.Kind == "divider":
			s.WriteString("<p style=\"text-align:center;text-indent:0;color:#2563c4;margin:1.2em 0;\">* * *</p>\n")
		case b.Kind == "image":
			s.WriteString("<figure style=\"margin:1em 0;text-align:center;\">")
			pct := b.ImageWidthPct
			if pct < 10 || pct > 100 {
				pct = 85
			}
			fmt.Fprintf(&s, "<img src=\"%s\" alt=\"%s\" style=\"width:%d%%;max-width:100%%;height:auto;\"/>",
				esc(b.ImageURL), esc(b.Text), pct)
			if strings.TrimSpace(b.Text) != "" {
				fmt.Fprintf(&s, "<figcaption style=\"font-size:10pt;font-style:italic;color:#475569;margin-top:4px;\">%s</figcaption>",
					esc(b.Text))
			}
			s.WriteString("</figure>\n")
		default:
			indent := "1.25cm"
			if prevKind != "paragraph" {
				indent = "0"
			}
			fmt.Fprintf(&s, "<p style=\"text-align:%s;text-indent:%s;\">%s</p>\n",
				alignCSS(b.Align, "justify"), indent, esc(b.Text))
		}
		prevKind = b.Kind
	}
	return s.String()
}

// --- PDF -------------------------------------------------------------------

// pdfText maps a string to WinAnsi-safe bytes for a PDF literal
// string (already escaped for parentheses/backslash).
func pdfText(s string) string {
	replacer := strings.NewReplacer(
		"‘", "'", "’", "'", "‚", ",",
		"“", "\"", "”", "\"", "„", "\"",
		"–", "-", "—", "-", "―", "-",
		"…", "...", "•", "-", "·", "-",
		"\u00a0", " ", "\u200b", "",
		"«", "\"", "»", "\"",
	)
	s = replacer.Replace(s)
	var b strings.Builder
	for _, r := range s {
		switch {
		case r == '(' || r == ')' || r == '\\':
			b.WriteByte('\\')
			b.WriteRune(r)
		case r >= 0x20 && r <= 0x7e:
			b.WriteRune(r)
		case r >= 0xa1 && r <= 0xff:
			fmt.Fprintf(&b, "\\%03o", r)
		default:
			b.WriteByte('?')
		}
	}
	return b.String()
}

// pdfTextWidth estimates Helvetica text width in points.
func pdfTextWidth(s string, size float64) float64 {
	w := 0.0
	for _, r := range s {
		switch {
		case r == ' ':
			w += 0.28
		case strings.ContainsRune("iIljtf.,:;!'|()[]", r):
			w += 0.30
		case strings.ContainsRune("mMwW", r):
			w += 0.86
		case r >= 'A' && r <= 'Z':
			w += 0.68
		case r >= '0' && r <= '9':
			w += 0.56
		case r == '-':
			w += 0.36
		default:
			w += 0.52
		}
	}
	return w * size
}

// wrapPDFText wraps one paragraph to a point width on word
// boundaries (long words are hard-split).
func wrapPDFText(s string, width, size float64) []string {
	words := strings.Fields(s)
	if len(words) == 0 {
		return nil
	}
	var lines []string
	cur := ""
	flush := func() {
		if cur != "" {
			lines = append(lines, cur)
			cur = ""
		}
	}
	for _, word := range words {
		for pdfTextWidth(word, size) > width && utf8.RuneCountInString(word) > 1 {
			flush()
			r := []rune(word)
			n := 1
			for n < len(r) && pdfTextWidth(string(r[:n+1]), size) <= width {
				n++
			}
			lines = append(lines, string(r[:n]))
			word = string(r[n:])
		}
		if cur == "" {
			cur = word
		} else if pdfTextWidth(cur+" "+word, size) <= width {
			cur += " " + word
		} else {
			flush()
			cur = word
		}
	}
	flush()
	return lines
}

func hexRGB(hex string) (float64, float64, float64) {
	hex = strings.TrimPrefix(strings.TrimSpace(hex), "#")
	if len(hex) != 6 {
		return 0, 0, 0
	}
	v, err := strconv.ParseUint(hex, 16, 32)
	if err != nil {
		return 0, 0, 0
	}
	return float64((v>>16)&0xff) / 255, float64((v>>8)&0xff) / 255, float64(v&0xff) / 255
}

func pdfColor(hex string, stroke bool) string {
	r, g, b := hexRGB(hex)
	op := "rg"
	if stroke {
		op = "RG"
	}
	return fmt.Sprintf("%.3f %.3f %.3f %s", r, g, b, op)
}

// pdfOp is one drawing operation. For text, y is the baseline;
// for rect/rrect/line, y is the bottom edge.
type pdfOp struct {
	kind      string // text | rect | rrect | line | image
	jpeg      []byte // image: data JPEG tersemat
	imgW      int
	imgH      int
	imgName   string // diisi saat objek PDF disusun
	x, y      float64
	w, h      float64
	radius    float64
	text      string
	size      float64
	font      string // F1 | F2 | F3 | F4
	fill      string
	stroke    string
	lineWidth float64
}

type pdfLayout struct {
	pages [][]pdfOp
	ops   []pdfOp
	y     float64 // cursor: top edge of the next element
}

const (
	pdfPageW, pdfPageH = 595.0, 842.0 // A4 pt
	pdfMargin          = 56.0
	pdfTop             = pdfPageH - pdfMargin
	pdfBottom          = pdfMargin
	pdfContentW        = pdfPageW - 2*pdfMargin
)

func newPDFLayout() *pdfLayout {
	return &pdfLayout{y: pdfTop}
}

func (l *pdfLayout) newPage() {
	l.pages = append(l.pages, l.ops)
	l.ops = nil
	l.y = pdfTop
}

// ensure moves to a fresh page when height does not fit.
func (l *pdfLayout) ensure(height float64) {
	if l.y-height < pdfBottom && len(l.ops) > 0 {
		l.newPage()
	}
}

func (l *pdfLayout) add(op pdfOp) { l.ops = append(l.ops, op) }

// textLine draws one line at the cursor and advances by leading.
func (l *pdfLayout) textLine(text string, x, width, size, leading float64, font, align, color string) {
	l.ensure(leading)
	tw := pdfTextWidth(text, size)
	tx := x
	switch align {
	case "center":
		tx = x + math.Max(0, (width-tw)/2)
	case "right":
		tx = x + math.Max(0, width-tw)
	}
	l.y -= leading
	l.add(pdfOp{kind: "text", x: tx, y: l.y + (leading-size)*0.35,
		text: text, size: size, font: font, fill: color})
}

// wrapped draws wrapped text; gap is space before the block,
// indentFirst indents only the first line (novel typesetting).
func (l *pdfLayout) wrapped(text string, size, leading, gap, indentFirst float64, font, align, color string) {
	lines := wrapPDFText(text, pdfContentW-indentFirst, size)
	// Re-wrap continuation lines at full width when indented.
	if indentFirst > 0 && len(lines) > 1 {
		rest := strings.Join(lines[1:], " ")
		lines = append(lines[:1], wrapPDFText(rest, pdfContentW, size)...)
	}
	l.y -= gap
	for i, line := range lines {
		x, width := pdfMargin, pdfContentW
		if i == 0 {
			x += indentFirst
			width -= indentFirst
		}
		l.textLine(line, x, width, size, leading, font, align, color)
	}
}

// pdfBoxItem is one row/paragraph inside a box card; draw renders
// it with its top edge at topY.
type pdfBoxItem struct {
	height float64
	draw   func(topY float64) []pdfOp
}

// boxItems builds the inner rows of a text box card.
func boxItems(b exportBlock, innerW float64) []pdfBoxItem {
	p := paletteForBlock(b)
	_, _, textColor, titleColor := boxSurface(b)
	align := alignCSS(b.Align, "left")
	var items []pdfBoxItem

	addWrapped := func(text string, size, leading, gap float64, font, color, al string) {
		lines := wrapPDFText(text, innerW, size)
		for i, line := range lines {
			line, i := line, i
			h := leading
			if i == 0 {
				h += gap
			}
			items = append(items, pdfBoxItem{height: h, draw: func(topY float64) []pdfOp {
				tw := pdfTextWidth(line, size)
				tx := pdfMargin + 18
				switch al {
				case "center":
					tx += math.Max(0, (innerW-tw)/2)
				case "right":
					tx += math.Max(0, innerW-tw)
				}
				return []pdfOp{{kind: "text", x: tx, y: topY - h + (leading-size)*0.35,
					text: line, size: size, font: font, fill: color}}
			}})
		}
	}

	switch b.Kind {
	case "status":
		name := b.Name
		if strings.TrimSpace(name) == "" {
			name = boxLabel("status")
		}
		items = append(items, pdfBoxItem{height: 22, draw: func(topY float64) []pdfOp {
			ops := []pdfOp{{kind: "text", x: pdfMargin + 18, y: topY - 17,
				text: name, size: 14, font: "F2", fill: titleColor}}
			if b.Level != "" {
				pw := pdfTextWidth(b.Level, 9) + 18
				px := pdfMargin + 18 + pdfTextWidth(name, 14) + 10
				ops = append(ops,
					pdfOp{kind: "rrect", x: px, y: topY - 20, w: pw, h: 16, radius: 8, fill: p.Accent},
					pdfOp{kind: "text", x: px + 9, y: topY - 15,
						text: b.Level, size: 9, font: "F2", fill: p.OnAccent})
			}
			return ops
		}})
		if b.Subtitle != "" {
			addWrapped(b.Subtitle, 10.5, 15, 1, "F2", titleColor, "left")
		}
		for _, st := range b.Stats {
			st := st
			items = append(items, pdfBoxItem{height: 20, draw: func(topY float64) []pdfOp {
				base := topY - 15
				ops := []pdfOp{
					{kind: "text", x: pdfMargin + 18, y: base,
						text: st.Label, size: 10.5, font: "F2", fill: titleColor},
					{kind: "text", x: pdfMargin + 18 + innerW - pdfTextWidth(st.Display, 10.5),
						y: base, text: st.Display, size: 10.5, font: "F2", fill: textColor},
				}
				if st.HasBar {
					barX := pdfMargin + 18 + 58
					barW := innerW - 58 - 82
					track := "#ffffff"
					if b.Variant == "dark" {
						track = "#4a4238"
					}
					ops = append(ops, pdfOp{kind: "rrect", x: barX, y: base - 1,
						w: barW, h: 8, radius: 4, fill: track})
					fillW := barW * math.Min(100, math.Max(0, st.Percent)) / 100
					if fillW > 0 {
						ops = append(ops, pdfOp{kind: "rrect", x: barX, y: base - 1,
							w: math.Max(fillW, 8), h: 8, radius: 4, fill: p.Accent})
					}
				}
				return ops
			}})
		}

	case "chat":
		for _, bubble := range b.Bubbles {
			bubble := bubble
			maxBubbleW := innerW * 0.82
			lines := wrapPDFText(bubble.Text, maxBubbleW-26, 11)
			bubbleW := 0.0
			for _, line := range lines {
				bubbleW = math.Max(bubbleW, pdfTextWidth(line, 11))
			}
			if bubble.From != "" {
				bubbleW = math.Max(bubbleW, pdfTextWidth(bubble.From, 8.5))
			}
			bubbleW = math.Min(maxBubbleW, bubbleW+26)
			nameH := 0.0
			if strings.TrimSpace(bubble.From) != "" {
				nameH = 12
			}
			h := nameH + float64(len(lines))*15 + 14
			items = append(items, pdfBoxItem{height: h + 6, draw: func(topY float64) []pdfOp {
				x := pdfMargin + 18
				switch bubble.Side {
				case "right":
					x += innerW - bubbleW
				case "center":
					x += (innerW - bubbleW) / 2
				}
				bg, fg := "#ffffff", textColor
				if b.Variant == "dark" {
					bg = "#3a352c"
				}
				if bubble.Side == "right" {
					bg, fg = p.Accent, "#ffffff"
				}
				ops := []pdfOp{{kind: "rrect", x: x, y: topY - h, w: bubbleW, h: h,
					radius: 10, fill: bg, stroke: p.Border, lineWidth: 0.7}}
				cy := topY - 7
				if nameH > 0 {
					cy -= 9
					nameColor := titleColor
					if bubble.Side == "right" {
						nameColor = fg
					}
					ops = append(ops, pdfOp{kind: "text", x: x + 13, y: cy,
						text: bubble.From, size: 8.5, font: "F2", fill: nameColor})
					cy -= 3
				}
				for _, line := range lines {
					cy -= 12
					ops = append(ops, pdfOp{kind: "text", x: x + 13, y: cy,
						text: line, size: 11, font: "F1", fill: fg})
					cy -= 3
				}
				return ops
			}})
		}

	default:
		title := strings.TrimSpace(b.Title)
		if title == "" {
			title = boxLabel(b.Kind)
		}
		titleAlign := align
		if b.Kind == "document" && b.Align == "" {
			titleAlign = "center"
		}
		addWrapped(strings.ToUpper(title), 10.5, 15, 0, "F2", titleColor, titleAlign)
		font := "F1"
		if b.Kind == "note" {
			font = "F3"
		}
		for _, line := range b.Lines {
			addWrapped(line, 11, 15.5, 3, font, textColor, alignCSS(b.Align, "left"))
		}
	}
	return items
}

// box draws a text box as a styled card, splitting across pages
// (each segment keeps its own card) when it is taller than a page.
func (l *pdfLayout) box(b exportBlock) {
	p := paletteForBlock(b)
	bg, border, _, _ := boxSurface(b)
	const padX, padY = 18.0, 14.0
	innerW := pdfContentW - 2*padX
	items := boxItems(b, innerW)
	if len(items) == 0 {
		return
	}
	l.y -= 12 // gap before card
	usable := pdfTop - pdfBottom
	i := 0
	for i < len(items) {
		// Fit as many items as this page allows.
		avail := l.y - pdfBottom - 2*padY
		if avail < items[i].height && len(l.ops) > 0 {
			l.newPage()
			avail = usable - 2*padY
		}
		segH := 0.0
		j := i
		for j < len(items) && segH+items[j].height <= avail {
			segH += items[j].height
			j++
		}
		if j == i { // single item taller than page: force it
			j = i + 1
			segH = items[i].height
		}
		cardH := segH + 2*padY
		cardTop := l.y
		switch b.Variant {
		case "plain":
			// tanpa kartu
		case "lined":
			l.add(pdfOp{kind: "line", x: pdfMargin, y: cardTop - cardH,
				w: 0, h: cardH, stroke: p.Accent, lineWidth: 3})
		default:
			l.add(pdfOp{kind: "rrect", x: pdfMargin, y: cardTop - cardH,
				w: pdfContentW, h: cardH, radius: 12,
				fill: bg, stroke: border, lineWidth: 1.2})
		}
		cy := cardTop - padY
		for k := i; k < j; k++ {
			for _, op := range items[k].draw(cy) {
				l.add(op)
			}
			cy -= items[k].height
		}
		l.y = cardTop - cardH
		i = j
		if i < len(items) {
			l.newPage()
		}
	}
	l.y -= 12 // gap after card
}

// image draws one embedded chapter image (or its text
// placeholder when the fetch failed) plus caption.
func (l *pdfLayout) image(b exportBlock) {
	if len(b.ImageJPEG) == 0 || b.ImageW <= 0 || b.ImageH <= 0 {
		l.wrapped(exportImagePlaceholder(b), 10.5, 15, 8, 0,
			"F3", "center", "#475569")
		l.y -= 6
		return
	}
	pct := b.ImageWidthPct
	if pct < 10 || pct > 100 {
		pct = 85
	}
	w := pdfContentW * float64(pct) / 100
	h := w * float64(b.ImageH) / float64(b.ImageW)
	if maxH := pdfTop - pdfBottom - 60; h > maxH {
		w = w * maxH / h
		h = maxH
	}
	l.y -= 10
	l.ensure(h + 24)
	x := pdfMargin + (pdfContentW-w)/2
	l.y -= h
	l.add(pdfOp{kind: "image", x: x, y: l.y, w: w, h: h,
		jpeg: b.ImageJPEG, imgW: b.ImageW, imgH: b.ImageH})
	if strings.TrimSpace(b.Text) != "" {
		l.textLine(b.Text, pdfMargin, pdfContentW, 9.5, 14,
			"F3", "center", "#475569")
	}
	l.y -= 8
}

// buildManuscriptPDF renders title page + chapters as a
// multi-page A4 PDF. Every chapter starts on a fresh page.
func buildManuscriptPDF(title, author string, chapters []exportChapterData) []byte {
	if strings.TrimSpace(title) == "" {
		title = "Tanpa Judul"
	}
	l := newPDFLayout()

	// Halaman judul: tengah halaman, bukan nempel pojok atas.
	l.y = 600
	l.wrapped(title, 26, 34, 0, 0, "F2", "center", "#0a2a5e")
	l.y -= 14
	l.add(pdfOp{kind: "line", x: pdfPageW/2 - 60, y: l.y, w: 120, h: 0,
		stroke: "#38bdf8", lineWidth: 2.5})
	l.y -= 10
	if strings.TrimSpace(author) != "" {
		l.wrapped("oleh "+author, 13, 19, 6, 0, "F1", "center", "#334155")
	}
	l.wrapped("Karya pribadi — diekspor dari Studio Sastra AKSPEN RUSA",
		10, 15, 8, 0, "F3", "center", "#64748b")

	for _, ch := range chapters {
		l.newPage()
		l.y -= 18
		l.wrapped(strings.ToUpper(ch.Heading), 15, 21, 0, 0, "F2", "center", "#0a2a5e")
		l.y -= 10
		l.add(pdfOp{kind: "line", x: pdfPageW/2 - 42, y: l.y, w: 84, h: 0,
			stroke: "#38bdf8", lineWidth: 1.6})
		l.y -= 16
		blocks := ch.blocks()
		if len(blocks) == 0 {
			l.wrapped("(bab kosong)", 11, 16, 0, 0, "F3", "left", "#64748b")
		}
		prevKind := ""
		for _, b := range blocks {
			switch {
			case b.isBox():
				l.box(b)
			case b.Kind == "heading":
				l.wrapped(strings.ToUpper(b.Text), 12.5, 18, 16, 0, "F2",
					alignCSS(b.Align, "center"), "#0a2a5e")
				l.y -= 4
			case b.Kind == "quote":
				lines := wrapPDFText(b.Text, pdfContentW-36, 11)
				l.y -= 8
				for _, line := range lines {
					l.ensure(16)
					l.add(pdfOp{kind: "line", x: pdfMargin + 6, y: l.y - 16,
						h: 16, stroke: "#38bdf8", lineWidth: 2.5})
					l.textLine(line, pdfMargin+24, pdfContentW-36, 11, 16,
						"F3", alignCSS(b.Align, "left"), "#334155")
				}
				l.y -= 8
			case b.Kind == "divider":
				l.wrapped("* * *", 11, 16, 10, 0, "F1", "center", "#2563c4")
				l.y -= 6
			case b.Kind == "image":
				l.image(b)
			default:
				indent := 0.0
				if prevKind == "paragraph" {
					indent = 20
				}
				l.wrapped(b.Text, 11, 16.5, 5, indent, "F1",
					alignCSS(b.Align, "left"), "#111827")
			}
			prevKind = b.Kind
		}
	}
	l.pages = append(l.pages, l.ops)

	// Nomor halaman (halaman judul tanpa nomor).
	for i := range l.pages {
		if i == 0 {
			continue
		}
		label := strconv.Itoa(i)
		l.pages[i] = append(l.pages[i], pdfOp{kind: "text",
			x: pdfPageW/2 - pdfTextWidth(label, 9)/2, y: 34,
			text: label, size: 9, font: "F1", fill: "#94a3b8"})
	}

	// Objects: 1 catalog, 2 pages, 3-6 fonts, then per page
	// (page object, content object) pairs, then one XObject
	// per embedded chapter image.
	imageObjIDs := map[*pdfOp]int{}
	nextImageID := 7 + len(l.pages)*2
	for i := range l.pages {
		for j := range l.pages[i] {
			if l.pages[i][j].kind == "image" {
				l.pages[i][j].imgName = fmt.Sprintf("Im%d", len(imageObjIDs))
				imageObjIDs[&l.pages[i][j]] = nextImageID
				nextImageID++
			}
		}
	}
	var buf bytes.Buffer
	offsets := []int{0}
	writeObj := func(body string) {
		offsets = append(offsets, buf.Len())
		fmt.Fprintf(&buf, "%d 0 obj\n%s\nendobj\n", len(offsets)-1, body)
	}
	buf.WriteString("%PDF-1.4\n%\xe2\xe3\xcf\xd3\n")
	pageObjIDs := make([]int, len(l.pages))
	for i := range l.pages {
		pageObjIDs[i] = 7 + i*2
	}
	kids := make([]string, len(l.pages))
	for i, id := range pageObjIDs {
		kids[i] = fmt.Sprintf("%d 0 R", id)
	}
	writeObj("<< /Type /Catalog /Pages 2 0 R >>")
	writeObj(fmt.Sprintf("<< /Type /Pages /Kids [%s] /Count %d >>",
		strings.Join(kids, " "), len(l.pages)))
	for _, font := range []string{"Helvetica", "Helvetica-Bold",
		"Helvetica-Oblique", "Helvetica-BoldOblique"} {
		writeObj(fmt.Sprintf("<< /Type /Font /Subtype /Type1 /BaseFont /%s "+
			"/Encoding /WinAnsiEncoding >>", font))
	}
	for i, ops := range l.pages {
		contentID := pageObjIDs[i] + 1
		xobjects := ""
		for j := range ops {
			if ops[j].kind == "image" {
				xobjects += fmt.Sprintf("/%s %d 0 R ",
					ops[j].imgName, imageObjIDs[&ops[j]])
			}
		}
		if xobjects != "" {
			xobjects = "/XObject << " + xobjects + ">> "
		}
		writeObj(fmt.Sprintf(
			"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 %.0f %.0f] "+
				"/Resources << /Font << /F1 3 0 R /F2 4 0 R /F3 5 0 R /F4 6 0 R >> %s>> "+
				"/Contents %d 0 R >>", pdfPageW, pdfPageH, xobjects, contentID))
		var stream strings.Builder
		for _, op := range ops {
			switch op.kind {
			case "image":
				fmt.Fprintf(&stream, "q %.1f 0 0 %.1f %.1f %.1f cm /%s Do Q\n",
					op.w, op.h, op.x, op.y, op.imgName)
			case "text":
				fmt.Fprintf(&stream, "BT %s /%s %.1f Tf 1 0 0 1 %.1f %.1f Tm (%s) Tj ET\n",
					pdfColor(op.fill, false), op.font, op.size, op.x, op.y, pdfText(op.text))
			case "line":
				fmt.Fprintf(&stream, "%s %.2f w %.1f %.1f m %.1f %.1f l S\n",
					pdfColor(op.stroke, true), op.lineWidth,
					op.x, op.y, op.x+op.w, op.y+op.h)
			case "rect", "rrect":
				r := op.radius
				if op.kind == "rect" {
					r = 0
				}
				r = math.Min(r, math.Min(op.w, op.h)/2)
				x, y, w, h := op.x, op.y, op.w, op.h
				k := r * 0.5523
				fmt.Fprintf(&stream,
					"%.1f %.1f m %.1f %.1f l %.1f %.1f %.1f %.1f %.1f %.1f c "+
						"%.1f %.1f l %.1f %.1f %.1f %.1f %.1f %.1f c "+
						"%.1f %.1f l %.1f %.1f %.1f %.1f %.1f %.1f c "+
						"%.1f %.1f l %.1f %.1f %.1f %.1f %.1f %.1f c h ",
					x+r, y, x+w-r, y, x+w-r+k, y, x+w, y+r-k, x+w, y+r,
					x+w, y+h-r, x+w, y+h-r+k, x+w-r+k, y+h, x+w-r, y+h,
					x+r, y+h, x+r-k, y+h, x, y+h-r+k, x, y+h-r,
					x, y+r, x, y+r-k, x+r-k, y, x+r, y)
				switch {
				case op.fill != "" && op.fill != "transparent" && op.stroke != "":
					fmt.Fprintf(&stream, "%s %s %.2f w B\n",
						pdfColor(op.fill, false), pdfColor(op.stroke, true), op.lineWidth)
				case op.fill != "" && op.fill != "transparent":
					fmt.Fprintf(&stream, "%s f\n", pdfColor(op.fill, false))
				case op.stroke != "":
					fmt.Fprintf(&stream, "%s %.2f w S\n",
						pdfColor(op.stroke, true), op.lineWidth)
				default:
					stream.WriteString("n\n")
				}
			}
		}
		writeObj(fmt.Sprintf("<< /Length %d >>\nstream\n%sendstream",
			stream.Len(), stream.String()))
	}
	// XObject gambar tersemat (JPEG DCTDecode), urutan id
	// menaik persis urutan penugasan di atas.
	type imageObj struct {
		id int
		op *pdfOp
	}
	imageObjs := make([]imageObj, 0, len(imageObjIDs))
	for op, id := range imageObjIDs {
		imageObjs = append(imageObjs, imageObj{id: id, op: op})
	}
	sort.Slice(imageObjs, func(a, b int) bool {
		return imageObjs[a].id < imageObjs[b].id
	})
	for _, img := range imageObjs {
		writeObj(fmt.Sprintf(
			"<< /Type /XObject /Subtype /Image /Width %d /Height %d "+
				"/ColorSpace /DeviceRGB /BitsPerComponent 8 "+
				"/Filter /DCTDecode /Length %d >>\nstream\n%s\nendstream",
			img.op.imgW, img.op.imgH, len(img.op.jpeg), string(img.op.jpeg)))
	}
	xrefAt := buf.Len()
	total := len(offsets)
	fmt.Fprintf(&buf, "xref\n0 %d\n", total)
	buf.WriteString("0000000000 65535 f \n")
	for id := 1; id < total; id++ {
		fmt.Fprintf(&buf, "%010d 00000 n \n", offsets[id])
	}
	fmt.Fprintf(&buf,
		"trailer\n<< /Size %d /Root 1 0 R >>\nstartxref\n%d\n%%%%EOF\n",
		total, xrefAt)
	return buf.Bytes()
}

// --- EPUB -------------------------------------------------------------------

func epubXHTML(title string, bodyHTML string) string {
	return "<?xml version=\"1.0\" encoding=\"utf-8\"?>\n" +
		"<!DOCTYPE html>\n<html xmlns=\"http://www.w3.org/1999/xhtml\" lang=\"id\" xml:lang=\"id\">\n" +
		"<head><title>" + esc(title) + "</title>" +
		"<style>body{font-family:Georgia,serif;line-height:1.7;margin:5%}" +
		"h1{text-align:center;color:#0a2a5e}p{margin:0 0 0.6em}</style></head>\n<body>\n" +
		bodyHTML + "\n</body>\n</html>\n"
}

// buildManuscriptEPUB renders an EPUB 3 file. identifier should
// be stable per work (the novel id) so readers dedupe re-exports.
func buildManuscriptEPUB(title, author, identifier string, chapters []exportChapterData) ([]byte, error) {
	if strings.TrimSpace(title) == "" {
		title = "Tanpa Judul"
	}
	if strings.TrimSpace(identifier) == "" {
		identifier = "akspen-studio-sastra"
	}
	modified := time.Now().UTC().Format("2006-01-02T15:04:05Z")

	var manifest, spine, navItems strings.Builder
	manifest.WriteString("<item id=\"nav\" href=\"nav.xhtml\" media-type=\"application/xhtml+xml\" properties=\"nav\"/>\n")
	manifest.WriteString("<item id=\"title\" href=\"title.xhtml\" media-type=\"application/xhtml+xml\"/>\n")
	spine.WriteString("<itemref idref=\"title\"/>\n")
	for i, ch := range chapters {
		id := fmt.Sprintf("chapter-%d", i+1)
		fmt.Fprintf(&manifest, "<item id=\"%s\" href=\"%s.xhtml\" media-type=\"application/xhtml+xml\"/>\n", id, id)
		fmt.Fprintf(&spine, "<itemref idref=\"%s\"/>\n", id)
		fmt.Fprintf(&navItems, "<li><a href=\"%s.xhtml\">%s</a></li>\n",
			id, esc(ch.Heading))
	}
	opf := "<?xml version=\"1.0\" encoding=\"utf-8\"?>\n" +
		"<package xmlns=\"http://www.idpf.org/2007/opf\" unique-identifier=\"bookid\" version=\"3.0\">\n" +
		"<metadata xmlns:dc=\"http://purl.org/dc/elements/1.1/\">\n" +
		"<dc:identifier id=\"bookid\">urn:akspen:" + esc(identifier) + "</dc:identifier>\n" +
		"<dc:title>" + esc(title) + "</dc:title>\n" +
		"<dc:language>id</dc:language>\n"
	if strings.TrimSpace(author) != "" {
		opf += "<dc:creator>" + esc(author) + "</dc:creator>\n"
	}
	opf += "<meta property=\"dcterms:modified\">" + modified + "</meta>\n" +
		"</metadata>\n<manifest>\n" + manifest.String() + "</manifest>\n" +
		"<spine>\n" + spine.String() + "</spine>\n</package>\n"

	titleBody := "<div style=\"text-align:center;margin-top:30%;\">" +
		"<h1>" + esc(title) + "</h1>\n"
	if strings.TrimSpace(author) != "" {
		titleBody += "<p>oleh " + esc(author) + "</p>\n"
	}
	titleBody += "<p><em>Karya pribadi — diekspor dari Studio Sastra AKSPEN RUSA</em></p></div>"
	navBody := "<nav epub:type=\"toc\" xmlns:epub=\"http://www.idpf.org/2007/ops\">\n" +
		"<h1>Daftar Isi</h1>\n<ol>\n" + navItems.String() + "</ol>\n</nav>"

	var buf bytes.Buffer
	zw := zip.NewWriter(&buf)
	writeFile := func(name, content string, store bool) error {
		hdr := &zip.FileHeader{Name: name, Modified: time.Now()}
		if store {
			hdr.Method = zip.Store
		} else {
			hdr.Method = zip.Deflate
		}
		w, err := zw.CreateHeader(hdr)
		if err != nil {
			return err
		}
		_, err = w.Write([]byte(content))
		return err
	}
	// mimetype wajib pertama dan tidak terkompresi (spesifikasi EPUB).
	if err := writeFile("mimetype", "application/epub+zip", true); err != nil {
		return nil, err
	}
	container := "<?xml version=\"1.0\" encoding=\"utf-8\"?>\n" +
		"<container version=\"1.0\" xmlns=\"urn:oasis:names:tc:opendocument:xmlns:container\">\n" +
		"<rootfiles><rootfile full-path=\"OEBPS/content.opf\" " +
		"media-type=\"application/oebps-package+xml\"/></rootfiles>\n</container>\n"
	if err := writeFile("META-INF/container.xml", container, false); err != nil {
		return nil, err
	}
	if err := writeFile("OEBPS/content.opf", opf, false); err != nil {
		return nil, err
	}
	if err := writeFile("OEBPS/nav.xhtml", epubXHTML("Daftar Isi", navBody), false); err != nil {
		return nil, err
	}
	if err := writeFile("OEBPS/title.xhtml", epubXHTML(title, titleBody), false); err != nil {
		return nil, err
	}
	for i, ch := range chapters {
		body := "<h1>" + esc(ch.Heading) + "</h1>\n" + exportBlocksHTML(ch.blocks())
		name := fmt.Sprintf("OEBPS/chapter-%d.xhtml", i+1)
		if err := writeFile(name, epubXHTML(ch.Heading, body), false); err != nil {
			return nil, err
		}
	}
	if err := zw.Close(); err != nil {
		return nil, err
	}
	return buf.Bytes(), nil
}
