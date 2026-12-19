"use client";

import { Handle, Position, type NodeProps } from "@xyflow/react";
import type { FlowWorkflowNode, NodeRunVisualStatus } from "@/lib/canvas/graph-to-flow";
import styles from "./WorkflowCanvas.module.css";

const ACCENT_CLASS: Record<FlowWorkflowNode["data"]["nodeType"], string> = {
  manualTrigger: styles.iconTrigger ?? "",
  webhookTrigger: styles.iconWebhook ?? "",
  set: styles.iconSet ?? "",
  if: styles.iconIf ?? "",
  httpRequest: styles.iconHttp ?? "",
};

const RUN_CARD_CLASS: Record<NodeRunVisualStatus, string> = {
  queued: styles.nodeCardQueued ?? "",
  running: styles.nodeCardRunning ?? "",
  succeeded: styles.nodeCardSucceeded ?? "",
  failed: styles.nodeCardFailed ?? "",
  not_run: styles.nodeCardNotRun ?? "",
};

const RUN_BADGE_CLASS: Record<Exclude<NodeRunVisualStatus, "not_run">, string> = {
  queued: styles.runBadgeQueued ?? "",
  running: styles.runBadgeRunning ?? "",
  succeeded: styles.runBadgeSucceeded ?? "",
  failed: styles.runBadgeFailed ?? "",
};

const RUN_BADGE_ICON: Record<Exclude<NodeRunVisualStatus, "not_run">, string> = {
  queued: "◷",
  running: "●",
  succeeded: "✓",
  failed: "✕",
};

export function WorkflowNodeCard({ data }: NodeProps<FlowWorkflowNode>) {
  const hasErrors = data.errors.length > 0;
  const errorTooltip = data.errors.map((err) => err.message).join("; ");
  const isBranching = data.outputs.length > 1;
  const runState = data.runState;

  const cardClasses = [styles.nodeCard];
  if (runState) {
    cardClasses.push(RUN_CARD_CLASS[runState.status]);
    if (runState.selected) {
      cardClasses.push(styles.nodeCardSelected ?? "");
    }
  } else if (hasErrors) {
    cardClasses.push(styles.nodeCardError ?? "");
  }

  return (
    <div
      className={cardClasses.filter(Boolean).join(" ")}
      data-node-type={data.nodeType}
      data-run-status={runState?.status}
      title={
        runState?.status === "failed" && runState.errorMessage ? runState.errorMessage : undefined
      }
    >
      {!data.isTrigger ? (
        <Handle
          type="target"
          position={Position.Left}
          id="in"
          isConnectable={false}
          className={styles.handle}
        />
      ) : null}

      <div className={styles.nodeHeader}>
        <span className={`${styles.nodeIcon} ${ACCENT_CLASS[data.nodeType]}`} aria-hidden="true">
          {data.shortIcon}
        </span>
        <div className={styles.nodeMeta}>
          <span className={styles.nodeTypeLabel}>{data.typeLabel}</span>
          <span className={styles.nodeName}>{data.label}</span>
        </div>
        {runState && runState.status !== "not_run" ? (
          <span
            className={`${styles.runBadge} ${RUN_BADGE_CLASS[runState.status]}`}
            title={
              runState.status === "failed" && runState.errorMessage
                ? runState.errorMessage
                : runState.status
            }
            aria-label={
              runState.status === "failed" && runState.errorMessage
                ? `Failed: ${runState.errorMessage}`
                : runState.status
            }
          >
            {RUN_BADGE_ICON[runState.status]}
          </span>
        ) : !runState && hasErrors ? (
          <span
            className={styles.errorBadge}
            title={errorTooltip}
            aria-label={`${data.errors.length} error${data.errors.length === 1 ? "" : "s"}: ${errorTooltip}`}
          >
            !
          </span>
        ) : null}
      </div>

      {isBranching ? (
        <div className={styles.branchPorts}>
          {data.outputs.map((port, idx) => (
            <div key={port} className={styles.branchPortRow}>
              <span className={styles.branchPortLabel}>{port}</span>
              <Handle
                type="source"
                position={Position.Right}
                id={port}
                isConnectable={false}
                className={styles.handle}
                style={{ top: idx === 0 ? "62%" : "86%" }}
              />
            </div>
          ))}
        </div>
      ) : (
        data.outputs.map((port) => (
          <Handle
            key={port}
            type="source"
            position={Position.Right}
            id={port}
            isConnectable={false}
            className={styles.handle}
          />
        ))
      )}
    </div>
  );
}
