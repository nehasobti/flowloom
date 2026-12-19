import { describe, expect, it } from "vitest";
import { canConnect, isValidGraphConnection } from "@/lib/canvas/connection-rules";
import type { WorkflowGraph } from "@/lib/workflow-types";

function sampleGraph(): WorkflowGraph {
  return {
    nodes: [
      {
        id: "t1",
        type: "manualTrigger",
        name: "Manual trigger",
        parameters: {},
        position: { x: 0, y: 0 },
      },
      {
        id: "s1",
        type: "set",
        name: "Set",
        parameters: { values: {}, keepInput: true },
        position: { x: 240, y: 0 },
      },
      {
        id: "if1",
        type: "if",
        name: "If",
        parameters: { path: "", operator: "equals", value: "" },
        position: { x: 480, y: 0 },
      },
      {
        id: "s2",
        type: "set",
        name: "Set 2",
        parameters: { values: {}, keepInput: true },
        position: { x: 720, y: 0 },
      },
    ],
    edges: [
      { source: "t1", sourceOutput: "main", target: "s1" },
      { source: "s1", sourceOutput: "main", target: "if1" },
    ],
  };
}

describe("connection-rules", () => {
  it("accepts a valid connection from If true port to an unconnected node", () => {
    const graph = sampleGraph();
    expect(canConnect(graph, { source: "if1", sourceOutput: "true", target: "s2" })).toEqual({
      valid: true,
    });
    expect(
      isValidGraphConnection(graph, { source: "if1", sourceOutput: "false", target: "s2" }),
    ).toBe(true);
  });

  it("rejects an edge into a trigger", () => {
    const graph = sampleGraph();
    expect(canConnect(graph, { source: "s2", sourceOutput: "main", target: "t1" })).toEqual({
      valid: false,
      reason: "edge_into_trigger",
    });
  });

  it("rejects a self loop", () => {
    const graph = sampleGraph();
    expect(canConnect(graph, { source: "s2", sourceOutput: "main", target: "s2" })).toEqual({
      valid: false,
      reason: "self_loop",
    });
  });

  it("rejects a duplicate edge", () => {
    const graph = sampleGraph();
    expect(canConnect(graph, { source: "t1", sourceOutput: "main", target: "s1" })).toEqual({
      valid: false,
      reason: "duplicate_edge",
    });
  });

  it("rejects a second incoming edge on a node (TOO_MANY_INPUTS)", () => {
    const graph = sampleGraph();
    expect(canConnect(graph, { source: "s2", sourceOutput: "main", target: "if1" })).toEqual({
      valid: false,
      reason: "too_many_inputs",
    });
  });

  it("rejects an edge that creates a cycle", () => {
    const graph: WorkflowGraph = {
      nodes: [
        { id: "a", type: "set", name: "A", parameters: {}, position: { x: 0, y: 0 } },
        { id: "b", type: "set", name: "B", parameters: {}, position: { x: 200, y: 0 } },
        { id: "c", type: "set", name: "C", parameters: {}, position: { x: 400, y: 0 } },
      ],
      edges: [
        { source: "a", sourceOutput: "main", target: "b" },
        { source: "b", sourceOutput: "main", target: "c" },
      ],
    };
    expect(canConnect(graph, { source: "c", sourceOutput: "main", target: "a" })).toEqual({
      valid: false,
      reason: "cycle",
    });
  });
});
