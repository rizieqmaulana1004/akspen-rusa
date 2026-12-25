"use client";

// Halaman Materi AKSPEN RUSA. Isi contoh di bawah orisinal dan
// singkat, ditulis untuk pratinjau awal; materi resmi menyusul dari
// admin. Paragraf dan Narasi, Plot, dan KBBI masih ditahan (Segera).
// Tata letak mengikuti material Novelovia: kartu berbingkai, judul
// section dengan garis aksen, pill blur untuk filter.

import { useMemo, useState } from "react";

type Poin = { judul: string; isi: string };

type Materi = {
  slug: string;
  judul: string;
  tema: string;
  status: "terbit" | "segera";
  ringkasan: string;
  level: string;
  durasi: string;
  kataKunci: string[];
  tujuan?: string[];
  poin?: Poin[];
  contoh?: { judul: string; teks: string[]; catatan: string };
  latihan?: string;
  kesalahan?: string[];
};

const MATERI: Materi[] = [
  {
    slug: "pov-ruangan",
    judul: "POV Ruangan",
    tema: "Sudut Pandang",
    status: "terbit",
    ringkasan:
      "Membangun ruangan dari posisi dan batas pengetahuan tokoh, bukan dari denah yang dilihat pembaca dari atas.",
    level: "Dasar",
    durasi: "±8 menit",
    kataKunci: ["pov", "ruangan", "latar", "sudut pandang", "posisi tokoh", "indera"],
    tujuan: [
      "Menentukan dari mana tokoh melihat ruangan dan apa yang tidak bisa ia lihat.",
      "Memilih detail ruangan yang terasa oleh tokoh, bukan mendaftar semua isi ruangan.",
      "Menggerakkan tokoh di dalam ruangan tanpa membuat pembaca kehilangan arah.",
    ],
    poin: [
      {
        judul: "Mulai dari tubuh tokoh",
        isi: "Ruangan pertama kali dikenal lewat posisi tokoh: ia berdiri di pintu, duduk membelakangi jendela, atau baru bangun dengan kepala pening. Apa yang dekat terasa besar, yang jauh atau terhalang cukup disinggung seperlunya.",
      },
      {
        judul: "Batas pengetahuan itu bumbu",
        isi: "Tokoh tidak tahu isi laci yang terkunci atau siapa yang berdiri di balik tirai. Ketidaktahuan itu bukan kekurangan deskripsi, justru sumber tegang. Jangan bocorkan hal yang belum bisa diketahui tokoh hanya karena penulis tahu.",
      },
      {
        judul: "Pakai indera selain mata",
        isi: "Bau minyak tanah, lantai yang dingin, dengung kipas, dan sempitnya lorong memberi rasa ruangan lebih cepat daripada daftar perabot. Satu-dua detail indera yang tepat mengalahkan satu paragraf katalog.",
      },
      {
        judul: "Gerakan mengubah ruangan",
        isi: "Saat tokoh berjalan, ruangan ikut berubah: meja yang tadi jauh kini menghalangi, suara dari dapur makin jelas. Tulis perubahan itu seiring langkahnya, supaya pembaca merasa ikut berpindah, bukan dipindahkan.",
      },
    ],
    contoh: {
      judul: "Contoh singkat",
      teks: [
        "Dari ambang pintu, Sari hanya bisa melihat punggung lemari dan ujung meja yang tertutup taplak miring. Bau kopi basi datang dari arah yang tidak terlihat. Ia melangkah masuk, dan barulah wastafel muncul di balik lemari, penuh piring yang belum dicuci sejak semalam.",
      ],
      catatan:
        "Wastafel tidak disebut sejak awal karena memang belum terlihat dari pintu. Ruangan terbuka sedikit demi sedikit mengikuti langkah Sari.",
    },
    latihan:
      "Tulis satu ruangan yang kamu kenal dalam 150 kata, hanya dari posisi dudukmu. Dilarang menyebut benda yang tidak terlihat dari posisi itu, lalu beri satu detail bau atau suara.",
    kesalahan: [
      "Menjelaskan denah lengkap di paragraf pertama seperti brosur properti.",
      "Tokoh mengetahui isi ruangan yang belum pernah ia masuki.",
      "Semua benda disebut dengan porsi sama, sehingga tidak ada yang menonjol.",
    ],
  },
  {
    slug: "dialog-natural",
    judul: "Dialog Natural",
    tema: "Dialog",
    status: "terbit",
    ringkasan:
      "Percakapan yang terdengar seperti diucapkan manusia sungguhan: ada maksud tersembunyi, ritme, dan suara yang berbeda tiap tokoh.",
    level: "Dasar",
    durasi: "±8 menit",
    kataKunci: ["dialog", "percakapan", "subteks", "suara tokoh", "natural"],
    tujuan: [
      "Menulis dialog yang mengejar tujuan, bukan sekadar bertukar informasi.",
      "Membedakan suara tiap tokoh lewat pilihan kata dan panjang kalimat.",
      "Memakai subteks: yang dimaksud tokoh tidak selalu sama dengan yang ia ucapkan.",
    ],
    poin: [
      {
        judul: "Setiap tokoh mau sesuatu",
        isi: "Orang bicara karena menginginkan sesuatu: izin, maaf, pengakuan, atau sekadar menghindar. Kalau kedua tokoh hanya saling memberi tahu hal yang sudah mereka ketahui, dialog terasa seperti pengumuman.",
      },
      {
        judul: "Jawaban tidak selalu lurus",
        isi: "Dalam percakapan nyata, orang mengelak, menjawab separuh, atau membalas dengan pertanyaan. Kelokan kecil itu membuat dialog hidup, asal pembaca tetap bisa mengikuti maksudnya.",
      },
      {
        judul: "Suara tokoh harus beda",
        isi: "Tokoh yang gugup bicara pendek-pendek, tokoh yang sok tahu bicara panjang. Uji sederhana: tutup nama pembicara, lalu tebak siapa yang bicara. Kalau tidak bisa dibedakan, suaranya belum terbentuk.",
      },
      {
        judul: "Potong yang bisa dipotong",
        isi: "Sapaan, basa-basi, dan pengulangan yang tidak mengubah apa-apa boleh dibuang. Masuklah ke percakapan di titik yang sudah menarik, dan keluar sebelum tenaganya habis.",
      },
    ],
    contoh: {
      judul: "Contoh singkat",
      teks: [
        "“Kamu pulang jam berapa semalam?” tanya Ibu sambil tetap mengaduk sayur.",
        "“Motor Raka mogok, Bu.”",
        "“Ibu tanya jam berapa.”",
        "Dimas menaruh sendoknya pelan-pelan. “Setengah dua.”",
      ],
      catatan:
        "Dimas tidak langsung menjawab, dan Ibu mengulang pertanyaannya. Ketegangan lahir dari yang tidak diucapkan, bukan dari bentakan.",
    },
    latihan:
      "Tulis dialog 10 baris antara dua tokoh yang berebut satu hal tanpa menyebut hal itu secara langsung. Misalnya sama-sama ingin kursi dekat jendela, tapi yang dibicarakan cuaca.",
    kesalahan: [
      "Tokoh menjelaskan latar belakang cerita kepada orang yang sudah mengetahuinya.",
      "Semua tokoh memakai gaya bahasa yang sama persis.",
      "Dialog panjang tanpa jeda aksi, seperti naskah yang dibacakan bergantian.",
    ],
  },
  {
    slug: "dialog-aksi-dan-dialog-tag",
    judul: "Dialog Aksi dan Dialog Tag",
    tema: "Dialog",
    status: "terbit",
    ringkasan:
      "Kapan memakai kata ujar seperti “katanya”, kapan menggantinya dengan aksi tokoh, dan bagaimana tanda bacanya.",
    level: "Dasar",
    durasi: "±7 menit",
    kataKunci: ["dialog tag", "dialog aksi", "kata ujar", "tanda baca", "katanya"],
    tujuan: [
      "Membedakan dialog tag dan dialog aksi beserta fungsi masing-masing.",
      "Memakai tag secukupnya agar pembaca tidak bingung siapa yang bicara.",
      "Menulis tanda baca dialog dengan benar dan konsisten.",
    ],
    poin: [
      {
        judul: "Tag itu penanda, bukan hiasan",
        isi: "Dialog tag adalah kata ujar seperti kata, tanya, jawab, bisik. Tugasnya cuma satu: memberi tahu siapa yang bicara. Tag yang sederhana dan tidak mencolok justru paling enak dibaca.",
      },
      {
        judul: "Aksi bisa menggantikan tag",
        isi: "Kalimat aksi sebelum atau sesudah dialog ikut menandai pembicara, sekaligus menunjukkan sikap tokoh. “Rani menutup buku. ‘Kita berangkat sekarang.’” Pembaca tahu Rani yang bicara tanpa perlu kata ujar.",
      },
      {
        judul: "Jangan semua baris diberi tag",
        isi: "Kalau hanya dua tokoh bergantian bicara dan urutannya jelas, tag boleh jarang muncul. Beri tag atau aksi lagi saat pembicara berganti tidak beraturan atau ada tokoh ketiga masuk.",
      },
      {
        judul: "Tanda baca mengikuti tag",
        isi: "Bila dialog diikuti tag, akhiri dialog dengan koma di dalam tanda petik: “Aku ikut,” kata Bima. Bila diikuti aksi terpisah, akhiri dengan titik: “Aku ikut.” Bima mengambil tasnya.",
      },
    ],
    contoh: {
      judul: "Contoh singkat",
      teks: [
        "“Jangan sentuh itu,” kata Laras.",
        "Tangan Bima berhenti di udara. “Kenapa? Ini cuma kotak.”",
        "“Kotak itu punya Ayah.” Laras menariknya mendekat, memeluknya seperti bantal. “Dan Ayah tidak pernah mengizinkan siapa pun membukanya.”",
      ],
      catatan:
        "Baris pertama memakai tag, baris berikutnya memakai aksi. Pembicara tetap jelas, dan sikap Laras terbaca dari gerakannya.",
    },
    latihan:
      "Ambil dialog yang pernah kamu tulis. Lingkari semua kata ujar, lalu ganti separuhnya dengan aksi tokoh. Baca keras-keras dan tandai bagian yang jadi membingungkan.",
    kesalahan: [
      "Tag berlebihan seperti “ujarnya dengan nada penuh kemarahan yang membara” di setiap baris.",
      "Aksi dan tag dicampur dalam satu kalimat tanpa tanda baca yang jelas.",
      "Pembicara berganti tanpa penanda, sehingga pembaca harus membaca ulang.",
    ],
  },
  {
    slug: "deskripsi",
    judul: "Deskripsi",
    tema: "Deskripsi",
    status: "terbit",
    ringkasan:
      "Memilih detail yang bekerja untuk cerita: membangun suasana, menunjukkan tokoh, dan menggerakkan adegan.",
    level: "Dasar",
    durasi: "±8 menit",
    kataKunci: ["deskripsi", "detail", "suasana", "indera", "latar"],
    tujuan: [
      "Memilih detail yang punya fungsi, bukan menumpuk kata sifat.",
      "Menyelipkan deskripsi ke dalam aksi agar adegan tidak berhenti.",
      "Menunjukkan keadaan tokoh lewat benda yang ia perhatikan.",
    ],
    poin: [
      {
        judul: "Detail harus bekerja",
        isi: "Setiap detail sebaiknya melakukan salah satu tugas: membangun suasana, memberi petunjuk, atau menunjukkan sifat tokoh. Detail yang tidak melakukan apa-apa hanya memperlambat cerita.",
      },
      {
        judul: "Satu detail kuat mengalahkan lima yang biasa",
        isi: "“Sepatu yang solnya sudah lepas sebelah” lebih melekat daripada “sepatu tua, kusam, kotor, dan rusak”. Pilih detail paling khas, lalu percaya pada pembaca untuk membayangkan sisanya.",
      },
      {
        judul: "Deskripsikan sambil bergerak",
        isi: "Alih-alih menghentikan adegan untuk melukiskan pasar, biarkan tokoh menawar, menghindar dari gerobak, dan mencium bau ikan sambil berjalan. Deskripsi yang menempel pada aksi tidak terasa seperti jeda.",
      },
      {
        judul: "Yang diperhatikan tokoh adalah cermin dirinya",
        isi: "Tokoh yang lapar memperhatikan warung, tokoh yang cemas memperhatikan pintu keluar. Pilihan detail yang sama di ruangan yang sama bisa bercerita berbeda tergantung siapa yang melihat.",
      },
    ],
    contoh: {
      judul: "Contoh singkat",
      teks: [
        "Pasar sudah ramai padahal matahari baru naik setinggi atap seng. Nia menyelip di antara gerobak sayur, menahan napas melewati lapak ikan, dan berhenti hanya ketika bau gorengan dari ujung gang mengalahkan semuanya. Perutnya berbunyi. Uang di sakunya tinggal cukup untuk ongkos pulang, atau untuk dua bakwan.",
      ],
      catatan:
        "Pasar digambarkan lewat gerakan dan bau yang dialami Nia, dan detail terakhir sekaligus membuka pilihan yang harus ia ambil.",
    },
    latihan:
      "Deskripsikan kamarmu dalam lima kalimat, tapi hanya benda yang menunjukkan kebiasaanmu. Minta teman menebak kebiasaan apa yang terbaca dari deskripsi itu.",
    kesalahan: [
      "Menumpuk kata sifat tanpa benda atau gerakan yang konkret.",
      "Mendeskripsikan semua hal dengan porsi sama rata.",
      "Deskripsi panjang yang menghentikan adegan tepat saat ketegangan naik.",
    ],
  },
  {
    slug: "paragraf-dan-narasi",
    judul: "Paragraf dan Narasi",
    tema: "Fondasi",
    status: "segera",
    ringkasan:
      "Menyusun paragraf yang mengalir dan narasi yang tidak bertele-tele. Materi ini masih disiapkan dan belum terbit.",
    level: "Dasar",
    durasi: "Segera",
    kataKunci: ["paragraf", "narasi", "alur kalimat"],
  },
  {
    slug: "plot",
    judul: "Plot",
    tema: "Fondasi",
    status: "segera",
    ringkasan:
      "Membangun rangkaian peristiwa sebab-akibat dari pembuka sampai penutup. Materi ini masih disiapkan dan belum terbit.",
    level: "Menengah",
    durasi: "Segera",
    kataKunci: ["plot", "alur", "konflik", "struktur"],
  },
  {
    slug: "kbbi",
    judul: "KBBI",
    tema: "Fondasi",
    status: "segera",
    ringkasan:
      "Memakai KBBI untuk memilih kata baku dan menghindari salah kaprah yang sering muncul. Materi ini masih disiapkan dan belum terbit.",
    level: "Dasar",
    durasi: "Segera",
    kataKunci: ["kbbi", "kata baku", "ejaan", "bahasa"],
  },
];

const TEMA = ["Semua", ...Array.from(new Set(MATERI.map((m) => m.tema)))];

function SectionTitle({ children }: { children: string }) {
  return (
    <div>
      <h3 className="text-[15px] font-bold text-ink dark:text-white">{children}</h3>
      <span aria-hidden="true" className="mt-1.5 block h-[2px] w-14 rounded-full bg-ice" />
    </div>
  );
}

function Watermark() {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 overflow-hidden"
    >
      <div className="absolute inset-0 flex flex-wrap content-around justify-around gap-x-10 gap-y-16 p-6">
        {Array.from({ length: 12 }).map((_, i) => (
          <span
            key={i}
            className="-rotate-12 whitespace-nowrap text-[13px] font-bold uppercase tracking-[0.3em] text-navy/[0.055] dark:text-white/[0.05]"
          >
            AKSPEN RUSA
          </span>
        ))}
      </div>
    </div>
  );
}

function MateriDetail({
  materi,
  onBack,
}: {
  materi: Materi;
  onBack: () => void;
}) {
  return (
    <article className="aks-card relative overflow-hidden">
      <Watermark />
      <div className="aks-card-pad relative sm:p-7">
        <button type="button" onClick={onBack} className="aks-btn-ghost aks-btn-sm -ml-3">
          ← Semua materi
        </button>

        <p className="aks-kicker mt-3">
          {materi.tema} · {materi.level} · {materi.durasi}
        </p>
        <h2 className="aks-section-title mt-1.5">{materi.judul}</h2>
        <span aria-hidden="true" className="mt-2.5 block h-[2px] w-14 rounded-full bg-ice" />
        <p className="mt-3 max-w-3xl text-[15px] leading-7 text-ink/75 dark:text-white/75">
          {materi.ringkasan}
        </p>

        {materi.tujuan ? (
          <section className="mt-7">
            <SectionTitle>Setelah materi ini, kamu bisa</SectionTitle>
            <ul className="mt-3 space-y-2">
              {materi.tujuan.map((t) => (
                <li
                  key={t}
                  className="flex gap-2.5 text-[15px] leading-7 text-ink/80 dark:text-white/80"
                >
                  <span aria-hidden="true" className="mt-[11px] h-1.5 w-1.5 shrink-0 rounded-full bg-ice-deep dark:bg-ice-bright" />
                  <span>{t}</span>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        {materi.poin ? (
          <section className="mt-8">
            <SectionTitle>Poin kunci</SectionTitle>
            <div className="mt-4 grid gap-3 lg:grid-cols-2">
              {materi.poin.map((p, i) => (
                <div
                  key={p.judul}
                  className="rounded-lg border border-ink/10 bg-white/70 p-4 dark:border-white/10 dark:bg-graphite/60"
                >
                  <p className="text-[13px] font-bold text-ice-deep dark:text-ice-bright">
                    {String(i + 1).padStart(2, "0")}
                  </p>
                  <h4 className="mt-1 text-[15px] font-bold text-ink dark:text-white">
                    {p.judul}
                  </h4>
                  <p className="mt-1.5 text-sm leading-6 text-ink/75 dark:text-white/75">
                    {p.isi}
                  </p>
                </div>
              ))}
            </div>
          </section>
        ) : null}

        {materi.contoh ? (
          <section className="mt-8">
            <SectionTitle>{materi.contoh.judul}</SectionTitle>
            <blockquote className="mt-4 rounded-lg border border-ink/10 border-l-2 border-l-ice-deep/60 bg-ice-soft/40 p-4 dark:border-white/10 dark:border-l-ice-bright/60 dark:bg-white/[0.04] sm:p-5">
              {materi.contoh.teks.map((t) => (
                <p
                  key={t}
                  className="font-reader text-[17px] leading-8 text-ink/90 dark:text-white/90 [&+p]:mt-3"
                >
                  {t}
                </p>
              ))}
            </blockquote>
            <p className="mt-3 text-sm leading-6 text-ink/70 dark:text-white/70">
              {materi.contoh.catatan}
            </p>
          </section>
        ) : null}

        {materi.latihan ? (
          <section className="mt-8">
            <SectionTitle>Latihan singkat</SectionTitle>
            <p className="mt-3 max-w-3xl text-[15px] leading-7 text-ink/80 dark:text-white/80">
              {materi.latihan}
            </p>
          </section>
        ) : null}

        {materi.kesalahan ? (
          <section className="mt-8">
            <SectionTitle>Kesalahan yang sering terjadi</SectionTitle>
            <ul className="mt-3 space-y-2">
              {materi.kesalahan.map((k) => (
                <li
                  key={k}
                  className="flex gap-2.5 text-[15px] leading-7 text-ink/80 dark:text-white/80"
                >
                  <span aria-hidden="true" className="mt-[11px] h-1.5 w-1.5 shrink-0 rounded-full bg-danger/70 dark:bg-danger-bright/80" />
                  <span>{k}</span>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        <p className="mt-9 border-t border-ink/10 pt-4 text-[13px] font-semibold uppercase tracking-[0.18em] text-ink/40 dark:border-white/10 dark:text-white/40">
          Materi AKSPEN RUSA
        </p>
      </div>
    </article>
  );
}

export function AkspenMateri() {
  const [query, setQuery] = useState("");
  const [tema, setTema] = useState("Semua");
  const [selectedSlug, setSelectedSlug] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return MATERI.filter((m) => {
      if (tema !== "Semua" && m.tema !== tema) return false;
      if (!q) return true;
      const haystack = [m.judul, m.tema, m.ringkasan, ...m.kataKunci]
        .join(" ")
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [query, tema]);

  const selected = MATERI.find((m) => m.slug === selectedSlug) ?? null;
  const terbit = MATERI.filter((m) => m.status === "terbit").length;
  const segera = MATERI.length - terbit;

  return (
    <div className="w-full py-6 sm:py-10">
      <header>
        <p className="aks-kicker">AKSPEN RUSA · Materi</p>
        <h1 className="aks-section-title mt-1.5 text-[32px] sm:text-[38px]">
          Materi Menulis
        </h1>
        <span aria-hidden="true" className="mt-2.5 block h-[2px] w-14 rounded-full bg-ice" />
        <p className="mt-3 max-w-3xl text-[15px] leading-7 text-ink/70 dark:text-white/70">
          Bahan belajar kepenulisan untuk member AKSPEN RUSA. Baca materinya,
          kerjakan latihannya, lalu bawa hasilnya ke karya dan diskusi grup.
        </p>
        <div className="mt-4 flex flex-wrap gap-2">
          <span className="inline-flex min-h-[36px] items-center rounded-full border border-ink/10 bg-white/70 px-3.5 text-[13px] font-semibold text-ink/75 backdrop-blur dark:border-white/10 dark:bg-graphite-surface/70 dark:text-white/80">
            {terbit} materi terbit
          </span>
          <span className="inline-flex min-h-[36px] items-center rounded-full border border-ink/10 bg-white/70 px-3.5 text-[13px] font-semibold text-ink/75 backdrop-blur dark:border-white/10 dark:bg-graphite-surface/70 dark:text-white/80">
            {segera} materi segera
          </span>
        </div>
      </header>

      {selected ? (
        <div className="mt-7">
          <MateriDetail materi={selected} onBack={() => setSelectedSlug(null)} />
        </div>
      ) : (
        <>
          <div className="mt-7">
            <label htmlFor="cari-materi" className="aks-label">
              Cari materi
            </label>
            <input
              id="cari-materi"
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Coba: dialog, ruangan, deskripsi…"
              className="aks-input max-w-xl"
            />
          </div>

          <div
            className="mt-4 flex flex-wrap gap-2"
            role="group"
            aria-label="Filter tema materi"
          >
            {TEMA.map((t) => {
              const active = tema === t;
              return (
                <button
                  key={t}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setTema(t)}
                  className={`inline-flex min-h-[44px] items-center rounded-full border px-4 text-[13px] font-semibold backdrop-blur transition active:scale-[0.98] ${
                    active
                      ? "border-navy bg-navy text-white dark:border-ice-calm dark:bg-ice-calm"
                      : "border-ink/10 bg-white/70 text-ink/75 hover:border-ink/30 hover:text-ink dark:border-white/10 dark:bg-graphite-surface/70 dark:text-white/80 dark:hover:border-white/30 dark:hover:text-white"
                  }`}
                >
                  {t}
                </button>
              );
            })}
          </div>

          {filtered.length === 0 ? (
            <div className="aks-card aks-card-pad mt-6 text-center">
              <p className="text-[15px] font-semibold text-ink dark:text-white">
                Materi tidak ditemukan
              </p>
              <p className="mx-auto mt-1.5 max-w-md text-sm leading-6 text-ink/65 dark:text-white/65">
                Coba kata kunci lain atau kembalikan filter tema ke Semua.
              </p>
              <button
                type="button"
                className="aks-btn-secondary aks-btn-sm mt-4"
                onClick={() => {
                  setQuery("");
                  setTema("Semua");
                }}
              >
                Tampilkan semua materi
              </button>
            </div>
          ) : (
            <div className="mt-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {filtered.map((m) => {
                const hold = m.status === "segera";
                return (
                  <article key={m.slug} className="aks-card p-2">
                    <div className="flex h-full flex-col rounded-md border border-ink/10 p-4 dark:border-white/10 sm:p-5">
                      <div className="flex items-center justify-between gap-3">
                        <p className="aks-kicker">{m.tema}</p>
                        <span
                          className={`inline-flex items-center rounded-full px-2.5 py-1 text-[11px] font-bold uppercase tracking-[0.06em] ${
                            hold
                              ? "bg-warning-soft text-warning dark:bg-warning/15 dark:text-warning-bright"
                              : "bg-success-soft text-success dark:bg-success/15 dark:text-success-bright"
                          }`}
                        >
                          {hold ? "Segera" : "Terbit"}
                        </span>
                      </div>
                      <h2 className="mt-2.5 font-reader text-[22px] font-bold leading-tight text-ink dark:text-white">
                        {m.judul}
                      </h2>
                      <span aria-hidden="true" className="mt-2 block h-[2px] w-10 rounded-full bg-ice" />
                      <p className="mt-2.5 flex-1 text-sm leading-6 text-ink/70 dark:text-white/70">
                        {m.ringkasan}
                      </p>
                      <p className="mt-4 text-[13px] font-semibold text-ink/50 dark:text-white/50">
                        {m.level} · {m.durasi}
                      </p>
                      {hold ? (
                        <p className="mt-3 inline-flex min-h-[44px] items-center justify-center rounded-lg bg-ink/[0.05] px-4 text-sm font-semibold text-ink/45 dark:bg-white/[0.06] dark:text-white/45">
                          Masih disiapkan
                        </p>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setSelectedSlug(m.slug)}
                          className="aks-btn-primary mt-3 w-full"
                        >
                          Baca materi
                        </button>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </>
      )}
    </div>
  );
}
