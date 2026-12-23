import { validateParameters, type ParameterSchema } from "@/lib/canvas/parameter-schema";
import type { GraphErrorResponse, WorkflowNode, WorkflowNodeType } from "@/lib/workflow-types";

export const MAX_NODE_NAME_CODE_POINTS = 100;

export type ValueKind = "text" | "number" | "boolean";

export const IF_OPERATORS = [
  { value: "equals", label: "is equal to" },
  { value: "notEquals", label: "is not equal to" },
  { value: "greaterThan", label: "is greater than" },
  { value: "lessThan", label: "is less than" },
  { value: "exists", label: "exists" },
  { value: "notExists", label: "does not exist" },
] as const;

export type IfOperator = (typeof IF_OPERATORS)[number]["value"];

const VALID_IF_OPERATORS = new Set<string>(IF_OPERATORS.map((op) => op.value));

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function ifOperatorNeedsValue(operator: string): boolean {
  return operator !== "exists" && operator !== "notExists";
}

export function inferValueKind(value: unknown): ValueKind {
  if (typeof value === "number") {
    return "number";
  }
  if (typeof value === "boolean") {
    return "boolean";
  }
  return "text";
}

export const UNCLOSED_EXPRESSION_ERROR = "Close the expression with }}";

function findClosingBraces(text: string, exprStart: number): number {
  let depth = 0;
  let quote: string | null = null;
  for (let i = exprStart; i < text.length; i++) {
    const ch = text[i]!;
    if (quote !== null) {
      if (ch === "\\" && i + 1 < text.length) {
        i++;
        continue;
      }
      if (ch === quote) {
        quote = null;
      }
      continue;
    }
    if (ch === "'" || ch === '"') {
      quote = ch;
      continue;
    }
    if (ch === "{") {
      depth++;
      continue;
    }
    if (ch === "}") {
      if (depth > 0) {
        depth--;
        continue;
      }
      if (i + 1 < text.length && text[i + 1] === "}") {
        return i;
      }
    }
  }
  return -1;
}

export function hasUnclosedExpression(text: string): boolean {
  let cursor = 0;
  while (cursor < text.length) {
    const open = text.indexOf("{{", cursor);
    if (open < 0) {
      return false;
    }
    const close = findClosingBraces(text, open + 2);
    if (close < 0) {
      return true;
    }
    cursor = close + 2;
  }
  return false;
}

export function containsExpression(text: string): boolean {
  const open = text.indexOf("{{");
  if (open < 0) {
    return false;
  }
  return findClosingBraces(text, open + 2) >= 0;
}

export function isSingleExpression(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed.startsWith("{{") || !trimmed.endsWith("}}")) {
    return false;
  }
  const close = findClosingBraces(trimmed, 2);
  if (close !== trimmed.length - 2) {
    return false;
  }
  return trimmed.slice(2, close).trim().length > 0;
}

export function formatValueForInput(value: unknown, kind: ValueKind): string {
  if (kind === "boolean") {
    return value === true ? "true" : "false";
  }
  if (kind === "number") {
    if (typeof value === "number" && Number.isFinite(value)) {
      return String(value);
    }
    if (typeof value === "string" && isSingleExpression(value)) {
      return value;
    }
    return "";
  }
  if (value === undefined || value === null) {
    return "";
  }
  return String(value);
}

export type ParseTypedValueResult =
  { ok: true; value: string | number | boolean } | { ok: false; error: string };

export function parseTypedValue(raw: string, kind: ValueKind): ParseTypedValueResult {
  if (kind !== "boolean" && hasUnclosedExpression(raw)) {
    return { ok: false, error: UNCLOSED_EXPRESSION_ERROR };
  }
  if (kind === "text") {
    return { ok: true, value: raw };
  }
  if (kind === "boolean") {
    return { ok: true, value: raw === "true" };
  }
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return { ok: false, error: "Enter a number" };
  }
  if (isSingleExpression(trimmed)) {
    return { ok: true, value: raw };
  }
  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed)) {
    return { ok: false, error: "Enter a number" };
  }
  return { ok: true, value: parsed };
}

export function validateNodeName(
  name: string,
  nodeId: string,
  nodes: readonly WorkflowNode[],
): string | null {
  const trimmed = name.trim();
  if (trimmed.length === 0) {
    return "Give this step a name";
  }
  const codePoints = Array.from(trimmed).length;
  if (codePoints > MAX_NODE_NAME_CODE_POINTS) {
    return "Use 100 characters or fewer";
  }
  const normalized = trimmed.toLowerCase();
  const duplicate = nodes.some(
    (node) => node.id !== nodeId && node.name.trim().toLowerCase() === normalized,
  );
  if (duplicate) {
    return "Another step already uses this name";
  }
  return null;
}

export function validateStepSettings(
  type: WorkflowNodeType,
  parameters: Record<string, unknown>,
  schema?: ParameterSchema | null,
): Record<string, string> {
  if (schema) {
    return validateParameters(schema, parameters);
  }

  const errors: Record<string, string> = {};

  if (type === "set") {
    const rawValues = parameters.values;
    if (!isPlainObject(rawValues)) {
      errors.values = "Add at least one value";
    } else {
      const entries = Object.entries(rawValues);
      if (entries.length === 0) {
        errors.values = "Add at least one value";
      } else {
        const seenKeys = new Set<string>();
        for (const [key, val] of entries) {
          const trimmedKey = key.trim();
          if (trimmedKey.length === 0) {
            errors.values = "Every value needs a key";
            break;
          }
          if (seenKeys.has(trimmedKey)) {
            errors.values = "Keys must be unique";
            break;
          }
          seenKeys.add(trimmedKey);
          if (typeof val === "string" && hasUnclosedExpression(val)) {
            errors.values = UNCLOSED_EXPRESSION_ERROR;
            break;
          }
        }
      }
    }
    if ("keepInput" in parameters && typeof parameters.keepInput !== "boolean") {
      errors.keepInput = "Must be true or false";
    }
    return errors;
  }

  if (type === "if") {
    const rawPath = parameters.path;
    if (typeof rawPath !== "string" || rawPath.trim().length === 0) {
      errors.path = "Enter a field name";
    } else {
      const segments = rawPath.split(".");
      if (segments.some((segment) => segment.length === 0)) {
        errors.path = "Remove empty dots in the field path";
      }
    }

    const rawOperator = parameters.operator;
    if (typeof rawOperator !== "string" || !VALID_IF_OPERATORS.has(rawOperator)) {
      errors.operator = "Choose a condition";
    } else if (ifOperatorNeedsValue(rawOperator)) {
      const hasValue =
        "value" in parameters && parameters.value !== undefined && parameters.value !== null;
      if (!hasValue) {
        errors.value = "Enter a value";
      } else if (typeof parameters.value === "string" && hasUnclosedExpression(parameters.value)) {
        errors.value = UNCLOSED_EXPRESSION_ERROR;
      } else if (rawOperator === "greaterThan" || rawOperator === "lessThan") {
        const isNumber = typeof parameters.value === "number" && Number.isFinite(parameters.value);
        const isExpr = typeof parameters.value === "string" && isSingleExpression(parameters.value);
        if (!isNumber && !isExpr) {
          errors.value = "Enter a number";
        }
      }
    }
    return errors;
  }

  return errors;
}

export interface NodeSettingsProblem {
  nodeId: string;
  nodeName: string;
  firstMessage: string;
  fields: Record<string, string>;
}

export function collectSettingsProblems(
  nodes: readonly WorkflowNode[],
  schemasByType?: ReadonlyMap<WorkflowNodeType, ParameterSchema>,
): Map<string, NodeSettingsProblem> {
  const result = new Map<string, NodeSettingsProblem>();
  for (const node of nodes) {
    const fields = validateStepSettings(
      node.type,
      node.parameters,
      schemasByType?.get(node.type) ?? null,
    );
    const messages = Object.values(fields);
    if (messages.length > 0) {
      result.set(node.id, {
        nodeId: node.id,
        nodeName: node.name,
        firstMessage: messages[0]!,
        fields,
      });
    }
  }
  return result;
}

export function dedupeServerParameterErrors(
  draftErrors: readonly GraphErrorResponse[],
  settingsProblems: ReadonlyMap<string, NodeSettingsProblem>,
): GraphErrorResponse[] {
  return draftErrors.filter(
    (err) =>
      !(
        err.code === "PARAMETER_INVALID" &&
        err.nodeId !== null &&
        settingsProblems.has(err.nodeId)
      ),
  );
}
