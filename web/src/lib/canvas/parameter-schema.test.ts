import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  collectSchemaSettingsProblems,
  durationMsToSeconds,
  parseDurationSeconds,
  parseParameterSchema,
  validateParameters,
  type DurationSchemaField,
  type ParameterSchema,
} from "@/lib/canvas/parameter-schema";
import type { WorkflowNodeType } from "@/lib/workflow-types";

function loadNodeTypeSchemas(): Map<WorkflowNodeType, ParameterSchema> {
  const filePath = path.resolve(
    process.cwd(),
    "..",
    "backend",
    "app-api",
    "src",
    "test",
    "resources",
    "node-types.json",
  );
  const raw = JSON.parse(fs.readFileSync(filePath, "utf8")) as {
    nodeTypes: Array<{ type: WorkflowNodeType; parameters: unknown }>;
  };
  const map = new Map<WorkflowNodeType, ParameterSchema>();
  for (const entry of raw.nodeTypes) {
    const parsed = parseParameterSchema(entry.parameters);
    if (!parsed) {
      throw new Error(`Failed to parse schema for ${entry.type}`);
    }
    map.set(entry.type, parsed);
  }
  return map;
}

function loadSharedCases(
  fileName: string,
): Array<{ name: string; parameters: Record<string, unknown>; expected: Record<string, string> }> {
  const filePath = path.resolve(
    process.cwd(),
    "..",
    "backend",
    "nodes-core",
    "src",
    "test",
    "resources",
    fileName,
  );
  return JSON.parse(fs.readFileSync(filePath, "utf8")) as Array<{
    name: string;
    parameters: Record<string, unknown>;
    expected: Record<string, string>;
  }>;
}

describe("parameter-schema", () => {
  const schemas = loadNodeTypeSchemas();

  it("parses all five node-types.json schemas and safely rejects unknown shapes", () => {
    expect(Array.from(schemas.keys())).toEqual([
      "manualTrigger",
      "webhookTrigger",
      "set",
      "if",
      "httpRequest",
    ]);
    expect(schemas.get("manualTrigger")!.note).toBe("Runs when you press Run. No settings needed.");
    expect(schemas.get("set")!.fields.map((f) => f.key)).toEqual(["values", "keepInput"]);
    expect(schemas.get("if")!.fields.map((f) => f.key)).toEqual(["path", "operator", "value"]);
    expect(schemas.get("if")!.note).toBe("True goes to the top output, False to the bottom.");
    expect(schemas.get("httpRequest")!.fields.map((f) => f.key)).toEqual([
      "method",
      "url",
      "headers",
      "query",
      "body",
      "timeoutMs",
      "followRedirects",
    ]);

    expect(parseParameterSchema(null)).toBeNull();
    expect(parseParameterSchema("not-an-object")).toBeNull();
    expect(parseParameterSchema({ type: "array" })).toBeNull();
    expect(
      parseParameterSchema({
        type: "object",
        properties: { a: { type: "string", title: "A", "x-flowloom": { widget: "unknown" } } },
        "x-flowloom": { order: ["a"] },
      }),
    ).toBeNull();
    expect(
      parseParameterSchema({
        type: "object",
        properties: {},
        "x-flowloom": { order: ["missing"] },
      }),
    ).toBeNull();
  });

  it("matches every shared case in http-request, set, and if parameter-cases.json", () => {
    const suites: Array<[WorkflowNodeType, string]> = [
      ["httpRequest", "http-request-parameter-cases.json"],
      ["set", "set-parameter-cases.json"],
      ["if", "if-parameter-cases.json"],
    ];

    for (const [nodeType, fileName] of suites) {
      const schema = schemas.get(nodeType)!;
      const cases = loadSharedCases(fileName);
      expect(cases.length).toBeGreaterThanOrEqual(10);
      for (const testCase of cases) {
        expect(
          validateParameters(schema, testCase.parameters),
          `${fileName} — ${testCase.name}`,
        ).toEqual(testCase.expected);
      }
    }
  });

  it("flags unclosed expressions in Set, If, and HTTP request fields and collects problems across nodes", () => {
    expect(
      validateParameters(schemas.get("set")!, {
        values: { greeting: "Hi {{ $json.x" },
        keepInput: true,
      }).values,
    ).toBe("Close the expression with }}");

    expect(
      validateParameters(schemas.get("httpRequest")!, {
        method: "POST",
        url: "https://api.example.com/users/{{ $json.id }}",
        headers: { Authorization: "Bearer {{ $json.tok" },
      }).headers,
    ).toBe("Close the expression with }}");

    expect(
      validateParameters(schemas.get("httpRequest")!, {
        method: "POST",
        url: "https://api.example.com/{{ $json.id }}",
        body: { nested: ["{{ $json.x"] },
      }).body,
    ).toBe("Close the expression with }}");

    const problems = collectSchemaSettingsProblems(
      [
        {
          id: "n1",
          type: "manualTrigger",
          name: "Start",
          parameters: {},
          position: { x: 0, y: 0 },
        },
        {
          id: "n2",
          type: "set",
          name: "Add fields",
          parameters: { values: { score: 80 }, keepInput: true },
          position: { x: 300, y: 0 },
        },
        {
          id: "n3",
          type: "if",
          name: "Check",
          parameters: { path: "", operator: "equals", value: "" },
          position: { x: 600, y: 0 },
        },
      ],
      schemas,
    );
    expect(problems.size).toBe(1);
    expect(problems.get("n3")?.firstMessage).toBe("Enter a field name");
  });

  it("converts duration ms <-> seconds and rejects out-of-range or fractional input", () => {
    const httpSchema = schemas.get("httpRequest")!;
    const durationField = httpSchema.fields.find(
      (f): f is DurationSchemaField => f.kind === "duration",
    )!;

    expect(durationMsToSeconds(15_000, durationField)).toBe("15");
    expect(durationMsToSeconds(undefined, durationField)).toBe("10");
    expect(parseDurationSeconds("12", durationField)).toEqual({ ok: true, ms: 12_000 });
    expect(parseDurationSeconds("0", durationField).ok).toBe(false);
    expect(parseDurationSeconds("31", durationField).ok).toBe(false);
    expect(parseDurationSeconds("2.5", durationField).ok).toBe(false);
  });
});
