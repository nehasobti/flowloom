"use client";

import { useSyncExternalStore } from "react";

export const FAVOURITES_STORAGE_KEY = "flowloom.steps.favourites";
export const RECENT_STORAGE_KEY = "flowloom.steps.recent";
export const MAX_RECENT_STEPS = 5;

export interface StepPreferencesSnapshot {
  readonly favourites: readonly string[];
  readonly recent: readonly string[];
}

const SERVER_SNAPSHOT: StepPreferencesSnapshot = {
  favourites: [],
  recent: [],
};

const listeners = new Set<() => void>();

let cachedFavRaw: string | null | undefined;
let cachedRecentRaw: string | null | undefined;
let cachedSnapshot: StepPreferencesSnapshot = SERVER_SNAPSHOT;

function notifyListeners(): void {
  for (const listener of listeners) {
    listener();
  }
}

export function parseStoredStringList(raw: string | null): string[] {
  if (!raw) {
    return [];
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return [];
    }
    const seen = new Set<string>();
    const result: string[] = [];
    for (const item of parsed) {
      if (typeof item === "string" && item.length > 0 && !seen.has(item)) {
        seen.add(item);
        result.push(item);
      }
    }
    return result;
  } catch {
    return [];
  }
}

export function filterKnownStepTypes(
  stored: readonly string[],
  knownTypes: ReadonlySet<string>,
): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const type of stored) {
    if (knownTypes.has(type) && !seen.has(type)) {
      seen.add(type);
      result.push(type);
    }
  }
  return result;
}

export function toggleFavouriteStepType(current: readonly string[], type: string): string[] {
  if (current.includes(type)) {
    return current.filter((item) => item !== type);
  }
  return [...current, type];
}

export function recordRecentStepType(
  current: readonly string[],
  type: string,
  maxItems: number = MAX_RECENT_STEPS,
): string[] {
  const filtered = current.filter((item) => item !== type);
  return [type, ...filtered].slice(0, maxItems);
}

function getServerSnapshot(): StepPreferencesSnapshot {
  return SERVER_SNAPSHOT;
}

function getClientSnapshot(): StepPreferencesSnapshot {
  if (typeof window === "undefined") {
    return SERVER_SNAPSHOT;
  }
  let favRaw: string | null = null;
  let recentRaw: string | null = null;
  try {
    favRaw = window.localStorage.getItem(FAVOURITES_STORAGE_KEY);
    recentRaw = window.localStorage.getItem(RECENT_STORAGE_KEY);
  } catch {
    return SERVER_SNAPSHOT;
  }

  if (favRaw === cachedFavRaw && recentRaw === cachedRecentRaw) {
    return cachedSnapshot;
  }

  cachedFavRaw = favRaw;
  cachedRecentRaw = recentRaw;
  cachedSnapshot = {
    favourites: parseStoredStringList(favRaw),
    recent: parseStoredStringList(recentRaw),
  };
  return cachedSnapshot;
}

function subscribe(onStoreChange: () => void): () => void {
  listeners.add(onStoreChange);
  const handleStorage = (event: StorageEvent) => {
    if (
      event.key === null ||
      event.key === FAVOURITES_STORAGE_KEY ||
      event.key === RECENT_STORAGE_KEY
    ) {
      onStoreChange();
    }
  };
  window.addEventListener("storage", handleStorage);
  return () => {
    listeners.delete(onStoreChange);
    window.removeEventListener("storage", handleStorage);
  };
}

export function toggleFavouriteStep(type: string): void {
  if (typeof window === "undefined") {
    return;
  }
  try {
    const current = parseStoredStringList(window.localStorage.getItem(FAVOURITES_STORAGE_KEY));
    const next = toggleFavouriteStepType(current, type);
    window.localStorage.setItem(FAVOURITES_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Storage unavailable (private mode or blocked).
  }
  notifyListeners();
}

export function recordRecentStep(type: string): void {
  if (typeof window === "undefined") {
    return;
  }
  try {
    const current = parseStoredStringList(window.localStorage.getItem(RECENT_STORAGE_KEY));
    const next = recordRecentStepType(current, type, MAX_RECENT_STEPS);
    window.localStorage.setItem(RECENT_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Storage unavailable (private mode or blocked).
  }
  notifyListeners();
}

export function useStepPreferences(): StepPreferencesSnapshot {
  return useSyncExternalStore(subscribe, getClientSnapshot, getServerSnapshot);
}
