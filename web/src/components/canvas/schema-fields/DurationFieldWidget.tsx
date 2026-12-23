"use client";

import type { DurationSchemaField } from "@/lib/canvas/parameter-schema";
import styles from "../WorkflowCanvas.module.css";

export interface DurationFieldWidgetProps {
  field: DurationSchemaField;
  fieldId: string;
  value: string;
  editable: boolean;
  error: string | null;
  onChange: (nextValue: string) => void;
}

export function DurationFieldWidget({
  field,
  fieldId,
  value,
  editable,
  error,
  onChange,
}: DurationFieldWidgetProps) {
  return (
    <div className={styles.settingsFieldGroup}>
      <label htmlFor={fieldId} className={styles.settingsLabel}>
        {field.label}
      </label>
      <input
        id={fieldId}
        type="number"
        min={field.displayMinSeconds}
        max={field.displayMaxSeconds}
        step={1}
        className={styles.settingsInput}
        value={value}
        disabled={!editable}
        onChange={(event) => onChange(event.target.value)}
      />
      {error ? (
        <p className={styles.settingsFieldError} role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
