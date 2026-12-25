// Run: node --test lib/areaC.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  mergeOfferPage,
  upsertOffer,
  type CreatorOffer,
} from "./creatorStudio.ts";

const src = (file: string) =>
  readFileSync(new URL(`../${file}`, import.meta.url), "utf8");

const offer = (over: Partial<CreatorOffer>): CreatorOffer => ({
  id: "o1",
  jobId: "j1",
  status: "pending",
  createdAt: "2026-12-24T02:00:00Z",
  updatedAt: "2026-12-24T02:00:00Z",
  novel: { id: "n1", slug: "novel", title: "Novel" },
  ...over,
});

test("upsertOffer: bid baru masuk tanpa dobel, terbaru di depan", () => {
  const next = upsertOffer(
    [offer({ id: "lama", createdAt: "2026-12-20T02:00:00Z" })],
    offer({ id: "baru" }),
  );
  assert.deepEqual(next.map((o) => o.id), ["baru", "lama"]);
  const replaced = upsertOffer(next, offer({ id: "baru", status: "withdrawn" }));
  assert.equal(replaced.length, 2);
  assert.equal(replaced[0].status, "withdrawn");
});

test("mergeOfferPage: halaman berikutnya tanpa dobel id", () => {
  const merged = mergeOfferPage(
    [offer({ id: "a" })],
    [offer({ id: "a" }), offer({ id: "b" })],
  );
  assert.deepEqual(merged.map((o) => o.id), ["a", "b"]);
});

test("mic VO: cek active/unmount sesudah await, picker terkunci, auto-off", () => {
  const recorder = src("components/VoiceRecorder.tsx");
  assert.match(recorder, /micCancelled\(generation\)/);
  assert.match(recorder, /generationRef\.current \+= 1/);
  assert.match(recorder, /disabled=\{state !== "idle" \|\| starting \|\| enabling\}/);
  assert.match(recorder, /MIC_IDLE_OFF_MS/);
  assert.match(recorder, /enablingPromiseRef/);
  assert.match(recorder, /Matikan Mic/);
});

test("bid/lamar masuk Penawaran + badge, withdraw konfirmasi, tab + sendiri", () => {
  for (const file of [
    "components/StudioIllustratorClient.tsx",
    "components/StudioVoiceClient.tsx",
  ]) {
    const client = src(file);
    assert.match(client, /upsertOffer\(prev/);
    assert.match(client, /refreshOffers\(\)/);
    assert.match(client, /offersBadge=\{offersPendingTotal\}/);
    assert.match(client, /openJobsOnly\s*\n?\s*\? "center"/);
    assert.match(client, /syncUrl\("jobs", "offers"\)/);
    assert.match(client, /syncUrl\("jobs", "open"\)/);
    assert.match(client, /\/pengaturan\?section=profile#profil-kreator/);
    assert.match(client, /onSelect=\{onSelectOffer\}/);
  }
  const frame = src("components/CreatorStudioFrame.tsx");
  assert.match(frame, /priceLabel/);
  assert.match(frame, /gagal dimuat/);
  assert.match(frame, /Muat tawaran berikutnya/);
});

test("contoh suara rekaman preview dulu + hapus, form load gagal tanpa simpan", () => {
  const settings = src("components/RoleProfileSettings.tsx");
  assert.match(settings, /stageSample\(file, duration\)/);
  assert.doesNotMatch(settings, /onTake=\{async/);
  assert.match(settings, /deleteVoiceSample\(\)/);
  assert.match(settings, /loadState === "error"/);
  const worker = src("components/WorkerProfileForm.tsx");
  assert.match(worker, /loadState === "error"/);
  assert.match(worker, /samples\.length < 3/);
  assert.match(worker, /tidak ada yang dibuang otomatis/);
});

test("galeri upload + crop 2:3, warmup tampil, pelafalan konfirmasi", () => {
  const panels = src("components/StudioRolePanels.tsx");
  assert.match(panels, /uploadPortfolioImage\(file\)/);
  assert.match(panels, /aspect-\[2\/3\]/);
  assert.doesNotMatch(panels, /aspect-\[4\/3\]/);
  assert.match(panels, /Pemanasan Suara/);
  assert.match(panels, /Hapus panduan pelafalan/);
  assert.match(panels, /Label pesanan saja/);
});

test("draft VO ikat user, card seleksi update, putar yang terakhir", () => {
  const takes = src("lib/voiceTakes.ts");
  assert.match(takes, /t\.userId === userId/);
  assert.match(takes, /existingTakeIds/);
  const room = src("components/VoiceRecordingRoom.tsx");
  assert.match(room, /audioChoice/);
  assert.match(room, /sendingRef/);
  assert.match(room, /selectionActive=\{selectedText !== null\}/);
  const reader = src("components/VoiceScriptReader.tsx");
  assert.match(reader, /function goTo\(/);
  assert.match(reader, /ArrowDown/);
});

test("bookmark section=profile mendarat di Profil; Profil Kreator sudah tidak ada", () => {
  const settings = src("components/PengaturanClient.tsx");
  assert.match(settings, /section === "profile"/);
  // AKSPEN: no Editor/Translator/Ilustrator/Voice Over creator
  // profiles in Pengaturan anymore.
  assert.doesNotMatch(settings, /id="profil-kreator"/);
  assert.doesNotMatch(settings, /RoleProfileSettings/);
});
