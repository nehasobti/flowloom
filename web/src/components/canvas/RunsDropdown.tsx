"use client";

import { useEffect, useId, useRef, useState } from "react";
import { useRelativeTimeTick } from "@/lib/use-relative-time-tick";
import {
  computeDurationMs,
  formatDurationMs,
  formatRunRelativeTime,
  formatRunStatus,
  type RunStatus,
  type RunSummaryResponse,
} from "@/lib/run-types";
import styles from "./WorkflowCanvas.module.css";

const STATUS_DOT_CLASS: Record<RunStatus, string> = {
  queued: styles.runDotQueued ?? "",
  running: styles.runDotRunning ?? "",
  succeeded: styles.runDotSucceeded ?? "",
  failed: styles.runDotFailed ?? "",
};

export interface RunsDropdownProps {
  runs: RunSummaryResponse[];
  activeRunId: string | null;
  onSelectRun: (runId: string) => void;
  onOpen?: () => void;
}

export function RunsDropdown({ runs, activeRunId, onSelectRun, onOpen }: RunsDropdownProps) {
  const [open, setOpen] = useState(false);
  const tickNowMs = useRelativeTimeTick();
  const nowDate = tickNowMs > 0 ? new Date(tickNowMs) : undefined;
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuId = useId();

  useEffect(() => {
    if (!open) {
      return;
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        setOpen(false);
        buttonRef.current?.focus();
      }
    };

    const handlePointerDown = (event: MouseEvent) => {
      const target = event.target as Node | null;
      if (target && !rootRef.current?.contains(target)) {
        setOpen(false);
      }
    };

    document.addEventListener("keydown", handleKeyDown);
    document.addEventListener("mousedown", handlePointerDown);
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      document.removeEventListener("mousedown", handlePointerDown);
    };
  }, [open]);

  const recentRuns = runs.slice(0, 10);

  return (
    <div ref={rootRef} className={styles.runsDropdownRoot}>
      <button
        ref={buttonRef}
        type="button"
        className={styles.runsDropdownTrigger}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => {
          setOpen((prev) => {
            const next = !prev;
            if (next) {
              onOpen?.();
            }
            return next;
          });
        }}
      >
        <span>Runs</span>
        <span aria-hidden="true" className={styles.runsCaret}>
          ▾
        </span>
      </button>

      {open ? (
        <div id={menuId} role="menu" aria-label="Recent runs" className={styles.runsDropdownMenu}>
          {recentRuns.length === 0 ? (
            <div className={styles.runsEmpty}>No runs yet</div>
          ) : (
            recentRuns.map((item) => {
              const durationMs = computeDurationMs(
                item.startedAt ?? item.createdAt,
                item.finishedAt,
                tickNowMs > 0 ? tickNowMs : undefined,
              );
              const durationText = durationMs !== null ? formatDurationMs(durationMs) : "—";
              const relativeText = formatRunRelativeTime(item.startedAt ?? item.createdAt, nowDate);
              const isSelected = item.id === activeRunId;
              return (
                <button
                  key={item.id}
                  type="button"
                  role="menuitem"
                  className={
                    isSelected
                      ? `${styles.runsDropdownItem} ${styles.runsDropdownItemActive}`
                      : styles.runsDropdownItem
                  }
                  onClick={() => {
                    setOpen(false);
                    onSelectRun(item.id);
                  }}
                >
                  <span
                    className={`${styles.runStatusDot} ${STATUS_DOT_CLASS[item.status]}`}
                    aria-hidden="true"
                  />
                  <span className={styles.runsItemStatus}>{formatRunStatus(item.status)}</span>
                  <span className={styles.runsItemSource}>
                    {item.versionNumber != null ? `Version ${item.versionNumber}` : "Draft"}
                  </span>
                  <span className={styles.runsItemTime}>{relativeText}</span>
                  <span className={styles.runsItemDuration}>{durationText}</span>
                </button>
              );
            })
          )}
        </div>
      ) : null}
    </div>
  );
}
