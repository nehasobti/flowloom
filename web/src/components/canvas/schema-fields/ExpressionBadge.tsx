"use client";

import styles from "../WorkflowCanvas.module.css";

export function ExpressionBadge() {
  return (
    <span className={styles.expressionBadge} aria-label="Uses an expression">
      fx
    </span>
  );
}
