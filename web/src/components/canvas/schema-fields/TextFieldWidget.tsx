"use client";

import type { SuggestionSources } from "@/lib/canvas/expression-suggest";
import { containsExpression } from "@/lib/canvas/expression-text";
import type { TextSchemaField } from "@/lib/canvas/parameter-schema";
import type { FieldPreviewState } from "@/lib/canvas/use-expression-preview";
import type { ExpressionSyntaxError } from "@/lib/workflow-types";
import { ExpressionErrorHint } from "../ExpressionErrorHint";
import { ExpressionPreview } from "../ExpressionPreview";
import { ExpressionInput } from "../ExpressionSuggestions";
import styles from "../WorkflowCanvas.module.css";
import { ExpressionBadge } from "./ExpressionBadge";

export interface TextFieldWidgetProps {
  field: TextSchemaField;
  fieldId: string;
  value: string;
  editable: boolean;
  error: string | null;
  exprError: ExpressionSyntaxError | null;
  previewState?: FieldPreviewState;
  suggestionSources: SuggestionSources;
  onChange: (nextValue: string) => void;
}

export function TextFieldWidget({
  field,
  fieldId,
  value,
  editable,
  error,
  exprError,
  previewState,
  suggestionSources,
  onChange,
}: TextFieldWidgetProps) {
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
          className={styles.settingsInput}
          placeholder={field.placeholder ?? undefined}
          aria-invalid={Boolean(error || exprError) || undefined}
          aria-describedby={showExprHint ? exprHintId : undefined}
          value={value}
          disabled={!editable}
          sources={suggestionSources}
          onChange={onChange}
        />
      ) : (
        <input
          id={fieldId}
          type="text"
          className={styles.settingsInput}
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
