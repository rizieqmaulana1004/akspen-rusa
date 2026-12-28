"use client";

// Panel admin: Penyimpanan Gambar (R2) — konfigurasi Cloudflare
// R2 untuk semua gambar unggahan AKSPEN (cover novel, materi,
// hero, pengumuman, avatar, gambar bab) + migrasi gambar lama
// dari penyimpanan lokal ke R2. Hanya Super User (panel
// Konfigurasi AI memang khusus Super User; backend tetap
// penjaga asli 403). Key write-only: tidak pernah ditampilkan
// lagi, kosong = pertahankan yang lama. Gagal muat = form
// tidak dibuka supaya konfigurasi asli tidak tertimpa default
// (pola Konfigurasi AI di AdminToolsAi).
// Migrasi aman: backend menyalin file ke R2 + memverifikasi
// dulu, baru mengganti referensi; file lokal lama tidak
// dihapus. Cek Dulu = dry-run sekali POST, tidak mengubah
// apa pun. Migrasi beneran: backend maks 50 referensi per
// POST, jadi panel loop POST {dry_run:false} + GET status
// sampai local_refs 0, batch copied 0 (sisa kemungkinan
// gagal permanen), atau batas aman 100 batch; laporan
// diakumulasi antar-batch dan loading bertahan selama loop.

import { useCallback, useEffect, useRef, useState } from "react";
import { useConfirm } from "@/components/ConfirmDialog";
import { AdminSheet } from "@/components/AdminUi";
import { ApiError, authFetch } from "@/lib/api";
import {
  addAkspenR2MigrateReport,
  AKSPEN_R2_MIGRATE_MAX_BATCHES,
  akspenR2MigrateErrorMessage,
  akspenR2MigrateLoopStep,
  buildAkspenR2ConfigPayload,
  normalizeAkspenR2Config,
  normalizeAkspenR2MigrateReport,
  normalizeAkspenR2MigrateStatus,
  validateAkspenR2ConfigInput,
  type AkspenR2Config,
  type AkspenR2MigrateReport,
} from "@/lib/chapterImage";

const card =
  "aks-admin-glass aks-admin-card rounded-[24px] p-4 sm:p-6";
const title =
  "font-reader text-[22px] font-bold leading-tight text-ink dark:text-white";
const desc = "mt-2.5 text-sm leading-6 text-ink/65 dark:text-white/65";

interface R2Form {
  accountId: string;
  bucket: string;
  publicBaseUrl: string;
  accessKeyId: string;
  secretAccessKey: string;
  clearKeys: boolean;
}

function formFromConfig(config: AkspenR2Config): R2Form {
  return {
    accountId: config.accountId,
    bucket: config.bucket,
    publicBaseUrl: config.publicBaseUrl,
    accessKeyId: "",
    secretAccessKey: "",
    clearKeys: false,
  };
}

export function AdminR2Config() {
  const confirm = useConfirm();
  const [config, setConfig] = useState<AkspenR2Config | null>(null);
  const [loadState, setLoadState] = useState<
    "loading" | "ready" | "error" | "terlarang"
  >("loading");
  const [msg, setMsg] = useState("");
  const [msgKind, setMsgKind] = useState<"success" | "error" | "info">(
    "info",
  );
  const [sheetOpen, setSheetOpen] = useState(false);
  const [form, setForm] = useState<R2Form | null>(null);
  const [formAwal, setFormAwal] = useState("");
  const [formError, setFormError] = useState("");
  const [busy, setBusy] = useState(false);
  // Migrasi gambar lama: status referensi lokal + laporan hasil.
  // localRefs null = belum diketahui (belum termuat / 503).
  const [migrateStatus, setMigrateStatus] = useState<{
    configured: boolean;
    localRefs: number | null;
  } | null>(null);
  const [migrateLoad, setMigrateLoad] = useState<
    "loading" | "ready" | "error"
  >("loading");
  const [migrateBusy, setMigrateBusy] = useState<"" | "cek" | "jalan">("");
  // Kunci sinkron anti dobel klik: state busy baru berubah
  // sesudah render/konfirmasi, ref menutup celah klik kedua
  // yang masuk sebelum itu (termasuk selama dialog konfirmasi).
  const migrateLockRef = useRef(false);
  const [migrateReport, setMigrateReport] =
    useState<AkspenR2MigrateReport | null>(null);
  const [migrateMsg, setMigrateMsg] = useState("");
  const [migrateMsgKind, setMigrateMsgKind] = useState<
    "success" | "error" | "info"
  >("info");

  const applyConfig = useCallback((raw: unknown): boolean => {
    const next = normalizeAkspenR2Config(raw);
    if (!next) return false;
    setConfig(next);
    setLoadState("ready");
    return true;
  }, []);

  const loadConfig = useCallback(() => {
    setLoadState("loading");
    authFetch<unknown>("/api/v1/admin/akspen-r2-config")
      .then((d) => {
        if (!applyConfig(d)) {
          setLoadState("error");
          setMsgKind("error");
          setMsg(
            "Konfigurasi penyimpanan gambar belum bisa dimuat. Form tidak dibuka supaya konfigurasi asli tidak tertimpa.",
          );
          return;
        }
        setMsg("");
      })
      .catch((err) => {
        if (
          err instanceof ApiError &&
          (err.status === 401 || err.status === 403)
        ) {
          setLoadState("terlarang");
          setMsgKind("error");
          setMsg("Penyimpanan Gambar (R2) hanya untuk Super User.");
        } else {
          setLoadState("error");
          setMsgKind("error");
          setMsg(
            "Konfigurasi penyimpanan gambar belum bisa dimuat. Form tidak dibuka supaya konfigurasi asli tidak tertimpa.",
          );
        }
      });
  }, [applyConfig]);
  useEffect(() => {
    loadConfig();
  }, [loadConfig]);

  // GET status migrasi mentah; dipakai muat awal dan tiap
  // batch loop (tanpa mengedipkan status loading panel).
  const fetchMigrateStatus = useCallback(async () => {
    const d = await authFetch<unknown>(
      "/api/v1/admin/akspen-r2-migrate",
    );
    return normalizeAkspenR2MigrateStatus(d);
  }, []);

  const loadMigrate = useCallback(() => {
    setMigrateLoad("loading");
    fetchMigrateStatus()
      .then((status) => {
        if (!status) {
          setMigrateLoad("error");
          return;
        }
        setMigrateStatus(status);
        setMigrateLoad("ready");
      })
      .catch((err) => {
        // Belum terkonfigurasi bisa dijawab 503: itu status
        // sah (tombol mati + penjelasan), bukan gagal muat.
        if (
          err instanceof ApiError &&
          err.code === "image_storage_not_configured"
        ) {
          setMigrateStatus({ configured: false, localRefs: null });
          setMigrateLoad("ready");
          return;
        }
        setMigrateLoad("error");
      });
  }, [fetchMigrateStatus]);
  useEffect(() => {
    loadMigrate();
  }, [loadMigrate]);

  const migrateConfigured =
    migrateStatus?.configured === true && config?.configured !== false;

  const runMigrate = async (dryRun: boolean) => {
    // Anti dobel klik: kunci ref sinkron + state busy, satu
    // cek/migrasi (termasuk seluruh loop batch) dalam satu waktu.
    if (
      migrateLockRef.current ||
      migrateBusy ||
      migrateLoad !== "ready" ||
      !migrateConfigured
    ) {
      return;
    }
    migrateLockRef.current = true;
    // Laporan akumulasi loop; di luar try supaya pesan error
    // di tengah loop tetap bisa menyebut kemajuan yang sah.
    let migrateTotal: AkspenR2MigrateReport | null = null;
    try {
      if (!dryRun) {
        const ok = await confirm(
          "Gambar lama disalin dulu ke R2 dan diverifikasi, baru referensinya diganti ke alamat R2. File lokal lama tidak dihapus, jadi gambar tetap aman kalau ada yang gagal di tengah. Backend memproses maksimal 50 referensi sekali jalan, jadi panel mengulang otomatis per batch sampai habis; jangan tutup halaman ini selama migrasi berjalan. Lanjut migrasi sekarang?",
          {
            title: "Migrasi Gambar Lama ke R2?",
            confirmLabel: "Migrasi Sekarang",
          },
        );
        if (!ok) return;
      }
      // Loading bertahan dari batch pertama sampai loop berhenti.
      setMigrateBusy(dryRun ? "cek" : "jalan");
      setMigrateMsg("");

      if (dryRun) {
        // Cek Dulu tetap sekali POST, tidak ikut loop.
        const d = await authFetch<unknown>(
          "/api/v1/admin/akspen-r2-migrate",
          {
            method: "POST",
            body: JSON.stringify({ dry_run: true }),
          },
        );
        const report = normalizeAkspenR2MigrateReport(d);
        if (!report) {
          setMigrateMsgKind("error");
          setMigrateMsg(
            "Cek selesai diproses, tapi laporannya belum bisa dibaca. Muat ulang statusnya untuk melihat sisa referensi lokal.",
          );
          return;
        }
        setMigrateReport(report);
        setMigrateMsgKind(report.failed > 0 ? "info" : "success");
        setMigrateMsg(
          "Cek selesai. Belum ada gambar yang disalin atau referensi yang diganti.",
        );
        return;
      }

      // Migrasi beneran: loop batch maks 50 referensi/POST
      // sampai sisa lokal 0, batch tanpa salinan, atau batas
      // aman AKSPEN_R2_MIGRATE_MAX_BATCHES batch per klik.
      for (
        let batchesRun = 1;
        batchesRun <= AKSPEN_R2_MIGRATE_MAX_BATCHES;
        batchesRun++
      ) {
        const d = await authFetch<unknown>(
          "/api/v1/admin/akspen-r2-migrate",
          {
            method: "POST",
            body: JSON.stringify({ dry_run: false }),
          },
        );
        const batch = normalizeAkspenR2MigrateReport(d);
        if (!batch) {
          setMigrateMsgKind("error");
          setMigrateMsg(
            migrateTotal
              ? "Migrasi berhenti di tengah: laporan batch terakhir belum bisa dibaca. Batch sebelumnya tetap tercatat di laporan di bawah; muat ulang statusnya lalu jalankan migrasi lagi untuk melanjutkan."
              : "Migrasi selesai diproses, tapi laporannya belum bisa dibaca. Muat ulang statusnya untuk melihat sisa referensi lokal.",
          );
          return;
        }
        migrateTotal = addAkspenR2MigrateReport(migrateTotal, batch);
        setMigrateReport(migrateTotal);

        // Cek sisa referensi lokal sesudah tiap batch.
        let status: Awaited<ReturnType<typeof fetchMigrateStatus>>;
        try {
          status = await fetchMigrateStatus();
        } catch (err) {
          if (
            err instanceof ApiError &&
            err.code === "image_storage_not_configured"
          ) {
            setMigrateStatus({ configured: false, localRefs: null });
            setMigrateLoad("ready");
            setMigrateMsgKind("error");
            setMigrateMsg(
              `${akspenR2MigrateErrorMessage(err)} Batch yang sudah selesai tetap tercatat di laporan di bawah.`,
            );
            return;
          }
          setMigrateLoad("error");
          setMigrateMsgKind("error");
          setMigrateMsg(
            "Migrasi berhenti di tengah: sisa referensi lokal belum bisa dicek. Batch yang sudah selesai tetap tercatat di laporan di bawah; muat ulang statusnya lalu jalankan migrasi lagi untuk melanjutkan.",
          );
          return;
        }
        if (!status) {
          setMigrateLoad("error");
          setMigrateMsgKind("error");
          setMigrateMsg(
            "Migrasi berhenti di tengah: status sisa referensi lokal belum bisa dibaca. Batch yang sudah selesai tetap tercatat di laporan di bawah; muat ulang statusnya lalu jalankan migrasi lagi untuk melanjutkan.",
          );
          return;
        }
        if (!status.configured) {
          setMigrateStatus({ configured: false, localRefs: null });
          setMigrateLoad("ready");
          setMigrateMsgKind("error");
          setMigrateMsg(
            "Penyimpanan gambar belum terkonfigurasi. Isi Account ID, Access Key, dan Secret R2 dulu, lalu coba lagi. Batch yang sudah selesai tetap tercatat di laporan di bawah.",
          );
          return;
        }
        setMigrateStatus(status);
        setMigrateLoad("ready");

        const step = akspenR2MigrateLoopStep({
          batchCopied: batch.copied,
          localRefs: status.localRefs,
          batchesRun,
        });
        if (step === "lanjut") {
          setMigrateMsgKind("info");
          setMigrateMsg(
            `Memigrasi… batch ${batchesRun} selesai, total ${migrateTotal.copied} gambar disalin. Sisa referensi lokal: ${status.localRefs}. Melanjutkan batch berikutnya, jangan tutup halaman ini.`,
          );
          continue;
        }
        if (step === "selesai") {
          setMigrateMsgKind(migrateTotal.failed > 0 ? "info" : "success");
          setMigrateMsg(
            migrateTotal.failed > 0
              ? "Migrasi selesai dan tidak ada referensi lokal tersisa, tapi ada kegagalan tercatat di laporan. File lokal lama tetap disimpan."
              : "Migrasi selesai. Referensi gambar sudah memakai alamat R2; file lokal lama tetap disimpan.",
          );
          return;
        }
        if (step === "berhenti-tanpa-salinan") {
          // copied 0 tapi sisa masih ada: referensi tersisa
          // kemungkinan gagal permanen, loop dihentikan.
          setMigrateMsgKind("info");
          setMigrateMsg(
            migrateTotal.error === "r2_accessdenied"
              ? "Migrasi ditolak R2 (AccessDenied): token R2 yang terpasang hanya bisa membaca. Buat token baru di Cloudflare R2 dengan izin Object Read & Write untuk bucket akspen, isi Access Key + Secret barunya di konfigurasi di atas, lalu jalankan migrasi lagi. Referensi gambar tetap memakai file lokal lama, tidak ada yang hilang."
              : `Migrasi berhenti: batch terakhir tidak ada gambar yang berhasil disalin, jadi ${status.localRefs} referensi lokal tersisa kemungkinan gagal permanen (misalnya file lokalnya hilang atau rusak). Referensi itu tetap memakai file lokal lama; periksa file-nya lalu jalankan migrasi lagi.`,
          );
          return;
        }
        // step === "batas-batch"
        setMigrateMsgKind("info");
        setMigrateMsg(
          `Migrasi berhenti di batas aman ${AKSPEN_R2_MIGRATE_MAX_BATCHES} batch untuk sekali klik, masih ada ${status.localRefs} referensi lokal tersisa. Tekan Migrasi Sekarang lagi untuk melanjutkan batch berikutnya.`,
        );
        return;
      }
    } catch (err) {
      if (
        err instanceof ApiError &&
        err.code === "image_storage_not_configured"
      ) {
        setMigrateStatus({ configured: false, localRefs: null });
      }
      setMigrateMsgKind("error");
      setMigrateMsg(
        migrateTotal
          ? `${akspenR2MigrateErrorMessage(err)} Batch yang sudah selesai tetap tercatat di laporan di bawah; sisa referensi bisa dimigrasi ulang.`
          : akspenR2MigrateErrorMessage(err),
      );
    } finally {
      setMigrateBusy("");
      migrateLockRef.current = false;
    }
  };

  const openSheet = () => {
    // Jangan pernah buka form sebelum konfigurasi asli termuat.
    if (loadState !== "ready" || !config) return;
    const awal = formFromConfig(config);
    setForm(awal);
    setFormAwal(JSON.stringify(awal));
    setFormError("");
    setSheetOpen(true);
  };

  const save = async () => {
    if (busy || !form || loadState !== "ready") return;
    const invalid = validateAkspenR2ConfigInput(form);
    if (invalid) {
      setFormError(invalid);
      return;
    }
    if (form.clearKeys) {
      const ok = await confirm(
        "Access Key dan Secret yang tersimpan akan dihapus. Unggah gambar bab berhenti dan unggahan gambar lain kembali disimpan lokal sampai key baru diisi. Lanjut?",
        {
          title: "Hapus Key R2?",
          destructive: true,
          confirmLabel: "Hapus Key",
        },
      );
      if (!ok) return;
    }
    setBusy(true);
    setFormError("");
    try {
      const d = await authFetch<unknown>(
        "/api/v1/admin/akspen-r2-config",
        {
          method: "PUT",
          body: JSON.stringify(buildAkspenR2ConfigPayload(form)),
        },
      );
      // Muat ulang dari respons PUT; bila respons tidak membawa
      // config, ambil ulang lewat GET supaya status key terbaru
      // yang tampil, bukan tebakan lokal.
      if (!applyConfig(d)) {
        const fresh = await authFetch<unknown>(
          "/api/v1/admin/akspen-r2-config",
        ).catch(() => null);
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
        form.clearKeys
          ? "Key R2 dihapus. Unggah gambar bab berhenti dan unggahan lain kembali lokal sampai key baru diisi."
          : "Penyimpanan gambar tersimpan. Key tidak ditampilkan lagi.",
      );
      // Status migrasi ikut berubah (terkonfigurasi / tidak).
      loadMigrate();
    } catch (err) {
      setFormError(
        err instanceof ApiError &&
          (err.status === 401 || err.status === 403)
          ? "Penyimpanan Gambar (R2) hanya untuk Super User."
          : err instanceof ApiError &&
              err.message &&
              !/^[a-z0-9_]+$/.test(err.message)
            ? err.message
            : "Gagal menyimpan konfigurasi penyimpanan gambar. Coba lagi.",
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
        : config.configured
          ? {
              label: "Terkonfigurasi",
              className:
                "bg-success-soft text-success dark:bg-success/15 dark:text-success-bright",
            }
          : {
              label: "Belum terkonfigurasi",
              className:
                "bg-warning-soft text-warning dark:bg-warning/15 dark:text-warning-bright",
            };

  const keyPlaceholder = (configured: boolean, label: string) =>
    configured
      ? "Sudah terisi — kosongkan bila tidak diganti"
      : `Tempel ${label}`;

  return (
    <section className={card}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 className={title}>Penyimpanan Gambar (R2)</h2>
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
        Semua gambar unggahan (cover novel, materi, hero,
        pengumuman, avatar, dan gambar dalam bab) disimpan di
        Cloudflare R2
        {loadState === "ready" && config
          ? ` (bucket ${config.bucket}, tampil dari ${config.publicBaseUrl})`
          : ""}
        {" "}bila terkonfigurasi; bila belum, unggahan selain
        gambar bab tetap disimpan lokal. Key hanya bisa diganti,
        tidak pernah ditampilkan lagi.
      </p>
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
            Atur Penyimpanan Gambar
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
      )}

      {loadState === "terlarang" ? null : (
        <div className="mt-6 border-t border-ink/10 pt-5 dark:border-white/10">
          <h3 className="font-reader text-[18px] font-bold leading-tight text-ink dark:text-white">
            Migrasi Gambar Lama
          </h3>
          <p className={desc}>
            Pindahkan gambar lama yang masih tersimpan lokal ke
            R2. File disalin dan diverifikasi dulu, baru
            referensinya diganti; file lokal lama tidak dihapus.
            Bila referensi lokal lebih dari 50, migrasi berjalan
            beberapa batch otomatis sampai habis.
          </p>
          <p
            role="status"
            className="mt-3 text-sm font-semibold leading-6 text-ink/75 dark:text-white/80"
          >
            {migrateLoad === "loading"
              ? "Memuat status migrasi…"
              : migrateLoad === "error"
                ? "Status migrasi belum bisa dimuat."
                : !migrateConfigured
                  ? "Penyimpanan gambar belum terkonfigurasi. Isi Account ID, Access Key, dan Secret R2 dulu lewat Atur Penyimpanan Gambar, baru migrasi bisa dijalankan."
                  : migrateStatus?.localRefs === null ||
                      migrateStatus?.localRefs === undefined
                    ? "Status referensi gambar lokal belum diketahui."
                    : migrateStatus.localRefs === 0
                      ? "Tidak ada referensi gambar lokal tersisa. Semua gambar sudah memakai R2."
                      : `Referensi gambar lokal tersisa: ${migrateStatus.localRefs}`}
          </p>
          {migrateMsg ? (
            <p
              role={migrateMsgKind === "error" ? "alert" : "status"}
              className={`mt-3 rounded-2xl px-4 py-3 text-sm font-semibold leading-6 ${
                migrateMsgKind === "success"
                  ? "bg-success-soft text-success dark:bg-success/15 dark:text-success-bright"
                  : migrateMsgKind === "error"
                    ? "bg-danger-soft text-danger dark:bg-danger/15 dark:text-danger-bright"
                    : "bg-ice-soft/70 text-ink/75 dark:bg-white/[0.07] dark:text-white/80"
              }`}
            >
              {migrateMsg}
            </p>
          ) : null}
          {migrateReport ? (
            <div className="mt-3">
              <p className="text-sm font-bold text-ink dark:text-white">
                {migrateReport.dryRun
                  ? "Laporan cek (dry-run, belum ada yang diubah)"
                  : "Laporan migrasi"}
              </p>
              <dl className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-5">
                {(
                  [
                    ["Dipindai", migrateReport.scanned],
                    ["Disalin", migrateReport.copied],
                    ["Referensi diganti", migrateReport.updated],
                    ["Dilewati", migrateReport.skipped],
                    ["Gagal", migrateReport.failed],
                  ] as const
                ).map(([label, value]) => (
                  <div
                    key={label}
                    className="rounded-2xl bg-ink/[0.04] px-3 py-2.5 dark:bg-white/[0.06]"
                  >
                    <dt className="text-[12px] font-semibold text-ink/55 dark:text-white/55">
                      {label}
                    </dt>
                    <dd className="mt-0.5 text-lg font-bold leading-none text-ink dark:text-white">
                      {value}
                    </dd>
                  </div>
                ))}
              </dl>
            </div>
          ) : null}
          <div className="mt-4 flex flex-wrap gap-2">
            <button
              type="button"
              disabled={
                migrateLoad !== "ready" ||
                !migrateConfigured ||
                migrateBusy !== ""
              }
              title={
                !migrateConfigured
                  ? "Isi keys R2 dulu"
                  : undefined
              }
              className="aks-btn-secondary min-h-[48px] disabled:opacity-60"
              onClick={() => void runMigrate(true)}
            >
              {migrateBusy === "cek" ? "Mengecek…" : "Cek Dulu"}
            </button>
            <button
              type="button"
              disabled={
                migrateLoad !== "ready" ||
                !migrateConfigured ||
                migrateBusy !== ""
              }
              title={
                !migrateConfigured
                  ? "Isi keys R2 dulu"
                  : undefined
              }
              className="aks-btn-primary min-h-[48px] shadow-lift disabled:opacity-60"
              onClick={() => void runMigrate(false)}
            >
              {migrateBusy === "jalan"
                ? "Memigrasi…"
                : "Migrasi Sekarang"}
            </button>
            {migrateLoad === "error" ? (
              <button
                type="button"
                className="aks-btn-ghost min-h-[48px]"
                onClick={loadMigrate}
              >
                Muat Ulang Status
              </button>
            ) : null}
          </div>
        </div>
      )}

      <AdminSheet
        open={sheetOpen}
        title="Penyimpanan Gambar (R2)"
        subtitle="Semua gambar unggahan di Cloudflare R2. Key kosong = pertahankan yang lama."
        dirty={form !== null && JSON.stringify(form) !== formAwal}
        closeDisabled={busy}
        onClose={() => setSheetOpen(false)}
      >
        {sheetOpen && form && config ? (
          <>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block">
                <span className="aks-label">Account ID Cloudflare</span>
                <input
                  className="aks-input mt-1.5 w-full"
                  value={form.accountId}
                  autoComplete="off"
                  spellCheck={false}
                  onChange={(e) =>
                    setForm({ ...form, accountId: e.target.value })
                  }
                />
              </label>
              <label className="block">
                <span className="aks-label">Bucket</span>
                <input
                  className="aks-input mt-1.5 w-full"
                  value={form.bucket}
                  placeholder="akspen"
                  autoComplete="off"
                  spellCheck={false}
                  onChange={(e) =>
                    setForm({ ...form, bucket: e.target.value })
                  }
                />
              </label>
              <label className="block sm:col-span-2">
                <span className="aks-label">Domain publik</span>
                <input
                  className="aks-input mt-1.5 w-full"
                  value={form.publicBaseUrl}
                  placeholder="https://media.akspenrusa.my.id"
                  inputMode="url"
                  autoComplete="off"
                  spellCheck={false}
                  onChange={(e) =>
                    setForm({ ...form, publicBaseUrl: e.target.value })
                  }
                />
              </label>
              <label className="block">
                <span className="aks-label">
                  {`Access Key ID ${
                    config.accessKeyConfigured
                      ? "(sudah terisi)"
                      : "(belum terisi)"
                  }`}
                </span>
                <input
                  className="aks-input mt-1.5 w-full disabled:opacity-50"
                  type="password"
                  autoComplete="new-password"
                  disabled={form.clearKeys}
                  placeholder={keyPlaceholder(
                    config.accessKeyConfigured,
                    "Access Key ID",
                  )}
                  value={form.accessKeyId}
                  onChange={(e) =>
                    setForm({ ...form, accessKeyId: e.target.value })
                  }
                />
              </label>
              <label className="block">
                <span className="aks-label">
                  {`Secret Access Key ${
                    config.secretKeyConfigured
                      ? "(sudah terisi)"
                      : "(belum terisi)"
                  }`}
                </span>
                <input
                  className="aks-input mt-1.5 w-full disabled:opacity-50"
                  type="password"
                  autoComplete="new-password"
                  disabled={form.clearKeys}
                  placeholder={keyPlaceholder(
                    config.secretKeyConfigured,
                    "Secret Access Key",
                  )}
                  value={form.secretAccessKey}
                  onChange={(e) =>
                    setForm({ ...form, secretAccessKey: e.target.value })
                  }
                />
              </label>
            </div>
            {config.accessKeyConfigured || config.secretKeyConfigured ? (
              <label className="mt-4 flex min-h-[44px] cursor-pointer items-center gap-2.5 rounded-2xl bg-danger-soft px-3.5 py-2.5 text-sm font-semibold text-danger dark:bg-danger/15 dark:text-danger-bright">
                <input
                  type="checkbox"
                  checked={form.clearKeys}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      clearKeys: e.target.checked,
                      // Hapus vs ganti tidak boleh jalan bareng.
                      accessKeyId: e.target.checked
                        ? ""
                        : form.accessKeyId,
                      secretAccessKey: e.target.checked
                        ? ""
                        : form.secretAccessKey,
                    })
                  }
                />
                Hapus Access Key &amp; Secret yang tersimpan
              </label>
            ) : null}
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
