"use client";

// Panel admin: Token Bot Rinara-MD — hanya Super User
// (backend penjaga asli 403). Token bisa dilihat/disalin di
// sini lalu ditempel ke env bot, diganti manual, atau
// di-generate ulang; token lama langsung tidak berlaku.

import { useCallback, useEffect, useState } from "react";
import { ApiError, authFetch } from "@/lib/api";
import {
  BOT_TOKEN_ADMIN_PATH,
  botTokenEnvLine,
  maskBotToken,
  normalizeAkspenBotToken,
  validateBotTokenInput,
  type AkspenBotToken,
} from "@/lib/botToken";

const card = "aks-admin-glass aks-admin-card rounded-[24px] p-4 sm:p-6";
const title =
  "font-reader text-[22px] font-bold leading-tight text-ink dark:text-white";
const desc = "mt-2.5 text-sm leading-6 text-ink/65 dark:text-white/65";
const codeBox =
  "min-w-0 flex-1 break-all rounded-2xl border border-ink/10 bg-white px-3.5 py-3 text-[13px] font-semibold leading-5 text-ink dark:border-white/10 dark:bg-graphite-surface dark:text-white";

export function AdminBotToken() {
  const [config, setConfig] = useState<AkspenBotToken | null>(null);
  const [loadState, setLoadState] = useState<
    "loading" | "ready" | "error" | "terlarang"
  >("loading");
  const [shown, setShown] = useState(false);
  const [copied, setCopied] = useState("");
  const [manual, setManual] = useState("");
  const [confirmGenerate, setConfirmGenerate] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [msgError, setMsgError] = useState(false);

  const apply = useCallback((raw: unknown): boolean => {
    const next = normalizeAkspenBotToken(raw);
    if (!next) return false;
    setConfig(next);
    setLoadState("ready");
    return true;
  }, []);

  const load = useCallback(() => {
    setLoadState("loading");
    authFetch<unknown>(BOT_TOKEN_ADMIN_PATH)
      .then((d) => {
        if (!apply(d)) {
          setLoadState("error");
          setMsgError(true);
          setMsg("Token bot belum bisa dimuat. Tekan Muat Ulang.");
        }
      })
      .catch((err) => {
        if (
          err instanceof ApiError &&
          (err.status === 401 || err.status === 403)
        ) {
          setLoadState("terlarang");
          setMsg("Token bot hanya untuk Super User.");
        } else {
          setLoadState("error");
          setMsg("Token bot belum bisa dimuat. Tekan Muat Ulang.");
        }
        setMsgError(true);
      });
  }, [apply]);
  useEffect(() => {
    load();
  }, [load]);

  const copy = async (label: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(label);
      window.setTimeout(() => setCopied(""), 2000);
    } catch {
      setMsgError(true);
      setMsg("Gagal menyalin otomatis. Salin manual dari kotak di atas.");
    }
  };

  const put = async (body: Record<string, unknown>, sukses: string) => {
    if (busy) return;
    setBusy(true);
    setMsg("");
    try {
      const d = await authFetch<unknown>(BOT_TOKEN_ADMIN_PATH, {
        method: "PUT",
        body: JSON.stringify(body),
      });
      if (!apply(d)) throw new Error("respons tidak dikenal");
      setManual("");
      setConfirmGenerate(false);
      setShown(true);
      setMsgError(false);
      setMsg(sukses);
    } catch {
      setMsgError(true);
      setMsg("Gagal menyimpan token bot. Coba lagi.");
    } finally {
      setBusy(false);
    }
  };

  const saveManual = () => {
    const invalid = validateBotTokenInput(manual);
    if (invalid) {
      setMsgError(true);
      setMsg(invalid);
      return;
    }
    void put(
      { token: manual.trim() },
      "Token bot tersimpan. Tempel token ini ke env bot lalu restart bot.",
    );
  };

  return (
    <section className={card}>
      <h2 className={title}>Token Bot Rinara-MD</h2>
      <p className={desc}>
        Kunci bot WhatsApp ke web AKSPEN. Lihat dan salin tokennya di sini,
        tempel ke env bot, lalu restart bot. Token diganti = token lama
        langsung tidak berlaku.
      </p>

      {loadState === "loading" ? (
        <p className="mt-4 text-sm text-ink/55 dark:text-white/55">
          Memuat token…
        </p>
      ) : null}

      {loadState === "ready" && config ? (
        <div className="mt-4 space-y-4">
          <div>
            <p className="aks-label">
              Token aktif
              {config.source === "env"
                ? " (dari server, belum pernah disimpan panel)"
                : config.source === "panel"
                  ? " (dari panel ini)"
                  : ""}
            </p>
            <div className="mt-1.5 flex flex-col gap-2 sm:flex-row sm:items-stretch">
              <code className={codeBox}>
                {config.configured
                  ? shown
                    ? config.token
                    : maskBotToken(config.token)
                  : "Belum ada token — bot belum bisa tersambung."}
              </code>
              {config.configured ? (
                <>
                  <button
                    type="button"
                    className="aks-btn-secondary min-h-[44px] shrink-0"
                    onClick={() => setShown((v) => !v)}
                  >
                    {shown ? "Sembunyikan" : "Lihat"}
                  </button>
                  <button
                    type="button"
                    className="aks-btn-secondary min-h-[44px] shrink-0"
                    onClick={() => void copy("token", config.token)}
                  >
                    {copied === "token" ? "Tersalin" : "Salin"}
                  </button>
                </>
              ) : null}
            </div>
          </div>

          {config.configured ? (
            <div>
              <p className="aks-label">
                Tempel di PowerShell folder bot, lalu npm start
              </p>
              <div className="mt-1.5 flex flex-col gap-2 sm:flex-row sm:items-stretch">
                <code className={codeBox}>
                  {shown
                    ? botTokenEnvLine(config.token)
                    : '$env:AKSPEN_BOT_TOKEN="••••••••"'}
                </code>
                <button
                  type="button"
                  className="aks-btn-secondary min-h-[44px] shrink-0"
                  onClick={() =>
                    void copy("env", botTokenEnvLine(config.token))
                  }
                >
                  {copied === "env" ? "Tersalin" : "Salin Baris Env"}
                </button>
              </div>
            </div>
          ) : null}

          <div>
            <label className="aks-label" htmlFor="bot-token-manual">
              Ganti token sendiri
            </label>
            <div className="mt-1.5 flex flex-col gap-2 sm:flex-row">
              <input
                id="bot-token-manual"
                className="aks-input min-w-0 flex-1"
                value={manual}
                onChange={(e) => setManual(e.target.value)}
                placeholder="Token baru 16–128 karakter tanpa spasi"
                autoComplete="off"
              />
              <button
                type="button"
                className="aks-btn-primary min-h-[44px] shrink-0 disabled:opacity-60"
                disabled={busy || !manual.trim()}
                onClick={saveManual}
              >
                Simpan Token
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {confirmGenerate ? (
              <>
                <span className="text-sm font-medium text-ink dark:text-white">
                  Generate token baru? Bot harus ditempel token baru dan
                  direstart.
                </span>
                <button
                  type="button"
                  className="aks-btn-primary min-h-[44px] disabled:opacity-60"
                  disabled={busy}
                  onClick={() =>
                    void put(
                      { regenerate: true },
                      "Token baru dibuat. Salin tokennya ke env bot lalu restart bot.",
                    )
                  }
                >
                  Ya, Generate
                </button>
                <button
                  type="button"
                  className="aks-btn-secondary min-h-[44px]"
                  onClick={() => setConfirmGenerate(false)}
                >
                  Batal
                </button>
              </>
            ) : (
              <button
                type="button"
                className="aks-btn-secondary min-h-[44px]"
                onClick={() => setConfirmGenerate(true)}
              >
                Generate Token Baru
              </button>
            )}
          </div>
        </div>
      ) : null}

      {msg ? (
        <p
          role={msgError ? "alert" : "status"}
          className={`mt-4 text-sm font-medium ${
            msgError
              ? "text-danger dark:text-danger-bright"
              : "text-ink dark:text-white"
          }`}
        >
          {msg}
        </p>
      ) : null}

      {loadState === "error" ? (
        <button
          type="button"
          className="aks-btn-secondary mt-3 min-h-[44px]"
          onClick={load}
        >
          Muat Ulang
        </button>
      ) : null}
    </section>
  );
}
