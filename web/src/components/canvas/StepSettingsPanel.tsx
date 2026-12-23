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
  IF_OPERATORS,
  containsExpression,
  formatValueForInput,
  ifOperatorNeedsValue,
  inferValueKind,
  parseTypedValue,
  validateNodeName,
  validateStepSettings,
  type IfOperator,
  type ValueKind,
} from "@/lib/canvas/step-settings";
import { schemaAllowsExpressions, type ParameterSchema } from "@/lib/canvas/parameter-schema";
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
import { SchemaForm } from "./SchemaForm";
import styles from "./WorkflowCanvas.module.css";

interface SetValueRow {
  rowId: number;
  key: string;
  kind: ValueKind;
  rawValue: string;
  lastValidValue?: string | number | boolean;
}

export interface StepSettingsPanelProps {
  node: WorkflowNode;
  allNodes: readonly WorkflowNode[];
  editable: boolean;
  parameterSchema?: ParameterSchema | null;
  loadingNodeTypes?: boolean;
  onRetryLoadNodeTypes?: () => void;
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
  parameterSchema = null,
  loadingNodeTypes = false,
  onRetryLoadNodeTypes,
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

      {node.type !== "set" && node.type !== "if" ? (
        parameterSchema ? (
          <SchemaForm
            schema={parameterSchema}
            nodeId={node.id}
            parameters={node.parameters}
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
        ) : (
          <div className={styles.settingsFieldGroup}>
            <p className={styles.settingsFieldError} role="alert">
              Could not load settings
            </p>
            {onRetryLoadNodeTypes ? (
              <div>
                <Button
                  type="button"
                  variant="secondary"
                  loading={loadingNodeTypes}
                  onClick={onRetryLoadNodeTypes}
                >
                  Retry
                </Button>
              </div>
            ) : null}
          </div>
        )
      ) : null}

      {node.type === "set" ||
      node.type === "if" ||
      (parameterSchema !== null && schemaAllowsExpressions(parameterSchema)) ? (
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
