import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ExpressionFieldsActionResult } from "@/app/w/workflow-actions";
import type { ExpressionFieldsResponse, WorkflowGraph } from "@/lib/workflow-types";
import { useExpressionFields } from "./use-expression-fields";

const GRAPH_1: WorkflowGraph = {
  nodes: [
    {
      id: "n1",
      type: "set",
      name: "Set",
      parameters: { values: { a: "1" } },
      position: { x: 0, y: 0 },
    },
  ],
  edges: [],
};

const GRAPH_2: WorkflowGraph = {
  nodes: [
    {
      id: "n1",
      type: "set",
      name: "Set",
      parameters: { values: { b: "2" } },
      position: { x: 0, y: 0 },
    },
  ],
  edges: [],
};

const FIELDS_1: ExpressionFieldsResponse = {
  input: { type: "object", open: false, fields: [{ name: "a", shape: { type: "text" } }] },
  steps: [],
  trigger: { type: "any" },
};

const FIELDS_2: ExpressionFieldsResponse = {
  input: { type: "object", open: false, fields: [{ name: "b", shape: { type: "text" } }] },
  steps: [],
  trigger: { type: "any" },
};

describe("useExpressionFields", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("debounces 400 ms, ignores late responses, and keeps the last good answer on failure", async () => {
    let resolveFirst!: (res: ExpressionFieldsActionResult) => void;
    let resolveSecond!: (res: ExpressionFieldsActionResult) => void;

    const loadFields = vi
      .fn()
      .mockImplementationOnce(
        () =>
          new Promise<ExpressionFieldsActionResult>((resolve) => {
            resolveFirst = resolve;
          }),
      )
      .mockImplementationOnce(
        () =>
          new Promise<ExpressionFieldsActionResult>((resolve) => {
            resolveSecond = resolve;
          }),
      )
      .mockResolvedValueOnce({ ok: false, kind: "unavailable" });

    const { result, rerender } = renderHook(
      ({ graph }) =>
        useExpressionFields({
          workspaceSlug: "ws",
          workflowId: "00000000-0000-4000-8000-000000000001",
          graph,
          nodeId: "n1",
          loadFields,
        }),
      { initialProps: { graph: GRAPH_1 } },
    );

    expect(result.current).toBeNull();
    act(() => {
      vi.advanceTimersByTime(400);
    });
    expect(loadFields).toHaveBeenCalledTimes(1);

    // Graph changes before first response arrives -> starts second request
    rerender({ graph: GRAPH_2 });
    act(() => {
      vi.advanceTimersByTime(400);
    });
    expect(loadFields).toHaveBeenCalledTimes(2);

    // Second response arrives first
    await act(async () => {
      resolveSecond({ ok: true, fields: FIELDS_2 });
      await Promise.resolve();
    });
    expect(result.current).toEqual(FIELDS_2);

    // Late first response arrives afterwards -> must be ignored
    await act(async () => {
      resolveFirst({ ok: true, fields: FIELDS_1 });
      await Promise.resolve();
    });
    expect(result.current).toEqual(FIELDS_2);

    // Third call fails -> keeps last good answer (FIELDS_2)
    rerender({ graph: { ...GRAPH_2, edges: [] } });
    act(() => {
      vi.advanceTimersByTime(400);
    });
    await act(async () => {
      await Promise.resolve();
    });
    expect(result.current).toEqual(FIELDS_2);
  });
});
