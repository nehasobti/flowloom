"use client";

import type { DataTargetProps } from "@/lib/canvas/data-insert";
import type { SuggestionSources } from "@/lib/canvas/expression-suggest";
import { containsExpression } from "@/lib/canvas/expression-text";
import type { JsonSchemaField } from "@/lib/canvas/parameter-schema";
import type { FieldPreviewState } from "@/lib/canvas/use-expression-preview";
import type { ExpressionSyntaxError } from "@/lib/workflow-types";
import { ExpressionErrorHint } from "../ExpressionErrorHint";
import { ExpressionPreview } from "../ExpressionPreview";
import { ExpressionInput } from "../ExpressionSuggestions";
import styles from "../WorkflowCanvas.module.css";
import { ExpressionBadge } from "./ExpressionBadge";

export interface JsonFieldWidgetProps extends DataTargetProps {
  field: JsonSchemaField;
  fieldId: string;
  stepName?: string;
  value: string;
  editable: boolean;
  error: string | null;
  exprError: ExpressionSyntaxError | null;
  previewState?: FieldPreviewState;
  suggestionSources: SuggestionSources;
  onChange: (nextText: string, options?: { fromDataInsert?: boolean }) => void;
}

export function JsonFieldWidget({
  field,
  fieldId,
  stepName,
  value,
  editable,
  error,
  exprError,
  previewState,
  suggestionSources,
  onChange,
  dataTargetId,
  onFocusDataTarget,
  onRegisterDataTarget,
  onDataInsertNotice,
}: JsonFieldWidgetProps) {
  const showExprHint = Boolean(exprError && !error);
  const exprHintId = `${fieldId}-expr-err`;

  return (
    <div className={styles.settingsFieldGroup}>
      <div className={styles.settingsLabelRow}>
        <label htmlFor={fieldId} className={styles.settingsLabel}>
          {field.label}
        </label>
        {field.expressions && containsExpression(value) ? <ExpressionBadge /> : null}
      </div>
      {field.expressions ? (
        <ExpressionInput
          id={fieldId}
          className={styles.settingsTextarea}
          multiline={true}
          rows={4}
          spellCheck={false}
          placeholder={field.placeholder ?? undefined}
          aria-invalid={Boolean(error || exprError) || undefined}
          aria-describedby={showExprHint ? exprHintId : undefined}
          value={value}
          disabled={!editable}
          sources={suggestionSources}
          jsonStringMode={true}
          dataInsertKind="json-expression"
          dataTargetId={dataTargetId}
          expandDialog={{
            title: stepName ? `${field.label} — ${stepName}` : field.label,
            error,
            exprError,
            previewState,
            previewFieldPath: field.key,
          }}
          onFocusDataTarget={onFocusDataTarget}
          onRegisterDataTarget={onRegisterDataTarget}
          onDataInsertNotice={onDataInsertNotice}
          onChange={onChange}
        />
      ) : (
        <textarea
          id={fieldId}
          className={styles.settingsTextarea}
          rows={4}
          spellCheck={false}
          placeholder={field.placeholder ?? undefined}
          aria-invalid={Boolean(error) || undefined}
          value={value}
          disabled={!editable}
          onChange={(event) => onChange(event.target.value)}
        />
      )}
      {error ? (
        <p className={styles.settingsFieldError} role="alert">
          {error}
        </p>
      ) : null}
      {showExprHint && exprError ? (
        <ExpressionErrorHint id={exprHintId} text={value} error={exprError} />
      ) : null}
      {field.expressions && !showExprHint && !error ? (
        <ExpressionPreview state={previewState} fieldPath={field.key} />
      ) : null}
    </div>
  );
}
