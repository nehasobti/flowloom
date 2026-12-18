"use client";

import { useSyncExternalStore } from "react";

export const RELATIVE_TIME_TICK_MS = 10_000;

const listeners = new Set<() => void>();
let currentNowMs = Date.now();
let intervalId: ReturnType<typeof setInterval> | null = null;
let visibilityBound = false;

function emitTick(): void {
  currentNowMs = Date.now();
  for (const listener of listeners) {
    listener();
  }
}

function stopTimer(): void {
  if (intervalId !== null) {
    clearInterval(intervalId);
    intervalId = null;
  }
}

function startTimerIfVisible(): void {
  if (listeners.size === 0 || intervalId !== null) {
    return;
  }
  if (typeof document !== "undefined" && document.visibilityState === "hidden") {
    return;
  }
  intervalId = setInterval(emitTick, RELATIVE_TIME_TICK_MS);
}

function handleVisibilityChange(): void {
  if (typeof document === "undefined") {
    return;
  }
  if (document.visibilityState === "hidden") {
    stopTimer();
  } else if (listeners.size > 0) {
    emitTick();
    startTimerIfVisible();
  }
}

function subscribe(listener: () => void): () => void {
  if (listeners.size === 0) {
    currentNowMs = Date.now();
  }
  listeners.add(listener);

  if (typeof document !== "undefined" && !visibilityBound) {
    document.addEventListener("visibilitychange", handleVisibilityChange);
    visibilityBound = true;
  }
  startTimerIfVisible();

  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) {
      stopTimer();
      if (typeof document !== "undefined" && visibilityBound) {
        document.removeEventListener("visibilitychange", handleVisibilityChange);
        visibilityBound = false;
      }
    }
  };
}

function getSnapshot(): number {
  return currentNowMs;
}

function getServerSnapshot(): number {
  return 0;
}

/**
 * Subscribes to a single shared 10-second clock tick for relative timestamps.
 * Pauses while the tab is hidden and resumes immediately when visible again.
 */
export function useRelativeTimeTick(): number {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}
