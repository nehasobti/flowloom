import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  durationMsToSeconds,
  parseDurationSeconds,
  parseParameterSchema,
  validateParameters,
  type DurationSchemaField,
} from "@/lib/canvas/parameter-schema";
import { dedupeServerParameterErrors } from "@/lib/canvas/step-settings";

export const SAMPLE_HTTP_SCHEMA_JSON = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  type: "object",
  properties: {
    method: {
      type: "string",
      title: "Method",
      enum: ["GET", "POST", "PUT", "PATCH", "DELETE"],
      default: "GET",
      "x-flowloom": {
        widget: "select",
        caseInsensitive: true,
        expressions: false,
        messages: { invalid: "Choose a valid HTTP method" },
      },
    },
    url: {
      type: "string",
      title: "URL",
      default: "",
      "x-flowloom": {
        widget: "text",
        format: "url",
        placeholder: "https://api.example.com/items",
        expressions: true,
        messages: {
          required: "Enter a URL",
          invalidFormat: "Enter a valid http or https URL",
          userInfo: "URL cannot include a username or password",
        },
      },
    },
    headers: {
      type: "object",
      title: "Headers",
      additionalProperties: { type: "string" },
      "x-flowloom": {
        widget: "keyValue",
        expressions: true,
        labels: { row: "header", addButton: "+ Add header" },
        messages: {
          invalidType: "Headers must be key-value pairs",
          emptyKey: "Every header needs a name",
          duplicateKey: "Duplicate header name",
          invalidValue: "Header values must be text",
        },
      },
    },
    query: {
      type: "object",
      title: "Query parameters",
      additionalProperties: { type: ["string", "number", "boolean"] },
      "x-flowloom": {
        widget: "keyValue",
        expressions: true,
        labels: { row: "query", addButton: "+ Add query" },
        messages: {
          invalidType: "Query parameters must be key-value pairs",
          emptyKey: "Every query parameter needs a name",
          duplicateKey: "Duplicate query parameter name",
          invalidValue: "Query values must be text, number, or true/false",
        },
      },
    },
    body: {
      title: "Body (JSON)",
      "x-flowloom": {
        widget: "json",
        placeholder: '{"key": "value"}',
        expressions: true,
        visibleWhen: { field: "method", values: ["POST", "PUT", "PATCH"] },
        messages: {
          invalidJson: "Enter valid JSON",
          hiddenValue: "Body is only allowed for POST, PUT, or PATCH",
        },
      },
    },
    timeoutMs: {
      type: "integer",
      title: "Timeout (seconds)",
      default: 10000,
      minimum: 1,
      maximum: 30000,
      "x-flowloom": {
        widget: "duration",
        unit: "seconds",
        displayMin: 1,
        displayMax: 30,
        expressions: false,
        messages: {
          invalid: "Timeout must be between 1 and 30 seconds",
          inputError: "Enter a whole number from 1 to 30",
        },
      },
    },
    followRedirects: {
      type: "boolean",
      title: "Follow redirects",
      default: true,
      "x-flowloom": {
        widget: "boolean",
        expressions: false,
        messages: { invalid: "Must be true or false" },
      },
    },
  },
  required: ["url"],
  additionalProperties: true,
  "x-flowloom": {
    order: ["method", "url", "headers", "query", "body", "timeoutMs", "followRedirects"],
  },
};

describe("parameter-schema", () => {
  it("parses valid JSON Schema draft 2020-12 and safely rejects unknown shapes", () => {
    const parsed = parseParameterSchema(SAMPLE_HTTP_SCHEMA_JSON);
    expect(parsed).not.toBeNull();
    expect(parsed!.fields.map((f) => f.key)).toEqual([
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

  it("matches every shared case in backend/nodes-core/src/test/resources/http-request-parameter-cases.json", () => {
    const schema = parseParameterSchema(SAMPLE_HTTP_SCHEMA_JSON);
    expect(schema).not.toBeNull();

    const casesPath = path.resolve(
      process.cwd(),
      "..",
      "backend",
      "nodes-core",
      "src",
      "test",
      "resources",
      "http-request-parameter-cases.json",
    );
    const cases = JSON.parse(fs.readFileSync(casesPath, "utf8")) as Array<{
      name: string;
      parameters: Record<string, unknown>;
      expected: Record<string, string>;
    }>;

    expect(cases.length).toBeGreaterThanOrEqual(20);
    for (const testCase of cases) {
      expect(validateParameters(schema!, testCase.parameters), `Case: ${testCase.name}`).toEqual(
        testCase.expected,
      );
    }
  });

  it("converts duration ms <-> seconds and rejects out-of-range or fractional input", () => {
    const schema = parseParameterSchema(SAMPLE_HTTP_SCHEMA_JSON)!;
    const durationField = schema.fields.find(
      (f): f is DurationSchemaField => f.kind === "duration",
    )!;

    expect(durationMsToSeconds(15_000, durationField)).toBe("15");
    expect(durationMsToSeconds(undefined, durationField)).toBe("10");
    expect(parseDurationSeconds("12", durationField)).toEqual({ ok: true, ms: 12_000 });
    expect(parseDurationSeconds("0", durationField).ok).toBe(false);
    expect(parseDurationSeconds("31", durationField).ok).toBe(false);
    expect(parseDurationSeconds("2.5", durationField).ok).toBe(false);
  });

  it("hides server PARAMETER_INVALID errors for steps that already have a browser problem", () => {
    const localProblems = new Map([
      [
        "h1",
        {
          nodeId: "h1",
          nodeName: "HTTP request",
          firstMessage: "Enter a URL",
          fields: { url: "Enter a URL" },
        },
      ],
    ]);

    const serverErrors = [
      { code: "PARAMETER_INVALID", nodeId: "h1", message: "Enter a URL" },
      {
        code: "PARAMETER_INVALID",
        nodeId: "h2",
        message: "Enter a valid http or https URL",
      },
      { code: "UNREACHABLE_NODE", nodeId: "h1", message: "Unreachable" },
    ];

    const deduped = dedupeServerParameterErrors(serverErrors, localProblems);
    expect(deduped).toEqual([
      {
        code: "PARAMETER_INVALID",
        nodeId: "h2",
        message: "Enter a valid http or https URL",
      },
      { code: "UNREACHABLE_NODE", nodeId: "h1", message: "Unreachable" },
    ]);
  });
});
