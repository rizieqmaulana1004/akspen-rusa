"use client";

// Panel admin: Masuk dengan Google (OAuth) — konfigurasi
// Client ID + Client Secret Google untuk tombol
// Masuk/Daftar dengan Google di /login dan /register. Hanya
// Super User (ikut section Konfigurasi AI bersama R2; backend
// tetap penjaga asli 403). Secret write-only: tidak pernah
// ditampilkan lagi, kosong = pertahankan yang lama. Gagal
// muat = form tidak dibuka supaya konfigurasi asli tidak
// tertimpa kosong (pola Penyimpanan Gambar R2).
// Redirect URI + Authorized JavaScript origin tampil jelas
// dan bisa disalin: dua nilai itu harus persis sama di
// Google Cloud Console, beda satu huruf saja Google menolak.

import { useCallback, useEffect, useState } from "react";
import { AdminSheet } from "@/components/AdminUi";
import { API_URL, ApiError, authFetch } from "@/lib/api";
import {
  buildAkspenGoogleConfigPayload,
  GOOGLE_ADMIN_CONFIG_PATH,
  googleConsoleValues,
  normalizeAkspenGoogleConfig,
  validateAkspenGoogleConfigInput,
  type AkspenGoogleConfig,
} from "@/lib/googleAuth";

const card = "aks-admin-glass aks-admin-card rounded-[24px] p-4 sm:p-6";
const title =
  "font-reader text-[22px] font-bold leading-tight text-ink dark:text-white";
const desc = "mt-2.5 text-sm leading-6 text-ink/65 dark:text-white/65";

interface GoogleForm {
  clientId: string;
  clientSecret: string;
}

/** Baris nilai copyable: kotak solid (putih/graphite, tidak
 *  tembus pandang) + tombol Salin; di HP tombol tetap 44px
 *  dan nilai panjang membungkus, tidak meluber. */
function CopyRow({ label, value }: { label: string; value: string }) {
  const [copied, setCopied] = useState(false);
  const [copyFailed, setCopyFailed] = useState(false);
  return (
    <div>
      <p className="aks-label">{label}</p>
      <div className="mt-1.5 flex flex-col gap-2 sm:flex-row sm:items-stretch">
        <code className="min-w-0 flex-1 break-all rounded-2xl border border-ink/10 bg-white px-3.5 py-3 text-[13px] font-semibold leading-5 text-ink dark:border-white/10 dark:bg-graphite-surface dark:text-white">
          {value}
        </code>
        <button
          type="button"
          className="aks-btn-secondary min-h-[44px] shrink-0"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(value);
              setCopied(true);
              setCopyFailed(false);
              window.setTimeout(() => setCopied(false), 2000);
            } catch {
              setCopyFailed(true);
            }
          }}
        >
          {copied ? "Tersalin" : "Salin"}
        </button>
      </div>
      {copyFailed ? (
        <p role="alert" className="mt-1.5 text-sm font-medium text-danger dark:text-danger-bright">
          Gagal menyalin otomatis. Salin manual dari kotak di atas.
        </p>
      ) : null}
    </div>
  );
}

export function AdminGoogleConfig() {
  const [config, setConfig] = useState<AkspenGoogleConfig | null>(null);
  const [loadState, setLoadState] = useState<
    "loading" | "ready" | "error" | "terlarang"
  >("loading");
  const [msg, setMsg] = useState("");
  const [msgKind, setMsgKind] = useState<"success" | "error" | "info">("info");
  const [sheetOpen, setSheetOpen] = useState(false);
  const [form, setForm] = useState<GoogleForm | null>(null);
  const [formAwal, setFormAwal] = useState("");
  const [formError, setFormError] = useState("");
  const [busy, setBusy] = useState(false);
  // Origin halaman ini untuk nilai salin cadangan; diisi
  // sesudah mount supaya SSR tidak mismatch.
  const [pageOrigin, setPageOrigin] = useState("");
  useEffect(() => {
    setPageOrigin(window.location.origin);
  }, []);

  const applyConfig = useCallback((raw: unknown): boolean => {
    const next = normalizeAkspenGoogleConfig(raw);
    if (!next) return false;
    setConfig(next);
    setLoadState("ready");
    return true;
  }, []);

  const loadConfig = useCallback(() => {
    setLoadState("loading");
    authFetch<unknown>(GOOGLE_ADMIN_CONFIG_PATH)
      .then((d) => {
        if (!applyConfig(d)) {
          setLoadState("error");
          setMsgKind("error");
          setMsg(
            "Konfigurasi Google belum bisa dimuat. Form tidak dibuka supaya konfigurasi asli tidak tertimpa.",
          );
          return;
        }
        setMsg("");
      })
      .catch((err) => {
        if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
          setLoadState("terlarang");
          setMsgKind("error");
          setMsg("Masuk dengan Google hanya untuk Super User.");
        } else {
          setLoadState("error");
          setMsgKind("error");
          setMsg(
            "Konfigurasi Google belum bisa dimuat. Form tidak dibuka supaya konfigurasi asli tidak tertimpa.",
          );
        }
      });
  }, [applyConfig]);
  useEffect(() => {
    loadConfig();
  }, [loadConfig]);

  const consoleValues = googleConsoleValues({
    config,
    apiBaseUrl: API_URL,
    pageOrigin,
  });

  const openSheet = () => {
    // Jangan pernah buka form sebelum konfigurasi asli termuat.
    if (loadState !== "ready" || !config) return;
    const awal: GoogleForm = { clientId: config.clientId, clientSecret: "" };
    setForm(awal);
    setFormAwal(JSON.stringify(awal));
    setFormError("");
    setSheetOpen(true);
  };

  const save = async () => {
    if (busy || !form || loadState !== "ready" || !config) return;
    const invalid = validateAkspenGoogleConfigInput(
      form,
      config.secretConfigured,
    );
    if (invalid) {
      setFormError(invalid);
      return;
    }
    setBusy(true);
    setFormError("");
    try {
      const d = await authFetch<unknown>(GOOGLE_ADMIN_CONFIG_PATH, {
        method: "PUT",
        body: JSON.stringify(buildAkspenGoogleConfigPayload(form)),
      });
      // Muat ulang dari respons PUT; bila respons tidak membawa
      // config, ambil ulang lewat GET supaya status aktif
      // terbaru yang tampil, bukan tebakan lokal.
      if (!applyConfig(d)) {
        const fresh = await authFetch<unknown>(GOOGLE_ADMIN_CONFIG_PATH).catch(
          () => null,
        );
        if (!fresh || !applyConfig(fresh)) {
          setSheetOpen(false);
          setLoadState("error");
          setMsgKind("error");
          setMsg(
            "Konfigurasi tersimpan, tapi statusnya belum bisa dimuat ulang. Tekan Muat Ulang sebelum mengubah lagi.",
          );
          return;
        }
      }
      setSheetOpen(false);
      setMsgKind("success");
      setMsg(
        "Konfigurasi Google tersimpan. Client Secret tidak ditampilkan lagi; tombol Google tampil di halaman masuk dan daftar bila statusnya Aktif.",
      );
    } catch (err) {
      setFormError(
        err instanceof ApiError && (err.status === 401 || err.status === 403)
          ? "Masuk dengan Google hanya untuk Super User."
          : err instanceof ApiError &&
              err.message &&
              !/^[a-z0-9_]+$/.test(err.message)
            ? err.message
            : "Gagal menyimpan konfigurasi Google. Coba lagi.",
      );
    } finally {
      setBusy(false);
    }
  };

  const badge =
    loadState === "loading"
      ? {
          label: "Memuat…",
          className:
            "bg-ink/10 text-ink/60 dark:bg-white/10 dark:text-white/60",
        }
      : loadState !== "ready" || !config
        ? {
            label: "Belum termuat",
            className:
              "bg-warning-soft text-warning dark:bg-warning/15 dark:text-warning-bright",
          }
        : config.enabled
          ? {
              label: "Aktif",
              className:
                "bg-success-soft text-success dark:bg-success/15 dark:text-success-bright",
            }
          : {
              label: "Belum aktif",
              className:
                "bg-warning-soft text-warning dark:bg-warning/15 dark:text-warning-bright",
            };

  return (
    <section className={card}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 className={title}>Masuk dengan Google</h2>
          <span
            aria-hidden="true"
            className="mt-2 block h-[3px] w-12 rounded-full bg-ice"
          />
        </div>
        <span
          className={`inline-flex min-h-[28px] shrink-0 items-center rounded-full px-2.5 text-[12px] font-bold ${badge.className}`}
        >
          {badge.label}
        </span>
      </div>
      <p className={desc}>
        Tombol Masuk/Daftar dengan Google di halaman masuk dan daftar.
        Tombol hanya tampil untuk member bila Client ID dan Client Secret
        lengkap (status Aktif). Client Secret hanya bisa diganti, tidak
        pernah ditampilkan lagi.
      </p>
      {loadState === "ready" && config ? (
        <p role="status" className="mt-3 text-sm font-semibold leading-6 text-ink/75 dark:text-white/80">
          {config.enabled
            ? "Status: Aktif. Member sudah bisa masuk dan daftar dengan Google."
            : "Status: Belum aktif. Isi Client ID dan Client Secret lewat Atur Google OAuth."}
          {" "}
          Client ID {config.clientId ? "sudah terisi" : "belum terisi"} ·
          Client Secret {config.secretConfigured ? "sudah terisi" : "belum terisi"}.
        </p>
      ) : null}
      {msg ? (
        <p
          role={msgKind === "error" ? "alert" : "status"}
          className={`mt-3 rounded-2xl px-4 py-3 text-sm font-semibold leading-6 ${
            msgKind === "success"
              ? "bg-success-soft text-success dark:bg-success/15 dark:text-success-bright"
              : msgKind === "error"
                ? "bg-danger-soft text-danger dark:bg-danger/15 dark:text-danger-bright"
                : "bg-ice-soft/70 text-ink/75 dark:bg-white/[0.07] dark:text-white/80"
          }`}
        >
          {msg}
        </p>
      ) : null}

      {loadState === "terlarang" ? null : (
        <>
          <div className="mt-5 grid gap-4">
            <CopyRow
              label="Authorized redirect URI (salin ke Google Cloud)"
              value={consoleValues.redirectUri || "Memuat alamat…"}
            />
            <CopyRow
              label="Authorized JavaScript origin (salin ke Google Cloud)"
              value={consoleValues.authorizedOrigin || "Memuat alamat…"}
            />
          </div>

          <div className="mt-5 rounded-2xl border border-ink/10 bg-white p-4 dark:border-white/10 dark:bg-graphite-surface sm:p-5">
            <h3 className="text-sm font-bold text-ink dark:text-white">
              Cara mengisi di Google Cloud
            </h3>
            <ol className="mt-2 list-decimal space-y-1.5 pl-5 text-sm leading-6 text-ink/70 dark:text-white/70">
              <li>
                Buka{" "}
                <a
                  href="https://console.cloud.google.com/apis/credentials"
                  target="_blank"
                  rel="noreferrer"
                  className="aks-link"
                >
                  Google Cloud Console &gt; APIs &amp; Services &gt; Credentials
                </a>
                , pilih project AKSPEN RUSA.
              </li>
              <li>
                Atur OAuth consent screen sekali saja: nama aplikasi AKSPEN
                RUSA dan email kontak admin.
              </li>
              <li>
                Create Credentials &gt; OAuth client ID &gt; Web application.
              </li>
              <li>
                Isi Authorized JavaScript origins dan Authorized redirect
                URIs persis seperti dua kotak salin di atas, lalu Create.
              </li>
              <li>
                Salin Client ID dan Client Secret dari Google ke tombol Atur
                Google OAuth di bawah, lalu Simpan. Status berubah Aktif dan
                tombol Google tampil di halaman masuk/daftar.
              </li>
            </ol>
          </div>

          <div className="mt-4 flex flex-wrap gap-2">
            <button
              type="button"
              disabled={loadState !== "ready"}
              title={
                loadState !== "ready"
                  ? "Tunggu konfigurasi termuat dulu"
                  : undefined
              }
              className="aks-btn-primary min-h-[48px] shadow-lift disabled:opacity-60"
              onClick={openSheet}
            >
              Atur Google OAuth
            </button>
            {loadState === "error" ? (
              <button
                type="button"
                className="aks-btn-secondary min-h-[48px]"
                onClick={loadConfig}
              >
                Muat Ulang
              </button>
            ) : null}
          </div>
        </>
      )}

      <AdminSheet
        open={sheetOpen}
        title="Masuk dengan Google"
        subtitle="Client Secret kosong = pertahankan yang lama. Secret tidak pernah ditampilkan lagi."
        dirty={form !== null && JSON.stringify(form) !== formAwal}
        closeDisabled={busy}
        onClose={() => setSheetOpen(false)}
      >
        {sheetOpen && form && config ? (
          <>
            <div className="grid gap-4">
              <label className="block">
                <span className="aks-label">Client ID</span>
                <input
                  className="aks-input mt-1.5 w-full"
                  value={form.clientId}
                  placeholder="1234567890-xxxx.apps.googleusercontent.com"
                  autoComplete="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  onChange={(e) =>
                    setForm({ ...form, clientId: e.target.value })
                  }
                />
              </label>
              <label className="block">
                <span className="aks-label">
                  {`Client Secret ${
                    config.secretConfigured ? "(sudah terisi)" : "(belum terisi)"
                  }`}
                </span>
                <input
                  className="aks-input mt-1.5 w-full"
                  type="password"
                  autoComplete="new-password"
                  placeholder={
                    config.secretConfigured
                      ? "Sudah terisi — kosongkan bila tidak diganti"
                      : "Tempel Client Secret dari Google Cloud"
                  }
                  value={form.clientSecret}
                  onChange={(e) =>
                    setForm({ ...form, clientSecret: e.target.value })
                  }
                />
                <span className="aks-meta mt-1.5 block">
                  Kosongkan bila Secret lama tetap dipakai. Isi hanya bila
                  mengganti Secret dari Google Cloud.
                </span>
              </label>
              <CopyRow
                label="Authorized redirect URI"
                value={consoleValues.redirectUri}
              />
              <CopyRow
                label="Authorized JavaScript origin"
                value={consoleValues.authorizedOrigin}
              />
              <p className="text-sm leading-6 text-ink/65 dark:text-white/65">
                Di Google Cloud Console &gt; Credentials &gt; OAuth client ID
                (Web application), dua alamat di atas harus sama persis.
                Sesudah Simpan, status Aktif berarti tombol Google tampil di
                halaman masuk dan daftar.
              </p>
            </div>
            {formError ? (
              <p
                role="alert"
                className="mt-3 text-sm font-semibold text-danger dark:text-danger-bright"
              >
                {formError}
              </p>
            ) : null}
            <div className="mt-4 flex flex-wrap gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => void save()}
                className="aks-btn-primary min-h-[48px] shadow-lift disabled:opacity-60"
              >
                {busy ? "Menyimpan…" : "Simpan"}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => setSheetOpen(false)}
                className="aks-btn-ghost min-h-[48px]"
              >
                Batal
              </button>
            </div>
          </>
        ) : null}
      </AdminSheet>
    </section>
  );
}
