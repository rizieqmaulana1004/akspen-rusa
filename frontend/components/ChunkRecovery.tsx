"use client";

// Global stale-chunk guard: catches chunk load failures that happen
// outside React render (lazy imports, client navigation prefetch)
// before they strand the user on the error boundary. One guarded
// hard reload picks up the new build after a deploy.

import { useEffect } from "react";
import {
  isChunkLoadError,
  isHydrationError,
  reloadOnceForStaleChunk,
} from "@/lib/chunkRecovery";

export function ChunkRecovery() {
  useEffect(() => {
    const onError = (event: ErrorEvent) => {
      const error = event.error ?? event.message;
      if (isChunkLoadError(error) || isHydrationError(error)) {
        reloadOnceForStaleChunk();
      }
    };
    const onRejection = (event: PromiseRejectionEvent) => {
      if (isChunkLoadError(event.reason) || isHydrationError(event.reason)) {
        reloadOnceForStaleChunk();
      }
    };
    window.addEventListener("error", onError);
    window.addEventListener("unhandledrejection", onRejection);
    return () => {
      window.removeEventListener("error", onError);
      window.removeEventListener("unhandledrejection", onRejection);
    };
  }, []);
  return null;
}
