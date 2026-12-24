"use client";

import { useEffect, useId, useRef } from "react";
import { Button } from "@/components/Button";
import type { SuggestionSources } from "@/lib/canvas/expression-suggest";
import type { FieldPreviewState } from "@/lib/canvas/use-expression-preview";
import type { ExpressionSyntaxError } from "@/lib/workflow-types";
import { ExpressionErrorHint } from "./ExpressionErrorHint";
import { ExpressionPreview } from "./ExpressionPreview";
import { ExpressionInput } from "./ExpressionSuggestions";
import styles from "./WorkflowCanvas.module.css";

export interface ExpressionEditorDialogProps {
  open: boolean;
  title: string;
  value: string;
  editable: boolean;
  allowNewlines: boolean;
  jsonStringMode?: boolean;
  initialCursor: number;
  sources: SuggestionSources;
  error?: string | null;
  exprError?: ExpressionSyntaxError | null;
  previewState?: FieldPreviewState;
  previewFieldPath?: string;
  onChange: (value: string, options?: { fromDataInsert?: boolean }) => void;
  onClose: (finalCursor: number) => void;
}

export function ExpressionEditorDialog({
  open,
  title,
  value,
  editable,
  allowNewlines,
  jsonStringMode = false,
  initialCursor,
  sources,
  error = null,
  exprError = null,
  previewState,
  previewFieldPath,
  onChange,
  onClose,
}: ExpressionEditorDialogProps) {
  const titleId = useId();
  const exprHintId = useId();
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const doneButtonRef = useRef<HTMLButtonElement | null>(null);
  const latestCursorRef = useRef(initialCursor);
  const innerEscapeRef = useRef<(() => boolean) | null>(null);
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (open) {
      latestCursorRef.current = initialCursor;
    }
  }, [initialCursor, open]);

  useEffect(() => {
    if (!open) {
      return;
    }
    const handleDocumentKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();
      if (innerEscapeRef.current?.()) {
        return;
      }
      onCloseRef.current(latestCursorRef.current);
    };
    document.addEventListener("keydown", handleDocumentKeyDown, true);
    return () => document.removeEventListener("keydown", handleDocumentKeyDown, true);
  }, [open]);

  if (!open) {
    return null;
  }

  const showExprHint = Boolean(exprError && !error);

  const handleClose = () => {
    onClose(latestCursorRef.current);
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Tab") {
      const container = dialogRef.current;
      if (!container) {
        return;
      }
      const focusables = Array.from(
        container.querySelectorAll<HTMLElement>(
          'textarea:not([disabled]), input:not([disabled]), button:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ),
      );
      if (focusables.length === 0) {
        return;
      }
      const first = focusables[0]!;
      const last = focusables[focusables.length - 1]!;
      const active = document.activeElement as HTMLElement | null;
      if (event.shiftKey) {
        if (active === first || !active || !container.contains(active)) {
          event.preventDefault();
          last.focus();
        }
      } else if (active === last || !active || !container.contains(active)) {
        event.preventDefault();
        first.focus();
      }
    }
  };

  return (
    <div
      className={styles.modalBackdrop}
      onMouseDown={(event) => {
        event.stopPropagation();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className={styles.exprDialog}
        onKeyDown={handleKeyDown}
      >
        <div className={styles.exprDialogHeader}>
          <h2 id={titleId} className={styles.exprDialogTitle}>
            {title}
          </h2>
        </div>

        <div className={styles.exprDialogBody}>
          <ExpressionInput
            className={styles.exprDialogTextarea}
            multiline={true}
            rows={7}
            spellCheck={false}
            value={value}
            readOnly={!editable}
            preventNewlines={!allowNewlines}
            jsonStringMode={jsonStringMode}
            inlineSuggestions={true}
            escapeHandlerRef={innerEscapeRef}
            initialCursor={initialCursor}
            onCursorChange={(nextCursor) => {
              latestCursorRef.current = nextCursor;
            }}
            aria-label={title}
            aria-invalid={Boolean(error || exprError) || undefined}
            aria-describedby={showExprHint ? exprHintId : undefined}
            sources={sources}
            onChange={onChange}
          />

          {error ? (
            <p className={styles.settingsFieldError} role="alert">
              {error}
            </p>
          ) : null}
          {showExprHint && exprError ? (
            <ExpressionErrorHint id={exprHintId} text={value} error={exprError} />
          ) : null}
          {!showExprHint && !error ? (
            <ExpressionPreview state={previewState} fieldPath={previewFieldPath} />
          ) : null}
        </div>

        <div className={styles.exprDialogFooter}>
          <Button ref={doneButtonRef} type="button" variant="primary" onClick={handleClose}>
            Done
          </Button>
        </div>
      </div>
    </div>
  );
}
