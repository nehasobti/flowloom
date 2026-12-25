"use client";

import { useEffect, useMemo, useRef } from "react";
import { sortRunSteps } from "@/lib/canvas/run-to-flow";
import { useRelativeTimeTick } from "@/lib/use-relative-time-tick";
import {
  computeDurationMs,
  formatDurationMs,
  formatRunRelativeTime,
  formatRunStatus,
  type NodeExecutionResponse,
  type NodeExecutionStatus,
  type RunDetailResponse,
} from "@/lib/run-types";
import { JsonTree } from "./JsonTree";
import styles from "./WorkflowCanvas.module.css";

const STEP_STATUS_ICON: Record<NodeExecutionStatus, string> = {
  queued: "◷",
  running: "●",
  succeeded: "✓",
  failed: "✕",
};

const STEP_STATUS_CLASS: Record<NodeExecutionStatus, string> = {
  queued: styles.stepIconQueued ?? "",
  running: styles.stepIconRunning ?? "",
  succeeded: styles.stepIconSucceeded ?? "",
  failed: styles.stepIconFailed ?? "",
};

export interface RunResultsPanelProps {
  run: RunDetailResponse | null;
  loading: boolean;
  pollError: string | null;
  timedOut: boolean;
  selectedNodeId: string | null;
  onSelectNode: (nodeId: string) => void;
  focusRequestSeq?: number;
  onFocusRequestHandled?: (seq: number) => void;
}

export function RunResultsPanel({
  run,
  loading,
  pollError,
  timedOut,
  selectedNodeId,
  onSelectNode,
  focusRequestSeq = 0,
  onFocusRequestHandled,
}: RunResultsPanelProps) {
  const stepButtonRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const lastHandledFocusSeqRef = useRef(0);
  const tickNowMs = useRelativeTimeTick();
  const effectiveNowMs = tickNowMs > 0 ? tickNowMs : undefined;
  const runDurationMs = run
    ? computeDurationMs(run.startedAt ?? run.createdAt, run.finishedAt, effectiveNowMs)
    : null;
  const runStartedLabel = run
    ? formatRunRelativeTime(
        run.startedAt ?? run.createdAt,
        effectiveNowMs !== undefined ? new Date(effectiveNowMs) : undefined,
      )
    : null;

  const orderedSteps: NodeExecutionResponse[] = useMemo(
    () => (run ? sortRunSteps(run.nodes) : []),
    [run],
  );

  useEffect(() => {
    if (
      focusRequestSeq <= 0 ||
      focusRequestSeq === lastHandledFocusSeqRef.current ||
      !selectedNodeId
    ) {
      return;
    }
    const idx = orderedSteps.findIndex((step) => step.nodeId === selectedNodeId);
    if (idx >= 0) {
      lastHandledFocusSeqRef.current = focusRequestSeq;
      stepButtonRefs.current[idx]?.focus();
      onFocusRequestHandled?.(focusRequestSeq);
    }
  }, [focusRequestSeq, onFocusRequestHandled, orderedSteps, selectedNodeId]);

  const selectedStep = useMemo(() => {
    if (!orderedSteps.length) {
      return null;
    }
    if (selectedNodeId) {
      const match = orderedSteps.find((step) => step.nodeId === selectedNodeId);
      if (match) {
        return match;
      }
    }
    return orderedSteps[0] ?? null;
  }, [orderedSteps, selectedNodeId]);

  const handleStepKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>, index: number) => {
    if (orderedSteps.length === 0) {
      return;
    }
    let nextIndex: number | null = null;
    if (event.key === "ArrowDown") {
      nextIndex = (index + 1) % orderedSteps.length;
    } else if (event.key === "ArrowUp") {
      nextIndex = (index - 1 + orderedSteps.length) % orderedSteps.length;
    } else if (event.key === "Home") {
      nextIndex = 0;
    } else if (event.key === "End") {
      nextIndex = orderedSteps.length - 1;
    }

    if (nextIndex !== null) {
      event.preventDefault();
      const target = orderedSteps[nextIndex];
      if (target) {
        onSelectNode(target.nodeId);
        stepButtonRefs.current[nextIndex]?.focus();
      }
    }
  };

  return (
    <aside className={styles.resultsPanel} aria-label="Run results">
      {loading && !run ? <div className={styles.resultsLoading}>Loading run results…</div> : null}

      {pollError ? (
        <div role="alert" className={styles.runErrorBox}>
          {pollError}
        </div>
      ) : null}

      {timedOut ? (
        <div role="status" className={styles.runTimeoutBanner}>
          Still running — refresh to check again
        </div>
      ) : null}

      {run ? (
        <>
          <div className={styles.resultsMetaHeader}>
            <span className={styles.resultsMetaStatus}>{formatRunStatus(run.status)}</span>
            <span className={styles.resultsMetaSource}>
              {run.versionNumber != null ? `Version ${run.versionNumber}` : "Draft"}
            </span>
            {runDurationMs !== null ? (
              <span className={styles.resultsMetaItem}>{formatDurationMs(runDurationMs)}</span>
            ) : null}
            {runStartedLabel ? (
              <span className={styles.resultsMetaItem}>started {runStartedLabel}</span>
            ) : null}
          </div>

          {run.error ? (
            <div role="alert" className={styles.runErrorBox}>
              <div className={styles.runErrorCode}>{run.error.code}</div>
              <div className={styles.runErrorMessage}>{run.error.message}</div>
            </div>
          ) : null}

          <section className={styles.resultsSection}>
            <h2 className={styles.resultsHeading}>Test data</h2>
            <JsonTree value={run.payload} />
          </section>

          <section className={styles.resultsSection}>
            <h2 className={styles.resultsHeading}>Steps ({orderedSteps.length})</h2>
            {orderedSteps.length === 0 ? (
              <p className={styles.resultsMuted}>Waiting for a worker to execute the first step…</p>
            ) : (
              <div role="listbox" aria-label="Executed steps" className={styles.stepsList}>
                {orderedSteps.map((step, index) => {
                  const isSelected = selectedStep?.nodeId === step.nodeId;
                  const durationMs = computeDurationMs(step.startedAt, step.finishedAt);
                  const durationText = durationMs !== null ? formatDurationMs(durationMs) : "—";
                  return (
                    <button
                      key={`${step.nodeId}-${step.attempt}`}
                      ref={(el) => {
                        stepButtonRefs.current[index] = el;
                      }}
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      className={
                        isSelected
                          ? `${styles.stepItem} ${styles.stepItemSelected}`
                          : styles.stepItem
                      }
                      onClick={() => onSelectNode(step.nodeId)}
                      onKeyDown={(event) => handleStepKeyDown(event, index)}
                    >
                      <span
                        className={`${styles.stepIcon} ${STEP_STATUS_CLASS[step.status]}`}
                        aria-hidden="true"
                      >
                        {STEP_STATUS_ICON[step.status]}
                      </span>
                      <span className={styles.stepInfo}>
                        <span className={styles.stepName}>{step.name}</span>
                        <span className={styles.stepSubline}>
                          <span>{formatRunStatus(step.status)}</span>
                          {step.attempt > 1 ? <span>· attempt {step.attempt}</span> : null}
                        </span>
                      </span>
                      <span className={styles.stepDuration}>{durationText}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </section>

          {selectedStep ? (
            <section className={styles.resultsSection} aria-label="Selected step details">
              <h2 className={styles.resultsHeading}>{selectedStep.name}</h2>

              {selectedStep.type === "if" && selectedStep.outputPort ? (
                <p className={styles.branchOutcome}>Took the {selectedStep.outputPort} branch</p>
              ) : null}

              {selectedStep.error ? (
                <div role="alert" className={styles.runErrorBox}>
                  <div className={styles.runErrorCode}>{selectedStep.error.code}</div>
                  <div className={styles.runErrorMessage}>{selectedStep.error.message}</div>
                </div>
              ) : null}

              <div className={styles.ioGroup}>
                <h3 className={styles.ioHeading}>Input</h3>
                {selectedStep.input !== null ? (
                  <JsonTree value={selectedStep.input} />
                ) : (
                  <p className={styles.resultsMuted}>None</p>
                )}
              </div>

              <div className={styles.ioGroup}>
                <h3 className={styles.ioHeading}>Output</h3>
                {selectedStep.output !== null ? (
                  <JsonTree value={selectedStep.output} />
                ) : (
                  <p className={styles.resultsMuted}>None</p>
                )}
              </div>
            </section>
          ) : null}
        </>
      ) : null}
    </aside>
  );
}
