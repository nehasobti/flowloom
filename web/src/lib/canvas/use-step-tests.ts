"use client";

import { useCallback, useRef, useState } from "react";
import type { StartRunActionResult } from "@/app/w/run-actions";
import { isRunTerminal, type RunDetailResponse } from "@/lib/run-types";
import type { WorkflowGraph } from "@/lib/workflow-types";
import { canonicalizeJson } from "./canonical-json";
import { getLastAttemptByNodeId } from "./data-fields";
import type { StepTestRecord } from "./step-test";

export interface UseStepTestsOptions {
  workspaceId: string;
  workflowId: string;
  startStepTest: (
    workspaceId: string,
    workflowId: string,
    nodeId: string,
    input: Record<string, unknown>,
    sourceRunId: string | null,
  ) => Promise<StartRunActionResult>;
  onFlushAutosave: () => Promise<boolean>;
  onUnauthorized: () => void;
}

export interface StartStepTestOutcome {
  ok: boolean;
  errorMessage: string | null;
}

export interface ActiveStepPoll {
  nodeId: string;
  runId: string;
  seq: number;
}

export function useStepTests({
  workspaceId,
  workflowId,
  startStepTest,
  onFlushAutosave,
  onUnauthorized,
}: UseStepTestsOptions) {
  const [stepTestsByNodeId, setStepTestsByNodeId] = useState<ReadonlyMap<string, StepTestRecord>>(
    () => new Map(),
  );
  const [startingNodeIds, setStartingNodeIds] = useState<ReadonlySet<string>>(() => new Set());
  const [activePolls, setActivePolls] = useState<readonly ActiveStepPoll[]>([]);
  const [testStartSeqByNodeId, setTestStartSeqByNodeId] = useState<ReadonlyMap<string, number>>(
    () => new Map(),
  );

  const inFlightStartNodesRef = useRef<Set<string>>(new Set());
  const latestSeqByNodeRef = useRef<Map<string, number>>(new Map());

  const applyPollUpdate = useCallback(
    (
      poll: ActiveStepPoll,
      run: RunDetailResponse | null,
      pollError: string | null,
      timedOut: boolean,
    ) => {
      if (latestSeqByNodeRef.current.get(poll.nodeId) !== poll.seq) {
        return;
      }
      setStepTestsByNodeId((prev) => {
        const current = prev.get(poll.nodeId);
        if (current && current.runId !== poll.runId) {
          return prev;
        }
        const attempts = run ? getLastAttemptByNodeId(run) : null;
        const exec = attempts?.get(poll.nodeId) ?? null;
        const nextRecord: StepTestRecord = {
          runId: poll.runId,
          nodeId: poll.nodeId,
          status: run?.status ?? current?.status ?? "queued",
          execution: exec ?? current?.execution ?? null,
          errorMessage:
            pollError ??
            exec?.error?.message ??
            run?.error?.message ??
            (run?.status === "failed" ? "Step test failed." : null),
          timedOut,
          startedAt: run?.startedAt ?? run?.createdAt ?? current?.startedAt ?? null,
          finishedAt: run?.finishedAt ?? current?.finishedAt ?? null,
        };
        const next = new Map(prev);
        next.set(poll.nodeId, nextRecord);
        return next;
      });

      if (timedOut || (run && isRunTerminal(run.status))) {
        setActivePolls((prev) =>
          prev.filter((p) => !(p.nodeId === poll.nodeId && p.runId === poll.runId)),
        );
      }
    },
    [],
  );

  const clearStaleStepTests = useCallback(
    (previousGraph: WorkflowGraph, nextGraph: WorkflowGraph) => {
      const nextById = new Map(nextGraph.nodes.map((node) => [node.id, node]));
      const staleIds = new Set<string>();
      for (const prevNode of previousGraph.nodes) {
        const nextNode = nextById.get(prevNode.id);
        if (
          !nextNode ||
          nextNode.type !== prevNode.type ||
          canonicalizeJson(nextNode.parameters) !== canonicalizeJson(prevNode.parameters)
        ) {
          staleIds.add(prevNode.id);
        }
      }
      if (staleIds.size === 0) {
        return;
      }
      for (const id of staleIds) {
        latestSeqByNodeRef.current.set(id, (latestSeqByNodeRef.current.get(id) ?? 0) + 1);
      }
      setActivePolls((prev) => prev.filter((p) => !staleIds.has(p.nodeId)));
      setStepTestsByNodeId((prev) => {
        let changed = false;
        const next = new Map(prev);
        for (const id of staleIds) {
          if (next.delete(id)) {
            changed = true;
          }
        }
        return changed ? next : prev;
      });
    },
    [],
  );

  const runStepTest = useCallback(
    async (
      nodeId: string,
      input: Record<string, unknown>,
      sourceRunId: string | null,
    ): Promise<StartStepTestOutcome> => {
      if (inFlightStartNodesRef.current.has(nodeId)) {
        return { ok: false, errorMessage: null };
      }
      inFlightStartNodesRef.current.add(nodeId);
      setStartingNodeIds((prev) => {
        const next = new Set(prev);
        next.add(nodeId);
        return next;
      });

      try {
        const saved = await onFlushAutosave();
        if (!saved) {
          return { ok: false, errorMessage: "Save your changes first, then try again." };
        }

        const seq = (latestSeqByNodeRef.current.get(nodeId) ?? 0) + 1;
        latestSeqByNodeRef.current.set(nodeId, seq);

        const result = await startStepTest(workspaceId, workflowId, nodeId, input, sourceRunId);
        if (result.kind === "unauthorized") {
          onUnauthorized();
          return { ok: false, errorMessage: null };
        }
        if (latestSeqByNodeRef.current.get(nodeId) !== seq) {
          return { ok: false, errorMessage: null };
        }
        if (result.kind === "error") {
          return { ok: false, errorMessage: result.message };
        }

        const startedRun = result.run;
        const nowIso = new Date().toISOString();
        setStepTestsByNodeId((prev) => {
          const next = new Map(prev);
          next.set(nodeId, {
            runId: startedRun.id,
            nodeId,
            status: startedRun.status,
            execution: null,
            errorMessage: null,
            timedOut: false,
            startedAt: nowIso,
            finishedAt: null,
          });
          return next;
        });
        setTestStartSeqByNodeId((prev) => {
          const next = new Map(prev);
          next.set(nodeId, (prev.get(nodeId) ?? 0) + 1);
          return next;
        });
        setActivePolls((prev) => [
          ...prev.filter((p) => p.nodeId !== nodeId),
          { nodeId, runId: startedRun.id, seq },
        ]);
        return { ok: true, errorMessage: null };
      } catch {
        return { ok: false, errorMessage: "Flowloom is unavailable. Try again in a moment." };
      } finally {
        inFlightStartNodesRef.current.delete(nodeId);
        setStartingNodeIds((prev) => {
          if (!prev.has(nodeId)) {
            return prev;
          }
          const next = new Set(prev);
          next.delete(nodeId);
          return next;
        });
      }
    },
    [onFlushAutosave, onUnauthorized, startStepTest, workflowId, workspaceId],
  );

  return {
    stepTestsByNodeId,
    testStartSeqByNodeId,
    startingNodeIds,
    activePolls,
    applyPollUpdate,
    clearStaleStepTests,
    runStepTest,
  };
}
