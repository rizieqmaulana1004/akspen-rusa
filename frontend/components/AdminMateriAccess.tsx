"use client";

// Izin Studio Materi (can_write_materials): Super User dan
// Admin Utama selalu boleh menulis materi; Admin biasa hanya
// bila diberi izin di sini. Kartu toggle ini hanya tampil untuk
// Super User/Admin Utama; nav Materi di panel admin disembunyikan
// dari admin tanpa izin (useMateriAccess di AdminBankData), dan
// API CRUD materi menolaknya di server.

import { useEffect, useState } from "react";
import {
  fetchMateriAccess,
  patchAdminMaterialsPermission,
  type MateriAccess,
  type MateriAccessAdmin,
} from "@/lib/akspen";

const KIND_LABEL: Record<MateriAccessAdmin["kind"], string> = {
  super_user: "Super User",
  admin_utama: "Admin Utama",
  admin: "Admin",
};

/**
 * Akses Studio Materi aktor saat ini. null = belum termuat
 * (nav Materi jangan ditampilkan dulu); gagal muat = tidak
 * boleh, fail-closed seperti guard server.
 */
export function useMateriAccess(): MateriAccess | null {
  const [access, setAccess] = useState<MateriAccess | null>(null);
  useEffect(() => {
    let alive = true;
    fetchMateriAccess()
      .then((data) => {
        if (alive) setAccess(data);
      })
      .catch(() => {
        if (alive) {
          setAccess({
            can_write_materials: false,
            can_manage: false,
            admins: [],
          });
        }
      });
    return () => {
      alive = false;
    };
  }, []);
  return access;
}

export function AdminMateriAccess() {
  const [access, setAccess] = useState<MateriAccess | null>(null);
  const [busyId, setBusyId] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    let alive = true;
    fetchMateriAccess()
      .then((data) => {
        if (alive) setAccess(data);
      })
      .catch(() => {
        if (alive) setError("Daftar izin materi belum bisa dimuat.");
      });
    return () => {
      alive = false;
    };
  }, []);

  // Hanya Super User/Admin Utama yang mengelola izin; Admin
  // biasa berizin cukup melihat Studio Materi tanpa kartu ini.
  if (!access?.can_manage) return null;

  const toggle = async (admin: MateriAccessAdmin) => {
    const next = !admin.can_write_materials;
    setBusyId(admin.id);
    setError("");
    try {
      await patchAdminMaterialsPermission(admin.id, next);
      setAccess((prev) =>
        prev
          ? {
              ...prev,
              admins: prev.admins.map((a) =>
                a.id === admin.id
                  ? { ...a, can_write_materials: next }
                  : a,
              ),
            }
          : prev,
      );
    } catch {
      setError(`Izin materi ${admin.display_name} gagal diubah.`);
    } finally {
      setBusyId("");
    }
  };

  return (
    <section
      aria-labelledby="izin-studio-materi"
      className="aks-admin-glass aks-admin-card mb-4 rounded-[24px] p-4 sm:p-6"
    >
      <h2
        id="izin-studio-materi"
        className="font-reader text-[22px] font-bold leading-tight text-ink dark:text-white"
      >
        Izin Studio Materi
      </h2>
      <span aria-hidden="true" className="mt-2 block h-[3px] w-12 rounded-full bg-ice" />
      <p className="mt-2.5 line-clamp-2 text-sm leading-6 text-ink/65 dark:text-white/65">
        Super User dan Admin Utama selalu boleh. Admin biasa hanya bila izinnya menyala.
      </p>
      {error ? (
        <p role="alert" className="aks-alert mt-4 inline-flex rounded-full bg-danger-soft px-3.5 py-2 text-sm font-semibold text-danger ring-1 ring-inset ring-danger/25 dark:bg-danger/15 dark:text-danger-bright dark:ring-danger/30">
          {error}
        </p>
      ) : null}
      <ul className="mt-5 max-h-[360px] divide-y divide-ink/[0.07] overflow-y-auto overscroll-contain rounded-[20px] border border-ink/10 bg-white/45 backdrop-blur dark:divide-white/[0.07] dark:border-white/10 dark:bg-black/20">
        {access.admins.map((admin) => (
          <li
            key={admin.id}
            className="flex flex-wrap items-center gap-3 px-4 py-3"
          >
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-semibold text-ink dark:text-white">
                {admin.display_name}
              </span>
              <span className="block truncate text-[12px] text-ink/55 dark:text-white/55">
                {KIND_LABEL[admin.kind]} · {admin.email}
              </span>
            </span>
            {admin.manageable ? (
              <button
                type="button"
                role="switch"
                aria-checked={admin.can_write_materials}
                aria-label={`Izin menulis materi untuk ${admin.display_name}`}
                disabled={busyId === admin.id}
                onClick={() => void toggle(admin)}
                className="relative h-11 w-14 shrink-0 rounded-full transition-colors disabled:opacity-50"
              >
                <span aria-hidden="true" className={`absolute inset-x-0 top-1/2 h-8 -translate-y-1/2 rounded-full transition-colors ${admin.can_write_materials ? "bg-ice-calm" : "bg-ink/15 dark:bg-white/15"}`} />
                <span
                  aria-hidden="true"
                  className={`absolute top-1/2 h-6 w-6 -translate-y-1/2 rounded-full bg-white shadow transition-all ${
                    admin.can_write_materials ? "left-7" : "left-1"
                  }`}
                />
              </button>
            ) : (
              <span className="shrink-0 rounded-full bg-ice-soft px-2.5 py-1 text-[11px] font-bold uppercase tracking-[0.06em] text-ice-deep ring-1 ring-inset ring-ice-calm/20 dark:bg-ice/15 dark:text-ice-bright dark:ring-ice/30">
                Selalu boleh
              </span>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
