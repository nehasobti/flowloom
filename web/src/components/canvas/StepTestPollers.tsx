"use client";

import { useEffect } from "react";
import type { GetRunActionResult } from "@/app/w/run-actions";
import { useRunPolling } from "@/lib/canvas/use-run-polling";
import type { ActiveStepPoll } from "@/lib/canvas/use-step-tests";
import type { RunDetailResponse } from "@/lib/run-types";

export interface StepTestPollersProps {
  workspaceId: string;
  workflowId: string;
  activePolls: readonly ActiveStepPoll[];
  fetchRun: (workspaceId: string, workflowId: string, runId: string) => Promise<GetRunActionResult>;
  onUnauthorized: () => void;
  onUpdate: (
    poll: ActiveStepPoll,
    run: RunDetailResponse | null,
    pollError: string | null,
    timedOut: boolean,
  ) => void;
}

function StepTestPoller({
  workspaceId,
  workflowId,
  poll,
  fetchRun,
  onUnauthorized,
  onUpdate,
}: Omit<StepTestPollersProps, "activePolls"> & { poll: ActiveStepPoll }) {
  const { run, error, timedOut } = useRunPolling({
    workspaceId,
    workflowId,
    runId: poll.runId,
    initialRun: null,
    fetchRun,
    onUnauthorized,
  });

  useEffect(() => {
    if (run && run.id !== poll.runId) {
      return;
    }
    if (!run && !error && !timedOut) {
      return;
    }
    onUpdate(poll, run, error, timedOut);
  }, [error, onUpdate, poll, run, timedOut]);

  return null;
}

export function StepTestPollers({
  workspaceId,
  workflowId,
  activePolls,
  fetchRun,
  onUnauthorized,
  onUpdate,
}: StepTestPollersProps) {
  return (
    <>
      {activePolls.map((poll) => (
        <StepTestPoller
          key={`${poll.nodeId}:${poll.runId}`}
          workspaceId={workspaceId}
          workflowId={workflowId}
          poll={poll}
          fetchRun={fetchRun}
          onUnauthorized={onUnauthorized}
          onUpdate={onUpdate}
        />
      ))}
    </>
  );
}
