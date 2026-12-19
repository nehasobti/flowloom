import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { GetRunActionResult } from "@/app/w/run-actions";
import {
  FAST_POLL_INTERVAL_MS,
  MAX_POLL_DURATION_MS,
  SLOW_POLL_INTERVAL_MS,
  SLOW_POLL_THRESHOLD_MS,
  useRunPolling,
} from "@/lib/canvas/use-run-polling";
import type { RunDetailResponse, RunStatus } from "@/lib/run-types";

function makeRun(status: RunStatus, id = "run-1"): RunDetailResponse {
  return {
    id,
    workflowId: "wf-1",
    status,
    triggerType: "manual",
    payload: { amount: 250 },
    createdAt: "2026-12-18T10:00:00Z",
    startedAt: status === "queued" ? null : "2026-12-18T10:00:01Z",
    finishedAt: status === "succeeded" || status === "failed" ? "2026-12-18T10:00:02Z" : null,
    error: null,
    nodes: [],
  };
}

function setDocumentVisibility(state: DocumentVisibilityState): void {
  Object.defineProperty(document, "visibilityState", {
    configurable: true,
    get: () => state,
  });
  document.dispatchEvent(new Event("visibilitychange"));
}

beforeEach(() => {
  vi.useFakeTimers();
  setDocumentVisibility("visible");
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("useRunPolling", () => {
  it("polls every 1s, switches to 3s after 30s, and stops on terminal status", async () => {
    let callCount = 0;
    const fetchRun = vi.fn(async (): Promise<GetRunActionResult> => {
      callCount += 1;
      if (callCount >= 34) {
        return { kind: "ok", run: makeRun("succeeded") };
      }
      return { kind: "ok", run: makeRun("running") };
    });
    const onTerminal = vi.fn();

    const { result } = renderHook(() =>
      useRunPolling({
        workspaceId: "ws-1",
        workflowId: "wf-1",
        runId: "run-1",
        initialRun: null,
        fetchRun,
        onUnauthorized: vi.fn(),
        onTerminal,
      }),
    );

    // Initial immediate poll
    await act(async () => {
      await Promise.resolve();
    });
    expect(fetchRun).toHaveBeenCalledTimes(1);

    // Advance 30 seconds -> 30 more polls at 1s interval (total 31)
    for (let i = 0; i < SLOW_POLL_THRESHOLD_MS / FAST_POLL_INTERVAL_MS; i++) {
      await act(async () => {
        await vi.advanceTimersByTimeAsync(FAST_POLL_INTERVAL_MS);
      });
    }
    expect(fetchRun).toHaveBeenCalledTimes(31);

    // After 30s, interval is 3s: advancing 2s should NOT poll yet
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2000);
    });
    expect(fetchRun).toHaveBeenCalledTimes(31);

    // Advancing another 1s (total 3s) triggers poll #32
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });
    expect(fetchRun).toHaveBeenCalledTimes(32);

    // Two more 3s ticks -> #33 running, #34 succeeded -> stops
    await act(async () => {
      await vi.advanceTimersByTimeAsync(SLOW_POLL_INTERVAL_MS);
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(SLOW_POLL_INTERVAL_MS);
    });
    expect(fetchRun).toHaveBeenCalledTimes(34);
    expect(result.current.run?.status).toBe("succeeded");
    expect(onTerminal).toHaveBeenCalledTimes(1);

    // Further time does not trigger more polls
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10_000);
    });
    expect(fetchRun).toHaveBeenCalledTimes(34);
  });

  it("pauses when tab is hidden and resumes when visible", async () => {
    const fetchRun = vi.fn(async (): Promise<GetRunActionResult> => ({
      kind: "ok",
      run: makeRun("running"),
    }));

    renderHook(() =>
      useRunPolling({
        workspaceId: "ws-1",
        workflowId: "wf-1",
        runId: "run-1",
        initialRun: null,
        fetchRun,
        onUnauthorized: vi.fn(),
      }),
    );

    await act(async () => {
      await Promise.resolve();
    });
    expect(fetchRun).toHaveBeenCalledTimes(1);

    act(() => {
      setDocumentVisibility("hidden");
    });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(10_000);
    });
    expect(fetchRun).toHaveBeenCalledTimes(1);

    await act(async () => {
      setDocumentVisibility("visible");
      await Promise.resolve();
    });
    expect(fetchRun).toHaveBeenCalledTimes(2);
  });

  it("ignores stale responses when runId changes before an earlier request resolves", async () => {
    let resolveFirst!: (val: GetRunActionResult) => void;
    const firstPromise = new Promise<GetRunActionResult>((resolve) => {
      resolveFirst = resolve;
    });

    const fetchRun = vi.fn((_ws: string, _wf: string, runId: string) => {
      if (runId === "run-old") {
        return firstPromise;
      }
      return Promise.resolve<GetRunActionResult>({
        kind: "ok",
        run: makeRun("succeeded", "run-new"),
      });
    });

    const { result, rerender } = renderHook(
      ({ runId }: { runId: string }) =>
        useRunPolling({
          workspaceId: "ws-1",
          workflowId: "wf-1",
          runId,
          initialRun: null,
          fetchRun,
          onUnauthorized: vi.fn(),
        }),
      { initialProps: { runId: "run-old" } },
    );

    // Switch to run-new before run-old resolves
    rerender({ runId: "run-new" });
    await act(async () => {
      await Promise.resolve();
    });
    expect(result.current.run?.id).toBe("run-new");

    // Resolve stale run-old response -> must not overwrite run-new
    await act(async () => {
      resolveFirst({ kind: "ok", run: makeRun("failed", "run-old") });
      await Promise.resolve();
    });
    expect(result.current.run?.id).toBe("run-new");
    expect(result.current.run?.status).toBe("succeeded");
  });

  it("stops after 5 minutes and sets timedOut", async () => {
    const fetchRun = vi.fn(async (): Promise<GetRunActionResult> => ({
      kind: "ok",
      run: makeRun("running"),
    }));

    const { result } = renderHook(() =>
      useRunPolling({
        workspaceId: "ws-1",
        workflowId: "wf-1",
        runId: "run-1",
        initialRun: null,
        fetchRun,
        onUnauthorized: vi.fn(),
      }),
    );

    await act(async () => {
      await vi.advanceTimersByTimeAsync(MAX_POLL_DURATION_MS + 5_000);
    });

    expect(result.current.timedOut).toBe(true);
    const countAtTimeout = fetchRun.mock.calls.length;

    await act(async () => {
      await vi.advanceTimersByTimeAsync(20_000);
    });
    expect(fetchRun.mock.calls.length).toBe(countAtTimeout);
  });
});
