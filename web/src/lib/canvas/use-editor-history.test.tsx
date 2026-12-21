import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MoveNodesCommand, UpdateStepCommand } from "@/lib/canvas/history";
import { useEditorHistory } from "@/lib/canvas/use-editor-history";
import type { WorkflowGraph } from "@/lib/workflow-types";

function twoStepGraph(): WorkflowGraph {
  return {
    nodes: [
      {
        id: "s1",
        type: "set",
        name: "Set",
        parameters: { values: { a: "1" }, keepInput: true },
        position: { x: 100, y: 100 },
      },
      {
        id: "s2",
        type: "set",
        name: "Set 2",
        parameters: { values: { b: "2" }, keepInput: true },
        position: { x: 400, y: 100 },
      },
    ],
    edges: [],
  };
}

describe("useEditorHistory", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-21T12:00:00.000Z"));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("merges consecutive settings edits to the same step within 1 second into one undo step", () => {
    const { result } = renderHook(() => useEditorHistory());
    let graph = twoStepGraph();

    act(() => {
      graph = result.current.execute(
        graph,
        new UpdateStepCommand(
          "s1",
          { name: "Set", parameters: { values: { a: "1" }, keepInput: true } },
          { name: "Set", parameters: { values: { a: "12" }, keepInput: true } },
          "Change settings",
          "settings:s1",
        ),
      );
    });

    vi.advanceTimersByTime(400);

    act(() => {
      graph = result.current.execute(
        graph,
        new UpdateStepCommand(
          "s1",
          { name: "Set", parameters: { values: { a: "12" }, keepInput: true } },
          { name: "Set", parameters: { values: { a: "123" }, keepInput: true } },
          "Change settings",
          "settings:s1",
        ),
      );
    });

    expect(result.current.canUndo).toBe(true);
    expect(result.current.canRedo).toBe(false);
    expect(result.current.undoLabel).toBe("Change settings");
    expect(graph.nodes[0]!.parameters).toEqual({ values: { a: "123" }, keepInput: true });

    // One undo reverts all merged keystrokes back to "1"
    let undoneGraph: WorkflowGraph | null = null;
    act(() => {
      const res = result.current.undo(graph);
      undoneGraph = res?.graph ?? null;
    });

    expect(undoneGraph).toEqual(twoStepGraph());
    expect(result.current.canUndo).toBe(false);
    expect(result.current.canRedo).toBe(true);
    expect(result.current.redoLabel).toBe("Change settings");
  });

  it("does not merge edits for different steps or edits separated by more than 1 second", () => {
    const { result } = renderHook(() => useEditorHistory());
    let graph = twoStepGraph();

    act(() => {
      graph = result.current.execute(
        graph,
        new UpdateStepCommand(
          "s1",
          { name: "Set", parameters: graph.nodes[0]!.parameters },
          { name: "Set", parameters: { values: { a: "first" }, keepInput: true } },
          "Change settings",
          "settings:s1",
        ),
      );
    });

    // Different step within 1 second -> separate undo step
    vi.advanceTimersByTime(200);
    act(() => {
      graph = result.current.execute(
        graph,
        new UpdateStepCommand(
          "s2",
          { name: "Set 2", parameters: graph.nodes[1]!.parameters },
          { name: "Set 2", parameters: { values: { b: "second" }, keepInput: true } },
          "Change settings",
          "settings:s2",
        ),
      );
    });

    // Same step s2, but > 1 second later -> separate undo step
    vi.advanceTimersByTime(1001);
    act(() => {
      graph = result.current.execute(
        graph,
        new UpdateStepCommand(
          "s2",
          { name: "Set 2", parameters: graph.nodes[1]!.parameters },
          { name: "Set 2", parameters: { values: { b: "third" }, keepInput: true } },
          "Change settings",
          "settings:s2",
        ),
      );
    });

    // Undo 1: reverts s2 from "third" to "second"
    act(() => {
      graph = result.current.undo(graph)!.graph;
    });
    expect(graph.nodes[1]!.parameters).toEqual({ values: { b: "second" }, keepInput: true });

    // Undo 2: reverts s2 from "second" to "2"
    act(() => {
      graph = result.current.undo(graph)!.graph;
    });
    expect(graph.nodes[1]!.parameters).toEqual({ values: { b: "2" }, keepInput: true });

    // Undo 3: reverts s1 from "first" to "1"
    act(() => {
      graph = result.current.undo(graph)!.graph;
    });
    expect(graph).toEqual(twoStepGraph());
    expect(result.current.canUndo).toBe(false);
  });

  it("exposes accurate labels across undo, redo, and new commands", () => {
    const { result } = renderHook(() => useEditorHistory());
    let graph = twoStepGraph();

    act(() => {
      graph = result.current.execute(
        graph,
        new MoveNodesCommand(
          [{ nodeId: "s1", before: { x: 100, y: 100 }, after: { x: 200, y: 100 } }],
          "Move step",
        ),
      );
    });

    expect(result.current.undoLabel).toBe("Move step");
    expect(result.current.redoLabel).toBeNull();

    act(() => {
      graph = result.current.undo(graph)!.graph;
    });

    expect(result.current.canUndo).toBe(false);
    expect(result.current.canRedo).toBe(true);
    expect(result.current.undoLabel).toBeNull();
    expect(result.current.redoLabel).toBe("Move step");

    act(() => {
      graph = result.current.redo(graph)!.graph;
    });

    expect(result.current.canUndo).toBe(true);
    expect(result.current.canRedo).toBe(false);
    expect(result.current.undoLabel).toBe("Move step");
    expect(graph.nodes[0]!.position).toEqual({ x: 200, y: 100 });
  });
});
