import { describe, expect, it } from "vitest";
import { dedupeServerNodeErrors, validateNodeName } from "@/lib/canvas/step-settings";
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

  it("hides server PARAMETER_INVALID, EXPRESSION_INVALID, and EXPRESSION_TYPE_ERROR when browser already reports a problem for that step, without hiding structural errors", () => {
    const localProblems = new Map([
      [
        "s1",
        {
          nodeId: "s1",
          nodeName: "Set",
          firstMessage: "Close the expression with }}",
          fields: { values: "Close the expression with }}" },
        },
      ],
    ]);

    const serverErrors = [
      { code: "PARAMETER_INVALID", nodeId: "s1", message: "Bad param" },
      { code: "EXPRESSION_INVALID", nodeId: "s1", message: "Unclosed expression" },
      { code: "EXPRESSION_TYPE_ERROR", nodeId: "s1", message: "Unknown field" },
      { code: "UNREACHABLE_NODE", nodeId: "s1", message: "Not connected" },
      { code: "PARAMETER_INVALID", nodeId: "h1", message: "Enter a valid http or https URL" },
    ];

    expect(dedupeServerNodeErrors(serverErrors, localProblems)).toEqual([
      { code: "UNREACHABLE_NODE", nodeId: "s1", message: "Not connected" },
      { code: "PARAMETER_INVALID", nodeId: "h1", message: "Enter a valid http or https URL" },
    ]);
  });
});
