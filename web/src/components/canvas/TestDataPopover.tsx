"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { Button } from "@/components/Button";
import { DEFAULT_TEST_PAYLOAD_TEXT, validateTestPayload } from "@/lib/run-types";
import styles from "./WorkflowCanvas.module.css";

export function getTestDataStorageKey(workflowId: string): string {
  return `flowloom-test-data:${workflowId}`;
}

function readStoredPayload(workflowId: string): string {
  if (typeof window === "undefined") {
    return DEFAULT_TEST_PAYLOAD_TEXT;
  }
  try {
    const stored = window.sessionStorage.getItem(getTestDataStorageKey(workflowId));
    return stored !== null ? stored : DEFAULT_TEST_PAYLOAD_TEXT;
  } catch {
    return DEFAULT_TEST_PAYLOAD_TEXT;
  }
}

function writeStoredPayload(workflowId: string, value: string): void {
  if (typeof window === "undefined") {
    return;
  }
  try {
    window.sessionStorage.setItem(getTestDataStorageKey(workflowId), value);
  } catch {
    // Ignore storage quota or privacy-mode errors.
  }
}

export interface TestDataPopoverProps {
  workflowId: string;
  open: boolean;
  submitting: boolean;
  serverError: string | null;
  isWebhookTrigger?: boolean;
  onClose: () => void;
  onRun: (payload: Record<string, unknown>) => void;
  anchorRef?: React.RefObject<HTMLElement | null>;
}

export function TestDataPopover({
  workflowId,
  open,
  submitting,
  serverError,
  isWebhookTrigger = false,
  onClose,
  onRun,
  anchorRef,
}: TestDataPopoverProps) {
  const [text, setText] = useState<string>(() => readStoredPayload(workflowId));
  const [validationError, setValidationError] = useState<string | null>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const headingId = useId();
  const textareaId = useId();
  const errorId = useId();

  useEffect(() => {
    if (!open) {
      return;
    }
    textareaRef.current?.focus();
  }, [open]);

  useEffect(() => {
    if (!open) {
      return;
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        if (document.querySelector('[aria-modal="true"]')) {
          return;
        }
        event.preventDefault();
        event.stopPropagation();
        event.stopImmediatePropagation();
        onClose();
        anchorRef?.current?.focus();
      }
    };

    const handlePointerDown = (event: MouseEvent) => {
      const target = event.target as Node | null;
      if (!target) {
        return;
      }
      if (popoverRef.current?.contains(target)) {
        return;
      }
      if (anchorRef?.current?.contains(target)) {
        return;
      }
      onClose();
    };

    document.addEventListener("keydown", handleKeyDown, true);
    document.addEventListener("mousedown", handlePointerDown);
    return () => {
      document.removeEventListener("keydown", handleKeyDown, true);
      document.removeEventListener("mousedown", handlePointerDown);
    };
  }, [anchorRef, onClose, open]);

  const handleSubmit = useCallback(() => {
    if (submitting) {
      return;
    }
    const result = validateTestPayload(text);
    if (!result.ok) {
      setValidationError(result.error);
      textareaRef.current?.focus();
      return;
    }
    setValidationError(null);
    writeStoredPayload(workflowId, text);
    onRun(result.payload);
  }, [onRun, submitting, text, workflowId]);

  if (!open) {
    return null;
  }

  const shownError = validationError ?? serverError;

  return (
    <div ref={popoverRef} role="dialog" aria-labelledby={headingId} className={styles.runPopover}>
      <div className={styles.runPopoverHeader}>
        <h2 id={headingId} className={styles.runPopoverTitle}>
          {isWebhookTrigger ? "Test request body" : "Test data"}
        </h2>
        <span className={styles.runPopoverHint}>JSON object · Ctrl+Enter to run</span>
      </div>

      {isWebhookTrigger ? (
        <p className={styles.runPopoverHelp}>
          Sent as the request body. Later steps read it as body.&lt;field&gt;.
        </p>
      ) : null}

      <label htmlFor={textareaId} className={styles.srOnly}>
        Test data JSON
      </label>
      <textarea
        ref={textareaRef}
        id={textareaId}
        className={styles.runTextarea}
        value={text}
        onChange={(event) => {
          setText(event.target.value);
          if (validationError) {
            setValidationError(null);
          }
        }}
        onKeyDown={(event) => {
          if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
            event.preventDefault();
            handleSubmit();
          }
        }}
        rows={6}
        spellCheck={false}
        aria-invalid={shownError ? true : undefined}
        aria-describedby={shownError ? errorId : undefined}
      />

      {shownError ? (
        <p id={errorId} role="alert" className={styles.runPopoverError}>
          {shownError}
        </p>
      ) : null}

      <div className={styles.runPopoverActions}>
        <Button
          type="button"
          variant="secondary"
          onClick={() => {
            onClose();
            anchorRef?.current?.focus();
          }}
          disabled={submitting}
        >
          Cancel
        </Button>
        <Button type="button" variant="primary" onClick={handleSubmit} loading={submitting}>
          Run
        </Button>
      </div>
    </div>
  );
}
