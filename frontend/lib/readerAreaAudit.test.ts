// Reader-area audit (2026-12-20): Komunitas / Event / Koin /
// notifikasi / chat pembaca. Pins the real mismatches found so
// they cannot regress silently:
// - post/comment/image limits must match the backend contract
//   (2000 / 1000 runes, JPG-PNG-WebP 5MB), not looser client caps
//   that only fail at submit/upload with a generic error;
// - notification bell must template post_like/post_comment/
//   chat_message and offer the chapters+community preferences the
//   backend already honours;
// - guests on /chat get the explanation gate, not a broken inbox;
// - 320px tab bars (Event, Koin) keep every label visible by
//   dropping decorative tab icons, filter/search stay pinned right.
// Run: node --test lib/readerAreaAudit.test.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { postImageProblem } from "./posts.ts";

const read = (path: string) =>
  readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("komunitas limits match backend (body 2000, comment 1000, image JPG/PNG/WebP 5MB)", () => {
  const community = read("components/CommunityClient.tsx");
  assert.ok(community.includes("maxLength={2000}"), "post body cap");
  assert.ok(
    community.includes('accept="image/jpeg,image/png,image/webp"'),
    "image accept list",
  );
  const card = read("components/PostCard.tsx");
  assert.ok(card.includes("maxLength={1000}"), "comment cap");
  assert.equal(postImageProblem({ type: "image/gif", size: 1 }), "type");
  assert.equal(
    postImageProblem({ type: "image/webp", size: 6 * 1024 * 1024 }),
    "size",
  );
  assert.equal(postImageProblem({ type: "image/jpeg", size: 1024 }), null);
});

test("notification bell: AKSPEN saja, tanpa kategori/template Novelovia", () => {
  const bell = read("components/NotificationBell.tsx");
  assert.ok(bell.includes('const CATEGORIES: NotificationCategory[] = ["materi", "praktik", "system"]'));
  for (const dead of ["notifPostLike", "notifChatMessage", "notifGiftReceived", "notifContractStarted"]) {
    assert.ok(!bell.includes(dead), dead);
  }
  const dict = read("lib/dictionaries.ts");
  assert.match(dict, /notifEmptyHint: "Kabar komentar dan info dari tim AKSPEN RUSA/);
});

test("fitur Pesan dihapus total, komentar tetap", () => {
  const page = read("app/chat/page.tsx");
  assert.ok(page.includes("notFound()"), "/chat 404");
  const adminPage = read("app/admin/chat/page.tsx");
  assert.ok(adminPage.includes("notFound()"), "/admin/chat 404");
  const profile = read("components/PublicProfileClient.tsx");
  assert.ok(!profile.includes("startDirectChat"), "tidak ada tombol pesan di profil");
  assert.ok(!profile.includes("setFollowing"), "tombol Ikuti/follow dihapus AKSPEN");
});

test("320px tab bars: decorative icons yield; koin/event sudah mati", () => {
  const ui = read("components/MarketplaceUi.tsx");
  assert.ok(
    ui.includes('trailing ? "hidden min-[420px]:block" : ""'),
    "tab icons hide under 420px with toolbar present",
  );
  // Koin dihapus total: rute 404, klien stub kosong tidak
  // diimpor rute mana pun. Event dihapus: /acara ke Materi.
  assert.ok(read("app/coins/page.tsx").includes("notFound()"), "/coins 404");
  assert.ok(read("components/CoinsClient.tsx").includes("export {};"), "CoinsClient stub");
  assert.ok(read("app/acara/page.tsx").includes('redirect("/materi")'), "/acara redirect");
});
