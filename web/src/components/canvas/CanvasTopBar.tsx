"use client";

import Link from "next/link";
import { useRef } from "react";
import { Button } from "@/components/Button";
import {
  formatRunStatus,
  type RunDetailResponse,
  type RunStatus,
  type RunSummaryResponse,
} from "@/lib/run-types";
import type { GraphErrorResponse } from "@/lib/workflow-types";
import { RunsDropdown } from "./RunsDropdown";
import { TestDataPopover } from "./TestDataPopover";
import styles from "./WorkflowCanvas.module.css";

const RUN_STATUS_CLASS: Record<RunStatus, string> = {
  queued: styles.runStatusQueued ?? "",
  running: styles.runStatusRunning ?? "",
  succeeded: styles.runStatusSucceeded ?? "",
  failed: styles.runStatusFailed ?? "",
};

export interface CanvasTopBarProps {
  workspaceSlug: string;
  workflowId?: string;
  workflowName: string;
  revision: number;
  errors: GraphErrorResponse[];
  canRun?: boolean;
  hasManualTrigger?: boolean;
  runs?: RunSummaryResponse[];
  activeRunId?: string | null;
  activeRun?: RunDetailResponse | null;
  runPopoverOpen?: boolean;
  startingRun?: boolean;
  startRunError?: string | null;
  onToggleRunPopover?: () => void;
  onCloseRunPopover?: () => void;
  onStartRun?: (payload: Record<string, unknown>) => void;
  onSelectRun?: (runId: string) => void;
  onOpenRunsDropdown?: () => void;
  onExitRunView?: () => void;
}

export function CanvasTopBar({
  workspaceSlug,
  workflowId = "",
  workflowName,
  revision,
  errors,
  canRun = false,
  hasManualTrigger = true,
  runs = [],
  activeRunId = null,
  activeRun = null,
  runPopoverOpen = false,
  startingRun = false,
  startRunError = null,
  onToggleRunPopover,
  onCloseRunPopover,
  onStartRun,
  onSelectRun,
  onOpenRunsDropdown,
  onExitRunView,
}: CanvasTopBarProps) {
  const runButtonRef = useRef<HTMLButtonElement>(null);
  const errorCount = errors.length;
  const statusText =
    errorCount === 0 ? "Ready" : `${errorCount} ${errorCount === 1 ? "problem" : "problems"}`;

  const inRunView = activeRunId !== null;
  const disabledReason =
    errorCount > 0
      ? `Fix ${errorCount} ${errorCount === 1 ? "problem" : "problems"} to run`
      : !hasManualTrigger
        ? "Add a Manual trigger to run from here"
        : null;

  const runStatus: RunStatus = activeRun?.status ?? "queued";

  return (
    <div className={styles.topBar}>
      <div className={styles.topBarLeft}>
        <Link href={`/w/${encodeURIComponent(workspaceSlug)}`} className={styles.backLink}>
          ← Workflows
        </Link>
        <span className={styles.divider} aria-hidden="true">
          /
        </span>
        <h1 className={styles.workflowName}>{workflowName}</h1>
        <span className={styles.revisionBadge} title={`Draft revision ${revision}`}>
          v{revision}
        </span>
      </div>

      <div className={styles.topBarRight}>
        {onSelectRun ? (
          <RunsDropdown
            runs={runs}
            activeRunId={activeRunId}
            onSelectRun={onSelectRun}
            onOpen={onOpenRunsDropdown}
          />
        ) : null}

        {inRunView ? (
          <span className={`${styles.runStatusPill} ${RUN_STATUS_CLASS[runStatus]}`} role="status">
            {formatRunStatus(runStatus)}
          </span>
        ) : (
          <span
            className={errorCount === 0 ? styles.statusReady : styles.statusProblems}
            role="status"
          >
            {statusText}
          </span>
        )}

        {canRun ? (
          <div className={styles.runActionAnchor}>
            <span title={disabledReason ?? undefined}>
              <Button
                ref={runButtonRef}
                type="button"
                variant="primary"
                disabled={disabledReason !== null}
                aria-haspopup="dialog"
                aria-expanded={runPopoverOpen}
                onClick={onToggleRunPopover}
              >
                {inRunView ? "Run again" : "Run"}
              </Button>
            </span>
            {onStartRun && onCloseRunPopover ? (
              <TestDataPopover
                workflowId={workflowId}
                open={runPopoverOpen}
                submitting={startingRun}
                serverError={startRunError}
                onClose={onCloseRunPopover}
                onRun={onStartRun}
                anchorRef={runButtonRef}
              />
            ) : null}
          </div>
        ) : null}

        {inRunView && onExitRunView ? (
          <button
            type="button"
            className={styles.closeRunButton}
            onClick={onExitRunView}
            aria-label="Close run"
            title="Close run"
          >
            <svg
              width="14"
              height="14"
              viewBox="0 0 14 14"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              aria-hidden="true"
            >
              <path d="M3 3l8 8M11 3l-8 8" />
            </svg>
          </button>
        ) : null}
      </div>
    </div>
  );
}
