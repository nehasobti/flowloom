"use client";

import type { SelectSchemaField } from "@/lib/canvas/parameter-schema";
import styles from "../WorkflowCanvas.module.css";

export interface SelectFieldWidgetProps {
  field: SelectSchemaField;
  fieldId: string;
  value: string;
  editable: boolean;
  error: string | null;
  onChange: (nextValue: string) => void;
}

export function SelectFieldWidget({
  field,
  fieldId,
  value,
  editable,
  error,
  onChange,
}: SelectFieldWidgetProps) {
  return (
    <div className={styles.settingsFieldGroup}>
      <label htmlFor={fieldId} className={styles.settingsLabel}>
        {field.label}
      </label>
      <select
        id={fieldId}
        className={styles.settingsSelect}
        value={value}
        disabled={!editable}
        onChange={(event) => onChange(event.target.value)}
      >
        {value === "" ? (
          <option value="" disabled>
            Choose…
          </option>
        ) : null}
        {field.options.map((opt) => (
          <option key={opt.value} value={opt.value}>
            {opt.label}
          </option>
        ))}
      </select>
      {error ? (
        <p className={styles.settingsFieldError} role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
