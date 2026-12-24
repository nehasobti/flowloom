import { describe, expect, it } from "vitest";
import type { RunDetailResponse } from "@/lib/run-types";
import type { WorkflowGraph } from "@/lib/workflow-types";
import {
  buildExpressionPath,
  buildFieldLevel,
  buildTableRows,
  findUpstreamNodeIds,
  getEarlierStepsWithOutput,
  getLastAttemptByNodeId,
  parseDataFieldPayload,
} from "./data-fields";

describe("data-fields", () => {
  it("formats expression paths for simple identifiers, spaces, dots, quotes, backslashes, leading digits, lists, and earlier steps", () => {
    expect(
      buildExpressionPath("input", [
        { kind: "key", key: "customer" },
        { kind: "key", key: "city" },
      ]),
    ).toBe("$json.customer.city");

    expect(buildExpressionPath("input", [{ kind: "key", key: "first name" }])).toBe(
      '$json["first name"]',
    );

    expect(buildExpressionPath("input", [{ kind: "key", key: "a.b" }])).toBe('$json["a.b"]');

    expect(buildExpressionPath("input", [{ kind: "key", key: 'say "hi" \\ bye' }])).toBe(
      '$json["say \\"hi\\" \\\\ bye"]',
    );

    expect(buildExpressionPath("input", [{ kind: "key", key: "0lead" }])).toBe('$json["0lead"]');

    expect(
      buildExpressionPath("input", [
        { kind: "key", key: "items" },
        { kind: "index", index: 0 },
        { kind: "key", key: "price" },
      ]),
    ).toBe("$json.items[0].price");

    expect(buildExpressionPath("node", [{ kind: "key", key: "id" }], 'Step "1" \\ A')).toBe(
      '$node["Step \\"1\\" \\\\ A"].json.id',
    );
  });

  it("builds lazy field levels for nested objects, lists, null, non-insertable keys, and caps at 200 rows", () => {
    const sample = {
      customer: { city: "Paris", zip: 75001 },
      items: [{ sku: "A1", qty: 2 }],
      emptyList: [],
      emptyObj: {},
      missing: null,
      "first name": "Dana",
      "dot.key": true,
      "bad\nline": "x",
      "close}}braces": "y",
    };

    const root = buildFieldLevel(sample, "input");
    expect(root.hiddenCount).toBe(0);
    expect(root.rows.map((r) => [r.displayName, r.typeLabel, r.expandable, r.insertable])).toEqual([
      ["customer", "object", true, true],
      ["items", "list", true, true],
      ["emptyList", "list", false, true],
      ["emptyObj", "object", false, true],
      ["missing", "null", false, true],
      ["first name", "text", false, true],
      ["dot.key", "boolean", false, true],
      ["bad\nline", "text", false, false],
      ["close}}braces", "text", false, false],
    ]);

    // fieldPath rules: dot inside name is rejected, space is allowed
    expect(root.rows.find((r) => r.displayName === "first name")?.fieldPath).toBe("first name");
    expect(root.rows.find((r) => r.displayName === "dot.key")?.fieldPath).toBeNull();

    // Expanding nested object lazily
    const customerRow = root.rows.find((r) => r.displayName === "customer")!;
    const customerLevel = buildFieldLevel(customerRow.value, "input", customerRow.segments);
    expect(customerLevel.rows.map((r) => [r.displayName, r.expressionPath, r.fieldPath])).toEqual([
      ["city", "$json.customer.city", "customer.city"],
      ["zip", "$json.customer.zip", "customer.zip"],
    ]);

    // Expanding a list shows its first item as [0], then its fields
    const itemsRow = root.rows.find((r) => r.displayName === "items")!;
    const listLevel = buildFieldLevel(itemsRow.value, "input", itemsRow.segments);
    expect(listLevel.rows).toHaveLength(1);
    expect(listLevel.rows[0]!.displayName).toBe("[0]");
    expect(listLevel.rows[0]!.expressionPath).toBe("$json.items[0]");
    expect(listLevel.rows[0]!.fieldPath).toBeNull();
    expect(listLevel.rows[0]!.expandable).toBe(true);

    const itemFields = buildFieldLevel(
      listLevel.rows[0]!.value,
      "input",
      listLevel.rows[0]!.segments,
    );
    expect(itemFields.rows.map((r) => [r.displayName, r.expressionPath, r.fieldPath])).toEqual([
      ["sku", "$json.items[0].sku", null],
      ["qty", "$json.items[0].qty", null],
    ]);

    // More than 200 fields -> capped at 200 with hiddenCount
    const big: Record<string, number> = {};
    for (let i = 0; i < 250; i++) {
      big[`k${i}`] = i;
    }
    const bigLevel = buildFieldLevel(big, "input");
    expect(bigLevel.rows).toHaveLength(200);
    expect(bigLevel.hiddenCount).toBe(50);
  });

  it("builds table rows with compact JSON for objects/lists, 100-char truncation, and 200-row cap", () => {
    const longText = "a".repeat(120);
    const table = buildTableRows(
      {
        name: longText,
        meta: { ok: true },
        tags: ["a", "b"],
        empty: null,
        count: 42,
      },
      "input",
    );
    expect(table.hiddenCount).toBe(0);
    expect(table.rows.map((r) => [r.key, r.formattedValue])).toEqual([
      ["name", `${"a".repeat(100)}…`],
      ["meta", '{"ok":true}'],
      ["tags", '["a","b"]'],
      ["empty", "null"],
      ["count", "42"],
    ]);

    const big: Record<string, number> = {};
    for (let i = 0; i < 215; i++) {
      big[`f${i}`] = i;
    }
    const bigTable = buildTableRows(big, "input");
    expect(bigTable.rows).toHaveLength(200);
    expect(bigTable.hiddenCount).toBe(15);
  });

  it("finds earlier steps through an If with two branches, uses last attempt, and never loops on cycles", () => {
    const graph: WorkflowGraph = {
      nodes: [
        {
          id: "t1",
          type: "manualTrigger",
          name: "Start",
          parameters: {},
          position: { x: 0, y: 0 },
        },
        { id: "if1", type: "if", name: "Big deal?", parameters: {}, position: { x: 100, y: 0 } },
        { id: "vip", type: "set", name: "Mark VIP", parameters: {}, position: { x: 200, y: 0 } },
        { id: "std", type: "set", name: "Mark std", parameters: {}, position: { x: 200, y: 100 } },
        { id: "end", type: "set", name: "Notify", parameters: {}, position: { x: 300, y: 0 } },
      ],
      edges: [
        { source: "t1", sourceOutput: "main", target: "if1" },
        { source: "if1", sourceOutput: "true", target: "vip" },
        { source: "if1", sourceOutput: "false", target: "std" },
        { source: "vip", sourceOutput: "main", target: "end" },
      ],
    };

    const run: RunDetailResponse = {
      id: "run-1",
      workflowId: "wf-1",
      status: "succeeded",
      triggerType: "manual",
      payload: {},
      createdAt: "2026-12-23T10:00:00Z",
      startedAt: "2026-12-23T10:00:00Z",
      finishedAt: "2026-12-23T10:00:02Z",
      error: null,
      nodes: [
        {
          nodeId: "t1",
          name: "Old Start",
          type: "manualTrigger",
          status: "succeeded",
          attempt: 1,
          input: {},
          output: { amount: 250 },
          outputPort: "main",
          error: null,
          startedAt: null,
          finishedAt: null,
        },
        {
          nodeId: "if1",
          name: "Big deal?",
          type: "if",
          status: "succeeded",
          attempt: 1,
          input: { amount: 250 },
          output: { amount: 250 },
          outputPort: "true",
          error: null,
          startedAt: null,
          finishedAt: null,
        },
        {
          nodeId: "vip",
          name: "Mark VIP",
          type: "set",
          status: "failed",
          attempt: 1,
          input: { amount: 250 },
          output: null,
          outputPort: null,
          error: { code: "err", message: "boom" },
          startedAt: null,
          finishedAt: null,
        },
        {
          nodeId: "vip",
          name: "Mark VIP",
          type: "set",
          status: "succeeded",
          attempt: 2,
          input: { amount: 250 },
          output: { tier: "vip" },
          outputPort: "main",
          error: null,
          startedAt: null,
          finishedAt: null,
        },
      ],
    };

    const last = getLastAttemptByNodeId(run);
    expect(last.get("vip")?.attempt).toBe(2);
    expect(last.get("vip")?.output).toEqual({ tier: "vip" });

    // For "end" (connected from vip): upstream are t1, if1, vip (not std, not end)
    const earlier = getEarlierStepsWithOutput(graph, "end", run);
    expect(earlier.map((s) => s.name)).toEqual(["Start", "Big deal?", "Mark VIP"]);
    expect(earlier[2]!.output).toEqual({ tier: "vip" });

    // For "std" (other branch of If): upstream are t1, if1 (not vip)
    const earlierStd = getEarlierStepsWithOutput(graph, "std", run);
    expect(earlierStd.map((s) => s.name)).toEqual(["Start", "Big deal?"]);

    // Cycle safety: A -> B -> A must terminate and exclude self
    const cyclicGraph: WorkflowGraph = {
      nodes: [
        { id: "a", type: "set", name: "A", parameters: {}, position: { x: 0, y: 0 } },
        { id: "b", type: "set", name: "B", parameters: {}, position: { x: 100, y: 0 } },
      ],
      edges: [
        { source: "a", sourceOutput: "main", target: "b" },
        { source: "b", sourceOutput: "main", target: "a" },
      ],
    };
    expect(Array.from(findUpstreamNodeIds(cyclicGraph, "a"))).toEqual(["b"]);
  });

  it("parses valid drag payloads and rejects malformed ones", () => {
    const valid = parseDataFieldPayload(
      JSON.stringify({
        expressionPath: "$json.customer.city",
        source: "input",
        fieldPath: "customer.city",
      }),
    );
    expect(valid).toEqual({
      expressionPath: "$json.customer.city",
      source: "input",
      fieldPath: "customer.city",
    });
    expect(parseDataFieldPayload("")).toBeNull();
    expect(parseDataFieldPayload("{bad")).toBeNull();
    expect(parseDataFieldPayload(JSON.stringify({ expressionPath: 123 }))).toBeNull();
  });
});
