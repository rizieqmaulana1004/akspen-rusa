"use client";

// Gerbang must_change_password: akun buatan admin memakai kata
// sandi awal yang diketahui pembuatnya. Backend menolak semua
// permukaan selain /me, ganti kata sandi, dan logout (403
// password_change_required); frontend menahan sisanya juga:
// selama flag menyala, yang tampil hanya form ganti kata sandi
// ini (bukan halaman tujuan, bukan panel admin, bukan popup),
// plus tombol Keluar. Sesudah ganti, /me dibaca ulang supaya
// flag yang mati dari server yang membuka gerbangnya.

import { useState, type FormEvent, type ReactNode } from "react";
import { PasswordInput } from "@/components/PasswordInput";
import { ApiError, authFetch, fetchMe } from "@/lib/api";
import { useAuth } from "@/lib/auth";

export function MustChangePasswordGate({ children }: { children: ReactNode }) {
  const { user, loading, updateUser, logout } = useAuth();
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  if (loading || !user?.mustChangePassword) return <>{children}</>;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (newPassword.length < 8) {
      setError("Kata sandi baru minimal 8 karakter.");
      return;
    }
    if (newPassword === currentPassword) {
      setError("Kata sandi baru tidak boleh sama dengan kata sandi awal.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setError("Konfirmasi kata sandi tidak sama.");
      return;
    }
    setPending(true);
    setError("");
    try {
      await authFetch<unknown>("/api/v1/me/change-password", {
        method: "POST",
        body: JSON.stringify({
          current_password: currentPassword,
          new_password: newPassword,
        }),
      });
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      // Flag mati di server; baca /me supaya sesi lokal ikut
      // bersih. /me gagal sesaat: matikan flag lokal saja,
      // ganti kata sandinya sendiri sudah berhasil.
      try {
        updateUser(await fetchMe());
      } catch {
        updateUser({ ...user, mustChangePassword: false });
      }
    } catch (err) {
      setError(
        err instanceof ApiError &&
          (err.code.includes("password") || err.status === 401 || err.status === 403)
          ? "Kata sandi awal salah. Periksa kembali."
          : "Gagal mengganti kata sandi. Periksa koneksimu lalu coba lagi.",
      );
    } finally {
      setPending(false);
    }
  };

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col justify-center px-5 py-10">
      <h1 className="font-reader text-[28px] font-bold leading-tight text-ink dark:text-white">
        Ganti Kata Sandi Awal
      </h1>
      <p className="mt-2 text-[15px] leading-7 text-ink/70 dark:text-white/70">
        Akunmu dibuatkan admin dengan kata sandi awal. Ganti dulu
        kata sandinya sebelum memakai AKSPEN RUSA.
      </p>
      <form onSubmit={submit} noValidate className="mt-6">
        <label htmlFor="must-change-current" className="aks-label">
          Kata sandi awal
        </label>
        <PasswordInput
          id="must-change-current"
          value={currentPassword}
          onChange={(e) => setCurrentPassword(e.target.value)}
          autoComplete="current-password"
          disabled={pending}
        />
        <label htmlFor="must-change-new" className="aks-label mt-4">
          Kata sandi baru
        </label>
        <PasswordInput
          id="must-change-new"
          value={newPassword}
          onChange={(e) => setNewPassword(e.target.value)}
          autoComplete="new-password"
          disabled={pending}
        />
        <label htmlFor="must-change-confirm" className="aks-label mt-4">
          Ulangi kata sandi baru
        </label>
        <PasswordInput
          id="must-change-confirm"
          value={confirmPassword}
          onChange={(e) => setConfirmPassword(e.target.value)}
          autoComplete="new-password"
          disabled={pending}
        />
        {error ? (
          <p role="alert" className="mt-4 text-sm font-semibold text-danger dark:text-danger-bright">
            {error}
          </p>
        ) : null}
        <button
          type="submit"
          disabled={
            pending ||
            currentPassword.length === 0 ||
            newPassword.length === 0 ||
            confirmPassword.length === 0
          }
          className="aks-btn-primary mt-6 w-full"
        >
          {pending ? "Menyimpan…" : "Ganti Kata Sandi"}
        </button>
      </form>
      <button
        type="button"
        disabled={pending}
        onClick={() => void logout()}
        className="aks-btn-secondary mt-3 w-full"
      >
        Keluar
      </button>
    </main>
  );
}
