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

export function containsUnclosedExpressionInJson(value: unknown): boolean {
  if (typeof value === "string") {
    return hasUnclosedExpression(value);
  }
  if (Array.isArray(value)) {
    return value.some((item) => containsUnclosedExpressionInJson(item));
  }
  if (typeof value === "object" && value !== null) {
    return Object.values(value as Record<string, unknown>).some((v) =>
      containsUnclosedExpressionInJson(v),
    );
  }
  return false;
}
