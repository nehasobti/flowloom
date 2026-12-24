"use client";

import type { DataTargetProps } from "@/lib/canvas/data-insert";
import type { SuggestionSources } from "@/lib/canvas/expression-suggest";
import { containsExpression } from "@/lib/canvas/expression-text";
import { formatReadOnlyJson, type ValueKind } from "@/lib/canvas/typed-value";
import type { FieldPreviewState } from "@/lib/canvas/use-expression-preview";
import type { ExpressionSyntaxError } from "@/lib/workflow-types";
import { ExpressionErrorHint } from "../ExpressionErrorHint";
import { ExpressionPreview } from "../ExpressionPreview";
import { ExpressionInput } from "../ExpressionSuggestions";
import styles from "../WorkflowCanvas.module.css";
import { ExpressionBadge } from "./ExpressionBadge";

export interface TypedValueInputProps extends DataTargetProps {
  id?: string;
  ariaLabel?: string;
  dialogTitle?: string;
  kind: ValueKind;
  rawValue: string;
  readOnlyJson: boolean;
  originalValue?: unknown;
  allowExpressions: boolean;
  editable: boolean;
  inlineBadge?: boolean;
  valueError: string | null;
  exprError: ExpressionSyntaxError | null;
  exprHintId: string;
  previewState?: FieldPreviewState;
  previewFieldPath?: string;
  suggestionSources: SuggestionSources;
  onChange: (nextRaw: string, options?: { fromDataInsert?: boolean }) => void;
}

/**
 * Shared value editor for TypedMapField and TypedValueField. Handles read-only JSON (object, list,
 * null), boolean picker, and text/number input with expression suggestions, errors, and preview.
 */
export function TypedValueInput({
  id,
  ariaLabel,
  dialogTitle,
  kind,
  rawValue,
  readOnlyJson,
  originalValue,
  allowExpressions,
  editable,
  inlineBadge = false,
  valueError,
  exprError,
  exprHintId,
  previewState,
  previewFieldPath,
  suggestionSources,
  onChange,
  dataTargetId,
  onFocusDataTarget,
  onRegisterDataTarget,
  onDataInsertNotice,
}: TypedValueInputProps) {
  if (readOnlyJson) {
    return (
      <>
        <textarea
          id={id}
          readOnly
          rows={3}
          aria-label={ariaLabel}
          className={styles.settingsTextarea}
          value={formatReadOnlyJson(originalValue)}
        />
        <p className={styles.settingsHint}>This value can&apos;t be edited here</p>
      </>
    );
  }

  const showExprHint = Boolean(exprError && !valueError);

  return (
    <>
      {kind === "boolean" ? (
        <select
          id={id}
          className={styles.settingsSelect}
          aria-label={ariaLabel}
          value={rawValue === "true" ? "true" : "false"}
          disabled={!editable}
          onChange={(event) => onChange(event.target.value)}
        >
          <option value="true">true</option>
          <option value="false">false</option>
        </select>
      ) : (
        <div className={inlineBadge ? styles.settingsValueInputWrap : undefined}>
          {allowExpressions ? (
            <ExpressionInput
              id={id}
              className={styles.settingsInput}
              placeholder={kind === "number" ? "0" : "Value"}
              aria-label={ariaLabel}
              aria-invalid={Boolean(valueError || exprError) || undefined}
              aria-describedby={showExprHint ? exprHintId : undefined}
              value={rawValue}
              disabled={!editable}
              sources={suggestionSources}
              dataInsertKind={kind === "number" ? "number-expression" : "text-expression"}
              dataTargetId={dataTargetId}
              expandDialog={
                dialogTitle
                  ? {
                      title: dialogTitle,
                      error: valueError,
                      exprError,
                      previewState,
                      previewFieldPath,
                    }
                  : undefined
              }
              onFocusDataTarget={onFocusDataTarget}
              onRegisterDataTarget={onRegisterDataTarget}
              onDataInsertNotice={onDataInsertNotice}
              onChange={onChange}
            />
          ) : (
            <input
              id={id}
              type="text"
              className={styles.settingsInput}
              placeholder={kind === "number" ? "0" : "Value"}
              aria-label={ariaLabel}
              aria-invalid={Boolean(valueError) || undefined}
              value={rawValue}
              disabled={!editable}
              onChange={(event) => onChange(event.target.value)}
            />
          )}
          {inlineBadge && allowExpressions && containsExpression(rawValue) ? (
            <ExpressionBadge />
          ) : null}
        </div>
      )}

      {valueError ? (
        <p className={styles.settingsFieldError} role="alert">
          {valueError}
        </p>
      ) : null}
      {allowExpressions && showExprHint && exprError ? (
        <ExpressionErrorHint id={exprHintId} text={rawValue} error={exprError} />
      ) : null}
      {allowExpressions && kind !== "boolean" && !showExprHint && !valueError ? (
        <ExpressionPreview state={previewState} fieldPath={previewFieldPath} />
      ) : null}
    </>
  );
}
