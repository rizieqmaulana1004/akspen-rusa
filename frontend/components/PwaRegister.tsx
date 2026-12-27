"use client";

// Registers the app-shell service worker (public/sw.js) in
// production only — in dev a worker would cache stale chunks and
// confuse hot reload. The worker never caches API/chapter content;
// see the security note in sw.js.
//
// Juga sinkron lokal -> akun: simpan hasil tamu, pending
// flashcard, dan favorit tools yang tersimpan di perangkat ini
// dikirim sesudah login dan setiap koneksi balik online (dulu
// cuma pas membuka /tools). Yang gagal kirim tetap antre di
// perangkat, tidak dihapus.

import { useEffect, useRef } from "react";
import { authFetch } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { createFlashcard } from "@/lib/flashcard";
import {
  clearGuestToolSaves,
  clearPendingFlashcards,
  loadGuestToolSaves,
  loadPendingFlashcards,
  loadToolFavorites,
  savePendingFlashcards,
  toolSavesClaimPayload,
} from "@/lib/toolShell";

async function syncLocalToAccount(): Promise<void> {
  const saves = loadGuestToolSaves();
  if (saves.length > 0) {
    try {
      await authFetch("/api/v1/akspen-tool-saves/claim", {
        method: "POST",
        body: JSON.stringify(toolSavesClaimPayload(saves)),
      });
      clearGuestToolSaves();
    } catch {
      // Tetap antre; dicoba lagi pas online berikutnya.
    }
  }
  const pending = loadPendingFlashcards();
  if (pending.length > 0) {
    const results = await Promise.allSettled(
      pending.map((card) =>
        createFlashcard({
          language: card.language,
          word: card.word,
          meaning: card.meaning,
          example: card.example,
          source: (card.source as "kamus") || "kamus",
        }),
      ),
    );
    const failed = pending.filter(
      (_, index) => results[index].status === "rejected",
    );
    if (failed.length === 0) clearPendingFlashcards();
    else savePendingFlashcards(failed);
  }
  for (const slug of loadToolFavorites()) {
    authFetch(`/api/v1/akspen-tool-favorites/${slug}`, {
      method: "PUT",
    }).catch(() => {});
  }
}

export function PwaRegister() {
  const { user } = useAuth();
  const syncingRef = useRef(false);

  useEffect(() => {
    if (process.env.NODE_ENV !== "production") return;
    if (!("serviceWorker" in navigator)) return;
    // Register immediately on mount, not after window load:
    // waiting for `load` meant a user who opened the Chrome menu
    // and tapped install before every asset finished loading hit
    // a page with no active service worker yet, and Chrome
    // answered "aplikasi tidak dapat diinstal" (2026-12-27).
    navigator.serviceWorker
      .register("/sw.js", { scope: "/", updateViaCache: "none" })
      .then((registration) => registration.update())
      .catch(() => {
        // Installability is an enhancement; failure stays silent.
      });
  }, []);

  useEffect(() => {
    if (!user) return;
    const sync = () => {
      if (syncingRef.current || !navigator.onLine) return;
      syncingRef.current = true;
      syncLocalToAccount()
        .catch(() => {})
        .finally(() => {
          syncingRef.current = false;
        });
    };
    sync();
    window.addEventListener("online", sync);
    return () => window.removeEventListener("online", sync);
  }, [user]);

  return null;
}
