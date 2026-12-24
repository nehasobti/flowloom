"use client";

import type { DataTargetProps } from "@/lib/canvas/data-insert";
import type { SuggestionSources } from "@/lib/canvas/expression-suggest";
import { containsExpression } from "@/lib/canvas/expression-text";
import type { TypedValueSchemaField } from "@/lib/canvas/parameter-schema";
import type { ValueKind } from "@/lib/canvas/typed-value";
import type { FieldPreviewState } from "@/lib/canvas/use-expression-preview";
import type { ExpressionSyntaxError } from "@/lib/workflow-types";
import styles from "../WorkflowCanvas.module.css";
import { ExpressionBadge } from "./ExpressionBadge";
import { TypedValueInput } from "./TypedValueInput";

export interface TypedValueFieldState {
  kind: ValueKind;
  rawValue: string;
  readOnlyJson: boolean;
  hasOriginal: boolean;
  originalValue?: unknown;
  valueTouched: boolean;
}

export interface TypedValueFieldWidgetProps extends DataTargetProps {
  field: TypedValueSchemaField;
  fieldId: string;
  stepName?: string;
  state: TypedValueFieldState;
  editable: boolean;
  error: string | null;
  exprError: ExpressionSyntaxError | null;
  previewState?: FieldPreviewState;
  suggestionSources: SuggestionSources;
  onChangeKind: (nextKind: ValueKind) => void;
  onChangeValue: (nextRaw: string, options?: { fromDataInsert?: boolean }) => void;
}

export function TypedValueFieldWidget({
  field,
  fieldId,
  stepName,
  state,
  editable,
  error,
  exprError,
  previewState,
  suggestionSources,
  onChangeKind,
  onChangeValue,
  dataTargetId,
  onFocusDataTarget,
  onRegisterDataTarget,
  onDataInsertNotice,
}: TypedValueFieldWidgetProps) {
  const typeSelectId = `${fieldId}-type`;
  const exprHintId = `${fieldId}-expr-err`;

  return (
    <div className={styles.settingsFieldGroup}>
      <label htmlFor={typeSelectId} className={styles.settingsLabel}>
        {field.typeLabel}
      </label>
      <select
        id={typeSelectId}
        className={styles.settingsSelect}
        value={state.readOnlyJson ? "__readonly__" : state.kind}
        disabled={!editable}
        onChange={(event) => {
          const val = event.target.value;
          if (val === "text" || val === "number" || val === "boolean") {
            onChangeKind(val);
          }
        }}
      >
        {state.readOnlyJson ? (
          <option value="__readonly__" disabled>
            JSON
          </option>
        ) : null}
        <option value="text">Text</option>
        <option value="number">Number</option>
        <option value="boolean">True/false</option>
      </select>

      <div className={styles.settingsLabelRow}>
        <label htmlFor={fieldId} className={styles.settingsLabel}>
          {field.label}
        </label>
        {!state.readOnlyJson &&
        field.expressions &&
        state.kind !== "boolean" &&
        containsExpression(state.rawValue) ? (
          <ExpressionBadge />
        ) : null}
      </div>

      <TypedValueInput
        id={fieldId}
        dialogTitle={stepName ? `${field.label} — ${stepName}` : field.label}
        kind={state.kind}
        rawValue={state.rawValue}
        readOnlyJson={state.readOnlyJson}
        originalValue={state.originalValue}
        allowExpressions={field.expressions}
        editable={editable}
        inlineBadge={false}
        valueError={error}
        exprError={exprError}
        exprHintId={exprHintId}
        previewState={previewState}
        previewFieldPath={field.key}
        suggestionSources={suggestionSources}
        dataTargetId={dataTargetId}
        onFocusDataTarget={onFocusDataTarget}
        onRegisterDataTarget={onRegisterDataTarget}
        onDataInsertNotice={onDataInsertNotice}
        onChange={onChangeValue}
      />
    </div>
  );
}
