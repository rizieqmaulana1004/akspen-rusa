"use client";

// Writer documentation (/panduan/studio; /panduan is the reader
// guide, ReaderGuideClient) — Maulana:
// shortcut documentation lives in docs, not an editor help modal.
// Covers editor symbol commands, the comma dialogue trigger, @
// story bible, markdown, always-on typewriter, and publishing.
// Bilingual via the UI language toggle.

import Link from "@/components/LocaleLink";
import { useI18n } from "@/lib/i18n";
import { useStudioHost } from "@/components/useStudioHost";
import { GuideLayout, type GuideContent } from "@/components/GuideLayout";

const CONTENT: Record<"id" | "en", GuideContent> = {
  id: {
    title: "Panduan Studio",
    subtitle:
      "Cara menulis di Studio: perintah simbol, dialog sekali ketik, Tokoh & Kata, dan menerbitkan bab. Semua bisa diketuk di HP — tidak perlu tombol Ctrl.",
    sections: [
      {
        id: "mulai",
        title: "Mulai menulis",
        bullets: [
          "Buka Studio dari sidebar — langsung masuk editor novel/bab terakhir kamu. Belum punya novel? Buat novel pertama dari sana.",
          "Judul bab pakai kolom polos: [label] [nomor] - [judul]. Label bebas: Bab, Ch, Chapter, Episode, Part, Prolog… Nomor terisi otomatis, judul wajib untuk terbit.",
          "Tulisan tersimpan otomatis (autosave) — statusnya kelihatan di bar atas editor.",
          "Sidebar editor (logo/Daftar bab) berisi daftar bab, draf, dokumen privat, tombol + Tambah, pengaturan novel, penghasilan, dan kontrak. Klik + Tambah: halaman kosong terbuka, lalu popup menanyakan halaman itu jadi apa — Bab, Outline, Struktur Konflik, Catatan, atau Tokoh. (Kata/istilah bukan jenis halaman — kelola terpisah di panel Tokoh & Kata.) Memilih Outline membuka panduan isi dulu (premis & tema → tokoh utama → struktur konflik → akhir cerita, semua bisa dilewati; atau langsung buat outline kosong) lalu outline terisi otomatis dari jawabanmu, sinopsis/genre novel, entri Tokoh, dan graph Struktur Konflik — bagian otomatis ditandai ✦ dan tombol Sinkronkan ulang hanya mengisi yang masih kosong, edit manual tidak ditimpa. Format outline: logline, premis, tema, janji genre, akhir cerita, tokoh utama keinginan/kebutuhan/luka/perubahan, struktur per volume, outline per bab tujuan/konflik/perubahan/hook, Struktur Konflik pohon node visual (node Konflik/Petunjuk/Peristiwa/Tokoh/Pengungkapan/Bab disambung garis menyebabkan/mengarah ke/mengungkap/berhubungan — seret node, hubungkan, rapikan otomatis), Catatan teks bebas. Semuanya dokumen privat penulis (tidak pernah diterbitkan ke pembaca) dan tersimpan otomatis.",
        ],
      },
      {
        id: "simbol",
        title: "Perintah simbol",
        intro:
          "Ketik simbolnya, menu muncul; saring sambil mengetik, pilih pakai panah + Enter atau ketuk. Salah ketik? Esc atau spasi membatalkan, simbolnya tetap jadi teks biasa.",
        rows: [
          { keys: ",", text: "Dialog: koma di awal paragraf (tanpa huruf di depannya) membuka pilihan tag dialog. Atau ketuk tombol Dialog di bar bawah HP / rel ikon desktop." },
          { keys: "/", text: "Menu semua perintah: format, simpan, terbit, pratinjau, fokus, target, bab baru, Tokoh & Kata, pengaturan…" },
          { keys: "@", text: "Panggil tokoh atau kata yang sering kamu pakai; nama tertulis otomatis dan terhubung ke entrinya." },
          { keys: "`", text: "Format kata terakhir atau teks terpilih: tebal, miring, garis bawah, coret." },
          { keys: "~", text: "Dialog & ekspresi (di desktop): template dialog, tag dialog, strip panjang —, elipsis …, pemisah adegan, ornamen ❦." },
          { keys: ',"', text: "Habis menutup dialog muncul saran tag: tanya, bisik, teriak…" },
        ],
      },
      {
        id: "dialog",
        title: "Dialog sekali ketik koma",
        intro:
          "Dialog adalah yang paling sering dipakai, jadi pemicunya koma — ada di halaman pertama keyboard HP, tidak perlu mencari ~.",
        bullets: [
          "Di awal paragraf ketik koma saja: , lalu pilih tag (kata, tanya, jawab, sapa, seru, teriak, bisik, gumam, bentak, tukas, timpal, jerit, raung, rengek, mohon, ancam, ejek, gerutu, isak, dengan total 60 tag — ketik untuk menyaring).",
          "Formatnya langsung jadi: \",\" teriak dengan kursor di dalam kutip. Kamu tinggal ketik dialognya, lalu nama tokohnya (atau panggil pakai @).",
          "Sudah menulis dialognya? Tutup dengan ,\" dan saran tag muncul. Koma sesudah kutip penutup juga bisa: \"Pergi sana\", lalu pilih tag — komamu digeser masuk ke dalam kutip, tidak dobel.",
          "Koma sesudah huruf adalah tanda baca biasa dan tidak pernah memicu menu: \"Dia pergi, lalu…\" aman.",
          "Esc atau spasi membatalkan — koma tetap jadi tanda baca biasa.",
        ],
      },
      {
        id: "tokoh-kata",
        title: "Tokoh & Kata (@)",
        bullets: [
          "Simpan cuma dua hal per novel: tokoh, dan kata/istilah yang sering kamu pakai (nama jurus, istilah khusus, ejaan khas). Tokoh bisa dibuat dari popup + Tambah, panel Tokoh & Kata (ikon rel editor), atau langsung ketik @NamaBaru. Kata/istilah dikelola terpisah di panel Tokoh & Kata (tombol Kata Baru) atau lewat @NamaBaru — bukan dari popup + Tambah.",
          "Ketik @ di editor, pilih entri, Enter — namanya tertulis dan terhubung; arahkan kursor ke nama untuk melihat ringkasannya.",
          "@NamaBaru menawarkan membuat Tokoh baru atau Kata baru langsung dari editor.",
          "Editor dan penerjemah yang terkontrak bisa membaca Tokoh & Kata novelmu agar konsisten.",
        ],
      },
      {
        id: "markdown",
        title: "Format cepat sambil mengetik",
        rows: [
          { keys: "#", text: "Judul Bagian — satu-satunya gaya judul di dalam bab (rata tengah, huruf kapital kecil berjarak). Semua level # jadi gaya yang sama." },
          { keys: "☰", text: "Satu ikon perataan di rel editor & bar bawah HP: klik untuk berganti rata kiri → tengah → kanan → rata kanan-kiri pada paragraf terpilih atau isi kotak teks (chat/dokumen/sistem/catatan/status). Default prosa tetap gaya novel: rata kanan-kiri, baris pertama menjorok (kecuali paragraf pertama dan sesudah judul bagian/pemisah/kutipan)." },
          { keys: ">", text: "Kutipan (quote)" },
          { keys: "***", text: "Pemisah adegan" },
          { keys: "**tebal**", text: "Tebal" },
          { keys: "*miring*", text: "Miring" },
          { keys: "__garis bawah__", text: "Garis bawah" },
          { keys: "~~coret~~", text: "Coret" },
          { keys: "( [ { \" '", text: "Kurung dan kutip tertutup otomatis; blok teks lalu ketik kurung untuk membungkusnya" },
        ],
      },
      {
        id: "kotak-teks",
        title: "Kotak teks: chat, dokumen, sistem, catatan",
        intro:
          "Buat isi yang bukan narasi dan bukan dialog — pesan chat, isi kontrak/surat, notifikasi sistem, catatan tokoh — pakai template kotak teks agar tampil sebagai kartu tersendiri.",
        rows: [
          { keys: "/chat", text: "Kotak Chat — gelembung pesan dengan nama pengirim, kiri-kanan bergantian. Enter menambah pesan, tombol ⇄ memindah sisi, × menghapus pesan." },
          { keys: "/dokumen", text: "Kotak Dokumen — surat/kontrak/dokumen resmi: judul + isi per baris dalam kartu formal. Enter menambah baris." },
          { keys: "/sistem", text: "Kotak Notifikasi Sistem — gaya LitRPG: judul + baris notifikasi dalam kotak ice blue." },
          { keys: "/catatan", text: "Kotak Catatan — catatan/diari tokoh dalam kartu garis putus-putus." },
        ],
        bullets: [
          "Selain menu /, kotak teks bisa disisipkan dari ikon kotak di rel editor (desktop) atau bar bawah HP.",
          "Isi kotak diedit langsung di tempatnya; format tebal/miring dan @tokoh tetap bisa dipakai di dalam kotak.",
          "Pembaca melihat kartu yang sama persis seperti pratinjau, di mode terang maupun gelap.",
        ],
      },
      {
        id: "mesin-tik",
        title: "Mode mesin tik selalu aktif",
        bullets: [
          "Baris yang sedang kamu tulis tetap di tengah layar dan mengikuti kursor. Mode ini tidak dapat dimatikan.",
          "Untuk membaca teks di atas, gulir manual (roda mouse, sentuhan, scrollbar, PageUp) atau pindahkan kursor ke teks lama. Pemusatan berhenti sementara.",
          "Mulai mengetik lagi, kembali ke posisi menulis (akhir bab), atau tekan End — pemusatan jalan lagi otomatis.",
        ],
      },
      {
        id: "terbit",
        title: "Menerbitkan bab",
        bullets: [
          "Setiap bab terbit minimal 700 kata — untuk diterbitkan, dijadwalkan, dan setiap suntingan bab yang sudah terbit (prolog/epilog ikut aturan yang sama). Draf boleh lebih pendek — editor menunjukkan sisa kata yang kurang.",
          "Klik Terbitkan: pilih Gratis atau Terkunci. Kalau terkunci, kamu yang mengatur harga buka babnya dalam koin (1–1.000).",
          "Jadwal terbit bisa diatur saat menerbitkan bab — bab terjadwal tidak tampil ke pembaca sebelum waktunya, lalu terbit otomatis.",
          "Catatan penulis tampil di akhir bab. Pratinjau menunjukkan tampilan persis seperti yang dibaca pembaca.",
          "Novel mencapai 20 bab terbit? Kamu ditawari membuka lisensi fanfic dan mengatur pembagian pendapatannya; pembuat fanfic dapat mengajukan tawaran balik bila keberatan dengan tarifnya.",
        ],
      },
      {
        id: "hp",
        title: "Menulis dari HP",
        bullets: [
          "Bar bawah: tombol Dialog, /, @, `, kotak teks, tebal, miring, undo, redo, Terbitkan — semua perintah bisa diketuk.",
          "Koma untuk dialog dan @ untuk tokoh ada di halaman pertama keyboard; tanpa membuka halaman simbol.",
          "Mode fokus menyembunyikan bar dan rel ikon; Esc atau ketuk lagi untuk keluar.",
        ],
      },
      {
        id: "koin-penghasilan",
        title: "Koin, biaya platform & dana ditahan",
        bullets: [
          "Bab berbayar dibuka pembaca dengan koin. Dari setiap transaksi, biaya platform sebesar 30% dipotong untuk Novelovia; sisanya masuk ke kamu dan pihak lain yang berhak (editor, penerjemah, atau penulis asli pada fanfic berlisensi) sesuai kesepakatan.",
          "Di Pekerjaan, pembayaran kontrak tidak langsung cair: koinnya ditahan dulu oleh Novelovia saat tawaran diterima. Dana baru dicairkan ke pekerja setelah bab/pekerjaan diterima, dan dikembalikan kalau kontrak dibatalkan sebelum pekerjaan diterima.",
          "Skema pembayaran kontrak ada tiga: bayar langsung per 1.000 kata, bagi hasil dari pendapatan novel, atau lelang tawaran. Editor bisa memakai retainer bulanan plus bagi hasil karena editor bertanggung jawab selama buku berjalan.",
          "Penghasilan per peran dan riwayat koinmu bisa dilihat di Studio dan halaman Kontrak.",
        ],
      },
      {
        id: "desktop",
        title: "Bonus desktop (opsional)",
        rows: [
          { keys: "Ctrl/⌘ + B / I / U", text: "Tebal · miring · garis bawah" },
          { keys: "Ctrl/⌘ + S", text: "Simpan sekarang" },
          { keys: "Ctrl/⌘ + Shift + F", text: "Mode fokus" },
          { keys: "Alt + ↑ / ↓", text: "Pindah paragraf" },
          { keys: "Ctrl/⌘ + D", text: "Duplikat paragraf" },
          { keys: "Ctrl/⌘ + / atau ?", text: "Buka halaman panduan ini" },
          { keys: "Esc", text: "Tutup menu/panel, keluar mode fokus" },
        ],
      },
      {
        id: "hubungi-kami",
        title: "Hubungi Kami",
        intro:
          "Jalur resmi menghubungi tim Novelovia adalah laporan di dalam platform — laporanmu masuk antrean peninjauan tim dan terhubung langsung ke konten atau kontrak yang bermasalah.",
        bullets: [
          "Konten bermasalah (plagiarisme, pelecehan, spam): pakai tombol Laporkan di halaman novel atau pada komentar yang bersangkutan, lalu jelaskan masalahnya.",
          "Masalah kontrak (penipuan, tidak ada kabar, pelanggaran kesepakatan): buka detail kontraknya, lalu pakai tombol Lapor di seksi Dokumen & Laporan. Untuk dana ditahan yang dipersengketakan, ajukan Sengketa dari halaman kontrak yang sama agar tim meninjau buktinya.",
          "Akun dan keamanan: bila kamu mencurigai akses tidak sah, segera ganti kata sandi dari Pengaturan Akun dan laporkan lewat jalur di atas.",
          "Pertanyaan umum soal cara memakai Novelovia: mulai dari panduan ini dan halaman Syarat & Ketentuan serta Kebijakan Privasi (tautannya ada di menu profil).",
        ],
      },
      {
        id: "tentang",
        title: "Tentang Novelovia",
        intro:
          "Tulis ceritamu dan temukan duniamu.",
        bullets: [
          "Pembaca membaca dan membuka bab terkunci dengan koin; penulis menerbitkan karya berseri dan menerima bagian hasil dari setiap bab berbayar.",
          "Penulis bekerja sama dengan penerjemah, editor, ilustrator, dan pengisi suara lewat Pekerjaan. Pembayaran koin ditahan (escrow) sampai pekerjaan diterima.",
          "Kontrak, tenggat, tonggak pekerjaan, dan riwayat pembayaran tercatat di platform, dan dokumen kontrak resminya bisa diunduh dari halaman detail kontrak.",
          "Karya, lisensi fanfic, dan adaptasi dikelola di dalam Novelovia agar hak kreator terlindungi dari plagiarisme dan scraping.",
        ],
      },
    ],
  },
  en: {
    title: "Studio Guide",
    subtitle:
      "Writing in the Studio: symbol commands, one-key dialogue, characters and terms, and publishing chapters. Every command works by tap on a phone; no Ctrl key is needed.",
    sections: [
      {
        id: "mulai",
        title: "Getting started",
        bullets: [
          "Open Studio from the sidebar — it goes straight to your last novel/chapter editor. No novel yet? Create your first one there.",
          "Chapter titles use plain columns: [label] [number] - [title]. The label is free: Bab, Ch, Chapter, Episode, Part, Prologue… The number fills itself in; a title is required to publish.",
          "Writing autosaves — the status shows in the editor top bar.",
          "The editor sidebar (logo / chapter list) holds chapters, drafts, private documents, the + Add button, novel settings, earnings, and contracts. Click + Add: a blank page opens, then a popup asks what it becomes — Chapter, Outline, Conflict Structure, Notes, or Character. (Terms aren't a page type — manage them separately in the Characters & Terms panel.) Choosing Outline opens a guided setup first (premise & theme → main characters → conflict structure → ending, all skippable; or create a blank outline directly), then the outline auto-fills from your answers, the novel synopsis/genre, Character entries, and the Conflict Structure graph — auto-filled parts are marked ✦ and Re-sync only fills what's still empty, never overwriting manual edits. Outline format: logline, premise, theme, genre promise, ending, main characters want/need/wound/arc, per-volume structure, chapter beats goal/conflict/change/hook, Conflict Structure is a visual node tree (Conflict/Clue/Event/Character/Revelation/Chapter nodes joined by causes/leads to/reveals/related lines — drag nodes, connect them, auto-layout), Notes are free text. All are private author documents (never published to readers) with autosave.",
        ],
      },
      {
        id: "simbol",
        title: "Symbol commands",
        intro:
          "Type the symbol and a menu opens; filter as you type, choose with arrows + Enter or tap. Typed one by accident? Esc or space cancels and it stays plain text.",
        rows: [
          { keys: ",", text: "Dialogue: a comma at paragraph start (no letter before it) opens dialogue-tag choices. Or tap the Dialogue button in the phone bottom bar / desktop rail." },
          { keys: "/", text: "Every command menu: format, save, publish, preview, focus, target, new chapter, Characters & Terms, settings…" },
          { keys: "@", text: "Mention a character or a word you use often; the name is inserted and linked to its entry." },
          { keys: "`", text: "Format the last word or selection: bold, italic, underline, strikethrough." },
          { keys: "~", text: "Dialogue & expression (on desktop): dialogue template, dialogue tags, em dash —, ellipsis …, scene break, ornament ❦." },
          { keys: ',"', text: "After closing dialogue, tag suggestions appear: asked, whispered, shouted…" },
        ],
      },
      {
        id: "dialog",
        title: "Dialogue with one comma",
        intro:
          "Dialogue is the most-used helper, so its trigger is the comma — on the first page of phone keyboards, no hunting for ~.",
        bullets: [
          "At paragraph start type just a comma: , then pick a tag (said, asked, answered, greeted, exclaimed, shouted, whispered, murmured, snapped, retorted, screamed, wailed, begged, threatened, mocked, grumbled, sobbed, and 57 tags in all — type to filter).",
          "The format is inserted ready-made: \",\" shouted with the caret inside the quotes. You just type the dialogue, then the character's name (or mention them with @).",
          "Already wrote the dialogue? Close with ,\" and tag suggestions appear. A comma after the closing quote works too: \"Go away\", then pick a tag — your comma moves inside the quote, never duplicated.",
          "A comma after a letter is ordinary punctuation and never triggers: \"She left, then…\" is safe.",
          "Esc or space cancels — the comma stays plain punctuation.",
        ],
      },
      {
        id: "tokoh-kata",
        title: "Characters & Terms (@)",
        bullets: [
          "Keep just two things per novel: characters, and words/terms you use often (technique names, special vocabulary, signature spellings). Characters can be created from the + Add popup, the Characters & Terms panel (editor rail icon), or by typing @NewName. Terms are managed separately in the Characters & Terms panel (New Term button) or via @NewName — not from the + Add popup.",
          "Type @ in the editor, pick an entry, Enter — the name is inserted and linked; hover it to see its summary.",
          "@NewName offers to create a new character or a new term right from the editor.",
          "Contracted editors and translators can read your novel's Characters & Terms to stay consistent.",
        ],
      },
      {
        id: "markdown",
        title: "Quick format while typing",
        rows: [
          { keys: "#", text: "Section heading — the one in-chapter heading style (centered, letterspaced small caps). Every # level maps to it." },
          { keys: "☰", text: "One alignment icon in the editor rail & phone bottom bar: click to cycle left → center → right → justify on the selected paragraph or text-box content (chat/document/system/note/status). Prose defaults to novel style: justified, first-line indent (except the first paragraph and after a section heading/scene break/quote)." },
          { keys: ">", text: "Quote" },
          { keys: "***", text: "Scene break" },
          { keys: "**bold**", text: "Bold" },
          { keys: "*italic*", text: "Italic" },
          { keys: "__underline__", text: "Underline" },
          { keys: "~~strike~~", text: "Strikethrough" },
          { keys: "( [ { \" '", text: "Brackets and quotes auto-close; select text then type a bracket to wrap it" },
        ],
      },
      {
        id: "text-boxes",
        title: "Text boxes: chat, document, system, note",
        intro:
          "For content that is neither narration nor dialogue — chat messages, contract/letter contents, system notifications, character notes — use a boxed template so it renders as its own card.",
        rows: [
          { keys: "/chat", text: "Chat Box — message bubbles with sender names, alternating left-right. Enter adds a message, ⇄ switches side, × removes a message." },
          { keys: "/dokumen", text: "Document Box — letter/contract/official document: title + body lines in a formal card. Enter adds a line." },
          { keys: "/sistem", text: "System Notification Box — LitRPG style: title + notification lines in an ice-blue box." },
          { keys: "/catatan", text: "Note Box — character note/diary in a dashed card." },
        ],
        bullets: [
          "Besides the / menu, text boxes insert from the box icon in the editor rail (desktop) or the phone bottom bar.",
          "Box contents edit inline; bold/italic and @mentions work inside boxes too.",
          "Readers see the exact same card as the preview, in light and dark mode.",
        ],
      },
      {
        id: "mesin-tik",
        title: "Typewriter mode is always on",
        bullets: [
          "The line you are writing stays at the center of the screen and follows your caret. This mode cannot be turned off.",
          "To read earlier text, scroll manually (wheel, touch, scrollbar, PageUp) or move the caret into it. Centering pauses while you do.",
          "Start typing again, return to the writing position (end of chapter), or press End — centering resumes automatically.",
        ],
      },
      {
        id: "terbit",
        title: "Publishing chapters",
        bullets: [
          "Every chapter needs at least 700 words to publish or schedule (prologue/epilogue included). Drafts may be shorter — the editor shows how many words are still missing.",
          "Tap Publish: choose Free or Locked. If locked, you set the unlock price in coins (1–1,000).",
          "Set the schedule when publishing a chapter — a scheduled chapter stays hidden from readers until its time, then publishes automatically.",
          "Author notes show at the chapter's end. Preview shows exactly what readers see.",
          "Reached 20 published chapters? You are offered fanfic licensing with your own revenue split; fanfic creators can counter-offer if they disagree with your rate.",
        ],
      },
      {
        id: "hp",
        title: "Writing from a phone",
        bullets: [
          "Bottom bar: Dialogue button, /, @, `, text box, bold, italic, undo, redo, Publish — every command works by tap.",
          "Comma for dialogue and @ for characters sit on the keyboard's first page; without opening the symbol page.",
          "Focus mode hides the bars and rail; Esc or tap again to leave.",
        ],
      },
      {
        id: "koin-penghasilan",
        title: "Coins, platform fee & held funds",
        bullets: [
          "Readers unlock paid chapters with coins. A 30% platform fee is taken from every transaction for Novelovia; the rest goes to you and anyone else entitled (editor, translator, or the original author of a licensed fanfic) as agreed.",
          "On the Jobs page, contract payment is not released immediately: coins are held by Novelovia in escrow when a bid is accepted. Funds are released to the worker once the chapter/work is accepted, and returned if the contract is cancelled before acceptance.",
          "Contracts pay three ways: direct payment per 1,000 words, revenue share on the novel's income, or bidding. Editors can use a monthly retainer plus revenue share, since an editor stays responsible while the book is ongoing.",
          "Earnings per role and your coin history live in the Studio and on the Contracts page.",
        ],
      },
      {
        id: "desktop",
        title: "Desktop bonus (optional)",
        rows: [
          { keys: "Ctrl/⌘ + B / I / U", text: "Bold · italic · underline" },
          { keys: "Ctrl/⌘ + S", text: "Save now" },
          { keys: "Ctrl/⌘ + Shift + F", text: "Focus mode" },
          { keys: "Alt + ↑ / ↓", text: "Move paragraph" },
          { keys: "Ctrl/⌘ + D", text: "Duplicate paragraph" },
          { keys: "Ctrl/⌘ + / or ?", text: "Open this guide" },
          { keys: "Esc", text: "Close menu/panel, leave focus mode" },
        ],
      },
      {
        id: "hubungi-kami",
        title: "Contact Us",
        intro:
          "The official way to reach the Novelovia team is a report inside the platform — your report enters the team's review queue, linked directly to the content or contract at issue.",
        bullets: [
          "Problem content (plagiarism, harassment, spam): use the Report button on the novel page or on the comment itself, and explain the problem.",
          "Contract problems (fraud, a party gone silent, broken agreements): open the contract detail and use the Report button in the Document & Report section. For escrow funds in dispute, open a Dispute from the same contract page so the team can review the evidence.",
          "Account and security: if you suspect unauthorized access, change your password right away in Account Settings and report it through the channels above.",
          "General questions about using Novelovia: start with this guide and the Terms & Conditions and Privacy Policy pages (linked from the profile menu).",
        ],
      },
      {
        id: "tentang",
        title: "About Novelovia",
        intro:
          "Write your story and find your world.",
        bullets: [
          "Readers read and unlock locked chapters with coins; writers publish serial work and earn a share of every paid chapter.",
          "Writers work with translators, editors, illustrators, and voice actors through the Jobs page. Coin payment is held in escrow until the work is accepted.",
          "Contracts, deadlines, milestones, and payment history are recorded on the platform, and the official contract document can be downloaded from the contract detail page.",
          "Works, fanfic licenses, and adaptations are managed within Novelovia so creators' rights are protected from plagiarism and scraping.",
        ],
      },
    ],
  },
};

export function DocsClient() {
  const { lang } = useI18n();
  const { href: creatorHref } = useStudioHost();
  const id = lang !== "en";
  return (
    <GuideLayout
      audience="studio"
      content={CONTENT[id ? "id" : "en"]}
      footer={
        <p className="mt-16 border-y border-ink/15 py-5 font-reader text-lg italic leading-relaxed text-ink/85 dark:border-white/15 dark:text-white/85">
          {id ? (
            <>
              {`Siap? Buka `}
              <Link href={creatorHref("/studio")} className="aks-link not-italic">
                Studio
              </Link>
              {` dan ketik koma di paragraf baru.`}
            </>
          ) : (
            <>
              {`Ready? Open the `}
              <Link href={creatorHref("/studio")} className="aks-link not-italic">
                Studio
              </Link>
              {` and type a comma at a new paragraph.`}
            </>
          )}
        </p>
      }
    />
  );
}
