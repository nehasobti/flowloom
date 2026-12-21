"use client";

import type { FieldPreviewState } from "@/lib/canvas/use-expression-preview";
import styles from "./WorkflowCanvas.module.css";

const MAX_DISPLAY_CHARS = 200;
const MAX_TITLE_CHARS = 1000;

export function formatPreviewValue(value: unknown): string {
  if (typeof value === "string") {
    return value.length === 0 ? "(empty text)" : value;
  }
  if (value === undefined) {
    return "null";
  }
  try {
    return JSON.stringify(value) ?? "null";
  } catch {
    return String(value);
  }
}

function truncate(text: string, limit: number): string {
  if (text.length <= limit) {
    return text;
  }
  return `${text.slice(0, limit)}…`;
}

export interface ExpressionPreviewProps {
  state?: FieldPreviewState;
  fieldPath?: string;
}

export function ExpressionPreview({ state, fieldPath }: ExpressionPreviewProps) {
  if (!state || state.kind === "none") {
    return null;
  }

  if (state.kind === "no_run") {
    return (
      <p className={styles.previewMuted} aria-live="polite">
        Run once to see a preview
      </p>
    );
  }

  if (state.kind === "ok") {
    const formatted = formatPreviewValue(state.value);
    const display = truncate(formatted, MAX_DISPLAY_CHARS);
    const title = truncate(formatted, MAX_TITLE_CHARS);
    return (
      <p className={styles.previewOk} aria-live="polite" title={title}>
        Preview: <span className={styles.previewValue}>{display}</span>
      </p>
    );
  }

  const fullMessage = fieldPath ? `${fieldPath}: ${state.message}` : state.message;
  const display = truncate(fullMessage, MAX_DISPLAY_CHARS);
  const title = truncate(fullMessage, MAX_TITLE_CHARS);
  return (
    <p className={styles.previewError} aria-live="polite" title={title}>
      Preview error: <span className={styles.previewValue}>{display}</span>
    </p>
  );
}
