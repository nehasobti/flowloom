import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SaveWorkflowDraftActionResult } from "@/app/w/workflow-actions";
import {
  AUTOSAVE_DEBOUNCE_MS,
  SAVED_INDICATOR_MS,
  useDraftAutosave,
} from "@/lib/canvas/use-draft-autosave";
import type { SaveWorkflowDraftInput, WorkflowGraph, WorkflowResponse } from "@/lib/workflow-types";

const EMPTY_GRAPH: WorkflowGraph = { nodes: [], edges: [] };

function makeWorkflow(revision: number, graph: WorkflowGraph = EMPTY_GRAPH): WorkflowResponse {
  return {
    id: "wf-1",
    workspaceId: "ws-1",
    name: "Flow",
    revision,
    graph,
    errors: [],
    createdAt: "2026-12-18T10:00:00Z",
    updatedAt: "2026-12-18T10:00:01Z",
  };
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("useDraftAutosave", () => {
  it("debounces 800ms, never sends two saves in flight, queues edits, and carries revision forward", async () => {
    let resolveFirst!: (res: SaveWorkflowDraftActionResult) => void;
    const firstPromise = new Promise<SaveWorkflowDraftActionResult>((resolve) => {
      resolveFirst = resolve;
    });

    const saveDraft = vi.fn(
      (
        _slug: string,
        _id: string,
        input: SaveWorkflowDraftInput,
      ): Promise<SaveWorkflowDraftActionResult> => {
        if (input.revision === 1) {
          return firstPromise;
        }
        return Promise.resolve({
          ok: true,
          workflow: makeWorkflow(input.revision + 1, input.graph),
        });
      },
    );
    const onSaved = vi.fn();

    const { result } = renderHook(() =>
      useDraftAutosave({
        enabled: true,
        workspaceSlug: "acme",
        workflowId: "wf-1",
        initialRevision: 1,
        initialDraft: { name: "Flow", graph: EMPTY_GRAPH },
        saveDraft,
        onSaved,
        onUnauthorized: vi.fn(),
      }),
    );

    const graphA: WorkflowGraph = {
      nodes: [
        {
          id: "n1",
          type: "manualTrigger",
          name: "Start",
          parameters: {},
          position: { x: 0, y: 0 },
        },
      ],
      edges: [],
    };
    const graphB: WorkflowGraph = {
      nodes: [
        ...graphA.nodes,
        { id: "n2", type: "set", name: "Set", parameters: {}, position: { x: 200, y: 0 } },
      ],
      edges: [],
    };

    act(() => {
      result.current.markChanged({ name: "Flow", graph: graphA });
    });

    // Not called before 800ms
    await act(async () => {
      await vi.advanceTimersByTimeAsync(AUTOSAVE_DEBOUNCE_MS - 100);
    });
    expect(saveDraft).not.toHaveBeenCalled();

    // Fires at 800ms with revision 1
    await act(async () => {
      await vi.advanceTimersByTimeAsync(100);
    });
    expect(saveDraft).toHaveBeenCalledTimes(1);
    expect(saveDraft.mock.calls[0]?.[2]).toEqual({ name: "Flow", revision: 1, graph: graphA });
    expect(result.current.status).toBe("saving");

    // Edit during in-flight save -> queued, does NOT start a second concurrent PUT
    act(() => {
      result.current.markChanged({ name: "Flow", graph: graphB });
    });
    expect(saveDraft).toHaveBeenCalledTimes(1);

    // Resolve first save -> immediately sends queued save with revision 2
    await act(async () => {
      resolveFirst({ ok: true, workflow: makeWorkflow(2, graphA) });
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(saveDraft).toHaveBeenCalledTimes(2);
    expect(saveDraft.mock.calls[1]?.[2]).toEqual({ name: "Flow", revision: 2, graph: graphB });
    expect(result.current.revision).toBe(3);
    expect(result.current.status).toBe("saved");
    expect(onSaved).toHaveBeenCalledTimes(2);

    // "Saved" fades back to idle after 2s
    await act(async () => {
      await vi.advanceTimersByTimeAsync(SAVED_INDICATOR_MS);
    });
    expect(result.current.status).toBe("idle");
  });

  it("stops autosaving on 409 conflict", async () => {
    const saveDraft = vi.fn(async (): Promise<SaveWorkflowDraftActionResult> => ({
      ok: false,
      kind: "conflict",
    }));

    const { result } = renderHook(() =>
      useDraftAutosave({
        enabled: true,
        workspaceSlug: "acme",
        workflowId: "wf-1",
        initialRevision: 1,
        initialDraft: { name: "Flow", graph: EMPTY_GRAPH },
        saveDraft,
        onSaved: vi.fn(),
        onUnauthorized: vi.fn(),
      }),
    );

    act(() => {
      result.current.markChanged({ name: "Flow", graph: EMPTY_GRAPH });
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(AUTOSAVE_DEBOUNCE_MS);
    });

    expect(result.current.status).toBe("conflict");
    expect(saveDraft).toHaveBeenCalledTimes(1);

    // Further edits do not trigger saves
    act(() => {
      result.current.markChanged({ name: "Flow", graph: EMPTY_GRAPH });
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(AUTOSAVE_DEBOUNCE_MS * 2);
    });
    expect(saveDraft).toHaveBeenCalledTimes(1);
  });

  it("flushes pending save before run and supports retry after error", async () => {
    let shouldFail = true;
    const saveDraft = vi.fn(
      async (
        _slug: string,
        _id: string,
        input: SaveWorkflowDraftInput,
      ): Promise<SaveWorkflowDraftActionResult> => {
        if (shouldFail) {
          return { ok: false, kind: "unavailable" };
        }
        return { ok: true, workflow: makeWorkflow(input.revision + 1, input.graph) };
      },
    );

    const { result } = renderHook(() =>
      useDraftAutosave({
        enabled: true,
        workspaceSlug: "acme",
        workflowId: "wf-1",
        initialRevision: 1,
        initialDraft: { name: "Flow", graph: EMPTY_GRAPH },
        saveDraft,
        onSaved: vi.fn(),
        onUnauthorized: vi.fn(),
      }),
    );

    act(() => {
      result.current.markChanged({ name: "Flow", graph: EMPTY_GRAPH });
    });

    // Flush immediately before debounce fires -> fails
    let flushed = true;
    await act(async () => {
      flushed = await result.current.flush();
    });
    expect(flushed).toBe(false);
    expect(result.current.status).toBe("error");

    // Retry succeeds
    shouldFail = false;
    let retried = false;
    await act(async () => {
      retried = await result.current.retry();
    });
    expect(retried).toBe(true);
    expect(result.current.status).toBe("saved");
    expect(result.current.revision).toBe(2);
  });
});
