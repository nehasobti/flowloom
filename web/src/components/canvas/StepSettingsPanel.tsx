"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import {
  createWebhookAction,
  listWebhooksAction,
  type CreateWebhookActionResult,
  type ListWebhooksActionResult,
} from "@/app/w/workflow-actions";
import { Button } from "@/components/Button";
import { NODE_TYPE_META } from "@/lib/canvas/graph-to-flow";
import { formatRunRelativeTime } from "@/lib/run-types";
import { useRelativeTimeTick } from "@/lib/use-relative-time-tick";
import {
  HTTP_METHODS,
  IF_OPERATORS,
  UNCLOSED_EXPRESSION_ERROR,
  containsExpression,
  formatValueForInput,
  hasUnclosedExpression,
  httpMethodSupportsBody,
  ifOperatorNeedsValue,
  inferValueKind,
  parseTimeoutSeconds,
  parseTypedValue,
  timeoutMsToSeconds,
  validateNodeName,
  validateStepSettings,
  type HttpMethod,
  type IfOperator,
  type ValueKind,
} from "@/lib/canvas/step-settings";
import type { SuggestionSources } from "@/lib/canvas/expression-suggest";
import {
  useExpressionCheck,
  useExpressionChecks,
  type ValidateExpressionsFn,
} from "@/lib/canvas/use-expression-check";
import {
  useExpressionPreview,
  type PreviewExpressionsFn,
} from "@/lib/canvas/use-expression-preview";
import type { ExpressionFunctionInfo, WorkflowGraph, WorkflowNode } from "@/lib/workflow-types";
import { ExpressionErrorHint } from "./ExpressionErrorHint";
import { ExpressionPreview } from "./ExpressionPreview";
import { ExpressionInput } from "./ExpressionSuggestions";
import styles from "./WorkflowCanvas.module.css";

interface SetValueRow {
  rowId: number;
  key: string;
  kind: ValueKind;
  rawValue: string;
  lastValidValue?: string | number | boolean;
}

interface KeyValueRow {
  rowId: number;
  key: string;
  value: string;
}

export interface StepSettingsPanelProps {
  node: WorkflowNode;
  allNodes: readonly WorkflowNode[];
  editable: boolean;
  workspaceSlug?: string;
  workflowId?: string;
  graph?: WorkflowGraph;
  onClose: () => void;
  onRename: (nodeId: string, name: string) => void;
  onUpdateParameters: (nodeId: string, parameters: Record<string, unknown>) => void;
  onFormErrorChange?: (nodeId: string, firstError: string | null) => void;
  onFlushAutosave?: () => Promise<boolean>;
  onUnauthorized?: () => void;
  loadWebhooks?: (workspaceSlug: string, workflowId: string) => Promise<ListWebhooksActionResult>;
  createWebhook?: (
    workspaceSlug: string,
    workflowId: string,
    nodeId: string,
  ) => Promise<CreateWebhookActionResult>;
  validateExpressions?: ValidateExpressionsFn;
  previewExpressions?: PreviewExpressionsFn;
  expressionFunctions?: readonly ExpressionFunctionInfo[];
  sampleRunId?: string | null;
  hasSampleRunForNode?: boolean;
  sampleInput?: Record<string, unknown> | null;
  sampleOutputsByName?: ReadonlyMap<string, Record<string, unknown>> | null;
  focusRequestSeq?: number;
  onFocusRequestHandled?: (seq: number) => void;
}

function ExpressionBadge() {
  return (
    <span className={styles.expressionBadge} aria-label="Uses an expression">
      fx
    </span>
  );
}

function initialSetRows(parameters: Record<string, unknown>): SetValueRow[] {
  const rawValues = parameters.values;
  if (typeof rawValues !== "object" || rawValues === null || Array.isArray(rawValues)) {
    return [];
  }
  return Object.entries(rawValues as Record<string, unknown>).map(([key, val], idx) => {
    const kind = inferValueKind(val);
    const parsed = parseTypedValue(formatValueForInput(val, kind), kind);
    return {
      rowId: idx + 1,
      key,
      kind,
      rawValue: formatValueForInput(val, kind),
      lastValidValue: parsed.ok ? parsed.value : undefined,
    };
  });
}

function initialKeyValueRows(raw: unknown): KeyValueRow[] {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return [];
  }
  return Object.entries(raw as Record<string, unknown>).map(([key, val], idx) => ({
    rowId: idx + 1,
    key,
    value: val === undefined || val === null ? "" : String(val),
  }));
}

function initialHttpBody(parameters: Record<string, unknown>): string {
  if (!("body" in parameters) || parameters.body === undefined || parameters.body === null) {
    return "";
  }
  try {
    return JSON.stringify(parameters.body, null, 2);
  } catch {
    return "";
  }
}

function SetSettingsFields({
  node,
  editable,
  workspaceSlug,
  workflowId,
  graph,
  sampleRunId,
  hasSampleRunForNode,
  onUpdateParameters,
  onLocalErrorChange,
  validateExpressions,
  previewExpressions,
  suggestionSources,
}: {
  node: WorkflowNode;
  editable: boolean;
  workspaceSlug?: string;
  workflowId?: string;
  graph?: WorkflowGraph;
  sampleRunId?: string | null;
  hasSampleRunForNode?: boolean;
  onUpdateParameters: (nodeId: string, parameters: Record<string, unknown>) => void;
  onLocalErrorChange: (firstError: string | null) => void;
  validateExpressions?: ValidateExpressionsFn;
  previewExpressions?: PreviewExpressionsFn;
  suggestionSources: SuggestionSources;
}) {
  const keepInputId = useId();
  const baseHintId = useId();
  const [rows, setRows] = useState<SetValueRow[]>(() => initialSetRows(node.parameters));
  const [nextRowId, setNextRowId] = useState<number>(() => rows.length + 1);
  const [keepInput, setKeepInput] = useState<boolean>(() =>
    typeof node.parameters.keepInput === "boolean" ? node.parameters.keepInput : true,
  );

  const commit = (nextRows: SetValueRow[], nextKeepInput: boolean) => {
    const values: Record<string, unknown> = {};
    const seenKeys = new Set<string>();
    const updatedRows = nextRows.map((row) => {
      const trimmedKey = row.key.trim();
      if (trimmedKey.length === 0 || seenKeys.has(trimmedKey)) {
        return row;
      }
      seenKeys.add(trimmedKey);
      const parsed = parseTypedValue(row.rawValue, row.kind);
      if (parsed.ok) {
        values[trimmedKey] = parsed.value;
        return { ...row, lastValidValue: parsed.value };
      }
      if (row.lastValidValue !== undefined) {
        values[trimmedKey] = row.lastValidValue;
      }
      return row;
    });
    setRows(updatedRows);
    onUpdateParameters(node.id, { values, keepInput: nextKeepInput });
  };

  const rowErrors = useMemo(() => {
    const errors = new Map<number, { key?: string; value?: string }>();
    const seen = new Set<string>();
    for (const row of rows) {
      const entry: { key?: string; value?: string } = {};
      const trimmedKey = row.key.trim();
      if (trimmedKey.length === 0) {
        entry.key = "Enter a key";
      } else if (seen.has(trimmedKey)) {
        entry.key = "Duplicate key";
      } else {
        seen.add(trimmedKey);
      }
      const parsed = parseTypedValue(row.rawValue, row.kind);
      if (!parsed.ok) {
        entry.value = parsed.error;
      }
      if (entry.key || entry.value) {
        errors.set(row.rowId, entry);
      }
    }
    return errors;
  }, [rows]);

  const expressionEntries = useMemo(
    () =>
      rows
        .filter((row) => row.kind !== "boolean")
        .map((row) => ({ id: String(row.rowId), text: row.rawValue })),
    [rows],
  );
  const expressionErrors = useExpressionChecks(expressionEntries, {
    validate: validateExpressions,
    workspaceSlug,
    workflowId,
    graph,
    nodeId: node.id,
  });

  const previewEntries = useMemo(
    () =>
      rows
        .filter((row) => row.kind !== "boolean")
        .map((row) => {
          const id = String(row.rowId);
          const err = rowErrors.get(row.rowId);
          return {
            id,
            text: row.rawValue,
            blocked: Boolean(err?.value || expressionErrors.has(id)),
          };
        }),
    [expressionErrors, rowErrors, rows],
  );
  const previews = useExpressionPreview(previewEntries, {
    workspaceSlug,
    workflowId,
    runId: sampleRunId,
    nodeId: node.id,
    hasSampleRunForNode,
    preview: previewExpressions,
  });

  const firstLocalError = useMemo(() => {
    for (const entry of rowErrors.values()) {
      if (entry.key) {
        return entry.key;
      }
      if (entry.value) {
        return entry.value;
      }
    }
    for (const err of expressionErrors.values()) {
      return err.message;
    }
    return null;
  }, [expressionErrors, rowErrors]);

  useEffect(() => {
    onLocalErrorChange(firstLocalError);
  }, [firstLocalError, onLocalErrorChange]);

  const paramErrors = validateStepSettings("set", node.parameters);

  return (
    <div className={styles.settingsFields}>
      <div className={styles.settingsFieldGroup}>
        <div className={styles.settingsSubHeader}>
          <span className={styles.settingsLabel}>Values</span>
          {editable ? (
            <button
              type="button"
              className={styles.settingsAddRowButton}
              onClick={() => {
                const added: SetValueRow = {
                  rowId: nextRowId,
                  key: "",
                  kind: "text",
                  rawValue: "",
                };
                setNextRowId((n) => n + 1);
                commit([...rows, added], keepInput);
              }}
            >
              + Add value
            </button>
          ) : null}
        </div>

        {rows.length === 0 ? (
          <p className={styles.settingsFieldError} role="alert">
            {paramErrors.values ?? "Add at least one value"}
          </p>
        ) : (
          <div className={styles.settingsRowList}>
            {rows.map((row, idx) => {
              const err = rowErrors.get(row.rowId);
              const exprErr =
                row.kind !== "boolean" ? (expressionErrors.get(String(row.rowId)) ?? null) : null;
              const exprHintId = `${baseHintId}-row-${row.rowId}`;
              const showExprHint = Boolean(exprErr && !err?.value);
              return (
                <div key={row.rowId} className={styles.settingsValueCard}>
                  <div className={styles.settingsValueRowTop}>
                    <input
                      type="text"
                      className={styles.settingsInput}
                      placeholder="Key"
                      aria-label={`Value ${idx + 1} key`}
                      value={row.key}
                      disabled={!editable}
                      onChange={(event) => {
                        const updated = rows.map((r) =>
                          r.rowId === row.rowId ? { ...r, key: event.target.value } : r,
                        );
                        commit(updated, keepInput);
                      }}
                    />
                    <select
                      className={styles.settingsSelect}
                      aria-label={`Value ${idx + 1} type`}
                      value={row.kind}
                      disabled={!editable}
                      onChange={(event) => {
                        const nextKind = event.target.value as ValueKind;
                        const updated = rows.map((r) =>
                          r.rowId === row.rowId
                            ? {
                                ...r,
                                kind: nextKind,
                                rawValue:
                                  nextKind === "boolean"
                                    ? r.rawValue === "true"
                                      ? "true"
                                      : "false"
                                    : r.rawValue,
                              }
                            : r,
                        );
                        commit(updated, keepInput);
                      }}
                    >
                      <option value="text">Text</option>
                      <option value="number">Number</option>
                      <option value="boolean">True/false</option>
                    </select>
                    {editable ? (
                      <button
                        type="button"
                        className={styles.settingsRemoveButton}
                        aria-label={`Remove value ${idx + 1}`}
                        title="Remove"
                        onClick={() => {
                          const updated = rows.filter((r) => r.rowId !== row.rowId);
                          commit(updated, keepInput);
                        }}
                      >
                        ✕
                      </button>
                    ) : null}
                  </div>

                  {row.kind === "boolean" ? (
                    <select
                      className={styles.settingsSelect}
                      aria-label={`Value ${idx + 1} value`}
                      value={row.rawValue === "true" ? "true" : "false"}
                      disabled={!editable}
                      onChange={(event) => {
                        const updated = rows.map((r) =>
                          r.rowId === row.rowId ? { ...r, rawValue: event.target.value } : r,
                        );
                        commit(updated, keepInput);
                      }}
                    >
                      <option value="true">true</option>
                      <option value="false">false</option>
                    </select>
                  ) : (
                    <div className={styles.settingsValueInputWrap}>
                      <ExpressionInput
                        className={styles.settingsInput}
                        placeholder={row.kind === "number" ? "0" : "Value"}
                        aria-label={`Value ${idx + 1} value`}
                        aria-invalid={Boolean(err?.value || exprErr) || undefined}
                        aria-describedby={showExprHint ? exprHintId : undefined}
                        value={row.rawValue}
                        disabled={!editable}
                        sources={suggestionSources}
                        onChange={(nextRaw) => {
                          const updated = rows.map((r) =>
                            r.rowId === row.rowId ? { ...r, rawValue: nextRaw } : r,
                          );
                          commit(updated, keepInput);
                        }}
                      />
                      {containsExpression(row.rawValue) ? <ExpressionBadge /> : null}
                    </div>
                  )}

                  {err?.key ? (
                    <p className={styles.settingsFieldError} role="alert">
                      {err.key}
                    </p>
                  ) : null}
                  {err?.value ? (
                    <p className={styles.settingsFieldError} role="alert">
                      {err.value}
                    </p>
                  ) : null}
                  {showExprHint && exprErr ? (
                    <ExpressionErrorHint id={exprHintId} text={row.rawValue} error={exprErr} />
                  ) : null}
                  {!showExprHint && !err?.value ? (
                    <ExpressionPreview
                      state={previews.get(String(row.rowId))}
                      fieldPath={row.key.trim() ? `values.${row.key.trim()}` : undefined}
                    />
                  ) : null}
                </div>
              );
            })}
          </div>
        )}
      </div>

      <label htmlFor={keepInputId} className={styles.settingsCheckboxLabel}>
        <input
          id={keepInputId}
          type="checkbox"
          checked={keepInput}
          disabled={!editable}
          onChange={(event) => {
            const nextKeep = event.target.checked;
            setKeepInput(nextKeep);
            commit(rows, nextKeep);
          }}
        />
        <span>Keep the incoming data</span>
      </label>
    </div>
  );
}

function initialIfValueKind(operator: IfOperator, value: unknown): ValueKind {
  if (operator === "greaterThan" || operator === "lessThan") {
    return "number";
  }
  return inferValueKind(value);
}

function IfSettingsFields({
  node,
  editable,
  workspaceSlug,
  workflowId,
  graph,
  sampleRunId,
  hasSampleRunForNode,
  onUpdateParameters,
  onLocalErrorChange,
  validateExpressions,
  previewExpressions,
  suggestionSources,
}: {
  node: WorkflowNode;
  editable: boolean;
  workspaceSlug?: string;
  workflowId?: string;
  graph?: WorkflowGraph;
  sampleRunId?: string | null;
  hasSampleRunForNode?: boolean;
  onUpdateParameters: (nodeId: string, parameters: Record<string, unknown>) => void;
  onLocalErrorChange: (firstError: string | null) => void;
  validateExpressions?: ValidateExpressionsFn;
  previewExpressions?: PreviewExpressionsFn;
  suggestionSources: SuggestionSources;
}) {
  const pathId = useId();
  const operatorId = useId();
  const valueTypeId = useId();
  const valueId = useId();
  const valueExprHintId = useId();

  const [path, setPath] = useState<string>(() =>
    typeof node.parameters.path === "string" ? node.parameters.path : "",
  );
  const [operator, setOperator] = useState<IfOperator>(() => {
    const raw = node.parameters.operator;
    return IF_OPERATORS.some((op) => op.value === raw) ? (raw as IfOperator) : "equals";
  });
  const [valueKind, setValueKind] = useState<ValueKind>(() =>
    initialIfValueKind(operator, node.parameters.value),
  );
  const [rawValue, setRawValue] = useState<string>(() =>
    formatValueForInput(node.parameters.value, initialIfValueKind(operator, node.parameters.value)),
  );
  const lastValidValueRef = useRef<unknown>(node.parameters.value);

  const commit = (
    nextPath: string,
    nextOp: IfOperator,
    nextKind: ValueKind,
    nextRawValue: string,
  ) => {
    if (!ifOperatorNeedsValue(nextOp)) {
      onUpdateParameters(node.id, { path: nextPath, operator: nextOp });
      return;
    }
    const parsed = parseTypedValue(nextRawValue, nextKind);
    if (parsed.ok) {
      lastValidValueRef.current = parsed.value;
      onUpdateParameters(node.id, {
        path: nextPath,
        operator: nextOp,
        value: parsed.value,
      });
      return;
    }
    const nextParams: Record<string, unknown> = {
      path: nextPath,
      operator: nextOp,
    };
    if (lastValidValueRef.current !== undefined) {
      nextParams.value = lastValidValueRef.current;
    }
    onUpdateParameters(node.id, nextParams);
  };

  const paramErrors = validateStepSettings("if", node.parameters);
  const needsValue = ifOperatorNeedsValue(operator);
  const typedCheck = needsValue ? parseTypedValue(rawValue, valueKind) : { ok: true as const };
  const localError = !typedCheck.ok ? typedCheck.error : null;
  const valueError = localError ?? paramErrors.value;
  const exprError = useExpressionCheck(rawValue, {
    enabled: needsValue && valueKind !== "boolean",
    validate: validateExpressions,
    workspaceSlug,
    workflowId,
    graph,
    nodeId: node.id,
  });
  const showExprHint = Boolean(exprError && !valueError);
  const combinedLocalError = localError ?? exprError?.message ?? null;

  const ifPreviewEntries = useMemo(
    () =>
      needsValue && valueKind !== "boolean"
        ? [{ id: "value", text: rawValue, blocked: Boolean(valueError || exprError) }]
        : [],
    [exprError, needsValue, rawValue, valueError, valueKind],
  );
  const ifPreviews = useExpressionPreview(ifPreviewEntries, {
    workspaceSlug,
    workflowId,
    runId: sampleRunId,
    nodeId: node.id,
    hasSampleRunForNode,
    preview: previewExpressions,
  });

  useEffect(() => {
    onLocalErrorChange(combinedLocalError);
  }, [combinedLocalError, onLocalErrorChange]);

  return (
    <div className={styles.settingsFields}>
      <div className={styles.settingsFieldGroup}>
        <label htmlFor={pathId} className={styles.settingsLabel}>
          Field
        </label>
        <input
          id={pathId}
          type="text"
          className={styles.settingsInput}
          placeholder="e.g. lead.score"
          value={path}
          disabled={!editable}
          onChange={(event) => {
            const nextPath = event.target.value;
            setPath(nextPath);
            commit(nextPath, operator, valueKind, rawValue);
          }}
        />
        {paramErrors.path ? (
          <p className={styles.settingsFieldError} role="alert">
            {paramErrors.path}
          </p>
        ) : null}
      </div>

      <div className={styles.settingsFieldGroup}>
        <label htmlFor={operatorId} className={styles.settingsLabel}>
          Condition
        </label>
        <select
          id={operatorId}
          className={styles.settingsSelect}
          value={operator}
          disabled={!editable}
          onChange={(event) => {
            const nextOp = event.target.value as IfOperator;
            let nextKind = valueKind;
            if ((nextOp === "greaterThan" || nextOp === "lessThan") && valueKind !== "number") {
              nextKind = "number";
              setValueKind("number");
            }
            setOperator(nextOp);
            commit(path, nextOp, nextKind, rawValue);
          }}
        >
          {IF_OPERATORS.map((op) => (
            <option key={op.value} value={op.value}>
              {op.label}
            </option>
          ))}
        </select>
      </div>

      {needsValue ? (
        <div className={styles.settingsFieldGroup}>
          <label htmlFor={valueTypeId} className={styles.settingsLabel}>
            Value type
          </label>
          <select
            id={valueTypeId}
            className={styles.settingsSelect}
            value={valueKind}
            disabled={!editable}
            onChange={(event) => {
              const nextKind = event.target.value as ValueKind;
              const nextRaw =
                nextKind === "boolean" ? (rawValue === "true" ? "true" : "false") : rawValue;
              setValueKind(nextKind);
              setRawValue(nextRaw);
              commit(path, operator, nextKind, nextRaw);
            }}
          >
            <option value="text">Text</option>
            <option value="number">Number</option>
            <option value="boolean">True/false</option>
          </select>

          <div className={styles.settingsLabelRow}>
            <label htmlFor={valueId} className={styles.settingsLabel}>
              Value
            </label>
            {valueKind !== "boolean" && containsExpression(rawValue) ? <ExpressionBadge /> : null}
          </div>
          {valueKind === "boolean" ? (
            <select
              id={valueId}
              className={styles.settingsSelect}
              value={rawValue === "true" ? "true" : "false"}
              disabled={!editable}
              onChange={(event) => {
                const nextRaw = event.target.value;
                setRawValue(nextRaw);
                commit(path, operator, valueKind, nextRaw);
              }}
            >
              <option value="true">true</option>
              <option value="false">false</option>
            </select>
          ) : (
            <ExpressionInput
              id={valueId}
              className={styles.settingsInput}
              placeholder={valueKind === "number" ? "0" : "Value"}
              aria-invalid={Boolean(valueError || exprError) || undefined}
              aria-describedby={showExprHint ? valueExprHintId : undefined}
              value={rawValue}
              disabled={!editable}
              sources={suggestionSources}
              onChange={(nextRaw) => {
                setRawValue(nextRaw);
                commit(path, operator, valueKind, nextRaw);
              }}
            />
          )}
          {valueError ? (
            <p className={styles.settingsFieldError} role="alert">
              {valueError}
            </p>
          ) : null}
          {showExprHint && exprError ? (
            <ExpressionErrorHint id={valueExprHintId} text={rawValue} error={exprError} />
          ) : null}
          {!showExprHint && !valueError ? (
            <ExpressionPreview state={ifPreviews.get("value")} fieldPath="value" />
          ) : null}
        </div>
      ) : null}

      <p className={styles.settingsHint}>True goes to the top output, False to the bottom.</p>
    </div>
  );
}

function validateKeyValueRows(
  rows: readonly KeyValueRow[],
  emptyMessage: string,
  duplicateMessage: string,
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
    if (hasUnclosedExpression(row.value)) {
      return UNCLOSED_EXPRESSION_ERROR;
    }
  }
  return null;
}

function HttpSettingsFields({
  node,
  editable,
  workspaceSlug,
  workflowId,
  graph,
  sampleRunId,
  hasSampleRunForNode,
  onUpdateParameters,
  onLocalErrorChange,
  validateExpressions,
  previewExpressions,
  suggestionSources,
}: {
  node: WorkflowNode;
  editable: boolean;
  workspaceSlug?: string;
  workflowId?: string;
  graph?: WorkflowGraph;
  sampleRunId?: string | null;
  hasSampleRunForNode?: boolean;
  onUpdateParameters: (nodeId: string, parameters: Record<string, unknown>) => void;
  onLocalErrorChange: (firstError: string | null) => void;
  validateExpressions?: ValidateExpressionsFn;
  previewExpressions?: PreviewExpressionsFn;
  suggestionSources: SuggestionSources;
}) {
  const methodId = useId();
  const urlId = useId();
  const bodyId = useId();
  const timeoutId = useId();
  const redirectsId = useId();
  const baseHintId = useId();

  const [method, setMethod] = useState<HttpMethod>(() => {
    const raw =
      typeof node.parameters.method === "string" ? node.parameters.method.toUpperCase() : "GET";
    return HTTP_METHODS.includes(raw as HttpMethod) ? (raw as HttpMethod) : "GET";
  });
  const [url, setUrl] = useState<string>(() =>
    typeof node.parameters.url === "string" ? node.parameters.url : "",
  );
  const [headers, setHeaders] = useState<KeyValueRow[]>(() =>
    initialKeyValueRows(node.parameters.headers),
  );
  const [queryRows, setQueryRows] = useState<KeyValueRow[]>(() =>
    initialKeyValueRows(node.parameters.query),
  );
  const [nextRowId, setNextRowId] = useState<number>(() => headers.length + queryRows.length + 1);
  const [bodyText, setBodyText] = useState<string>(() => initialHttpBody(node.parameters));
  const [bodyError, setBodyError] = useState<string | null>(null);
  const [timeoutText, setTimeoutText] = useState<string>(() =>
    timeoutMsToSeconds(node.parameters.timeoutMs),
  );
  const [timeoutError, setTimeoutError] = useState<string | null>(null);
  const [followRedirects, setFollowRedirects] = useState<boolean>(() =>
    typeof node.parameters.followRedirects === "boolean" ? node.parameters.followRedirects : true,
  );

  const lastValidBodyRef = useRef<unknown>(
    "body" in node.parameters ? node.parameters.body : undefined,
  );
  const lastValidTimeoutMsRef = useRef<number | undefined>(
    typeof node.parameters.timeoutMs === "number" &&
      Number.isInteger(node.parameters.timeoutMs) &&
      node.parameters.timeoutMs >= 1 &&
      node.parameters.timeoutMs <= 30_000
      ? node.parameters.timeoutMs
      : undefined,
  );

  const headerRowError = useMemo(
    () => validateKeyValueRows(headers, "Every header needs a name", "Duplicate header name"),
    [headers],
  );
  const queryRowError = useMemo(
    () =>
      validateKeyValueRows(
        queryRows,
        "Every query parameter needs a name",
        "Duplicate query parameter name",
      ),
    [queryRows],
  );

  const supportsBody = httpMethodSupportsBody(method);

  const httpExpressionEntries = useMemo(() => {
    const entries: Array<{ id: string; text: string }> = [{ id: "url", text: url }];
    for (const row of headers) {
      entries.push({ id: `h:${row.rowId}`, text: row.value });
    }
    for (const row of queryRows) {
      entries.push({ id: `q:${row.rowId}`, text: row.value });
    }
    if (supportsBody) {
      entries.push({ id: "body", text: bodyText });
    }
    return entries;
  }, [bodyText, headers, queryRows, supportsBody, url]);

  const httpExpressionErrors = useExpressionChecks(httpExpressionEntries, {
    validate: validateExpressions,
    workspaceSlug,
    workflowId,
    graph,
    nodeId: node.id,
  });

  const firstExprError = useMemo(() => {
    for (const err of httpExpressionErrors.values()) {
      return err.message;
    }
    return null;
  }, [httpExpressionErrors]);

  const firstLocalError =
    headerRowError ?? queryRowError ?? bodyError ?? timeoutError ?? firstExprError;

  useEffect(() => {
    onLocalErrorChange(firstLocalError);
  }, [firstLocalError, onLocalErrorChange]);

  const commit = (next: {
    method: HttpMethod;
    url: string;
    headers: KeyValueRow[];
    queryRows: KeyValueRow[];
    bodyText: string;
    timeoutText: string;
    followRedirects: boolean;
  }) => {
    const params: Record<string, unknown> = {
      method: next.method,
      url: next.url,
      followRedirects: next.followRedirects,
    };

    const headerMap: Record<string, string> = {};
    const seenHeaders = new Set<string>();
    for (const row of next.headers) {
      const trimmedKey = row.key.trim();
      if (trimmedKey.length === 0 || seenHeaders.has(trimmedKey)) {
        continue;
      }
      seenHeaders.add(trimmedKey);
      headerMap[trimmedKey] = row.value;
    }
    if (Object.keys(headerMap).length > 0) {
      params.headers = headerMap;
    }

    const queryMap: Record<string, string> = {};
    const seenQuery = new Set<string>();
    for (const row of next.queryRows) {
      const trimmedKey = row.key.trim();
      if (trimmedKey.length === 0 || seenQuery.has(trimmedKey)) {
        continue;
      }
      seenQuery.add(trimmedKey);
      queryMap[trimmedKey] = row.value;
    }
    if (Object.keys(queryMap).length > 0) {
      params.query = queryMap;
    }

    if (httpMethodSupportsBody(next.method)) {
      const trimmedBody = next.bodyText.trim();
      if (trimmedBody.length > 0) {
        if (hasUnclosedExpression(next.bodyText)) {
          setBodyError(UNCLOSED_EXPRESSION_ERROR);
          if (lastValidBodyRef.current !== undefined) {
            params.body = lastValidBodyRef.current;
          }
        } else {
          try {
            const parsedBody = JSON.parse(trimmedBody);
            lastValidBodyRef.current = parsedBody;
            params.body = parsedBody;
            setBodyError(null);
          } catch {
            setBodyError("Enter valid JSON");
            if (lastValidBodyRef.current !== undefined) {
              params.body = lastValidBodyRef.current;
            }
          }
        }
      } else {
        lastValidBodyRef.current = undefined;
        setBodyError(null);
      }
    } else {
      setBodyError(null);
    }

    const parsedTimeout = parseTimeoutSeconds(next.timeoutText);
    if (parsedTimeout.ok) {
      lastValidTimeoutMsRef.current = parsedTimeout.timeoutMs;
      params.timeoutMs = parsedTimeout.timeoutMs;
      setTimeoutError(null);
    } else {
      setTimeoutError(parsedTimeout.error);
      if (lastValidTimeoutMsRef.current !== undefined) {
        params.timeoutMs = lastValidTimeoutMsRef.current;
      }
    }

    onUpdateParameters(node.id, params);
  };

  const paramErrors = validateStepSettings("httpRequest", node.parameters);
  const urlExprError = httpExpressionErrors.get("url") ?? null;
  const showUrlExprHint = Boolean(urlExprError && !paramErrors.url);
  const urlExprHintId = `${baseHintId}-url`;
  const bodyExprError = supportsBody ? (httpExpressionErrors.get("body") ?? null) : null;
  const showBodyExprHint = Boolean(bodyExprError && !bodyError);
  const bodyExprHintId = `${baseHintId}-body`;

  const httpPreviewEntries = useMemo(
    () =>
      httpExpressionEntries.map((entry) => ({
        id: entry.id,
        text: entry.text,
        blocked:
          httpExpressionErrors.has(entry.id) ||
          (entry.id === "url" && Boolean(paramErrors.url)) ||
          (entry.id === "body" && Boolean(bodyError)),
      })),
    [bodyError, httpExpressionEntries, httpExpressionErrors, paramErrors.url],
  );
  const httpPreviews = useExpressionPreview(httpPreviewEntries, {
    workspaceSlug,
    workflowId,
    runId: sampleRunId,
    nodeId: node.id,
    hasSampleRunForNode,
    preview: previewExpressions,
  });

  return (
    <div className={styles.settingsFields}>
      <div className={styles.settingsFieldGroup}>
        <label htmlFor={methodId} className={styles.settingsLabel}>
          Method
        </label>
        <select
          id={methodId}
          className={styles.settingsSelect}
          value={method}
          disabled={!editable}
          onChange={(event) => {
            const nextMethod = event.target.value as HttpMethod;
            setMethod(nextMethod);
            commit({
              method: nextMethod,
              url,
              headers,
              queryRows,
              bodyText,
              timeoutText,
              followRedirects,
            });
          }}
        >
          {HTTP_METHODS.map((m) => (
            <option key={m} value={m}>
              {m}
            </option>
          ))}
        </select>
      </div>

      <div className={styles.settingsFieldGroup}>
        <div className={styles.settingsLabelRow}>
          <label htmlFor={urlId} className={styles.settingsLabel}>
            URL
          </label>
          {containsExpression(url) ? <ExpressionBadge /> : null}
        </div>
        <ExpressionInput
          id={urlId}
          className={styles.settingsInput}
          placeholder="https://api.example.com/items"
          aria-invalid={Boolean(paramErrors.url || urlExprError) || undefined}
          aria-describedby={showUrlExprHint ? urlExprHintId : undefined}
          value={url}
          disabled={!editable}
          sources={suggestionSources}
          onChange={(nextUrl) => {
            setUrl(nextUrl);
            commit({
              method,
              url: nextUrl,
              headers,
              queryRows,
              bodyText,
              timeoutText,
              followRedirects,
            });
          }}
        />
        {paramErrors.url ? (
          <p className={styles.settingsFieldError} role="alert">
            {paramErrors.url}
          </p>
        ) : null}
        {showUrlExprHint && urlExprError ? (
          <ExpressionErrorHint id={urlExprHintId} text={url} error={urlExprError} />
        ) : null}
        {!showUrlExprHint && !paramErrors.url ? (
          <ExpressionPreview state={httpPreviews.get("url")} fieldPath="url" />
        ) : null}
      </div>

      <div className={styles.settingsFieldGroup}>
        <div className={styles.settingsSubHeader}>
          <span className={styles.settingsLabelRow}>
            <span className={styles.settingsLabel}>Headers</span>
            {headers.some((row) => containsExpression(row.value)) ? <ExpressionBadge /> : null}
          </span>
          {editable ? (
            <button
              type="button"
              className={styles.settingsAddRowButton}
              onClick={() => {
                const updated = [...headers, { rowId: nextRowId, key: "", value: "" }];
                setNextRowId((n) => n + 1);
                setHeaders(updated);
                commit({
                  method,
                  url,
                  headers: updated,
                  queryRows,
                  bodyText,
                  timeoutText,
                  followRedirects,
                });
              }}
            >
              + Add header
            </button>
          ) : null}
        </div>
        {headers.map((row, idx) => {
          const hExprErr = httpExpressionErrors.get(`h:${row.rowId}`) ?? null;
          const hHintId = `${baseHintId}-h-${row.rowId}`;
          return (
            <div key={row.rowId} className={styles.settingsFieldGroup}>
              <div className={styles.settingsKvRow}>
                <input
                  type="text"
                  className={styles.settingsInput}
                  placeholder="Name"
                  aria-label={`Header ${idx + 1} name`}
                  value={row.key}
                  disabled={!editable}
                  onChange={(event) => {
                    const updated = headers.map((r) =>
                      r.rowId === row.rowId ? { ...r, key: event.target.value } : r,
                    );
                    setHeaders(updated);
                    commit({
                      method,
                      url,
                      headers: updated,
                      queryRows,
                      bodyText,
                      timeoutText,
                      followRedirects,
                    });
                  }}
                />
                <ExpressionInput
                  className={styles.settingsInput}
                  placeholder="Value"
                  aria-label={`Header ${idx + 1} value`}
                  aria-invalid={Boolean(hExprErr) || undefined}
                  aria-describedby={hExprErr ? hHintId : undefined}
                  value={row.value}
                  disabled={!editable}
                  sources={suggestionSources}
                  onChange={(nextVal) => {
                    const updated = headers.map((r) =>
                      r.rowId === row.rowId ? { ...r, value: nextVal } : r,
                    );
                    setHeaders(updated);
                    commit({
                      method,
                      url,
                      headers: updated,
                      queryRows,
                      bodyText,
                      timeoutText,
                      followRedirects,
                    });
                  }}
                />
                {editable ? (
                  <button
                    type="button"
                    className={styles.settingsRemoveButton}
                    aria-label={`Remove header ${idx + 1}`}
                    title="Remove"
                    onClick={() => {
                      const updated = headers.filter((r) => r.rowId !== row.rowId);
                      setHeaders(updated);
                      commit({
                        method,
                        url,
                        headers: updated,
                        queryRows,
                        bodyText,
                        timeoutText,
                        followRedirects,
                      });
                    }}
                  >
                    ✕
                  </button>
                ) : null}
              </div>
              {hExprErr ? (
                <ExpressionErrorHint id={hHintId} text={row.value} error={hExprErr} />
              ) : (
                <ExpressionPreview
                  state={httpPreviews.get(`h:${row.rowId}`)}
                  fieldPath={row.key.trim() ? `headers.${row.key.trim()}` : undefined}
                />
              )}
            </div>
          );
        })}
        {(headerRowError ?? paramErrors.headers) ? (
          <p className={styles.settingsFieldError} role="alert">
            {headerRowError ?? paramErrors.headers}
          </p>
        ) : null}
      </div>

      <div className={styles.settingsFieldGroup}>
        <div className={styles.settingsSubHeader}>
          <span className={styles.settingsLabelRow}>
            <span className={styles.settingsLabel}>Query parameters</span>
            {queryRows.some((row) => containsExpression(row.value)) ? <ExpressionBadge /> : null}
          </span>
          {editable ? (
            <button
              type="button"
              className={styles.settingsAddRowButton}
              onClick={() => {
                const updated = [...queryRows, { rowId: nextRowId, key: "", value: "" }];
                setNextRowId((n) => n + 1);
                setQueryRows(updated);
                commit({
                  method,
                  url,
                  headers,
                  queryRows: updated,
                  bodyText,
                  timeoutText,
                  followRedirects,
                });
              }}
            >
              + Add query
            </button>
          ) : null}
        </div>
        {queryRows.map((row, idx) => {
          const qExprErr = httpExpressionErrors.get(`q:${row.rowId}`) ?? null;
          const qHintId = `${baseHintId}-q-${row.rowId}`;
          return (
            <div key={row.rowId} className={styles.settingsFieldGroup}>
              <div className={styles.settingsKvRow}>
                <input
                  type="text"
                  className={styles.settingsInput}
                  placeholder="Name"
                  aria-label={`Query ${idx + 1} name`}
                  value={row.key}
                  disabled={!editable}
                  onChange={(event) => {
                    const updated = queryRows.map((r) =>
                      r.rowId === row.rowId ? { ...r, key: event.target.value } : r,
                    );
                    setQueryRows(updated);
                    commit({
                      method,
                      url,
                      headers,
                      queryRows: updated,
                      bodyText,
                      timeoutText,
                      followRedirects,
                    });
                  }}
                />
                <ExpressionInput
                  className={styles.settingsInput}
                  placeholder="Value"
                  aria-label={`Query ${idx + 1} value`}
                  aria-invalid={Boolean(qExprErr) || undefined}
                  aria-describedby={qExprErr ? qHintId : undefined}
                  value={row.value}
                  disabled={!editable}
                  sources={suggestionSources}
                  onChange={(nextVal) => {
                    const updated = queryRows.map((r) =>
                      r.rowId === row.rowId ? { ...r, value: nextVal } : r,
                    );
                    setQueryRows(updated);
                    commit({
                      method,
                      url,
                      headers,
                      queryRows: updated,
                      bodyText,
                      timeoutText,
                      followRedirects,
                    });
                  }}
                />
                {editable ? (
                  <button
                    type="button"
                    className={styles.settingsRemoveButton}
                    aria-label={`Remove query ${idx + 1}`}
                    title="Remove"
                    onClick={() => {
                      const updated = queryRows.filter((r) => r.rowId !== row.rowId);
                      setQueryRows(updated);
                      commit({
                        method,
                        url,
                        headers,
                        queryRows: updated,
                        bodyText,
                        timeoutText,
                        followRedirects,
                      });
                    }}
                  >
                    ✕
                  </button>
                ) : null}
              </div>
              {qExprErr ? (
                <ExpressionErrorHint id={qHintId} text={row.value} error={qExprErr} />
              ) : (
                <ExpressionPreview
                  state={httpPreviews.get(`q:${row.rowId}`)}
                  fieldPath={row.key.trim() ? `query.${row.key.trim()}` : undefined}
                />
              )}
            </div>
          );
        })}
        {(queryRowError ?? paramErrors.query) ? (
          <p className={styles.settingsFieldError} role="alert">
            {queryRowError ?? paramErrors.query}
          </p>
        ) : null}
      </div>

      {supportsBody ? (
        <div className={styles.settingsFieldGroup}>
          <div className={styles.settingsLabelRow}>
            <label htmlFor={bodyId} className={styles.settingsLabel}>
              Body (JSON)
            </label>
            {containsExpression(bodyText) ? <ExpressionBadge /> : null}
          </div>
          <ExpressionInput
            id={bodyId}
            className={styles.settingsTextarea}
            multiline={true}
            rows={4}
            spellCheck={false}
            placeholder='{"key": "value"}'
            aria-invalid={Boolean(bodyError || bodyExprError) || undefined}
            aria-describedby={showBodyExprHint ? bodyExprHintId : undefined}
            value={bodyText}
            disabled={!editable}
            sources={suggestionSources}
            onChange={(nextBody) => {
              setBodyText(nextBody);
              commit({
                method,
                url,
                headers,
                queryRows,
                bodyText: nextBody,
                timeoutText,
                followRedirects,
              });
            }}
          />
          {bodyError ? (
            <p className={styles.settingsFieldError} role="alert">
              {bodyError}
            </p>
          ) : null}
          {showBodyExprHint && bodyExprError ? (
            <ExpressionErrorHint id={bodyExprHintId} text={bodyText} error={bodyExprError} />
          ) : null}
          {!showBodyExprHint && !bodyError ? (
            <ExpressionPreview state={httpPreviews.get("body")} fieldPath="body" />
          ) : null}
        </div>
      ) : null}

      <div className={styles.settingsFieldGroup}>
        <label htmlFor={timeoutId} className={styles.settingsLabel}>
          Timeout (seconds)
        </label>
        <input
          id={timeoutId}
          type="number"
          min={1}
          max={30}
          step={1}
          className={styles.settingsInput}
          value={timeoutText}
          disabled={!editable}
          onChange={(event) => {
            const nextTimeout = event.target.value;
            setTimeoutText(nextTimeout);
            commit({
              method,
              url,
              headers,
              queryRows,
              bodyText,
              timeoutText: nextTimeout,
              followRedirects,
            });
          }}
        />
        {(timeoutError ?? paramErrors.timeoutMs) ? (
          <p className={styles.settingsFieldError} role="alert">
            {timeoutError ?? paramErrors.timeoutMs}
          </p>
        ) : null}
      </div>

      <label htmlFor={redirectsId} className={styles.settingsCheckboxLabel}>
        <input
          id={redirectsId}
          type="checkbox"
          checked={followRedirects}
          disabled={!editable}
          onChange={(event) => {
            const nextFollow = event.target.checked;
            setFollowRedirects(nextFollow);
            commit({
              method,
              url,
              headers,
              queryRows,
              bodyText,
              timeoutText,
              followRedirects: nextFollow,
            });
          }}
        />
        <span>Follow redirects</span>
      </label>
    </div>
  );
}

function mapWebhookErrorMessage(kind: string): string {
  switch (kind) {
    case "forbidden":
      return "You don't have permission to manage web addresses.";
    case "invalid":
      return "Save your changes first, then try again.";
    case "not_found":
      return "This workflow could not be found.";
    default:
      return "Flowloom is unavailable. Try again in a moment.";
  }
}

function WebhookSettingsFields({
  node,
  editable,
  workspaceSlug,
  workflowId,
  onFlushAutosave,
  onUnauthorized,
  loadWebhooks = listWebhooksAction,
  createWebhook = createWebhookAction,
}: {
  node: WorkflowNode;
  editable: boolean;
  workspaceSlug?: string;
  workflowId?: string;
  onFlushAutosave?: () => Promise<boolean>;
  onUnauthorized?: () => void;
  loadWebhooks?: (workspaceSlug: string, workflowId: string) => Promise<ListWebhooksActionResult>;
  createWebhook?: (
    workspaceSlug: string,
    workflowId: string,
    nodeId: string,
  ) => Promise<CreateWebhookActionResult>;
}) {
  const urlInputId = useId();
  const tickNowMs = useRelativeTimeTick();
  const [loading, setLoading] = useState<boolean>(Boolean(workspaceSlug && workflowId));
  const [existingCreatedAt, setExistingCreatedAt] = useState<string | null>(null);
  const [createdUrl, setCreatedUrl] = useState<string | null>(null);
  const [copied, setCopied] = useState<boolean>(false);
  const [confirmRotate, setConfirmRotate] = useState<boolean>(false);
  const [busy, setBusy] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const loadWebhooksRef = useRef(loadWebhooks);
  const onUnauthorizedRef = useRef(onUnauthorized);
  useEffect(() => {
    loadWebhooksRef.current = loadWebhooks;
    onUnauthorizedRef.current = onUnauthorized;
  }, [loadWebhooks, onUnauthorized]);

  useEffect(() => {
    if (!workspaceSlug || !workflowId) {
      return;
    }
    let cancelled = false;
    void loadWebhooksRef
      .current(workspaceSlug, workflowId)
      .then((res) => {
        if (cancelled) {
          return;
        }
        setLoading(false);
        if (!res.ok) {
          if (res.kind === "unauthorized") {
            onUnauthorizedRef.current?.();
            return;
          }
          setErrorMessage(mapWebhookErrorMessage(res.kind));
          return;
        }
        const match = res.endpoints.find((ep) => ep.nodeId === node.id);
        setExistingCreatedAt(match?.createdAt ?? null);
      })
      .catch(() => {
        if (!cancelled) {
          setLoading(false);
          setErrorMessage("Flowloom is unavailable. Try again in a moment.");
        }
      });
    return () => {
      cancelled = true;
    };
  }, [node.id, workflowId, workspaceSlug]);

  const handleCreateOrRotate = async () => {
    if (!editable || !workspaceSlug || !workflowId || busy) {
      return;
    }
    setBusy(true);
    setErrorMessage(null);
    setCopied(false);
    try {
      if (onFlushAutosave) {
        const flushed = await onFlushAutosave();
        if (!flushed) {
          setErrorMessage("Save your changes first, then try again.");
          return;
        }
      }
      const res = await createWebhook(workspaceSlug, workflowId, node.id);
      if (!res.ok) {
        if (res.kind === "unauthorized") {
          onUnauthorized?.();
          return;
        }
        setErrorMessage(mapWebhookErrorMessage(res.kind));
        return;
      }
      setCreatedUrl(res.url);
      setExistingCreatedAt(new Date().toISOString());
      setConfirmRotate(false);
    } catch {
      setErrorMessage("Flowloom is unavailable. Try again in a moment.");
    } finally {
      setBusy(false);
    }
  };

  const handleCopy = async () => {
    if (!createdUrl) {
      return;
    }
    try {
      await navigator.clipboard.writeText(createdUrl);
      setCopied(true);
    } catch {
      setErrorMessage("Could not copy automatically. Select the address and copy it.");
    }
  };

  const relativeCreated = existingCreatedAt
    ? formatRunRelativeTime(existingCreatedAt, tickNowMs > 0 ? new Date(tickNowMs) : undefined)
    : null;

  return (
    <div className={styles.settingsFields}>
      {loading ? (
        <p className={styles.settingsInfoText}>Loading web address…</p>
      ) : createdUrl ? (
        <div className={styles.settingsFieldGroup}>
          <label htmlFor={urlInputId} className={styles.settingsLabel}>
            Web address
          </label>
          <div className={styles.webhookUrlRow}>
            <input
              id={urlInputId}
              type="text"
              readOnly
              className={styles.settingsInput}
              value={createdUrl}
              onFocus={(event) => event.currentTarget.select()}
            />
            <Button type="button" variant="secondary" onClick={() => void handleCopy()}>
              {copied ? "Copied" : "Copy"}
            </Button>
          </div>
          <p className={styles.webhookWarning}>Copy it now. For safety it is shown only once.</p>
        </div>
      ) : existingCreatedAt ? (
        <div className={styles.settingsFieldGroup}>
          <p className={styles.settingsInfoText}>
            Web address created {relativeCreated}. It is hidden for safety.
          </p>
          {editable ? (
            confirmRotate ? (
              <div
                className={styles.webhookConfirmBox}
                role="region"
                aria-label="Confirm replacement"
              >
                <p className={styles.webhookConfirmText}>
                  The old address will stop working. Continue?
                </p>
                <div className={styles.webhookConfirmActions}>
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => setConfirmRotate(false)}
                    disabled={busy}
                  >
                    Cancel
                  </Button>
                  <Button
                    type="button"
                    variant="danger"
                    onClick={() => void handleCreateOrRotate()}
                    loading={busy}
                  >
                    Continue
                  </Button>
                </div>
              </div>
            ) : (
              <div>
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => {
                    setErrorMessage(null);
                    setConfirmRotate(true);
                  }}
                >
                  Get a new address
                </Button>
              </div>
            )
          ) : null}
        </div>
      ) : (
        <div className={styles.settingsFieldGroup}>
          <p className={styles.settingsInfoText}>
            {editable
              ? "Other apps can start this workflow by sending data to its web address."
              : "No web address has been created yet."}
          </p>
          {editable ? (
            <div>
              <Button
                type="button"
                variant="primary"
                onClick={() => void handleCreateOrRotate()}
                loading={busy}
              >
                Create web address
              </Button>
            </div>
          ) : null}
        </div>
      )}

      {errorMessage ? (
        <p className={styles.settingsFieldError} role="alert">
          {errorMessage}
        </p>
      ) : null}

      <p className={styles.settingsHint}>
        Send a POST with a JSON object. Later steps read it as body, e.g. body.email. Query values
        are in query, and content-type / user-agent in headers.
      </p>
    </div>
  );
}

function StepSettingsForm({
  node,
  allNodes,
  editable,
  workspaceSlug,
  workflowId,
  graph,
  onClose,
  onRename,
  onUpdateParameters,
  onFormErrorChange,
  onFlushAutosave,
  onUnauthorized,
  loadWebhooks,
  createWebhook,
  validateExpressions,
  previewExpressions,
  expressionFunctions = [],
  sampleRunId = null,
  hasSampleRunForNode,
  sampleInput = null,
  sampleOutputsByName = null,
  focusRequestSeq = 0,
  onFocusRequestHandled,
}: StepSettingsPanelProps) {
  const nameId = useId();
  const nameInputRef = useRef<HTMLInputElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const lastHandledFocusSeqRef = useRef(0);
  const [nameInput, setNameInput] = useState<string>(node.name);

  useEffect(() => {
    if (focusRequestSeq <= 0 || focusRequestSeq === lastHandledFocusSeqRef.current) {
      return;
    }
    lastHandledFocusSeqRef.current = focusRequestSeq;
    if (editable && nameInputRef.current && !nameInputRef.current.disabled) {
      nameInputRef.current.focus();
    } else {
      closeButtonRef.current?.focus();
    }
    onFocusRequestHandled?.(focusRequestSeq);
  }, [editable, focusRequestSeq, onFocusRequestHandled]);
  const [nameError, setNameError] = useState<string | null>(null);
  const [childError, setChildError] = useState<string | null>(null);

  const otherStepNames = useMemo(
    () => allNodes.filter((n) => n.id !== node.id).map((n) => n.name),
    [allNodes, node.id],
  );
  const suggestionSources = useMemo<SuggestionSources>(
    () => ({
      functions: expressionFunctions,
      stepNames: otherStepNames,
      sampleInput,
      sampleOutputsByName,
    }),
    [expressionFunctions, otherStepNames, sampleInput, sampleOutputsByName],
  );

  const combinedFormError = nameError ?? childError;
  const onFormErrorChangeRef = useRef(onFormErrorChange);
  useEffect(() => {
    onFormErrorChangeRef.current = onFormErrorChange;
  }, [onFormErrorChange]);

  useEffect(() => {
    onFormErrorChangeRef.current?.(node.id, combinedFormError);
  }, [combinedFormError, node.id]);

  useEffect(() => {
    return () => {
      onFormErrorChangeRef.current?.(node.id, null);
    };
  }, [node.id]);

  const commitName = () => {
    if (!editable) {
      return;
    }
    const err = validateNodeName(nameInput, node.id, allNodes);
    if (err) {
      setNameError(err);
      return;
    }
    setNameError(null);
    onRename(node.id, nameInput);
  };

  const meta = NODE_TYPE_META[node.type];

  return (
    <>
      <div className={styles.settingsHeader}>
        <h2 className={styles.settingsTitle}>{meta.typeLabel}</h2>
        <button
          ref={closeButtonRef}
          type="button"
          className={styles.closeRunButton}
          onClick={onClose}
          aria-label="Close step settings"
          title="Close"
        >
          ✕
        </button>
      </div>

      <div className={styles.settingsFieldGroup}>
        <label htmlFor={nameId} className={styles.settingsLabel}>
          Name
        </label>
        <input
          ref={nameInputRef}
          id={nameId}
          type="text"
          className={styles.settingsInput}
          value={nameInput}
          disabled={!editable}
          onChange={(event) => {
            setNameInput(event.target.value);
            if (nameError) {
              setNameError(null);
            }
          }}
          onBlur={commitName}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              commitName();
            }
          }}
        />
        {nameError ? (
          <p className={styles.settingsFieldError} role="alert">
            {nameError}
          </p>
        ) : null}
      </div>

      <div className={styles.settingsDivider} />

      {node.type === "manualTrigger" ? (
        <p className={styles.settingsInfoText}>Runs when you press Run. No settings needed.</p>
      ) : null}

      {node.type === "webhookTrigger" ? (
        <WebhookSettingsFields
          node={node}
          editable={editable}
          workspaceSlug={workspaceSlug}
          workflowId={workflowId}
          onFlushAutosave={onFlushAutosave}
          onUnauthorized={onUnauthorized}
          loadWebhooks={loadWebhooks}
          createWebhook={createWebhook}
        />
      ) : null}

      {node.type === "set" ? (
        <SetSettingsFields
          node={node}
          editable={editable}
          workspaceSlug={workspaceSlug}
          workflowId={workflowId}
          graph={graph}
          sampleRunId={sampleRunId}
          hasSampleRunForNode={hasSampleRunForNode}
          onUpdateParameters={onUpdateParameters}
          onLocalErrorChange={setChildError}
          validateExpressions={validateExpressions}
          previewExpressions={previewExpressions}
          suggestionSources={suggestionSources}
        />
      ) : null}

      {node.type === "if" ? (
        <IfSettingsFields
          node={node}
          editable={editable}
          workspaceSlug={workspaceSlug}
          workflowId={workflowId}
          graph={graph}
          sampleRunId={sampleRunId}
          hasSampleRunForNode={hasSampleRunForNode}
          onUpdateParameters={onUpdateParameters}
          onLocalErrorChange={setChildError}
          validateExpressions={validateExpressions}
          previewExpressions={previewExpressions}
          suggestionSources={suggestionSources}
        />
      ) : null}

      {node.type === "httpRequest" ? (
        <HttpSettingsFields
          node={node}
          editable={editable}
          workspaceSlug={workspaceSlug}
          workflowId={workflowId}
          graph={graph}
          sampleRunId={sampleRunId}
          hasSampleRunForNode={hasSampleRunForNode}
          onUpdateParameters={onUpdateParameters}
          onLocalErrorChange={setChildError}
          validateExpressions={validateExpressions}
          previewExpressions={previewExpressions}
          suggestionSources={suggestionSources}
        />
      ) : null}

      {node.type === "set" || node.type === "if" || node.type === "httpRequest" ? (
        <>
          <p className={styles.settingsHint}>
            Insert data with {"{{ }}"}, e.g. {"{{ $json.body.email }}"} or{" "}
            {'{{ $node["Step name"].json.field }}'}.
          </p>
          <p className={styles.settingsHint}>Tip: type {"{{"} to see suggestions.</p>
        </>
      ) : null}
    </>
  );
}

export function StepSettingsPanel(props: StepSettingsPanelProps) {
  const { onClose } = props;

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") {
        return;
      }
      const target = event.target;
      if (
        target instanceof HTMLElement &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }
      event.preventDefault();
      onClose();
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  return (
    <aside className={styles.settingsPanel} role="complementary" aria-label="Step settings">
      <StepSettingsForm key={props.node.id} {...props} />
    </aside>
  );
}
