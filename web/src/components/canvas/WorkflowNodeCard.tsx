"use client";

import { Handle, Position, type NodeProps } from "@xyflow/react";
import type { FlowWorkflowNode } from "@/lib/canvas/graph-to-flow";
import styles from "./WorkflowCanvas.module.css";

const ACCENT_CLASS: Record<FlowWorkflowNode["data"]["nodeType"], string> = {
  manualTrigger: styles.iconTrigger ?? "",
  webhookTrigger: styles.iconWebhook ?? "",
  set: styles.iconSet ?? "",
  if: styles.iconIf ?? "",
  httpRequest: styles.iconHttp ?? "",
};

export function WorkflowNodeCard({ data }: NodeProps<FlowWorkflowNode>) {
  const hasErrors = data.errors.length > 0;
  const errorTooltip = data.errors.map((err) => err.message).join("; ");
  const isBranching = data.outputs.length > 1;

  return (
    <div
      className={hasErrors ? `${styles.nodeCard} ${styles.nodeCardError}` : styles.nodeCard}
      data-node-type={data.nodeType}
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
        {hasErrors ? (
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
