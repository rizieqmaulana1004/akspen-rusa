// Dokumen hukum AKSPEN RUSA — Bahasa Indonesia saja.
//
// AKSPEN RUSA adalah komunitas belajar menulis dan bahasa:
// materi, tes pemahaman, ujian praktik, jalur badge, Tools
// Belajar, Studio Sastra, dan penerbitan novel member gratis.
// Tidak ada koin, pembayaran, kontrak, atau acara berbayar.
// Syarat & Ketentuan dan Kebijakan Privasi bersumber tunggal
// dari lib/akspenPolicy (halaman /syarat-ketentuan dan
// /privasi); berkas ini hanya memuat DMCA & Pedoman Komunitas
// plus turunan keduanya untuk accordion /legal, supaya tidak
// ada dua versi yang bertentangan.
//
// Naskah ditulis dengan bahasa baku yang jernih — web belajar
// sastra wajib menjaga tulisannya sendiri. Satu gagasan per
// paragraf, kalimat pendek, istilah konsisten: "Anda" untuk
// pengguna, "admin" untuk pengelola komunitas.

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

import { PRIVACY_POLICY, TERMS_OF_SERVICE, type PolicyDocument } from "./akspenPolicy";

export const LEGAL_UPDATED = "29 Desember 2026";

function fromPolicy(doc: PolicyDocument): LegalDocument {
  return {
    title: doc.title,
    intro: doc.intro,
    sections: doc.sections.map((section, i) => ({
      heading: `${i + 1}. ${section.heading}`,
      paragraphs: section.bullets
        ? [...section.paragraphs, ...section.bullets.map((item) => `• ${item}`)]
        : section.paragraphs,
    })),
  };
}

const termsId: LegalDocument = fromPolicy(TERMS_OF_SERVICE);
const privacyId: LegalDocument = fromPolicy(PRIVACY_POLICY);

const dmcaId: LegalDocument = {
  title: "DMCA & Hak Cipta",
  intro:
    "AKSPEN RUSA menghormati hak cipta. Materi belajar, jawaban praktik, dan tulisan setiap anggota adalah karya pemiliknya masing-masing. Halaman ini menjelaskan cara melaporkan pelanggaran hak cipta, serta cara mengajukan sanggahan apabila konten Anda diturunkan. Penanganan laporan mengacu pada hukum hak cipta Indonesia dan, apabila relevan, DMCA Amerika Serikat.",
  sections: [
    {
      heading: "1. Melaporkan pelanggaran",
      paragraphs: [
        "Kirimkan laporan kepada admin komunitas dengan menyertakan identitas dan kontak Anda, karya asli yang dilanggar beserta bukti kepemilikan atau lisensinya, serta lokasi persis konten yang melanggar di AKSPEN RUSA — misalnya materi, novel atau bab member, komentar, atau jawaban praktik.",
        "Sertakan pula pernyataan dengan iktikad baik bahwa penggunaan tersebut tidak diizinkan dan keterangan Anda adalah benar.",
        "Laporan yang lengkap akan kami tinjau. Apabila terbukti berdasar, konten yang melanggar akan diturunkan atau aksesnya dinonaktifkan, dan pengunggahnya akan diberi tahu. Laporan plagiarisme antarangota ditinjau dengan membandingkan waktu dan isi karya.",
      ],
    },
    {
      heading: "2. Sanggahan",
      paragraphs: [
        "Apabila konten Anda diturunkan dan Anda meyakini penurunan itu keliru, atau Anda berhak mengunggahnya, kirimkan sanggahan berisi identitas dan kontak Anda, lokasi konten yang diturunkan, serta pernyataan dengan iktikad baik bahwa penurunan tersebut merupakan kekeliruan.",
        "Konten dapat dipulihkan berdasarkan hasil peninjauan admin.",
      ],
    },
    {
      heading: "3. Pelanggar berulang",
      paragraphs: [
        "Akun yang berulang kali melanggar hak cipta atau melakukan plagiarisme akan ditangguhkan atau dihapus. Menyebarluaskan materi komunitas ke luar tanpa izin juga merupakan pelanggaran.",
      ],
    },
    {
      heading: "4. Karya anggota",
      paragraphs: [
        "Tulisan di Studio Sastra yang berstatus pribadi hanya dapat dilihat penulisnya, sedangkan novel yang diterbitkan dapat dibaca member lain; haknya tetap milik penulisnya dalam kedua keadaan itu. Jawaban praktik harus merupakan karya sendiri; menyalin karya orang lain — termasuk dari materi atau dari anggota lain — dilarang dan dapat membatalkan kelulusan serta badge yang berkaitan.",
      ],
    },
  ],
};

const communityId: LegalDocument = {
  title: "Pedoman Komunitas",
  intro:
    "Pedoman ini berlaku bagi seluruh anggota AKSPEN RUSA di web ini: pada novel dan komentar member, komentar materi, jawaban praktik, profil, dan pemakaian Tools Belajar. Tujuannya sederhana — menjaga ruang belajar ini tetap aman, jujur, dan menyenangkan bagi semua orang.",
  sections: [
    {
      heading: "1. Menghormati sesama",
      paragraphs: [
        "Dilarang melakukan pelecehan, perundungan, ujaran kebencian, penyebaran data pribadi orang lain (doxxing), ancaman, dan diskriminasi terhadap individu maupun kelompok.",
        "Kritik terhadap karya dan materi boleh disampaikan dengan tajam, tetapi serangan terhadap pribadi tidak diperkenankan. Komentar spam dan promosi yang berulang akan dihapus.",
      ],
    },
    {
      heading: "2. Konten yang dilarang",
      paragraphs: [
        "Dilarang keras mengunggah materi pelecehan seksual anak dalam bentuk apa pun — pelanggaran ini akan dilaporkan kepada aparat — serta konten seksual eksplisit yang melibatkan anak atau dibuat tanpa persetujuan, ajakan kekerasan, penipuan, dan konten ilegal lainnya.",
      ],
    },
    {
      heading: "3. Kejujuran dalam belajar",
      paragraphs: [
        "Jangan melakukan plagiarisme: jawaban praktik dan tulisan Anda harus merupakan karya sendiri. Jangan membuat akun ganda untuk memanipulasi tes atau badge, dan jangan menyebarluaskan materi komunitas atau karya member ke luar tanpa izin pemiliknya atau admin.",
      ],
    },
    {
      heading: "4. Laporan dan penegakan aturan",
      paragraphs: [
        "Laporkan konten atau perilaku yang bermasalah kepada admin komunitas, disertai penjelasan dan tautan konten yang dimaksud.",
        "Admin dapat menyembunyikan komentar, membatalkan kelulusan praktik atau badge, menangguhkan, hingga menghapus akun — sebanding dengan pelanggaran dan riwayatnya. Keberatan atas tindakan tersebut dapat disampaikan kepada admin komunitas.",
      ],
    },
    {
      heading: "5. Saling membantu belajar",
      paragraphs: [
        "AKSPEN RUSA adalah tempat belajar bersama. Bantulah anggota lain memahami materi, jangan mengejek pertanyaan atau tulisan pemula, dan gunakan peringatan konten (content warning) untuk tema sensitif pada tulisan yang Anda bagikan melalui komentar.",
      ],
    },
  ],
};

export const LEGAL_CONTENT: Record<
  "id",
  Record<LegalDocId, LegalDocument>
> = {
  id: { terms: termsId, privacy: privacyId, dmca: dmcaId, community: communityId },
};
