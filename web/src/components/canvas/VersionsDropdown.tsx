"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import type { ListWorkflowVersionsActionResult } from "@/app/w/workflow-actions";
import { Button } from "@/components/Button";
import { useRelativeTimeTick } from "@/lib/use-relative-time-tick";
import {
  formatFullDateTime,
  formatRelativeTime,
  type PublishedWorkflowInfo,
  type WorkflowVersionSummary,
} from "@/lib/workflow-types";
import styles from "./WorkflowCanvas.module.css";

export interface VersionsDropdownProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  publishedInfo: PublishedWorkflowInfo | null;
  activeVersionNumber: number | null;
  refreshKey?: number;
  loadVersions: (before?: number | null) => Promise<ListWorkflowVersionsActionResult>;
  onSelectVersion: (versionNumber: number) => void;
  onUnauthorized?: () => void;
}

export function VersionsDropdown({
  open,
  onOpenChange,
  publishedInfo,
  activeVersionNumber,
  refreshKey = 0,
  loadVersions,
  onSelectVersion,
  onUnauthorized,
}: VersionsDropdownProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuId = useId();
  const requestSeqRef = useRef(0);
  const tickNowMs = useRelativeTimeTick();
  const nowDate = tickNowMs > 0 ? new Date(tickNowMs) : undefined;

  const [versions, setVersions] = useState<WorkflowVersionSummary[]>([]);
  const [nextBefore, setNextBefore] = useState<number | null>(null);
  const [loadedRefreshKey, setLoadedRefreshKey] = useState<number | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [retrySeq, setRetrySeq] = useState(0);

  const loadVersionsRef = useRef(loadVersions);
  const onUnauthorizedRef = useRef(onUnauthorized);
  useEffect(() => {
    loadVersionsRef.current = loadVersions;
    onUnauthorizedRef.current = onUnauthorized;
  }, [loadVersions, onUnauthorized]);

  const fetchMore = useCallback(async () => {
    if (loadingMore || nextBefore === null) {
      return;
    }
    const seq = ++requestSeqRef.current;
    setLoadingMore(true);
    setError(null);
    try {
      const res = await loadVersionsRef.current(nextBefore);
      if (seq !== requestSeqRef.current) {
        return;
      }
      if (!res.ok) {
        if (res.kind === "unauthorized") {
          onUnauthorizedRef.current?.();
          return;
        }
        setError("Couldn't load older versions.");
        return;
      }
      setVersions((prev) => {
        const seen = new Set(prev.map((v) => v.versionNumber));
        const merged = [...prev];
        for (const item of res.data.versions) {
          if (!seen.has(item.versionNumber)) {
            seen.add(item.versionNumber);
            merged.push(item);
          }
        }
        return merged;
      });
      setNextBefore(res.data.nextBefore);
    } catch {
      if (seq === requestSeqRef.current) {
        setError("Couldn't load older versions.");
      }
    } finally {
      if (seq === requestSeqRef.current) {
        setLoadingMore(false);
      }
    }
  }, [loadingMore, nextBefore]);

  useEffect(() => {
    if (!open) {
      return;
    }
    const seq = ++requestSeqRef.current;
    let cancelled = false;
    void loadVersionsRef
      .current(null)
      .then((res) => {
        if (cancelled || seq !== requestSeqRef.current) {
          return;
        }
        if (!res.ok) {
          if (res.kind === "unauthorized") {
            onUnauthorizedRef.current?.();
            return;
          }
          setError("Couldn't load versions.");
          setLoadedRefreshKey(refreshKey);
          return;
        }
        setError(null);
        setVersions(res.data.versions);
        setNextBefore(res.data.nextBefore);
        setLoadedRefreshKey(refreshKey);
      })
      .catch(() => {
        if (!cancelled && seq === requestSeqRef.current) {
          setError("Couldn't load versions.");
          setLoadedRefreshKey(refreshKey);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [open, refreshKey, retrySeq]);

  const loading = open && loadedRefreshKey !== refreshKey && error === null;

  const handleRetryInitial = () => {
    setError(null);
    setLoadedRefreshKey(null);
    setRetrySeq((n) => n + 1);
  };

  useEffect(() => {
    if (!open) {
      return;
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        event.stopImmediatePropagation();
        onOpenChange(false);
        triggerRef.current?.focus();
      }
    };
    const handlePointerDown = (event: MouseEvent) => {
      const target = event.target as Node | null;
      if (target && !rootRef.current?.contains(target)) {
        onOpenChange(false);
        triggerRef.current?.focus();
      }
    };
    document.addEventListener("keydown", handleKeyDown, true);
    document.addEventListener("mousedown", handlePointerDown);
    return () => {
      document.removeEventListener("keydown", handleKeyDown, true);
      document.removeEventListener("mousedown", handlePointerDown);
    };
  }, [onOpenChange, open]);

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

  return (
    <div ref={rootRef} className={styles.versionsDropdownRoot}>
      <button
        ref={triggerRef}
        type="button"
        className={`${publishBadgeClass} ${styles.publishBadgeButton}`}
        title={publishStatusText}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => onOpenChange(!open)}
      >
        <span className={styles.publishBadgeLabel}>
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
        <span aria-hidden="true" className={styles.versionsCaret}>
          ▾
        </span>
      </button>

      {open ? (
        <div
          id={menuId}
          role="dialog"
          aria-label="Versions"
          className={styles.versionsDropdownMenu}
        >
          <div className={styles.versionsMenuHeader}>
            <span className={styles.versionsMenuTitle}>Versions</span>
          </div>

          <div className={styles.versionsMenuList}>
            {loading && versions.length === 0 ? (
              <div className={styles.versionsStateText}>Loading versions…</div>
            ) : error && versions.length === 0 ? (
              <div className={styles.versionsErrorState} role="alert">
                <span>{error}</span>
                <Button type="button" variant="secondary" onClick={handleRetryInitial}>
                  Retry
                </Button>
              </div>
            ) : versions.length === 0 ? (
              <div className={styles.versionsStateText}>
                No versions yet. Publish to create the first one.
              </div>
            ) : (
              <>
                {versions.map((item) => {
                  const isSelected = item.versionNumber === activeVersionNumber;
                  const relativeTime = formatRelativeTime(item.publishedAt, nowDate);
                  const fullDateTooltip =
                    tickNowMs > 0 ? formatFullDateTime(item.publishedAt) : undefined;
                  return (
                    <button
                      key={item.versionNumber}
                      type="button"
                      className={
                        isSelected
                          ? `${styles.versionsRow} ${styles.versionsRowActive}`
                          : styles.versionsRow
                      }
                      onClick={() => {
                        onOpenChange(false);
                        onSelectVersion(item.versionNumber);
                      }}
                    >
                      <div className={styles.versionsRowTop}>
                        <span className={styles.versionsRowNumber}>
                          Version {item.versionNumber}
                        </span>
                        {item.isLive ? <span className={styles.versionsLivePill}>Live</span> : null}
                      </div>
                      <div className={styles.versionsRowMeta}>
                        <span className={styles.versionsRowAuthor}>
                          {item.publishedBy.displayName}
                        </span>
                        <span aria-hidden="true">·</span>
                        <time dateTime={item.publishedAt} title={fullDateTooltip}>
                          {relativeTime}
                        </time>
                      </div>
                      {item.message ? (
                        <div className={styles.versionsRowMessage}>{item.message}</div>
                      ) : null}
                    </button>
                  );
                })}

                {error ? (
                  <div className={styles.versionsErrorState} role="alert">
                    <span>{error}</span>
                    <Button type="button" variant="secondary" onClick={() => void fetchMore()}>
                      Retry
                    </Button>
                  </div>
                ) : null}

                {nextBefore !== null ? (
                  <div className={styles.versionsFooter}>
                    <Button
                      type="button"
                      variant="secondary"
                      loading={loadingMore}
                      disabled={loadingMore}
                      onClick={() => void fetchMore()}
                    >
                      Show older
                    </Button>
                  </div>
                ) : null}
              </>
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}
