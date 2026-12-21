import { describe, expect, it } from "vitest";
import {
  MAX_EXPRESSION_SUGGESTIONS,
  applySuggestion,
  buildSuggestions,
  getSuggestionContext,
  type SuggestionSources,
} from "@/lib/canvas/expression-suggest";

const SAMPLE_SOURCES: SuggestionSources = {
  functions: [
    {
      name: "upper",
      signature: "upper(text: string) -> string",
      description: "Converts text to uppercase.",
      example: "upper('hi')",
    },
    {
      name: "lower",
      signature: "lower(text: string) -> string",
      description: "Converts text to lowercase.",
      example: "lower('HI')",
    },
    {
      name: "groupBy",
      signature: "groupBy(items: array, keyFn: lambda(2)) -> object",
      description: "Groups items by key.",
      example: "groupBy(items, x => x.type)",
    },
  ],
  stepNames: ["Manual trigger", 'Step "A" \\ 1', "Enrich"],
  sampleInput: {
    name: "Dana",
    amount: 250,
    customer: {
      city: "Pune",
      vip: true,
    },
  },
  sampleOutputsByName: new Map([
    ["Manual trigger", { name: "Dana", customer: { city: "Pune" } }],
    ['Step "A" \\ 1', { score: 99 }],
  ]),
};

describe("expression-suggest", () => {
  it("returns null when cursor is outside {{ }} or between two templates", () => {
    expect(getSuggestionContext("Hello world", 5)).toBeNull();
    expect(getSuggestionContext("Hi {{ $json.name }}!", 2)).toBeNull();
    expect(getSuggestionContext("Hi {{ $json.name }}!", 20)).toBeNull();
    expect(getSuggestionContext("{{ $json.a }} middle {{ $json.b }}", 16)).toBeNull();
  });

  it("handles two templates in one field and picks the active template", () => {
    const text = "{{ $json.a }} and {{ up }}";
    const ctx = getSuggestionContext(text, 23);
    expect(ctx).toEqual({
      kind: "root",
      prefix: "up",
      replaceFrom: 21,
      replaceTo: 23,
      isClosed: true,
    });
  });

  it("ranks prefix matches before contains matches and caps at 20", () => {
    const ctx = getSuggestionContext("Hi {{ up", 8);
    expect(ctx).not.toBeNull();
    const list = buildSuggestions(ctx!, SAMPLE_SOURCES);
    expect(list.map((s) => s.label)).toEqual(["upper", "groupBy"]);
    expect(list[0]!.insertText).toBe("upper()");
    expect(list[0]!.cursorOffset).toBe(6);

    const manyFunctions = Array.from({ length: 30 }, (_, i) => ({
      name: `fn${i}`,
      signature: `fn${i}() -> any`,
      description: "desc",
      example: `fn${i}()`,
    }));
    const emptyCtx = getSuggestionContext("{{ ", 3)!;
    const capped = buildSuggestions(emptyCtx, {
      ...SAMPLE_SOURCES,
      functions: manyFunctions,
    });
    expect(capped).toHaveLength(MAX_EXPRESSION_SUGGESTIONS);
  });

  it("inserts function with cursor between parentheses and auto-closes unclosed {{", () => {
    const unclosed = "Hi {{ up";
    const ctx = getSuggestionContext(unclosed, unclosed.length)!;
    const upper = buildSuggestions(ctx, SAMPLE_SOURCES)[0]!;
    const applied = applySuggestion(unclosed, ctx, upper);
    expect(applied.text).toBe("Hi {{ upper() }}");
    expect(applied.cursor).toBe("Hi {{ upper(".length);

    const closed = "Hi {{ up }}";
    const closedCtx = getSuggestionContext(closed, 8)!;
    const closedApplied = applySuggestion(closed, closedCtx, upper);
    expect(closedApplied.text).toBe("Hi {{ upper() }}");
    expect(closedApplied.cursor).toBe("Hi {{ upper(".length);
  });

  it('suggests step names for $node[" and $node. and escapes quotes and backslashes', () => {
    const bracketCtx = getSuggestionContext('{{ $node["St', 12)!;
    expect(bracketCtx.kind).toBe("nodeName");
    expect(bracketCtx.prefix).toBe("St");
    const bracketList = buildSuggestions(bracketCtx, SAMPLE_SOURCES);
    expect(bracketList.map((s) => s.label)).toEqual(['Step "A" \\ 1']);
    const applied = applySuggestion('{{ $node["St', bracketCtx, bracketList[0]!);
    expect(applied.text).toBe('{{ $node["Step \\"A\\" \\\\ 1"] }}');

    const dotCtx = getSuggestionContext("{{ $node.Man", 12)!;
    expect(dotCtx.kind).toBe("nodeName");
    const dotList = buildSuggestions(dotCtx, SAMPLE_SOURCES);
    expect(dotList[0]!.label).toBe("Manual trigger");
    expect(applySuggestion("{{ $node.Man", dotCtx, dotList[0]!).text).toBe(
      '{{ $node["Manual trigger"] }}',
    );
  });

  it("offers .json right after inserting a step name instead of functions", () => {
    const text = '{{ $node["Manual trigger"] }}';
    const cursorAfterBracket = '{{ $node["Manual trigger"]'.length;
    const ctx = getSuggestionContext(text, cursorAfterBracket)!;
    expect(ctx.kind).toBe("nodeJson");
    const list = buildSuggestions(ctx, SAMPLE_SOURCES);
    expect(list.map((s) => s.label)).toEqual([".json"]);

    const applied = applySuggestion(text, ctx, list[0]!);
    expect(applied.text).toBe('{{ $node["Manual trigger"].json }}');
    expect(applied.cursor).toBe('{{ $node["Manual trigger"].json'.length);
  });

  it("suggests top-level and nested fields from $json and $node outputs without leaking values", () => {
    const topCtx = getSuggestionContext("{{ $json.", 9)!;
    expect(topCtx.kind).toBe("field");
    expect(topCtx.path).toEqual([]);
    const topFields = buildSuggestions(topCtx, SAMPLE_SOURCES);
    expect(topFields.map((f) => f.label)).toEqual(["name", "amount", "customer"]);
    expect(topFields.every((f) => !f.detail.includes("Dana"))).toBe(true);

    const nestedCtx = getSuggestionContext("{{ $json.customer.", 18)!;
    expect(nestedCtx.path).toEqual(["customer"]);
    expect(buildSuggestions(nestedCtx, SAMPLE_SOURCES).map((f) => f.label)).toEqual([
      "city",
      "vip",
    ]);

    const nodeFieldCtx = getSuggestionContext('{{ $node["Manual trigger"].json.customer.', 41)!;
    expect(nodeFieldCtx.nodeName).toBe("Manual trigger");
    expect(nodeFieldCtx.path).toEqual(["customer"]);
    expect(buildSuggestions(nodeFieldCtx, SAMPLE_SOURCES).map((f) => f.label)).toEqual(["city"]);
  });

  it("returns no field suggestions when no run data is open while keeping roots, steps, and functions", () => {
    const noRunSources: SuggestionSources = {
      functions: SAMPLE_SOURCES.functions,
      stepNames: SAMPLE_SOURCES.stepNames,
      sampleInput: null,
      sampleOutputsByName: null,
    };

    expect(buildSuggestions(getSuggestionContext("{{ $json.", 9)!, noRunSources)).toEqual([]);
    expect(buildSuggestions(getSuggestionContext("{{ ", 3)!, noRunSources).length).toBeGreaterThan(
      0,
    );
    expect(buildSuggestions(getSuggestionContext('{{ $node["', 10)!, noRunSources)).toHaveLength(3);
  });
});
