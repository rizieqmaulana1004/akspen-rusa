# AKSPEN RUSA

Web resmi AKSPEN RUSA, rumah komunitas kepenulisan dan bahasa di bawah naungan
Novelovia. Versi awal: belajar dari materi, menulis dan membaca novel member,
mengikuti event menulis, portofolio otomatis, dan bank data admin.

Tidak ada monetisasi, koin, kontrak, payout, atau marketplace. AKSPEN adalah
komunitas belajar, bukan platform jualan.

## Menjalankan lokal

Butuh Go 1.23 atau lebih baru. Tidak ada dependensi eksternal.

```bash
go run .
```

Buka http://localhost:8080

Port dan lokasi data bisa diganti lewat environment:

```bash
PORT=3000 DATA_FILE=./data.json go run .
```

Data tersimpan di `data.json` (tidak ikut ter-commit). Hapus file itu untuk
kembali ke data contoh awal. Untuk binary:

```bash
go build -o akspen-rusa .
./akspen-rusa
```

## Akun contoh

Kata sandi semua akun contoh: `akspen123`. Ganti sebelum dipakai beneran.

| Username | Role |
| --- | --- |
| `rizieq` | Super User |
| `adminutama` | Admin Utama |
| `admin` | Admin |
| `sinta` | Member |
| `bimo` | Member |

## Isi versi awal

- Menu Beranda, Materi, Novel Member, Event, Admin. Layout mengikuti pola
  Novelovia (pill melayang, kartu berbingkai, halaman detail dan baca),
  identitas navy-putih AKSPEN RUSA, responsif HP/desktop, terang/gelap.
- Materi awal: POV Ruangan, Dialog Natural, Dialog Aksi dan Dialog Tag,
  Deskripsi. Paragraf dan Narasi, Plot, dan KBBI berstatus hold ("Segera").
  Materi bisa dicari dan difilter per tema.
- Novel member: daftar, detail (sampul, sinopsis, tag, penulis, daftar bab),
  halaman baca per bab dengan tema, font, ukuran huruf, jarak baris,
  bookmark, dan progres baca.
- Editor penulis per novel per bab, dengan hitung kata, pratinjau,
  simpan draf, dan terbitkan.
- Event lomba dan tantangan menulis: info, tenggat, cara ikut, peserta,
  ikut event, dan pengumuman pemenang.
- Admin bank data: materi, member, pengajuan akun, event, hasil lomba,
  pengumuman, dan arsip, supaya tidak tercecer di grup WhatsApp.
- Portofolio profil terbentuk otomatis dari aktivitas: novel yang ditulis,
  materi yang dibuat, event yang dipegang dan diikuti.

## Pendaftaran dan role

Pendaftaran tidak terbuka bebas. Calon member bergabung ke grup AKSPEN RUSA
dulu, lalu mengajukan akun lewat halaman Daftar. Akun hanya aktif setelah
admin menyetujui pengajuan di bank data.

Role dari tertinggi: Super User, Admin Utama, Admin, Member, Pengunjung.

- Super User: pemilik dan pengawas web, keamanan, integrasi teknis tingkat
  tertinggi (misalnya payment gateway donasi nanti), mengelola semua akun
  termasuk Admin Utama.
- Admin Utama: mengelola Admin Utama, Admin, dan pengguna.
- Admin: mengelola pengguna (Member dan Pengunjung).
- Member: menulis novel, mengikuti event, menyimpan bacaan.
- Pengunjung: melihat halaman publik.

Izin ini ditegakkan di server, bukan cuma disembunyikan di tampilan.

## Perlindungan copas

Semua halaman kecuali admin: teks tidak bisa diblok/disalin, klik kanan
dimatikan, gambar tidak bisa di-drag, dan materi diberi tanda air
AKSPEN RUSA. Halaman admin dikecualikan agar admin bisa menyalin materi
untuk dibagikan ke WhatsApp dan mengelola bank data.

Jujur saja: perlindungan ini mempersulit pengambilan oleh orang awam, bukan
membuatnya mustahil. Lapis yang lebih kuat adalah akun member yang tercatat
dan persetujuan admin sebelum seseorang bisa masuk.

## Struktur

- `main.go` backend Go (API JSON, sesi cookie, penyimpanan file JSON)
- `web/` frontend (HTML, CSS, JavaScript tanpa framework), ter-embed ke binary
- `main_test.go` test izin role, pendaftaran, dan smoke halaman/API

## Test

```bash
go vet ./...
go test ./...
```
