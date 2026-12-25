"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";
import type { ListWorkflowVersionsActionResult } from "@/app/w/workflow-actions";
import { Button } from "@/components/Button";
import { formatGraphError } from "@/lib/canvas/graph-error-text";
import type { NodeSettingsProblem } from "@/lib/canvas/step-settings";
import type { AutosaveStatus } from "@/lib/canvas/use-draft-autosave";
import {
  formatRunStatus,
  type RunDetailResponse,
  type RunStatus,
  type RunSummaryResponse,
} from "@/lib/run-types";
import type { GraphErrorResponse, PublishedWorkflowInfo } from "@/lib/workflow-types";
import { RunsDropdown } from "./RunsDropdown";
import { TestDataPopover } from "./TestDataPopover";
import { VersionsDropdown } from "./VersionsDropdown";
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
  revision?: number;
  publishedInfo?: PublishedWorkflowInfo | null;
  activeVersionNumber?: number | null;
  versionsOpen?: boolean;
  versionsRefreshKey?: number;
  onVersionsOpenChange?: (open: boolean) => void;
  loadVersions?: (before?: number | null) => Promise<ListWorkflowVersionsActionResult>;
  onSelectVersion?: (versionNumber: number) => void;
  onUnauthorized?: () => void;
  errors: GraphErrorResponse[];
  nodeNames?: ReadonlyMap<string, string>;
  settingsProblems?: NodeSettingsProblem[];
  autosaveStatus?: AutosaveStatus;
  onRetrySave?: () => void;
  onSelectErrorNode?: (nodeId: string) => void;
  canRun?: boolean;
  hasTrigger?: boolean;
  isWebhookTrigger?: boolean;
  onOpenPublishDialog?: () => void;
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
  canUndo?: boolean;
  canRedo?: boolean;
  undoLabel?: string | null;
  redoLabel?: string | null;
  onUndo?: () => void;
  onRedo?: () => void;
}

export function CanvasTopBar({
  workspaceSlug,
  workflowId = "",
  workflowName,
  publishedInfo = null,
  activeVersionNumber = null,
  versionsOpen = false,
  versionsRefreshKey = 0,
  onVersionsOpenChange,
  loadVersions,
  onSelectVersion,
  onUnauthorized,
  errors,
  nodeNames,
  settingsProblems = [],
  autosaveStatus = "idle",
  onRetrySave,
  onSelectErrorNode,
  canRun = false,
  hasTrigger = true,
  isWebhookTrigger = false,
  onOpenPublishDialog,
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
  canUndo = false,
  canRedo = false,
  undoLabel = null,
  redoLabel = null,
  onUndo,
  onRedo,
}: CanvasTopBarProps) {
  const runButtonRef = useRef<HTMLButtonElement>(null);
  const problemsRef = useRef<HTMLDivElement>(null);
  const [problemsOpen, setProblemsOpen] = useState(false);
  const problemsMenuId = useId();

  useEffect(() => {
    if (!problemsOpen) {
      return;
    }
    const handlePointerDown = (event: MouseEvent) => {
      const target = event.target as Node | null;
      if (target && !problemsRef.current?.contains(target)) {
        setProblemsOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setProblemsOpen(false);
      }
    };
    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [problemsOpen]);

  const errorCount = errors.length + settingsProblems.length;
  const statusText =
    errorCount === 0 ? "Ready" : `${errorCount} ${errorCount === 1 ? "problem" : "problems"}`;

  const inRunView = activeRunId !== null;
  const inVersionView = activeVersionNumber !== null;
  const disabledReason =
    errorCount > 0
      ? `Fix ${errorCount} ${errorCount === 1 ? "problem" : "problems"} first`
      : !hasTrigger
        ? "Add a trigger to run from here"
        : null;

  const publishDisabledReason =
    autosaveStatus === "conflict"
      ? "Edited elsewhere – Reload"
      : errorCount > 0
        ? `Fix ${errorCount} ${errorCount === 1 ? "problem" : "problems"} first`
        : !hasTrigger
          ? "Add a trigger first"
          : publishedInfo !== null && !publishedInfo.hasUnpublishedChanges
            ? "No changes to publish"
            : null;

  const publishStatusText =
    publishedInfo === null
      ? "Not published"
      : publishedInfo.hasUnpublishedChanges
        ? `Version ${publishedInfo.versionNumber} live · Unpublished changes`
        : `Version ${publishedInfo.versionNumber} live`;

  const publishBadgeClass =
    publishedInfo === null
      ? styles.publishBadgeDraft
      : publishedInfo.hasUnpublishedChanges
        ? styles.publishBadgeChanged
        : styles.publishBadgeLive;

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
        <h1 className={styles.workflowName} title={workflowName}>
          {workflowName}
        </h1>
        {loadVersions && onSelectVersion && onVersionsOpenChange ? (
          <VersionsDropdown
            open={versionsOpen}
            onOpenChange={onVersionsOpenChange}
            publishedInfo={publishedInfo}
            activeVersionNumber={activeVersionNumber}
            refreshKey={versionsRefreshKey}
            loadVersions={loadVersions}
            onSelectVersion={onSelectVersion}
            onUnauthorized={onUnauthorized}
          />
        ) : (
          <span className={publishBadgeClass} title={publishStatusText}>
            {publishedInfo === null ? (
              "Not published"
            ) : publishedInfo.hasUnpublishedChanges ? (
              <>
                <span className={styles.publishBadgeDot} aria-hidden="true" />
                <span>Version {publishedInfo.versionNumber} live</span>
                <span className={styles.publishBadgeChangesSuffix}> · Unpublished changes</span>
              </>
            ) : (
              `Version ${publishedInfo.versionNumber} live`
            )}
          </span>
        )}

        {!inRunView && !inVersionView && autosaveStatus === "saving" ? (
          <span className={styles.saveStatus}>Saving…</span>
        ) : null}
        {!inRunView && !inVersionView && autosaveStatus === "saved" ? (
          <span className={styles.saveStatusSaved}>Saved</span>
        ) : null}
        {!inRunView && !inVersionView && autosaveStatus === "error" ? (
          <button type="button" className={styles.saveStatusAction} onClick={onRetrySave}>
            Couldn&apos;t save – Retry
          </button>
        ) : null}
        {!inRunView && !inVersionView && autosaveStatus === "conflict" ? (
          <button
            type="button"
            className={styles.saveStatusAction}
            onClick={() => window.location.reload()}
          >
            Edited elsewhere – Reload
          </button>
        ) : null}
      </div>

      <div className={styles.topBarRight}>
        {canRun ? (
          <div className={styles.historyButtonGroup}>
            <button
              type="button"
              className={styles.historyButton}
              aria-label="Undo"
              title={
                !inRunView &&
                !inVersionView &&
                autosaveStatus !== "conflict" &&
                canUndo &&
                undoLabel
                  ? `Undo ${undoLabel}`
                  : "Undo"
              }
              disabled={inRunView || inVersionView || autosaveStatus === "conflict" || !canUndo}
              onClick={onUndo}
            >
              <svg
                width="16"
                height="16"
                viewBox="0 0 16 16"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M5.5 3.5L2.5 6.5L5.5 9.5" />
                <path d="M2.5 6.5H9.5C11.7 6.5 13.5 8.1 13.5 10.25C13.5 12.1 12.1 13.5 10.25 13.5H7.5" />
              </svg>
            </button>
            <button
              type="button"
              className={styles.historyButton}
              aria-label="Redo"
              title={
                !inRunView &&
                !inVersionView &&
                autosaveStatus !== "conflict" &&
                canRedo &&
                redoLabel
                  ? `Redo ${redoLabel}`
                  : "Redo"
              }
              disabled={inRunView || inVersionView || autosaveStatus === "conflict" || !canRedo}
              onClick={onRedo}
            >
              <svg
                width="16"
                height="16"
                viewBox="0 0 16 16"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M10.5 3.5L13.5 6.5L10.5 9.5" />
                <path d="M13.5 6.5H6.5C4.3 6.5 2.5 8.1 2.5 10.25C2.5 12.1 3.9 13.5 5.75 13.5H8.5" />
              </svg>
            </button>
          </div>
        ) : null}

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
        ) : inVersionView ? null : errorCount === 0 ? (
          <span className={styles.statusReady} role="status">
            {statusText}
          </span>
        ) : (
          <div ref={problemsRef} className={styles.problemsAnchor}>
            <button
              type="button"
              className={styles.statusProblemsButton}
              aria-label={statusText}
              aria-expanded={problemsOpen}
              aria-controls={problemsOpen ? problemsMenuId : undefined}
              onClick={() => setProblemsOpen((prev) => !prev)}
            >
              <span role="status">{statusText}</span>
            </button>
            {problemsOpen ? (
              <div
                id={problemsMenuId}
                role="dialog"
                aria-label="Workflow problems"
                className={styles.problemsPopover}
              >
                <div className={styles.problemsPopoverTitle}>Problems ({errorCount})</div>
                <ul className={styles.problemsPopoverList}>
                  {errors.map((err, idx) => {
                    const message = formatGraphError(err, nodeNames);
                    const clickable = err.nodeId !== null && Boolean(onSelectErrorNode);
                    return (
                      <li key={`${err.code}-${err.nodeId ?? "graph"}-${idx}`}>
                        {clickable ? (
                          <button
                            type="button"
                            className={styles.problemsPopoverItemButton}
                            onClick={() => {
                              setProblemsOpen(false);
                              if (err.nodeId) {
                                onSelectErrorNode?.(err.nodeId);
                              }
                            }}
                          >
                            <span className={styles.problemDot} aria-hidden="true" />
                            <span>{message}</span>
                          </button>
                        ) : (
                          <div className={styles.problemsPopoverItem}>
                            <span className={styles.problemDot} aria-hidden="true" />
                            <span>{message}</span>
                          </div>
                        )}
                      </li>
                    );
                  })}
                  {settingsProblems.map((problem) => {
                    const label = `${problem.nodeName}: needs setup — ${problem.firstMessage}`;
                    return (
                      <li key={`setup-${problem.nodeId}`}>
                        {onSelectErrorNode ? (
                          <button
                            type="button"
                            className={styles.problemsPopoverItemButton}
                            onClick={() => {
                              setProblemsOpen(false);
                              onSelectErrorNode(problem.nodeId);
                            }}
                          >
                            <span className={styles.problemDot} aria-hidden="true" />
                            <span>{label}</span>
                          </button>
                        ) : (
                          <div className={styles.problemsPopoverItem}>
                            <span className={styles.problemDot} aria-hidden="true" />
                            <span>{label}</span>
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </div>
            ) : null}
          </div>
        )}

        {canRun && !inRunView && !inVersionView ? (
          <span title={publishDisabledReason ?? undefined}>
            <Button
              type="button"
              variant="secondary"
              disabled={publishDisabledReason !== null}
              aria-description={publishDisabledReason ?? undefined}
              onClick={onOpenPublishDialog}
            >
              Publish
            </Button>
          </span>
        ) : null}

        {canRun && !inVersionView ? (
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
                isWebhookTrigger={isWebhookTrigger}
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
