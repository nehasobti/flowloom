"use client";

import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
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

export interface JsonInputPopoverProps {
  open: boolean;
  title: string;
  helpText?: string;
  textareaLabel?: string;
  submitLabel: string;
  submitting: boolean;
  serverError: string | null;
  text: string;
  onTextChange: (next: string) => void;
  onReset?: () => void;
  onClose: () => void;
  onSubmit: (payload: Record<string, unknown>, rawText: string) => void;
  anchorRef?: React.RefObject<HTMLElement | null>;
  floating?: boolean;
  className?: string;
}

export function JsonInputPopover({
  open,
  title,
  helpText,
  textareaLabel = "Test data JSON",
  submitLabel,
  submitting,
  serverError,
  text,
  onTextChange,
  onReset,
  onClose,
  onSubmit,
  anchorRef,
  floating = false,
  className,
}: JsonInputPopoverProps) {
  const [validationError, setValidationError] = useState<string | null>(null);
  const [floatingPos, setFloatingPos] = useState<{ top: number; right: number } | null>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const headingId = useId();
  const textareaId = useId();
  const errorId = useId();

  useLayoutEffect(() => {
    if (!open || !floating || typeof window === "undefined") {
      return;
    }
    const updatePosition = () => {
      const rect = anchorRef?.current?.getBoundingClientRect();
      if (!rect) {
        setFloatingPos({ top: 64, right: 16 });
        return;
      }
      const margin = 8;
      const top = Math.max(margin, Math.min(rect.bottom + 6, window.innerHeight - 260));
      const right = Math.max(margin, window.innerWidth - rect.right);
      setFloatingPos({ top, right });
    };
    updatePosition();
    window.addEventListener("resize", updatePosition);
    return () => window.removeEventListener("resize", updatePosition);
  }, [anchorRef, floating, open]);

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
    onSubmit(result.payload, text);
  }, [onSubmit, submitting, text]);

  if (!open) {
    return null;
  }

  const shownError = validationError ?? serverError;

  const dialogContent = (
    <div
      ref={popoverRef}
      role="dialog"
      aria-labelledby={headingId}
      className={className ? `${styles.runPopover} ${className}` : styles.runPopover}
      style={
        floating && floatingPos
          ? { position: "fixed", top: `${floatingPos.top}px`, right: `${floatingPos.right}px` }
          : undefined
      }
    >
      <div className={styles.runPopoverHeader}>
        <h2 id={headingId} className={styles.runPopoverTitle}>
          {title}
        </h2>
        <span className={styles.runPopoverHint}>JSON object · Ctrl+Enter to run</span>
      </div>

      {helpText ? <p className={styles.runPopoverHelp}>{helpText}</p> : null}

      <label htmlFor={textareaId} className={styles.srOnly}>
        {textareaLabel}
      </label>
      <textarea
        ref={textareaRef}
        id={textareaId}
        className={styles.runTextarea}
        value={text}
        onChange={(event) => {
          onTextChange(event.target.value);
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
        {onReset ? (
          <Button
            type="button"
            variant="ghost"
            onClick={() => {
              setValidationError(null);
              onReset();
              textareaRef.current?.focus();
            }}
            disabled={submitting}
          >
            Reset
          </Button>
        ) : null}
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
          {submitLabel}
        </Button>
      </div>
    </div>
  );

  if (floating && typeof document !== "undefined") {
    return createPortal(dialogContent, document.body);
  }
  return dialogContent;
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

  return (
    <JsonInputPopover
      open={open}
      title={isWebhookTrigger ? "Test request body" : "Test data"}
      helpText={
        isWebhookTrigger
          ? "Sent as the request body. Later steps read it as body.<field>."
          : undefined
      }
      submitLabel="Run"
      submitting={submitting}
      serverError={serverError}
      text={text}
      onTextChange={setText}
      onClose={onClose}
      onSubmit={(payload, rawText) => {
        writeStoredPayload(workflowId, rawText);
        onRun(payload);
      }}
      anchorRef={anchorRef}
    />
  );
}
