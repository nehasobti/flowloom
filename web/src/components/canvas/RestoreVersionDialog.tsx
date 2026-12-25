"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { Button } from "@/components/Button";
import { getFocusableElements, isElementFocusable, trapTabKeyInContainer } from "@/lib/focus-trap";
import styles from "./WorkflowCanvas.module.css";

export interface RestoreVersionDialogProps {
  open: boolean;
  versionNumber: number;
  onClose: () => void;
  onConfirm: () => Promise<void> | void;
  onRestoreFocus?: () => void;
}

function RestoreVersionDialogBody({
  versionNumber,
  onClose,
  onConfirm,
  onRestoreFocus,
}: Omit<RestoreVersionDialogProps, "open">) {
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const cancelButtonRef = useRef<HTMLButtonElement>(null);
  const submittingRef = useRef(false);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const onRestoreFocusRef = useRef(onRestoreFocus);

  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    onRestoreFocusRef.current = onRestoreFocus;
  }, [onRestoreFocus]);

  useEffect(() => {
    previousFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    cancelButtonRef.current?.focus();

    return () => {
      if (onRestoreFocusRef.current) {
        onRestoreFocusRef.current();
        return;
      }
      const prev = previousFocusRef.current;
      previousFocusRef.current = null;
      requestAnimationFrame(() => {
        if (isElementFocusable(prev)) {
          prev.focus();
          return;
        }
        const candidates = getFocusableElements(document.body);
        for (const el of candidates) {
          if (isElementFocusable(el)) {
            el.focus();
            return;
          }
        }
      });
    };
  }, []);

  const handleConfirm = useCallback(async () => {
    if (submittingRef.current) {
      return;
    }
    submittingRef.current = true;
    setSubmitting(true);
    dialogRef.current?.focus();
    try {
      await onConfirm();
      onClose();
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  }, [onClose, onConfirm]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        event.stopImmediatePropagation();
        if (!submittingRef.current) {
          onClose();
        }
        return;
      }
      if (event.key === "Tab" && dialogRef.current) {
        event.stopPropagation();
        event.stopImmediatePropagation();
        trapTabKeyInContainer(event, dialogRef.current);
      }
    };
    document.addEventListener("keydown", handleKeyDown, true);
    return () => {
      document.removeEventListener("keydown", handleKeyDown, true);
    };
  }, [onClose]);

  return (
    <div
      className={styles.modalBackdrop}
      role="presentation"
      onMouseDown={(event) => {
        event.nativeEvent.stopPropagation();
        event.nativeEvent.stopImmediatePropagation();
        if (event.target === event.currentTarget && !submitting) {
          event.preventDefault();
          onClose();
        }
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className={styles.publishDialog}
        onClick={() => {
          if (!dialogRef.current?.contains(document.activeElement)) {
            if (submitting) {
              dialogRef.current?.focus();
            } else {
              cancelButtonRef.current?.focus();
            }
          }
        }}
      >
        <div className={styles.publishDialogHeader}>
          <h2 id={titleId} className={styles.publishDialogTitle}>
            Restore version {versionNumber}?
          </h2>
        </div>

        <div className={styles.publishDialogBody}>
          <p className={styles.restoreDialogText}>
            This replaces your draft. The live version does not change until you publish. You can
            undo this.
          </p>
        </div>

        <div className={styles.publishDialogFooter}>
          <Button
            ref={cancelButtonRef}
            type="button"
            variant="secondary"
            disabled={submitting}
            onClick={onClose}
          >
            Cancel
          </Button>
          <Button
            type="button"
            variant="primary"
            disabled={submitting}
            loading={submitting}
            onClick={() => void handleConfirm()}
          >
            Restore
          </Button>
        </div>
      </div>
    </div>
  );
}

export function RestoreVersionDialog({ open, ...rest }: RestoreVersionDialogProps) {
  if (!open) {
    return null;
  }
  return <RestoreVersionDialogBody {...rest} />;
}
