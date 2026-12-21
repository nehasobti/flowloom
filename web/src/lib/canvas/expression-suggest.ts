import type { ExpressionFunctionInfo } from "@/lib/workflow-types";

export const MAX_EXPRESSION_SUGGESTIONS = 20;

export type SuggestionKind = "root" | "nodeName" | "nodeJson" | "field";

export interface SuggestionContext {
  kind: SuggestionKind;
  prefix: string;
  replaceFrom: number;
  replaceTo: number;
  isClosed: boolean;
  path?: string[];
  nodeName?: string;
}

export interface ExpressionSuggestion {
  label: string;
  detail: string;
  insertText: string;
  cursorOffset: number;
}

export interface SuggestionSources {
  functions: readonly ExpressionFunctionInfo[];
  stepNames: readonly string[];
  sampleInput?: Record<string, unknown> | null;
  sampleOutputsByName?: ReadonlyMap<string, Record<string, unknown>> | null;
}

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

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function sampleTypeLabel(value: unknown): string {
  if (value === null) {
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
      return "value";
  }
}

export function getSuggestionContext(text: string, rawCursor: number): SuggestionContext | null {
  const cursor = Math.max(0, Math.min(rawCursor, text.length));

  let scanPos = 0;
  let exprStart = -1;
  let closeIdx = -1;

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
    exprStart = openIdx + 2;
    closeIdx = foundClose;
    break;
  }

  if (exprStart < 0) {
    return null;
  }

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

  // 2a. $node["Step"].json(.nested)*.partial
  const bracketNodeFieldMatch =
    /\$node\s*\[\s*(["'])((?:\\.|(?!\1).)+)\1\s*\]\s*\.json((?:\.[A-Za-z_$][A-Za-z0-9_$]*)*)\.([A-Za-z0-9_$]*)$/.exec(
      exprBefore,
    );
  if (bracketNodeFieldMatch) {
    const nodeName = unescapeQuotedString(bracketNodeFieldMatch[2]!);
    const chain = bracketNodeFieldMatch[3] ?? "";
    const prefix = bracketNodeFieldMatch[4] ?? "";
    const path = chain.length > 0 ? chain.slice(1).split(".") : [];
    return {
      kind: "field",
      prefix,
      replaceFrom: cursor - prefix.length,
      replaceTo: cursor,
      isClosed,
      nodeName,
      path,
    };
  }

  // 2b. $node.Step.json(.nested)*.partial
  const dotNodeFieldMatch =
    /\$node\.([A-Za-z_][A-Za-z0-9_]*)\.json((?:\.[A-Za-z_$][A-Za-z0-9_$]*)*)\.([A-Za-z0-9_$]*)$/.exec(
      exprBefore,
    );
  if (dotNodeFieldMatch) {
    const nodeName = dotNodeFieldMatch[1]!;
    const chain = dotNodeFieldMatch[2] ?? "";
    const prefix = dotNodeFieldMatch[3] ?? "";
    const path = chain.length > 0 ? chain.slice(1).split(".") : [];
    return {
      kind: "field",
      prefix,
      replaceFrom: cursor - prefix.length,
      replaceTo: cursor,
      isClosed,
      nodeName,
      path,
    };
  }

  // 2c. $json(.nested)*.partial
  const jsonFieldMatch = /\$json((?:\.[A-Za-z_$][A-Za-z0-9_$]*)*)\.([A-Za-z0-9_$]*)$/.exec(
    exprBefore,
  );
  if (jsonFieldMatch) {
    const chain = jsonFieldMatch[1] ?? "";
    const prefix = jsonFieldMatch[2] ?? "";
    const path = chain.length > 0 ? chain.slice(1).split(".") : [];
    return {
      kind: "field",
      prefix,
      replaceFrom: cursor - prefix.length,
      replaceTo: cursor,
      isClosed,
      path,
    };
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

function filterAndRank(
  items: readonly ExpressionSuggestion[],
  prefix: string,
): ExpressionSuggestion[] {
  const query = prefix.trim().toLowerCase();
  if (query.length === 0) {
    return items.slice(0, MAX_EXPRESSION_SUGGESTIONS);
  }
  const startsWith: ExpressionSuggestion[] = [];
  const contains: ExpressionSuggestion[] = [];
  for (const item of items) {
    const lower = item.label.toLowerCase();
    if (lower.startsWith(query)) {
      startsWith.push(item);
    } else if (lower.includes(query)) {
      contains.push(item);
    }
  }
  return [...startsWith, ...contains].slice(0, MAX_EXPRESSION_SUGGESTIONS);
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
    const nodeSuggestions: ExpressionSuggestion[] = sources.stepNames.map((name) => {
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

  // kind === "field"
  let current: unknown =
    context.nodeName !== undefined
      ? (sources.sampleOutputsByName?.get(context.nodeName) ?? null)
      : (sources.sampleInput ?? null);

  for (const segment of context.path ?? []) {
    if (!isPlainObject(current)) {
      return [];
    }
    current = current[segment];
  }

  if (!isPlainObject(current)) {
    return [];
  }

  const fieldSuggestions: ExpressionSuggestion[] = Object.keys(current).map((key) => ({
    label: key,
    detail: sampleTypeLabel(current[key]),
    insertText: key,
    cursorOffset: key.length,
  }));
  return filterAndRank(fieldSuggestions, context.prefix);
}

export function applySuggestion(
  text: string,
  context: SuggestionContext,
  suggestion: ExpressionSuggestion,
): { text: string; cursor: number } {
  const before = text.slice(0, context.replaceFrom);
  const after = text.slice(context.replaceTo);
  const shouldAutoClose = !context.isClosed && after.trim().length === 0;
  const suffix = shouldAutoClose ? " }}" : after;
  return {
    text: `${before}${suggestion.insertText}${suffix}`,
    cursor: context.replaceFrom + suggestion.cursorOffset,
  };
}
