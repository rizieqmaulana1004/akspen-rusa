"use client";

// Bikin akun langsung (Panel Admin, section Member dan Kode
// Akses): hanya tampil untuk Super User (role super_admin);
// Admin/Admin Utama/Member tidak melihat form ini sama sekali,
// dan server tetap menolak role lain di
// POST /api/v1/admin/users. Jalur ini untuk member yang
// dibantu dibuatkan akunnya oleh Super User, tanpa kode akses.

import { useEffect, useState, type FormEvent } from "react";
import { ApiError, checkUsernameAvailable } from "@/lib/api";
import {
  AKSPEN_ACCOUNT_ROLES,
  adminCreateAkspenAccount,
  type AkspenAccountRole,
} from "@/lib/akspenAdminUsers";
import { useAuth } from "@/lib/auth";
import { authErrorField } from "@/lib/authErrors";
import { AdminSheet } from "@/components/AdminUi";
import { useConfirm } from "@/components/ConfirmDialog";
import { PasswordInput } from "@/components/PasswordInput";
import {
  FULL_NAME_MAX,
  fullNameProblem,
  isValidUsername,
  normalizeUsername,
} from "@/lib/registerFlow";

type UsernameStatus = "idle" | "checking" | "available" | "taken" | "invalid";

interface FieldErrors {
  fullName?: string;
  username?: string;
  email?: string;
  password?: string;
}

function kataSandiAcak(): string {
  // Karakter tanpa yang mirip (0/O, 1/l/I) supaya gampang
  // dibacakan/diketik ulang dari WhatsApp.
  const huruf = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789";
  const acak = new Uint32Array(14);
  crypto.getRandomValues(acak);
  return Array.from(acak, (n) => huruf[n % huruf.length]).join("");
}

export function AdminCreateAccount({ onCreated }: { onCreated?: () => void }) {
  const [open, setOpen] = useState(false);
  const { user, loading } = useAuth();
  const [fullName, setFullName] = useState("");
  const [username, setUsername] = useState("");
  const [usernameStatus, setUsernameStatus] = useState<UsernameStatus>("idle");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [passwordTampil, setPasswordTampil] = useState(false);
  const [role, setRole] = useState<AkspenAccountRole>("member");
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [error, setError] = useState("");
  const confirm = useConfirm();
  const [notice, setNotice] = useState("");
  const [membuat, setMembuat] = useState(false);
  // Ringkasan akun baru buat disalin ke WhatsApp; berisi kata
  // sandi awal, jadi hanya tampil di sheet ini dan dibuang
  // saat sheet ditutup.
  const [ringkasan, setRingkasan] = useState("");
  const [tersalin, setTersalin] = useState(false);
  const formDirty = Boolean(fullName || username || email || password || role !== "member");

  useEffect(() => {
    const candidate = normalizeUsername(username);
    if (candidate === "") {
      setUsernameStatus("idle");
      return;
    }
    if (!isValidUsername(candidate)) {
      setUsernameStatus("invalid");
      return;
    }
    setUsernameStatus("checking");
    let cancelled = false;
    const timer = setTimeout(() => {
      checkUsernameAvailable(candidate)
        .then((available) => {
          if (!cancelled) setUsernameStatus(available ? "available" : "taken");
        })
        .catch(() => {
          if (!cancelled) setUsernameStatus("idle");
        });
    }, 450);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [username]);

  // Hanya Super User. Selama sesi belum termuat jangan tampilkan
  // apa pun supaya form tidak berkedip ke admin biasa.
  if (loading || user?.role !== "super_admin") return null;

  const roleAktif = AKSPEN_ACCOUNT_ROLES.find((r) => r.id === role);
  const clearField = (field: keyof FieldErrors) =>
    setFieldErrors((prev) => ({ ...prev, [field]: undefined }));

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError("");
    setNotice("");
    const errors: FieldErrors = {};
    if (fullNameProblem(fullName)) {
      errors.fullName = "Nama lengkap wajib diisi (minimal 2 karakter).";
    }
    if (!isValidUsername(username)) {
      errors.username =
        "Nama pengguna harus 3–30 karakter: huruf kecil, angka, atau garis bawah, diawali huruf.";
    } else if (usernameStatus === "taken") {
      errors.username = "Nama pengguna sudah dipakai. Pilih nama lain.";
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      errors.email = "Format email tidak valid.";
    }
    if (password.length < 8) {
      errors.password = "Kata sandi minimal 8 karakter.";
    } else if (password.length > 72) {
      errors.password = "Kata sandi maksimal 72 karakter.";
    }
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) return;
    // Konfirmasi Super User untuk role di atas member.
    if (role !== "member") {
      const ok = await confirm(
        `Buat akun ${fullName.trim()} (@${normalizeUsername(username)}) dengan role ${roleAktif?.label ?? role}? Role ini punya akses panel admin.`,
        { title: "Konfirmasi Role Admin?", confirmLabel: `Buat sebagai ${roleAktif?.label ?? role}` },
      );
      if (!ok) return;
    }

    setMembuat(true);
    try {
      const created = await adminCreateAkspenAccount({
        fullName,
        username,
        email,
        password,
        role,
      });
      const namaTampil = created?.username
        ? `@${created.username}`
        : `@${normalizeUsername(username)}`;
      setNotice(
        `Akun ${namaTampil} (${roleAktif?.label ?? role}) dibuat untuk ${fullName.trim()}. Salin ringkasannya, sampaikan lewat WhatsApp, dan minta dia mengganti kata sandi setelah masuk.`,
      );
      setRingkasan([
        "Akun AKSPEN RUSA kamu sudah dibuat.",
        `Nama: ${fullName.trim()}`,
        `Username: ${namaTampil}`,
        `Email: ${email.trim()}`,
        `Kata sandi awal: ${password}`,
        `Role: ${roleAktif?.label ?? role}`,
        "Masuk lalu ganti kata sandimu di Pengaturan.",
      ].join("\n"));
      setTersalin(false);
      setFullName("");
      setUsername("");
      setEmail("");
      setPassword("");
      setPasswordTampil(false);
      onCreated?.();
    } catch (err) {
      // Pesan server apa adanya ditempel ke field penyebabnya;
      // sisanya jadi banner. Tidak ada error generik yang
      // menyembunyikan penyebab aslinya.
      const message =
        err instanceof ApiError && err.message && err.message !== err.code
          ? err.message
          : err instanceof TypeError
            ? "Tidak dapat terhubung ke server. Periksa koneksimu lalu coba lagi."
            : "Akun gagal dibuat. Coba lagi.";
      const field = authErrorField(err);
      if (
        field === "fullName" ||
        field === "username" ||
        field === "email" ||
        field === "password"
      ) {
        setFieldErrors((prev) => ({ ...prev, [field]: message }));
      } else {
        setError(message);
      }
    } finally {
      setMembuat(false);
    }
  }

  const usernameHint =
    usernameStatus === "checking"
      ? "Memeriksa nama pengguna…"
      : usernameStatus === "available"
        ? "Nama pengguna tersedia."
        : usernameStatus === "taken"
          ? "Nama pengguna sudah dipakai. Pilih nama lain."
          : usernameStatus === "invalid"
            ? "Nama pengguna harus 3–30 karakter: huruf kecil, angka, atau garis bawah, diawali huruf."
            : "3–30 karakter: huruf kecil, angka, garis bawah; diawali huruf.";

  return (
    <>
      <button type="button" className="aks-btn-primary aks-btn-sm" onClick={() => setOpen(true)}>
        Buat Akun
      </button>
      <AdminSheet open={open} title="Buat Akun"
        dirty={formDirty && !ringkasan}
        closeDisabled={membuat}
        onClose={() => { setOpen(false); setRingkasan(""); setTersalin(false); }}>
        <p className="text-sm leading-6 text-ink/65 dark:text-white/65">
          Buatkan akun member tanpa kode akses. Khusus Super User.
        </p>
      <form onSubmit={onSubmit} className="mt-4 space-y-5" noValidate>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="akun-nama" className="aks-label">
              Nama Lengkap
            </label>
            <input
              id="akun-nama"
              type="text"
              autoComplete="off"
              maxLength={FULL_NAME_MAX}
              placeholder="Nama asli member"
              value={fullName}
              onChange={(e) => {
                setFullName(e.target.value);
                clearField("fullName");
              }}
              className="aks-input"
              aria-invalid={Boolean(fieldErrors.fullName)}
              aria-describedby={fieldErrors.fullName ? "akun-nama-error" : undefined}
              required
            />
            {fieldErrors.fullName ? (
              <p id="akun-nama-error" role="alert" className="aks-alert mt-1.5 text-sm font-medium text-danger dark:text-danger-bright">
                {fieldErrors.fullName}
              </p>
            ) : null}
          </div>
          <div>
            <label htmlFor="akun-username" className="aks-label">
              Nama Pengguna
            </label>
            <div className="relative">
              <span aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink/45 dark:text-white/45">
                @
              </span>
              <input
                id="akun-username"
                type="text"
                autoComplete="off"
                autoCapitalize="none"
                spellCheck={false}
                maxLength={30}
                value={username}
                onChange={(e) => {
                  setUsername(e.target.value.toLowerCase().replace(/^@/, ""));
                  clearField("username");
                }}
                className="aks-input pl-8"
                aria-invalid={Boolean(fieldErrors.username) || usernameStatus === "taken" || usernameStatus === "invalid"}
                aria-describedby={fieldErrors.username ? "akun-username-error" : "akun-username-hint"}
                required
              />
            </div>
            {fieldErrors.username ? (
              <p id="akun-username-error" role="alert" className="aks-alert mt-1.5 text-sm font-medium text-danger dark:text-danger-bright">
                {fieldErrors.username}
              </p>
            ) : (
              <p
                id="akun-username-hint"
                role="status"
                className={`aks-meta mt-1.5 ${
                  usernameStatus === "available"
                    ? "text-success dark:text-success-bright"
                    : usernameStatus === "taken" || usernameStatus === "invalid"
                      ? "text-danger dark:text-danger-bright"
                      : ""
                }`}
              >
                {usernameHint}
              </p>
            )}
          </div>
          <div>
            <label htmlFor="akun-email" className="aks-label">
              Email
            </label>
            <input
              id="akun-email"
              type="email"
              autoComplete="off"
              placeholder="email@member.com"
              value={email}
              onChange={(e) => {
                setEmail(e.target.value);
                clearField("email");
              }}
              className="aks-input"
              aria-invalid={Boolean(fieldErrors.email)}
              aria-describedby={fieldErrors.email ? "akun-email-error" : undefined}
              required
            />
            {fieldErrors.email ? (
              <p id="akun-email-error" role="alert" className="aks-alert mt-1.5 text-sm font-medium text-danger dark:text-danger-bright">
                {fieldErrors.email}
              </p>
            ) : null}
          </div>
          <div>
            <label htmlFor="akun-password" className="aks-label">
              Kata Sandi Awal
            </label>
            <PasswordInput
                id="akun-password"
                tampil={passwordTampil}
                onTampilChange={setPasswordTampil}
                autoComplete="new-password"
                maxLength={72}
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  clearField("password");
                }}
                className="aks-input font-mono"
                aria-invalid={Boolean(fieldErrors.password)}
                aria-describedby={fieldErrors.password ? "akun-password-error" : "akun-password-hint"}
                required
            />
            {fieldErrors.password ? (
              <p id="akun-password-error" role="alert" className="aks-alert mt-1.5 text-sm font-medium text-danger dark:text-danger-bright">
                {fieldErrors.password}
              </p>
            ) : (
              <p id="akun-password-hint" className="aks-meta mt-1.5">
                {"Minimal 8 karakter. "}
                <button
                  type="button"
                  onClick={() => {
                    setPassword(kataSandiAcak());
                    setPasswordTampil(true);
                    clearField("password");
                  }}
                  className="font-semibold text-ice-deep underline-offset-4 hover:underline dark:text-ice-bright"
                >
                  Buatkan kata sandi acak
                </button>
              </p>
            )}
          </div>
        </div>

        <fieldset>
          <legend className="aks-label">Role</legend>
          <div className="mt-2 flex flex-wrap gap-2" role="group" aria-label="Role akun baru">
            {AKSPEN_ACCOUNT_ROLES.map((option) => (
              <button
                key={option.id}
                type="button"
                aria-pressed={role === option.id}
                onClick={() => setRole(option.id)}
                className={`aks-pill ${role === option.id ? "aks-pill-active" : ""}`}
              >
                {option.label}
              </button>
            ))}
          </div>
          <p className="aks-meta mt-2" role="status">
            {roleAktif?.keterangan}
          </p>
        </fieldset>

        {notice ? (
          <p role="status" className="aks-alert rounded-[16px] border border-success/30 bg-success-soft px-4 py-3 text-sm font-medium text-success dark:border-success/30 dark:bg-success/10 dark:text-success-bright">
            {notice}
          </p>
        ) : null}
        {ringkasan ? (
          <div className="rounded-[16px] border border-ink/10 bg-white/70 p-4 backdrop-blur-xl dark:border-white/10 dark:bg-graphite-surface/70">
            <p className="aks-label">Ringkasan akun (salin ke WhatsApp)</p>
            <pre className="mt-2 whitespace-pre-wrap break-words font-sans text-sm leading-6 text-ink/85 dark:text-white/85">{ringkasan}</pre>
            <div className="mt-3 flex flex-wrap gap-2">
              <button
                type="button"
                className="aks-btn-primary aks-btn-sm"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(ringkasan);
                    setTersalin(true);
                  } catch {
                    setError("Ringkasan gagal disalin otomatis. Salin manual dari kotak di atas.");
                  }
                }}
              >
                {tersalin ? "Tersalin" : "Salin Ringkasan"}
              </button>
              <button
                type="button"
                className="aks-btn-ghost aks-btn-sm"
                onClick={() => { setRingkasan(""); setTersalin(false); }}
              >
                Sembunyikan Ringkasan
              </button>
            </div>
          </div>
        ) : null}
        {error ? (
          <p role="alert" className="aks-alert rounded-[16px] border border-danger/30 bg-danger-soft px-4 py-3 text-sm font-medium text-danger dark:border-danger-bright/30 dark:bg-danger/10 dark:text-danger-bright">
            {error}
          </p>
        ) : null}

        <div className="flex flex-wrap gap-2">
          <button
            type="submit"
            disabled={membuat || usernameStatus === "checking"}
            className="aks-btn-primary disabled:opacity-50"
          >
            {membuat ? "Membuat akun…" : "Buat Akun"}
          </button>
          <button type="button" className="aks-btn-ghost" onClick={() => { setOpen(false); setRingkasan(""); setTersalin(false); }}>Batal</button>
        </div>
      </form>
      </AdminSheet>
    </>
  );
}
