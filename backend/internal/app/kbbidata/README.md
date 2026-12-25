# Dataset KBBI lokal AKSPEN RUSA

`kbbi.json.gz` (~2,6 MB) adalah dataset kamus lokal yang di-embed
ke binary server (`backend/internal/app/kbbi.go`). Cek KBBI tidak
memanggil API luar sama sekali.

Sumber: dataset GitHub
[dyazincahya/KBBI-SQL-database](https://github.com/dyazincahya/KBBI-SQL-database)
commit `21c3e06cf26b04a4743464ef73fe3db5727d5252`
(edisi-IV + baku-nonbaku + sinonim + antonim), dipadatkan:
lemma unik, suku kata, kelas kata, maks 4 makna ringkas,
sinonim/antonim, dan peta kata tidak baku -> baku, ditambah
koreksi kata depan EYD (dimana -> di mana, dst).

Data kamus © Badan Pengembangan dan Pembinaan Bahasa,
Kementerian Pendidikan, Kebudayaan, Riset, dan Teknologi.
Dipakai nonkomersial untuk komunitas belajar AKSPEN RUSA;
atribusi ditampilkan di UI Tools Belajar.
