"use client";

import { useEffect, useRef, useState } from "react";
import type { GetRunActionResult } from "@/app/w/run-actions";
import { isRunTerminal, type RunDetailResponse } from "@/lib/run-types";

export const FAST_POLL_INTERVAL_MS = 1_000;
export const SLOW_POLL_INTERVAL_MS = 3_000;
export const SLOW_POLL_THRESHOLD_MS = 30_000;
export const MAX_POLL_DURATION_MS = 5 * 60 * 1_000;

export interface UseRunPollingOptions {
  workspaceId: string;
  workflowId: string;
  runId: string | null;
  initialRun: RunDetailResponse | null;
  fetchRun: (workspaceId: string, workflowId: string, runId: string) => Promise<GetRunActionResult>;
  onUnauthorized: () => void;
  onTerminal?: (run: RunDetailResponse) => void;
}

export interface UseRunPollingState {
  run: RunDetailResponse | null;
  loading: boolean;
  error: string | null;
  timedOut: boolean;
}

interface PollRecord {
  runId: string;
  run: RunDetailResponse | null;
  loading: boolean;
  error: string | null;
  timedOut: boolean;
}

export function useRunPolling({
  workspaceId,
  workflowId,
  runId,
  initialRun,
  fetchRun,
  onUnauthorized,
  onTerminal,
}: UseRunPollingOptions): UseRunPollingState {
  const matchingInitial = initialRun && initialRun.id === runId ? initialRun : null;

  const [record, setRecord] = useState<PollRecord | null>(() =>
    runId
      ? {
          runId,
          run: matchingInitial,
          loading: matchingInitial === null,
          error: null,
          timedOut: false,
        }
      : null,
  );

  const fetchRunRef = useRef(fetchRun);
  const onUnauthorizedRef = useRef(onUnauthorized);
  const onTerminalRef = useRef(onTerminal);
  const initialRunRef = useRef(matchingInitial);

  useEffect(() => {
    fetchRunRef.current = fetchRun;
    onUnauthorizedRef.current = onUnauthorized;
    onTerminalRef.current = onTerminal;
  }, [fetchRun, onTerminal, onUnauthorized]);

  useEffect(() => {
    initialRunRef.current = matchingInitial;
  }, [matchingInitial]);

  useEffect(() => {
    if (!runId) {
      return;
    }

    const seed =
      initialRunRef.current && initialRunRef.current.id === runId ? initialRunRef.current : null;
    if (seed && isRunTerminal(seed.status)) {
      return;
    }

    let cancelled = false;
    let timerId: ReturnType<typeof setTimeout> | null = null;
    let inFlight = false;
    let latestSeq = 0;
    let appliedSeq = 0;
    let finished = false;
    let stoppedForTimeout = false;
    const startedAtMs = Date.now();

    const clearTimer = () => {
      if (timerId !== null) {
        clearTimeout(timerId);
        timerId = null;
      }
    };

    const markTimedOut = () => {
      stoppedForTimeout = true;
      setRecord((prev) => ({
        runId,
        run: prev?.runId === runId ? prev.run : seed,
        loading: false,
        error: prev?.runId === runId ? prev.error : null,
        timedOut: true,
      }));
    };

    const scheduleNext = () => {
      if (cancelled || finished || stoppedForTimeout) {
        return;
      }
      if (typeof document !== "undefined" && document.visibilityState === "hidden") {
        return;
      }
      const elapsed = Date.now() - startedAtMs;
      if (elapsed >= MAX_POLL_DURATION_MS) {
        markTimedOut();
        return;
      }
      const delay =
        elapsed >= SLOW_POLL_THRESHOLD_MS ? SLOW_POLL_INTERVAL_MS : FAST_POLL_INTERVAL_MS;
      const remaining = MAX_POLL_DURATION_MS - elapsed;
      const waitMs = Math.min(delay, Math.max(0, remaining));
      clearTimer();
      timerId = setTimeout(() => {
        timerId = null;
        if (Date.now() - startedAtMs >= MAX_POLL_DURATION_MS) {
          markTimedOut();
          return;
        }
        void pollOnce();
      }, waitMs);
    };

    const pollOnce = async () => {
      if (cancelled || finished || stoppedForTimeout || inFlight) {
        return;
      }
      if (typeof document !== "undefined" && document.visibilityState === "hidden") {
        return;
      }

      inFlight = true;
      const seq = ++latestSeq;
      try {
        const result = await fetchRunRef.current(workspaceId, workflowId, runId);
        if (cancelled || seq < appliedSeq) {
          return;
        }
        appliedSeq = seq;

        if (result.kind === "unauthorized") {
          finished = true;
          onUnauthorizedRef.current();
          return;
        }
        if (result.kind === "notFound") {
          finished = true;
          setRecord({
            runId,
            run: null,
            loading: false,
            error: "Run not found.",
            timedOut: false,
          });
          return;
        }
        if (result.kind === "forbidden") {
          finished = true;
          setRecord({
            runId,
            run: null,
            loading: false,
            error: "You do not have permission to view this run.",
            timedOut: false,
          });
          return;
        }
        if (result.kind === "ok") {
          setRecord({
            runId,
            run: result.run,
            loading: false,
            error: null,
            timedOut: false,
          });
          if (isRunTerminal(result.run.status)) {
            finished = true;
            onTerminalRef.current?.(result.run);
            return;
          }
        } else {
          setRecord((prev) => ({
            runId,
            run: prev?.runId === runId ? prev.run : seed,
            loading: false,
            error: "Flowloom is unavailable. Retrying…",
            timedOut: false,
          }));
        }
      } catch {
        if (!cancelled && seq >= appliedSeq) {
          appliedSeq = seq;
          setRecord((prev) => ({
            runId,
            run: prev?.runId === runId ? prev.run : seed,
            loading: false,
            error: "Flowloom is unavailable. Retrying…",
            timedOut: false,
          }));
        }
      } finally {
        inFlight = false;
      }

      if (!cancelled && !finished && !stoppedForTimeout) {
        scheduleNext();
      }
    };

    const handleVisibilityChange = () => {
      if (cancelled || finished || stoppedForTimeout) {
        return;
      }
      if (document.visibilityState === "hidden") {
        clearTimer();
      } else {
        if (Date.now() - startedAtMs >= MAX_POLL_DURATION_MS) {
          markTimedOut();
          return;
        }
        if (!inFlight) {
          void pollOnce();
        }
      }
    };

    if (typeof document !== "undefined") {
      document.addEventListener("visibilitychange", handleVisibilityChange);
    }

    if (seed) {
      scheduleNext();
    } else {
      void pollOnce();
    }

    return () => {
      cancelled = true;
      clearTimer();
      if (typeof document !== "undefined") {
        document.removeEventListener("visibilitychange", handleVisibilityChange);
      }
    };
  }, [runId, workflowId, workspaceId]);

  if (!runId) {
    return { run: null, loading: false, error: null, timedOut: false };
  }
  if (record && record.runId === runId) {
    return {
      run: record.run,
      loading: record.loading,
      error: record.error,
      timedOut: record.timedOut,
    };
  }
  return {
    run: matchingInitial,
    loading: matchingInitial === null,
    error: null,
    timedOut: false,
  };
}
