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

export function AdminCreateAccount() {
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
  const [notice, setNotice] = useState("");
  const [membuat, setMembuat] = useState(false);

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
        `Akun ${namaTampil} (${roleAktif?.label ?? role}) berhasil dibuat untuk ${fullName.trim()}. Sampaikan email dan kata sandinya ke member lewat WhatsApp, lalu minta dia mengganti kata sandi setelah masuk.`,
      );
      setFullName("");
      setUsername("");
      setEmail("");
      setPassword("");
      setPasswordTampil(false);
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
    <section
      aria-labelledby="buat-akun-langsung"
      className="aks-admin-glass aks-admin-card mb-4 rounded-[24px] p-4 sm:p-6"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2
            id="buat-akun-langsung"
            className="font-reader text-[22px] font-bold leading-tight text-ink dark:text-white"
          >
            Buat Akun Langsung
          </h2>
          <span aria-hidden="true" className="mt-2 block h-[3px] w-12 rounded-full bg-ice" />
          <p className="mt-2.5 text-sm leading-6 text-ink/65 dark:text-white/65">
            Buatkan akun untuk member tanpa kode akses. Form ini hanya
            tampil untuk Super User.
          </p>
        </div>
        <span className="inline-flex min-h-[32px] shrink-0 items-center gap-1.5 rounded-full bg-ice-soft/80 px-3 text-[12px] font-bold text-ice-deep ring-1 ring-inset ring-ice-calm/20 backdrop-blur dark:bg-ice/15 dark:text-ice-bright dark:ring-ice/30">
          <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-current" />
          Super User
        </span>
      </div>

      <form onSubmit={onSubmit} className="mt-5 space-y-5" noValidate>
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
            <div className="flex gap-2">
              <input
                id="akun-password"
                type={passwordTampil ? "text" : "password"}
                autoComplete="new-password"
                maxLength={72}
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  clearField("password");
                }}
                className="aks-input min-w-0 flex-1 font-mono"
                aria-invalid={Boolean(fieldErrors.password)}
                aria-describedby={fieldErrors.password ? "akun-password-error" : "akun-password-hint"}
                required
              />
              <button
                type="button"
                onClick={() => setPasswordTampil((v) => !v)}
                aria-pressed={passwordTampil}
                className="aks-btn-secondary aks-btn-sm mt-1.5 shrink-0"
              >
                {passwordTampil ? "Sembunyikan" : "Lihat"}
              </button>
            </div>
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
        {error ? (
          <p role="alert" className="aks-alert rounded-[16px] border border-danger/30 bg-danger-soft px-4 py-3 text-sm font-medium text-danger dark:border-danger-bright/30 dark:bg-danger/10 dark:text-danger-bright">
            {error}
          </p>
        ) : null}

        <button
          type="submit"
          disabled={membuat || usernameStatus === "checking"}
          className="aks-btn-primary w-full disabled:opacity-50 sm:w-auto"
        >
          {membuat ? "Membuat akun…" : "Buat Akun"}
        </button>
      </form>
    </section>
  );
}
