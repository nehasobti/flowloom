import type { DataFieldPayload } from "./data-fields";

export type InsertTargetKind =
  "text-expression" | "number-expression" | "json-expression" | "field-path";

export type DataInsertResult =
  | {
      ok: true;
      text: string;
      cursor: number;
      replaceStart: number;
      replaceEnd: number;
      insertedText: string;
    }
  | { ok: false; reason: string };

export interface DataInsertTargetHandle {
  insert: (payload: DataFieldPayload) => DataInsertResult;
}

export interface DataTargetProps {
  dataTargetId?: string;
  onFocusDataTarget?: (targetId: string) => void;
  onRegisterDataTarget?: (targetId: string, handle: DataInsertTargetHandle | null) => void;
  onDataInsertNotice?: (message: string | null) => void;
}

export const FIELD_PATH_REJECT_MESSAGE = "This setting needs a field from this step's input";

interface ExpressionCursorState {
  inExpression: boolean;
  hasClosingAfterEnd: boolean;
}

/**
 * Inspects `text` around `[selectionStart, selectionEnd]` to determine whether the cursor is inside
 * an open `{{ ... }}` expression and whether that expression already has a matching `}}` after
 * `selectionEnd` (ignoring `}}` inside quotes and treating another `{{` before `}}` as unclosed).
 */
export function getExpressionContextAtCursor(
  text: string,
  selectionStart: number,
  selectionEnd: number = selectionStart,
): ExpressionCursorState {
  const start = Math.max(0, Math.min(selectionStart, text.length));
  const end = Math.max(start, Math.min(selectionEnd, text.length));

  let i = 0;
  let inExpr = false;
  let braceDepth = 0;
  let quote: '"' | "'" | null = null;

  while (i < start) {
    if (!inExpr) {
      if (text[i] === "{" && i + 1 < start && text[i + 1] === "{") {
        inExpr = true;
        braceDepth = 0;
        quote = null;
        i += 2;
        continue;
      }
      i += 1;
      continue;
    }

    const ch = text[i]!;
    if (quote !== null) {
      if (ch === "\\") {
        i += 2;
        continue;
      }
      if (ch === quote) {
        quote = null;
      }
      i += 1;
      continue;
    }

    if (ch === '"' || ch === "'") {
      quote = ch;
      i += 1;
      continue;
    }
    if (ch === "{") {
      braceDepth += 1;
      i += 1;
      continue;
    }
    if (ch === "}") {
      if (braceDepth > 0) {
        braceDepth -= 1;
        i += 1;
        continue;
      }
      if (i + 1 < start && text[i + 1] === "}") {
        inExpr = false;
        i += 2;
        continue;
      }
    }
    i += 1;
  }

  if (!inExpr) {
    return { inExpression: false, hasClosingAfterEnd: false };
  }

  // Scan after `end` with the active braceDepth and quote state to see if this `{{` is closed.
  let j = end;
  let afterBraceDepth = braceDepth;
  let afterQuote = quote;

  while (j < text.length) {
    const ch = text[j]!;
    if (afterQuote !== null) {
      if (ch === "\\") {
        j += 2;
        continue;
      }
      if (ch === afterQuote) {
        afterQuote = null;
      }
      j += 1;
      continue;
    }

    if (ch === '"' || ch === "'") {
      afterQuote = ch;
      j += 1;
      continue;
    }
    if (ch === "{" && j + 1 < text.length && text[j + 1] === "{") {
      // Another `{{` appears before any matching `}}`: treat the first `{{` as unclosed.
      return { inExpression: true, hasClosingAfterEnd: false };
    }
    if (ch === "{") {
      afterBraceDepth += 1;
      j += 1;
      continue;
    }
    if (ch === "}") {
      if (afterBraceDepth > 0) {
        afterBraceDepth -= 1;
        j += 1;
        continue;
      }
      if (j + 1 < text.length && text[j + 1] === "}") {
        return { inExpression: true, hasClosingAfterEnd: true };
      }
    }
    j += 1;
  }

  return { inExpression: true, hasClosingAfterEnd: false };
}

/**
 * Returns true if `cursor` lies inside an open `{{ ... }}` expression in `text`.
 */
export function isCursorInsideExpression(text: string, cursor: number): boolean {
  return getExpressionContextAtCursor(text, cursor, cursor).inExpression;
}

export interface EnclosingJsonString {
  decodedText: string;
  decodedStart: number;
  decodedEnd: number;
  /** Maps each decoded character index `0..decodedText.length` to its raw index in `text`. */
  decodedToRaw: number[];
}

/**
 * If `selectionStart` lies inside a JSON double-quoted string literal in `text`, returns that
 * single string's decoded contents along with the decoded offsets for `selectionStart` and
 * `selectionEnd` and a decoded-to-raw offset table. Returns null when outside any JSON string.
 */
export function findEnclosingJsonString(
  text: string,
  selectionStart: number,
  selectionEnd: number = selectionStart,
): EnclosingJsonString | null {
  const start = Math.max(0, Math.min(selectionStart, text.length));
  const end = Math.max(start, Math.min(selectionEnd, text.length));

  let inString = false;
  let escaped = false;
  let openQuoteIdx = -1;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === "\\") {
        escaped = true;
      } else if (ch === '"') {
        const closeQuoteIdx = i;
        if (start > openQuoteIdx && start <= closeQuoteIdx) {
          return decodeJsonStringSpan(
            text.slice(openQuoteIdx + 1, closeQuoteIdx),
            openQuoteIdx + 1,
            start - (openQuoteIdx + 1),
            Math.min(end, closeQuoteIdx) - (openQuoteIdx + 1),
          );
        }
        inString = false;
        openQuoteIdx = -1;
      }
    } else if (ch === '"') {
      inString = true;
      openQuoteIdx = i;
    }
  }

  // Unclosed JSON string extending to the end of `text`
  if (inString && start > openQuoteIdx) {
    return decodeJsonStringSpan(
      text.slice(openQuoteIdx + 1),
      openQuoteIdx + 1,
      start - (openQuoteIdx + 1),
      end - (openQuoteIdx + 1),
    );
  }

  return null;
}

function decodeJsonStringSpan(
  rawInner: string,
  rawBaseOffset: number,
  rawStart: number,
  rawEnd: number,
): EnclosingJsonString {
  let decoded = "";
  const decodedToRaw: number[] = [];
  let decodedStart = -1;
  let decodedEnd = -1;
  let i = 0;

  while (i < rawInner.length) {
    if (decodedStart === -1 && i >= rawStart) {
      decodedStart = decoded.length;
    }
    if (decodedEnd === -1 && i >= rawEnd) {
      decodedEnd = decoded.length;
    }

    const ch = rawInner[i]!;
    decodedToRaw.push(rawBaseOffset + i);
    if (ch === "\\" && i + 1 < rawInner.length) {
      const next = rawInner[i + 1]!;
      switch (next) {
        case '"':
          decoded += '"';
          i += 2;
          break;
        case "\\":
          decoded += "\\";
          i += 2;
          break;
        case "/":
          decoded += "/";
          i += 2;
          break;
        case "b":
          decoded += "\b";
          i += 2;
          break;
        case "f":
          decoded += "\f";
          i += 2;
          break;
        case "n":
          decoded += "\n";
          i += 2;
          break;
        case "r":
          decoded += "\r";
          i += 2;
          break;
        case "t":
          decoded += "\t";
          i += 2;
          break;
        case "u": {
          const hex = rawInner.slice(i + 2, i + 6);
          if (/^[0-9A-Fa-f]{4}$/.test(hex)) {
            decoded += String.fromCharCode(Number.parseInt(hex, 16));
            i += 6;
          } else {
            decoded += next;
            i += 2;
          }
          break;
        }
        default:
          decoded += next;
          i += 2;
          break;
      }
      continue;
    }

    decoded += ch;
    i += 1;
  }

  decodedToRaw.push(rawBaseOffset + rawInner.length);

  if (decodedStart === -1) {
    decodedStart = decoded.length;
  }
  if (decodedEnd === -1) {
    decodedEnd = decoded.length;
  }

  return { decodedText: decoded, decodedStart, decodedEnd, decodedToRaw };
}

/**
 * Returns true if `cursor` is inside a JSON double-quoted string literal in `text`.
 */
export function isCursorInsideJsonString(text: string, cursor: number): boolean {
  return findEnclosingJsonString(text, cursor, cursor) !== null;
}

export function escapeForJsonString(value: string): string {
  return JSON.stringify(value).slice(1, -1);
}

/**
 * Computes the next setting value, replacement range, inserted snippet, and cursor position when
 * inserting a data field.
 */
export function insertDataField(
  currentText: string,
  targetKind: InsertTargetKind,
  payload: DataFieldPayload,
  selectionStart?: number | null,
  selectionEnd?: number | null,
): DataInsertResult {
  if (targetKind === "field-path") {
    if (payload.fieldPath === null) {
      return { ok: false, reason: FIELD_PATH_REJECT_MESSAGE };
    }
    return {
      ok: true,
      text: payload.fieldPath,
      cursor: payload.fieldPath.length,
      replaceStart: 0,
      replaceEnd: currentText.length,
      insertedText: payload.fieldPath,
    };
  }

  const wrapped = `{{ ${payload.expressionPath} }}`;

  if (targetKind === "number-expression") {
    return {
      ok: true,
      text: wrapped,
      cursor: wrapped.length,
      replaceStart: 0,
      replaceEnd: currentText.length,
      insertedText: wrapped,
    };
  }

  const start = Math.max(0, Math.min(selectionStart ?? currentText.length, currentText.length));
  const end = Math.max(start, Math.min(selectionEnd ?? start, currentText.length));

  if (targetKind === "text-expression") {
    const exprCtx = getExpressionContextAtCursor(currentText, start, end);
    if (exprCtx.inExpression) {
      const insertedText = exprCtx.hasClosingAfterEnd
        ? payload.expressionPath
        : `${payload.expressionPath} }}`;
      return {
        ok: true,
        text: `${currentText.slice(0, start)}${insertedText}${currentText.slice(end)}`,
        cursor: start + payload.expressionPath.length,
        replaceStart: start,
        replaceEnd: end,
        insertedText,
      };
    }

    return {
      ok: true,
      text: `${currentText.slice(0, start)}${wrapped}${currentText.slice(end)}`,
      cursor: start + wrapped.length,
      replaceStart: start,
      replaceEnd: end,
      insertedText: wrapped,
    };
  }

  // json-expression
  const enclosing = findEnclosingJsonString(currentText, start, end);
  if (enclosing !== null) {
    const exprCtx = getExpressionContextAtCursor(
      enclosing.decodedText,
      enclosing.decodedStart,
      enclosing.decodedEnd,
    );
    if (exprCtx.inExpression) {
      const escapedPath = escapeForJsonString(payload.expressionPath);
      const insertedText = exprCtx.hasClosingAfterEnd ? escapedPath : `${escapedPath} }}`;
      return {
        ok: true,
        text: `${currentText.slice(0, start)}${insertedText}${currentText.slice(end)}`,
        cursor: start + escapedPath.length,
        replaceStart: start,
        replaceEnd: end,
        insertedText,
      };
    }

    const escapedWrapped = escapeForJsonString(wrapped);
    return {
      ok: true,
      text: `${currentText.slice(0, start)}${escapedWrapped}${currentText.slice(end)}`,
      cursor: start + escapedWrapped.length,
      replaceStart: start,
      replaceEnd: end,
      insertedText: escapedWrapped,
    };
  }

  const jsonStringSnippet = JSON.stringify(wrapped);
  return {
    ok: true,
    text: `${currentText.slice(0, start)}${jsonStringSnippet}${currentText.slice(end)}`,
    cursor: start + jsonStringSnippet.length,
    replaceStart: start,
    replaceEnd: end,
    insertedText: jsonStringSnippet,
  };
}

export interface MinimalTextReplacement {
  replaceStart: number;
  replaceEnd: number;
  insertedText: string;
}

/**
 * Computes the single smallest contiguous span `[replaceStart, replaceEnd]` in `before` whose
 * replacement with `insertedText` produces `after`.
 */
export function computeMinimalTextReplacement(
  before: string,
  after: string,
): MinimalTextReplacement {
  let prefix = 0;
  const minLen = Math.min(before.length, after.length);
  while (prefix < minLen && before[prefix] === after[prefix]) {
    prefix += 1;
  }

  let suffix = 0;
  while (
    suffix < before.length - prefix &&
    suffix < after.length - prefix &&
    before[before.length - 1 - suffix] === after[after.length - 1 - suffix]
  ) {
    suffix += 1;
  }

  return {
    replaceStart: prefix,
    replaceEnd: before.length - suffix,
    insertedText: after.slice(prefix, after.length - suffix),
  };
}

export interface ApplyInputTextEditParams {
  element: HTMLInputElement | HTMLTextAreaElement | null;
  currentText: string;
  replaceStart: number;
  replaceEnd: number;
  insertedText: string;
  nextFullText: string;
  nextCursor: number;
  onBeforeExecCommand?: () => void;
  didChangeFire?: () => boolean;
  onFallbackChange: (nextFullText: string) => void;
}

/**
 * Replaces `[replaceStart, replaceEnd]` in an `<input>` or `<textarea>` using the browser's own
 * `document.execCommand("insertText", ...)` so native Ctrl+Z undo history stays intact. Falls back
 * to `onFallbackChange` when `execCommand` is unavailable or returns false (e.g. in jsdom),
 * ensuring `onChange` fires only once.
 */
export function applyInputTextEdit({
  element,
  currentText,
  replaceStart,
  replaceEnd,
  insertedText,
  nextFullText,
  nextCursor,
  onBeforeExecCommand,
  didChangeFire,
  onFallbackChange,
}: ApplyInputTextEditParams): boolean {
  let usedExecCommand = false;

  if (element && typeof document !== "undefined" && typeof document.execCommand === "function") {
    element.focus();
    element.setSelectionRange(replaceStart, replaceEnd);
    onBeforeExecCommand?.();
    try {
      usedExecCommand = document.execCommand("insertText", false, insertedText);
    } catch {
      usedExecCommand = false;
    }
  }

  const changeFired = didChangeFire ? didChangeFire() : false;
  if (!usedExecCommand || (!changeFired && nextFullText !== currentText)) {
    onFallbackChange(nextFullText);
  }

  if (element) {
    element.focus();
    if (element.value === nextFullText) {
      element.setSelectionRange(nextCursor, nextCursor);
    }
  }

  return usedExecCommand && changeFired;
}
