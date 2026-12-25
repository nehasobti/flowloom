"use client";

import { Button } from "@/components/Button";
import { useRelativeTimeTick } from "@/lib/use-relative-time-tick";
import {
  formatFullDateTime,
  formatRelativeTime,
  type WorkflowVersionDetail,
} from "@/lib/workflow-types";
import styles from "./WorkflowCanvas.module.css";

export interface VersionBannerProps {
  version: WorkflowVersionDetail;
  canEdit: boolean;
  isSameAsDraft: boolean;
  onRestore: () => void;
  onBackToDraft: () => void;
}

export function VersionBanner({
  version,
  canEdit,
  isSameAsDraft,
  onRestore,
  onBackToDraft,
}: VersionBannerProps) {
  const tickNowMs = useRelativeTimeTick();
  const nowDate = tickNowMs > 0 ? new Date(tickNowMs) : undefined;
  const relativeTime = formatRelativeTime(version.publishedAt, nowDate);
  const fullDateTooltip = tickNowMs > 0 ? formatFullDateTime(version.publishedAt) : undefined;
  const restoreDisabledReason = isSameAsDraft ? "The draft is already the same" : null;

  return (
    <div className={styles.versionBanner} role="region" aria-label="Viewing saved version">
      <div className={styles.versionBannerContent}>
        <div className={styles.versionBannerMeta}>
          <span className={styles.versionBannerSummary}>
            Version {version.versionNumber} · by {version.publishedBy.displayName} ·{" "}
            <time dateTime={version.publishedAt} title={fullDateTooltip}>
              {relativeTime}
            </time>
          </span>
          {version.isLive ? <span className={styles.versionsLivePill}>Live</span> : null}
        </div>
        {version.message ? <p className={styles.versionBannerMessage}>{version.message}</p> : null}
      </div>

      <div className={styles.versionBannerActions}>
        {canEdit ? (
          <span title={restoreDisabledReason ?? undefined}>
            <Button
              type="button"
              variant="primary"
              disabled={isSameAsDraft}
              aria-description={restoreDisabledReason ?? undefined}
              onClick={onRestore}
            >
              Restore this version
            </Button>
          </span>
        ) : null}
        <Button type="button" variant="secondary" onClick={onBackToDraft}>
          Back to draft
        </Button>
      </div>
    </div>
  );
}
