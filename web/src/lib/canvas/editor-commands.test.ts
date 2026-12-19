import { describe, expect, it } from "vitest";
import {
  DUPLICATE_OFFSET_PX,
  PLACEMENT_COLLISION_Y,
  PLACEMENT_STEP_X,
  computeNewNodePosition,
  defaultParametersFor,
  deleteSelectionFromGraph,
  duplicateNodeInGraph,
  edgeIdentityKey,
  tryAutoConnectNewNode,
  uniqueNodeName,
} from "@/lib/canvas/editor-commands";
import type { WorkflowGraph, WorkflowNode } from "@/lib/workflow-types";

describe("editor-commands", () => {
  it("generates unique names with numeric suffixes (case-insensitive)", () => {
    const existing: WorkflowNode[] = [
      { id: "1", type: "set", name: "Set", parameters: {}, position: { x: 0, y: 0 } },
      { id: "2", type: "set", name: "set 2", parameters: {}, position: { x: 0, y: 0 } },
    ];
    expect(uniqueNodeName("Set", existing)).toBe("Set 3");
    expect(uniqueNodeName("If", existing)).toBe("If");
  });

  it("returns the exact default parameters for every node type", () => {
    expect(defaultParametersFor("manualTrigger")).toEqual({});
    expect(defaultParametersFor("webhookTrigger")).toEqual({});
    expect(defaultParametersFor("set")).toEqual({ values: {}, keepInput: true });
    expect(defaultParametersFor("if")).toEqual({ path: "", operator: "equals", value: "" });
    expect(defaultParametersFor("httpRequest")).toEqual({ method: "GET", url: "" });
  });

  it("deletes selected nodes along with all connected edges, and selected edges", () => {
    const graph: WorkflowGraph = {
      nodes: [
        {
          id: "t1",
          type: "manualTrigger",
          name: "Start",
          parameters: {},
          position: { x: 0, y: 0 },
        },
        { id: "s1", type: "set", name: "Set", parameters: {}, position: { x: 200, y: 0 } },
        { id: "s2", type: "set", name: "Set 2", parameters: {}, position: { x: 400, y: 0 } },
      ],
      edges: [
        { source: "t1", sourceOutput: "main", target: "s1" },
        { source: "s1", sourceOutput: "main", target: "s2" },
      ],
    };

    const afterNodeDelete = deleteSelectionFromGraph(graph, ["s1"], []);
    expect(afterNodeDelete.nodes.map((n) => n.id)).toEqual(["t1", "s2"]);
    expect(afterNodeDelete.edges).toEqual([]);

    const afterEdgeDelete = deleteSelectionFromGraph(
      graph,
      [],
      [edgeIdentityKey({ source: "t1", sourceOutput: "main", target: "s1" })],
    );
    expect(afterEdgeDelete.nodes).toHaveLength(3);
    expect(afterEdgeDelete.edges).toEqual([{ source: "s1", sourceOutput: "main", target: "s2" }]);
  });

  it("duplicates a node with cloned parameters, new id, unique name, and +40px offset", () => {
    const graph: WorkflowGraph = {
      nodes: [
        {
          id: "t1",
          type: "manualTrigger",
          name: "Start",
          parameters: {},
          position: { x: 0, y: 0 },
        },
        {
          id: "s1",
          type: "set",
          name: "Set",
          parameters: { values: { a: 1 }, keepInput: true },
          position: { x: 100, y: 200 },
        },
      ],
      edges: [],
    };

    // Cannot duplicate a trigger when a trigger already exists
    expect(duplicateNodeInGraph(graph, "t1", "t2")).toBeNull();

    const duplicated = duplicateNodeInGraph(graph, "s1", "s2");
    expect(duplicated).not.toBeNull();
    expect(duplicated!.node).toEqual({
      id: "s2",
      type: "set",
      name: "Set 2",
      parameters: { values: { a: 1 }, keepInput: true },
      position: { x: 100 + DUPLICATE_OFFSET_PX, y: 200 + DUPLICATE_OFFSET_PX },
    });
    // Mutating copy parameters does not mutate original
    (duplicated!.node.parameters.values as Record<string, number>).a = 99;
    expect((graph.nodes[1]!.parameters.values as Record<string, number>).a).toBe(1);
  });

  it("places new nodes right of selection, right of right-most, or at centre, avoiding overlaps", () => {
    // Empty graph -> snapped viewport centre
    const emptyPos = computeNewNodePosition(
      { nodes: [], edges: [] },
      { selectedNodeId: null, viewportCenter: { x: 153, y: 187 } },
    );
    expect(emptyPos).toEqual({ x: 160, y: 180 });

    const graph: WorkflowGraph = {
      nodes: [
        {
          id: "n1",
          type: "manualTrigger",
          name: "Start",
          parameters: {},
          position: { x: 100, y: 200 },
        },
        { id: "n2", type: "set", name: "Set", parameters: {}, position: { x: 400, y: 200 } },
      ],
      edges: [],
    };

    // No selection -> 300px right of right-most node (n2 at 400, 200)
    expect(
      computeNewNodePosition(graph, {
        selectedNodeId: null,
        viewportCenter: { x: 0, y: 0 },
      }),
    ).toEqual({ x: 400 + PLACEMENT_STEP_X, y: 200 });

    // Selected n1 -> wants (400, 200), which collides with n2 -> moves down 120px to (400, 320)
    expect(
      computeNewNodePosition(graph, {
        selectedNodeId: "n1",
        viewportCenter: { x: 0, y: 0 },
        nodeSizes: new Map([
          ["n1", { width: 216, height: 80 }],
          ["n2", { width: 216, height: 80 }],
        ]),
      }),
    ).toEqual({ x: 400, y: 200 + PLACEMENT_COLLISION_Y });
  });

  it("auto-connects only from selected single-output node with free output, never from If", () => {
    const base: WorkflowGraph = {
      nodes: [
        { id: "s1", type: "set", name: "Set", parameters: {}, position: { x: 0, y: 0 } },
        { id: "if1", type: "if", name: "If", parameters: {}, position: { x: 300, y: 0 } },
        { id: "s2", type: "set", name: "Set 2", parameters: {}, position: { x: 600, y: 0 } },
      ],
      edges: [],
    };

    // Auto-connect from Set -> Set 2
    const fromSet = tryAutoConnectNewNode(base, "s1", "s2");
    expect(fromSet.edges).toEqual([{ source: "s1", sourceOutput: "main", target: "s2" }]);

    // No auto-connect when output is already used
    const alreadyUsed = tryAutoConnectNewNode(fromSet, "s1", "if1");
    expect(alreadyUsed.edges).toHaveLength(1);

    // Never auto-connect from If (true/false)
    const fromIf = tryAutoConnectNewNode(base, "if1", "s2");
    expect(fromIf.edges).toEqual([]);

    // No auto-connect when no node is selected
    const noSelection = tryAutoConnectNewNode(base, null, "s2");
    expect(noSelection.edges).toEqual([]);
  });
});
