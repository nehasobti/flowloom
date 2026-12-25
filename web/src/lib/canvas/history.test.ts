import { describe, expect, it } from "vitest";
import { edgeIdentityKey } from "@/lib/canvas/editor-commands";
import {
  AddEdgeCommand,
  AddNodesCommand,
  BatchCommand,
  EMPTY_HISTORY,
  MAX_HISTORY_STEPS,
  MoveNodesCommand,
  ReplaceGraphCommand,
  UpdateStepCommand,
  deleteSelectionCommand,
  pushHistory,
  redoHistory,
  removeEdgesCommand,
  removeNodesCommand,
  renameStepCommand,
  undoHistory,
} from "@/lib/canvas/history";
import type { WorkflowGraph, WorkflowNode } from "@/lib/workflow-types";

function sampleGraph(): WorkflowGraph {
  return {
    nodes: [
      {
        id: "t1",
        type: "manualTrigger",
        name: "Manual trigger",
        parameters: {},
        position: { x: 40, y: 100 },
      },
      {
        id: "s1",
        type: "set",
        name: "Set",
        parameters: { values: { tier: "vip", score: 10 }, keepInput: true },
        position: { x: 340, y: 100 },
      },
      {
        id: "s2",
        type: "set",
        name: "Set 2",
        parameters: { values: { done: true }, keepInput: false },
        position: { x: 640, y: 100 },
      },
    ],
    edges: [
      { source: "t1", sourceOutput: "main", target: "s1" },
      { source: "s1", sourceOutput: "main", target: "s2" },
    ],
  };
}

describe("history commands", () => {
  it("AddNodesCommand apply then invert restores the exact original graph", () => {
    const initial = sampleGraph();
    const added: WorkflowNode = {
      id: "h1",
      type: "httpRequest",
      name: "HTTP request",
      parameters: { method: "GET", url: "https://example.com" },
      position: { x: 940, y: 100 },
    };

    const cmd = new AddNodesCommand([added], "Add step");
    const after = cmd.apply(initial);
    expect(after.nodes.map((n) => n.id)).toEqual(["t1", "s1", "s2", "h1"]);

    const undone = cmd.invert().apply(after);
    expect(undone).toEqual(initial);
  });

  it("RemoveNodesCommand removes incident edges and invert restores the exact nodes and edges", () => {
    const initial = sampleGraph();
    const cmd = removeNodesCommand(initial, ["s1"], "Delete step");
    const after = cmd.apply(initial);

    expect(after.nodes.map((n) => n.id)).toEqual(["t1", "s2"]);
    expect(after.edges).toEqual([]);

    const undone = cmd.invert().apply(after);
    expect(undone).toEqual(initial);

    // Re-applying via double-invert removes the node and edges again
    const redone = cmd.invert().invert().apply(undone);
    expect(redone).toEqual(after);
  });

  it("MoveNodesCommand apply then invert restores exact original positions", () => {
    const initial = sampleGraph();
    const cmd = new MoveNodesCommand(
      [
        { nodeId: "s1", before: { x: 340, y: 100 }, after: { x: 420, y: 260 } },
        { nodeId: "s2", before: { x: 640, y: 100 }, after: { x: 720, y: 260 } },
      ],
      "Move step",
    );

    const after = cmd.apply(initial);
    expect(after.nodes[1]!.position).toEqual({ x: 420, y: 260 });
    expect(after.nodes[2]!.position).toEqual({ x: 720, y: 260 });

    const undone = cmd.invert().apply(after);
    expect(undone).toEqual(initial);
  });

  it("AddEdgeCommand apply then invert restores the exact original graph", () => {
    const initial = sampleGraph();
    const newEdge = { source: "t1", sourceOutput: "main", target: "s2" };
    const cmd = new AddEdgeCommand(newEdge, "Connect steps");

    const after = cmd.apply(initial);
    expect(after.edges).toHaveLength(3);

    const undone = cmd.invert().apply(after);
    expect(undone).toEqual(initial);
  });

  it("RemoveEdgesCommand apply then invert restores the exact edge order", () => {
    const initial = sampleGraph();
    const firstKey = edgeIdentityKey(initial.edges[0]!);
    const cmd = removeEdgesCommand(initial, [firstKey], "Delete connection");

    const after = cmd.apply(initial);
    expect(after.edges).toEqual([{ source: "s1", sourceOutput: "main", target: "s2" }]);

    const undone = cmd.invert().apply(after);
    expect(undone).toEqual(initial);
  });

  it("UpdateStepCommand apply then invert restores exact name and nested parameters", () => {
    const initial = sampleGraph();
    const target = initial.nodes[1]!;
    const cmd = new UpdateStepCommand(
      target.id,
      { name: target.name, parameters: target.parameters },
      {
        name: "Enrich lead",
        parameters: { values: { tier: "enterprise", tags: ["a", "b"] }, keepInput: false },
      },
      "Change settings",
      "settings:s1",
    );

    const after = cmd.apply(initial);
    expect(after.nodes[1]!.name).toBe("Enrich lead");
    expect(after.nodes[1]!.parameters).toEqual({
      values: { tier: "enterprise", tags: ["a", "b"] },
      keepInput: false,
    });

    const undone = cmd.invert().apply(after);
    expect(undone).toEqual(initial);
  });

  it("renameStepCommand trims surrounding spaces and returns null when trimmed name is unchanged", () => {
    const initial = sampleGraph();
    const cmd = renameStepCommand(initial, "s1", "  VIP deal  ");
    expect(cmd).not.toBeNull();
    expect(cmd!.label).toBe("Rename step");

    const renamed = cmd!.apply(initial);
    expect(renamed.nodes[1]!.name).toBe("VIP deal");
    expect(cmd!.invert().apply(renamed)).toEqual(initial);

    // Renaming to the same name with surrounding spaces produces no command (no undo step)
    expect(renameStepCommand(renamed, "s1", "  VIP deal  ")).toBeNull();
    expect(renameStepCommand(renamed, "s1", "VIP deal")).toBeNull();
  });

  it("BatchCommand applies all subcommands and undoes them as one step", () => {
    const initial = sampleGraph();
    const addedNode: WorkflowNode = {
      id: "n3",
      type: "set",
      name: "Set 3",
      parameters: { values: {}, keepInput: true },
      position: { x: 940, y: 100 },
    };
    const batch = new BatchCommand(
      [
        new AddNodesCommand([addedNode], "Add step"),
        new AddEdgeCommand({ source: "s2", sourceOutput: "main", target: "n3" }, "Connect steps"),
      ],
      "Add step",
    );

    const after = batch.apply(initial);
    expect(after.nodes).toHaveLength(4);
    expect(after.edges).toHaveLength(3);

    const undone = batch.invert().apply(after);
    expect(undone).toEqual(initial);
  });

  it("deleteSelectionCommand chooses the right label and restores mixed selection cleanly", () => {
    const initial = sampleGraph();
    const edgeOnly = deleteSelectionCommand(initial, [], [edgeIdentityKey(initial.edges[1]!)]);
    expect(edgeOnly?.label).toBe("Delete connection");
    expect(edgeOnly!.invert().apply(edgeOnly!.apply(initial))).toEqual(initial);

    const nodeAndEdge = deleteSelectionCommand(
      initial,
      ["s2"],
      [edgeIdentityKey(initial.edges[0]!)],
    );
    expect(nodeAndEdge?.label).toBe("Delete step");
    const after = nodeAndEdge!.apply(initial);
    expect(after.nodes.map((n) => n.id)).toEqual(["t1", "s1"]);
    expect(after.edges).toEqual([]);
    expect(nodeAndEdge!.invert().apply(after)).toEqual(initial);
  });

  it("caps undo history at 200 steps (dropping oldest) and clears redo on new command", () => {
    let history = EMPTY_HISTORY;
    let graph = sampleGraph();

    for (let i = 1; i <= MAX_HISTORY_STEPS + 5; i += 1) {
      const cmd = new MoveNodesCommand(
        [
          {
            nodeId: "s1",
            before: { x: 340 + (i - 1) * 20, y: 100 },
            after: { x: 340 + i * 20, y: 100 },
          },
        ],
        `Move ${i}`,
      );
      graph = cmd.apply(graph);
      history = pushHistory(history, cmd);
    }

    expect(history.undoStack).toHaveLength(MAX_HISTORY_STEPS);
    expect(history.undoStack[0]!.label).toBe("Move 6");
    expect(history.undoStack[history.undoStack.length - 1]!.label).toBe(
      `Move ${MAX_HISTORY_STEPS + 5}`,
    );

    const undone = undoHistory(history, graph);
    expect(undone).not.toBeNull();
    expect(undone!.state.redoStack).toHaveLength(1);

    const redone = redoHistory(undone!.state, undone!.graph);
    expect(redone).not.toBeNull();
    expect(redone!.graph).toEqual(graph);

    const undoneAgain = undoHistory(redone!.state, redone!.graph)!;
    const afterNew = pushHistory(
      undoneAgain.state,
      new MoveNodesCommand(
        [{ nodeId: "s1", before: undoneAgain.graph.nodes[1]!.position, after: { x: 0, y: 0 } }],
        "Move step",
      ),
    );
    expect(afterNew.redoStack).toEqual([]);
  });

  it("replaces the whole graph via ReplaceGraphCommand with exact undo/redo even after 200 steps", () => {
    let graph = sampleGraph();
    let history = EMPTY_HISTORY;

    for (let i = 1; i <= MAX_HISTORY_STEPS + 5; i++) {
      const prevPos = graph.nodes[1]!.position;
      const nextPos = { x: 300 + i * 20, y: 100 };
      const cmd = new MoveNodesCommand(
        [{ nodeId: "s1", before: prevPos, after: nextPos }],
        `Move ${i}`,
      );
      graph = cmd.apply(graph);
      history = pushHistory(history, cmd);
    }

    const beforeRestore = structuredClone(graph);
    const targetGraph: WorkflowGraph = {
      nodes: [
        {
          id: "t1",
          type: "manualTrigger",
          name: "Start",
          parameters: {},
          position: { x: 20, y: 40 },
        },
        {
          id: "s1",
          type: "set",
          name: "Restored Tag",
          parameters: { values: { tier: "v1" }, keepInput: false },
          position: { x: 260, y: 40 },
        },
      ],
      edges: [{ source: "t1", sourceOutput: "main", target: "s1" }],
    };

    const restoreCmd = new ReplaceGraphCommand(beforeRestore, targetGraph, "Restore version 1");
    const restoredGraph = restoreCmd.apply();
    history = pushHistory(history, restoreCmd);

    expect(history.undoStack).toHaveLength(MAX_HISTORY_STEPS);
    expect(restoredGraph).toEqual(targetGraph);

    const undone = undoHistory(history, restoredGraph)!;
    expect(undone.graph).toEqual(beforeRestore);

    const redone = redoHistory(undone.state, undone.graph)!;
    expect(redone.graph).toEqual(targetGraph);
  });
});
