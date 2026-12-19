import { describe, expect, it } from "vitest";
import {
  collectSettingsProblems,
  containsExpression,
  formatValueForInput,
  hasUnclosedExpression,
  inferValueKind,
  isSingleExpression,
  parseTimeoutSeconds,
  parseTypedValue,
  renameNodeInGraph,
  timeoutMsToSeconds,
  updateNodeParameters,
  validateNodeName,
  validateStepSettings,
} from "@/lib/canvas/step-settings";
import type { WorkflowGraph } from "@/lib/workflow-types";

const SAMPLE_GRAPH: WorkflowGraph = {
  nodes: [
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
  ],
  edges: [{ source: "n1", sourceOutput: "main", target: "n2" }],
};

describe("step-settings", () => {
  it("renames and updates node parameters immutably", () => {
    const renamed = renameNodeInGraph(SAMPLE_GRAPH, "n2", "  Score step  ");
    expect(renamed.nodes[1]?.name).toBe("Score step");
    expect(SAMPLE_GRAPH.nodes[1]?.name).toBe("Add fields");

    const updated = updateNodeParameters(SAMPLE_GRAPH, "n2", {
      values: { tier: "vip" },
      keepInput: false,
    });
    expect(updated.nodes[1]?.parameters).toEqual({ values: { tier: "vip" }, keepInput: false });
    expect(updated.nodes[0]?.parameters).toEqual({});
  });

  it("validates node names (non-blank, max 100 code points, case-insensitive unique)", () => {
    expect(validateNodeName("   ", "n2", SAMPLE_GRAPH.nodes)).toBe("Give this step a name");
    expect(validateNodeName("😀".repeat(100), "n2", SAMPLE_GRAPH.nodes)).toBeNull();
    expect(validateNodeName("😀".repeat(101), "n2", SAMPLE_GRAPH.nodes)).toBe(
      "Use 100 characters or fewer",
    );
    expect(validateNodeName("start", "n2", SAMPLE_GRAPH.nodes)).toBe(
      "Another step already uses this name",
    );
    expect(validateNodeName("Add fields", "n2", SAMPLE_GRAPH.nodes)).toBeNull();
  });

  it("infers value types, parses typed values, and converts timeout seconds <-> ms", () => {
    expect(inferValueKind("hi")).toBe("text");
    expect(inferValueKind(42)).toBe("number");
    expect(inferValueKind(false)).toBe("boolean");

    expect(formatValueForInput(true, "boolean")).toBe("true");
    expect(formatValueForInput(42, "number")).toBe("42");
    expect(formatValueForInput("abc", "text")).toBe("abc");

    expect(parseTypedValue("42.5", "number")).toEqual({ ok: true, value: 42.5 });
    expect(parseTypedValue("abc", "number")).toEqual({ ok: false, error: "Enter a number" });
    expect(parseTypedValue("true", "boolean")).toEqual({ ok: true, value: true });
    expect(parseTypedValue("hello", "text")).toEqual({ ok: true, value: "hello" });

    expect(timeoutMsToSeconds(15_000)).toBe("15");
    expect(timeoutMsToSeconds(undefined)).toBe("10");
    expect(parseTimeoutSeconds("12")).toEqual({ ok: true, timeoutMs: 12_000 });
    expect(parseTimeoutSeconds("0").ok).toBe(false);
    expect(parseTimeoutSeconds("31").ok).toBe(false);
    expect(parseTimeoutSeconds("2.5").ok).toBe(false);
  });

  it("validates trigger and Set settings", () => {
    expect(validateStepSettings("manualTrigger", {})).toEqual({});
    expect(validateStepSettings("webhookTrigger", {})).toEqual({});

    expect(validateStepSettings("set", { values: {}, keepInput: true })).toEqual({
      values: "Add at least one value",
    });
    expect(validateStepSettings("set", { values: { "  ": "x" }, keepInput: true })).toEqual({
      values: "Every value needs a key",
    });
    expect(validateStepSettings("set", { values: { a: 1 }, keepInput: "yes" })).toEqual({
      keepInput: "Must be true or false",
    });
    expect(validateStepSettings("set", { values: { score: 80 }, keepInput: true })).toEqual({});
  });

  it("validates If settings (path segments, operators, numeric comparisons, exists)", () => {
    expect(validateStepSettings("if", { path: "", operator: "equals", value: "a" }).path).toBe(
      "Enter a field name",
    );
    expect(
      validateStepSettings("if", { path: "lead..score", operator: "equals", value: 1 }).path,
    ).toBe("Remove empty dots in the field path");
    expect(
      validateStepSettings("if", { path: "score", operator: "bogus", value: 1 }).operator,
    ).toBe("Choose a condition");
    expect(
      validateStepSettings("if", { path: "score", operator: "greaterThan", value: "50" }).value,
    ).toBe("Enter a number");
    expect(validateStepSettings("if", { path: "score", operator: "lessThan", value: 50 })).toEqual(
      {},
    );
    expect(validateStepSettings("if", { path: "lead.email", operator: "exists" })).toEqual({});
    expect(validateStepSettings("if", { path: "lead.email", operator: "notExists" })).toEqual({});
  });

  it("validates HTTP request settings (method, url, credentials, headers, query, body, timeout, redirects)", () => {
    expect(validateStepSettings("httpRequest", { method: "GET", url: "" }).url).toBe("Enter a URL");
    expect(validateStepSettings("httpRequest", { method: "GET", url: "not a url" }).url).toBe(
      "Enter a valid http or https URL",
    );
    expect(
      validateStepSettings("httpRequest", { method: "GET", url: "ftp://example.com" }).url,
    ).toBe("Enter a valid http or https URL");
    expect(
      validateStepSettings("httpRequest", {
        method: "GET",
        url: "https://user:pass@example.com/api",
      }).url,
    ).toBe("URL cannot include a username or password");
    expect(
      validateStepSettings("httpRequest", {
        method: "GET",
        url: "https://example.com",
        body: { a: 1 },
      }).body,
    ).toBe("Body is only allowed for POST, PUT, or PATCH");
    expect(
      validateStepSettings("httpRequest", {
        method: "POST",
        url: "https://example.com",
        headers: { "": "val" },
      }).headers,
    ).toBe("Every header needs a name");
    expect(
      validateStepSettings("httpRequest", {
        method: "POST",
        url: "https://example.com",
        query: { " ": "1" },
      }).query,
    ).toBe("Every query parameter needs a name");
    expect(
      validateStepSettings("httpRequest", {
        method: "POST",
        url: "https://example.com",
        timeoutMs: 31_000,
      }).timeoutMs,
    ).toBe("Timeout must be between 1 and 30 seconds");
    expect(
      validateStepSettings("httpRequest", {
        method: "POST",
        url: "https://example.com",
        headers: { Accept: "application/json" },
        query: { page: "1" },
        body: { ok: true },
        timeoutMs: 10_000,
        followRedirects: true,
      }),
    ).toEqual({});
  });

  it("collects settings problems across nodes", () => {
    const problems = collectSettingsProblems([
      ...SAMPLE_GRAPH.nodes,
      {
        id: "n3",
        type: "if",
        name: "Check",
        parameters: { path: "", operator: "equals", value: "" },
        position: { x: 600, y: 0 },
      },
    ]);
    expect(problems.size).toBe(1);
    expect(problems.get("n3")?.firstMessage).toBe("Enter a field name");
  });

  it("detects expressions, single expressions, and unclosed expressions", () => {
    expect(containsExpression("Hi {{ $json.name }}")).toBe(true);
    expect(containsExpression("plain text")).toBe(false);
    expect(containsExpression("Hi {{ $json.name")).toBe(false);

    expect(isSingleExpression("{{ $json.amount * 2 }}")).toBe(true);
    expect(isSingleExpression("  {{ { a: 1 } }}  ")).toBe(true);
    expect(isSingleExpression("Hi {{ $json.amount }}")).toBe(false);
    expect(isSingleExpression("{{ a }} {{ b }}")).toBe(false);
    expect(isSingleExpression("{{ }}")).toBe(false);

    expect(hasUnclosedExpression("Hi {{ $json.x")).toBe(true);
    expect(hasUnclosedExpression("{{ $json.a }} and {{ $json.b")).toBe(true);
    expect(hasUnclosedExpression("{{ { a: { b: 1 } } }}")).toBe(false);
    expect(hasUnclosedExpression('{{ "}}" }}')).toBe(false);
    expect(hasUnclosedExpression("plain")).toBe(false);
  });

  it("allows single expression in number fields and rejects unclosed expressions", () => {
    expect(parseTypedValue("{{ $json.amount * 2 }}", "number")).toEqual({
      ok: true,
      value: "{{ $json.amount * 2 }}",
    });
    expect(parseTypedValue("Hi {{ $json.x", "text")).toEqual({
      ok: false,
      error: "Close the expression with }}",
    });
    expect(parseTypedValue("{{ $json.x", "number")).toEqual({
      ok: false,
      error: "Close the expression with }}",
    });

    expect(
      validateStepSettings("if", {
        path: "score",
        operator: "greaterThan",
        value: "{{ $json.threshold }}",
      }),
    ).toEqual({});
    expect(
      validateStepSettings("set", {
        values: { greeting: "Hi {{ $json.x" },
        keepInput: true,
      }).values,
    ).toBe("Close the expression with }}");
    expect(
      validateStepSettings("httpRequest", {
        method: "POST",
        url: "https://api.example.com/users/{{ $json.id }}",
        headers: { Authorization: "Bearer {{ $json.tok" },
      }).headers,
    ).toBe("Close the expression with }}");
    expect(
      validateStepSettings("httpRequest", {
        method: "POST",
        url: "https://api.example.com/{{ $json.id }}",
        body: { nested: ["{{ $json.x"] },
      }).body,
    ).toBe("Close the expression with }}");
  });
});
