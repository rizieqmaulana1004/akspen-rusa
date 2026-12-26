"use client";

// Section Kode Akses di Panel Admin (/admin#kode-akses):
// admin membuat kode pendaftaran untuk dibagikan ke grup
// WhatsApp, menyalinnya, menonaktifkan/mengaktifkan, menghapus,
// dan melihat siapa saja yang sudah memakai tiap kode.
// Plaintext kode hanya muncul sekali dari respons buat kode;
// daftar dari server termasker (label + hint), jadi tombol Salin
// hanya ada untuk kode yang baru dibuat di sesi ini dan
// plaintext-nya disimpan terpisah per id (muat ulang daftar /
// respons PATCH tidak menimpanya).
// Pendaftaran publik (/register) wajib mengisi kode ini
// (access_code ke POST /api/v1/auth/register).
//
// API: GET/POST/PATCH/DELETE /api/v1/admin/akspen-access-codes
// lewat lib/akspenAccessCodesApi (bentuk respons dibaca fleksibel
// di sana karena backend-nya dibuat paralel).

import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError } from "@/lib/api";
import {
  akspenAccessCodeStatus,
  akspenAccessCodeTitle,
  isValidNewAkspenAccessCode,
  mergeAkspenAccessCodePatch,
  type AkspenAccessCode,
  type AkspenAccessCodeStatus,
} from "@/lib/akspenAccessCodes";
import {
  adminCreateAkspenAccessCode,
  adminDeleteAkspenAccessCode,
  adminListAkspenAccessCodes,
  adminSetAkspenAccessCodeActive,
} from "@/lib/akspenAccessCodesApi";
import { useConfirm } from "@/components/ConfirmDialog";
import { AdminSelect } from "@/components/AdminUi";
import { AdminList } from "@/components/AdminList";

type BatasMode = "sekali" | "jumlah" | "tanpa";
type MasaMode = "tidak" | "1" | "7" | "30" | "tanggal";

const STATUS_LABEL: Record<AkspenAccessCodeStatus, string> = {
  aktif: "Aktif",
  nonaktif: "Nonaktif",
  kedaluwarsa: "Kedaluwarsa",
  habis: "Habis",
};

function formatTanggal(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat("id-ID", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

/** Pesan server ditampilkan apa adanya bila ada; selain itu
 *  kalimat cadangan yang menyebut aksinya gagal. */
function pesanError(err: unknown, cadangan: string): string {
  if (err instanceof ApiError && err.message && err.message !== err.code) {
    return err.message;
  }
  if (err instanceof TypeError) {
    return "Tidak dapat terhubung ke server. Periksa koneksimu lalu coba lagi.";
  }
  return cadangan;
}

async function salinTeks(teks: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(teks);
    return true;
  } catch {
    // Clipboard API tidak ada/ditolak (mis. bukan secure context):
    // fallback textarea tersembunyi + execCommand.
    try {
      const area = document.createElement("textarea");
      area.value = teks;
      area.style.position = "fixed";
      area.style.opacity = "0";
      document.body.appendChild(area);
      area.select();
      const ok = document.execCommand("copy");
      area.remove();
      return ok;
    } catch {
      return false;
    }
  }
}

export function AdminAccessCodes() {
  const confirm = useConfirm();
  const [codes, setCodes] = useState<AkspenAccessCode[] | null>(null);
  const [loadError, setLoadError] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busyId, setBusyId] = useState("");
  const [tersalinId, setTersalinId] = useState("");
  // Plaintext kode yang baru dibuat di sesi ini, per id. Di luar
  // daftar `codes` supaya muat ulang/PATCH (termasker) tidak
  // menimpanya; hilang saat halaman ditutup, sesuai server yang
  // hanya menyimpan hash.
  const [plaintextSesi, setPlaintextSesi] = useState<Record<string, string>>(
    {},
  );
  const salinTimer = useRef<number | null>(null);

  // Form buat kode.
  const [kodeKhusus, setKodeKhusus] = useState("");
  const [label, setLabel] = useState("");
  const [batasMode, setBatasMode] = useState<BatasMode>("sekali");
  const [jumlah, setJumlah] = useState("10");
  const [masaMode, setMasaMode] = useState<MasaMode>("7");
  const [tanggal, setTanggal] = useState("");
  const [formError, setFormError] = useState("");
  const [membuat, setMembuat] = useState(false);
  const [kodeBaruId, setKodeBaruId] = useState("");

  const muat = useCallback(async () => {
    setLoadError("");
    try {
      setCodes(await adminListAkspenAccessCodes());
    } catch (err) {
      setCodes([]);
      setLoadError(
        pesanError(err, "Daftar kode akses belum bisa dimuat. Coba lagi."),
      );
    }
  }, []);

  useEffect(() => {
    void muat();
  }, [muat]);

  useEffect(
    () => () => {
      if (salinTimer.current !== null) {
        window.clearTimeout(salinTimer.current);
      }
    },
    [],
  );

  async function buatKode(e: React.FormEvent) {
    e.preventDefault();
    setFormError("");
    setError("");
    setNotice("");
    let maxUses: number | null;
    if (batasMode === "sekali") {
      maxUses = 1;
    } else if (batasMode === "tanpa") {
      maxUses = null;
    } else {
      const parsed = Number.parseInt(jumlah, 10);
      if (!Number.isFinite(parsed) || parsed < 1) {
        setFormError("Batas pakai harus angka minimal 1.");
        return;
      }
      maxUses = parsed;
    }
    let expiresAt: string | null = null;
    if (masaMode === "tanggal") {
      if (!tanggal) {
        setFormError("Pilih tanggal kedaluwarsa dulu.");
        return;
      }
      const date = new Date(tanggal);
      if (Number.isNaN(date.getTime()) || date.getTime() <= Date.now()) {
        setFormError("Tanggal kedaluwarsa harus di masa depan.");
        return;
      }
      expiresAt = date.toISOString();
    } else if (masaMode !== "tidak") {
      const hari = Number.parseInt(masaMode, 10);
      expiresAt = new Date(Date.now() + hari * 24 * 60 * 60 * 1000).toISOString();
    }
    const kodePilihan = kodeKhusus.trim();
    if (kodePilihan && !isValidNewAkspenAccessCode(kodePilihan)) {
      setFormError(
        "Kode khusus harus 8\u201364 karakter: huruf, angka, strip, atau garis bawah, diawali huruf/angka.",
      );
      return;
    }
    setMembuat(true);
    try {
      const created = await adminCreateAkspenAccessCode({
        code: kodePilihan || undefined,
        label: label.trim(),
        maxUses,
        expiresAt,
      });
      setLabel("");
      setKodeKhusus("");
      if (created && created.plaintextCode) {
        setPlaintextSesi((prev) => ({
          ...prev,
          [created.id]: created.plaintextCode,
        }));
        setCodes((prev) => [
          created,
          ...(prev ?? []).filter((c) => c.id !== created.id),
        ]);
        setKodeBaruId(created.id);
        setNotice(
          `Kode akses ${created.plaintextCode} berhasil dibuat. Salin sekarang lalu bagikan ke grup WhatsApp \u2014 kode asli tidak bisa ditampilkan lagi setelah ini.`,
        );
      } else {
        // Respons tanpa kode terbaca: muat ulang daftar dari server.
        await muat();
        setNotice("Kode akses berhasil dibuat.");
      }
    } catch (err) {
      setFormError(pesanError(err, "Kode akses gagal dibuat. Coba lagi."));
    } finally {
      setMembuat(false);
    }
  }

  async function salin(item: AkspenAccessCode) {
    const plaintext = plaintextSesi[item.id] || item.plaintextCode;
    if (!plaintext) return;
    setError("");
    if (await salinTeks(plaintext)) {
      setTersalinId(item.id);
      if (salinTimer.current !== null) {
        window.clearTimeout(salinTimer.current);
      }
      salinTimer.current = window.setTimeout(() => setTersalinId(""), 2000);
    } else {
      setError(`Kode ${plaintext} gagal disalin otomatis. Salin manual ya.`);
    }
  }

  async function ubahAktif(item: AkspenAccessCode) {
    const next = !item.isActive;
    setBusyId(item.id);
    setError("");
    setNotice("");
    try {
      const updated = await adminSetAkspenAccessCodeActive(item.id, next);
      // Respons PATCH termasker: gabung tanpa menimpa plaintext
      // sesi ini (plaintextSesi terpisah, tidak tersentuh).
      setCodes((prev) =>
        (prev ?? []).map((c) =>
          c.id === item.id ? mergeAkspenAccessCodePatch(c, updated, next) : c,
        ),
      );
      const judul = akspenAccessCodeTitle(item, plaintextSesi[item.id]);
      setNotice(
        next
          ? `Kode ${judul} diaktifkan lagi.`
          : `Kode ${judul} dinonaktifkan. Kode ini tidak bisa dipakai daftar.`,
      );
    } catch (err) {
      setError(
        pesanError(
          err,
          `Kode ${akspenAccessCodeTitle(item, plaintextSesi[item.id])} gagal ${next ? "diaktifkan" : "dinonaktifkan"}.`,
        ),
      );
    } finally {
      setBusyId("");
    }
  }

  async function hapus(item: AkspenAccessCode) {
    const judul = akspenAccessCodeTitle(item, plaintextSesi[item.id]);
    const ok = await confirm(
      `Hapus kode akses ${judul}? Kode yang sudah dibagikan tidak akan bisa dipakai lagi.`,
      { title: "Hapus Kode Akses?", destructive: true, confirmLabel: "Hapus" },
    );
    if (!ok) return;
    setBusyId(item.id);
    setError("");
    setNotice("");
    try {
      await adminDeleteAkspenAccessCode(item.id);
      setCodes((prev) => (prev ?? []).filter((c) => c.id !== item.id));
      setPlaintextSesi((prev) => {
        const sisa = { ...prev };
        delete sisa[item.id];
        return sisa;
      });
      setNotice(`Kode ${judul} sudah dihapus.`);
    } catch (err) {
      setError(pesanError(err, `Kode ${judul} gagal dihapus.`));
    } finally {
      setBusyId("");
    }
  }


  return (
    <div className="space-y-4">
      <section
        aria-labelledby="buat-kode-akses"
        className="aks-admin-glass aks-admin-card rounded-[24px] p-4 sm:p-6"
      >
        <h2
          id="buat-kode-akses"
          className="font-reader text-[22px] font-bold leading-tight text-ink dark:text-white"
        >
          Buat Kode Akses
        </h2>
        <span aria-hidden="true" className="mt-2 block h-[3px] w-12 rounded-full bg-ice" />
        <p className="mt-2.5 line-clamp-2 text-sm leading-6 text-ink/65 dark:text-white/65">
          Buat kode, salin, lalu bagikan ke grup WhatsApp. Kode asli
          hanya tampil sekali saat dibuat.
        </p>

        <form onSubmit={buatKode} className="mt-5 space-y-5" noValidate>
          <div>
            <label htmlFor="kode-khusus" className="aks-label">
              Kode khusus (opsional)
            </label>
            <input
              id="kode-khusus"
              type="text"
              maxLength={64}
              autoCapitalize="characters"
              autoCorrect="off"
              spellCheck={false}
              placeholder="Kosongkan untuk dibuatkan otomatis"
              value={kodeKhusus}
              onChange={(e) => setKodeKhusus(e.target.value)}
              className="aks-input"
            />
            <p className="aks-meta mt-1.5">
              Bila diisi, kode baru minimal 8 karakter (maksimal 64):
              huruf, angka, strip, atau garis bawah.
            </p>
          </div>

          <div>
            <label htmlFor="kode-label" className="aks-label">
              Label
            </label>
            <input
              id="kode-label"
              type="text"
              maxLength={80}
              placeholder="Contoh: Grup WA Januari, Kelas Deskripsi"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              className="aks-input"
            />
            <p className="aks-meta mt-1.5">
              Catatan untuk admin saja, tidak tampil ke calon member.
            </p>
          </div>

          <fieldset>
            <legend className="aks-label">Batas pakai</legend>
            <div className="mt-2 flex flex-wrap gap-2" role="group" aria-label="Batas pakai">
              {(
                [
                  { id: "sekali", label: "Sekali pakai" },
                  { id: "jumlah", label: "Batas jumlah" },
                  { id: "tanpa", label: "Tanpa batas" },
                ] as { id: BatasMode; label: string }[]
              ).map((option) => (
                <button
                  key={option.id}
                  type="button"
                  aria-pressed={batasMode === option.id}
                  onClick={() => setBatasMode(option.id)}
                  className={`aks-pill ${batasMode === option.id ? "aks-pill-active" : ""}`}
                >
                  {option.label}
                </button>
              ))}
            </div>
            {batasMode === "jumlah" ? (
              <div className="aks-panel-in mt-3 max-w-[220px]">
                <label htmlFor="kode-jumlah" className="aks-label">
                  Maksimal dipakai (kali)
                </label>
                <input
                  id="kode-jumlah"
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={100000}
                  value={jumlah}
                  onChange={(e) => setJumlah(e.target.value)}
                  className="aks-input"
                />
              </div>
            ) : (
              <p className="aks-meta mt-2">
                {batasMode === "sekali"
                  ? "Kode hangus setelah dipakai satu akun. Paling aman untuk dibagikan per orang."
                  : "Kode bisa dipakai berapa kali pun sampai dinonaktifkan atau kedaluwarsa."}
              </p>
            )}
          </fieldset>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="kode-masa" className="aks-label">
                Kedaluwarsa
              </label>
              <AdminSelect
                id="kode-masa"
                ariaLabel="Kedaluwarsa"
                className="mt-1.5"
                value={masaMode}
                onChange={(v) => setMasaMode(v as MasaMode)}
                options={[
                  { value: "tidak", label: "Tidak kedaluwarsa" },
                  { value: "1", label: "1 hari" },
                  { value: "7", label: "7 hari" },
                  { value: "30", label: "30 hari" },
                  { value: "tanggal", label: "Tanggal tertentu" },
                ]}
              />
            </div>
            {masaMode === "tanggal" ? (
              <div className="aks-panel-in">
                <label htmlFor="kode-tanggal" className="aks-label">
                  Berlaku sampai
                </label>
                <input
                  id="kode-tanggal"
                  type="datetime-local"
                  value={tanggal}
                  onChange={(e) => setTanggal(e.target.value)}
                  className="aks-input"
                />
              </div>
            ) : null}
          </div>

          {formError ? (
            <p
              role="alert"
              className="aks-alert rounded-[16px] border border-danger/30 bg-danger-soft px-4 py-3 text-sm font-medium text-danger dark:border-danger-bright/30 dark:bg-danger/10 dark:text-danger-bright"
            >
              {formError}
            </p>
          ) : null}

          <button
            type="submit"
            disabled={membuat}
            className="aks-btn-primary w-full disabled:opacity-50 sm:w-auto"
          >
            {membuat ? "Membuat kode…" : "Buat Kode Akses"}
          </button>
        </form>
      </section>

      <section
        aria-labelledby="daftar-kode-akses"
        className="aks-admin-glass aks-admin-card rounded-[24px] p-4 sm:p-6"
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h2
              id="daftar-kode-akses"
              className="font-reader text-[22px] font-bold leading-tight text-ink dark:text-white"
            >
              Daftar Kode Akses
            </h2>
            <span aria-hidden="true" className="mt-2 block h-[3px] w-12 rounded-full bg-ice" />
            <p className="mt-2.5 line-clamp-2 text-sm leading-6 text-ink/65 dark:text-white/65">
              {codes === null
                ? "Memuat daftar kode…"
                : `${codes.length} kode terdaftar.`}
            </p>
          </div>
          <button
            type="button"
            onClick={() => void muat()}
            className="aks-btn-secondary aks-btn-sm shrink-0"
          >
            Muat Ulang
          </button>
        </div>

        {notice ? (
          <p
            role="status"
            className="aks-alert mt-4 rounded-[16px] border border-success/30 bg-success-soft px-4 py-3 text-sm font-medium text-success dark:border-success/30 dark:bg-success/10 dark:text-success-bright"
          >
            {notice}
          </p>
        ) : null}
        {error ? (
          <p
            role="alert"
            className="aks-alert mt-4 rounded-[16px] border border-danger/30 bg-danger-soft px-4 py-3 text-sm font-medium text-danger dark:border-danger-bright/30 dark:bg-danger/10 dark:text-danger-bright"
          >
            {error}
          </p>
        ) : null}

        {loadError && codes !== null && codes.length === 0 ? (
          <div className="mt-5 rounded-[20px] border border-danger/25 bg-danger-soft/60 px-4 py-5 text-center dark:border-danger-bright/25 dark:bg-danger/10">
            <p role="alert" className="text-sm font-medium text-danger dark:text-danger-bright">{loadError}</p>
            <button type="button" onClick={() => void muat()} className="aks-btn-secondary mt-3">Coba Lagi</button>
          </div>
        ) : (
          <div className="mt-5">
            <AdminList
              labelHeader="Kode Akses"
              searchPlaceholder="Cari label / hint kode…"
              filterLabel="Semua status"
              countLabel="kode"
              loading={codes === null}
              loadingText="Memuat daftar kode akses…"
              emptyText="Belum ada kode akses. Buat kode pertama di formulir di atas."
              defaultSort="urutan"
              items={(codes ?? []).map((item, idx) => {
                const status = akspenAccessCodeStatus(item);
                const busy = busyId === item.id;
                const plaintext = plaintextSesi[item.id] || item.plaintextCode;
                const judul = akspenAccessCodeTitle(item, plaintext);
                return {
                  id: item.id,
                  label: judul,
                  sublabel: [
                    item.label ? `Label: ${item.label}` : null,
                    STATUS_LABEL[status],
                    `Dipakai ${item.usedCount}${item.maxUses === null ? " kali" : `/${item.maxUses} kali`}`,
                    item.expiresAt ? `Kedaluwarsa ${formatTanggal(item.expiresAt)}` : "Tidak kedaluwarsa",
                  ].filter(Boolean).join(" · "),
                  // Cari label/hint/status (+ plaintext sesi ini);
                  // masker tidak dicari sebagai kode asli.
                  search: `${item.label} ${item.codeHint} ${plaintext} ${STATUS_LABEL[status]}`,
                  filter: STATUS_LABEL[status],
                  order: idx,
                  detailTitle: judul,
                  detailNode: (
                    <div className="space-y-3">
                      <dl className="space-y-3">
                        {([
                          [
                            "Kode",
                            plaintext
                              ? `${plaintext} (baru dibuat sesi ini; salin sekarang)`
                              : `${item.maskedCode} (termasker \u2014 kode asli tidak bisa ditampilkan lagi; buat kode baru bila hilang)`,
                          ],
                          ["Label", item.label],
                          ["Status", STATUS_LABEL[status] + (item.id === kodeBaruId ? " · Baru" : "")],
                          ["Dipakai", `${item.usedCount}${item.maxUses === null ? " kali, tanpa batas" : ` dari ${item.maxUses} kali`}`],
                          ["Kedaluwarsa", item.expiresAt ? formatTanggal(item.expiresAt) : "Tidak kedaluwarsa"],
                          ["Dibuat", item.createdAt ? formatTanggal(item.createdAt) + (item.createdByName ? ` oleh ${item.createdByName}` : "") : ""],
                        ] as [string, string][]).map(([k, v]) => (
                          <div key={k}><dt className="aks-label">{k}</dt>
                            <dd className="mt-0.5 break-words text-sm leading-6">{v || "—"}</dd></div>
                        ))}
                      </dl>
                      <div>
                        <h3 className="text-[13px] font-bold">Sudah dipakai oleh</h3>
                        {item.uses.length === 0 ? (
                          <p className="mt-1.5 text-sm leading-6 text-ink/60 dark:text-white/60">
                            {item.usedCount > 0
                              ? `Kode ini sudah dipakai ${item.usedCount} kali, tapi daftar pemakainya belum dikirim server.`
                              : "Belum ada yang memakai kode ini."}
                          </p>
                        ) : (
                          <ul className="mt-2 max-h-64 divide-y divide-ink/[0.06] overflow-y-auto overscroll-contain dark:divide-white/[0.06]">
                            {item.uses.map((use, index) => (
                              <li key={`${use.userId || use.username || use.email}-${index}`}
                                className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 py-2 text-sm">
                                <span className="min-w-0 break-all text-ink/70 dark:text-white/70">
                                  <strong className="font-semibold text-ink dark:text-white">{use.name}</strong>
                                  {[use.username && use.name !== `@${use.username}` ? `@${use.username}` : "", use.email]
                                    .filter(Boolean).map((bagian) => ` · ${bagian}`).join("")}
                                </span>
                                {use.usedAt ? (
                                  <span className="ml-auto shrink-0 text-[12px] text-ink/50 dark:text-white/50">{formatTanggal(use.usedAt)}</span>
                                ) : null}
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                    </div>
                  ),
                  actions: (
                    <>
                      {plaintext ? (
                        <button type="button" onClick={() => void salin(item)} className="aks-btn-ghost aks-btn-sm" aria-label={`Salin kode ${plaintext}`}>
                          {tersalinId === item.id ? "Tersalin" : "Salin"}
                        </button>
                      ) : null}
                      <button type="button" role="switch" aria-checked={item.isActive}
                        aria-label={`${item.isActive ? "Nonaktifkan" : "Aktifkan"} kode ${judul}`}
                        disabled={busy} onClick={() => void ubahAktif(item)}
                        className="relative h-11 w-14 shrink-0 rounded-full transition-colors disabled:opacity-50">
                        <span aria-hidden="true" className={`absolute inset-x-0 top-1/2 h-8 -translate-y-1/2 rounded-full transition-colors ${item.isActive ? "bg-ice-calm" : "bg-ink/15 dark:bg-white/15"}`} />
                        <span aria-hidden="true" className={`absolute top-1/2 h-6 w-6 -translate-y-1/2 rounded-full bg-white shadow transition-all ${item.isActive ? "left-7" : "left-1"}`} />
                      </button>
                      <button type="button" disabled={busy} onClick={() => void hapus(item)}
                        className="aks-btn-ghost aks-btn-sm text-danger" aria-label={`Hapus kode ${judul}`}>Hapus</button>
                    </>
                  ),
                };
              })}
            />
          </div>
        )}
      </section>
    </div>
  );
}
