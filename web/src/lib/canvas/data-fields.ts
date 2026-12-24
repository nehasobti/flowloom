import type { NodeExecutionResponse, RunDetailResponse } from "@/lib/run-types";
import type { WorkflowGraph } from "@/lib/workflow-types";

export const DATA_FIELD_DRAG_MIME = "application/x-flowloom-data-field";
export const MAX_DATA_ROWS_PER_LEVEL = 200;
export const MAX_TABLE_VALUE_CHARS = 100;

export type DataFieldTypeLabel = "text" | "number" | "boolean" | "object" | "list" | "null";

export type DataPathSegment = { kind: "key"; key: string } | { kind: "index"; index: number };

export type DataFieldSource = "input" | "node";

export interface DataFieldPayload {
  /** Expression path without {{ }}, e.g. `$json.customer.city` or `$node["Step name"].json.id`. */
  expressionPath: string;
  source: DataFieldSource;
  /** Plain dot path for fieldPath settings (e.g. `customer.city`), or null if not valid. */
  fieldPath: string | null;
}

export interface DataFieldRow {
  id: string;
  displayName: string;
  typeLabel: DataFieldTypeLabel;
  segments: readonly DataPathSegment[];
  expressionPath: string;
  fieldPath: string | null;
  insertable: boolean;
  expandable: boolean;
  value: unknown;
  payload: DataFieldPayload;
}

export interface DataFieldLevel {
  rows: DataFieldRow[];
  hiddenCount: number;
}

export interface DataTableRow {
  key: string;
  formattedValue: string;
  expressionPath: string;
  fieldPath: string | null;
  insertable: boolean;
  payload: DataFieldPayload;
}

export interface DataTableResult {
  rows: DataTableRow[];
  hiddenCount: number;
}

export interface EarlierStepData {
  nodeId: string;
  name: string;
  output: Record<string, unknown>;
}

const IDENTIFIER_PATTERN = /^[A-Za-z_][A-Za-z0-9_]*$/;

export function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function valueTypeLabel(value: unknown): DataFieldTypeLabel {
  if (value === null || value === undefined) {
    return "null";
  }
  if (Array.isArray(value)) {
    return "list";
  }
  switch (typeof value) {
    case "string":
      return "text";
    case "number":
      return "number";
    case "boolean":
      return "boolean";
    case "object":
      return "object";
    default:
      return "text";
  }
}

export function isInsertableName(name: string): boolean {
  return !name.includes("\n") && !name.includes("\r") && !name.includes("}}");
}

function escapeExprString(value: string): string {
  return value.replaceAll("\\", "\\\\").replaceAll('"', '\\"');
}

export function formatExpressionSegment(segment: DataPathSegment): string {
  if (segment.kind === "index") {
    return `[${segment.index}]`;
  }
  if (IDENTIFIER_PATTERN.test(segment.key)) {
    return `.${segment.key}`;
  }
  return `["${escapeExprString(segment.key)}"]`;
}

export function buildExpressionPath(
  source: DataFieldSource,
  segments: readonly DataPathSegment[],
  stepName?: string,
): string {
  const root = source === "input" ? "$json" : `$node["${escapeExprString(stepName ?? "")}"].json`;
  let result = root;
  for (const segment of segments) {
    result += formatExpressionSegment(segment);
  }
  return result;
}

export function buildPlainFieldPath(
  source: DataFieldSource,
  segments: readonly DataPathSegment[],
): string | null {
  if (source !== "input" || segments.length === 0) {
    return null;
  }
  const parts: string[] = [];
  for (const segment of segments) {
    if (segment.kind !== "key") {
      return null;
    }
    if (segment.key.length === 0 || segment.key.includes(".") || !isInsertableName(segment.key)) {
      return null;
    }
    parts.push(segment.key);
  }
  return parts.join(".");
}

export function isPathInsertable(
  source: DataFieldSource,
  segments: readonly DataPathSegment[],
  stepName?: string,
): boolean {
  if (source === "node" && !isInsertableName(stepName ?? "")) {
    return false;
  }
  for (const segment of segments) {
    if (segment.kind === "key" && !isInsertableName(segment.key)) {
      return false;
    }
  }
  return true;
}

function isExpandableValue(value: unknown): boolean {
  if (Array.isArray(value)) {
    return value.length > 0;
  }
  if (isPlainObject(value)) {
    return Object.keys(value).length > 0;
  }
  return false;
}

function makeFieldRow(
  id: string,
  displayName: string,
  value: unknown,
  source: DataFieldSource,
  segments: readonly DataPathSegment[],
  stepName?: string,
): DataFieldRow {
  const expressionPath = buildExpressionPath(source, segments, stepName);
  const insertable = isPathInsertable(source, segments, stepName);
  const fieldPath = insertable ? buildPlainFieldPath(source, segments) : null;
  return {
    id,
    displayName,
    typeLabel: valueTypeLabel(value),
    segments,
    expressionPath,
    fieldPath,
    insertable,
    expandable: isExpandableValue(value),
    value,
    payload: {
      expressionPath,
      source,
      fieldPath,
    },
  };
}

/**
 * Builds one level of the Fields tree lazily. Call this only for the root or when a container
 * (object or non-empty list) is opened. Caps at MAX_DATA_ROWS_PER_LEVEL rows per level.
 */
export function buildFieldLevel(
  container: unknown,
  source: DataFieldSource,
  parentSegments: readonly DataPathSegment[] = [],
  stepName?: string,
  maxRows: number = MAX_DATA_ROWS_PER_LEVEL,
): DataFieldLevel {
  if (Array.isArray(container)) {
    if (container.length === 0) {
      return { rows: [], hiddenCount: 0 };
    }
    const firstItem = container[0];
    const itemSegments: DataPathSegment[] = [...parentSegments, { kind: "index", index: 0 }];
    const row = makeFieldRow(
      `${buildExpressionPath(source, itemSegments, stepName)}`,
      "[0]",
      firstItem,
      source,
      itemSegments,
      stepName,
    );
    return { rows: [row], hiddenCount: 0 };
  }

  if (!isPlainObject(container)) {
    return { rows: [], hiddenCount: 0 };
  }

  const keys = Object.keys(container);
  const limit = Math.min(keys.length, maxRows);
  const rows: DataFieldRow[] = [];
  for (let i = 0; i < limit; i++) {
    const key = keys[i]!;
    const segments: DataPathSegment[] = [...parentSegments, { kind: "key", key }];
    rows.push(
      makeFieldRow(
        `${buildExpressionPath(source, segments, stepName)}#${i}`,
        key,
        container[key],
        source,
        segments,
        stepName,
      ),
    );
  }
  return {
    rows,
    hiddenCount: Math.max(0, keys.length - limit),
  };
}

export function formatTableValue(value: unknown, maxChars: number = MAX_TABLE_VALUE_CHARS): string {
  let raw: string;
  if (value === null || value === undefined) {
    raw = "null";
  } else if (typeof value === "string") {
    raw = value;
  } else if (typeof value === "number" || typeof value === "boolean") {
    raw = String(value);
  } else {
    try {
      raw = JSON.stringify(value) ?? "null";
    } catch {
      raw = String(value);
    }
  }
  if (raw.length > maxChars) {
    return `${raw.slice(0, maxChars)}…`;
  }
  return raw;
}

export function buildTableRows(
  data: unknown,
  source: DataFieldSource,
  stepName?: string,
  maxRows: number = MAX_DATA_ROWS_PER_LEVEL,
): DataTableResult {
  if (!isPlainObject(data)) {
    return { rows: [], hiddenCount: 0 };
  }
  const keys = Object.keys(data);
  const limit = Math.min(keys.length, maxRows);
  const rows: DataTableRow[] = [];
  for (let i = 0; i < limit; i++) {
    const key = keys[i]!;
    const segments: DataPathSegment[] = [{ kind: "key", key }];
    const expressionPath = buildExpressionPath(source, segments, stepName);
    const insertable = isPathInsertable(source, segments, stepName);
    const fieldPath = insertable ? buildPlainFieldPath(source, segments) : null;
    rows.push({
      key,
      formattedValue: formatTableValue(data[key]),
      expressionPath,
      fieldPath,
      insertable,
      payload: {
        expressionPath,
        source,
        fieldPath,
      },
    });
  }
  return {
    rows,
    hiddenCount: Math.max(0, keys.length - limit),
  };
}

/**
 * Returns the latest attempt execution for each node ID in a run.
 */
export function getLastAttemptByNodeId(run: RunDetailResponse): Map<string, NodeExecutionResponse> {
  const byNodeId = new Map<string, NodeExecutionResponse>();
  for (const exec of run.nodes) {
    const existing = byNodeId.get(exec.nodeId);
    if (!existing || exec.attempt >= existing.attempt) {
      byNodeId.set(exec.nodeId, exec);
    }
  }
  return byNodeId;
}

/**
 * Finds every node ID upstream of targetNodeId in the draft graph (following edges backwards).
 * Cycle-safe: never loops infinitely and never includes targetNodeId itself.
 */
export function findUpstreamNodeIds(graph: WorkflowGraph, targetNodeId: string): Set<string> {
  const incomingByTarget = new Map<string, string[]>();
  for (const edge of graph.edges) {
    const list = incomingByTarget.get(edge.target);
    if (list) {
      list.push(edge.source);
    } else {
      incomingByTarget.set(edge.target, [edge.source]);
    }
  }

  const visited = new Set<string>();
  const queue: string[] = [targetNodeId];
  visited.add(targetNodeId);
  const upstream = new Set<string>();

  while (queue.length > 0) {
    const current = queue.shift()!;
    const sources = incomingByTarget.get(current);
    if (!sources) {
      continue;
    }
    for (const src of sources) {
      if (!visited.has(src)) {
        visited.add(src);
        upstream.add(src);
        queue.push(src);
      }
    }
  }

  return upstream;
}

/**
 * Lists earlier steps connected before targetNodeId in the current draft that have a non-null
 * object output in the run, using current draft step names.
 */
export function getEarlierStepsWithOutput(
  graph: WorkflowGraph,
  targetNodeId: string,
  run: RunDetailResponse,
): EarlierStepData[] {
  const upstreamIds = findUpstreamNodeIds(graph, targetNodeId);
  if (upstreamIds.size === 0) {
    return [];
  }
  const lastAttempts = getLastAttemptByNodeId(run);
  const result: EarlierStepData[] = [];
  for (const node of graph.nodes) {
    if (!upstreamIds.has(node.id)) {
      continue;
    }
    const exec = lastAttempts.get(node.id);
    if (exec && isPlainObject(exec.output)) {
      result.push({
        nodeId: node.id,
        name: node.name,
        output: exec.output,
      });
    }
  }
  return result;
}

export function parseDataFieldPayload(raw: string): DataFieldPayload | null {
  if (!raw) {
    return null;
  }
  try {
    const parsed = JSON.parse(raw) as Partial<DataFieldPayload>;
    if (
      typeof parsed !== "object" ||
      parsed === null ||
      typeof parsed.expressionPath !== "string" ||
      (parsed.source !== "input" && parsed.source !== "node") ||
      (parsed.fieldPath !== null && typeof parsed.fieldPath !== "string")
    ) {
      return null;
    }
    return {
      expressionPath: parsed.expressionPath,
      source: parsed.source,
      fieldPath: parsed.fieldPath,
    };
  } catch {
    return null;
  }
}
