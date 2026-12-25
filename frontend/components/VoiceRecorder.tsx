"use client";

// Browser microphone recorder for the voice studio: friendly
// permission flow, input picker (when the API exposes devices),
// live level meter (AnalyserNode), record/pause/resume/stop with
// timer. Emits each finished take via onTake; the parent stores it
// (IndexedDB draft) and decides about sending. Browsers without
// getUserMedia/MediaRecorder get an honest message — the parent
// keeps the file-upload fallback visible.

import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from "react";
import { useI18n } from "@/lib/i18n";
import { vt } from "@/lib/voiceText";
import {
  formatDuration,
  levelFromTimeDomain,
  pickRecorderMime,
  sniffAudioMime,
} from "@/lib/voiceTakes";
import { primaryButtonClass, secondaryButtonClass } from "./MarketplaceUi";

type PermissionState = "unknown" | "prompt" | "granted" | "denied";
type RecorderState = "idle" | "recording" | "paused";
/** Yang dilaporkan ke parent: starting ikut, supaya picker
 * proyek/bab terkunci selama prompt izin, bukan hanya saat
 * rekaman sudah jalan. */
export type VoiceRecorderPhase = RecorderState | "starting";

/** Mic yang diaktifkan manual mati sendiri sesudah ini bila
 * tidak dipakai merekam — mic + meter tidak hidup tanpa batas. */
const MIC_IDLE_OFF_MS = 60_000;

export interface VoiceRecorderHandle {
  start: () => void;
  pause: () => void;
  resume: () => void;
  stop: () => void;
}

export const VoiceRecorder = forwardRef<
  VoiceRecorderHandle,
  {
    onTake: (blob: Blob, durationSeconds: number, mimeType: string) => void;
    disabled?: boolean;
    /** False when the workspace tab is hidden: stop any recording
     * (the take still finalizes) and release the mic + meter. */
    active?: boolean;
    /** Card seleksi teks di ruang rekaman ikut mengendalikan
     * recorder yang sama, jadi state-nya dilaporkan ke parent. */
    onStateChange?: (state: VoiceRecorderPhase) => void;
  }
>(function VoiceRecorder({ onTake, disabled = false, active = true, onStateChange }, ref) {
  const { t, lang } = useI18n();
  const [supported, setSupported] = useState<boolean | null>(null);
  const [insecure, setInsecure] = useState(false);
  const [permission, setPermission] = useState<PermissionState>("unknown");
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [deviceId, setDeviceId] = useState("");
  const [state, setState] = useState<RecorderState>("idle");
  // Starting (waiting on mic permission) is its own guarded phase:
  // a second start tap must not open a second recorder.
  const [starting, setStarting] = useState(false);
  const [enabling, setEnabling] = useState(false);
  const [micLive, setMicLive] = useState(false);
  const [micNotice, setMicNotice] = useState<string | null>(null);
  const startingRef = useRef(false);
  const mountedRef = useRef(true);
  const activeRef = useRef(active);
  activeRef.current = active;
  // Naik tiap pindah tab/unmount: hasil await getUserMedia yang
  // datang sesudahnya batal dan track-nya dimatikan, bukan
  // merekam di tab tersembunyi.
  const generationRef = useRef(0);
  const micIdleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const stoppingRef = useRef(false);
  const stateRef = useRef<RecorderState>("idle");
  const [elapsed, setElapsed] = useState(0);
  const [level, setLevel] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const meterSourceRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const rafRef = useRef<number>(0);
  const startedAtRef = useRef(0);
  const accumulatedRef = useRef(0);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const onTakeRef = useRef(onTake);
  onTakeRef.current = onTake;
  const onStateChangeRef = useRef(onStateChange);
  onStateChangeRef.current = onStateChange;
  useEffect(() => {
    stateRef.current = state;
    onStateChangeRef.current?.(starting ? "starting" : state);
  }, [state, starting]);

  useEffect(() => {
    // getUserMedia only exists in a secure context: opening the
    // site over plain http://<LAN-IP> on a phone removes
    // mediaDevices entirely. Say that honestly instead of the
    // generic "browser unsupported" (the fix is the https URL).
    setInsecure(
      typeof window !== "undefined" && window.isSecureContext === false,
    );
    const ok =
      typeof navigator !== "undefined" &&
      !!navigator.mediaDevices?.getUserMedia &&
      typeof MediaRecorder !== "undefined";
    setSupported(ok);
    if (!ok) return;
    let status: PermissionStatus | null = null;
    const sync = () => {
      if (status) setPermission(status.state as PermissionState);
    };
    try {
      // Safari/Firefox throw synchronously for the "microphone"
      // permission name instead of rejecting the promise; an
      // uncaught throw here killed the whole recorder on those
      // phone browsers.
      navigator.permissions
        ?.query({ name: "microphone" as PermissionName })
        .then((s) => {
          status = s;
          sync();
          s.addEventListener("change", sync);
        })
        .catch(() => undefined);
    } catch {
      // Permission state stays "unknown"; enableMic reports truth.
    }
    return () => status?.removeEventListener("change", sync);
  }, []);

  const stopMeter = useCallback(() => {
    cancelAnimationFrame(rafRef.current);
    try {
      meterSourceRef.current?.disconnect();
    } catch {
      // already disconnected
    }
    meterSourceRef.current = null;
    if (mountedRef.current) setLevel(0);
  }, []);

  const startMeter = useCallback((stream: MediaStream) => {
    const Ctx =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!Ctx) return;
    // The meter is decoration: an AudioContext failure on a phone
    // must never take recording down with it.
    try {
      audioCtxRef.current ??= new Ctx();
      const ctx = audioCtxRef.current;
      void ctx.resume().catch(() => undefined);
      try {
        meterSourceRef.current?.disconnect();
      } catch {
        // already disconnected
      }
      const source = ctx.createMediaStreamSource(stream);
      meterSourceRef.current = source;
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 512;
      source.connect(analyser);
      const data = new Uint8Array(analyser.fftSize);
      const tick = () => {
        analyser.getByteTimeDomainData(data);
        setLevel(levelFromTimeDomain(data));
        rafRef.current = requestAnimationFrame(tick);
      };
      tick();
    } catch {
      setLevel(0);
    }
  }, []);

  const releaseStream = useCallback(() => {
    if (micIdleTimerRef.current) clearTimeout(micIdleTimerRef.current);
    micIdleTimerRef.current = null;
    stopMeter();
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    if (mountedRef.current) setMicLive(false);
  }, [stopMeter]);

  const scheduleMicIdleOff = useCallback(() => {
    if (micIdleTimerRef.current) clearTimeout(micIdleTimerRef.current);
    micIdleTimerRef.current = setTimeout(() => {
      micIdleTimerRef.current = null;
      if (stateRef.current !== "idle") return;
      releaseStream();
      if (mountedRef.current) {
        setMicNotice(
          lang === "id"
            ? "Mikrofon dimatikan otomatis karena tidak dipakai. Aktifkan lagi kalau mau merekam."
            : "Microphone turned off automatically while idle. Enable it again to record.",
        );
      }
    }, MIC_IDLE_OFF_MS);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [releaseStream, lang]);

  useEffect(
    () => () => {
      mountedRef.current = false;
      generationRef.current += 1;
      if (timerRef.current) clearInterval(timerRef.current);
      if (recorderRef.current?.state !== "inactive") {
        try {
          recorderRef.current?.stop();
        } catch {
          // already stopped
        }
      }
      releaseStream();
      void audioCtxRef.current?.close().catch(() => undefined);
    },
    [releaseStream],
  );

  const enablingPromiseRef = useRef<Promise<MediaStream | null> | null>(null);
  function enableMic(nextDeviceId = deviceId): Promise<MediaStream | null> {
    // Promise yang sama dibagi: Rekam yang ditekan saat Aktifkan
    // Mic masih menunggu izin ikut menunggu hasil yang sama,
    // bukan batal diam-diam.
    if (enablingPromiseRef.current) return enablingPromiseRef.current;
    if (!activeRef.current) return Promise.resolve(null);
    setError(null);
    setMicNotice(null);
    setEnabling(true);
    const promise = enableMicInner(nextDeviceId).finally(() => {
      if (enablingPromiseRef.current === promise) {
        enablingPromiseRef.current = null;
      }
      if (mountedRef.current) setEnabling(false);
    });
    enablingPromiseRef.current = promise;
    return promise;
  }

  function micCancelled(generation: number): boolean {
    return (
      !mountedRef.current ||
      !activeRef.current ||
      generation !== generationRef.current
    );
  }

  async function enableMicInner(nextDeviceId = deviceId): Promise<MediaStream | null> {
    const generation = generationRef.current;
    try {
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: nextDeviceId
            ? { deviceId: { exact: nextDeviceId } }
            : { echoCancellation: true, noiseSuppression: true },
        });
      } catch (firstErr) {
        const name = firstErr instanceof DOMException ? firstErr.name : "";
        // Phone HALs reject processing constraints / a stale exact
        // deviceId with Overconstrained/NotReadable even though a
        // plain mic works. Retry once with bare audio before
        // declaring failure (permission denial is definitive).
        if (name === "NotAllowedError" || name === "SecurityError") {
          throw firstErr;
        }
        stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      }
      if (micCancelled(generation)) {
        stream.getTracks().forEach((track) => track.stop());
        return null;
      }
      releaseStream();
      streamRef.current = stream;
      setPermission("granted");
      setMicLive(true);
      startMeter(stream);
      scheduleMicIdleOff();
      const all = await navigator.mediaDevices
        .enumerateDevices()
        .catch(() => [] as MediaDeviceInfo[]);
      if (micCancelled(generation)) {
        releaseStream();
        return null;
      }
      setDevices(all.filter((d) => d.kind === "audioinput"));
      return stream;
    } catch (err) {
      if (!mountedRef.current) return null;
      const name = err instanceof DOMException ? err.name : "";
      if (name === "NotAllowedError" || name === "SecurityError") {
        setPermission("denied");
        setError(
          insecure
            ? vt(t, "vstudio.micInsecure")
            : vt(t, "vstudio.micDeniedHelp"),
        );
      } else if (name === "NotFoundError" || name === "OverconstrainedError") {
        setError(vt(t, "vstudio.micNoDevice"));
      } else if (name === "NotReadableError" || name === "AbortError") {
        // Mic held by another app / a call on the phone.
        setError(vt(t, "vstudio.micBusy"));
      } else {
        setError(vt(t, "vstudio.micError"));
      }
      return null;
    }
  }

  function startTimer() {
    startedAtRef.current = Date.now();
    timerRef.current = setInterval(() => {
      setElapsed(
        accumulatedRef.current + (Date.now() - startedAtRef.current) / 1000,
      );
    }, 250);
  }

  function freezeTimer() {
    accumulatedRef.current += (Date.now() - startedAtRef.current) / 1000;
    if (timerRef.current) clearInterval(timerRef.current);
    timerRef.current = null;
    setElapsed(accumulatedRef.current);
  }

  async function startRecording() {
    if (startingRef.current || stoppingRef.current || stateRef.current !== "idle") return;
    if (!activeRef.current) {
      setError(
        lang === "id"
          ? "Ruang rekaman sedang tidak aktif. Kembali ke tab Ruang Kerja untuk merekam."
          : "The recording room is not active. Return to the Workspace tab to record.",
      );
      return;
    }
    startingRef.current = true;
    setStarting(true);
    setError(null);
    try {
      await startRecordingInner();
    } finally {
      startingRef.current = false;
      setStarting(false);
    }
  }

  async function startRecordingInner() {
    // A stream enabled earlier can be dead by now on a phone (app
    // switch, incoming call, OS reclaiming the mic): recording it
    // produces an empty/silent take. Re-open when no track is live.
    const generation = generationRef.current;
    const existing = streamRef.current;
    const stream =
      existing &&
      existing.getAudioTracks().some((track) => track.readyState === "live")
        ? existing
        : await enableMic();
    if (!stream) return;
    // Pindah tab/unmount saat prompt izin: jangan mulai merekam
    // di tab tersembunyi, matikan mic-nya.
    if (micCancelled(generation)) {
      releaseStream();
      return;
    }
    if (micIdleTimerRef.current) clearTimeout(micIdleTimerRef.current);
    micIdleTimerRef.current = null;
    const mime = pickRecorderMime((m) => {
      try {
        return MediaRecorder.isTypeSupported(m);
      } catch {
        return false;
      }
    });
    let recorder: MediaRecorder;
    try {
      recorder = mime
        ? new MediaRecorder(stream, { mimeType: mime })
        : new MediaRecorder(stream);
    } catch {
      // Claimed-supported mime that the constructor rejects (seen
      // on phone browsers): fall back to the browser default
      // instead of declaring recording unsupported.
      try {
        recorder = new MediaRecorder(stream);
      } catch {
        setError(vt(t, "vstudio.micUnsupported"));
        return;
      }
    }
    chunksRef.current = [];
    accumulatedRef.current = 0;
    setElapsed(0);
    recorder.ondataavailable = (e) => {
      if (e.data.size > 0) chunksRef.current.push(e.data);
    };
    recorder.onerror = () => {
      if (timerRef.current) clearInterval(timerRef.current);
      timerRef.current = null;
      stoppingRef.current = false;
      setState("idle");
      setElapsed(0);
      accumulatedRef.current = 0;
      releaseStream();
      setError(vt(t, "vstudio.micRecordError"));
    };
    recorder.onstop = () => {
      const duration = accumulatedRef.current;
      const chunks = chunksRef.current;
      chunksRef.current = [];
      stoppingRef.current = false;
      setState("idle");
      setElapsed(0);
      accumulatedRef.current = 0;
      // Mic + level meter off as soon as the take ends; the next
      // recording re-opens the mic.
      releaseStream();
      const raw = new Blob(chunks);
      if (raw.size === 0) {
        // Never drop a take silently: the user must know nothing
        // was captured and why to retry / upload instead.
        setError(vt(t, "vstudio.micEmptyTake"));
        return;
      }
      void (async () => {
        // Trust the bytes over a missing/generic mimeType: a
        // mislabeled blob will not play and its filename family
        // fails the backend magic-byte check.
        let type = recorder.mimeType || mime || "";
        if (!type.startsWith("audio/")) {
          const head = new Uint8Array(
            await raw.slice(0, 64).arrayBuffer().catch(() => new ArrayBuffer(0)),
          );
          type = sniffAudioMime(head) ?? "audio/webm";
        }
        onTakeRef.current(new Blob(chunks, { type }), duration, type);
      })();
    };
    recorderRef.current = recorder;
    try {
      recorder.start(1000);
    } catch {
      setError(vt(t, "vstudio.micRecordError"));
      return;
    }
    setState("recording");
    startTimer();
  }

  function pauseRecording() {
    if (recorderRef.current?.state === "recording") {
      try {
        recorderRef.current.pause();
      } catch {
        setError(vt(t, "vstudio.micRecordError"));
        return;
      }
      freezeTimer();
      setState("paused");
    }
  }

  function resumeRecording() {
    if (recorderRef.current?.state === "paused") {
      try {
        recorderRef.current.resume();
      } catch {
        setError(vt(t, "vstudio.micRecordError"));
        return;
      }
      setState("recording");
      startTimer();
    }
  }

  function stopRecording() {
    // Double Stop must not freeze the timer twice (that doubled the
    // reported duration) or stop an already-stopping recorder.
    if (stoppingRef.current || stateRef.current === "idle") return;
    stoppingRef.current = true;
    if (stateRef.current === "recording") freezeTimer();
    if (recorderRef.current && recorderRef.current.state !== "inactive") {
      try {
        recorderRef.current.stop();
      } catch {
        stoppingRef.current = false;
        setState("idle");
        releaseStream();
        setError(vt(t, "vstudio.micRecordError"));
      }
    } else {
      stoppingRef.current = false;
      setState("idle");
      releaseStream();
    }
  }

  // Leaving the workspace tab: finalize any take, then mic off.
  // Idle with an enabled mic also releases — no live track or
  // running meter behind another tab.
  useEffect(() => {
    if (active) return;
    generationRef.current += 1;
    if (stateRef.current !== "idle") stopRecording();
    else releaseStream();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active]);

  useImperativeHandle(ref, () => ({
    start: () => void startRecording(),
    pause: pauseRecording,
    resume: resumeRecording,
    stop: stopRecording,
  }));

  if (supported === false) {
    return (
      <p
        role="note"
        className="rounded-xl border border-ice-deep/20 bg-ice-soft/60 px-4 py-3 text-sm font-medium leading-relaxed text-ink/80 dark:border-ice/25 dark:bg-ice/10 dark:text-white/80"
      >
        {insecure
          ? vt(t, "vstudio.micInsecure")
          : vt(t, "vstudio.micUnsupported")}
      </p>
    );
  }

  const permissionLabel =
    permission === "granted"
      ? vt(t, "vstudio.micPermissionGranted")
      : permission === "denied"
        ? vt(t, "vstudio.micPermissionDenied")
        : permission === "prompt"
          ? vt(t, "vstudio.micPermissionPrompt")
          : vt(t, "vstudio.micPermissionUnknown");

  return (
    <div>
      <p className="text-sm leading-relaxed text-ink/70 dark:text-white/70">
        {vt(t, "vstudio.micExplain")}
      </p>
      <p className="mt-2 text-sm font-semibold text-ink/70 dark:text-white/70" aria-live="polite">
        {permissionLabel}
      </p>
      {error && (
        <p role="alert" className="mt-2 text-sm font-semibold text-red-700 dark:text-red-300">
          {error}
        </p>
      )}
      {micNotice && (
        <p role="status" className="mt-2 text-sm font-semibold text-ice-deep dark:text-ice-bright">
          {micNotice}
        </p>
      )}

      {devices.length > 1 && (
        <div className="mt-3">
          <label
            htmlFor="voice-input-device"
            className="mb-1 block text-sm font-semibold text-ink/80 dark:text-white/80"
          >
            {vt(t, "vstudio.inputDevice")}
          </label>
          <select
            id="voice-input-device"
            value={deviceId}
            disabled={state !== "idle" || starting || enabling}
            onChange={(e) => {
              const previous = deviceId;
              const next = e.target.value;
              setDeviceId(next);
              void enableMic(next).then((stream) => {
                if (!stream && mountedRef.current) setDeviceId(previous);
              });
            }}
            className="min-h-[48px] w-full max-w-md rounded-xl border border-ice-deep/25 bg-white px-3 font-semibold text-ink dark:border-white/20 dark:bg-graphite dark:text-white"
          >
            <option value="">{vt(t, "vstudio.inputDefault")}</option>
            {devices.map((d, i) => (
              <option key={d.deviceId || i} value={d.deviceId}>
                {d.label || `${vt(t, "vstudio.inputDevice")} ${i + 1}`}
              </option>
            ))}
          </select>
        </div>
      )}

      <div className="mt-4 flex flex-wrap items-center gap-3">
        {!micLive && state === "idle" && (
          <button
            type="button"
            disabled={disabled || supported === null || starting || enabling}
            onClick={() => void enableMic()}
            className={secondaryButtonClass}
          >
            {enabling
              ? lang === "id"
                ? "Mengaktifkan mikrofon…"
                : "Enabling microphone…"
              : vt(t, "vstudio.micEnable")}
          </button>
        )}
        {micLive && state === "idle" && (
          <button
            type="button"
            disabled={starting || enabling}
            onClick={() => {
              releaseStream();
              setMicNotice(
                lang === "id" ? "Mikrofon dimatikan." : "Microphone turned off.",
              );
            }}
            className={secondaryButtonClass}
          >
            {lang === "id" ? "Matikan Mic" : "Turn Mic Off"}
          </button>
        )}
        {state === "idle" ? (
          <button
            type="button"
            disabled={disabled || supported === null || starting}
            onClick={() => void startRecording()}
            className={primaryButtonClass}
          >
            <span aria-hidden="true" className="mr-2 inline-block h-3 w-3 rounded-full bg-current" />
            {starting
              ? lang === "id"
                ? "Menunggu izin mikrofon…"
                : "Waiting for microphone…"
              : vt(t, "vstudio.record")}
          </button>
        ) : (
          <>
            {state === "recording" ? (
              <button type="button" onClick={pauseRecording} className={secondaryButtonClass}>
                {vt(t, "vstudio.pause")}
              </button>
            ) : (
              <button type="button" onClick={resumeRecording} className={secondaryButtonClass}>
                {vt(t, "vstudio.resume")}
              </button>
            )}
            <button type="button" onClick={stopRecording} className={primaryButtonClass}>
              {vt(t, "vstudio.stop")}
            </button>
          </>
        )}
        <span className="text-lg font-semibold tabular-nums text-navy dark:text-white" aria-live="off">
          {formatDuration(elapsed)}
        </span>
        <span aria-live="polite" className="text-sm font-semibold text-ink/70 dark:text-white/70">
          {state === "recording"
            ? vt(t, "vstudio.recordingNow")
            : state === "paused"
              ? vt(t, "vstudio.pausedNow")
              : ""}
        </span>
      </div>

      <div className="mt-3 max-w-md">
        <span className="text-xs font-semibold uppercase tracking-wide text-ink/55 dark:text-white/55">
          {vt(t, "vstudio.levelLabel")}
        </span>
        <div
          role="meter"
          aria-label={vt(t, "vstudio.levelLabel")}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(level * 100)}
          className="mt-1 h-3 overflow-hidden rounded-full bg-ice-soft dark:bg-white/10"
        >
          <div
            className="h-full rounded-full bg-ice-deep transition-[width] duration-75 dark:bg-ice-bright"
            style={{ width: `${Math.round(level * 100)}%` }}
          />
        </div>
      </div>
    </div>
  );
});
