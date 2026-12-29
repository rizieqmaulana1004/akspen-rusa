// Tentang dinamis (000132): empat halaman terpisah
// /tentang/home, /tentang/visi-misi, /tentang/admin,
// /tentang/explore (bukan landing satu halaman). Isi bawaan
// persis poster (Visi/Misi/slogan) + makna logo 7 poin,
// daftar admin kosong, explore hanya Instagram, normalisasi
// config server, blok teks admin, wiring panel/footer/route.
// Run: node --test lib/akspenAbout.test.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  DEFAULT_AKSPEN_ABOUT,
  aboutBodyBlocks,
  normalizeAkspenAbout,
} from "./akspenAboutCore.ts";
import { canAccessAdminPanel } from "./akspenAdminPermissions.ts";

const read = (rel: string) =>
  readFileSync(new URL(rel, import.meta.url), "utf8");

test("isi bawaan persis poster + fakta dasar", () => {
  const c = DEFAULT_AKSPEN_ABOUT;
  assert.equal(c.hero_title, "AKSPEN RUSA");
  assert.equal(c.hero_subtitle, "Komunitas Aksara Pena Seluruh Indonesia");
  assert.ok(c.visi_body.startsWith(
    "Menciptakan penulis karya yang memiliki pengetahuan mengenai kaidah bahasa",
  ));
  assert.ok(c.visi_body.endsWith(
    "senantiasa dijaga oleh para pendiri komunitas.",
  ));
  assert.deepEqual(c.misi_items.map((i) => i.label), ["A", "B", "C"]);
  assert.ok(c.misi_items[0].text.startsWith("Berperan aktif dalam menyebarluaskan"));
  assert.ok(c.misi_items[1].text.includes("aplikasi digital maupun secara tulisan tangan"));
  assert.ok(c.misi_items[2].text.endsWith("berkembang secara maksimal."));
  assert.equal(c.slogan_line1, "Tidak Ada Tanduknya Tapi Ada Ilmunya");
  assert.equal(
    c.slogan_line2,
    "Kami Ada Sebagai Pendengar Juga Tempat Melahirkan Karya",
  );
  assert.equal(c.logo_items.length, 7);
  const logo = c.logo_items.map((i) => `${i.title} ${i.text}`).join("\n");
  for (const want of [
    "Perisai", "Peta Indonesia", "Biru dan Putih", "Pena dan Kertas",
    "Tujuh sayap melambangkan bulan Juli",
    "Dua tanduk melambangkan dua Owner",
    "awal yang bersih, kertas kosong, dan niat yang tulus",
  ]) {
    assert.ok(logo.includes(want), `makna logo hilang: ${want}`);
  }
  assert.ok(c.intro_body.includes("komunitas kepenulisan dan bahasa"));
  assert.ok(c.intro_body.includes("novel sesama member secara gratis"));
  assert.equal(c.cta_button_link, "https://www.instagram.com/akspen.rusa/");
  assert.ok(c.cta_text.includes("@akspen.rusa"));
  // Halaman terpisah: judul bawaan + admin KOSONG (nama admin
  // tidak dikarang) + explore awal hanya Instagram.
  assert.equal(c.visi_misi_title, "Visi & Misi");
  assert.equal(c.admin_title, "Para Admin");
  assert.equal(c.admin_empty_title, "Para admin belum ditampilkan");
  assert.deepEqual(c.admins, []);
  assert.equal(c.explore_title, "Explore");
  assert.deepEqual(c.explore_links, [
    {
      label: "Instagram",
      handle: "@akspen.rusa",
      url: "https://www.instagram.com/akspen.rusa/",
      icon: "instagram",
      visible: true,
      sort_order: 10,
    },
  ]);
});

test("normalize: config kosong/rusak jatuh ke bawaan, section terurut", () => {
  assert.deepEqual(normalizeAkspenAbout(null).misi_items.length, 3);
  assert.equal(normalizeAkspenAbout(null).animation, "sakura");
  assert.equal(normalizeAkspenAbout({ animation: "aneh" as never }).animation, "sakura");
  assert.equal(normalizeAkspenAbout({ animation: "mati" }).animation, "mati");
  const c = normalizeAkspenAbout({
    hero_title: "",
    sections: [
      { id: "b", title: "B", body: "", image_url: "", image_alt: "", visible: true, sort_order: 20 },
      { id: "a", title: "A", body: "", image_url: "", image_alt: "", visible: false, sort_order: 10 },
    ],
  });
  assert.equal(c.hero_title, "AKSPEN RUSA");
  assert.deepEqual(c.sections.map((s) => s.id), ["a", "b"]);
  assert.equal(c.sections[0].visible, false);
  // Config lama tanpa field halaman baru: admin kosong,
  // explore jatuh ke Instagram bawaan.
  assert.deepEqual(c.admins, []);
  assert.equal(c.explore_links.length, 1);
  assert.equal(c.explore_links[0].icon, "instagram");
});

test("normalize: admin + explore terurut, ikon asing jadi link", () => {
  const c = normalizeAkspenAbout({
    admins: [
      { name: "B", photo_url: "", photo_alt: "", role: "", intro: "", visible: true, sort_order: 20 },
      { name: "A", photo_url: "", photo_alt: "", role: "Owner", intro: "Halo", visible: false, sort_order: 10 },
    ],
    explore_links: [
      { label: "Web", handle: "", url: "https://example.com", icon: "aneh" as never, visible: true, sort_order: 20 },
      { label: "Instagram", handle: "@akspen.rusa", url: "https://www.instagram.com/akspen.rusa/", icon: "instagram", visible: true, sort_order: 10 },
    ],
  });
  assert.deepEqual(c.admins.map((a) => a.name), ["A", "B"]);
  assert.equal(c.admins[0].visible, false);
  assert.deepEqual(c.explore_links.map((l) => l.label), ["Instagram", "Web"]);
  assert.equal(c.explore_links[1].icon, "link");
});

test("blok teks admin: paragraf + butir daftar", () => {
  assert.deepEqual(aboutBodyBlocks("Satu.\n\n- A\n- B\n\nDua."), [
    { type: "p", text: "Satu." },
    { type: "li", text: "A" },
    { type: "li", text: "B" },
    { type: "p", text: "Dua." },
  ]);
});

test("wiring: panel admin izin hero_manage, footer, sitemap, route publik", () => {
  assert.equal(canAccessAdminPanel([], "admin", "tentang-kami"), false);
  assert.equal(canAccessAdminPanel(["hero_manage"], "admin", "tentang-kami"), true);
  assert.equal(canAccessAdminPanel([], "super_admin", "tentang-kami"), true);
  const panel = read("../components/AdminBankData.tsx");
  assert.ok(panel.includes('"tentang-kami"'));
  assert.ok(panel.includes("<AdminTentangKami />"));
  assert.ok(read("../components/AppShell.tsx").includes('href: "/tentang/home"'));
  const sitemap = read("../app/sitemap.ts");
  for (const path of [
    "/tentang/home", "/tentang/visi-misi",
    "/tentang/admin", "/tentang/explore",
  ]) {
    assert.ok(sitemap.includes(`"${path}"`), `sitemap hilang ${path}`);
  }
  assert.ok(!sitemap.includes('"/tentang-kami"'));
  // Empat halaman terpisah + redirect pintu lama.
  for (const [file, page] of [
    ["../app/tentang/home/page.tsx", 'page="home"'],
    ["../app/tentang/visi-misi/page.tsx", 'page="visi-misi"'],
    ["../app/tentang/admin/page.tsx", 'page="admin"'],
    ["../app/tentang/explore/page.tsx", 'page="explore"'],
  ]) {
    assert.ok(read(file).includes(page), `${file} bukan halaman ${page}`);
  }
  assert.ok(read("../app/tentang/page.tsx").includes('redirect("/tentang/home")'));
  assert.ok(
    read("../app/tentang-kami/page.tsx").includes('redirect("/tentang/home")'),
  );
  const publik = read("../components/TentangKami.tsx");
  for (const label of ["Home", "Visi & Misi", "Admin", "Explore"]) {
    assert.ok(publik.includes(`label: "${label}"`), `nav pill hilang ${label}`);
  }
  assert.ok(publik.includes("Para admin belum ditampilkan") ||
    publik.includes("admin_empty_title"));
  const adminPanel = read("../components/AdminTentangKami.tsx");
  for (const want of [
    "Admin · Para Admin", "Explore · Tautan",
    "Tambah Admin", "Tambah Tautan", "/tentang/explore",
  ]) {
    assert.ok(adminPanel.includes(want), `panel hilang ${want}`);
  }
  const api = read("./akspenAbout.ts");
  assert.ok(api.includes("/api/v1/akspen-about"));
  assert.ok(api.includes("/api/v1/admin/akspen-about"));
  assert.ok(api.includes("/api/v1/admin/akspen-about/image"));
});
