"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { Button } from "@/components/Button";
import type { DataFieldPayload } from "@/lib/canvas/data-fields";
import type { DataInsertTargetHandle } from "@/lib/canvas/data-insert";
import type { SuggestionSources } from "@/lib/canvas/expression-suggest";
import {
  UNCLOSED_EXPRESSION_ERROR,
  containsUnclosedExpressionInJson,
  hasUnclosedExpression,
} from "@/lib/canvas/expression-text";
import {
  durationMsToSeconds,
  isFieldVisible,
  matchesCondition,
  parseDurationSeconds,
  validateParameters,
  type ParameterField,
  type ParameterSchema,
  type SelectSchemaField,
} from "@/lib/canvas/parameter-schema";
import {
  formatValueForInput,
  inferValueKind,
  isReadOnlyTypedValue,
  parseTypedValue,
  type ValueKind,
} from "@/lib/canvas/typed-value";
import { useExpressionChecks, type ValidateExpressionsFn } from "@/lib/canvas/use-expression-check";
import {
  useExpressionPreview,
  type PreviewExpressionsFn,
} from "@/lib/canvas/use-expression-preview";
import type { WorkflowGraph } from "@/lib/workflow-types";
import { BooleanFieldWidget } from "./schema-fields/BooleanFieldWidget";
import { DurationFieldWidget } from "./schema-fields/DurationFieldWidget";
import { JsonFieldWidget } from "./schema-fields/JsonFieldWidget";
import { KeyValueFieldWidget, type KeyValueRowState } from "./schema-fields/KeyValueFieldWidget";
import { SelectFieldWidget } from "./schema-fields/SelectFieldWidget";
import { TextFieldWidget } from "./schema-fields/TextFieldWidget";
import {
  TypedMapFieldWidget,
  type TypedMapRowError,
  type TypedMapRowState,
} from "./schema-fields/TypedMapFieldWidget";
import {
  TypedValueFieldWidget,
  type TypedValueFieldState,
} from "./schema-fields/TypedValueFieldWidget";
import styles from "./WorkflowCanvas.module.css";

export interface SchemaFormProps {
  schema: ParameterSchema;
  nodeId: string;
  stepName?: string;
  parameters: Record<string, unknown>;
  editable: boolean;
  workspaceSlug?: string;
  workflowId?: string;
  graph?: WorkflowGraph;
  sampleRunId?: string | null;
  hasSampleRunForNode?: boolean;
  onUpdateParameters: (
    nodeId: string,
    parameters: Record<string, unknown>,
    options?: { merge?: boolean },
  ) => void;
  onLocalErrorChange: (error: string | null) => void;
  validateExpressions?: ValidateExpressionsFn;
  previewExpressions?: PreviewExpressionsFn;
  suggestionSources: SuggestionSources;
  onRegisterInsertHandler?: (
    handler: ((payload: DataFieldPayload) => string | null) | null,
  ) => void;
  onDataInsertNotice?: (message: string | null) => void;
}

function initialKeyValueRows(
  raw: unknown,
  startId: number,
): { rows: KeyValueRowState[]; nextId: number } {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return { rows: [], nextId: startId };
  }
  let nextId = startId;
  const rows: KeyValueRowState[] = Object.entries(raw as Record<string, unknown>).map(
    ([key, val]) => ({
      rowId: nextId++,
      key,
      value: val === undefined || val === null ? "" : String(val),
      hasOriginal: true,
      originalValue: val,
      valueTouched: false,
    }),
  );
  return { rows, nextId };
}

function initialTypedMapRows(
  raw: unknown,
  startId: number,
  invalidNumberMessage: string,
): { rows: TypedMapRowState[]; nextId: number } {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return { rows: [], nextId: startId };
  }
  let nextId = startId;
  const rows: TypedMapRowState[] = Object.entries(raw as Record<string, unknown>).map(
    ([key, val]) => {
      if (isReadOnlyTypedValue(val)) {
        return {
          rowId: nextId++,
          key,
          kind: "text",
          rawValue: "",
          readOnlyJson: true,
          hasOriginal: true,
          originalValue: val,
          valueTouched: false,
          lastValidValue: val,
        };
      }
      const kind = inferValueKind(val);
      const formatted = formatValueForInput(val, kind);
      const parsed = parseTypedValue(formatted, kind, invalidNumberMessage);
      return {
        rowId: nextId++,
        key,
        kind,
        rawValue: formatted,
        readOnlyJson: false,
        hasOriginal: true,
        originalValue: val,
        valueTouched: false,
        lastValidValue: parsed.ok ? parsed.value : val,
      };
    },
  );
  return { rows, nextId };
}

function initialJsonText(raw: unknown): string {
  if (raw === undefined || raw === null) {
    return "";
  }
  try {
    return JSON.stringify(raw, null, 2);
  } catch {
    return "";
  }
}

function initialSelectValue(field: SelectSchemaField, raw: unknown): string {
  if (raw === undefined || raw === null) {
    if (field.required) {
      return "";
    }
    return field.defaultValue ?? "";
  }
  if (typeof raw === "string") {
    if (field.caseInsensitive) {
      const normalized = raw.trim().toUpperCase();
      const match = field.options.find((opt) => opt.value.toUpperCase() === normalized);
      if (match) {
        return match.value;
      }
      return "";
    }
    return field.options.some((opt) => opt.value === raw) ? raw : "";
  }
  return "";
}

function validateKeyValueRows(
  rows: readonly KeyValueRowState[],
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
  kvRows: Record<string, KeyValueRowState[]>;
  jsonTexts: Record<string, string>;
  jsonTouched: Record<string, boolean>;
  durationTexts: Record<string, string>;
  booleanValues: Record<string, boolean>;
  typedMapRows: Record<string, TypedMapRowState[]>;
  typedValues: Record<string, TypedValueFieldState>;
}

function buildInitialState(
  schema: ParameterSchema,
  parameters: Record<string, unknown>,
  fieldsByKey: ReadonlyMap<string, ParameterField>,
): {
  state: FormDraftState;
  nextRowId: number;
  lastValidJson: Record<string, unknown>;
  initialOriginalJson: Record<string, unknown>;
  lastValidDuration: Record<string, number | undefined>;
  lastValidTypedValue: Record<string, unknown>;
} {
  const textValues: Record<string, string> = {};
  const selectValues: Record<string, string> = {};
  const kvRows: Record<string, KeyValueRowState[]> = {};
  const jsonTexts: Record<string, string> = {};
  const jsonTouched: Record<string, boolean> = {};
  const durationTexts: Record<string, string> = {};
  const booleanValues: Record<string, boolean> = {};
  const typedMapRows: Record<string, TypedMapRowState[]> = {};
  const typedValues: Record<string, TypedValueFieldState> = {};
  const lastValidJson: Record<string, unknown> = {};
  const initialOriginalJson: Record<string, unknown> = {};
  const lastValidDuration: Record<string, number | undefined> = {};
  const lastValidTypedValue: Record<string, unknown> = {};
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
        jsonTouched[field.key] = false;
        if (field.key in parameters) {
          lastValidJson[field.key] = raw;
          initialOriginalJson[field.key] = raw;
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
      case "typedMap": {
        const init = initialTypedMapRows(raw, nextRowId, field.invalidNumberMessage);
        typedMapRows[field.key] = init.rows;
        nextRowId = init.nextId;
        break;
      }
      case "typedValue": {
        const mustBeNumber =
          field.numberWhen !== null && matchesCondition(field.numberWhen, parameters, fieldsByKey);
        const readOnlyJson = !mustBeNumber && isReadOnlyTypedValue(raw);
        const kind: ValueKind = mustBeNumber ? "number" : inferValueKind(raw);
        const rawValue = readOnlyJson ? "" : formatValueForInput(raw, kind);
        typedValues[field.key] = {
          kind,
          rawValue,
          readOnlyJson,
          hasOriginal: field.key in parameters,
          originalValue: raw,
          valueTouched: false,
        };
        if (field.key in parameters) {
          lastValidTypedValue[field.key] = raw;
        }
        break;
      }
    }
  }

  return {
    state: {
      textValues,
      selectValues,
      kvRows,
      jsonTexts,
      jsonTouched,
      durationTexts,
      booleanValues,
      typedMapRows,
      typedValues,
    },
    nextRowId,
    lastValidJson,
    initialOriginalJson,
    lastValidDuration,
    lastValidTypedValue,
  };
}

export function SchemaForm({
  schema,
  nodeId,
  stepName,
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
  onRegisterInsertHandler,
  onDataInsertNotice,
}: SchemaFormProps) {
  const baseId = useId();
  const dataTargetsRef = useRef<Map<string, DataInsertTargetHandle>>(new Map());
  const lastFocusedTargetIdRef = useRef<string | null>(null);

  const handleRegisterDataTarget = useCallback(
    (targetId: string, handle: DataInsertTargetHandle | null) => {
      if (handle) {
        dataTargetsRef.current.set(targetId, handle);
      } else {
        dataTargetsRef.current.delete(targetId);
      }
    },
    [],
  );

  const handleFocusDataTarget = useCallback((targetId: string) => {
    lastFocusedTargetIdRef.current = targetId;
  }, []);

  useEffect(() => {
    if (!onRegisterInsertHandler) {
      return;
    }
    const insertHandler = (payload: DataFieldPayload): string | null => {
      const targetId = lastFocusedTargetIdRef.current;
      const target = targetId ? dataTargetsRef.current.get(targetId) : undefined;
      if (!target) {
        return "Click a setting first, then choose a field";
      }
      const res = target.insert(payload);
      return res.ok ? null : res.reason;
    };
    onRegisterInsertHandler(insertHandler);
    return () => {
      onRegisterInsertHandler(null);
    };
  }, [onRegisterInsertHandler]);
  const fieldsByKey = useMemo(() => {
    const map = new Map<string, ParameterField>();
    for (const field of schema.fields) {
      map.set(field.key, field);
    }
    return map;
  }, [schema.fields]);

  const initial = useMemo(
    () => buildInitialState(schema, parameters, fieldsByKey),
    [fieldsByKey, parameters, schema],
  );

  const [formState, setFormState] = useState<FormDraftState>(() => initial.state);
  const [nextRowId, setNextRowId] = useState<number>(() => initial.nextRowId);
  const [jsonErrors, setJsonErrors] = useState<Record<string, string | null>>({});
  const [durationErrors, setDurationErrors] = useState<Record<string, string | null>>({});

  const lastValidJsonRef = useRef<Record<string, unknown>>(initial.lastValidJson);
  const initialOriginalJsonRef = useRef<Record<string, unknown>>(initial.initialOriginalJson);
  const lastValidDurationRef = useRef<Record<string, number | undefined>>(
    initial.lastValidDuration,
  );
  const lastValidTypedValueRef = useRef<Record<string, unknown>>(initial.lastValidTypedValue);

  const effectiveVisibilityParams = useMemo(() => {
    const merged: Record<string, unknown> = { ...parameters };
    for (const [k, v] of Object.entries(formState.selectValues)) {
      if (v !== "") {
        merged[k] = v;
      }
    }
    for (const [k, v] of Object.entries(formState.textValues)) {
      if (k in parameters || v !== "") {
        merged[k] = v;
      }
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

  const typedMapRowErrors = useMemo(() => {
    const mapByField = new Map<string, Map<number, TypedMapRowError>>();
    for (const field of schema.fields) {
      if (field.kind !== "typedMap") {
        continue;
      }
      const rows = formState.typedMapRows[field.key] ?? [];
      const rowMap = new Map<number, TypedMapRowError>();
      const seen = new Set<string>();
      for (const row of rows) {
        const entry: TypedMapRowError = {};
        const trimmedKey = row.key.trim();
        if (trimmedKey.length === 0) {
          entry.key = field.rowEmptyKeyMessage;
        } else if (seen.has(trimmedKey)) {
          entry.key = field.rowDuplicateKeyMessage;
        } else {
          seen.add(trimmedKey);
        }
        if (!row.readOnlyJson) {
          const parsed = parseTypedValue(row.rawValue, row.kind, field.invalidNumberMessage);
          if (!parsed.ok) {
            entry.value = parsed.error;
          }
        }
        if (entry.key || entry.value) {
          rowMap.set(row.rowId, entry);
        }
      }
      mapByField.set(field.key, rowMap);
    }
    return mapByField;
  }, [formState.typedMapRows, schema.fields]);

  const typedValueErrors = useMemo(() => {
    const errors: Record<string, string | null> = {};
    for (const field of schema.fields) {
      if (field.kind !== "typedValue") {
        continue;
      }
      if (!isFieldVisible(field, effectiveVisibilityParams, fieldsByKey)) {
        errors[field.key] = null;
        continue;
      }
      const tvState = formState.typedValues[field.key];
      if (!tvState || tvState.readOnlyJson) {
        errors[field.key] = null;
        continue;
      }
      const parsed = parseTypedValue(tvState.rawValue, tvState.kind, field.invalidNumberMessage);
      errors[field.key] = parsed.ok ? null : parsed.error;
    }
    return errors;
  }, [effectiveVisibilityParams, fieldsByKey, formState.typedValues, schema.fields]);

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
      } else if (field.kind === "typedMap") {
        for (const row of formState.typedMapRows[field.key] ?? []) {
          if (!row.readOnlyJson && row.kind !== "boolean") {
            entries.push({ id: `${field.key}:${row.rowId}`, text: row.rawValue });
          }
        }
      } else if (field.kind === "typedValue") {
        const tvState = formState.typedValues[field.key];
        if (tvState && !tvState.readOnlyJson && tvState.kind !== "boolean") {
          entries.push({ id: field.key, text: tvState.rawValue });
        }
      }
    }
    return entries;
  }, [
    effectiveVisibilityParams,
    fieldsByKey,
    formState.jsonTexts,
    formState.kvRows,
    formState.textValues,
    formState.typedMapRows,
    formState.typedValues,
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
      if (field.kind === "typedMap") {
        const rowMap = typedMapRowErrors.get(field.key);
        if (rowMap) {
          for (const entry of rowMap.values()) {
            if (entry.key) {
              return entry.key;
            }
            if (entry.value) {
              return entry.value;
            }
          }
        }
      }
      if (field.kind === "typedValue" && typedValueErrors[field.key]) {
        return typedValueErrors[field.key]!;
      }
    }
    return firstExprError;
  }, [
    durationErrors,
    firstExprError,
    jsonErrors,
    kvRowErrors,
    schema.fields,
    typedMapRowErrors,
    typedValueErrors,
  ]);

  useEffect(() => {
    onLocalErrorChange(firstLocalError);
  }, [firstLocalError, onLocalErrorChange]);

  const paramErrors = useMemo(() => validateParameters(schema, parameters), [parameters, schema]);

  const previewEntries = useMemo(
    () =>
      expressionEntries.map((entry) => {
        let localBlocked =
          expressionErrors.has(entry.id) ||
          Boolean(paramErrors[entry.id]) ||
          Boolean(jsonErrors[entry.id]) ||
          Boolean(typedValueErrors[entry.id]);
        if (!localBlocked && entry.id.includes(":")) {
          const [fieldKey, rawRowId] = entry.id.split(":");
          const rowId = Number(rawRowId);
          const tmErr = typedMapRowErrors.get(fieldKey!)?.get(rowId);
          if (tmErr?.value) {
            localBlocked = true;
          }
        }
        return {
          id: entry.id,
          text: entry.text,
          blocked: localBlocked,
        };
      }),
    [
      expressionEntries,
      expressionErrors,
      jsonErrors,
      paramErrors,
      typedMapRowErrors,
      typedValueErrors,
    ],
  );

  const previews = useExpressionPreview(previewEntries, {
    workspaceSlug,
    workflowId,
    runId: sampleRunId,
    nodeId,
    hasSampleRunForNode,
    preview: previewExpressions,
  });

  const commit = (
    next: FormDraftState,
    touchedFieldKey: string,
    forceWriteKeys?: ReadonlySet<string>,
    options?: { merge?: boolean },
  ) => {
    // Preserve any unknown extra keys AND every untouched field already stored in parameters.
    const nextParams: Record<string, unknown> = { ...parameters };
    const nextJsonErrors: Record<string, string | null> = { ...jsonErrors };
    const nextDurationErrors: Record<string, string | null> = { ...durationErrors };
    const updatedTypedMapRows: Record<string, TypedMapRowState[]> = { ...next.typedMapRows };
    const updatedTypedValues: Record<string, TypedValueFieldState> = { ...next.typedValues };

    // First write the touched controlling field (select / text / boolean) only.
    for (const field of schema.fields) {
      if (touchedFieldKey !== field.key) {
        continue;
      }
      if (field.kind === "select") {
        nextParams[field.key] = next.selectValues[field.key] ?? "";
      } else if (field.kind === "text") {
        nextParams[field.key] = next.textValues[field.key] ?? "";
      } else if (field.kind === "boolean") {
        nextParams[field.key] = next.booleanValues[field.key] ?? field.defaultValue;
      }
    }

    for (const field of schema.fields) {
      const wasVisible = isFieldVisible(field, effectiveVisibilityParams, fieldsByKey);
      const isVisibleNow = isFieldVisible(field, nextParams, fieldsByKey);
      const becameVisible = !wasVisible && isVisibleNow;
      const isTouched = touchedFieldKey === field.key || Boolean(forceWriteKeys?.has(field.key));

      if (!isVisibleNow) {
        if (wasVisible) {
          delete nextParams[field.key];
          if (field.kind === "json") {
            nextJsonErrors[field.key] = null;
          } else if (field.kind === "duration") {
            nextDurationErrors[field.key] = null;
          }
        }
        continue;
      }

      if (!isTouched && !becameVisible) {
        continue;
      }

      if (field.kind === "keyValue") {
        const map: Record<string, unknown> = {};
        const seen = new Set<string>();
        for (const row of next.kvRows[field.key] ?? []) {
          const trimmedKey = row.key.trim();
          if (trimmedKey.length === 0 || seen.has(trimmedKey)) {
            continue;
          }
          seen.add(trimmedKey);
          map[trimmedKey] = !row.valueTouched && row.hasOriginal ? row.originalValue : row.value;
        }
        if (Object.keys(map).length > 0) {
          nextParams[field.key] = map;
        } else {
          delete nextParams[field.key];
        }
      } else if (field.kind === "json") {
        if (becameVisible && !next.jsonTouched[field.key]) {
          if (field.key in initialOriginalJsonRef.current) {
            nextParams[field.key] = initialOriginalJsonRef.current[field.key];
          } else {
            delete nextParams[field.key];
          }
          nextJsonErrors[field.key] = null;
          continue;
        }
        const rawText = next.jsonTexts[field.key] ?? "";
        const trimmed = rawText.trim();
        if (trimmed.length === 0) {
          delete lastValidJsonRef.current[field.key];
          delete nextParams[field.key];
          nextJsonErrors[field.key] = null;
        } else {
          try {
            const parsed = JSON.parse(trimmed);
            if (field.expressions && containsUnclosedExpressionInJson(parsed)) {
              nextJsonErrors[field.key] = UNCLOSED_EXPRESSION_ERROR;
              if (field.key in lastValidJsonRef.current) {
                nextParams[field.key] = lastValidJsonRef.current[field.key];
              } else {
                delete nextParams[field.key];
              }
            } else {
              lastValidJsonRef.current[field.key] = parsed;
              nextParams[field.key] = parsed;
              nextJsonErrors[field.key] = null;
            }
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
      } else if (field.kind === "typedMap") {
        const valuesMap: Record<string, unknown> = {};
        const seenKeys = new Set<string>();
        const rows = next.typedMapRows[field.key] ?? [];
        updatedTypedMapRows[field.key] = rows.map((row) => {
          const trimmedKey = row.key.trim();
          if (trimmedKey.length === 0 || seenKeys.has(trimmedKey)) {
            return row;
          }
          seenKeys.add(trimmedKey);
          if (row.readOnlyJson || (!row.valueTouched && row.hasOriginal)) {
            valuesMap[trimmedKey] = row.originalValue;
            return row;
          }
          const parsed = parseTypedValue(row.rawValue, row.kind, field.invalidNumberMessage);
          if (parsed.ok) {
            valuesMap[trimmedKey] = parsed.value;
            return { ...row, lastValidValue: parsed.value };
          }
          if (row.lastValidValue !== undefined) {
            valuesMap[trimmedKey] = row.lastValidValue;
          }
          return row;
        });
        nextParams[field.key] = valuesMap;
      } else if (field.kind === "typedValue") {
        const tvState = updatedTypedValues[field.key];
        if (!tvState) {
          continue;
        }
        if (tvState.readOnlyJson || (!tvState.valueTouched && tvState.hasOriginal)) {
          if (tvState.hasOriginal) {
            nextParams[field.key] = tvState.originalValue;
          }
          continue;
        }
        const parsed = parseTypedValue(tvState.rawValue, tvState.kind, field.invalidNumberMessage);
        if (parsed.ok) {
          lastValidTypedValueRef.current[field.key] = parsed.value;
          nextParams[field.key] = parsed.value;
        } else if (field.key in lastValidTypedValueRef.current) {
          nextParams[field.key] = lastValidTypedValueRef.current[field.key];
        } else {
          delete nextParams[field.key];
        }
      }
    }

    setFormState({
      ...next,
      typedMapRows: updatedTypedMapRows,
      typedValues: updatedTypedValues,
    });
    setJsonErrors(nextJsonErrors);
    setDurationErrors(nextDurationErrors);
    if (options) {
      onUpdateParameters(nodeId, nextParams, options);
    } else {
      onUpdateParameters(nodeId, nextParams);
    }
  };

  const handleRemoveHiddenField = (fieldKey: string) => {
    if (!editable) {
      return;
    }
    const nextParams: Record<string, unknown> = { ...parameters };
    delete nextParams[fieldKey];
    delete initialOriginalJsonRef.current[fieldKey];
    delete lastValidJsonRef.current[fieldKey];
    setFormState((prev) => ({
      ...prev,
      jsonTexts: { ...prev.jsonTexts, [fieldKey]: "" },
      jsonTouched: { ...prev.jsonTouched, [fieldKey]: true },
    }));
    setJsonErrors((prev) => ({ ...prev, [fieldKey]: null }));
    onUpdateParameters(nodeId, nextParams, { merge: false });
  };

  if (schema.fields.length === 0) {
    return schema.note ? <p className={styles.settingsInfoText}>{schema.note}</p> : null;
  }

  return (
    <div className={styles.settingsFields}>
      {schema.fields.map((field) => {
        if (!isFieldVisible(field, effectiveVisibilityParams, fieldsByKey)) {
          const hiddenError = paramErrors[field.key];
          if (hiddenError) {
            return (
              <div key={field.key} className={styles.settingsFieldGroup} role="alert">
                <p className={styles.settingsFieldError}>{hiddenError}</p>
                {editable ? (
                  <div>
                    <Button
                      type="button"
                      variant="secondary"
                      onClick={() => handleRemoveHiddenField(field.key)}
                    >
                      Remove {field.label}
                    </Button>
                  </div>
                ) : null}
              </div>
            );
          }
          return null;
        }
        const fieldId = `${baseId}-${field.key}`;

        if (field.kind === "select") {
          return (
            <SelectFieldWidget
              key={field.key}
              field={field}
              fieldId={fieldId}
              value={formState.selectValues[field.key] ?? field.defaultValue ?? ""}
              editable={editable}
              error={paramErrors[field.key] ?? null}
              onChange={(nextVal) => {
                const nextSelectValues = { ...formState.selectValues, [field.key]: nextVal };
                const nextVisibilityParams: Record<string, unknown> = {
                  ...effectiveVisibilityParams,
                  [field.key]: nextVal,
                };
                // If any typedValue field has numberWhen referencing this select and now matches,
                // switch its kind to "number".
                const nextTypedValues = { ...formState.typedValues };
                const forcedKeys = new Set<string>();
                for (const other of schema.fields) {
                  if (
                    other.kind === "typedValue" &&
                    other.numberWhen?.field === field.key &&
                    matchesCondition(other.numberWhen, nextVisibilityParams, fieldsByKey)
                  ) {
                    const prevTv = nextTypedValues[other.key];
                    if (prevTv && (prevTv.kind !== "number" || prevTv.readOnlyJson)) {
                      nextTypedValues[other.key] = {
                        ...prevTv,
                        kind: "number",
                        readOnlyJson: false,
                        valueTouched: true,
                      };
                      forcedKeys.add(other.key);
                    }
                  }
                }
                commit(
                  { ...formState, selectValues: nextSelectValues, typedValues: nextTypedValues },
                  field.key,
                  forcedKeys,
                );
              }}
            />
          );
        }

        if (field.kind === "text") {
          return (
            <TextFieldWidget
              key={field.key}
              field={field}
              fieldId={fieldId}
              stepName={stepName}
              value={formState.textValues[field.key] ?? ""}
              editable={editable}
              error={paramErrors[field.key] ?? null}
              exprError={field.expressions ? (expressionErrors.get(field.key) ?? null) : null}
              previewState={previews.get(field.key)}
              suggestionSources={suggestionSources}
              dataTargetId={field.key}
              onFocusDataTarget={handleFocusDataTarget}
              onRegisterDataTarget={handleRegisterDataTarget}
              onDataInsertNotice={onDataInsertNotice}
              onChange={(nextVal, opts) => {
                commit(
                  {
                    ...formState,
                    textValues: { ...formState.textValues, [field.key]: nextVal },
                  },
                  field.key,
                  undefined,
                  opts?.fromDataInsert ? { merge: false } : undefined,
                );
              }}
            />
          );
        }

        if (field.kind === "keyValue") {
          const rows = formState.kvRows[field.key] ?? [];
          const updateKvRows = (updated: KeyValueRowState[], opts?: { merge?: boolean }) => {
            commit(
              { ...formState, kvRows: { ...formState.kvRows, [field.key]: updated } },
              field.key,
              undefined,
              opts,
            );
          };
          return (
            <KeyValueFieldWidget
              key={field.key}
              field={field}
              fieldId={fieldId}
              stepName={stepName}
              rows={rows}
              editable={editable}
              error={kvRowErrors[field.key] ?? paramErrors[field.key] ?? null}
              expressionErrors={expressionErrors}
              previews={previews}
              suggestionSources={suggestionSources}
              onFocusDataTarget={handleFocusDataTarget}
              onRegisterDataTarget={handleRegisterDataTarget}
              onDataInsertNotice={onDataInsertNotice}
              onAddRow={() => {
                const updated: KeyValueRowState[] = [
                  ...rows,
                  {
                    rowId: nextRowId,
                    key: "",
                    value: "",
                    hasOriginal: false,
                    valueTouched: true,
                  },
                ];
                setNextRowId((n) => n + 1);
                updateKvRows(updated);
              }}
              onUpdateRowKey={(rowId, nextKey) => {
                updateKvRows(rows.map((r) => (r.rowId === rowId ? { ...r, key: nextKey } : r)));
              }}
              onUpdateRowValue={(rowId, nextVal, opts) => {
                updateKvRows(
                  rows.map((r) =>
                    r.rowId === rowId ? { ...r, value: nextVal, valueTouched: true } : r,
                  ),
                  opts?.fromDataInsert ? { merge: false } : undefined,
                );
              }}
              onRemoveRow={(rowId) => {
                updateKvRows(rows.filter((r) => r.rowId !== rowId));
              }}
            />
          );
        }

        if (field.kind === "json") {
          return (
            <JsonFieldWidget
              key={field.key}
              field={field}
              fieldId={fieldId}
              stepName={stepName}
              value={formState.jsonTexts[field.key] ?? ""}
              editable={editable}
              error={jsonErrors[field.key] ?? paramErrors[field.key] ?? null}
              exprError={field.expressions ? (expressionErrors.get(field.key) ?? null) : null}
              previewState={previews.get(field.key)}
              suggestionSources={suggestionSources}
              dataTargetId={field.key}
              onFocusDataTarget={handleFocusDataTarget}
              onRegisterDataTarget={handleRegisterDataTarget}
              onDataInsertNotice={onDataInsertNotice}
              onChange={(nextText, opts) => {
                commit(
                  {
                    ...formState,
                    jsonTexts: { ...formState.jsonTexts, [field.key]: nextText },
                    jsonTouched: { ...formState.jsonTouched, [field.key]: true },
                  },
                  field.key,
                  undefined,
                  opts?.fromDataInsert ? { merge: false } : undefined,
                );
              }}
            />
          );
        }

        if (field.kind === "duration") {
          return (
            <DurationFieldWidget
              key={field.key}
              field={field}
              fieldId={fieldId}
              value={formState.durationTexts[field.key] ?? ""}
              editable={editable}
              error={durationErrors[field.key] ?? paramErrors[field.key] ?? null}
              onChange={(nextText) => {
                commit(
                  {
                    ...formState,
                    durationTexts: { ...formState.durationTexts, [field.key]: nextText },
                  },
                  field.key,
                );
              }}
            />
          );
        }

        if (field.kind === "boolean") {
          return (
            <BooleanFieldWidget
              key={field.key}
              field={field}
              fieldId={fieldId}
              checked={formState.booleanValues[field.key] ?? field.defaultValue}
              editable={editable}
              error={paramErrors[field.key] ?? null}
              onChange={(nextChecked) => {
                commit(
                  {
                    ...formState,
                    booleanValues: { ...formState.booleanValues, [field.key]: nextChecked },
                  },
                  field.key,
                );
              }}
            />
          );
        }

        if (field.kind === "typedMap") {
          const rows = formState.typedMapRows[field.key] ?? [];
          const updateRows = (updated: TypedMapRowState[], opts?: { merge?: boolean }) => {
            commit(
              { ...formState, typedMapRows: { ...formState.typedMapRows, [field.key]: updated } },
              field.key,
              undefined,
              opts,
            );
          };
          return (
            <TypedMapFieldWidget
              key={field.key}
              field={field}
              fieldId={fieldId}
              stepName={stepName}
              rows={rows}
              editable={editable}
              emptyError={paramErrors[field.key] ?? field.emptyMapMessage}
              rowErrors={typedMapRowErrors.get(field.key) ?? new Map()}
              expressionErrors={expressionErrors}
              previews={previews}
              suggestionSources={suggestionSources}
              onFocusDataTarget={handleFocusDataTarget}
              onRegisterDataTarget={handleRegisterDataTarget}
              onDataInsertNotice={onDataInsertNotice}
              onAddRow={() => {
                const updated: TypedMapRowState[] = [
                  ...rows,
                  {
                    rowId: nextRowId,
                    key: "",
                    kind: "text",
                    rawValue: "",
                    readOnlyJson: false,
                    hasOriginal: false,
                    valueTouched: true,
                  },
                ];
                setNextRowId((n) => n + 1);
                updateRows(updated);
              }}
              onUpdateRowKey={(rowId, nextKey) => {
                updateRows(rows.map((r) => (r.rowId === rowId ? { ...r, key: nextKey } : r)));
              }}
              onUpdateRowKind={(rowId, nextKind: ValueKind) => {
                updateRows(
                  rows.map((r) => {
                    if (r.rowId !== rowId) {
                      return r;
                    }
                    const nextRaw = r.readOnlyJson
                      ? nextKind === "boolean"
                        ? "false"
                        : ""
                      : nextKind === "boolean"
                        ? r.rawValue === "true"
                          ? "true"
                          : "false"
                        : r.rawValue;
                    return {
                      ...r,
                      kind: nextKind,
                      rawValue: nextRaw,
                      readOnlyJson: false,
                      valueTouched: true,
                    };
                  }),
                );
              }}
              onUpdateRowValue={(rowId, nextRaw, opts) => {
                updateRows(
                  rows.map((r) =>
                    r.rowId === rowId
                      ? { ...r, rawValue: nextRaw, readOnlyJson: false, valueTouched: true }
                      : r,
                  ),
                  opts?.fromDataInsert ? { merge: false } : undefined,
                );
              }}
              onRemoveRow={(rowId) => {
                updateRows(rows.filter((r) => r.rowId !== rowId));
              }}
            />
          );
        }

        // typedValue
        const tvState: TypedValueFieldState = formState.typedValues[field.key] ?? {
          kind: "text",
          rawValue: "",
          readOnlyJson: false,
          hasOriginal: false,
          valueTouched: false,
        };
        return (
          <TypedValueFieldWidget
            key={field.key}
            field={field}
            fieldId={fieldId}
            stepName={stepName}
            state={tvState}
            editable={editable}
            error={typedValueErrors[field.key] ?? paramErrors[field.key] ?? null}
            exprError={
              !tvState.readOnlyJson && field.expressions && tvState.kind !== "boolean"
                ? (expressionErrors.get(field.key) ?? null)
                : null
            }
            previewState={previews.get(field.key)}
            suggestionSources={suggestionSources}
            dataTargetId={field.key}
            onFocusDataTarget={handleFocusDataTarget}
            onRegisterDataTarget={handleRegisterDataTarget}
            onDataInsertNotice={onDataInsertNotice}
            onChangeKind={(nextKind: ValueKind) => {
              const nextRaw = tvState.readOnlyJson
                ? nextKind === "boolean"
                  ? "false"
                  : ""
                : nextKind === "boolean"
                  ? tvState.rawValue === "true"
                    ? "true"
                    : "false"
                  : tvState.rawValue;
              commit(
                {
                  ...formState,
                  typedValues: {
                    ...formState.typedValues,
                    [field.key]: {
                      ...tvState,
                      kind: nextKind,
                      rawValue: nextRaw,
                      readOnlyJson: false,
                      valueTouched: true,
                    },
                  },
                },
                field.key,
              );
            }}
            onChangeValue={(nextRaw, opts) => {
              commit(
                {
                  ...formState,
                  typedValues: {
                    ...formState.typedValues,
                    [field.key]: {
                      ...tvState,
                      rawValue: nextRaw,
                      readOnlyJson: false,
                      valueTouched: true,
                    },
                  },
                },
                field.key,
                undefined,
                opts?.fromDataInsert ? { merge: false } : undefined,
              );
            }}
          />
        );
      })}

      {schema.note ? <p className={styles.settingsHint}>{schema.note}</p> : null}
    </div>
  );
}
