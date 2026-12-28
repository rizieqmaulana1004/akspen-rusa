"use client";

// Panel admin Tentang Kami (000132): edit seluruh isi empat
// halaman /tentang/home (hero, slogan, intro, makna logo
// ringkas, section bebas, CTA), /tentang/visi-misi (Visi +
// Misi), /tentang/admin (daftar para admin: nama/foto/jabatan/
// perkenalan/urutan/tampil), /tentang/explore (tautan media
// sosial + web: label/handle/url/ikon/urutan/tampil) + unggah
// gambar, tanpa coding. Satu panel, urutan kotak mengikuti
// navigasi pill halaman publik. Simpan = PUT config penuh;
// izin bidang Beranda (hero_manage) dicek backend. Popup
// konfirmasi hapus solid (bukan transparan).

import { useCallback, useEffect, useState, type ReactNode } from "react";
import Link from "@/components/LocaleLink";
import { ApiError } from "@/lib/api";
import { akspenImageUrl } from "@/lib/akspen";
import {
  AKSPEN_ABOUT_EXPLORE_ICONS,
  adminGetAkspenAbout,
  adminPutAkspenAbout,
  adminUploadAkspenAboutImage,
  AKSPEN_ABOUT_ANIMATIONS,
  type AkspenAboutAnimation,
  type AkspenAboutConfig,
  type AkspenAboutExploreIcon,
} from "@/lib/akspenAbout";

const ANIMASI_LABEL: Record<AkspenAboutAnimation, string> = {
  sakura: "Sakura",
  hujan: "Hujan",
  salju: "Salju",
  bintang: "Bintang",
  "kembang-api": "Kembang Api",
  mati: "Mati",
};

const IKON_EXPLORE_LABEL: Record<AkspenAboutExploreIcon, string> = {
  instagram: "Instagram",
  whatsapp: "WhatsApp",
  youtube: "YouTube",
  tiktok: "TikTok",
  facebook: "Facebook",
  x: "X",
  telegram: "Telegram",
  discord: "Discord",
  website: "Website",
  email: "Email",
  link: "Tautan Lainnya",
};
import { imageStorageErrorMessage } from "@/lib/chapterImage";

const btn =
  "inline-flex min-h-[44px] items-center justify-center rounded-full px-3.5 text-[13px] font-bold ring-1 ring-inset transition-colors disabled:opacity-50";
const btnUtama = `${btn} bg-ice-calm text-white ring-ice-calm hover:bg-ice-calmHover`;
const btnNetral = `${btn} bg-white/70 text-ink/70 ring-ink/10 hover:text-ink dark:bg-white/[0.08] dark:text-white/70 dark:ring-white/15 dark:hover:text-white`;
const btnBahaya = `${btn} bg-danger-soft text-danger ring-danger/25 hover:bg-danger hover:text-white dark:bg-danger/15 dark:text-danger-bright dark:ring-danger/30`;

function pesanError(err: unknown, cadangan: string): string {
  const storage = imageStorageErrorMessage(err);
  if (storage) return storage;
  if (err instanceof ApiError && err.message && err.message !== err.code)
    return err.message;
  if (err instanceof TypeError)
    return "Tidak dapat terhubung ke server. Periksa koneksimu lalu coba lagi.";
  return cadangan;
}

function Kotak({
  judul,
  keterangan,
  children,
}: {
  judul: string;
  keterangan?: string;
  children: ReactNode;
}) {
  return (
    <section className="aks-card aks-card-pad">
      <h2 className="font-display text-lg font-bold">{judul}</h2>
      {keterangan ? (
        <p className="mt-1 text-[13px] leading-5 text-ink/55 dark:text-white/55">
          {keterangan}
        </p>
      ) : null}
      <div className="mt-4 grid gap-3">{children}</div>
    </section>
  );
}

function TampilToggle({
  checked,
  onChange,
  label = "Tampil di halaman publik",
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label?: string;
}) {
  return (
    <label className="flex min-h-[44px] cursor-pointer items-center gap-2 text-sm font-semibold">
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="h-4 w-4 accent-[#123a8f]"
      />
      {label}
    </label>
  );
}

export function AdminTentangKami() {
  const [config, setConfig] = useState<AkspenAboutConfig | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState("");
  const [hapusTarget, setHapusTarget] = useState<{
    jenis: "misi" | "logo" | "section" | "admin" | "link";
    index: number;
    label: string;
  } | null>(null);

  const muat = useCallback(async () => {
    try {
      setConfig(await adminGetAkspenAbout());
      setError("");
    } catch (err) {
      setError(pesanError(err, "Isi Tentang Kami gagal dimuat."));
    }
  }, []);

  useEffect(() => {
    void muat();
  }, [muat]);

  const ubah = (patch: Partial<AkspenAboutConfig>) =>
    setConfig((c) => (c ? { ...c, ...patch } : c));

  async function simpan() {
    if (!config) return;
    setBusy("simpan");
    setError("");
    setNotice("");
    try {
      setConfig(await adminPutAkspenAbout(config));
      setNotice("Tentang Kami tersimpan dan langsung tampil di halaman publik.");
    } catch (err) {
      setError(pesanError(err, "Tentang Kami gagal disimpan."));
    } finally {
      setBusy("");
    }
  }

  async function unggah(
    file: File,
    terapkan: (url: string) => void,
    id: string,
  ) {
    setBusy(id);
    setError("");
    setNotice("");
    try {
      const url = await adminUploadAkspenAboutImage(file);
      terapkan(url);
      setNotice("Gambar terunggah. Klik Simpan Semua untuk menampilkannya.");
    } catch (err) {
      setError(pesanError(err, "Gambar gagal diunggah."));
    } finally {
      setBusy("");
    }
  }

  function gambarField({
    label,
    url,
    alt,
    onUrl,
    onAlt,
    id,
    bantuan,
    previewClass = "aspect-[16/7] w-full",
  }: {
    label: string;
    url: string;
    alt: string;
    onUrl: (v: string) => void;
    onAlt: (v: string) => void;
    id: string;
    bantuan: string;
    previewClass?: string;
  }) {
    return (
      <div className="rounded-2xl border border-ink/10 p-3 dark:border-white/10">
        <span className="aks-label">{label}</span>
        {url ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={akspenImageUrl(url)}
            alt={alt || label}
            className={`mt-2 rounded-2xl object-cover ${previewClass}`}
          />
        ) : (
          <p className="mt-2 text-[13px] leading-5 text-ink/55 dark:text-white/55">
            {bantuan}
          </p>
        )}
        <div className="mt-3 flex flex-wrap gap-2">
          <label className={`${btnUtama} cursor-pointer`}>
            {busy === id ? "Mengunggah…" : url ? "Ganti Gambar" : "Upload Gambar"}
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp"
              className="hidden"
              disabled={busy === id}
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (file) void unggah(file, onUrl, id);
              }}
            />
          </label>
          {url ? (
            <button
              type="button"
              className={btnNetral}
              onClick={() => onUrl("")}
            >
              Hapus Gambar
            </button>
          ) : null}
        </div>
        <label className="mt-3 block">
          <span className="aks-label">Teks alternatif gambar</span>
          <input
            className="aks-input"
            value={alt}
            maxLength={200}
            placeholder="Deskripsi singkat gambar untuk pembaca layar"
            onChange={(e) => onAlt(e.target.value)}
          />
        </label>
      </div>
    );
  }

  if (!config) {
    return (
      <div className="aks-card aks-card-pad">
        <p className="text-sm text-ink/60 dark:text-white/60">
          {error || "Memuat isi Tentang Kami…"}
        </p>
        {error ? (
          <button type="button" className={`${btnNetral} mt-3`} onClick={() => void muat()}>
            Coba Lagi
          </button>
        ) : null}
      </div>
    );
  }

  const pindah = <T,>(arr: T[], index: number, arah: -1 | 1): T[] => {
    const next = [...arr];
    const target = index + arah;
    if (target < 0 || target >= next.length) return arr;
    [next[index], next[target]] = [next[target], next[index]];
    return next;
  };

  return (
    <div className="grid gap-5">
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-sm leading-6 text-ink/65 dark:text-white/65">
            Semua isi halaman Tentang diatur dari sini, urutannya
            mengikuti navigasi halaman publik. Perubahan tampil
            setelah disimpan.
          </p>
          <div className="mt-2.5 flex flex-wrap gap-1.5">
            {[
              { href: "/tentang/home", label: "Home" },
              { href: "/tentang/visi-misi", label: "Visi & Misi" },
              { href: "/tentang/admin", label: "Admin" },
              { href: "/tentang/explore", label: "Explore" },
            ].map((item) => (
              <Link
                key={item.href}
                href={item.href}
                className="inline-flex min-h-[36px] items-center rounded-full bg-ice/10 px-3.5 text-[13px] font-bold text-ice-deep ring-1 ring-ice/20 transition-colors hover:bg-ice/15 dark:text-ice-bright"
              >
                {item.label}
              </Link>
            ))}
          </div>
        </div>
        <button
          type="button"
          className={btnUtama}
          disabled={busy === "simpan"}
          onClick={() => void simpan()}
        >
          {busy === "simpan" ? "Menyimpan…" : "Simpan Semua"}
        </button>
      </div>
      {error ? (
        <p role="alert" className="rounded-2xl bg-danger-soft px-4 py-3 text-sm font-semibold text-danger dark:bg-danger/15 dark:text-danger-bright">
          {error}
        </p>
      ) : null}
      {notice ? (
        <p role="status" className="rounded-2xl bg-ice/10 px-4 py-3 text-sm font-semibold text-ice-deep ring-1 ring-ice/20 dark:text-ice-bright">
          {notice}
        </p>
      ) : null}

      <Kotak judul="Background & Animasi Halaman Tentang" keterangan="Animasi latar full layar di semua halaman /tentang (Home, Visi & Misi, Admin, Explore). Sakura adalah bawaan. Tampil setelah disimpan.">
        <div className="flex flex-wrap gap-2" role="group" aria-label="Pilih animasi halaman Tentang">
          {AKSPEN_ABOUT_ANIMATIONS.map((value) => (
            <button
              key={value}
              type="button"
              aria-pressed={config.animation === value}
              className={`${btn} ${config.animation === value ? "bg-ice-calm text-white ring-ice-calm" : "bg-white/70 text-ink/70 ring-ink/10 hover:text-ink dark:bg-white/[0.08] dark:text-white/70 dark:ring-white/15 dark:hover:text-white"}`}
              onClick={() => ubah({ animation: value })}
            >
              {ANIMASI_LABEL[value]}
            </button>
          ))}
        </div>
        {gambarField({
          label: "Gambar Background Halaman Tentang",
          url: config.background_image_url,
          alt: "",
          onUrl: (v) => ubah({ background_image_url: v }),
          onAlt: () => {},
          id: "background-image",
          bantuan: "Kosong memakai gambar bawaan AKSPEN. Upload otomatis jadi WebP, tampil full layar di semua halaman Tentang dengan lapisan navy. Ukuran disarankan 1920x1080, karakter di kanan. Hapus Gambar = kembali ke bawaan.",
        })}
      </Kotak>

      <Kotak judul="Home · Kepala Halaman" keterangan="Bagian navy paling atas /tentang/home: label kecil, judul besar, subjudul, slogan, dan gambar/emblem.">
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block">
            <span className="aks-label">Label kecil</span>
            <input className="aks-input" value={config.hero_kicker} maxLength={80}
              onChange={(e) => ubah({ hero_kicker: e.target.value })} />
          </label>
          <label className="block">
            <span className="aks-label">Judul besar</span>
            <input className="aks-input" value={config.hero_title} maxLength={120}
              onChange={(e) => ubah({ hero_title: e.target.value })} />
          </label>
        </div>
        <label className="block">
          <span className="aks-label">Subjudul</span>
          <input className="aks-input" value={config.hero_subtitle} maxLength={200}
            onChange={(e) => ubah({ hero_subtitle: e.target.value })} />
        </label>
        {gambarField({
          label: "Gambar kepala halaman",
          url: config.hero_image_url,
          alt: config.hero_image_alt,
          onUrl: (v) => ubah({ hero_image_url: v }),
          onAlt: (v) => ubah({ hero_image_alt: v }),
          id: "hero-image",
          bantuan: "Kosong memakai emblem AKSPEN RUSA. Gambar lebar tampil di kanan judul.",
        })}
        <TampilToggle
          checked={config.slogan_visible}
          onChange={(v) => ubah({ slogan_visible: v })}
          label="Slogan tampil"
        />
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block">
            <span className="aks-label">Slogan baris pertama</span>
            <input className="aks-input" value={config.slogan_line1} maxLength={160}
              onChange={(e) => ubah({ slogan_line1: e.target.value })} />
          </label>
          <label className="block">
            <span className="aks-label">Slogan baris kedua</span>
            <input className="aks-input" value={config.slogan_line2} maxLength={200}
              onChange={(e) => ubah({ slogan_line2: e.target.value })} />
          </label>
        </div>
      </Kotak>

      <Kotak judul="Home · Pengantar" keterangan="Paragraf pembuka di bawah kepala halaman Home. Baris kosong = paragraf baru, baris diawali - = butir daftar.">
        <label className="block">
          <span className="aks-label">Judul pengantar</span>
          <input className="aks-input" value={config.intro_title} maxLength={120}
            onChange={(e) => ubah({ intro_title: e.target.value })} />
        </label>
        <label className="block">
          <span className="aks-label">Isi pengantar</span>
          <textarea className="aks-input" rows={4} value={config.intro_body}
            onChange={(e) => ubah({ intro_body: e.target.value })} />
        </label>
      </Kotak>

      <Kotak judul="Home · Makna Logo Ringkas" keterangan="Daftar ringkas makna logo di Home. Kosongkan gambar untuk memakai emblem AKSPEN RUSA.">
        <TampilToggle checked={config.logo_visible}
          onChange={(v) => ubah({ logo_visible: v })} />
        <label className="block">
          <span className="aks-label">Judul makna logo</span>
          <input className="aks-input" value={config.logo_title} maxLength={80}
            onChange={(e) => ubah({ logo_title: e.target.value })} />
        </label>
        {gambarField({
          label: "Gambar logo",
          url: config.logo_image_url,
          alt: config.logo_image_alt,
          onUrl: (v) => ubah({ logo_image_url: v }),
          onAlt: (v) => ubah({ logo_image_alt: v }),
          id: "logo-image",
          bantuan: "Kosong memakai emblem AKSPEN RUSA.",
        })}
        {config.logo_items.map((item, i) => (
          <div key={i} className="grid gap-2 rounded-2xl border border-ink/10 p-3 dark:border-white/10">
            <div className="grid gap-2 sm:grid-cols-2">
              <label className="block">
                <span className="aks-label">Judul poin {i + 1}</span>
                <input className="aks-input" value={item.title} maxLength={80}
                  onChange={(e) => {
                    const items = [...config.logo_items];
                    items[i] = { ...item, title: e.target.value };
                    ubah({ logo_items: items });
                  }} />
              </label>
              <TampilToggle checked={item.visible} label="Poin ini tampil"
                onChange={(v) => {
                  const items = [...config.logo_items];
                  items[i] = { ...item, visible: v };
                  ubah({ logo_items: items });
                }} />
            </div>
            <label className="block">
              <span className="aks-label">Penjelasan</span>
              <textarea className="aks-input" rows={2} value={item.text}
                onChange={(e) => {
                  const items = [...config.logo_items];
                  items[i] = { ...item, text: e.target.value };
                  ubah({ logo_items: items });
                }} />
            </label>
            <div className="flex flex-wrap gap-2">
              <button type="button" className={btnNetral} disabled={i === 0}
                onClick={() => ubah({ logo_items: pindah(config.logo_items, i, -1) })}>
                Naik
              </button>
              <button type="button" className={btnNetral}
                disabled={i === config.logo_items.length - 1}
                onClick={() => ubah({ logo_items: pindah(config.logo_items, i, 1) })}>
                Turun
              </button>
              <button type="button" className={btnBahaya}
                onClick={() => setHapusTarget({ jenis: "logo", index: i, label: item.title || `Poin ${i + 1}` })}>
                Hapus
              </button>
            </div>
          </div>
        ))}
        <button type="button" className={`${btnNetral} justify-self-start`}
          disabled={config.logo_items.length >= 16}
          onClick={() => ubah({
            logo_items: [...config.logo_items, { title: "", text: "", visible: true }],
          })}>
          Tambah Poin Logo
        </button>
      </Kotak>

      <Kotak judul="Home · Section Tambahan" keterangan="Section bebas di Home di bawah Makna Logo, misalnya kegiatan atau galeri. Baris kosong = paragraf baru, baris diawali - = butir daftar.">
        {config.sections.map((section, i) => (
          <div key={i} className="grid gap-2 rounded-2xl border border-ink/10 p-3 dark:border-white/10">
            <div className="grid gap-2 sm:grid-cols-2">
              <label className="block">
                <span className="aks-label">Judul section</span>
                <input className="aks-input" value={section.title} maxLength={120}
                  onChange={(e) => {
                    const sections = [...config.sections];
                    sections[i] = { ...section, title: e.target.value };
                    ubah({ sections });
                  }} />
              </label>
              <TampilToggle checked={section.visible} label="Section ini tampil"
                onChange={(v) => {
                  const sections = [...config.sections];
                  sections[i] = { ...section, visible: v };
                  ubah({ sections });
                }} />
            </div>
            <label className="block">
              <span className="aks-label">Isi section</span>
              <textarea className="aks-input" rows={4} value={section.body}
                onChange={(e) => {
                  const sections = [...config.sections];
                  sections[i] = { ...section, body: e.target.value };
                  ubah({ sections });
                }} />
            </label>
            {gambarField({
              label: "Gambar section",
              url: section.image_url,
              alt: section.image_alt,
              onUrl: (v) => {
                const sections = [...config.sections];
                sections[i] = { ...section, image_url: v };
                ubah({ sections });
              },
              onAlt: (v) => {
                const sections = [...config.sections];
                sections[i] = { ...section, image_alt: v };
                ubah({ sections });
              },
              id: `section-image-${i}`,
              bantuan: "Kosong = section teks saja, tanpa gambar.",
            })}
            <div className="flex flex-wrap gap-2">
              <button type="button" className={btnNetral} disabled={i === 0}
                onClick={() => ubah({
                  sections: pindah(config.sections, i, -1).map((s, idx) => ({ ...s, sort_order: (idx + 1) * 10 })),
                })}>
                Naik
              </button>
              <button type="button" className={btnNetral}
                disabled={i === config.sections.length - 1}
                onClick={() => ubah({
                  sections: pindah(config.sections, i, 1).map((s, idx) => ({ ...s, sort_order: (idx + 1) * 10 })),
                })}>
                Turun
              </button>
              <button type="button" className={btnBahaya}
                onClick={() => setHapusTarget({ jenis: "section", index: i, label: section.title || `Section ${i + 1}` })}>
                Hapus
              </button>
            </div>
          </div>
        ))}
        <button type="button" className={`${btnNetral} justify-self-start`}
          disabled={config.sections.length >= 16}
          onClick={() => ubah({
            sections: [...config.sections, {
              id: "", title: "", body: "", image_url: "", image_alt: "",
              visible: true, sort_order: (config.sections.length + 1) * 10,
            }],
          })}>
          Tambah Section
        </button>
      </Kotak>

      <Kotak judul="Home · Penutup & Instagram" keterangan="Kartu navy penutup Home dengan tombol tautan, misalnya Instagram @akspen.rusa.">
        <TampilToggle checked={config.cta_visible}
          onChange={(v) => ubah({ cta_visible: v })} />
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block">
            <span className="aks-label">Judul penutup</span>
            <input className="aks-input" value={config.cta_title} maxLength={120}
              onChange={(e) => ubah({ cta_title: e.target.value })} />
          </label>
          <label className="block">
            <span className="aks-label">Teks tombol</span>
            <input className="aks-input" value={config.cta_button_label} maxLength={60}
              onChange={(e) => ubah({ cta_button_label: e.target.value })} />
          </label>
        </div>
        <label className="block">
          <span className="aks-label">Teks penutup</span>
          <textarea className="aks-input" rows={2} value={config.cta_text}
            onChange={(e) => ubah({ cta_text: e.target.value })} />
        </label>
        <label className="block">
          <span className="aks-label">Link tombol</span>
          <input className="aks-input" value={config.cta_button_link}
            placeholder="https://www.instagram.com/akspen.rusa/"
            onChange={(e) => ubah({ cta_button_link: e.target.value })} />
        </label>
      </Kotak>

      <Kotak judul="Visi & Misi · Kepala + Visi" keterangan="Judul dan pengantar kepala halaman /tentang/visi-misi, lalu isi Visi. Pengantar kosong memakai subjudul Home.">
        <label className="block">
          <span className="aks-label">Judul halaman Visi & Misi</span>
          <input className="aks-input" value={config.visi_misi_title} maxLength={80}
            onChange={(e) => ubah({ visi_misi_title: e.target.value })} />
        </label>
        <label className="block">
          <span className="aks-label">Pengantar halaman Visi & Misi</span>
          <textarea className="aks-input" rows={2} value={config.visi_misi_intro}
            placeholder="Kosong memakai subjudul Home"
            onChange={(e) => ubah({ visi_misi_intro: e.target.value })} />
        </label>
        <TampilToggle checked={config.visi_visible}
          onChange={(v) => ubah({ visi_visible: v })} />
        <label className="block">
          <span className="aks-label">Judul visi</span>
          <input className="aks-input" value={config.visi_title} maxLength={80}
            onChange={(e) => ubah({ visi_title: e.target.value })} />
        </label>
        <label className="block">
          <span className="aks-label">Isi visi</span>
          <textarea className="aks-input" rows={5} value={config.visi_body}
            onChange={(e) => ubah({ visi_body: e.target.value })} />
        </label>
      </Kotak>

      <Kotak judul="Visi & Misi · Misi" keterangan="Butir misi berlabel (A, B, C, dan seterusnya). Bisa ditambah, dihapus, dan diurutkan.">
        <TampilToggle checked={config.misi_visible}
          onChange={(v) => ubah({ misi_visible: v })} />
        <label className="block">
          <span className="aks-label">Judul misi</span>
          <input className="aks-input" value={config.misi_title} maxLength={80}
            onChange={(e) => ubah({ misi_title: e.target.value })} />
        </label>
        {config.misi_items.map((item, i) => (
          <div key={i} className="grid gap-2 rounded-2xl border border-ink/10 p-3 dark:border-white/10 sm:grid-cols-[72px_1fr]">
            <label className="block">
              <span className="aks-label">Label</span>
              <input className="aks-input text-center" value={item.label} maxLength={8}
                onChange={(e) => {
                  const items = [...config.misi_items];
                  items[i] = { ...item, label: e.target.value };
                  ubah({ misi_items: items });
                }} />
            </label>
            <label className="block">
              <span className="aks-label">Isi misi {item.label || i + 1}</span>
              <textarea className="aks-input" rows={3} value={item.text}
                onChange={(e) => {
                  const items = [...config.misi_items];
                  items[i] = { ...item, text: e.target.value };
                  ubah({ misi_items: items });
                }} />
            </label>
            <div className="flex flex-wrap gap-2 sm:col-span-2">
              <button type="button" className={btnNetral} disabled={i === 0}
                onClick={() => ubah({ misi_items: pindah(config.misi_items, i, -1) })}>
                Naik
              </button>
              <button type="button" className={btnNetral}
                disabled={i === config.misi_items.length - 1}
                onClick={() => ubah({ misi_items: pindah(config.misi_items, i, 1) })}>
                Turun
              </button>
              <button type="button" className={btnBahaya}
                onClick={() => setHapusTarget({ jenis: "misi", index: i, label: `Misi ${item.label || i + 1}` })}>
                Hapus
              </button>
            </div>
          </div>
        ))}
        <button type="button" className={`${btnNetral} justify-self-start`}
          disabled={config.misi_items.length >= 12}
          onClick={() => ubah({
            misi_items: [...config.misi_items, {
              label: String.fromCharCode(65 + config.misi_items.length),
              text: "",
            }],
          })}>
          Tambah Butir Misi
        </button>
      </Kotak>

      <Kotak judul="Admin · Para Admin" keterangan="Daftar admin di /tentang/admin: nama, foto, jabatan, dan perkenalan (tampil ringkas di kartu, lengkap di popup saat kartu diklik). Kosong = halaman publik menampilkan pesan kosong di bawah ini.">
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block">
            <span className="aks-label">Judul halaman Admin</span>
            <input className="aks-input" value={config.admin_title} maxLength={80}
              onChange={(e) => ubah({ admin_title: e.target.value })} />
          </label>
          <label className="block">
            <span className="aks-label">Judul pesan kosong</span>
            <input className="aks-input" value={config.admin_empty_title} maxLength={120}
              onChange={(e) => ubah({ admin_empty_title: e.target.value })} />
          </label>
        </div>
        <label className="block">
          <span className="aks-label">Pengantar halaman Admin</span>
          <textarea className="aks-input" rows={2} value={config.admin_intro}
            onChange={(e) => ubah({ admin_intro: e.target.value })} />
        </label>
        <label className="block">
          <span className="aks-label">Teks pesan kosong</span>
          <textarea className="aks-input" rows={2} value={config.admin_empty_text}
            onChange={(e) => ubah({ admin_empty_text: e.target.value })} />
        </label>
        {config.admins.length === 0 ? (
          <p className="rounded-2xl bg-ice/10 px-4 py-3 text-sm leading-6 text-ice-deep ring-1 ring-ice/20 dark:text-ice-bright">
            Belum ada admin. Halaman publik menampilkan pesan
            kosong sampai admin ditambahkan di sini.
          </p>
        ) : null}
        {config.admins.map((admin, i) => (
          <div key={i} className="grid gap-2 rounded-2xl border border-ink/10 p-3 dark:border-white/10">
            <div className="grid gap-2 sm:grid-cols-2">
              <label className="block">
                <span className="aks-label">Nama admin {i + 1}</span>
                <input className="aks-input" value={admin.name} maxLength={80}
                  placeholder="Nama admin"
                  onChange={(e) => {
                    const admins = [...config.admins];
                    admins[i] = { ...admin, name: e.target.value };
                    ubah({ admins });
                  }} />
              </label>
              <label className="block">
                <span className="aks-label">Jabatan</span>
                <input className="aks-input" value={admin.role} maxLength={80}
                  placeholder="Jabatan"
                  onChange={(e) => {
                    const admins = [...config.admins];
                    admins[i] = { ...admin, role: e.target.value };
                    ubah({ admins });
                  }} />
              </label>
            </div>
            <TampilToggle checked={admin.visible} label="Admin ini tampil"
              onChange={(v) => {
                const admins = [...config.admins];
                admins[i] = { ...admin, visible: v };
                ubah({ admins });
              }} />
            {gambarField({
              label: "Foto admin",
              url: admin.photo_url,
              alt: admin.photo_alt,
              onUrl: (v) => {
                const admins = [...config.admins];
                admins[i] = { ...admin, photo_url: v };
                ubah({ admins });
              },
              onAlt: (v) => {
                const admins = [...config.admins];
                admins[i] = { ...admin, photo_alt: v };
                ubah({ admins });
              },
              id: `admin-photo-${i}`,
              bantuan: "Kosong memakai inisial nama di kartu navy.",
              previewClass: "aspect-[4/3] w-full max-w-[240px]",
            })}
            <label className="block">
              <span className="aks-label">Perkenalan</span>
              <textarea className="aks-input" rows={4} value={admin.intro}
                placeholder="Perkenalan singkat admin ini. Baris kosong = paragraf baru, baris diawali - = butir daftar."
                onChange={(e) => {
                  const admins = [...config.admins];
                  admins[i] = { ...admin, intro: e.target.value };
                  ubah({ admins });
                }} />
            </label>
            <div className="flex flex-wrap gap-2">
              <button type="button" className={btnNetral} disabled={i === 0}
                onClick={() => ubah({
                  admins: pindah(config.admins, i, -1).map((a, idx) => ({ ...a, sort_order: (idx + 1) * 10 })),
                })}>
                Naik
              </button>
              <button type="button" className={btnNetral}
                disabled={i === config.admins.length - 1}
                onClick={() => ubah({
                  admins: pindah(config.admins, i, 1).map((a, idx) => ({ ...a, sort_order: (idx + 1) * 10 })),
                })}>
                Turun
              </button>
              <button type="button" className={btnBahaya}
                onClick={() => setHapusTarget({ jenis: "admin", index: i, label: admin.name || `Admin ${i + 1}` })}>
                Hapus
              </button>
            </div>
          </div>
        ))}
        <button type="button" className={`${btnNetral} justify-self-start`}
          disabled={config.admins.length >= 32}
          onClick={() => ubah({
            admins: [...config.admins, {
              name: "", photo_url: "", photo_alt: "", role: "",
              intro: "", visible: true,
              sort_order: (config.admins.length + 1) * 10,
            }],
          })}>
          Tambah Admin
        </button>
      </Kotak>

      <Kotak judul="Explore · Tautan" keterangan="Tautan media sosial dan web lainnya di /tentang/explore. URL https, path internal (/...), atau mailto:. Awal hanya Instagram @akspen.rusa, sisanya ditambah di sini.">
        <label className="block">
          <span className="aks-label">Judul halaman Explore</span>
          <input className="aks-input" value={config.explore_title} maxLength={80}
            onChange={(e) => ubah({ explore_title: e.target.value })} />
        </label>
        <label className="block">
          <span className="aks-label">Pengantar halaman Explore</span>
          <textarea className="aks-input" rows={2} value={config.explore_intro}
            onChange={(e) => ubah({ explore_intro: e.target.value })} />
        </label>
        {config.explore_links.map((link, i) => (
          <div key={i} className="grid gap-2 rounded-2xl border border-ink/10 p-3 dark:border-white/10">
            <div className="grid gap-2 sm:grid-cols-2">
              <label className="block">
                <span className="aks-label">Label tautan {i + 1}</span>
                <input className="aks-input" value={link.label} maxLength={60}
                  placeholder="Instagram"
                  onChange={(e) => {
                    const links = [...config.explore_links];
                    links[i] = { ...link, label: e.target.value };
                    ubah({ explore_links: links });
                  }} />
              </label>
              <label className="block">
                <span className="aks-label">Ikon</span>
                <select className="aks-input" value={link.icon}
                  onChange={(e) => {
                    const links = [...config.explore_links];
                    links[i] = {
                      ...link,
                      icon: e.target.value as AkspenAboutExploreIcon,
                    };
                    ubah({ explore_links: links });
                  }}>
                  {AKSPEN_ABOUT_EXPLORE_ICONS.map((icon) => (
                    <option key={icon} value={icon}>
                      {IKON_EXPLORE_LABEL[icon]}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              <label className="block">
                <span className="aks-label">Nama akun / keterangan</span>
                <input className="aks-input" value={link.handle} maxLength={80}
                  placeholder="@akspen.rusa"
                  onChange={(e) => {
                    const links = [...config.explore_links];
                    links[i] = { ...link, handle: e.target.value };
                    ubah({ explore_links: links });
                  }} />
              </label>
              <TampilToggle checked={link.visible} label="Tautan ini tampil"
                onChange={(v) => {
                  const links = [...config.explore_links];
                  links[i] = { ...link, visible: v };
                  ubah({ explore_links: links });
                }} />
            </div>
            <label className="block">
              <span className="aks-label">URL tautan</span>
              <input className="aks-input" value={link.url}
                placeholder="https://www.instagram.com/akspen.rusa/"
                onChange={(e) => {
                  const links = [...config.explore_links];
                  links[i] = { ...link, url: e.target.value };
                  ubah({ explore_links: links });
                }} />
            </label>
            <div className="flex flex-wrap gap-2">
              <button type="button" className={btnNetral} disabled={i === 0}
                onClick={() => ubah({
                  explore_links: pindah(config.explore_links, i, -1).map((l, idx) => ({ ...l, sort_order: (idx + 1) * 10 })),
                })}>
                Naik
              </button>
              <button type="button" className={btnNetral}
                disabled={i === config.explore_links.length - 1}
                onClick={() => ubah({
                  explore_links: pindah(config.explore_links, i, 1).map((l, idx) => ({ ...l, sort_order: (idx + 1) * 10 })),
                })}>
                Turun
              </button>
              <button type="button" className={btnBahaya}
                onClick={() => setHapusTarget({ jenis: "link", index: i, label: link.label || `Tautan ${i + 1}` })}>
                Hapus
              </button>
            </div>
          </div>
        ))}
        <button type="button" className={`${btnNetral} justify-self-start`}
          disabled={config.explore_links.length >= 24}
          onClick={() => ubah({
            explore_links: [...config.explore_links, {
              label: "", handle: "", url: "", icon: "link",
              visible: true,
              sort_order: (config.explore_links.length + 1) * 10,
            }],
          })}>
          Tambah Tautan
        </button>
      </Kotak>

      <div className="flex flex-wrap items-center gap-3">
        <button type="button" className={btnUtama} disabled={busy === "simpan"}
          onClick={() => void simpan()}>
          {busy === "simpan" ? "Menyimpan…" : "Simpan Semua"}
        </button>
        <Link href="/tentang/home" className={btnNetral}>
          Lihat Halaman Publik
        </Link>
      </div>

      {hapusTarget ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Konfirmasi hapus"
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-4 sm:items-center"
          onClick={() => setHapusTarget(null)}
        >
          <div
            className="w-full max-w-sm rounded-[24px] bg-white p-5 shadow-2xl dark:bg-[#141a2e]"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="font-display text-lg font-bold">Hapus {hapusTarget.label}?</h3>
            <p className="mt-2 text-sm leading-6 text-ink/65 dark:text-white/65">
              Butir ini hilang dari editor. Halaman publik baru berubah
              setelah kamu klik Simpan Semua.
            </p>
            <div className="mt-5 flex gap-2">
              <button type="button" className={`${btnNetral} flex-1`}
                onClick={() => setHapusTarget(null)}>
                Batal
              </button>
              <button type="button" className={`${btnBahaya} flex-1`}
                onClick={() => {
                  if (hapusTarget.jenis === "misi") {
                    ubah({ misi_items: config.misi_items.filter((_, i) => i !== hapusTarget.index) });
                  } else if (hapusTarget.jenis === "logo") {
                    ubah({ logo_items: config.logo_items.filter((_, i) => i !== hapusTarget.index) });
                  } else if (hapusTarget.jenis === "admin") {
                    ubah({ admins: config.admins.filter((_, i) => i !== hapusTarget.index).map((a, idx) => ({ ...a, sort_order: (idx + 1) * 10 })) });
                  } else if (hapusTarget.jenis === "link") {
                    ubah({ explore_links: config.explore_links.filter((_, i) => i !== hapusTarget.index).map((l, idx) => ({ ...l, sort_order: (idx + 1) * 10 })) });
                  } else {
                    ubah({ sections: config.sections.filter((_, i) => i !== hapusTarget.index) });
                  }
                  setHapusTarget(null);
                }}>
                Hapus
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
