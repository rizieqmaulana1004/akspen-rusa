package app

// Export naskah Studio Nulis pribadi: PDF, DOC, dan EPUB
// sederhana tapi valid, dibangun hanya dari stdlib (tanpa
// dependensi baru). TXT/MD tetap di studio_tools.go.
//
//   - PDF: PDF 1.4 teks (Helvetica bawaan viewer), A4, judul +
//     bab berurutan, xref dihitung persis. Karakter di luar
//     WinAnsi dipetakan ke padanan ASCII terdekat (tanda kutip
//     lengkung, em dash, elipsis) atau "?" — isi Indonesia
//     biasa utuh.
//   - DOC: dokumen Word-compatible (HTML dengan namespace
//     Office, dibuka Word/LibreOffice/Google Docs), UTF-8,
//     satu bab per halaman.
//   - EPUB: EPUB 3 (mimetype stored pertama, container.xml,
//     OPF + nav + satu XHTML per bab), UTF-8.

import (
	"archive/zip"
	"bytes"
	"fmt"
	"html"
	"strings"
	"time"
	"unicode/utf8"
)

// exportChapterData is one chapter ready for file export: body
// already rendered plain (bible tokens resolved, text boxes
// readable, markdown stripped) by plainChapterBody.
type exportChapterData struct {
	Heading string
	Body    string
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
			// Latin-1 supplement = same code point in WinAnsi.
			fmt.Fprintf(&b, "\\%03o", r)
		default:
			b.WriteByte('?')
		}
	}
	return b.String()
}

// wrapPDFLine wraps one paragraph to maxRunes per line on word
// boundaries (long words are hard-split).
func wrapPDFLine(s string, maxRunes int) []string {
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
		for utf8.RuneCountInString(word) > maxRunes {
			flush()
			r := []rune(word)
			lines = append(lines, string(r[:maxRunes]))
			word = string(r[maxRunes:])
		}
		if cur == "" {
			cur = word
		} else if utf8.RuneCountInString(cur)+1+utf8.RuneCountInString(word) <= maxRunes {
			cur += " " + word
		} else {
			flush()
			cur = word
		}
	}
	flush()
	return lines
}

type pdfLine struct {
	text string
	size int
	gap  int // extra points before this line
}

// buildManuscriptPDF renders title/author + chapters as a
// multi-page A4 PDF. Every chapter starts on a fresh page.
func buildManuscriptPDF(title, author string, chapters []exportChapterData) []byte {
	const (
		pageW, pageH = 595, 842 // A4 pt
		margin       = 56
		topY         = pageH - margin
		bottomY      = margin
	)
	// Layout: pages of lines with font sizes.
	var pages [][]pdfLine
	var page []pdfLine
	y := topY
	addLine := func(text string, size, leading, gap int) {
		if y-leading-gap < bottomY && len(page) > 0 {
			pages = append(pages, page)
			page = nil
			y = topY
			gap = 0
		}
		y -= gap + leading
		page = append(page, pdfLine{text: text, size: size, gap: gap})
		_ = leading
	}
	// Title page content flows into the first chapter page only
	// when there are no chapters; otherwise title stands alone.
	for _, line := range wrapPDFLine(title, 42) {
		addLine(line, 22, 28, 0)
	}
	if strings.TrimSpace(author) != "" {
		addLine("oleh "+author, 12, 18, 10)
	}
	addLine("Karya pribadi — diekspor dari Studio Nulis AKSPEN RUSA", 10, 14, 6)
	if len(chapters) > 0 {
		pages = append(pages, page)
		page = nil
		y = topY
	}
	for _, ch := range chapters {
		if len(page) > 0 {
			pages = append(pages, page)
			page = nil
			y = topY
		}
		for _, line := range wrapPDFLine(ch.Heading, 52) {
			addLine(line, 15, 20, 0)
		}
		paras := exportParagraphs(ch.Body)
		if len(paras) == 0 {
			addLine("(bab kosong)", 11, 15, 12)
		}
		for _, para := range paras {
			first := true
			for _, line := range wrapPDFLine(para, 88) {
				gap := 0
				if first {
					gap = 10
					first = false
				}
				addLine(line, 11, 15, gap)
			}
		}
	}
	if len(page) > 0 || len(pages) == 0 {
		pages = append(pages, page)
	}

	// Objects: 1 catalog, 2 pages, 3 font, then per page
	// (page object, content object) pairs.
	var buf bytes.Buffer
	offsets := []int{0} // 1-based; offsets[0] unused
	writeObj := func(body string) {
		offsets = append(offsets, buf.Len())
		fmt.Fprintf(&buf, "%d 0 obj\n%s\nendobj\n", len(offsets)-1, body)
	}
	buf.WriteString("%PDF-1.4\n%\xe2\xe3\xcf\xd3\n")
	pageObjIDs := make([]int, len(pages))
	for i := range pages {
		pageObjIDs[i] = 4 + i*2
	}
	kids := make([]string, len(pages))
	for i, id := range pageObjIDs {
		kids[i] = fmt.Sprintf("%d 0 R", id)
	}
	writeObj("<< /Type /Catalog /Pages 2 0 R >>")
	writeObj(fmt.Sprintf("<< /Type /Pages /Kids [%s] /Count %d >>",
		strings.Join(kids, " "), len(pages)))
	writeObj("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>")
	for i, lines := range pages {
		contentID := pageObjIDs[i] + 1
		writeObj(fmt.Sprintf(
			"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 %d %d] "+
				"/Resources << /Font << /F1 3 0 R >> >> /Contents %d 0 R >>",
			pageW, pageH, contentID))
		var stream strings.Builder
		stream.WriteString("BT\n")
		cy := topY
		for _, line := range lines {
			leading := line.size + 4
			if line.size >= 20 {
				leading = line.size + 6
			}
			cy -= line.gap + leading
			fmt.Fprintf(&stream, "/F1 %d Tf 1 0 0 1 %d %d Tm (%s) Tj\n",
				line.size, margin, cy, pdfText(line.text))
		}
		stream.WriteString("ET\n")
		writeObj(fmt.Sprintf("<< /Length %d >>\nstream\n%sendstream",
			stream.Len(), stream.String()))
	}
	xrefAt := buf.Len()
	total := len(offsets) // objects 1..total-1 plus free entry 0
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

// --- DOC (Word-compatible HTML) ---------------------------------------------

func buildManuscriptDOC(title, author string, chapters []exportChapterData) []byte {
	var b strings.Builder
	b.WriteString("<!DOCTYPE html>\n<html xmlns:o=\"urn:schemas-microsoft-com:office:office\" " +
		"xmlns:w=\"urn:schemas-microsoft-com:office:word\" lang=\"id\">\n<head>\n" +
		"<meta charset=\"utf-8\">\n")
	fmt.Fprintf(&b, "<title>%s</title>\n", html.EscapeString(title))
	b.WriteString("<style>" +
		"body{font-family:Georgia,'Times New Roman',serif;font-size:12pt;line-height:1.7;margin:2.5cm}" +
		"h1{font-size:22pt;text-align:center;margin-top:3cm}" +
		".author{text-align:center;font-size:12pt}" +
		".note{text-align:center;font-size:10pt;color:#555}" +
		"h2{font-size:16pt;page-break-before:always;margin-bottom:1em}" +
		"p{text-align:justify;text-indent:1.25cm;margin:0 0 0.6em}" +
		"</style>\n</head>\n<body>\n")
	fmt.Fprintf(&b, "<h1>%s</h1>\n", html.EscapeString(title))
	if strings.TrimSpace(author) != "" {
		fmt.Fprintf(&b, "<p class=\"author\">oleh %s</p>\n", html.EscapeString(author))
	}
	b.WriteString("<p class=\"note\">Karya pribadi — diekspor dari Studio Nulis AKSPEN RUSA</p>\n")
	for _, ch := range chapters {
		fmt.Fprintf(&b, "<h2>%s</h2>\n", html.EscapeString(ch.Heading))
		paras := exportParagraphs(ch.Body)
		if len(paras) == 0 {
			b.WriteString("<p><em>(bab kosong)</em></p>\n")
		}
		for _, para := range paras {
			fmt.Fprintf(&b, "<p>%s</p>\n", html.EscapeString(para))
		}
	}
	b.WriteString("</body>\n</html>\n")
	return []byte(b.String())
}

// --- EPUB -------------------------------------------------------------------

func epubXHTML(title string, bodyHTML string) string {
	return "<?xml version=\"1.0\" encoding=\"utf-8\"?>\n" +
		"<!DOCTYPE html>\n<html xmlns=\"http://www.w3.org/1999/xhtml\" lang=\"id\" xml:lang=\"id\">\n" +
		"<head><title>" + html.EscapeString(title) + "</title></head>\n<body>\n" +
		bodyHTML + "\n</body>\n</html>\n"
}

// buildManuscriptEPUB renders an EPUB 3 file. identifier should
// be stable per work (the novel id) so readers dedupe re-exports.
func buildManuscriptEPUB(title, author, identifier string, chapters []exportChapterData) ([]byte, error) {
	if strings.TrimSpace(identifier) == "" {
		identifier = "akspen-studio-nulis"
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
			id, html.EscapeString(ch.Heading))
	}
	opf := "<?xml version=\"1.0\" encoding=\"utf-8\"?>\n" +
		"<package xmlns=\"http://www.idpf.org/2007/opf\" unique-identifier=\"bookid\" version=\"3.0\">\n" +
		"<metadata xmlns:dc=\"http://purl.org/dc/elements/1.1/\">\n" +
		"<dc:identifier id=\"bookid\">urn:akspen:" + html.EscapeString(identifier) + "</dc:identifier>\n" +
		"<dc:title>" + html.EscapeString(title) + "</dc:title>\n" +
		"<dc:language>id</dc:language>\n"
	if strings.TrimSpace(author) != "" {
		opf += "<dc:creator>" + html.EscapeString(author) + "</dc:creator>\n"
	}
	opf += "<meta property=\"dcterms:modified\">" + modified + "</meta>\n" +
		"</metadata>\n<manifest>\n" + manifest.String() + "</manifest>\n" +
		"<spine>\n" + spine.String() + "</spine>\n</package>\n"

	titleBody := "<h1>" + html.EscapeString(title) + "</h1>\n"
	if strings.TrimSpace(author) != "" {
		titleBody += "<p>oleh " + html.EscapeString(author) + "</p>\n"
	}
	titleBody += "<p><em>Karya pribadi — diekspor dari Studio Nulis AKSPEN RUSA</em></p>"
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
		var body strings.Builder
		fmt.Fprintf(&body, "<h1>%s</h1>\n", html.EscapeString(ch.Heading))
		paras := exportParagraphs(ch.Body)
		if len(paras) == 0 {
			body.WriteString("<p><em>(bab kosong)</em></p>\n")
		}
		for _, para := range paras {
			fmt.Fprintf(&body, "<p>%s</p>\n", html.EscapeString(para))
		}
		name := fmt.Sprintf("OEBPS/chapter-%d.xhtml", i+1)
		if err := writeFile(name, epubXHTML(ch.Heading, body.String()), false); err != nil {
			return nil, err
		}
	}
	if err := zw.Close(); err != nil {
		return nil, err
	}
	return buf.Bytes(), nil
}
