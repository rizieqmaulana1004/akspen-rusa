// frontend/lib/deviceSignals.ts — anti-abuse client signals.
//
// Device fingerprint: SHA-256 over a small set of stable, coarse
// browser signals (platform, language, timezone, screen resolution,
// hardwareConcurrency). Deliberately NO canvas/WebGL/font probing —
// this is a shared-device hint for the abuse review queue, not
// tracking. Only the hash ever leaves the browser; it is cached in
// localStorage so it stays stable across visits. IMEI is not
// available to websites at all, which is why this hash exists.
//
// Adblock: a classic bait element with ad-like classes; if cosmetic
// filtering hides/removes it, we flag X-Adblock-Suspected: 1.
//
// Everything here is best-effort and never throws: on the server, in
// insecure contexts without crypto.subtle, or when storage is
// blocked, the headers are simply omitted.

import { readPrefCookie, writePrefCookie } from "./prefCookie.ts";

const STORAGE_KEY = "novelovia_device_fingerprint";
const DEVICE_ID_KEY = "novelovia_device_id";
const DEVTOOLS_KEY = "novelovia_devtools_suspected";

/**
 * Called by the scraper deterrent when DevTools is detected open
 * on a public reading surface. Session-scoped: the next
 * authenticated requests carry X-DevTools-Suspected so the backend
 * records a 'devtools' signal for admin review (evidence only,
 * never an automatic ban).
 */
export function markDevToolsSuspected(): void {
  try {
    window.sessionStorage.setItem(DEVTOOLS_KEY, "1");
  } catch {
    // Storage blocked: the console warning still showed.
  }
}

export function isDevToolsSuspected(): boolean {
  try {
    return window.sessionStorage.getItem(DEVTOOLS_KEY) === "1";
  } catch {
    return false;
  }
}

export interface FingerprintSignals {
  platform: string;
  language: string;
  timezone: string;
  screen: string;
  hardwareConcurrency: number;
}

/** Deterministic input string for the fingerprint hash. */
export function buildFingerprintInput(signals: FingerprintSignals): string {
  return [
    signals.platform,
    signals.language,
    signals.timezone,
    signals.screen,
    String(signals.hardwareConcurrency),
  ].join("|");
}

export async function sha256Hex(input: string): Promise<string | null> {
  try {
    const subtle = globalThis.crypto?.subtle;
    if (!subtle) return null;
    const digest = await subtle.digest(
      "SHA-256",
      new TextEncoder().encode(input),
    );
    return [...new Uint8Array(digest)]
      .map((byte) => byte.toString(16).padStart(2, "0"))
      .join("");
  } catch {
    return null;
  }
}

function collectSignals(): FingerprintSignals {
  let timezone = "";
  try {
    timezone = Intl.DateTimeFormat().resolvedOptions().timeZone ?? "";
  } catch {
    timezone = "";
  }
  return {
    // navigator.platform is deprecated but stable and coarse
    // (e.g. "Win32", "MacIntel", "Linux armv8l") — exactly the
    // granularity wanted here.
    platform: navigator.platform ?? "",
    language: navigator.language ?? "",
    timezone,
    screen: `${window.screen?.width ?? 0}x${window.screen?.height ?? 0}`,
    hardwareConcurrency: navigator.hardwareConcurrency ?? 0,
  };
}

let fingerprintPromise: Promise<string | null> | null = null;

export function getDeviceFingerprint(): Promise<string | null> {
  if (typeof window === "undefined") return Promise.resolve(null);
  fingerprintPromise ??= (async () => {
    try {
      const stored = window.localStorage.getItem(STORAGE_KEY);
      if (stored && /^[a-f0-9]{64}$/.test(stored)) return stored;
    } catch {
      // Storage blocked: compute fresh each page load.
    }
    const hash = await sha256Hex(buildFingerprintInput(collectSignals()));
    if (hash) {
      try {
        window.localStorage.setItem(STORAGE_KEY, hash);
      } catch {
        // Non-fatal: the hash is still sent for this session.
      }
    }
    return hash;
  })();
  return fingerprintPromise;
}

/** Pure check used by the bait-element probe (unit-testable). */
export function isBaitHidden(probe: {
  offsetHeight: number;
  offsetWidth: number;
  display: string;
  visibility: string;
}): boolean {
  return (
    probe.offsetHeight === 0 ||
    probe.offsetWidth === 0 ||
    probe.display === "none" ||
    probe.visibility === "hidden"
  );
}

const DEVICE_ID_PATTERN = /^[a-zA-Z0-9-]{16,128}$/;

/**
 * Pick the one device id for this browser. The domain-wide cookie
 * wins so root and studio.<domain> share an id (localStorage is
 * per-origin and would split one device into two clusters); a
 * pre-existing localStorage id migrates into the cookie.
 */
export function resolveDeviceId(
  cookieId: string | null,
  storedId: string | null,
  generate: () => string,
): string {
  if (cookieId && DEVICE_ID_PATTERN.test(cookieId)) return cookieId;
  if (storedId && DEVICE_ID_PATTERN.test(storedId)) return storedId;
  return generate();
}

/** Persistent random device id per browser (not derived from
 * hardware signals): the strong same-device hint for tuyul
 * cluster detection. Only its hash is stored server-side. */
export function getDeviceId(): string | null {
  if (typeof window === "undefined") return null;
  let stored: string | null = null;
  try {
    stored = window.localStorage.getItem(DEVICE_ID_KEY);
  } catch {
    // Storage blocked: the cookie below may still work.
  }
  const id = resolveDeviceId(readPrefCookie(DEVICE_ID_KEY), stored, () =>
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID()
      : `dev-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 14)}`,
  );
  // Mirror to both stores: cookie shares root<->studio, localStorage
  // is the fallback when cookies are blocked.
  writePrefCookie(DEVICE_ID_KEY, id);
  try {
    window.localStorage.setItem(DEVICE_ID_KEY, id);
  } catch {
    // Non-fatal: cookie copy remains.
  }
  return id;
}

let adblockPromise: Promise<boolean> | null = null;

export function detectAdblockSuspected(): Promise<boolean> {
  if (typeof window === "undefined" || typeof document === "undefined") {
    return Promise.resolve(false);
  }
  adblockPromise ??= new Promise<boolean>((resolve) => {
    const run = () => {
      try {
        const bait = document.createElement("div");
        bait.className =
          "adsbox ad-banner advertisement pub_300x250 ad-placement";
        bait.setAttribute("aria-hidden", "true");
        bait.style.cssText =
          "position:absolute;left:-9999px;top:-9999px;width:10px;height:10px;pointer-events:none;";
        document.body.appendChild(bait);
        // Give cosmetic filters a frame or two to hide/remove it,
        // but never block requests for long.
        let finished = false;
        const finish = () => {
          if (finished) return;
          finished = true;
          try {
            const style = window.getComputedStyle(bait);
            const hidden =
              !bait.isConnected ||
              isBaitHidden({
                offsetHeight: bait.offsetHeight,
                offsetWidth: bait.offsetWidth,
                display: style.display,
                visibility: style.visibility,
              });
            bait.remove();
            resolve(hidden);
          } catch {
            resolve(false);
          }
        };
        if (typeof window.requestAnimationFrame === "function") {
          window.requestAnimationFrame(() =>
            window.requestAnimationFrame(finish),
          );
          window.setTimeout(finish, 150);
        } else {
          window.setTimeout(finish, 50);
        }
      } catch {
        resolve(false);
      }
    };
    if (document.body) {
      run();
    } else {
      document.addEventListener("DOMContentLoaded", run, { once: true });
      window.setTimeout(() => resolve(false), 1000);
    }
  });
  return adblockPromise;
}

/**
 * Headers for authenticated API requests. Only the fingerprint hash
 * is sent — never the raw signals. Never throws.
 */
export async function getDeviceSignalHeaders(): Promise<
  Record<string, string>
> {
  if (typeof window === "undefined") return {};
  try {
    const [fingerprint, adblockSuspected] = await Promise.all([
      getDeviceFingerprint(),
      detectAdblockSuspected(),
    ]);
    const headers: Record<string, string> = {};
    if (fingerprint) headers["X-Device-Fingerprint"] = fingerprint;
    const deviceId = getDeviceId();
    if (deviceId) headers["X-Device-Id"] = deviceId;
    if (adblockSuspected) headers["X-Adblock-Suspected"] = "1";
    if (isDevToolsSuspected()) headers["X-DevTools-Suspected"] = "1";
    return headers;
  } catch {
    return {};
  }
}
