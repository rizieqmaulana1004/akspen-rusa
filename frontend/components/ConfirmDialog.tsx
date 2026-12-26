"use client";

// In-app confirmation dialog replacing window.confirm (Batch D):
// a real modal (ModalShell: portal, Esc, focus trap, focus return)
// with localized Batal / Ya, Lanjutkan buttons. Destructive actions
// get a red confirm button and initial focus stays on Batal so a
// stray Enter cannot delete anything.

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useI18n } from "@/lib/i18n";
import { ModalShell } from "@/components/ModalShell";

export interface ConfirmOptions {
  /** Override the dialog title (e.g. "Buka Bab Ini?"). */
  title?: string;
  /** Red confirm button + focus starts on Batal. */
  destructive?: boolean;
  /** Override the confirm button label (e.g. "Hapus"). */
  confirmLabel?: string;
}

type ConfirmFn = (
  message: string,
  options?: ConfirmOptions,
) => Promise<boolean>;

const ConfirmContext = createContext<ConfirmFn | null>(null);

interface PendingConfirm {
  message: string;
  options: ConfirmOptions;
  resolve: (value: boolean) => void;
}

export function ConfirmProvider({ children }: { children: ReactNode }) {
  const { t } = useI18n();
  const [pending, setPending] = useState<PendingConfirm | null>(null);
  const [closing, setClosing] = useState(false);
  const pendingRef = useRef<PendingConfirm | null>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const confirmRef = useRef<HTMLButtonElement>(null);

  const confirm = useCallback<ConfirmFn>((message, options = {}) => {
    // A second request supersedes the first (resolves it as "no")
    // so callers never hang on a dialog that was replaced.
    pendingRef.current?.resolve(false);
    setClosing(false);
    return new Promise<boolean>((resolve) => {
      const next: PendingConfirm = { message, options, resolve };
      pendingRef.current = next;
      setPending(next);
    });
  }, []);

  const settle = useCallback((value: boolean) => {
    const current = pendingRef.current;
    if (!current) return;
    pendingRef.current = null;
    // Exit animation first, then resolve + unmount (180ms matches
    // .aks-modal-out). Reduced-motion users get the same short
    // delay with no visible motion.
    setClosing(true);
    window.setTimeout(() => {
      current.resolve(value);
      setPending((prev) => (prev === current ? null : prev));
      setClosing(false);
    }, 180);
  }, []);

  // Focus the safe choice for destructive actions, the confirm
  // button otherwise. ModalShell focuses the panel first; this
  // runs after mount and moves focus onto a real button.
  useEffect(() => {
    if (!pending) return;
    // ModalShell portal baru terpasang render berikutnya;
    // tombol belum ada di DOM pada effect pertama ini.
    const raf = requestAnimationFrame(() => {
      const target = pending.options.destructive
        ? cancelRef.current
        : confirmRef.current;
      target?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(raf);
  }, [pending]);

  return (
    <ConfirmContext.Provider value={confirm}>
      {children}
      {pending && (
        <ModalShell
          label={pending.options.title ?? t.confirmTitle}
          onClose={() => settle(false)}
          closeOnBack
          layer="confirm"
          closing={closing}
        >
          <h2 className="aks-dialog-title">
            {pending.options.title ?? t.confirmTitle}
          </h2>
          <p className="mt-2 whitespace-pre-wrap text-[15px] leading-6 text-ink/70 dark:text-white/70">
            {pending.message}
          </p>
          <div className="mt-6 flex flex-wrap items-center justify-end gap-2">
            <button
              ref={cancelRef}
              type="button"
              onClick={() => settle(false)}
              className="aks-btn-secondary"
            >
              {t.cancel}
            </button>
            <button
              ref={confirmRef}
              type="button"
              onClick={() => settle(true)}
              className={
                pending.options.destructive
                  ? "aks-btn-danger-solid"
                  : "aks-btn-primary"
              }
            >
              {pending.options.confirmLabel ?? t.confirmYes}
            </button>
          </div>
        </ModalShell>
      )}
    </ConfirmContext.Provider>
  );
}

export function useConfirm(): ConfirmFn {
  const confirm = useContext(ConfirmContext);
  if (!confirm) {
    throw new Error("useConfirm must be used inside ConfirmProvider");
  }
  return confirm;
}
