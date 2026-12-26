// Penawaran jasa ke penulis: pesan terstruktur yang terkirim
// lewat chat langsung pembaca<->creator.
// Run: node --test lib/serviceOffer.test.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

const root = new URL("..", import.meta.url).pathname;
const src = readFileSync(join(root, "components/ServiceOffer.tsx"), "utf8");
const detail = readFileSync(
  join(root, "components/NovelDetailClient.tsx"),
  "utf8",
);

test("penawaran jasa mati: ServiceOffer stub, chat 404", () => {
  assert.ok(src.includes("export {};"), "ServiceOffer stub kosong");
  const chat = readFileSync(join(root, "app/chat/page.tsx"), "utf8");
  assert.ok(chat.includes("notFound()"), "/chat 404");
});

test("detail menu: collection + report only; fanfic/offer removed (AKSPEN)", () => {
  assert.ok(!detail.includes("setFanficOpen(true)"), "no Buat Fanfic in menu");
  assert.ok(!detail.includes("setOfferOpen(true)"), "no Penawaran in menu");
  assert.ok(!detail.includes("ServiceOfferDialog"), "no service offer dialog");
  assert.ok(detail.includes("Tambah ke Koleksi"), "Koleksi in menu");
  assert.ok(detail.includes("setListModalOpen(true)"), "Koleksi picker opens");
  assert.ok(detail.includes("menuItem"), "Laporkan inside menu");
  assert.ok(detail.includes("/login?next="), "guests go to login for Koleksi");
});
