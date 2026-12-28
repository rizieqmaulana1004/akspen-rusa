package app

// DOCX export Studio Sastra: OpenXML asli (bukan HTML ganti nama
// .doc yang dibuka LibreOffice/Google Docs sebagai teks mentah).
// Kotak teks menjadi tabel satu sel berarsir + border mengikuti
// warna/model penulis; status memakai tabel bar HP/MP bersarang.
// Hanya stdlib (archive/zip + XML manual ter-escape).

import (
	"archive/zip"
	"bytes"
	"fmt"
	"math"
	"strings"
	"time"
)

func xmlEsc(s string) string {
	r := strings.NewReplacer(
		"&", "&amp;", "<", "&lt;", ">", "&gt;",
		`"`, "&quot;", "'", "&apos;",
	)
	return r.Replace(s)
}

func hexNoHash(hex string) string {
	return strings.TrimPrefix(strings.TrimSpace(hex), "#")
}

type docxRun struct {
	text   string
	size   int // half-points
	bold   bool
	italic bool
	color  string
	font   string
}

func docxRunXML(r docxRun) string {
	font := r.font
	if font == "" {
		font = "Georgia"
	}
	size := r.size
	if size == 0 {
		size = 24
	}
	var s strings.Builder
	s.WriteString("<w:r><w:rPr>")
	fmt.Fprintf(&s, `<w:rFonts w:ascii="%s" w:hAnsi="%s"/>`, font, font)
	if r.bold {
		s.WriteString("<w:b/>")
	}
	if r.italic {
		s.WriteString("<w:i/>")
	}
	if r.color != "" && r.color != "transparent" {
		fmt.Fprintf(&s, `<w:color w:val="%s"/>`, hexNoHash(r.color))
	}
	fmt.Fprintf(&s, `<w:sz w:val="%d"/><w:szCs w:val="%d"/>`, size, size)
	s.WriteString("</w:rPr>")
	fmt.Fprintf(&s, `<w:t xml:space="preserve">%s</w:t></w:r>`, xmlEsc(r.text))
	return s.String()
}

type docxPara struct {
	runs        []docxRun
	align       string
	spaceAfter  int // twips
	spaceBefore int
	indent      int // first-line indent twips
	leftIndent  int
	pageBreak   bool
	keepNext    bool
}

func docxParaXML(p docxPara) string {
	var s strings.Builder
	s.WriteString("<w:p><w:pPr>")
	if p.pageBreak {
		s.WriteString("<w:pageBreakBefore/>")
	}
	if p.keepNext {
		s.WriteString("<w:keepNext/>")
	}
	fmt.Fprintf(&s, `<w:spacing w:before="%d" w:after="%d" w:line="340" w:lineRule="auto"/>`,
		p.spaceBefore, p.spaceAfter)
	if p.indent != 0 || p.leftIndent != 0 {
		fmt.Fprintf(&s, `<w:ind w:left="%d" w:firstLine="%d"/>`, p.leftIndent, p.indent)
	}
	align := p.align
	if align == "" {
		align = "both"
	}
	if align == "justify" {
		align = "both"
	}
	fmt.Fprintf(&s, `<w:jc w:val="%s"/>`, align)
	s.WriteString("</w:pPr>")
	for _, r := range p.runs {
		s.WriteString(docxRunXML(r))
	}
	s.WriteString("</w:p>")
	return s.String()
}

// docxTable wraps inner XML in a one-cell shaded/bordered table
// (the text-box card). widthPct is percent of page text width.
func docxCardTable(inner, bg, border string, widthPct int, align string) string {
	if widthPct <= 0 || widthPct > 100 {
		widthPct = 100
	}
	if align == "" {
		align = "center"
	}
	shading := ""
	if bg != "" && bg != "transparent" {
		shading = fmt.Sprintf(`<w:shd w:val="clear" w:color="auto" w:fill="%s"/>`, hexNoHash(bg))
	}
	borders := `<w:tblBorders>` +
		`<w:top w:val="single" w:sz="9" w:color="` + hexNoHash(border) + `"/>` +
		`<w:left w:val="single" w:sz="9" w:color="` + hexNoHash(border) + `"/>` +
		`<w:bottom w:val="single" w:sz="9" w:color="` + hexNoHash(border) + `"/>` +
		`<w:right w:val="single" w:sz="9" w:color="` + hexNoHash(border) + `"/>` +
		`</w:tblBorders>`
	if border == "" || border == "transparent" {
		borders = `<w:tblBorders>` +
			`<w:top w:val="nil"/><w:left w:val="nil"/>` +
			`<w:bottom w:val="nil"/><w:right w:val="nil"/>` +
			`<w:insideH w:val="nil"/><w:insideV w:val="nil"/></w:tblBorders>`
	}
	return fmt.Sprintf(`<w:tbl><w:tblPr><w:tblW w:w="%d" w:type="pct"/>`+
		`<w:jc w:val="%s"/>%s<w:tblCellMar>`+
		`<w:top w:w="160" w:type="dxa"/><w:left w:w="260" w:type="dxa"/>`+
		`<w:bottom w:w="160" w:type="dxa"/><w:right w:w="260" w:type="dxa"/>`+
		`</w:tblCellMar></w:tblPr><w:tr><w:trPr><w:cantSplit/></w:trPr><w:tc><w:tcPr>%s</w:tcPr>%s</w:tc></w:tr></w:tbl>`,
		// Sel wajib diakhiri paragraf; tanpa itu LibreOffice
		// membuang arsir kartu yang isinya tabel bersarang.
		widthPct*50, align, borders, shading,
		inner+docxParaXML(docxPara{spaceAfter: 0}))
}

func docxBoxXML(b exportBlock) string {
	p := paletteForBlock(b)
	bg, border, text, titleColor := boxSurface(b)
	align := alignCSS(b.Align, "left")
	var inner strings.Builder
	boxRun := func(text string, size int, bold, italic bool, color string) docxRun {
		return docxRun{text: text, size: size, bold: bold, italic: italic,
			color: color, font: "Calibri"}
	}

	switch b.Kind {
	case "status":
		name := b.Name
		if strings.TrimSpace(name) == "" {
			name = boxLabel("status")
		}
		runs := []docxRun{boxRun(name, 30, true, false, titleColor)}
		if b.Level != "" {
			runs = append(runs, boxRun("  "+b.Level, 19, true, false, p.Accent))
		}
		inner.WriteString(docxParaXML(docxPara{runs: runs, align: "left", spaceAfter: 40}))
		if b.Subtitle != "" {
			inner.WriteString(docxParaXML(docxPara{
				runs:  []docxRun{boxRun(b.Subtitle, 21, true, false, titleColor)},
				align: "left", spaceAfter: 140}))
		}
		// Tabel baris status: label | bar | nilai.
		inner.WriteString(`<w:tbl><w:tblPr><w:tblW w:w="5000" w:type="pct"/>` +
			`<w:tblLayout w:type="fixed"/>` +
			`<w:tblBorders><w:top w:val="nil"/><w:left w:val="nil"/>` +
			`<w:bottom w:val="nil"/><w:right w:val="nil"/>` +
			`<w:insideH w:val="nil"/><w:insideV w:val="nil"/></w:tblBorders>` +
			`<w:tblCellMar><w:top w:w="0" w:type="dxa"/><w:left w:w="0" w:type="dxa"/>` +
			`<w:bottom w:w="0" w:type="dxa"/><w:right w:w="0" w:type="dxa"/></w:tblCellMar></w:tblPr>` +
			`<w:tblGrid><w:gridCol w:w="1000"/><w:gridCol w:w="5300"/>` +
			`<w:gridCol w:w="1100"/></w:tblGrid>`)
		for _, st := range b.Stats {
			inner.WriteString("<w:tr>")
			inner.WriteString("<w:tc>" + docxParaXML(docxPara{
				runs:  []docxRun{boxRun(st.Label, 21, true, false, titleColor)},
				align: "left", spaceAfter: 60}) + "</w:tc>")
			if st.HasBar {
				pct := math.Min(100, math.Max(0, st.Percent))
				track := "FFFFFF"
				if b.Variant == "dark" {
					track = "4A4238"
				}
				inner.WriteString(fmt.Sprintf(
					`<w:tc><w:tbl><w:tblPr><w:tblW w:w="5000" w:type="pct"/>`+
						`<w:tblLayout w:type="fixed"/>`+
						`<w:tblBorders><w:top w:val="nil"/><w:left w:val="nil"/>`+
						`<w:bottom w:val="nil"/><w:right w:val="nil"/>`+
						`<w:insideH w:val="nil"/><w:insideV w:val="nil"/></w:tblBorders></w:tblPr>`+
						`<w:tblGrid><w:gridCol w:w="%.0f"/><w:gridCol w:w="%.0f"/></w:tblGrid>`+
						`<w:tr><w:tc><w:tcPr><w:tcW w:w="%.0f" w:type="pct"/>`+
						`<w:shd w:val="clear" w:color="auto" w:fill="%s"/></w:tcPr>%s</w:tc>`+
						`<w:tc><w:tcPr><w:tcW w:w="%.0f" w:type="pct"/>`+
						`<w:shd w:val="clear" w:color="auto" w:fill="%s"/></w:tcPr>%s</w:tc>`+
						`</w:tr></w:tbl></w:tc>`,
					math.Max(40, pct*56), math.Max(40, (100-pct)*56),
					pct*50, hexNoHash(p.Accent),
					docxParaXML(docxPara{runs: []docxRun{boxRun(" ", 8, false, false, p.Accent)}, spaceAfter: 0}),
					(100-pct)*50, track,
					docxParaXML(docxPara{runs: []docxRun{boxRun(" ", 8, false, false, "#ffffff")}, spaceAfter: 0})))
			} else {
				inner.WriteString("<w:tc>" + docxParaXML(docxPara{spaceAfter: 60}) + "</w:tc>")
			}
			inner.WriteString("<w:tc>" + docxParaXML(docxPara{
				runs:  []docxRun{boxRun(st.Display, 21, true, false, text)},
				align: "right", spaceAfter: 60}) + "</w:tc>")
			inner.WriteString("</w:tr>")
		}
		inner.WriteString("</w:tbl>")

	case "chat":
		for _, bubble := range b.Bubbles {
			bubbleBg, bubbleText := "#ffffff", text
			if b.Variant == "dark" {
				bubbleBg = "#3a352c"
			}
			if bubble.Side == "right" {
				bubbleBg, bubbleText = p.Accent, "#ffffff"
			}
			var bubbleInner strings.Builder
			if strings.TrimSpace(bubble.From) != "" {
				nameColor := titleColor
				if bubble.Side == "right" {
					nameColor = bubbleText
				}
				bubbleInner.WriteString(docxParaXML(docxPara{
					runs:  []docxRun{boxRun(bubble.From, 17, true, false, nameColor)},
					align: "left", spaceAfter: 20}))
			}
			bubbleInner.WriteString(docxParaXML(docxPara{
				runs:  []docxRun{boxRun(bubble.Text, 22, false, false, bubbleText)},
				align: "left", spaceAfter: 0}))
			align := bubble.Side
			if align != "right" && align != "center" {
				align = "left"
			}
			inner.WriteString(docxCardTable(bubbleInner.String(), bubbleBg, border, 78, align))
			inner.WriteString(docxParaXML(docxPara{spaceAfter: 60}))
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
		inner.WriteString(docxParaXML(docxPara{
			runs:  []docxRun{boxRun(strings.ToUpper(title), 21, true, false, titleColor)},
			align: titleAlign, spaceAfter: 120, keepNext: true}))
		for _, line := range b.Lines {
			inner.WriteString(docxParaXML(docxPara{
				runs:  []docxRun{boxRun(line, 22, false, b.Kind == "note", text)},
				align: alignCSS(b.Align, "left"), spaceAfter: 80}))
		}
	}

	if b.Variant == "lined" {
		// Garis aksen kiri: tabel 2 kolom (garis | isi).
		return fmt.Sprintf(`<w:tbl><w:tblPr><w:tblW w:w="5000" w:type="pct"/>`+
			`<w:tblBorders><w:top w:val="nil"/><w:left w:val="nil"/>`+
			`<w:bottom w:val="nil"/><w:right w:val="nil"/>`+
			`<w:insideH w:val="nil"/><w:insideV w:val="nil"/></w:tblBorders></w:tblPr>`+
			`<w:tblGrid><w:gridCol w:w="90"/><w:gridCol w:w="7910"/></w:tblGrid>`+
			`<w:tr><w:tc><w:tcPr><w:shd w:val="clear" w:color="auto" w:fill="%s"/></w:tcPr>%s</w:tc>`+
			`<w:tc>%s</w:tc></w:tr></w:tbl>`,
			hexNoHash(p.Accent), docxParaXML(docxPara{spaceAfter: 0}), inner.String())
	}
	if b.Variant == "plain" {
		return inner.String()
	}
	return docxCardTable(inner.String(), bg, border, 100, "center")
}

// docxImage: satu gambar bab tersemat di paket DOCX
// (word/media/imageN.jpg + relasi rIdN di document.xml.rels).
type docxImage struct {
	relID string
	name  string
	jpeg  []byte
}

// docxImageXML: paragraf gambar tengah halaman + keterangan.
// Tanpa data JPEG (fetch gagal) jadi placeholder teks.
func docxImageXML(b exportBlock, images *[]docxImage) string {
	if len(b.ImageJPEG) == 0 || b.ImageW <= 0 || b.ImageH <= 0 {
		return docxParaXML(docxPara{
			runs: []docxRun{{text: exportImagePlaceholder(b),
				italic: true, color: "#475569", size: 21}},
			align: "center", spaceBefore: 120, spaceAfter: 120})
	}
	n := len(*images) + 1
	relID := fmt.Sprintf("rId%d", n+10)
	name := fmt.Sprintf("image%d.jpg", n)
	*images = append(*images, docxImage{relID: relID, name: name, jpeg: b.ImageJPEG})
	// Lebar teks A4 margin 1 inci = 9026 twips =
	// 5731110 EMU; lebar gambar = persen pilihan penulis
	// dari lebar teks itu, tinggi dibatasi 8,6 inci.
	const textCX, maxCY = 5731110, 7863840
	pct := b.ImageWidthPct
	if pct < 10 || pct > 100 {
		pct = 85
	}
	cx := textCX * pct / 100
	cy := cx * b.ImageH / b.ImageW
	if cy > maxCY {
		cx = cx * maxCY / cy
		cy = maxCY
	}
	var s strings.Builder
	fmt.Fprintf(&s, `<w:p><w:pPr><w:spacing w:before="120" w:after="60"/>`+
		`<w:jc w:val="center"/></w:pPr><w:r><w:drawing>`+
		`<wp:inline xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" distT="0" distB="0" distL="0" distR="0">`+
		`<wp:extent cx="%d" cy="%d"/><wp:docPr id="%d" name="%s"/>`+
		`<a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">`+
		`<a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">`+
		`<pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture">`+
		`<pic:nvPicPr><pic:cNvPr id="%d" name="%s"/><pic:cNvPicPr/></pic:nvPicPr>`+
		`<pic:blipFill><a:blip xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" r:embed="%s"/>`+
		`<a:stretch><a:fillRect/></a:stretch></pic:blipFill>`+
		`<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="%d" cy="%d"/></a:xfrm>`+
		`<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr>`+
		`</pic:pic></a:graphicData></a:graphic></wp:inline>`+
		`</w:drawing></w:r></w:p>`,
		cx, cy, n, name, n, name, relID, cx, cy)
	if strings.TrimSpace(b.Text) != "" {
		s.WriteString(docxParaXML(docxPara{
			runs: []docxRun{{text: b.Text, italic: true,
				color: "#475569", size: 19}},
			align: "center", spaceAfter: 160}))
	}
	return s.String()
}

func docxBlocksXML(blocks []exportBlock, images *[]docxImage) string {
	if len(blocks) == 0 {
		return docxParaXML(docxPara{
			runs: []docxRun{{text: "(bab kosong)", italic: true, color: "#64748b"}}})
	}
	var s strings.Builder
	prevKind := ""
	for _, b := range blocks {
		switch {
		case b.isBox():
			s.WriteString(docxParaXML(docxPara{spaceAfter: 80}))
			s.WriteString(docxBoxXML(b))
			s.WriteString(docxParaXML(docxPara{spaceAfter: 80}))
		case b.Kind == "heading":
			s.WriteString(docxParaXML(docxPara{
				runs: []docxRun{{text: strings.ToUpper(b.Text), size: 26,
					bold: true, color: "#0a2a5e", font: "Calibri"}},
				align: alignCSS(b.Align, "center"), spaceBefore: 320, spaceAfter: 160,
				keepNext: true}))
		case b.Kind == "quote":
			s.WriteString(docxParaXML(docxPara{
				runs:  []docxRun{{text: b.Text, italic: true, color: "#334155"}},
				align: alignCSS(b.Align, "justify"), leftIndent: 480,
				spaceBefore: 120, spaceAfter: 120}))
		case b.Kind == "divider":
			s.WriteString(docxParaXML(docxPara{
				runs:  []docxRun{{text: "* * *", color: "#2563c4", font: "Calibri"}},
				align: "center", spaceBefore: 160, spaceAfter: 160}))
		case b.Kind == "image":
			s.WriteString(docxImageXML(b, images))
		default:
			indent := 0
			if prevKind == "paragraph" {
				indent = 720
			}
			s.WriteString(docxParaXML(docxPara{
				runs:  []docxRun{{text: b.Text}},
				align: alignCSS(b.Align, "justify"), indent: indent, spaceAfter: 100}))
		}
		prevKind = b.Kind
	}
	return s.String()
}

// buildManuscriptDOCX renders a real Word .docx file.
func buildManuscriptDOCX(title, author string, chapters []exportChapterData) ([]byte, error) {
	if strings.TrimSpace(title) == "" {
		title = "Tanpa Judul"
	}
	var body strings.Builder
	body.WriteString(docxParaXML(docxPara{spaceAfter: 0, spaceBefore: 3600}))
	body.WriteString(docxParaXML(docxPara{
		runs:  []docxRun{{text: title, size: 52, bold: true, color: "#0a2a5e", font: "Calibri"}},
		align: "center", spaceAfter: 240}))
	if strings.TrimSpace(author) != "" {
		body.WriteString(docxParaXML(docxPara{
			runs:  []docxRun{{text: "oleh " + author, size: 26, color: "#334155"}},
			align: "center", spaceAfter: 160}))
	}
	body.WriteString(docxParaXML(docxPara{
		runs: []docxRun{{text: "Karya pribadi — diekspor dari Studio Sastra AKSPEN RUSA",
			size: 20, italic: true, color: "#64748b"}},
		align: "center", spaceAfter: 0}))
	var images []docxImage
	for _, ch := range chapters {
		body.WriteString(docxParaXML(docxPara{
			runs: []docxRun{{text: strings.ToUpper(ch.Heading), size: 32,
				bold: true, color: "#0a2a5e", font: "Calibri"}},
			align: "center", pageBreak: true, spaceAfter: 360, keepNext: true}))
		body.WriteString(docxBlocksXML(ch.blocks(), &images))
	}

	document := `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
		`<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">` +
		`<w:body>` + body.String() +
		`<w:sectPr><w:pgSz w:w="11906" w:h="16838"/>` +
		`<w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440"/>` +
		`</w:sectPr></w:body></w:document>`
	contentTypes := `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
		`<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
		`<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
		`<Default Extension="xml" ContentType="application/xml"/>` +
		`<Default Extension="jpeg" ContentType="image/jpeg"/>` +
		`<Default Extension="jpg" ContentType="image/jpeg"/>` +
		`<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>` +
		`<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>` +
		`</Types>`
	rels := `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
		`<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
		`<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>` +
		`<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>` +
		`</Relationships>`
	core := `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
		`<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" ` +
		`xmlns:dc="http://purl.org/dc/elements/1.1/">` +
		`<dc:title>` + xmlEsc(title) + `</dc:title>` +
		`<dc:creator>` + xmlEsc(author) + `</dc:creator></cp:coreProperties>`

	// Relasi gambar tersemat: word/_rels/document.xml.rels.
	var docRels strings.Builder
	docRels.WriteString(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
		`<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">`)
	for _, img := range images {
		fmt.Fprintf(&docRels,
			`<Relationship Id="%s" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/%s"/>`,
			img.relID, img.name)
	}
	docRels.WriteString(`</Relationships>`)

	var buf bytes.Buffer
	zw := zip.NewWriter(&buf)
	files := map[string]string{
		"[Content_Types].xml":          contentTypes,
		"_rels/.rels":                  rels,
		"word/document.xml":            document,
		"word/_rels/document.xml.rels": docRels.String(),
		"docProps/core.xml":            core,
	}
	for _, img := range images {
		files["word/media/"+img.name] = string(img.jpeg)
	}
	for name, content := range files {
		hdr := &zip.FileHeader{Name: name, Modified: time.Now(), Method: zip.Deflate}
		w, err := zw.CreateHeader(hdr)
		if err != nil {
			return nil, err
		}
		if _, err := w.Write([]byte(content)); err != nil {
			return nil, err
		}
	}
	if err := zw.Close(); err != nil {
		return nil, err
	}
	return buf.Bytes(), nil
}
