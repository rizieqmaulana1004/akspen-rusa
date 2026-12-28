// Halaman Tentang dinamis (000132): empat halaman terpisah
// /tentang/home, /tentang/visi-misi, /tentang/admin,
// /tentang/explore (bukan landing satu halaman), config satu
// baris di server (akspen_about.go), diedit admin dari panel
// Tentang Kami yang sama. Isi bawaan di sini persis poster
// AKSPEN RUSA (Visi, Misi, slogan) + makna logo 7 poin + fakta
// dasar komunitas; daftar admin awal kosong (nama admin tidak
// dikarang), explore awal hanya Instagram @akspen.rusa. Dipakai
// bila API belum bisa dibaca supaya halaman publik tidak
// pernah kosong. Sama persis dengan seed migrasi dan default
// backend.

export interface AkspenAboutMisiItem {
  label: string;
  text: string;
}

export interface AkspenAboutLogoItem {
  title: string;
  text: string;
  visible: boolean;
}

export interface AkspenAboutSection {
  id: string;
  title: string;
  body: string;
  image_url: string;
  image_alt: string;
  visible: boolean;
  sort_order: number;
}

export interface AkspenAboutAdmin {
  name: string;
  photo_url: string;
  photo_alt: string;
  role: string;
  intro: string;
  visible: boolean;
  sort_order: number;
}

export const AKSPEN_ABOUT_EXPLORE_ICONS = [
  "instagram",
  "whatsapp",
  "youtube",
  "tiktok",
  "facebook",
  "x",
  "telegram",
  "discord",
  "website",
  "email",
  "link",
] as const;

export type AkspenAboutExploreIcon =
  (typeof AKSPEN_ABOUT_EXPLORE_ICONS)[number];

export interface AkspenAboutExploreLink {
  label: string;
  handle: string;
  url: string;
  icon: AkspenAboutExploreIcon;
  visible: boolean;
  sort_order: number;
}

export const AKSPEN_ABOUT_ANIMATIONS = [
  "sakura",
  "hujan",
  "salju",
  "bintang",
  "kembang-api",
  "mati",
] as const;

export type AkspenAboutAnimation =
  (typeof AKSPEN_ABOUT_ANIMATIONS)[number];

export interface AkspenAboutConfig {
  animation: AkspenAboutAnimation;
  background_image_url: string;
  hero_kicker: string;
  hero_title: string;
  hero_subtitle: string;
  hero_image_url: string;
  hero_image_alt: string;
  slogan_visible: boolean;
  slogan_line1: string;
  slogan_line2: string;
  intro_title: string;
  intro_body: string;
  visi_visible: boolean;
  visi_title: string;
  visi_body: string;
  misi_visible: boolean;
  misi_title: string;
  misi_items: AkspenAboutMisiItem[];
  logo_visible: boolean;
  logo_title: string;
  logo_image_url: string;
  logo_image_alt: string;
  logo_items: AkspenAboutLogoItem[];
  sections: AkspenAboutSection[];
  visi_misi_title: string;
  visi_misi_intro: string;
  admin_title: string;
  admin_intro: string;
  admin_empty_title: string;
  admin_empty_text: string;
  admins: AkspenAboutAdmin[];
  explore_title: string;
  explore_intro: string;
  explore_links: AkspenAboutExploreLink[];
  cta_visible: boolean;
  cta_title: string;
  cta_text: string;
  cta_button_label: string;
  cta_button_link: string;
  updated_at?: string;
}

export const DEFAULT_AKSPEN_ABOUT: AkspenAboutConfig = {
  animation: "sakura",
  background_image_url: "",
  hero_kicker: "Tentang Kami",
  hero_title: "AKSPEN RUSA",
  hero_subtitle: "Komunitas Aksara Pena Seluruh Indonesia",
  hero_image_url: "",
  hero_image_alt: "",
  slogan_visible: true,
  slogan_line1: "Tidak Ada Tanduknya Tapi Ada Ilmunya",
  slogan_line2: "Kami Ada Sebagai Pendengar Juga Tempat Melahirkan Karya",
  intro_title: "Belajar dan Berkarya",
  intro_body:
    "AKSPEN RUSA adalah Komunitas Aksara Pena Seluruh Indonesia. Di sini member belajar bahasa dan kepenulisan/sastra, serta menerbitkan dan membaca novel member secara gratis.",
  visi_visible: true,
  visi_title: "Visi",
  visi_body:
    "Menciptakan penulis karya yang memiliki pengetahuan mengenai kaidah bahasa dalam dunia kepenulisan, mampu mengembangkan kualitas pesan dan kesan pada setiap karya tulis, serta menjunjung tinggi nilai moral seorang penulis berdasarkan aturan dasar kepenulisan, hukum yang berlaku, dan norma masyarakat yang senantiasa dijaga oleh para pendiri komunitas.",
  misi_visible: true,
  misi_title: "Misi",
  misi_items: [
    {
      label: "A",
      text: "Berperan aktif dalam menyebarluaskan informasi dan pengetahuan mengenai dunia kepenulisan melalui berbagai media dan akses informasi yang tersedia.",
    },
    {
      label: "B",
      text: "Memastikan setiap penulis memperoleh pengetahuan, wawasan, serta seluruh sarana penunjang yang dibutuhkan dalam proses penyusunan karya tulis, baik yang dibuat melalui aplikasi digital maupun secara tulisan tangan.",
    },
    {
      label: "C",
      text: "Membantu setiap penulis menemukan solusi atas berbagai kendala yang dihadapi selama proses penulisan karya tulis, baik berbasis aplikasi maupun tulisan tangan, sehingga setiap karya dapat berkembang secara maksimal.",
    },
  ],
  logo_visible: true,
  logo_title: "Makna Logo",
  logo_image_url: "",
  logo_image_alt: "",
  logo_items: [
    { title: "Perisai", text: "Bentuk dasar logo adalah perisai.", visible: true },
    { title: "Peta Indonesia", text: "Di dalam logo terdapat peta Indonesia.", visible: true },
    { title: "Biru dan Putih", text: "Warna logo adalah biru dan putih.", visible: true },
    { title: "Pena dan Kertas", text: "Logo memuat pena dan kertas.", visible: true },
    { title: "Tujuh Sayap", text: "Tujuh sayap melambangkan bulan Juli.", visible: true },
    { title: "Dua Tanduk", text: "Dua tanduk melambangkan dua Owner.", visible: true },
    {
      title: "Putih",
      text: "Warna putih melambangkan awal yang bersih, kertas kosong, dan niat yang tulus.",
      visible: true,
    },
  ],
  sections: [],
  visi_misi_title: "Visi & Misi",
  visi_misi_intro: "",
  admin_title: "Para Admin",
  admin_intro: "Kenalan dengan para admin yang mengelola AKSPEN RUSA.",
  admin_empty_title: "Para admin belum ditampilkan",
  admin_empty_text: "Perkenalan para admin AKSPEN RUSA akan tampil di sini.",
  admins: [],
  explore_title: "Explore",
  explore_intro: "Temukan AKSPEN RUSA di media sosial dan web lainnya.",
  explore_links: [
    {
      label: "Instagram",
      handle: "@akspen.rusa",
      url: "https://www.instagram.com/akspen.rusa/",
      icon: "instagram",
      visible: true,
      sort_order: 10,
    },
  ],
  cta_visible: true,
  cta_title: "Ikuti AKSPEN RUSA",
  cta_text: "Temukan kami di Instagram @akspen.rusa.",
  cta_button_label: "Instagram @akspen.rusa",
  cta_button_link: "https://www.instagram.com/akspen.rusa/",
};

const str = (v: unknown, fallback: string) =>
  typeof v === "string" ? v : fallback;
const bool = (v: unknown, fallback: boolean) =>
  typeof v === "boolean" ? v : fallback;
const sortOrder = (v: unknown, idx: number) =>
  typeof v === "number" && Number.isFinite(v) ? v : (idx + 1) * 10;
const aboutAnimation = (v: unknown): AkspenAboutAnimation =>
  (AKSPEN_ABOUT_ANIMATIONS as readonly string[]).includes(v as string)
    ? (v as AkspenAboutAnimation)
    : "sakura";
const exploreIcon = (v: unknown): AkspenAboutExploreIcon =>
  (AKSPEN_ABOUT_EXPLORE_ICONS as readonly string[]).includes(v as string)
    ? (v as AkspenAboutExploreIcon)
    : "link";

/** Rapikan respons server/apa pun jadi config lengkap aman render. */
export function normalizeAkspenAbout(
  raw: Partial<AkspenAboutConfig> | null | undefined,
): AkspenAboutConfig {
  const d = DEFAULT_AKSPEN_ABOUT;
  const c = raw ?? {};
  return {
    animation: aboutAnimation(c.animation),
    background_image_url: str(c.background_image_url, ""),
    hero_kicker: str(c.hero_kicker, d.hero_kicker),
    hero_title: str(c.hero_title, d.hero_title) || d.hero_title,
    hero_subtitle: str(c.hero_subtitle, d.hero_subtitle),
    hero_image_url: str(c.hero_image_url, ""),
    hero_image_alt: str(c.hero_image_alt, ""),
    slogan_visible: bool(c.slogan_visible, d.slogan_visible),
    slogan_line1: str(c.slogan_line1, d.slogan_line1),
    slogan_line2: str(c.slogan_line2, d.slogan_line2),
    intro_title: str(c.intro_title, d.intro_title),
    intro_body: str(c.intro_body, d.intro_body),
    visi_visible: bool(c.visi_visible, d.visi_visible),
    visi_title: str(c.visi_title, d.visi_title),
    visi_body: str(c.visi_body, d.visi_body),
    misi_visible: bool(c.misi_visible, d.misi_visible),
    misi_title: str(c.misi_title, d.misi_title),
    misi_items: Array.isArray(c.misi_items)
      ? c.misi_items
          .filter((i) => i && typeof i.text === "string")
          .map((i) => ({ label: str(i.label, ""), text: i.text }))
      : d.misi_items,
    logo_visible: bool(c.logo_visible, d.logo_visible),
    logo_title: str(c.logo_title, d.logo_title),
    logo_image_url: str(c.logo_image_url, ""),
    logo_image_alt: str(c.logo_image_alt, ""),
    logo_items: Array.isArray(c.logo_items)
      ? c.logo_items
          .filter((i) => i && typeof i.title === "string")
          .map((i) => ({
            title: i.title,
            text: str(i.text, ""),
            visible: bool(i.visible, true),
          }))
      : d.logo_items,
    sections: Array.isArray(c.sections)
      ? c.sections
          .filter((s) => s && typeof s.title === "string")
          .map((s, idx) => ({
            id: str(s.id, ""),
            title: s.title,
            body: str(s.body, ""),
            image_url: str(s.image_url, ""),
            image_alt: str(s.image_alt, ""),
            visible: bool(s.visible, true),
            sort_order:
              typeof s.sort_order === "number" && Number.isFinite(s.sort_order)
                ? s.sort_order
                : (idx + 1) * 10,
          }))
          .sort((a, b) => a.sort_order - b.sort_order)
      : [],
    visi_misi_title: str(c.visi_misi_title, d.visi_misi_title),
    visi_misi_intro: str(c.visi_misi_intro, d.visi_misi_intro),
    admin_title: str(c.admin_title, d.admin_title),
    admin_intro: str(c.admin_intro, d.admin_intro),
    admin_empty_title: str(c.admin_empty_title, d.admin_empty_title),
    admin_empty_text: str(c.admin_empty_text, d.admin_empty_text),
    admins: Array.isArray(c.admins)
      ? c.admins
          .filter((a) => a && typeof a.name === "string")
          .map((a, idx) => ({
            name: a.name,
            photo_url: str(a.photo_url, ""),
            photo_alt: str(a.photo_alt, ""),
            role: str(a.role, ""),
            intro: str(a.intro, ""),
            visible: bool(a.visible, true),
            sort_order: sortOrder(a.sort_order, idx),
          }))
          .sort((a, b) => a.sort_order - b.sort_order)
      : [],
    explore_title: str(c.explore_title, d.explore_title),
    explore_intro: str(c.explore_intro, d.explore_intro),
    explore_links: Array.isArray(c.explore_links)
      ? c.explore_links
          .filter((l) => l && typeof l.label === "string")
          .map((l, idx) => ({
            label: l.label,
            handle: str(l.handle, ""),
            url: str(l.url, ""),
            icon: exploreIcon(l.icon),
            visible: bool(l.visible, true),
            sort_order: sortOrder(l.sort_order, idx),
          }))
          .sort((a, b) => a.sort_order - b.sort_order)
      : d.explore_links,
    cta_visible: bool(c.cta_visible, d.cta_visible),
    cta_title: str(c.cta_title, d.cta_title),
    cta_text: str(c.cta_text, d.cta_text),
    cta_button_label: str(c.cta_button_label, d.cta_button_label),
    cta_button_link: str(c.cta_button_link, d.cta_button_link),
    updated_at: typeof c.updated_at === "string" ? c.updated_at : undefined,
  };
}

/** Isi paragraf dari teks admin: baris kosong = paragraf baru,
 *  baris diawali "- " = butir daftar. */
export function aboutBodyBlocks(
  body: string,
): { type: "p"; text: string }[] | { type: "p" | "li"; text: string }[] {
  const blocks: { type: "p" | "li"; text: string }[] = [];
  for (const chunk of body.split(/\n\s*\n/)) {
    const lines = chunk.split("\n").map((l) => l.trim()).filter(Boolean);
    let para: string[] = [];
    const flush = () => {
      if (para.length) blocks.push({ type: "p", text: para.join(" ") });
      para = [];
    };
    for (const line of lines) {
      if (line.startsWith("- ")) {
        flush();
        blocks.push({ type: "li", text: line.slice(2).trim() });
      } else {
        para.push(line);
      }
    }
    flush();
  }
  return blocks;
}

