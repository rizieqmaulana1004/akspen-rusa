"use client";

// Auth state: React context over the domain-wide httpOnly SSO
// cookie session (lib/api.ts). localStorage holds only a profile
// cache; login on root or studio.<domain> is login on both, and
// logout anywhere ends both. Tokens are never logged (JS cannot
// read them at all).

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  ApiError,
  AUTH_CHANGED_EVENT,
  clearSession,
  fetchMe,
  getStoredUser,
  hasLegacySession,
  hasPendingLogout,
  sessionHintPresent,
  completeGoogleRegistration as apiCompleteGoogle,
  exchangeGoogleCode as apiExchangeGoogle,
  login as apiLogin,
  logout as apiLogout,
  updateStoredUser,
  register as apiRegister,
  type RegisterInput,
  type RegisterPayment,
  type User,
} from "./api";
import type { Language } from "./mock";
import { isStudioHostname } from "./studioHost";

interface AuthContextValue {
  user: User | null;
  /** True until stored session has been read on mount. */
  loading: boolean;
  login: (email: string, password: string) => Promise<User>;
  register: (input: RegisterInput) => Promise<User>;
  /** Finish a pending Google registration (saves the session). */
  completeGoogle: (input: {
    token: string;
    username: string;
    preferredLanguage: Language;
    referralCode?: string;
    payment?: RegisterPayment;
    accessCode: string;
  }) => Promise<User>;
  /** Trade the Google callback code for a session. */
  exchangeGoogle: (code: string) => Promise<User>;
  logout: () => Promise<void>;
  /** Replace the current user and persist it. */
  updateUser: (user: User) => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  // Identity of the account React state currently belongs to. Every
  // async completion (fetchMe) captures the user
  // id it started for and applies its result only if that account
  // is still current — an account switch mid-flight must never show
  // or persist the previous user's data.
  const currentUserIdRef = useRef<string | null>(null);
  const setCurrentUser = useCallback((next: User | null) => {
    currentUserIdRef.current = next?.id ?? null;
    setUser(next);
    // Non-sensitive session-presence cookie for middleware (the
    // API sets it domain-wide at login; this keeps it fresh for
    // migrated legacy sessions and clears it on local logout).
    // Carries no identity.
    try {
      const host = window.location.hostname;
      const parent = host.replace(/^(studio|www)\./, "");
      const value = next
        ? "novelovia_has_session=1; path=/; max-age=2592000; SameSite=Lax"
        : "novelovia_has_session=; path=/; max-age=0; SameSite=Lax";
      document.cookie = value;
      if (parent !== host || parent.includes(".")) {
        document.cookie = `${value}; Domain=${parent}`;
      }
    } catch {
      // Cookie blocked: middleware falls back to checking everyone.
    }
  }, []);

  useEffect(() => {
    // A logout that never reached the API left the cookies alive:
    // retry it (revokes the family domain-wide) instead of
    // resurrecting the session from those cookies.
    if (hasPendingLogout()) {
      void apiLogout()
        .catch(() => undefined)
        .finally(() => {
          setCurrentUser(null);
          setLoading(false);
        });
      return;
    }
    const stored = getStoredUser();
    if (
      stored &&
      !sessionHintPresent() &&
      !hasLegacySession() &&
      !isStudioHostname(window.location.hostname)
    ) {
      // Cache profil sisa tapi cookie sesi sudah tidak ada
      // (logout di subdomain lain / sesi dicabut): sesi mati.
      // Buang cache tanpa menembak /me yang pasti 401 dan
      // mengotori console (Rizieq, 2026-12-26).
      clearSession();
      setCurrentUser(null);
      setLoading(false);
      return;
    }
    if (stored) {
      // Profile cache renders instantly; /me validates it against
      // the cookie session. A logout on the other subdomain
      // cleared the cookies, so validation fails there and the
      // cache is dropped (authFetch also clears it on a
      // definitive refresh 401). A legacy localStorage session
      // migrates to cookies inside that same refresh.
      setCurrentUser(stored);
      const forUserId = stored.id;
      fetchMe()
        .then((fresh) => {
          if (currentUserIdRef.current !== forUserId) return;
          if (getStoredUser()?.id !== forUserId) return;
          if (fresh.id !== forUserId) return;
          setUser((prev) =>
            prev && JSON.stringify(prev) === JSON.stringify(fresh) ? prev : fresh,
          );
          updateStoredUser(fresh);
        })
        .catch((err) => {
          if (
            err instanceof ApiError &&
            err.status === 401 &&
            err.code !== "session_changed" &&
            currentUserIdRef.current === forUserId
          ) {
            setCurrentUser(null);
          }
        });
      setLoading(false);
      return;
    }
    // No profile cache on this origin. A cookie session may still
    // exist (logged in on the other subdomain): the presence hint
    // says so in production, and on studio.localhost the hint is
    // not JS-readable, so the studio host always asks /me once.
    // Guests on the root domain skip the round-trip entirely.
    const maybeSession =
      sessionHintPresent() ||
      hasLegacySession() ||
      isStudioHostname(window.location.hostname);
    if (!maybeSession) {
      setLoading(false);
      return;
    }
    let cancelled = false;
    fetchMe()
      .then((fresh) => {
        if (cancelled) return;
        updateStoredUser(fresh);
        setCurrentUser(fresh);
        })
      .catch(() => {
        // Guest (401 after refresh) or API down: stay signed out
        // in the UI; a transient failure retries on focus below.
        if (!cancelled) setCurrentUser(null);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [setCurrentUser]);

  // Cross-subdomain sync: login/logout in a tab on the other
  // subdomain cannot fire storage events here, so revalidate when
  // this tab regains focus (throttled). Logout in studio then
  // switching back to the root tab signs the root tab out too;
  // login there signs this tab in.
  useEffect(() => {
    let lastCheck = 0;
    const revalidate = () => {
      if (document.visibilityState === "hidden") return;
      const now = Date.now();
      if (now - lastCheck < 10_000) return;
      lastCheck = now;
      const currentId = currentUserIdRef.current;
      if (
        !sessionHintPresent() &&
        !isStudioHostname(window.location.hostname)
      ) {
        if (currentId) {
          // Hint cookie hilang = logout/sesi mati di tempat
          // lain. Keluar lokal saja, jangan /me 401.
          clearSession();
          setCurrentUser(null);
        }
        return;
      }
      fetchMe()
        .then((fresh) => {
          if (currentUserIdRef.current === fresh.id) return;
          updateStoredUser(fresh);
          setCurrentUser(fresh);
            })
        .catch((err) => {
          if (
            err instanceof ApiError &&
            err.status === 401 &&
            err.code !== "session_changed" &&
            currentId !== null &&
            currentUserIdRef.current === currentId
          ) {
            setCurrentUser(null);
          }
        });
    };
    window.addEventListener("focus", revalidate);
    document.addEventListener("visibilitychange", revalidate);
    return () => {
      window.removeEventListener("focus", revalidate);
      document.removeEventListener("visibilitychange", revalidate);
    };
  }, [setCurrentUser]);

  // Keep React state in lockstep with the session: login/refresh/
  // logout/session-expired in this tab (AUTH_CHANGED_EVENT) and in
  // other tabs on this origin (storage event) re-sync here; the
  // other subdomain syncs via focus revalidation above.
  useEffect(() => {
    const sync = () => {
      const stored = getStoredUser();
      if (stored) {
        if (currentUserIdRef.current !== stored.id) {
          setCurrentUser(stored);
            } else {
          setUser((prev) =>
            prev && JSON.stringify(prev) === JSON.stringify(stored)
              ? prev
              : stored,
          );
        }
      } else {
        setCurrentUser(null);
      }
    };
    window.addEventListener(AUTH_CHANGED_EVENT, sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener(AUTH_CHANGED_EVENT, sync);
      window.removeEventListener("storage", sync);
    };
  }, [setCurrentUser]);

  const login = useCallback(
    async (email: string, password: string) => {
      const auth = await apiLogin(email, password);
      // A newer login/logout may have superseded this one in flight.
      if (getStoredUser()?.id !== auth.user.id) return auth.user;
      setCurrentUser(auth.user);
      return auth.user;
    },
    [setCurrentUser],
  );

  const register = useCallback(
    async (input: RegisterInput) => {
      const auth = await apiRegister(input);
      if (getStoredUser()?.id !== auth.user.id) return auth.user;
      setCurrentUser(auth.user);
      return auth.user;
    },
    [setCurrentUser],
  );

  const completeGoogle = useCallback(
    async (input: {
      token: string;
      username: string;
      preferredLanguage: Language;
      referralCode?: string;
      payment?: RegisterPayment;
      accessCode: string;
    }) => {
      const auth = await apiCompleteGoogle(input);
      if (getStoredUser()?.id !== auth.user.id) return auth.user;
      setCurrentUser(auth.user);
      return auth.user;
    },
    [setCurrentUser],
  );

  const exchangeGoogle = useCallback(
    async (code: string) => {
      const auth = await apiExchangeGoogle(code);
      if (getStoredUser()?.id !== auth.user.id) return auth.user;
      setCurrentUser(auth.user);
      return auth.user;
    },
    [setCurrentUser],
  );

  const logout = useCallback(async () => {
    const forUserId = currentUserIdRef.current;
    await apiLogout().catch(() => undefined);
    // Only clear React state if nobody logged in as someone else
    // while the logout request was in flight.
    if (currentUserIdRef.current === forUserId && !getStoredUser()) {
      setCurrentUser(null);
    }
  }, [setCurrentUser]);

  const updateUser = useCallback(
    (next: User) => {
      // Never let a stale caller overwrite a different account.
      if (
        currentUserIdRef.current !== null &&
        currentUserIdRef.current !== next.id
      ) {
        return;
      }
      updateStoredUser(next);
      setCurrentUser(next);
    },
    [setCurrentUser],
  );

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        login,
        register,
        completeGoogle,
        exchangeGoogle,
        logout,
        updateUser,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside <AuthProvider>");
  return ctx;
}
