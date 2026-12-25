"use client";

// Shared <audio> for voice takes/deliveries/previews. MediaRecorder
// webm blobs carry no duration metadata, so Chrome reports
// duration=Infinity and the native controls show "Infinity" until
// something seeks to the end. On metadata load we do that seek
// once, read the real duration, and rewind — playback itself is
// untouched. If the duration still cannot be read, onDuration
// reports null so callers can say so honestly instead of showing
// a made-up number.

import { useRef } from "react";

export function VoiceAudioPlayer({
  src,
  className,
  ariaLabel,
  onDuration,
  onPlayStateChange,
  id,
}: {
  src: string;
  className?: string;
  ariaLabel?: string;
  onDuration?: (seconds: number | null) => void;
  /** Label Putar/Jeda di card seleksi mengikuti player asli,
   * termasuk pause dari kontrol bawaan. */
  onPlayStateChange?: (playing: boolean) => void;
  id?: string;
}) {
  const fixingRef = useRef(false);
  return (
    <audio
      id={id}
      key={src}
      controls
      preload="metadata"
      src={src}
      aria-label={ariaLabel}
      className={className ?? "min-h-[44px] w-full"}
      onPlay={() => onPlayStateChange?.(true)}
      onPause={() => onPlayStateChange?.(false)}
      onEnded={() => onPlayStateChange?.(false)}
      onLoadedMetadata={(event) => {
        const el = event.currentTarget;
        if (Number.isFinite(el.duration)) {
          onDuration?.(el.duration > 0 ? el.duration : null);
          return;
        }
        if (fixingRef.current) return;
        fixingRef.current = true;
        const onDurationChange = () => {
          if (!Number.isFinite(el.duration)) return;
          el.removeEventListener("durationchange", onDurationChange);
          const real = el.duration;
          try {
            el.currentTime = 0;
          } catch {
            // Rewind is best effort; duration is already fixed.
          }
          fixingRef.current = false;
          onDuration?.(real > 0 ? real : null);
        };
        el.addEventListener("durationchange", onDurationChange);
        try {
          // Seeking far past the end forces the browser to scan
          // the blob and publish the true duration.
          el.currentTime = Number.MAX_SAFE_INTEGER;
        } catch {
          el.removeEventListener("durationchange", onDurationChange);
          fixingRef.current = false;
          onDuration?.(null);
        }
      }}
      onError={() => onDuration?.(null)}
    />
  );
}
