"use client";

import type { DataTargetProps } from "@/lib/canvas/data-insert";
import type { SuggestionSources } from "@/lib/canvas/expression-suggest";
import { containsExpression } from "@/lib/canvas/expression-text";
import type { KeyValueSchemaField } from "@/lib/canvas/parameter-schema";
import type { FieldPreviewState } from "@/lib/canvas/use-expression-preview";
import type { ExpressionSyntaxError } from "@/lib/workflow-types";
import { ExpressionErrorHint } from "../ExpressionErrorHint";
import { ExpressionPreview } from "../ExpressionPreview";
import { ExpressionInput } from "../ExpressionSuggestions";
import styles from "../WorkflowCanvas.module.css";
import { ExpressionBadge } from "./ExpressionBadge";

export interface KeyValueRowState {
  rowId: number;
  key: string;
  value: string;
  hasOriginal: boolean;
  originalValue?: unknown;
  valueTouched: boolean;
}

export interface KeyValueFieldWidgetProps extends Omit<DataTargetProps, "dataTargetId"> {
  field: KeyValueSchemaField;
  fieldId: string;
  stepName?: string;
  rows: readonly KeyValueRowState[];
  editable: boolean;
  error: string | null;
  expressionErrors: ReadonlyMap<string, ExpressionSyntaxError>;
  previews: ReadonlyMap<string, FieldPreviewState>;
  suggestionSources: SuggestionSources;
  onAddRow: () => void;
  onUpdateRowKey: (rowId: number, nextKey: string) => void;
  onUpdateRowValue: (
    rowId: number,
    nextValue: string,
    options?: { fromDataInsert?: boolean },
  ) => void;
  onRemoveRow: (rowId: number) => void;
}

function capitalize(value: string): string {
  return value.length === 0 ? value : value.charAt(0).toUpperCase() + value.slice(1);
}

export function KeyValueFieldWidget({
  field,
  fieldId,
  stepName,
  rows,
  editable,
  error,
  expressionErrors,
  previews,
  suggestionSources,
  onAddRow,
  onUpdateRowKey,
  onUpdateRowValue,
  onRemoveRow,
  onFocusDataTarget,
  onRegisterDataTarget,
  onDataInsertNotice,
}: KeyValueFieldWidgetProps) {
  const rowPrefix = capitalize(field.rowLabel);

  return (
    <div className={styles.settingsFieldGroup}>
      <div className={styles.settingsSubHeader}>
        <span className={styles.settingsLabelRow}>
          <span className={styles.settingsLabel}>{field.label}</span>
          {field.expressions && rows.some((r) => containsExpression(r.value)) ? (
            <ExpressionBadge />
          ) : null}
        </span>
        {editable ? (
          <button type="button" className={styles.settingsAddRowButton} onClick={onAddRow}>
            {field.addButtonLabel}
          </button>
        ) : null}
      </div>
      {rows.map((row, idx) => {
        const entryId = `${field.key}:${row.rowId}`;
        const exprErr = field.expressions ? (expressionErrors.get(entryId) ?? null) : null;
        const hintId = `${fieldId}-r-${row.rowId}`;
        return (
          <div key={row.rowId} className={styles.settingsFieldGroup}>
            <div className={styles.settingsKvRow}>
              <input
                type="text"
                className={styles.settingsInput}
                placeholder="Name"
                aria-label={`${rowPrefix} ${idx + 1} name`}
                value={row.key}
                disabled={!editable}
                onChange={(event) => onUpdateRowKey(row.rowId, event.target.value)}
              />
              {field.expressions ? (
                <ExpressionInput
                  className={styles.settingsInput}
                  placeholder="Value"
                  aria-label={`${rowPrefix} ${idx + 1} value`}
                  aria-invalid={Boolean(exprErr) || undefined}
                  aria-describedby={exprErr ? hintId : undefined}
                  value={row.value}
                  disabled={!editable}
                  sources={suggestionSources}
                  dataInsertKind="text-expression"
                  dataTargetId={entryId}
                  expandDialog={{
                    title: stepName
                      ? `${rowPrefix} ${idx + 1} value — ${stepName}`
                      : `${rowPrefix} ${idx + 1} value`,
                    exprError: exprErr,
                    previewState: previews.get(entryId),
                    previewFieldPath: row.key.trim() ? `${field.key}.${row.key.trim()}` : undefined,
                  }}
                  onFocusDataTarget={onFocusDataTarget}
                  onRegisterDataTarget={onRegisterDataTarget}
                  onDataInsertNotice={onDataInsertNotice}
                  onChange={(nextVal, opts) => onUpdateRowValue(row.rowId, nextVal, opts)}
                />
              ) : (
                <input
                  type="text"
                  className={styles.settingsInput}
                  placeholder="Value"
                  aria-label={`${rowPrefix} ${idx + 1} value`}
                  value={row.value}
                  disabled={!editable}
                  onChange={(event) => onUpdateRowValue(row.rowId, event.target.value)}
                />
              )}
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
            {field.expressions && exprErr ? (
              <ExpressionErrorHint id={hintId} text={row.value} error={exprErr} />
            ) : field.expressions ? (
              <ExpressionPreview
                state={previews.get(entryId)}
                fieldPath={row.key.trim() ? `${field.key}.${row.key.trim()}` : undefined}
              />
            ) : null}
          </div>
        );
      })}
      {error ? (
        <p className={styles.settingsFieldError} role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
