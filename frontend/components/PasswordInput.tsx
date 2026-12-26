"use client";

// Field kata sandi bersama: ikon mata buat tampilkan/sembunyikan.
// Dipakai login, daftar, atur ulang kata sandi, Pengaturan
// (ganti email/kata sandi), hapus akun, dan buat akun admin —
// biar semua form kata sandi seragam.

import { useState, type InputHTMLAttributes } from "react";

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, "type"> & {
  /** Kontrol dari luar (mis. kata sandi acak langsung ditampilkan). */
  tampil?: boolean;
  onTampilChange?: (tampil: boolean) => void;
};

export function PasswordInput({
  tampil,
  onTampilChange,
  className = "aks-input",
  disabled,
  ...props
}: Props) {
  const [tampilSendiri, setTampilSendiri] = useState(false);
  const terlihat = tampil ?? tampilSendiri;
  const toggle = () => {
    const next = !terlihat;
    setTampilSendiri(next);
    onTampilChange?.(next);
  };
  return (
    <div className="relative mt-1.5">
      <input
        {...props}
        type={terlihat ? "text" : "password"}
        disabled={disabled}
        className={`${className} !mt-0 pr-12`}
      />
      <button
        type="button"
        onClick={toggle}
        disabled={disabled}
        aria-pressed={terlihat}
        aria-label={
          terlihat ? "Sembunyikan kata sandi" : "Tampilkan kata sandi"
        }
        title={terlihat ? "Sembunyikan kata sandi" : "Tampilkan kata sandi"}
        className="absolute right-0.5 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full text-ink/55 transition hover:text-ice-deep focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ice/40 disabled:opacity-40 dark:text-white/55 dark:hover:text-ice-bright"
      >
        {terlihat ? (
          <svg
            width="20"
            height="20"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M9.88 9.88a3 3 0 1 0 4.24 4.24" />
            <path d="M10.73 5.08A10.43 10.43 0 0 1 12 5c7 0 10 7 10 7a13.16 13.16 0 0 1-1.67 2.68" />
            <path d="M6.61 6.61A13.53 13.53 0 0 0 2 12s3 7 10 7a9.74 9.74 0 0 0 5.39-1.61" />
            <line x1="2" x2="22" y1="2" y2="22" />
          </svg>
        ) : (
          <svg
            width="20"
            height="20"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M2.06 12.35a1 1 0 0 1 0-.7 10.75 10.75 0 0 1 19.88 0 1 1 0 0 1 0 .7 10.75 10.75 0 0 1-19.88 0" />
            <circle cx="12" cy="12" r="3" />
          </svg>
        )}
      </button>
    </div>
  );
}
