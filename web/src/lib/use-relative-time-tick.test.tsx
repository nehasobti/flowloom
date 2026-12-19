import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { formatRunRelativeTime } from "@/lib/run-types";
import { RELATIVE_TIME_TICK_MS, useRelativeTimeTick } from "@/lib/use-relative-time-tick";

function setDocumentVisibility(state: DocumentVisibilityState): void {
  Object.defineProperty(document, "visibilityState", {
    configurable: true,
    get: () => state,
  });
  document.dispatchEvent(new Event("visibilitychange"));
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-18T12:00:00Z"));
  setDocumentVisibility("visible");
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("useRelativeTimeTick", () => {
  it("ticks every 10s, transitions to minutes, and pauses while hidden", () => {
    const startedAt = "2026-12-18T12:00:00Z";
    const { result, unmount } = renderHook(() => useRelativeTimeTick());

    expect(formatRunRelativeTime(startedAt, new Date(result.current))).toBe("0 sec ago");

    act(() => {
      vi.advanceTimersByTime(RELATIVE_TIME_TICK_MS);
    });
    expect(formatRunRelativeTime(startedAt, new Date(result.current))).toBe("10 sec ago");

    // Advance 50s more -> 60s total -> "1 min ago"
    act(() => {
      vi.advanceTimersByTime(50_000);
    });
    expect(formatRunRelativeTime(startedAt, new Date(result.current))).toBe("1 min ago");

    // Hide tab -> timer stops and snapshot does not advance while hidden
    const snapshotBeforeHide = result.current;
    act(() => {
      setDocumentVisibility("hidden");
    });
    act(() => {
      vi.advanceTimersByTime(60_000);
    });
    expect(result.current).toBe(snapshotBeforeHide);

    // Show tab -> immediately updates to "2 min ago" and resumes ticking
    act(() => {
      setDocumentVisibility("visible");
    });
    expect(formatRunRelativeTime(startedAt, new Date(result.current))).toBe("2 min ago");

    unmount();
  });
});
