import {
  UNCLOSED_EXPRESSION_ERROR,
  hasUnclosedExpression,
  isSingleExpression,
} from "@/lib/canvas/expression-text";

export type ValueKind = "text" | "number" | "boolean";

export function isEditableTypedValue(value: unknown): boolean {
  if (typeof value === "string" || typeof value === "boolean") {
    return true;
  }
  return typeof value === "number" && Number.isFinite(value);
}

export function isReadOnlyTypedValue(value: unknown): boolean {
  if (value === undefined) {
    return false;
  }
  return !isEditableTypedValue(value);
}

export function formatReadOnlyJson(value: unknown): string {
  if (value === null) {
    return "null";
  }
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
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

export function parseTypedValue(
  raw: string,
  kind: ValueKind,
  invalidNumberMessage = "Enter a number",
): ParseTypedValueResult {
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
    return { ok: false, error: invalidNumberMessage };
  }
  if (isSingleExpression(trimmed)) {
    return { ok: true, value: raw };
  }
  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed)) {
    return { ok: false, error: invalidNumberMessage };
  }
  return { ok: true, value: parsed };
}
