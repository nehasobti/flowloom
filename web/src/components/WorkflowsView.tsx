"use client";

import Link from "next/link";
import { useState } from "react";
import {
  canEditWorkflows,
  formatRelativeTime,
  type WorkflowSummaryResponse,
} from "@/lib/workflow-types";
import type { WorkspaceRole } from "@/lib/workspace-types";
import { Button } from "./Button";
import { NewWorkflowDialog, type CreateWorkflowAction } from "./NewWorkflowDialog";
import styles from "./WorkflowsView.module.css";

export interface WorkflowsViewProps {
  workspaceId: string;
  workspaceSlug: string;
  role: WorkspaceRole;
  workflows: WorkflowSummaryResponse[];
  createAction: CreateWorkflowAction;
}

export function WorkflowsView({
  workspaceId,
  workspaceSlug,
  role,
  workflows,
  createAction,
}: WorkflowsViewProps) {
  const [dialogOpen, setDialogOpen] = useState(false);
  const canEdit = canEditWorkflows(role);

  return (
    <div className={styles.container}>
      <header className={styles.header}>
        <h1 className={styles.title}>Workflows</h1>
        {canEdit ? (
          <Button type="button" onClick={() => setDialogOpen(true)}>
            New workflow
          </Button>
        ) : null}
      </header>

      {workflows.length === 0 ? (
        <section className={styles.emptyState} aria-label="Empty workflows list">
          {canEdit ? (
            <>
              <h2 className={styles.emptyTitle}>No workflows yet</h2>
              <p className={styles.emptyDescription}>
                Build an automation from a blank canvas or start with the lead routing example.
              </p>
              <Button type="button" onClick={() => setDialogOpen(true)}>
                New workflow
              </Button>
            </>
          ) : (
            <p className={styles.emptyTitle}>No workflows yet</p>
          )}
        </section>
      ) : (
        <ul className={styles.list}>
          {workflows.map((workflow) => (
            <li key={workflow.id} className={styles.row}>
              <Link
                href={`/w/${encodeURIComponent(workspaceSlug)}/workflows/${workflow.id}`}
                className={styles.rowLink}
              >
                <span className={styles.rowMain}>
                  <span className={styles.rowName}>{workflow.name}</span>
                  <span
                    className={
                      workflow.publishedVersionNumber != null
                        ? styles.rowPublishedLive
                        : styles.rowNotPublished
                    }
                  >
                    {workflow.publishedVersionNumber != null
                      ? `Version ${workflow.publishedVersionNumber} live`
                      : "Not published"}
                  </span>
                </span>
                <time
                  dateTime={workflow.updatedAt}
                  title={workflow.updatedAt}
                  className={styles.rowUpdated}
                >
                  Updated {formatRelativeTime(workflow.updatedAt)}
                </time>
              </Link>
            </li>
          ))}
        </ul>
      )}

      {canEdit ? (
        <NewWorkflowDialog
          open={dialogOpen}
          onClose={() => setDialogOpen(false)}
          workspaceId={workspaceId}
          workspaceSlug={workspaceSlug}
          action={createAction}
        />
      ) : null}
    </div>
  );
}
