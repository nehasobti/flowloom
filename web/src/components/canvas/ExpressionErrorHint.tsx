"use client";

import type { ExpressionSyntaxError } from "@/lib/workflow-types";
import styles from "./WorkflowCanvas.module.css";

const CONTEXT_RADIUS = 30;

export interface ExpressionErrorHintProps {
  id: string;
  text: string;
  error: ExpressionSyntaxError;
}

export function ExpressionErrorHint({ id, text, error }: ExpressionErrorHintProps) {
  const safeStart = Math.max(0, Math.min(error.start, text.length));
  const safeEnd = Math.max(safeStart, Math.min(error.end, text.length));

  const windowStart = Math.max(0, safeStart - CONTEXT_RADIUS);
  const windowEnd = Math.min(text.length, safeEnd + CONTEXT_RADIUS);

  const prefixEllipsis = windowStart > 0 ? "…" : "";
  const suffixEllipsis = windowEnd < text.length ? "…" : "";
  const before = text.slice(windowStart, safeStart);
  const marked = text.slice(safeStart, safeEnd);
  const after = text.slice(safeEnd, windowEnd);

  return (
    <div id={id} role="alert" className={styles.expressionErrorHint}>
      <div className={styles.expressionErrorSnippet}>
        <span>
          {prefixEllipsis}
          {before}
        </span>
        {safeStart < safeEnd ? (
          <mark className={styles.expressionErrorMark}>{marked}</mark>
        ) : (
          <span className={styles.expressionErrorCaret} aria-hidden="true" />
        )}
        <span>
          {after}
          {suffixEllipsis}
        </span>
      </div>
      <div className={styles.expressionErrorMessage}>{error.message}</div>
    </div>
  );
}
