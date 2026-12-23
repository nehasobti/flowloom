"use client";

import type { BooleanSchemaField } from "@/lib/canvas/parameter-schema";
import styles from "../WorkflowCanvas.module.css";

export interface BooleanFieldWidgetProps {
  field: BooleanSchemaField;
  fieldId: string;
  checked: boolean;
  editable: boolean;
  error: string | null;
  onChange: (nextChecked: boolean) => void;
}

export function BooleanFieldWidget({
  field,
  fieldId,
  checked,
  editable,
  error,
  onChange,
}: BooleanFieldWidgetProps) {
  return (
    <div className={styles.settingsFieldGroup}>
      <label htmlFor={fieldId} className={styles.settingsCheckboxLabel}>
        <input
          id={fieldId}
          type="checkbox"
          checked={checked}
          disabled={!editable}
          onChange={(event) => onChange(event.target.checked)}
        />
        <span>{field.label}</span>
      </label>
      {error ? (
        <p className={styles.settingsFieldError} role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
