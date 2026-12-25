// Legal document drafts (ID + EN). DRAFT ONLY: every page renders
// the dictionary draft notice, and these texts need review by
// qualified legal counsel (Indonesian law first) before launch.
// UI chrome (titles in nav/footer, draft banner) comes from
// lib/dictionaries.ts; the long-form prose lives here, keyed by
// language exactly like the dictionaries, so ID/EN stay paired.

import type { UiLanguage } from "./dictionaries";

export type LegalDocId = "terms" | "privacy" | "dmca" | "community";

export const LEGAL_DOCS: LegalDocId[] = [
  "terms",
  "privacy",
  "dmca",
  "community",
];

export function isLegalDocId(value: string): value is LegalDocId {
  return (LEGAL_DOCS as string[]).includes(value);
}

export interface LegalSection {
  heading: string;
  paragraphs: string[];
}

export interface LegalDocument {
  title: string;
  intro: string;
  sections: LegalSection[];
}

export const LEGAL_UPDATED = "14 Desember 2026 / 14 December 2026";

const termsId: LegalDocument = {
  title: "Syarat Layanan",
  intro:
    "Syarat ini mengatur penggunaan Novelovia, platform novel berseri tempat pembaca membaca dan membuka bab, penulis menerbitkan karya, dan kreator (penerjemah, editor, pengisi suara, ilustrator) bekerja sama lewat escrow koin. Dengan membuat akun, kamu menyetujui syarat ini.",
  sections: [
    {
      heading: "1. Akun",
      paragraphs: [
        "Kamu harus berusia minimal 13 tahun (atau usia minimum di negaramu) dan memberikan data yang benar. Satu orang satu akun; akun tidak boleh diperjualbelikan atau dipinjamkan. Kamu bertanggung jawab atas keamanan kata sandimu dan semua aktivitas dari akunmu. Laporkan akses tidak sah segera lewat halaman laporan atau email dukungan.",
        "Kami dapat menangguhkan (suspensi) atau menutup akun yang melanggar syarat ini, Pedoman Komunitas, atau hukum — termasuk penyalahgunaan koin, plagiarisme, dan penipuan escrow. Suspensi dapat diajukan banding lewat email dukungan.",
      ],
    },
    {
      heading: "2. Kontenmu dan lisensi",
      paragraphs: [
        "Hak cipta atas novel, terjemahan, ilustrasi, dan rekaman suara yang kamu unggah tetap milikmu (atau pemberi lisensimu). Kamu memberi Novelovia lisensi non-eksklusif, bebas royalti, dan berlaku di seluruh dunia untuk menyimpan, menampilkan, dan mendistribusikan konten itu di dalam layanan, termasuk cuplikan promosi yang wajar.",
        "Kamu menjamin berhak mengunggah konten tersebut. Dilarang mengunggah karya orang lain tanpa izin, termasuk salinan novel terbitan, terjemahan bajakan, dan karya hasil plagiarisme. Pelanggaran berulang berujung penutupan akun (lihat halaman DMCA & Hak Cipta).",
      ],
    },
    {
      heading: "3. Koin, bab terkunci, dan pembayaran",
      paragraphs: [
        "Koin adalah mata uang virtual di dalam Novelovia untuk membuka bab dan membayar pekerjaan kreator. Koin tidak punya nilai tunai di luar platform, tidak dapat ditukar kembali menjadi uang kecuali bila hukum mewajibkan, dan harga bab ditentukan penulis dalam batas yang ditetapkan platform.",
        "Koin yang sudah dipakai membuka bab tidak dapat dikembalikan kecuali bab tersebut ditarik karena pelanggaran hak cipta atau kesalahan teknis yang terbukti. Koin gratis (mis. dari absen harian) dan koin berbayar dicatat terpisah dan dapat memiliki aturan pakai berbeda. Penyalahgunaan koin — akun ganda, farming, chargeback curang — dapat berujung pembekuan saldo dan suspensi.",
      ],
    },
    {
      heading: "4. Escrow dan kerja sama kreator",
      paragraphs: [
        "Pembayaran pekerjaan (terjemahan, penyuntingan, cover, audiobook) ditahan dalam escrow koin sampai tonggak pekerjaan diterima penulis, tenggat penerimaan otomatis terlewati, atau sengketa diputuskan staf. Biaya platform sebesar 30% dari pelepasan escrow dan retainer, dicatat (snapshot) pada kontrak saat kesepakatan dibuat sehingga perubahan biaya tidak mengubah kontrak berjalan.",
        "Kedua pihak wajib berkomunikasi dan menyerahkan hasil lewat fitur kontrak agar ada bukti. Bila terjadi sengketa, staf Novelovia meninjau bukti di platform dan memutuskan pelepasan atau pengembalian escrow; keputusan itu final di tingkat platform, tanpa mengurangi hakmu menurut hukum.",
        "Pencairan penghasilan kreator ke uang nyata tunduk pada verifikasi identitas (KYC), ambang minimum, dan aturan pajak yang diumumkan terpisah sebelum fitur pencairan dibuka.",
      ],
    },
    {
      heading: "5. Bagi hasil dan lisensi fanfic",
      paragraphs: [
        "Bab berbayar membagi hasil antara penulis dan kontributor terdaftar (mis. penerjemah, editor, pengisi suara) sesuai persentase pada kontrak masing-masing, setelah bagian platform. Penulis dapat membuka lisensi fanfic atas novelnya; karya fanfic yang diterima membagi hasil sesuai tarif yang tercantum saat fanfic dibuat.",
      ],
    },
    {
      heading: "6. Larangan",
      paragraphs: [
        "Dilarang: mengakses bab terkunci tanpa membuka kuncinya, mengikis (scraping) katalog atau isi bab secara massal, mengganggu layanan, menyamar sebagai orang lain, serta konten yang melanggar Pedoman Komunitas. Konten dewasa hanya bila ditandai dengan benar dan sesuai hukum yang berlaku.",
      ],
    },
    {
      heading: "7. Ketersediaan dan tanggung jawab",
      paragraphs: [
        "Layanan disediakan \u201csebagaimana adanya\u201d. Kami berusaha menjaga layanan tetap berjalan dan data aman, tetapi tidak menjamin tanpa gangguan. Sejauh diizinkan hukum, tanggung jawab Novelovia terbatas pada jumlah yang kamu bayarkan dalam 12 bulan terakhir.",
      ],
    },
    {
      heading: "8. Perubahan dan hukum yang berlaku",
      paragraphs: [
        "Perubahan material pada syarat ini diumumkan di platform dan/atau email sebelum berlaku. Terus menggunakan layanan setelah tanggal berlaku berarti menyetujui perubahan. Syarat ini tunduk pada hukum Republik Indonesia, tanpa mengurangi perlindungan konsumen wajib di negaramu.",
      ],
    },
  ],
};

const termsEn: LegalDocument = {
  title: "Terms of Service",
  intro:
    "These terms govern your use of Novelovia, a serial-novel platform where readers read and unlock chapters, authors publish their work, and creators (translators, editors, voice actors, illustrators) collaborate through coin escrow. By creating an account, you agree to these terms.",
  sections: [
    {
      heading: "1. Accounts",
      paragraphs: [
        "You must be at least 13 years old (or the minimum age in your country) and provide accurate information. One account per person; accounts may not be sold or lent. You are responsible for your password and all activity under your account. Report unauthorized access promptly via the report feature or support email.",
        "We may suspend or close accounts that violate these terms, the Community Guidelines, or the law — including coin abuse, plagiarism, and escrow fraud. Suspensions can be appealed via support email.",
      ],
    },
    {
      heading: "2. Your content and license",
      paragraphs: [
        "Copyright in the novels, translations, illustrations, and voice recordings you upload remains yours (or your licensor's). You grant Novelovia a non-exclusive, royalty-free, worldwide license to store, display, and distribute that content within the service, including reasonable promotional excerpts.",
        "You warrant that you have the right to upload the content. Uploading other people's work without permission is prohibited, including copies of published novels, pirated translations, and plagiarized work. Repeat infringement leads to account closure (see the DMCA & Copyright page).",
      ],
    },
    {
      heading: "3. Coins, locked chapters, and payments",
      paragraphs: [
        "Coins are a virtual currency inside Novelovia for unlocking chapters and paying creators. Coins have no cash value outside the platform and cannot be exchanged back into money unless required by law. Chapter prices are set by authors within platform limits.",
        "Coins spent unlocking a chapter are not refundable unless the chapter is removed for copyright infringement or a proven technical error. Free coins (e.g. check-ins) and purchased coins are recorded separately and may have different usage rules. Coin abuse — multiple accounts, farming, fraudulent chargebacks — may lead to balance freezes and suspension.",
      ],
    },
    {
      heading: "4. Escrow and creator collaboration",
      paragraphs: [
        "Payment for work (translation, editing, covers, audiobooks) is held in coin escrow until the milestone is accepted by the author, an auto-accept window passes, or staff decide a dispute. The platform fee is 30% of escrow releases and retainers, snapshotted on the contract when the deal is made so fee changes never rewrite a running contract.",
        "Both parties must communicate and deliver through the contract features so there is evidence. In a dispute, Novelovia staff review the on-platform evidence and decide whether escrow is released or refunded; that decision is final at platform level, without limiting your rights under law.",
        "Cashing out creator earnings is subject to identity verification (KYC), minimum thresholds, and tax rules announced separately before payouts open.",
      ],
    },
    {
      heading: "5. Revenue share and fanfic licenses",
      paragraphs: [
        "Paid chapters split revenue between the author and registered contributors (e.g. translators, editors, voice actors) at the percentages in their contracts, after the platform share. Authors may open a fanfic license on their novel; accepted fanfic shares revenue at the rate listed when the fanfic was created.",
      ],
    },
    {
      heading: "6. Prohibited conduct",
      paragraphs: [
        "You may not: access locked chapters without unlocking them, scrape the catalog or chapter content at scale, disrupt the service, impersonate others, or post content that violates the Community Guidelines. Adult content is allowed only when correctly labeled and lawful.",
      ],
    },
    {
      heading: "7. Availability and liability",
      paragraphs: [
        "The service is provided \u201cas is\u201d. We work to keep it running and your data safe, but do not guarantee uninterrupted service. To the extent permitted by law, Novelovia's liability is limited to the amount you paid in the last 12 months.",
      ],
    },
    {
      heading: "8. Changes and governing law",
      paragraphs: [
        "Material changes to these terms will be announced on the platform and/or by email before they take effect. Continued use after the effective date means you accept the changes. These terms are governed by the laws of the Republic of Indonesia, without limiting mandatory consumer protections in your country.",
      ],
    },
  ],
};

const privacyId: LegalDocument = {
  title: "Kebijakan Privasi",
  intro:
    "Kebijakan ini menjelaskan data apa yang Novelovia kumpulkan, untuk apa, dan hakmu atas data itu. Data dikumpulkan seperlunya untuk menjalankan platform dan escrow. Novelovia tidak menjual data pribadi dan tidak membaca isi draf yang belum terbit, kecuali untuk dukungan atau penegakan aturan yang sah.",
  sections: [
    {
      heading: "1. Data yang kami kumpulkan",
      paragraphs: [
        "Data akun: nama tampilan, email, kata sandi ter-hash, bahasa pilihan, dan peran/kapabilitas. Data konten: novel, bab, komentar, profil pekerja, contoh suara, dan pesan kontrak. Data transaksi: saldo dan riwayat koin (ledger), kontrak escrow, dan catatan pembayaran dari penyedia pembayaran — kami tidak menyimpan nomor kartu penuh.",
        "Data penggunaan: bab yang dibaca dan dibuka, progres baca, tanda suka, pencarian, dan statistik baca agregat untuk penulis. Data teknis: alamat IP, jenis perangkat/peramban, dan log keamanan untuk mencegah penyalahgunaan.",
      ],
    },
    {
      heading: "2. Untuk apa data dipakai",
      paragraphs: [
        "Menjalankan layanan (akun, katalog, halaman baca, Studio, Pekerjaan, escrow), mencegah penipuan dan penyalahgunaan koin, moderasi laporan, notifikasi yang kamu pilih, statistik untuk penulis dan kreator, serta memenuhi kewajiban hukum. Kami tidak menjual data pribadi dan tidak memakai isi bab terkunci untuk iklan.",
      ],
    },
    {
      heading: "3. Cookie dan penyimpanan lokal",
      paragraphs: [
        "Kami memakai cookie/penyimpanan lokal untuk sesi masuk, pilihan bahasa antarmuka, tema, progres baca, dan keamanan akun (penanda perangkat acak untuk mendeteksi akun ganda/penyalahgunaan koin; server hanya menyimpan hash-nya). Cookie analitik pihak ketiga, bila nanti dipakai, akan diumumkan dan meminta persetujuan sesuai hukum yang berlaku.",
      ],
    },
    {
      heading: "4. Berbagi data",
      paragraphs: [
        "Data dibagikan hanya kepada: penyedia infrastruktur dan pembayaran sejauh perlu menjalankan layanan; pihak kontrakmu (mis. nama tampilan dan hasil kerja); dan aparat hukum bila diwajibkan. Profil publik menampilkan nama tampilan, kapabilitas, rating, dan contoh karya yang kamu publikasikan — emailmu tidak pernah tampil publik.",
      ],
    },
    {
      heading: "5. Keamanan dan retensi",
      paragraphs: [
        "Kata sandi disimpan ter-hash, akses staf dibatasi peran dan tercatat di log audit, dan mutasi koin berjalan lewat ledger yang dapat diaudit. Data akun disimpan selama akun aktif; catatan transaksi dan audit disimpan lebih lama sesuai kewajiban hukum dan akuntansi. Setelah akun dihapus, data pribadi dianonimkan kecuali yang wajib disimpan.",
      ],
    },
    {
      heading: "6. Hakmu",
      paragraphs: [
        "Kamu berhak mengakses, memperbaiki, mengekspor, dan menghapus data pribadimu, serta menarik persetujuan pemrosesan yang berbasis persetujuan, sesuai UU Pelindungan Data Pribadi Indonesia dan hukum lain yang berlaku bagimu. Ajukan lewat pengaturan akun atau email dukungan; kami menjawab dalam jangka waktu yang diwajibkan hukum.",
      ],
    },
    {
      heading: "7. Anak dan perubahan kebijakan",
      paragraphs: [
        "Novelovia tidak ditujukan untuk anak di bawah usia minimum pada Syarat Layanan. Perubahan material kebijakan ini diumumkan sebelum berlaku, dan versi terbaru selalu tersedia di halaman ini.",
      ],
    },
  ],
};

const privacyEn: LegalDocument = {
  title: "Privacy Policy",
  intro:
    "This policy explains what data Novelovia collects, why, and your rights over it. Data is collected only as needed to run the platform and escrow. Novelovia does not sell personal data and does not read unpublished drafts, except for support or lawful enforcement.",
  sections: [
    {
      heading: "1. Data we collect",
      paragraphs: [
        "Account data: display name, email, hashed password, preferred language, and roles/capabilities. Content data: novels, chapters, comments, worker profiles, voice samples, and contract messages. Transaction data: coin balance and ledger history, escrow contracts, and payment records from payment providers — we never store full card numbers.",
        "Usage data: chapters read and unlocked, reading progress, likes, searches, and aggregate reading statistics for authors. Technical data: IP address, device/browser type, and security logs to prevent abuse.",
      ],
    },
    {
      heading: "2. How data is used",
      paragraphs: [
        "To run the service (accounts, catalog, reader, Studio, Marketplace, escrow), prevent fraud and coin abuse, moderate reports, send notifications you choose, provide statistics to authors and creators, and meet legal obligations. We do not sell personal data and do not use locked chapter content for advertising.",
      ],
    },
    {
      heading: "3. Cookies and local storage",
      paragraphs: [
        "We use cookies/local storage for your login session, interface language, theme, reading progress, and account security (a random device marker to detect duplicate accounts/coin abuse; the server stores only its hash). Any future third-party analytics cookies will be announced and consent-based where the law requires it.",
      ],
    },
    {
      heading: "4. Sharing",
      paragraphs: [
        "Data is shared only with: infrastructure and payment providers as needed to run the service; your contract counterparties (e.g. display name and delivered work); and law enforcement where legally required. Public profiles show your display name, capabilities, ratings, and samples you publish — your email is never public.",
      ],
    },
    {
      heading: "5. Security and retention",
      paragraphs: [
        "Passwords are stored hashed, staff access is role-limited and written to an audit log, and coin movements run through an auditable ledger. Account data is kept while your account is active; transaction and audit records are kept longer as law and accounting require. After account deletion, personal data is anonymized except what must be retained.",
      ],
    },
    {
      heading: "6. Your rights",
      paragraphs: [
        "You may access, correct, export, and delete your personal data, and withdraw consent-based processing, under Indonesia's Personal Data Protection Law and other laws applicable to you. Use account settings or support email; we respond within the legally required timeframe.",
      ],
    },
    {
      heading: "7. Children and policy changes",
      paragraphs: [
        "Novelovia is not directed at children below the minimum age in the Terms of Service. Material changes to this policy will be announced before they take effect, and the latest version always lives on this page.",
      ],
    },
  ],
};

const dmcaId: LegalDocument = {
  title: "DMCA & Hak Cipta",
  intro:
    "Novelovia menghormati hak cipta penulis dan penerjemah. Halaman ini menjelaskan cara melaporkan pelanggaran hak cipta dan cara mengajukan sanggahan bila kontenmu diturunkan. Proses ini mengacu pada DMCA (AS) dan hukum hak cipta Indonesia.",
  sections: [
    {
      heading: "1. Melaporkan pelanggaran",
      paragraphs: [
        "Kirim pemberitahuan ke email hak cipta yang tercantum di platform (atau tombol Laporkan pada novel/bab terkait) berisi: identitas dan kontakmu; karya asli yang dilanggar dan bukti kepemilikan/lisensi; tautan persis konten yang melanggar di Novelovia; pernyataan itikad baik bahwa penggunaan itu tidak diizinkan; dan pernyataan bahwa keteranganmu benar, di bawah ancaman sumpah palsu, beserta tanda tangan elektronik.",
        "Pemberitahuan yang lengkap kami tindaklanjuti dengan meninjau dan, bila berdasar, menurunkan atau menonaktifkan akses konten tersebut serta memberi tahu pengunggahnya. Laporan plagiarisme antar-pengguna Novelovia ditinjau dengan membandingkan waktu terbit dan isi karya.",
      ],
    },
    {
      heading: "2. Sanggahan (counter-notice)",
      paragraphs: [
        "Bila kontenmu diturunkan dan kamu yakin itu kekeliruan atau kamu berhak mengunggahnya, kirim sanggahan berisi identitas dan kontakmu, tautan konten yang diturunkan, pernyataan itikad baik di bawah ancaman sumpah palsu, dan persetujuan yurisdiksi pengadilan yang berwenang. Konten dapat dipulihkan sesuai tenggat proses yang berlaku kecuali pelapor mengajukan gugatan.",
      ],
    },
    {
      heading: "3. Pelanggar berulang dan koin",
      paragraphs: [
        "Akun yang berulang kali melanggar hak cipta akan ditutup. Koin yang diperoleh dari karya yang terbukti melanggar dapat dibekukan atau ditarik, dan pembaca yang membuka bab yang diturunkan karena pelanggaran hak cipta berhak atas pengembalian koin sesuai Syarat Layanan.",
      ],
    },
    {
      heading: "4. Fanfic dan terjemahan",
      paragraphs: [
        "Fanfic hanya boleh diterbitkan dalam lisensi yang dibuka penulis asli di Novelovia atau izin lain yang sah. Terjemahan adalah karya turunan: menerjemahkan novel orang lain tanpa izin penulis/pemegang hak dilarang, termasuk lewat kontrak Pekerjaan.",
      ],
    },
  ],
};

const dmcaEn: LegalDocument = {
  title: "DMCA & Copyright",
  intro:
    "Novelovia respects the copyright of authors and translators. This page explains how to report infringement and how to counter-notify if your content is taken down. The process follows the spirit of the DMCA (US) and Indonesian copyright law.",
  sections: [
    {
      heading: "1. Reporting infringement",
      paragraphs: [
        "Send a notice to the copyright email listed on the platform (or use the Report button on the novel/chapter) containing: your identity and contact details; the original work infringed and proof of ownership/license; the exact Novelovia link to the infringing content; a good-faith statement that the use is unauthorized; and a statement, under penalty of perjury, that your notice is accurate, with your electronic signature.",
        "We review complete notices and, where justified, remove or disable access to the content and notify the uploader. Plagiarism reports between Novelovia users are reviewed by comparing publication times and the works themselves.",
      ],
    },
    {
      heading: "2. Counter-notice",
      paragraphs: [
        "If your content was taken down and you believe it was a mistake or you have the right to post it, send a counter-notice with your identity and contact details, the link to the removed content, a good-faith statement under penalty of perjury, and consent to the jurisdiction of the competent court. Content may be restored after the applicable process window unless the reporter files suit.",
      ],
    },
    {
      heading: "3. Repeat infringers and coins",
      paragraphs: [
        "Accounts that repeatedly infringe copyright will be closed. Coins earned from proven infringing work may be frozen or clawed back, and readers who unlocked a chapter later removed for infringement are entitled to a coin refund under the Terms of Service.",
      ],
    },
    {
      heading: "4. Fanfic and translations",
      paragraphs: [
        "Fanfic may only be published under a license the original author opened on Novelovia or another lawful permission. Translations are derivative works: translating someone else's novel without the author/rightsholder's permission is prohibited, including through Marketplace contracts.",
      ],
    },
  ],
};

const communityId: LegalDocument = {
  title: "Pedoman Komunitas",
  intro:
    "Pedoman ini berlaku untuk pembaca dan kreator Novelovia di semua negara dan bahasa.",
  sections: [
    {
      heading: "1. Perlakukan orang lain dengan hormat",
      paragraphs: [
        "Dilarang pelecehan, perundungan, ujaran kebencian, doxxing, ancaman, dan diskriminasi terhadap individu atau kelompok. Kritik karya boleh tajam; serangan ke pribadi tidak. Komentar spam, promosi berulang, dan manipulasi rating/like akan dihapus.",
      ],
    },
    {
      heading: "2. Konten yang dilarang",
      paragraphs: [
        "Dilarang keras: materi pelecehan seksual anak dalam bentuk apa pun (dilaporkan ke aparat), konten seksual eksplisit yang melibatkan anak atau tanpa persetujuan, ajakan kekerasan, penipuan, dan konten ilegal lainnya. Konten dewasa yang sah wajib ditandai rating usia dengan benar dan tidak boleh tampil ke akun di bawah umur.",
      ],
    },
    {
      heading: "3. Kejujuran karya dan transaksi",
      paragraphs: [
        "Jangan plagiat, jangan unggah karya orang lain, dan jangan mengklaim terjemahan/cover/suara orang lain sebagai karyamu. Di Pekerjaan: tepati tenggat, jangan meminta pembayaran di luar escrow, dan jangan membuat akun ganda untuk memanipulasi tawaran, rating, atau koin.",
      ],
    },
    {
      heading: "4. Melaporkan dan penegakan",
      paragraphs: [
        "Gunakan tombol Laporkan pada komentar, novel, atau bab yang bermasalah dan jelaskan alasannya. Moderator dapat menyembunyikan komentar, menurunkan novel, membekukan koin hasil pelanggaran, mensuspensi, atau menutup akun — sebanding dengan pelanggaran dan riwayatnya. Keputusan moderasi dapat diajukan banding lewat email dukungan.",
      ],
    },
    {
      heading: "5. Bahasa dan budaya",
      paragraphs: [
        "Novelovia multibahasa: hormati pembaca bahasa lain, jangan mengejek terjemahan atau aksen, dan gunakan tag/peringatan konten (content warning) untuk tema sensitif agar pembaca bisa memilih.",
      ],
    },
  ],
};

const communityEn: LegalDocument = {
  title: "Community Guidelines",
  intro:
    "These guidelines apply to Novelovia readers and creators in every country and language.",
  sections: [
    {
      heading: "1. Treat people with respect",
      paragraphs: [
        "Harassment, bullying, hate speech, doxxing, threats, and discrimination against individuals or groups are prohibited. Critique of a work may be sharp; attacks on a person may not. Spam comments, repetitive promotion, and rating/like manipulation will be removed.",
      ],
    },
    {
      heading: "2. Prohibited content",
      paragraphs: [
        "Strictly prohibited: child sexual abuse material in any form (reported to authorities), explicit sexual content involving minors or without consent, incitement to violence, fraud, and other illegal content. Lawful adult content must carry correct age ratings and must never be shown to underage accounts.",
      ],
    },
    {
      heading: "3. Honesty in work and transactions",
      paragraphs: [
        "Do not plagiarize, upload other people's work, or claim someone else's translation, cover, or voice as your own. In the Marketplace: meet your deadlines, never ask for payment outside escrow, and never create multiple accounts to manipulate bids, ratings, or coins.",
      ],
    },
    {
      heading: "4. Reporting and enforcement",
      paragraphs: [
        "Use the Report button on the comment, novel, or chapter and explain why. Moderators may hide comments, take down novels, freeze coins earned through violations, suspend, or close accounts — proportionate to the violation and its history. Moderation decisions can be appealed via support email.",
      ],
    },
    {
      heading: "5. Language and culture",
      paragraphs: [
        "Novelovia is multilingual: respect readers of other languages, do not mock translations or accents, and use content warnings for sensitive themes so readers can choose.",
      ],
    },
  ],
};

export const LEGAL_CONTENT: Record<
  UiLanguage,
  Record<LegalDocId, LegalDocument>
> = {
  id: { terms: termsId, privacy: privacyId, dmca: dmcaId, community: communityId },
  en: { terms: termsEn, privacy: privacyEn, dmca: dmcaEn, community: communityEn },
};
