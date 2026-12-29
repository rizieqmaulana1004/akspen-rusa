// Masuk/Daftar dengan Google: config publik, pesan error
// Indonesian, config admin Super User, dan wiring tombol /
// halaman penukar / panel admin.
// Run: node --test lib/googleAuth.test.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import {
  buildAkspenGoogleConfigPayload,
  GOOGLE_ADMIN_CONFIG_PATH,
  googleAuthEnabled,
  googleConsoleValues,
  googleErrorMessage,
  googleStartPath,
  normalizeAkspenGoogleConfig,
  validateAkspenGoogleConfigInput,
} from "./googleAuth.ts";

const read = (rel: string) =>
  readFileSync(join(import.meta.dirname, "..", rel), "utf8");

test("tombol hanya tampil bila config enabled=true persis", () => {
  assert.equal(googleAuthEnabled({ enabled: true }), true);
  assert.equal(googleAuthEnabled({ enabled: false }), false);
  assert.equal(googleAuthEnabled({}), false);
  assert.equal(googleAuthEnabled(null), false);
  assert.equal(googleAuthEnabled("enabled"), false);
});

test("start membawa next internal yang disaring", () => {
  assert.equal(
    googleStartPath("/novel/123"),
    "/api/v1/auth/google/start?next=%2Fnovel%2F123",
  );
  assert.equal(googleStartPath("//evil.example"), "/api/v1/auth/google/start?next=%2F");
  assert.equal(googleStartPath("https://evil.example"), "/api/v1/auth/google/start?next=%2F");
});

test("google_error diterjemahkan, kode asing tidak bocor mentah", () => {
  assert.match(googleErrorMessage("access_denied"), /dibatalkan/);
  assert.match(googleErrorMessage("email_exists"), /sudah terdaftar/);
  assert.match(googleErrorMessage("account_suspended"), /ditangguhkan/);
  assert.match(googleErrorMessage("google_not_configured"), /belum aktif/);
  assert.match(googleErrorMessage("exchange_failed"), /gagal/);
  const asing = googleErrorMessage("kode_aneh_xyz");
  assert.match(asing, /gagal/);
  assert.ok(!asing.includes("kode_aneh_xyz"));
});

test("config admin: normalisasi, secret tidak pernah tampil", () => {
  const config = normalizeAkspenGoogleConfig({
    enabled: true,
    client_id: "123-abc.apps.googleusercontent.com",
    client_secret_configured: true,
    redirect_uri: "https://akspenrusa.my.id/api/v1/auth/google/callback",
    authorized_origin: "https://akspenrusa.my.id",
  });
  assert.deepEqual(config, {
    enabled: true,
    clientId: "123-abc.apps.googleusercontent.com",
    secretConfigured: true,
    redirectUri: "https://akspenrusa.my.id/api/v1/auth/google/callback",
    authorizedOrigin: "https://akspenrusa.my.id",
  });
  // Respons asing = null: form admin tidak boleh dibuka.
  assert.equal(normalizeAkspenGoogleConfig({}), null);
  assert.equal(normalizeAkspenGoogleConfig(null), null);
  // Tanpa field enabled: aktif hanya bila ID + Secret lengkap.
  assert.equal(
    normalizeAkspenGoogleConfig({ client_id: "x", secret_configured: false })
      ?.enabled,
    false,
  );
});

test("payload PUT: secret kosong eksplisit = pertahankan lama", () => {
  assert.deepEqual(
    buildAkspenGoogleConfigPayload({ clientId: " id ", clientSecret: "" }),
    { client_id: "id", client_secret: "" },
  );
  assert.equal(
    validateAkspenGoogleConfigInput({ clientId: "id", clientSecret: "" }, true),
    null,
  );
  assert.match(
    validateAkspenGoogleConfigInput({ clientId: "id", clientSecret: "" }, false) ?? "",
    /Client Secret wajib/,
  );
  assert.match(
    validateAkspenGoogleConfigInput({ clientId: "", clientSecret: "s" }, false) ?? "",
    /Client ID wajib/,
  );
});

test("nilai salin Google Cloud: backend menang, cadangan dari alamat dibuka", () => {
  assert.deepEqual(
    googleConsoleValues({
      config: null,
      apiBaseUrl: "",
      pageOrigin: "https://akspenrusa.my.id",
    }),
    {
      redirectUri: "https://akspenrusa.my.id/api/v1/auth/google/callback",
      authorizedOrigin: "https://akspenrusa.my.id",
    },
  );
  assert.deepEqual(
    googleConsoleValues({
      config: { redirectUri: "https://api.example/cb", authorizedOrigin: "" },
      apiBaseUrl: "http://localhost:8080",
      pageOrigin: "http://localhost:3000",
    }),
    {
      redirectUri: "https://api.example/cb",
      authorizedOrigin: "http://localhost:3000",
    },
  );
});

test("wiring: tombol AuthForm, penukar kode, panel Super User", () => {
  const form = read("components/AuthForm.tsx");
  assert.match(form, /Masuk dengan Google/);
  assert.match(form, /Daftar dengan Google/);
  assert.match(form, /fetchGoogleAuthEnabled/);
  assert.match(form, /googleStartPath\(next\)/);
  assert.match(form, /google_error/);
  // Backend auto-create: jalur pending/complete tidak boleh ada
  // lagi di frontend (endpoint-nya tidak di-route, bakal buntu).
  assert.doesNotMatch(form, /google_token|completeGoogleRegistration|fetchGooglePending/);

  const api = read("lib/api.ts");
  assert.match(api, /\/api\/v1\/auth\/google\/config/);
  assert.match(api, /\/api\/v1\/auth\/google\/exchange/);
  assert.doesNotMatch(api, /auth\/google\/(pending|complete)/);
  assert.match(api, /saveSession\(auth\)/);

  const page = read("app/auth/google/page.tsx");
  assert.match(page, /GoogleAuthClient/);
  const client = read("components/GoogleAuthClient.tsx");
  assert.match(client, /exchangeGoogleLoginCode/);
  assert.match(client, /google_error/);

  const panel = read("components/AdminGoogleConfig.tsx");
  assert.match(panel, /GOOGLE_ADMIN_CONFIG_PATH/);
  assert.match(panel, /Authorized redirect URI/);
  assert.match(panel, /Authorized JavaScript origin/);
  assert.match(panel, /AdminSheet/);
  assert.equal(GOOGLE_ADMIN_CONFIG_PATH, "/api/v1/admin/akspen-google-config");

  const bank = read("components/AdminBankData.tsx");
  assert.match(bank, /<AdminGoogleConfig \/>/);
});
