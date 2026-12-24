"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  DATA_FIELD_DRAG_MIME,
  parseDataFieldPayload,
  type DataFieldPayload,
} from "@/lib/canvas/data-fields";
import {
  applyInputTextEdit,
  insertDataField,
  type DataInsertResult,
  type DataTargetProps,
} from "@/lib/canvas/data-insert";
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

export interface TextFieldWidgetProps extends DataTargetProps {
  field: TextSchemaField;
  fieldId: string;
  stepName?: string;
  value: string;
  editable: boolean;
  error: string | null;
  exprError: ExpressionSyntaxError | null;
  previewState?: FieldPreviewState;
  suggestionSources: SuggestionSources;
  onChange: (nextValue: string, options?: { fromDataInsert?: boolean }) => void;
}

export function TextFieldWidget({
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
}: TextFieldWidgetProps) {
  const showExprHint = Boolean(exprError && !error);
  const exprHintId = `${fieldId}-expr-err`;
  const isFieldPath = !field.expressions && field.format === "fieldPath";

  const plainInputRef = useRef<HTMLInputElement | null>(null);
  const pendingCursorRef = useRef<number | null>(null);
  const pendingDataInsertRef = useRef(false);
  const execChangeFiredRef = useRef(false);
  const [dragOver, setDragOver] = useState(false);
  const [focusTick, setFocusTick] = useState(0);

  const latestRef = useRef({ value, onChange, editable });
  useEffect(() => {
    latestRef.current = { value, onChange, editable };
  }, [editable, onChange, value]);

  useLayoutEffect(() => {
    const nextCursor = pendingCursorRef.current;
    if (nextCursor === null) {
      return;
    }
    pendingCursorRef.current = null;
    const el = plainInputRef.current;
    if (el) {
      el.focus();
      el.setSelectionRange(nextCursor, nextCursor);
    }
  }, [focusTick, value]);

  const applyFieldPathPayload = useCallback((payload: DataFieldPayload): DataInsertResult => {
    const { value: curVal, onChange: curOnChange, editable: curEditable } = latestRef.current;
    if (!curEditable) {
      return { ok: false, reason: "This setting cannot accept fields." };
    }
    const res = insertDataField(curVal, "field-path", payload);
    if (!res.ok) {
      return res;
    }
    pendingCursorRef.current = res.cursor;
    setFocusTick((prev) => prev + 1);
    applyInputTextEdit({
      element: plainInputRef.current,
      currentText: curVal,
      replaceStart: res.replaceStart,
      replaceEnd: res.replaceEnd,
      insertedText: res.insertedText,
      nextFullText: res.text,
      nextCursor: res.cursor,
      onBeforeExecCommand: () => {
        pendingDataInsertRef.current = true;
        execChangeFiredRef.current = false;
      },
      didChangeFire: () => execChangeFiredRef.current,
      onFallbackChange: (nextText) => {
        pendingDataInsertRef.current = false;
        curOnChange(nextText, { fromDataInsert: true });
      },
    });
    return res;
  }, []);

  useEffect(() => {
    if (!isFieldPath || !dataTargetId || !onRegisterDataTarget || !editable) {
      return;
    }
    onRegisterDataTarget(dataTargetId, { insert: applyFieldPathPayload });
    return () => {
      onRegisterDataTarget(dataTargetId, null);
    };
  }, [applyFieldPathPayload, dataTargetId, editable, isFieldPath, onRegisterDataTarget]);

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
          dataInsertKind="text-expression"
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
        <input
          ref={plainInputRef}
          id={fieldId}
          type="text"
          className={
            dragOver ? `${styles.settingsInput} ${styles.dropTargetActive}` : styles.settingsInput
          }
          placeholder={field.placeholder ?? undefined}
          aria-invalid={Boolean(error) || undefined}
          value={value}
          disabled={!editable}
          onFocus={() => {
            if (isFieldPath && dataTargetId && editable) {
              onFocusDataTarget?.(dataTargetId);
            }
          }}
          onDragOver={(event) => {
            if (!isFieldPath || !editable) {
              return;
            }
            if (event.dataTransfer.types.includes(DATA_FIELD_DRAG_MIME)) {
              event.preventDefault();
              event.dataTransfer.dropEffect = "copy";
              setDragOver(true);
            }
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(event) => {
            setDragOver(false);
            if (!isFieldPath || !editable) {
              return;
            }
            const payload = parseDataFieldPayload(event.dataTransfer.getData(DATA_FIELD_DRAG_MIME));
            if (!payload) {
              return;
            }
            event.preventDefault();
            event.stopPropagation();
            const res = applyFieldPathPayload(payload);
            if (res.ok) {
              onDataInsertNotice?.(null);
              if (dataTargetId) {
                onFocusDataTarget?.(dataTargetId);
              }
            } else {
              onDataInsertNotice?.(res.reason);
            }
          }}
          onChange={(event) => {
            execChangeFiredRef.current = true;
            const fromDataInsert = pendingDataInsertRef.current;
            pendingDataInsertRef.current = false;
            if (fromDataInsert) {
              onChange(event.target.value, { fromDataInsert: true });
            } else {
              onChange(event.target.value);
            }
          }}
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
