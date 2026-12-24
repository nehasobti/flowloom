import {
  formatExpressionSegment,
  isInsertableName,
  isPlainObject,
  valueTypeLabel,
  type DataPathSegment,
} from "@/lib/canvas/data-fields";
import { escapeForJsonString, findEnclosingJsonString } from "@/lib/canvas/data-insert";
import { rankByLabel } from "@/lib/search-rank";
import type {
  ExpressionFieldShape,
  ExpressionFieldsResponse,
  ExpressionFunctionInfo,
} from "@/lib/workflow-types";

export const MAX_EXPRESSION_SUGGESTIONS = 20;

export type SuggestionKind = "root" | "nodeName" | "nodeJson" | "field";
export type FieldRootKind = "json" | "node" | "trigger";

export interface SuggestionContext {
  kind: SuggestionKind;
  prefix: string;
  replaceFrom: number;
  replaceTo: number;
  isClosed: boolean;
  path?: string[];
  segments?: DataPathSegment[];
  rootKind?: FieldRootKind;
  nodeName?: string;
  /** Raw index of the trailing dot before `prefix` for field suggestions (used to replace `.` with `["..."]`). */
  dotOffset?: number;
  /** True when computed inside a decoded JSON string literal (insertions must be JSON-escaped). */
  jsonStringMode?: boolean;
  /** Raw index of the end of the enclosing JSON string's inner text (for auto-close check). */
  jsonStringRawEnd?: number;
}

export interface ExpressionSuggestion {
  label: string;
  detail: string;
  insertText: string;
  cursorOffset: number;
  /** When true, replaces starting from `context.dotOffset` instead of `context.replaceFrom`. */
  replaceDot?: boolean;
}

export interface SuggestionSources {
  functions: readonly ExpressionFunctionInfo[];
  stepNames: readonly string[];
  sampleInput?: Record<string, unknown> | null;
  sampleOutputsByName?: ReadonlyMap<string, Record<string, unknown>> | null;
  sampleTrigger?: Record<string, unknown> | null;
  staticFields?: ExpressionFieldsResponse | null;
}

export interface ActiveFunctionCall {
  fn: ExpressionFunctionInfo;
  activeParamIndex: number;
  callKey: string;
}

const IDENTIFIER_PATTERN = /^[A-Za-z_][A-Za-z0-9_]*$/;

const ROOT_SUGGESTIONS: readonly ExpressionSuggestion[] = [
  { label: "$json", detail: "Current step input", insertText: "$json", cursorOffset: 5 },
  { label: "$node", detail: "Output of another step", insertText: "$node", cursorOffset: 5 },
  {
    label: "$trigger",
    detail: "Trigger output for this run",
    insertText: "$trigger",
    cursorOffset: 8,
  },
  { label: "$run", detail: "Current run id and start time", insertText: "$run", cursorOffset: 4 },
];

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

function isInsideStringLiteral(exprText: string): boolean {
  let quote: string | null = null;
  for (let i = 0; i < exprText.length; i++) {
    const ch = exprText[i]!;
    if (quote !== null) {
      if (ch === "\\" && i + 1 < exprText.length) {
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
    }
  }
  return quote !== null;
}

function unescapeQuotedString(raw: string): string {
  return raw.replace(/\\(.)/g, "$1");
}

function escapeStepName(name: string): string {
  return name.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}

function findActiveTemplate(
  text: string,
  cursor: number,
): { exprStart: number; closeIdx: number } | null {
  let scanPos = 0;
  while (scanPos < text.length) {
    const openIdx = text.indexOf("{{", scanPos);
    if (openIdx < 0 || openIdx + 2 > cursor) {
      return null;
    }
    const foundClose = findClosingBraces(text, openIdx + 2);
    if (foundClose >= 0 && cursor > foundClose) {
      scanPos = foundClose + 2;
      continue;
    }
    return { exprStart: openIdx + 2, closeIdx: foundClose };
  }
  return null;
}

interface ParsedFieldChain {
  rootKind: FieldRootKind;
  nodeName?: string;
  segments: DataPathSegment[];
  prefix: string;
  dotOffsetInExpr: number;
}

/**
 * Parses a trailing field-access chain ending in `.partial` from `exprBefore`, supporting:
 * - `$json`, `$trigger`, `$node["Step"].json`, `$node.Step.json`
 * - chained `.ident`, `["any key"]`, `['any key']`, and `[0]` list indices
 */
function parseTrailingFieldChain(exprBefore: string): ParsedFieldChain | null {
  const trailingDotMatch = /\.([A-Za-z0-9_$]*)$/.exec(exprBefore);
  if (!trailingDotMatch) {
    return null;
  }
  const prefix = trailingDotMatch[1] ?? "";
  const dotOffsetInExpr = exprBefore.length - trailingDotMatch[0].length;
  const beforeDot = exprBefore.slice(0, dotOffsetInExpr);

  // Walk backwards over chained segments: `.ident`, `["key"]`, `['key']`, `[0]`
  const segmentsReversed: DataPathSegment[] = [];
  let pos = beforeDot.length;

  while (pos > 0) {
    const slice = beforeDot.slice(0, pos);

    // Check if we're at a root
    const jsonRoot = /(?:^|[\s(,[\]{:?!+\-*/%=<>&|])(\$json)\s*$/.exec(slice);
    if (jsonRoot) {
      return {
        rootKind: "json",
        segments: segmentsReversed.reverse(),
        prefix,
        dotOffsetInExpr,
      };
    }
    const triggerRoot = /(?:^|[\s(,[\]{:?!+\-*/%=<>&|])(\$trigger)\s*$/.exec(slice);
    if (triggerRoot) {
      return {
        rootKind: "trigger",
        segments: segmentsReversed.reverse(),
        prefix,
        dotOffsetInExpr,
      };
    }
    const bracketNodeRoot =
      /(?:^|[\s(,[\]{:?!+\-*/%=<>&|])\$node\s*\[\s*(["'])((?:\\.|(?!\1).)+)\1\s*\]\s*\.json\s*$/.exec(
        slice,
      );
    if (bracketNodeRoot) {
      return {
        rootKind: "node",
        nodeName: unescapeQuotedString(bracketNodeRoot[2]!),
        segments: segmentsReversed.reverse(),
        prefix,
        dotOffsetInExpr,
      };
    }
    const dotNodeRoot =
      /(?:^|[\s(,[\]{:?!+\-*/%=<>&|])\$node\.([A-Za-z_][A-Za-z0-9_]*)\.json\s*$/.exec(slice);
    if (dotNodeRoot) {
      return {
        rootKind: "node",
        nodeName: dotNodeRoot[1]!,
        segments: segmentsReversed.reverse(),
        prefix,
        dotOffsetInExpr,
      };
    }

    // Try peeling a trailing `[index]`
    const idxMatch = /\[\s*(\d+)\s*\]\s*$/.exec(slice);
    if (idxMatch) {
      segmentsReversed.push({ kind: "index", index: Number.parseInt(idxMatch[1]!, 10) });
      pos -= idxMatch[0].length;
      continue;
    }

    // Try peeling a trailing `["key"]` or `['key']`
    const bracketKeyMatch = /\[\s*(["'])((?:\\.|(?!\1).)*)\1\s*\]\s*$/.exec(slice);
    if (bracketKeyMatch) {
      segmentsReversed.push({ kind: "key", key: unescapeQuotedString(bracketKeyMatch[2]!) });
      pos -= bracketKeyMatch[0].length;
      continue;
    }

    // Try peeling a trailing `.identifier`
    const dotKeyMatch = /\.([A-Za-z_$][A-Za-z0-9_$]*)\s*$/.exec(slice);
    if (dotKeyMatch) {
      segmentsReversed.push({ kind: "key", key: dotKeyMatch[1]! });
      pos -= dotKeyMatch[0].length;
      continue;
    }

    return null;
  }

  return null;
}

function getSuggestionContextOnPlainText(
  text: string,
  rawCursor: number,
): SuggestionContext | null {
  const cursor = Math.max(0, Math.min(rawCursor, text.length));
  const template = findActiveTemplate(text, cursor);
  if (!template) {
    return null;
  }

  const { exprStart, closeIdx } = template;
  const isClosed = closeIdx >= 0;
  const exprBefore = text.slice(exprStart, cursor);

  // 1a. $node["partial... or $node['partial...
  const bracketNodeMatch = /\$node\s*\[\s*(["'])((?:\\.|(?!\1).)*)$/.exec(exprBefore);
  if (bracketNodeMatch) {
    const quote = bracketNodeMatch[1]!;
    const rawPrefix = bracketNodeMatch[2] ?? "";
    const replaceFrom = cursor - bracketNodeMatch[0].length;
    let replaceTo = cursor;
    // Consume matching closing quote + bracket if already right after cursor.
    if (text[replaceTo] === quote && text[replaceTo + 1] === "]") {
      replaceTo += 2;
    }
    return {
      kind: "nodeName",
      prefix: unescapeQuotedString(rawPrefix),
      replaceFrom,
      replaceTo,
      isClosed,
    };
  }

  // 1b. $node.partial...
  const dotNodeMatch = /\$node\.([A-Za-z0-9_]*)$/.exec(exprBefore);
  if (dotNodeMatch) {
    const prefix = dotNodeMatch[1] ?? "";
    const replaceFrom = cursor - dotNodeMatch[0].length;
    return {
      kind: "nodeName",
      prefix,
      replaceFrom,
      replaceTo: cursor,
      isClosed,
    };
  }

  // Outside $node["..."], do not suggest inside string literals.
  if (isInsideStringLiteral(exprBefore)) {
    return null;
  }

  // 2. Field chain ($json, $trigger, $node["X"].json, $node.X.json)
  const chain = parseTrailingFieldChain(exprBefore);
  if (chain) {
    const ctx: SuggestionContext = {
      kind: "field",
      prefix: chain.prefix,
      replaceFrom: cursor - chain.prefix.length,
      replaceTo: cursor,
      isClosed,
      path: chain.segments.filter((s) => s.kind === "key").map((s) => s.key),
      segments: chain.segments,
      rootKind: chain.rootKind,
      dotOffset: exprStart + chain.dotOffsetInExpr,
    };
    if (chain.nodeName !== undefined) {
      ctx.nodeName = chain.nodeName;
    }
    return ctx;
  }

  // 2d. Right after $node["Step"] (or $node["Step"]. / $node["Step"].js) -> offer .json
  const nodeJsonMatch = /\$node\s*\[\s*(["'])((?:\\.|(?!\1).)+)\1\s*\](?:\.([A-Za-z0-9_]*))?$/.exec(
    exprBefore,
  );
  if (nodeJsonMatch) {
    const afterDot = nodeJsonMatch[3];
    const hasDot = afterDot !== undefined;
    const prefix = hasDot ? `.${afterDot}` : "";
    return {
      kind: "nodeJson",
      prefix,
      replaceFrom: cursor - prefix.length,
      replaceTo: cursor,
      isClosed,
      nodeName: unescapeQuotedString(nodeJsonMatch[2]!),
    };
  }

  // 3. Roots and standard functions at word boundary
  const rootMatch = /(?:^|[\s(,[\]{:?!+\-*/%=<>&|])(\$[A-Za-z0-9_]*|[A-Za-z_][A-Za-z0-9_]*|)$/.exec(
    exprBefore,
  );
  if (rootMatch) {
    const prefix = rootMatch[1] ?? "";
    return {
      kind: "root",
      prefix,
      replaceFrom: cursor - prefix.length,
      replaceTo: cursor,
      isClosed,
    };
  }

  return null;
}

export function getSuggestionContext(
  text: string,
  rawCursor: number,
  options?: { jsonStringMode?: boolean },
): SuggestionContext | null {
  if (!options?.jsonStringMode) {
    return getSuggestionContextOnPlainText(text, rawCursor);
  }

  const enclosing = findEnclosingJsonString(text, rawCursor, rawCursor);
  if (!enclosing) {
    return null;
  }

  const decodedCtx = getSuggestionContextOnPlainText(enclosing.decodedText, enclosing.decodedStart);
  if (!decodedCtx) {
    return null;
  }

  const mapOffset = (decodedOffset: number): number => {
    const clamped = Math.max(0, Math.min(decodedOffset, enclosing.decodedToRaw.length - 1));
    return enclosing.decodedToRaw[clamped]!;
  };

  const mapped: SuggestionContext = {
    ...decodedCtx,
    replaceFrom: mapOffset(decodedCtx.replaceFrom),
    replaceTo: mapOffset(decodedCtx.replaceTo),
    jsonStringMode: true,
    jsonStringRawEnd: enclosing.decodedToRaw[enclosing.decodedToRaw.length - 1]!,
  };
  if (decodedCtx.dotOffset !== undefined) {
    mapped.dotOffset = mapOffset(decodedCtx.dotOffset);
  }
  return mapped;
}

function filterAndRank(
  items: readonly ExpressionSuggestion[],
  prefix: string,
): ExpressionSuggestion[] {
  return rankByLabel(items, prefix, (item) => item.label, MAX_EXPRESSION_SUGGESTIONS);
}

function walkStaticShape(
  rootShape: ExpressionFieldShape | null,
  segments: readonly DataPathSegment[],
): ExpressionFieldShape | null {
  let current: ExpressionFieldShape | null = rootShape;
  for (const seg of segments) {
    if (!current || current.type !== "object" || !current.fields) {
      return null;
    }
    if (seg.kind !== "key") {
      // List item fields come from run data only.
      return null;
    }
    const found = current.fields.find((f) => f.name === seg.key);
    current = found ? found.shape : null;
  }
  return current;
}

function walkRunValue(rootValue: unknown, segments: readonly DataPathSegment[]): unknown {
  let current: unknown = rootValue;
  for (const seg of segments) {
    if (seg.kind === "key") {
      if (!isPlainObject(current) || !(seg.key in current)) {
        return undefined;
      }
      current = current[seg.key];
    } else {
      if (!Array.isArray(current) || seg.index < 0 || seg.index >= current.length) {
        return undefined;
      }
      current = current[seg.index];
    }
  }
  return current;
}

function makeFieldSuggestion(name: string, typeLabel: string): ExpressionSuggestion {
  if (IDENTIFIER_PATTERN.test(name)) {
    return {
      label: name,
      detail: typeLabel,
      insertText: name,
      cursorOffset: name.length,
    };
  }
  const bracketed = formatExpressionSegment({ kind: "key", key: name });
  return {
    label: name,
    detail: typeLabel,
    insertText: bracketed,
    cursorOffset: bracketed.length,
    replaceDot: true,
  };
}

export function buildSuggestions(
  context: SuggestionContext,
  sources: SuggestionSources,
): ExpressionSuggestion[] {
  if (context.kind === "root") {
    const fnSuggestions: ExpressionSuggestion[] = sources.functions.map((fn) => ({
      label: fn.name,
      detail: `${fn.signature} — ${fn.description}`,
      insertText: `${fn.name}()`,
      cursorOffset: fn.name.length + 1,
    }));
    return filterAndRank([...ROOT_SUGGESTIONS, ...fnSuggestions], context.prefix);
  }

  if (context.kind === "nodeName") {
    const stepNames =
      sources.staticFields && sources.staticFields.steps.length > 0
        ? Array.from(
            new Set([...sources.staticFields.steps.map((s) => s.name), ...sources.stepNames]),
          )
        : sources.stepNames;
    const nodeSuggestions: ExpressionSuggestion[] = stepNames
      .filter((name) => isInsertableName(name))
      .map((name) => {
        const insertText = `$node["${escapeStepName(name)}"]`;
        return {
          label: name,
          detail: "Step output",
          insertText,
          cursorOffset: insertText.length,
        };
      });
    return filterAndRank(nodeSuggestions, context.prefix);
  }

  if (context.kind === "nodeJson") {
    const jsonSuggestion: ExpressionSuggestion = {
      label: ".json",
      detail: "Output data of this step",
      insertText: ".json",
      cursorOffset: 5,
    };
    return filterAndRank([jsonSuggestion], context.prefix);
  }

  // kind === "field": merge static draft shape + run sample data
  const rootKind: FieldRootKind =
    context.rootKind ?? (context.nodeName !== undefined ? "node" : "json");
  const segments: DataPathSegment[] =
    context.segments ?? (context.path ?? []).map((key) => ({ kind: "key" as const, key }));

  let staticRoot: ExpressionFieldShape | null = null;
  let runRoot: unknown = null;

  if (rootKind === "json") {
    staticRoot = sources.staticFields?.input ?? null;
    runRoot = sources.sampleInput ?? null;
  } else if (rootKind === "trigger") {
    staticRoot = sources.staticFields?.trigger ?? null;
    runRoot = sources.sampleTrigger ?? null;
  } else {
    const stepName = context.nodeName ?? "";
    staticRoot = sources.staticFields?.steps.find((s) => s.name === stepName)?.output ?? null;
    runRoot = sources.sampleOutputsByName?.get(stepName) ?? null;
  }

  const staticTarget = walkStaticShape(staticRoot, segments);
  const runTarget = walkRunValue(runRoot, segments);

  const mergedTypes = new Map<string, string>();
  const runObj = isPlainObject(runTarget) ? runTarget : null;

  if (staticTarget && staticTarget.type === "object" && staticTarget.fields) {
    for (const entry of staticTarget.fields) {
      if (!isInsertableName(entry.name)) {
        continue;
      }
      let typeLabel: string = entry.shape.type;
      if (typeLabel === "any" && runObj && entry.name in runObj) {
        typeLabel = valueTypeLabel(runObj[entry.name]);
      }
      mergedTypes.set(entry.name, typeLabel);
    }
  }

  if (runObj) {
    for (const key of Object.keys(runObj)) {
      if (!isInsertableName(key) || mergedTypes.has(key)) {
        continue;
      }
      mergedTypes.set(key, valueTypeLabel(runObj[key]));
    }
  }

  const fieldSuggestions: ExpressionSuggestion[] = [];
  for (const [name, typeLabel] of mergedTypes.entries()) {
    fieldSuggestions.push(makeFieldSuggestion(name, typeLabel));
  }
  return filterAndRank(fieldSuggestions, context.prefix);
}

export interface AppliedSuggestion {
  text: string;
  cursor: number;
  replaceStart: number;
  replaceEnd: number;
  insertedText: string;
}

export function applySuggestion(
  text: string,
  context: SuggestionContext,
  suggestion: ExpressionSuggestion,
): AppliedSuggestion {
  const replaceStart =
    suggestion.replaceDot && context.dotOffset !== undefined
      ? context.dotOffset
      : context.replaceFrom;

  const tailLimit =
    context.jsonStringMode && context.jsonStringRawEnd !== undefined
      ? context.jsonStringRawEnd
      : text.length;
  const afterWithinScope = text.slice(context.replaceTo, tailLimit);
  const shouldAutoClose = !context.isClosed && afterWithinScope.trim().length === 0;
  const replaceEnd = shouldAutoClose ? tailLimit : context.replaceTo;

  const baseInsert = context.jsonStringMode
    ? escapeForJsonString(suggestion.insertText)
    : suggestion.insertText;
  const cursorDelta = context.jsonStringMode
    ? escapeForJsonString(suggestion.insertText.slice(0, suggestion.cursorOffset)).length
    : suggestion.cursorOffset;

  const insertedText = shouldAutoClose ? `${baseInsert} }}` : baseInsert;
  const before = text.slice(0, replaceStart);
  const after = text.slice(replaceEnd);

  return {
    text: `${before}${insertedText}${after}`,
    cursor: replaceStart + cursorDelta,
    replaceStart,
    replaceEnd,
    insertedText,
  };
}

/**
 * Finds the innermost known function call enclosing `rawCursor` inside `{{ }}` (or inside a JSON
 * string when `jsonStringMode` is true) and computes the 0-based active parameter index.
 */
export function getActiveFunctionCall(
  text: string,
  rawCursor: number,
  functions: readonly ExpressionFunctionInfo[],
  options?: { jsonStringMode?: boolean },
): ActiveFunctionCall | null {
  if (functions.length === 0) {
    return null;
  }

  let scanText = text;
  let scanCursor = Math.max(0, Math.min(rawCursor, text.length));

  if (options?.jsonStringMode) {
    const enclosing = findEnclosingJsonString(text, scanCursor, scanCursor);
    if (!enclosing) {
      return null;
    }
    scanText = enclosing.decodedText;
    scanCursor = enclosing.decodedStart;
  }

  const template = findActiveTemplate(scanText, scanCursor);
  if (!template) {
    return null;
  }

  const exprBefore = scanText.slice(template.exprStart, scanCursor);
  const fnByName = new Map<string, ExpressionFunctionInfo>();
  for (const fn of functions) {
    fnByName.set(fn.name, fn);
  }

  interface Frame {
    kind: "(" | "[" | "{";
    fn: ExpressionFunctionInfo | null;
    argIndex: number;
    callStart: number;
  }

  const stack: Frame[] = [];
  let quote: '"' | "'" | null = null;

  for (let i = 0; i < exprBefore.length; i++) {
    const ch = exprBefore[i]!;
    if (quote !== null) {
      if (ch === "\\") {
        i += 1;
        continue;
      }
      if (ch === quote) {
        quote = null;
      }
      continue;
    }

    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }

    if (ch === "(") {
      const beforeParen = exprBefore.slice(0, i).trimEnd();
      const identMatch = /(?:^|[^A-Za-z0-9_$.])([A-Za-z_][A-Za-z0-9_]*)$/.exec(beforeParen);
      const fnName = identMatch ? identMatch[1]! : null;
      const fn = fnName ? (fnByName.get(fnName) ?? null) : null;
      const callStart = fn && identMatch ? beforeParen.length - fn.name.length : i;
      stack.push({ kind: "(", fn, argIndex: 0, callStart });
      continue;
    }

    if (ch === "[" || ch === "{") {
      stack.push({ kind: ch, fn: null, argIndex: 0, callStart: i });
      continue;
    }

    if (ch === ",") {
      const top = stack[stack.length - 1];
      if (top && top.kind === "(" && top.fn !== null) {
        top.argIndex += 1;
      }
      continue;
    }

    if (ch === ")" || ch === "]" || ch === "}") {
      const expected = ch === ")" ? "(" : ch === "]" ? "[" : "{";
      for (let k = stack.length - 1; k >= 0; k--) {
        if (stack[k]!.kind === expected) {
          stack.length = k;
          break;
        }
      }
    }
  }

  // Find innermost open function call frame
  for (let i = stack.length - 1; i >= 0; i--) {
    const frame = stack[i]!;
    if (frame.kind === "(" && frame.fn !== null) {
      const params = frame.fn.params ?? [];
      let activeParamIndex = frame.argIndex;
      if (params.length > 0 && activeParamIndex >= params.length) {
        const last = params[params.length - 1]!;
        if (last.variadic) {
          activeParamIndex = params.length - 1;
        }
      }
      return {
        fn: frame.fn,
        activeParamIndex,
        callKey: `${template.exprStart}:${frame.callStart}:${frame.fn.name}`,
      };
    }
  }

  return null;
}
