"use client";

import type { DataTargetProps } from "@/lib/canvas/data-insert";
import type { SuggestionSources } from "@/lib/canvas/expression-suggest";
import type { TypedMapSchemaField } from "@/lib/canvas/parameter-schema";
import type { ValueKind } from "@/lib/canvas/typed-value";
import type { FieldPreviewState } from "@/lib/canvas/use-expression-preview";
import type { ExpressionSyntaxError } from "@/lib/workflow-types";
import styles from "../WorkflowCanvas.module.css";
import { TypedValueInput } from "./TypedValueInput";

export interface TypedMapRowState {
  rowId: number;
  key: string;
  kind: ValueKind;
  rawValue: string;
  readOnlyJson: boolean;
  hasOriginal: boolean;
  originalValue?: unknown;
  valueTouched: boolean;
  lastValidValue?: unknown;
}

export interface TypedMapRowError {
  key?: string;
  value?: string;
}

export interface TypedMapFieldWidgetProps extends Omit<DataTargetProps, "dataTargetId"> {
  field: TypedMapSchemaField;
  fieldId: string;
  stepName?: string;
  rows: readonly TypedMapRowState[];
  editable: boolean;
  emptyError: string | null;
  rowErrors: ReadonlyMap<number, TypedMapRowError>;
  expressionErrors: ReadonlyMap<string, ExpressionSyntaxError>;
  previews: ReadonlyMap<string, FieldPreviewState>;
  suggestionSources: SuggestionSources;
  onAddRow: () => void;
  onUpdateRowKey: (rowId: number, nextKey: string) => void;
  onUpdateRowKind: (rowId: number, nextKind: ValueKind) => void;
  onUpdateRowValue: (
    rowId: number,
    nextRaw: string,
    options?: { fromDataInsert?: boolean },
  ) => void;
  onRemoveRow: (rowId: number) => void;
}

function capitalize(value: string): string {
  return value.length === 0 ? value : value.charAt(0).toUpperCase() + value.slice(1);
}

export function TypedMapFieldWidget({
  field,
  fieldId,
  stepName,
  rows,
  editable,
  emptyError,
  rowErrors,
  expressionErrors,
  previews,
  suggestionSources,
  onAddRow,
  onUpdateRowKey,
  onUpdateRowKind,
  onUpdateRowValue,
  onRemoveRow,
  onFocusDataTarget,
  onRegisterDataTarget,
  onDataInsertNotice,
}: TypedMapFieldWidgetProps) {
  const rowPrefix = capitalize(field.rowLabel);

  return (
    <div className={styles.settingsFieldGroup}>
      <div className={styles.settingsSubHeader}>
        <span className={styles.settingsLabel}>{field.label}</span>
        {editable ? (
          <button type="button" className={styles.settingsAddRowButton} onClick={onAddRow}>
            {field.addButtonLabel}
          </button>
        ) : null}
      </div>

      {rows.length === 0 ? (
        emptyError ? (
          <p className={styles.settingsFieldError} role="alert">
            {emptyError}
          </p>
        ) : null
      ) : (
        <div className={styles.settingsRowList}>
          {rows.map((row, idx) => {
            const err = rowErrors.get(row.rowId);
            const entryId = `${field.key}:${row.rowId}`;
            const exprErr =
              !row.readOnlyJson && row.kind !== "boolean"
                ? (expressionErrors.get(entryId) ?? null)
                : null;
            const exprHintId = `${fieldId}-row-${row.rowId}`;
            return (
              <div key={row.rowId} className={styles.settingsValueCard}>
                <div className={styles.settingsValueRowTop}>
                  <input
                    type="text"
                    className={styles.settingsInput}
                    placeholder="Key"
                    aria-label={`${rowPrefix} ${idx + 1} key`}
                    value={row.key}
                    disabled={!editable}
                    onChange={(event) => onUpdateRowKey(row.rowId, event.target.value)}
                  />
                  <select
                    className={styles.settingsSelect}
                    aria-label={`${rowPrefix} ${idx + 1} type`}
                    value={row.readOnlyJson ? "__readonly__" : row.kind}
                    disabled={!editable}
                    onChange={(event) => {
                      const val = event.target.value;
                      if (val === "text" || val === "number" || val === "boolean") {
                        onUpdateRowKind(row.rowId, val);
                      }
                    }}
                  >
                    {row.readOnlyJson ? (
                      <option value="__readonly__" disabled>
                        JSON
                      </option>
                    ) : null}
                    <option value="text">Text</option>
                    <option value="number">Number</option>
                    <option value="boolean">True/false</option>
                  </select>
                  {editable ? (
                    <button
                      type="button"
                      className={styles.settingsRemoveButton}
                      aria-label={`Remove ${field.rowLabel} ${idx + 1}`}
                      title="Remove"
                      onClick={() => onRemoveRow(row.rowId)}
                    >
                      ✕
                    </button>
                  ) : null}
                </div>

                <TypedValueInput
                  ariaLabel={`${rowPrefix} ${idx + 1} value`}
                  dialogTitle={
                    stepName
                      ? `${row.key.trim() || `${rowPrefix} ${idx + 1} value`} — ${stepName}`
                      : row.key.trim() || `${rowPrefix} ${idx + 1} value`
                  }
                  kind={row.kind}
                  rawValue={row.rawValue}
                  readOnlyJson={row.readOnlyJson}
                  originalValue={row.originalValue}
                  allowExpressions={field.expressions}
                  editable={editable}
                  inlineBadge={true}
                  valueError={err?.value ?? null}
                  exprError={exprErr}
                  exprHintId={exprHintId}
                  previewState={previews.get(entryId)}
                  previewFieldPath={row.key.trim() ? `${field.key}.${row.key.trim()}` : undefined}
                  suggestionSources={suggestionSources}
                  dataTargetId={entryId}
                  onFocusDataTarget={onFocusDataTarget}
                  onRegisterDataTarget={onRegisterDataTarget}
                  onDataInsertNotice={onDataInsertNotice}
                  onChange={(nextRaw, opts) => onUpdateRowValue(row.rowId, nextRaw, opts)}
                />

                {err?.key ? (
                  <p className={styles.settingsFieldError} role="alert">
                    {err.key}
                  </p>
                ) : null}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
