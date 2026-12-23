"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import type { SuggestionSources } from "@/lib/canvas/expression-suggest";
import {
  durationMsToSeconds,
  isFieldVisible,
  parseDurationSeconds,
  validateParameters,
  type DurationSchemaField,
  type JsonSchemaField,
  type KeyValueSchemaField,
  type ParameterField,
  type ParameterSchema,
  type SelectSchemaField,
} from "@/lib/canvas/parameter-schema";
import {
  UNCLOSED_EXPRESSION_ERROR,
  containsExpression,
  hasUnclosedExpression,
} from "@/lib/canvas/step-settings";
import { useExpressionChecks, type ValidateExpressionsFn } from "@/lib/canvas/use-expression-check";
import {
  useExpressionPreview,
  type PreviewExpressionsFn,
} from "@/lib/canvas/use-expression-preview";
import type { WorkflowGraph } from "@/lib/workflow-types";
import { ExpressionErrorHint } from "./ExpressionErrorHint";
import { ExpressionPreview } from "./ExpressionPreview";
import { ExpressionInput } from "./ExpressionSuggestions";
import styles from "./WorkflowCanvas.module.css";

interface KeyValueRow {
  rowId: number;
  key: string;
  value: string;
}

export interface SchemaFormProps {
  schema: ParameterSchema;
  nodeId: string;
  parameters: Record<string, unknown>;
  editable: boolean;
  workspaceSlug?: string;
  workflowId?: string;
  graph?: WorkflowGraph;
  sampleRunId?: string | null;
  hasSampleRunForNode?: boolean;
  onUpdateParameters: (nodeId: string, parameters: Record<string, unknown>) => void;
  onLocalErrorChange: (error: string | null) => void;
  validateExpressions?: ValidateExpressionsFn;
  previewExpressions?: PreviewExpressionsFn;
  suggestionSources: SuggestionSources;
}

function ExpressionBadge() {
  return (
    <span className={styles.expressionBadge} aria-label="Uses an expression">
      fx
    </span>
  );
}

function capitalize(value: string): string {
  if (value.length === 0) {
    return value;
  }
  return value.charAt(0).toUpperCase() + value.slice(1);
}

function initialKeyValueRows(
  raw: unknown,
  startId: number,
): { rows: KeyValueRow[]; nextId: number } {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return { rows: [], nextId: startId };
  }
  let nextId = startId;
  const rows = Object.entries(raw as Record<string, unknown>).map(([key, val]) => ({
    rowId: nextId++,
    key,
    value: val === undefined || val === null ? "" : String(val),
  }));
  return { rows, nextId };
}

function initialJsonText(raw: unknown): string {
  if (raw === undefined || raw === null) {
    return "";
  }
  if (typeof raw === "string") {
    return raw;
  }
  try {
    return JSON.stringify(raw, null, 2);
  } catch {
    return "";
  }
}

function initialSelectValue(field: SelectSchemaField, raw: unknown): string {
  if (typeof raw === "string") {
    if (field.caseInsensitive) {
      const normalized = raw.trim().toUpperCase();
      const match = field.options.find((opt) => opt.toUpperCase() === normalized);
      if (match) {
        return match;
      }
    } else if (field.options.includes(raw)) {
      return raw;
    }
  }
  return field.defaultValue ?? field.options[0] ?? "";
}

function validateKeyValueRows(
  rows: readonly KeyValueRow[],
  emptyMessage: string,
  duplicateMessage: string,
  allowExpressions: boolean,
): string | null {
  const seen = new Set<string>();
  for (const row of rows) {
    const trimmed = row.key.trim();
    if (trimmed.length === 0) {
      return emptyMessage;
    }
    if (seen.has(trimmed)) {
      return duplicateMessage;
    }
    seen.add(trimmed);
    if (allowExpressions && hasUnclosedExpression(row.value)) {
      return UNCLOSED_EXPRESSION_ERROR;
    }
  }
  return null;
}

interface FormDraftState {
  textValues: Record<string, string>;
  selectValues: Record<string, string>;
  kvRows: Record<string, KeyValueRow[]>;
  jsonTexts: Record<string, string>;
  durationTexts: Record<string, string>;
  booleanValues: Record<string, boolean>;
}

function buildInitialState(
  schema: ParameterSchema,
  parameters: Record<string, unknown>,
): {
  state: FormDraftState;
  nextRowId: number;
  lastValidJson: Record<string, unknown>;
  lastValidDuration: Record<string, number | undefined>;
} {
  const textValues: Record<string, string> = {};
  const selectValues: Record<string, string> = {};
  const kvRows: Record<string, KeyValueRow[]> = {};
  const jsonTexts: Record<string, string> = {};
  const durationTexts: Record<string, string> = {};
  const booleanValues: Record<string, boolean> = {};
  const lastValidJson: Record<string, unknown> = {};
  const lastValidDuration: Record<string, number | undefined> = {};
  let nextRowId = 1;

  for (const field of schema.fields) {
    const raw = parameters[field.key];
    switch (field.kind) {
      case "text":
        textValues[field.key] = typeof raw === "string" ? raw : (field.defaultValue ?? "");
        break;
      case "select":
        selectValues[field.key] = initialSelectValue(field, raw);
        break;
      case "keyValue": {
        const init = initialKeyValueRows(raw, nextRowId);
        kvRows[field.key] = init.rows;
        nextRowId = init.nextId;
        break;
      }
      case "json":
        jsonTexts[field.key] = initialJsonText(raw);
        if (field.key in parameters) {
          lastValidJson[field.key] = raw;
        }
        break;
      case "duration":
        durationTexts[field.key] = durationMsToSeconds(raw, field);
        lastValidDuration[field.key] =
          typeof raw === "number" &&
          Number.isInteger(raw) &&
          raw >= field.minMs &&
          raw <= field.maxMs
            ? raw
            : undefined;
        break;
      case "boolean":
        booleanValues[field.key] = typeof raw === "boolean" ? raw : field.defaultValue;
        break;
    }
  }

  return {
    state: { textValues, selectValues, kvRows, jsonTexts, durationTexts, booleanValues },
    nextRowId,
    lastValidJson,
    lastValidDuration,
  };
}

export function SchemaForm({
  schema,
  nodeId,
  parameters,
  editable,
  workspaceSlug,
  workflowId,
  graph,
  sampleRunId = null,
  hasSampleRunForNode,
  onUpdateParameters,
  onLocalErrorChange,
  validateExpressions,
  previewExpressions,
  suggestionSources,
}: SchemaFormProps) {
  const baseId = useId();
  const initial = useMemo(() => buildInitialState(schema, parameters), [parameters, schema]);

  const [formState, setFormState] = useState<FormDraftState>(() => initial.state);
  const [nextRowId, setNextRowId] = useState<number>(() => initial.nextRowId);
  const [jsonErrors, setJsonErrors] = useState<Record<string, string | null>>({});
  const [durationErrors, setDurationErrors] = useState<Record<string, string | null>>({});

  const lastValidJsonRef = useRef<Record<string, unknown>>(initial.lastValidJson);
  const lastValidDurationRef = useRef<Record<string, number | undefined>>(
    initial.lastValidDuration,
  );

  const fieldsByKey = useMemo(() => {
    const map = new Map<string, ParameterField>();
    for (const field of schema.fields) {
      map.set(field.key, field);
    }
    return map;
  }, [schema.fields]);

  const effectiveVisibilityParams = useMemo(() => {
    const merged: Record<string, unknown> = { ...parameters };
    for (const [k, v] of Object.entries(formState.selectValues)) {
      merged[k] = v;
    }
    for (const [k, v] of Object.entries(formState.textValues)) {
      merged[k] = v;
    }
    return merged;
  }, [formState.selectValues, formState.textValues, parameters]);

  const kvRowErrors = useMemo(() => {
    const errors: Record<string, string | null> = {};
    for (const field of schema.fields) {
      if (field.kind === "keyValue") {
        const rows = formState.kvRows[field.key] ?? [];
        errors[field.key] = validateKeyValueRows(
          rows,
          field.emptyKeyMessage,
          field.duplicateKeyMessage,
          field.expressions,
        );
      }
    }
    return errors;
  }, [formState.kvRows, schema.fields]);

  const expressionEntries = useMemo(() => {
    const entries: Array<{ id: string; text: string }> = [];
    for (const field of schema.fields) {
      if (!field.expressions) {
        continue;
      }
      if (!isFieldVisible(field, effectiveVisibilityParams, fieldsByKey)) {
        continue;
      }
      if (field.kind === "text") {
        entries.push({ id: field.key, text: formState.textValues[field.key] ?? "" });
      } else if (field.kind === "keyValue") {
        for (const row of formState.kvRows[field.key] ?? []) {
          entries.push({ id: `${field.key}:${row.rowId}`, text: row.value });
        }
      } else if (field.kind === "json") {
        entries.push({ id: field.key, text: formState.jsonTexts[field.key] ?? "" });
      }
    }
    return entries;
  }, [
    effectiveVisibilityParams,
    fieldsByKey,
    formState.jsonTexts,
    formState.kvRows,
    formState.textValues,
    schema.fields,
  ]);

  const expressionErrors = useExpressionChecks(expressionEntries, {
    validate: validateExpressions,
    workspaceSlug,
    workflowId,
    graph,
    nodeId,
  });

  const firstExprError = useMemo(() => {
    for (const err of expressionErrors.values()) {
      return err.message;
    }
    return null;
  }, [expressionErrors]);

  const firstLocalError = useMemo(() => {
    for (const field of schema.fields) {
      if (field.kind === "keyValue" && kvRowErrors[field.key]) {
        return kvRowErrors[field.key]!;
      }
      if (field.kind === "json" && jsonErrors[field.key]) {
        return jsonErrors[field.key]!;
      }
      if (field.kind === "duration" && durationErrors[field.key]) {
        return durationErrors[field.key]!;
      }
    }
    return firstExprError;
  }, [durationErrors, firstExprError, jsonErrors, kvRowErrors, schema.fields]);

  useEffect(() => {
    onLocalErrorChange(firstLocalError);
  }, [firstLocalError, onLocalErrorChange]);

  const paramErrors = useMemo(() => validateParameters(schema, parameters), [parameters, schema]);

  const previewEntries = useMemo(
    () =>
      expressionEntries.map((entry) => ({
        id: entry.id,
        text: entry.text,
        blocked:
          expressionErrors.has(entry.id) ||
          Boolean(paramErrors[entry.id]) ||
          Boolean(jsonErrors[entry.id]),
      })),
    [expressionEntries, expressionErrors, jsonErrors, paramErrors],
  );

  const previews = useExpressionPreview(previewEntries, {
    workspaceSlug,
    workflowId,
    runId: sampleRunId,
    nodeId,
    hasSampleRunForNode,
    preview: previewExpressions,
  });

  const commit = (next: FormDraftState) => {
    // Preserve any unknown extra keys already stored in parameters.
    const nextParams: Record<string, unknown> = { ...parameters };
    const nextJsonErrors: Record<string, string | null> = { ...jsonErrors };
    const nextDurationErrors: Record<string, string | null> = { ...durationErrors };

    // First write controlling fields (select / text / boolean) so visibleWhen uses the latest state.
    for (const field of schema.fields) {
      if (field.kind === "select") {
        nextParams[field.key] = next.selectValues[field.key] ?? field.defaultValue ?? "";
      } else if (field.kind === "text") {
        nextParams[field.key] = next.textValues[field.key] ?? "";
      } else if (field.kind === "boolean") {
        nextParams[field.key] = next.booleanValues[field.key] ?? field.defaultValue;
      }
    }

    for (const field of schema.fields) {
      const visible = isFieldVisible(field, nextParams, fieldsByKey);

      if (field.kind === "keyValue") {
        if (!visible) {
          delete nextParams[field.key];
          continue;
        }
        const map: Record<string, string> = {};
        const seen = new Set<string>();
        for (const row of next.kvRows[field.key] ?? []) {
          const trimmedKey = row.key.trim();
          if (trimmedKey.length === 0 || seen.has(trimmedKey)) {
            continue;
          }
          seen.add(trimmedKey);
          map[trimmedKey] = row.value;
        }
        if (Object.keys(map).length > 0) {
          nextParams[field.key] = map;
        } else {
          delete nextParams[field.key];
        }
      } else if (field.kind === "json") {
        if (!visible) {
          delete nextParams[field.key];
          nextJsonErrors[field.key] = null;
          continue;
        }
        const rawText = next.jsonTexts[field.key] ?? "";
        const trimmed = rawText.trim();
        if (trimmed.length === 0) {
          delete lastValidJsonRef.current[field.key];
          delete nextParams[field.key];
          nextJsonErrors[field.key] = null;
        } else if (field.expressions && hasUnclosedExpression(rawText)) {
          nextJsonErrors[field.key] = UNCLOSED_EXPRESSION_ERROR;
          if (field.key in lastValidJsonRef.current) {
            nextParams[field.key] = lastValidJsonRef.current[field.key];
          } else {
            delete nextParams[field.key];
          }
        } else {
          try {
            const parsed = JSON.parse(trimmed);
            lastValidJsonRef.current[field.key] = parsed;
            nextParams[field.key] = parsed;
            nextJsonErrors[field.key] = null;
          } catch {
            nextJsonErrors[field.key] = field.invalidJsonMessage;
            if (field.key in lastValidJsonRef.current) {
              nextParams[field.key] = lastValidJsonRef.current[field.key];
            } else {
              delete nextParams[field.key];
            }
          }
        }
      } else if (field.kind === "duration") {
        if (!visible) {
          delete nextParams[field.key];
          nextDurationErrors[field.key] = null;
          continue;
        }
        const parsed = parseDurationSeconds(next.durationTexts[field.key] ?? "", field);
        if (parsed.ok) {
          lastValidDurationRef.current[field.key] = parsed.ms;
          nextParams[field.key] = parsed.ms;
          nextDurationErrors[field.key] = null;
        } else {
          nextDurationErrors[field.key] = parsed.error;
          const prevValid = lastValidDurationRef.current[field.key];
          if (prevValid !== undefined) {
            nextParams[field.key] = prevValid;
          } else {
            delete nextParams[field.key];
          }
        }
      }
    }

    setJsonErrors(nextJsonErrors);
    setDurationErrors(nextDurationErrors);
    onUpdateParameters(nodeId, nextParams);
  };

  if (schema.fields.length === 0) {
    return schema.note ? <p className={styles.settingsInfoText}>{schema.note}</p> : null;
  }

  return (
    <div className={styles.settingsFields}>
      {schema.note ? <p className={styles.settingsInfoText}>{schema.note}</p> : null}

      {schema.fields.map((field) => {
        if (!isFieldVisible(field, effectiveVisibilityParams, fieldsByKey)) {
          return null;
        }
        const fieldId = `${baseId}-${field.key}`;

        if (field.kind === "select") {
          const val = formState.selectValues[field.key] ?? field.defaultValue ?? "";
          return (
            <div key={field.key} className={styles.settingsFieldGroup}>
              <label htmlFor={fieldId} className={styles.settingsLabel}>
                {field.label}
              </label>
              <select
                id={fieldId}
                className={styles.settingsSelect}
                value={val}
                disabled={!editable}
                onChange={(event) => {
                  const nextState: FormDraftState = {
                    ...formState,
                    selectValues: { ...formState.selectValues, [field.key]: event.target.value },
                  };
                  setFormState(nextState);
                  commit(nextState);
                }}
              >
                {field.options.map((opt) => (
                  <option key={opt} value={opt}>
                    {opt}
                  </option>
                ))}
              </select>
              {paramErrors[field.key] ? (
                <p className={styles.settingsFieldError} role="alert">
                  {paramErrors[field.key]}
                </p>
              ) : null}
            </div>
          );
        }

        if (field.kind === "text") {
          const val = formState.textValues[field.key] ?? "";
          const fieldErr = paramErrors[field.key] ?? null;
          const exprErr = field.expressions ? (expressionErrors.get(field.key) ?? null) : null;
          const showExprHint = Boolean(exprErr && !fieldErr);
          const exprHintId = `${fieldId}-expr-err`;

          const handleTextChange = (nextVal: string) => {
            const nextState: FormDraftState = {
              ...formState,
              textValues: { ...formState.textValues, [field.key]: nextVal },
            };
            setFormState(nextState);
            commit(nextState);
          };

          return (
            <div key={field.key} className={styles.settingsFieldGroup}>
              <div className={styles.settingsLabelRow}>
                <label htmlFor={fieldId} className={styles.settingsLabel}>
                  {field.label}
                </label>
                {field.expressions && containsExpression(val) ? <ExpressionBadge /> : null}
              </div>
              {field.expressions ? (
                <ExpressionInput
                  id={fieldId}
                  className={styles.settingsInput}
                  placeholder={field.placeholder ?? undefined}
                  aria-invalid={Boolean(fieldErr || exprErr) || undefined}
                  aria-describedby={showExprHint ? exprHintId : undefined}
                  value={val}
                  disabled={!editable}
                  sources={suggestionSources}
                  onChange={handleTextChange}
                />
              ) : (
                <input
                  id={fieldId}
                  type="text"
                  className={styles.settingsInput}
                  placeholder={field.placeholder ?? undefined}
                  aria-invalid={Boolean(fieldErr) || undefined}
                  value={val}
                  disabled={!editable}
                  onChange={(event) => handleTextChange(event.target.value)}
                />
              )}
              {fieldErr ? (
                <p className={styles.settingsFieldError} role="alert">
                  {fieldErr}
                </p>
              ) : null}
              {showExprHint && exprErr ? (
                <ExpressionErrorHint id={exprHintId} text={val} error={exprErr} />
              ) : null}
              {field.expressions && !showExprHint && !fieldErr ? (
                <ExpressionPreview state={previews.get(field.key)} fieldPath={field.key} />
              ) : null}
            </div>
          );
        }

        if (field.kind === "keyValue") {
          const kvField: KeyValueSchemaField = field;
          const rows = formState.kvRows[kvField.key] ?? [];
          const rowErr = kvRowErrors[kvField.key] ?? null;
          const rowPrefix = capitalize(kvField.rowLabel);

          const updateRows = (updated: KeyValueRow[]) => {
            const nextState: FormDraftState = {
              ...formState,
              kvRows: { ...formState.kvRows, [kvField.key]: updated },
            };
            setFormState(nextState);
            commit(nextState);
          };

          return (
            <div key={kvField.key} className={styles.settingsFieldGroup}>
              <div className={styles.settingsSubHeader}>
                <span className={styles.settingsLabelRow}>
                  <span className={styles.settingsLabel}>{kvField.label}</span>
                  {kvField.expressions && rows.some((r) => containsExpression(r.value)) ? (
                    <ExpressionBadge />
                  ) : null}
                </span>
                {editable ? (
                  <button
                    type="button"
                    className={styles.settingsAddRowButton}
                    onClick={() => {
                      const updated = [...rows, { rowId: nextRowId, key: "", value: "" }];
                      setNextRowId((n) => n + 1);
                      updateRows(updated);
                    }}
                  >
                    {kvField.addButtonLabel}
                  </button>
                ) : null}
              </div>
              {rows.map((row, idx) => {
                const entryId = `${kvField.key}:${row.rowId}`;
                const exprErr = kvField.expressions
                  ? (expressionErrors.get(entryId) ?? null)
                  : null;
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
                        onChange={(event) => {
                          const updated = rows.map((r) =>
                            r.rowId === row.rowId ? { ...r, key: event.target.value } : r,
                          );
                          updateRows(updated);
                        }}
                      />
                      {kvField.expressions ? (
                        <ExpressionInput
                          className={styles.settingsInput}
                          placeholder="Value"
                          aria-label={`${rowPrefix} ${idx + 1} value`}
                          aria-invalid={Boolean(exprErr) || undefined}
                          aria-describedby={exprErr ? hintId : undefined}
                          value={row.value}
                          disabled={!editable}
                          sources={suggestionSources}
                          onChange={(nextVal) => {
                            const updated = rows.map((r) =>
                              r.rowId === row.rowId ? { ...r, value: nextVal } : r,
                            );
                            updateRows(updated);
                          }}
                        />
                      ) : (
                        <input
                          type="text"
                          className={styles.settingsInput}
                          placeholder="Value"
                          aria-label={`${rowPrefix} ${idx + 1} value`}
                          value={row.value}
                          disabled={!editable}
                          onChange={(event) => {
                            const updated = rows.map((r) =>
                              r.rowId === row.rowId ? { ...r, value: event.target.value } : r,
                            );
                            updateRows(updated);
                          }}
                        />
                      )}
                      {editable ? (
                        <button
                          type="button"
                          className={styles.settingsRemoveButton}
                          aria-label={`Remove ${kvField.rowLabel} ${idx + 1}`}
                          title="Remove"
                          onClick={() => {
                            const updated = rows.filter((r) => r.rowId !== row.rowId);
                            updateRows(updated);
                          }}
                        >
                          ✕
                        </button>
                      ) : null}
                    </div>
                    {kvField.expressions && exprErr ? (
                      <ExpressionErrorHint id={hintId} text={row.value} error={exprErr} />
                    ) : kvField.expressions ? (
                      <ExpressionPreview
                        state={previews.get(entryId)}
                        fieldPath={row.key.trim() ? `${kvField.key}.${row.key.trim()}` : undefined}
                      />
                    ) : null}
                  </div>
                );
              })}
              {(rowErr ?? paramErrors[kvField.key]) ? (
                <p className={styles.settingsFieldError} role="alert">
                  {rowErr ?? paramErrors[kvField.key]}
                </p>
              ) : null}
            </div>
          );
        }

        if (field.kind === "json") {
          const jsonField: JsonSchemaField = field;
          const rawText = formState.jsonTexts[jsonField.key] ?? "";
          const fieldErr = jsonErrors[jsonField.key] ?? paramErrors[jsonField.key] ?? null;
          const exprErr = jsonField.expressions
            ? (expressionErrors.get(jsonField.key) ?? null)
            : null;
          const showExprHint = Boolean(exprErr && !fieldErr);
          const exprHintId = `${fieldId}-expr-err`;

          const handleJsonChange = (nextText: string) => {
            const nextState: FormDraftState = {
              ...formState,
              jsonTexts: { ...formState.jsonTexts, [jsonField.key]: nextText },
            };
            setFormState(nextState);
            commit(nextState);
          };

          return (
            <div key={jsonField.key} className={styles.settingsFieldGroup}>
              <div className={styles.settingsLabelRow}>
                <label htmlFor={fieldId} className={styles.settingsLabel}>
                  {jsonField.label}
                </label>
                {jsonField.expressions && containsExpression(rawText) ? <ExpressionBadge /> : null}
              </div>
              {jsonField.expressions ? (
                <ExpressionInput
                  id={fieldId}
                  className={styles.settingsTextarea}
                  multiline={true}
                  rows={4}
                  spellCheck={false}
                  placeholder={jsonField.placeholder ?? undefined}
                  aria-invalid={Boolean(fieldErr || exprErr) || undefined}
                  aria-describedby={showExprHint ? exprHintId : undefined}
                  value={rawText}
                  disabled={!editable}
                  sources={suggestionSources}
                  onChange={handleJsonChange}
                />
              ) : (
                <textarea
                  id={fieldId}
                  className={styles.settingsTextarea}
                  rows={4}
                  spellCheck={false}
                  placeholder={jsonField.placeholder ?? undefined}
                  aria-invalid={Boolean(fieldErr) || undefined}
                  value={rawText}
                  disabled={!editable}
                  onChange={(event) => handleJsonChange(event.target.value)}
                />
              )}
              {fieldErr ? (
                <p className={styles.settingsFieldError} role="alert">
                  {fieldErr}
                </p>
              ) : null}
              {showExprHint && exprErr ? (
                <ExpressionErrorHint id={exprHintId} text={rawText} error={exprErr} />
              ) : null}
              {jsonField.expressions && !showExprHint && !fieldErr ? (
                <ExpressionPreview state={previews.get(jsonField.key)} fieldPath={jsonField.key} />
              ) : null}
            </div>
          );
        }

        if (field.kind === "duration") {
          const durationField: DurationSchemaField = field;
          const textVal = formState.durationTexts[durationField.key] ?? "";
          const fieldErr =
            durationErrors[durationField.key] ?? paramErrors[durationField.key] ?? null;
          return (
            <div key={durationField.key} className={styles.settingsFieldGroup}>
              <label htmlFor={fieldId} className={styles.settingsLabel}>
                {durationField.label}
              </label>
              <input
                id={fieldId}
                type="number"
                min={durationField.displayMinSeconds}
                max={durationField.displayMaxSeconds}
                step={1}
                className={styles.settingsInput}
                value={textVal}
                disabled={!editable}
                onChange={(event) => {
                  const nextState: FormDraftState = {
                    ...formState,
                    durationTexts: {
                      ...formState.durationTexts,
                      [durationField.key]: event.target.value,
                    },
                  };
                  setFormState(nextState);
                  commit(nextState);
                }}
              />
              {fieldErr ? (
                <p className={styles.settingsFieldError} role="alert">
                  {fieldErr}
                </p>
              ) : null}
            </div>
          );
        }

        // boolean
        const checked = formState.booleanValues[field.key] ?? field.defaultValue;
        return (
          <div key={field.key} className={styles.settingsFieldGroup}>
            <label htmlFor={fieldId} className={styles.settingsCheckboxLabel}>
              <input
                id={fieldId}
                type="checkbox"
                checked={checked}
                disabled={!editable}
                onChange={(event) => {
                  const nextState: FormDraftState = {
                    ...formState,
                    booleanValues: {
                      ...formState.booleanValues,
                      [field.key]: event.target.checked,
                    },
                  };
                  setFormState(nextState);
                  commit(nextState);
                }}
              />
              <span>{field.label}</span>
            </label>
            {paramErrors[field.key] ? (
              <p className={styles.settingsFieldError} role="alert">
                {paramErrors[field.key]}
              </p>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}
