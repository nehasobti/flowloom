import Link from "next/link";
import type { GraphErrorResponse } from "@/lib/workflow-types";
import styles from "./WorkflowCanvas.module.css";

export interface CanvasTopBarProps {
  workspaceSlug: string;
  workflowName: string;
  revision: number;
  errors: GraphErrorResponse[];
}

export function CanvasTopBar({ workspaceSlug, workflowName, revision, errors }: CanvasTopBarProps) {
  const errorCount = errors.length;
  const statusText =
    errorCount === 0 ? "Ready" : `${errorCount} ${errorCount === 1 ? "problem" : "problems"}`;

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
        <span
          className={errorCount === 0 ? styles.statusReady : styles.statusProblems}
          role="status"
        >
          {statusText}
        </span>
      </div>
    </div>
  );
}
