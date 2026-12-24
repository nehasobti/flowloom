import { describe, expect, it } from "vitest";
import {
  MAX_EXPRESSION_SUGGESTIONS,
  applySuggestion,
  buildSuggestions,
  getActiveFunctionCall,
  getSuggestionContext,
  type SuggestionSources,
} from "@/lib/canvas/expression-suggest";
import type { ExpressionFieldsResponse, ExpressionFunctionInfo } from "@/lib/workflow-types";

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

  it("mixes static draft shapes with run data, handles unusual names and list items, and supports $trigger", () => {
    const staticFields: ExpressionFieldsResponse = {
      input: {
        type: "object",
        open: true,
        fields: [
          { name: "body", shape: { type: "any" } },
          { name: "city", shape: { type: "text" } },
          { name: "first name", shape: { type: "text" } },
          { name: "bad\nkey", shape: { type: "text" } },
        ],
      },
      steps: [
        {
          name: "Tag",
          output: {
            type: "object",
            open: false,
            fields: [
              { name: "0lead", shape: { type: "number" } },
              { name: "first name", shape: { type: "text" } },
            ],
          },
        },
      ],
      trigger: {
        type: "object",
        open: false,
        fields: [
          { name: "body", shape: { type: "any" } },
          { name: "headers", shape: { type: "object", open: true, fields: [] } },
          { name: "query", shape: { type: "object", open: true, fields: [] } },
        ],
      },
    };

    const mixedSources: SuggestionSources = {
      functions: SAMPLE_SOURCES.functions,
      stepNames: ["Tag"],
      staticFields,
      sampleInput: {
        body: { id: 1 },
        city: 999, // draft says text -> draft wins
        "first name": { nested: "ok" },
        items: [{ sku: "A1" }],
        runOnly: true,
      },
      sampleTrigger: { body: { email: "a@b.com" } },
    };

    // Mixed $json. fields: body gets "object" from run because draft was "any"; city keeps "text" from draft;
    // runOnly and items appear from run; bad\nkey is excluded; no duplicates.
    const ctx = getSuggestionContext("{{ $json.", 9)!;
    const list = buildSuggestions(ctx, mixedSources);
    expect(list.map((s) => [s.label, s.detail])).toEqual([
      ["body", "object"],
      ["city", "text"],
      ["first name", "text"],
      ["items", "list"],
      ["runOnly", "boolean"],
    ]);

    // Choosing "first name" replaces the dot -> $json["first name"]
    const firstName = list.find((s) => s.label === "first name")!;
    const applied = applySuggestion(
      "{{ $json. }}",
      getSuggestionContext("{{ $json. }}", 9)!,
      firstName,
    );
    expect(applied.text).toBe('{{ $json["first name"] }}');

    // Continuing after bracketed name and list item [0]
    const afterBracket = getSuggestionContext('{{ $json["first name"].', 23)!;
    expect(buildSuggestions(afterBracket, mixedSources).map((s) => s.label)).toEqual(["nested"]);

    const afterList = getSuggestionContext("{{ $json.items[0].", 18)!;
    expect(buildSuggestions(afterList, mixedSources).map((s) => [s.label, s.detail])).toEqual([
      ["sku", "text"],
    ]);

    // $trigger. works from static shapes + run
    const triggerCtx = getSuggestionContext("{{ $trigger.", 12)!;
    expect(buildSuggestions(triggerCtx, mixedSources).map((s) => [s.label, s.detail])).toEqual([
      ["body", "object"],
      ["headers", "object"],
      ["query", "object"],
    ]);

    // $node.Tag.json. and leading-digit field name
    const nodeCtx = getSuggestionContext("{{ $node.Tag.json.", 18)!;
    const nodeFields = buildSuggestions(nodeCtx, mixedSources);
    expect(nodeFields.map((s) => s.label)).toEqual(["0lead", "first name"]);
    const appliedDigit = applySuggestion(
      "{{ $node.Tag.json. }}",
      getSuggestionContext("{{ $node.Tag.json. }}", 18)!,
      nodeFields[0]!,
    );
    expect(appliedDigit.text).toBe('{{ $node.Tag.json["0lead"] }}');
  });

  it("handles suggestions and JSON escaping inside a JSON body string (point 3 end-to-end)", () => {
    const sources: SuggestionSources = {
      functions: SAMPLE_SOURCES.functions,
      stepNames: ["Tag"],
      staticFields: {
        input: { type: "any" },
        steps: [
          {
            name: "Tag",
            output: {
              type: "object",
              open: false,
              fields: [{ name: "first name", shape: { type: "text" } }],
            },
          },
        ],
        trigger: { type: "any" },
      },
    };

    // Start: {"a":"{{ "} cursor before closing quote
    let body = '{"a":"{{ "}';
    let cursor = body.lastIndexOf('"');

    // 1. Choose $node
    let ctx = getSuggestionContext(body, cursor, { jsonStringMode: true })!;
    let sug = buildSuggestions(ctx, sources).find((s) => s.label === "$node")!;
    let res = applySuggestion(body, ctx, sug);
    body = res.text;
    cursor = res.cursor;
    expect(body).toBe('{"a":"{{ $node }}"}');

    // 2. Type [\" -> choose Tag
    body = `${body.slice(0, cursor)}[\\"${body.slice(cursor)}`;
    cursor += 3;
    ctx = getSuggestionContext(body, cursor, { jsonStringMode: true })!;
    expect(ctx.kind).toBe("nodeName");
    sug = buildSuggestions(ctx, sources).find((s) => s.label === "Tag")!;
    res = applySuggestion(body, ctx, sug);
    body = res.text;
    cursor = res.cursor;
    expect(body).toBe('{"a":"{{ $node[\\"Tag\\"] }}"}');

    // 3. Choose .json
    ctx = getSuggestionContext(body, cursor, { jsonStringMode: true })!;
    expect(ctx.kind).toBe("nodeJson");
    sug = buildSuggestions(ctx, sources)[0]!;
    res = applySuggestion(body, ctx, sug);
    body = res.text;
    cursor = res.cursor;
    expect(body).toBe('{"a":"{{ $node[\\"Tag\\"].json }}"}');

    // 4. Type . -> choose "first name"
    body = `${body.slice(0, cursor)}.${body.slice(cursor)}`;
    cursor += 1;
    ctx = getSuggestionContext(body, cursor, { jsonStringMode: true })!;
    expect(ctx.kind).toBe("field");
    sug = buildSuggestions(ctx, sources).find((s) => s.label === "first name")!;
    res = applySuggestion(body, ctx, sug);
    body = res.text;
    expect(body).toBe('{"a":"{{ $node[\\"Tag\\"].json[\\"first name\\"] }}"}');
    expect(JSON.parse(body)).toEqual({ a: '{{ $node["Tag"].json["first name"] }}' });
  });

  it("finds active function call and parameter index across quotes, inner calls, lists, objects, variadic, and JSON bodies", () => {
    const fns: ExpressionFunctionInfo[] = [
      {
        name: "replace",
        signature: "replace(text: string, search: string, replacement: string) -> string",
        description: "Replaces text.",
        example: "replace('a', 'a', 'b')",
        params: [
          { name: "text", type: "string", optional: false, variadic: false },
          { name: "search", type: "string", optional: false, variadic: false },
          { name: "replacement", type: "string", optional: false, variadic: false },
        ],
      },
      {
        name: "concat",
        signature: "concat(first: array, second: array, ...more: array) -> array",
        description: "Concatenates arrays.",
        example: "concat([1], [2])",
        params: [
          { name: "first", type: "array", optional: false, variadic: false },
          { name: "second", type: "array", optional: false, variadic: false },
          { name: "more", type: "array", optional: true, variadic: true },
        ],
      },
      {
        name: "upper",
        signature: "upper(text: string) -> string",
        description: "Uppercases text.",
        example: "upper('hi')",
        params: [{ name: "text", type: "string", optional: false, variadic: false }],
      },
    ];

    // Ignores commas inside quotes, lists, objects, and completed inner calls
    const expr = '{{ replace("a,b", upper("x"), [1, 2], {k: 1, m: 2}) }}';
    const firstArgPos = expr.indexOf('"a,b"') + 2;
    expect(getActiveFunctionCall(expr, firstArgPos, fns)?.activeParamIndex).toBe(0);

    const innerUpperPos = expr.indexOf('upper("x")') + 7;
    const innerCall = getActiveFunctionCall(expr, innerUpperPos, fns);
    expect(innerCall?.fn.name).toBe("upper");
    expect(innerCall?.activeParamIndex).toBe(0);

    const secondArgPos = expr.indexOf("upper") + 1;
    expect(getActiveFunctionCall(expr, secondArgPos, fns)?.activeParamIndex).toBe(1);

    const thirdArgPos = expr.indexOf("[1, 2]") + 4;
    expect(getActiveFunctionCall(expr, thirdArgPos, fns)?.activeParamIndex).toBe(2);

    // Variadic last param stays highlighted for arg 3, 4, 5...
    const variadicExpr = "{{ concat([1], [2], [3], [4], ) }}";
    const varPos = variadicExpr.indexOf(") }}");
    const varCall = getActiveFunctionCall(variadicExpr, varPos, fns);
    expect(varCall?.fn.name).toBe("concat");
    expect(varCall?.activeParamIndex).toBe(2);

    // Works inside a JSON body string with escaped quotes
    const jsonBody = '{"a":"{{ replace(\\"a,b\\", ) }}"}';
    const jsonPos = jsonBody.indexOf(") }}");
    const jsonCall = getActiveFunctionCall(jsonBody, jsonPos, fns, { jsonStringMode: true });
    expect(jsonCall?.fn.name).toBe("replace");
    expect(jsonCall?.activeParamIndex).toBe(1);
  });
});
