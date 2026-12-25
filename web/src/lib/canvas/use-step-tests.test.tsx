import { act, cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { GetRunActionResult, StartRunActionResult } from "@/app/w/run-actions";
import { StepTestPollers } from "@/components/canvas/StepTestPollers";
import type { RunDetailResponse } from "@/lib/run-types";
import { useStepTests } from "./use-step-tests";

function makeRunDetail(
  runId: string,
  nodeId: string,
  status: "queued" | "running" | "succeeded" | "failed",
  output: Record<string, unknown> | null,
): RunDetailResponse {
  return {
    id: runId,
    workflowId: "wf-1",
    status,
    triggerType: "step_test",
    payload: {},
    createdAt: "2026-12-24T10:00:00Z",
    startedAt: "2026-12-24T10:00:00Z",
    finishedAt: status === "succeeded" || status === "failed" ? "2026-12-24T10:00:01Z" : null,
    error: null,
    nodes: [
      {
        nodeId,
        name: "Step",
        type: "set",
        status,
        attempt: 1,
        input: {},
        output,
        outputPort: "main",
        error: null,
        startedAt: "2026-12-24T10:00:00Z",
        finishedAt: status === "succeeded" || status === "failed" ? "2026-12-24T10:00:01Z" : null,
      },
    ],
  };
}

function renderUseStepTests(options: {
  startStepTest: (
    ws: string,
    wf: string,
    nodeId: string,
    input: Record<string, unknown>,
    sourceRunId: string | null,
  ) => Promise<StartRunActionResult>;
  fetchRun: (ws: string, wf: string, runId: string) => Promise<GetRunActionResult>;
  onFlushAutosave?: () => Promise<boolean>;
  onUnauthorized?: () => void;
}) {
  const result: { current: ReturnType<typeof useStepTests> } = {
    current: null as unknown as ReturnType<typeof useStepTests>,
  };
  const onFlushAutosave = options.onFlushAutosave ?? vi.fn(async () => true);
  const onUnauthorized = options.onUnauthorized ?? vi.fn();

  function Harness() {
    const state = useStepTests({
      workspaceId: "ws-1",
      workflowId: "wf-1",
      startStepTest: options.startStepTest,
      onFlushAutosave,
      onUnauthorized,
    });
    result.current = state;
    return (
      <StepTestPollers
        workspaceId="ws-1"
        workflowId="wf-1"
        activePolls={state.activePolls}
        fetchRun={options.fetchRun}
        onUnauthorized={onUnauthorized}
        onUpdate={state.applyPollUpdate}
      />
    );
  }

  render(<Harness />);
  return { result };
}

afterEach(cleanup);

describe("useStepTests", () => {
  it("prevents double-click duplicate starts and keeps results per step", async () => {
    let resolveStart!: (res: StartRunActionResult) => void;
    const startStepTest = vi.fn(
      () =>
        new Promise<StartRunActionResult>((resolve) => {
          resolveStart = resolve;
        }),
    );
    const fetchRun = vi.fn(
      async (_ws: string, _wf: string, runId: string): Promise<GetRunActionResult> => ({
        kind: "ok",
        run: makeRunDetail(runId, "n1", "succeeded", { greeting: "hi" }),
      }),
    );

    const { result } = renderUseStepTests({ startStepTest, fetchRun });

    let p1!: Promise<unknown>;
    let p2!: Promise<unknown>;
    await act(async () => {
      p1 = result.current.runStepTest("n1", { x: 1 }, null);
      p2 = result.current.runStepTest("n1", { x: 1 }, null);
      await Promise.resolve();
    });

    expect(startStepTest).toHaveBeenCalledTimes(1);

    await act(async () => {
      resolveStart({ kind: "ok", run: { id: "run-1", status: "queued" } });
      await Promise.all([p1, p2]);
      await Promise.resolve();
    });

    expect(result.current.stepTestsByNodeId.get("n1")?.execution?.output).toEqual({
      greeting: "hi",
    });
    expect(result.current.stepTestsByNodeId.get("n2")).toBeUndefined();
  });

  it("ignores late poll answers from an older test when a newer test replaces it", async () => {
    let resolveFirstFetch!: (res: GetRunActionResult) => void;
    const startStepTest = vi
      .fn<
        (
          ws: string,
          wf: string,
          nodeId: string,
          input: Record<string, unknown>,
          sourceRunId: string | null,
        ) => Promise<StartRunActionResult>
      >()
      .mockResolvedValueOnce({ kind: "ok", run: { id: "run-old", status: "queued" } })
      .mockResolvedValueOnce({ kind: "ok", run: { id: "run-new", status: "queued" } });

    const fetchRun = vi
      .fn<(ws: string, wf: string, runId: string) => Promise<GetRunActionResult>>()
      .mockImplementationOnce(
        () =>
          new Promise<GetRunActionResult>((resolve) => {
            resolveFirstFetch = resolve;
          }),
      )
      .mockResolvedValueOnce({
        kind: "ok",
        run: makeRunDetail("run-new", "n1", "succeeded", { version: "new" }),
      });

    const { result } = renderUseStepTests({ startStepTest, fetchRun });

    await act(async () => {
      await result.current.runStepTest("n1", { a: 1 }, null);
    });

    await act(async () => {
      await result.current.runStepTest("n1", { a: 2 }, null);
      await Promise.resolve();
    });

    expect(result.current.stepTestsByNodeId.get("n1")?.execution?.output).toEqual({
      version: "new",
    });

    await act(async () => {
      resolveFirstFetch({
        kind: "ok",
        run: makeRunDetail("run-old", "n1", "succeeded", { version: "old" }),
      });
      await Promise.resolve();
    });

    expect(result.current.stepTestsByNodeId.get("n1")?.runId).toBe("run-new");
    expect(result.current.stepTestsByNodeId.get("n1")?.execution?.output).toEqual({
      version: "new",
    });
  });

  it("does not start test when flushAutosave fails", async () => {
    const startStepTest = vi.fn();
    const { result } = renderUseStepTests({
      startStepTest,
      fetchRun: vi.fn(),
      onFlushAutosave: vi.fn(async () => false),
    });

    let outcome!: { ok: boolean; errorMessage: string | null };
    await act(async () => {
      outcome = await result.current.runStepTest("n1", {}, null);
    });

    expect(outcome.ok).toBe(false);
    expect(outcome.errorMessage).toContain("Save your changes first");
    expect(startStepTest).not.toHaveBeenCalled();
  });

  it.each(["A-first", "B-first"] as const)(
    "follows concurrent tests on A and B to completion (%s)",
    async (finishOrder) => {
      const resolvers = new Map<string, (res: GetRunActionResult) => void>();
      const startStepTest = vi.fn(
        async (_ws: string, _wf: string, nodeId: string): Promise<StartRunActionResult> => ({
          kind: "ok",
          run: { id: `run-${nodeId}`, status: "queued" },
        }),
      );
      const fetchRun = vi.fn(
        (_ws: string, _wf: string, runId: string) =>
          new Promise<GetRunActionResult>((resolve) => {
            resolvers.set(runId, resolve);
          }),
      );

      const { result } = renderUseStepTests({ startStepTest, fetchRun });

      await act(async () => {
        await result.current.runStepTest("A", {}, null);
        await result.current.runStepTest("B", {}, null);
      });

      expect(result.current.activePolls.map((p) => p.nodeId)).toEqual(["A", "B"]);
      expect(resolvers.has("run-A")).toBe(true);
      expect(resolvers.has("run-B")).toBe(true);

      const first = finishOrder === "A-first" ? "A" : "B";
      const second = finishOrder === "A-first" ? "B" : "A";

      await act(async () => {
        resolvers.get(`run-${first}`)!({
          kind: "ok",
          run: makeRunDetail(`run-${first}`, first, "succeeded", { step: first }),
        });
        await Promise.resolve();
      });

      expect(result.current.stepTestsByNodeId.get(first)?.execution?.output).toEqual({
        step: first,
      });
      expect(result.current.stepTestsByNodeId.get(second)?.status).toBe("queued");

      await act(async () => {
        resolvers.get(`run-${second}`)!({
          kind: "ok",
          run: makeRunDetail(`run-${second}`, second, "succeeded", { step: second }),
        });
        await Promise.resolve();
      });

      expect(result.current.stepTestsByNodeId.get("A")?.execution?.output).toEqual({ step: "A" });
      expect(result.current.stepTestsByNodeId.get("B")?.execution?.output).toEqual({ step: "B" });
      expect(result.current.activePolls).toHaveLength(0);
    },
  );

  it("tracks startingNodeIds independently when A and B are starting simultaneously", async () => {
    const startResolvers = new Map<string, (res: StartRunActionResult) => void>();
    const startStepTest = vi.fn(
      (_ws: string, _wf: string, nodeId: string) =>
        new Promise<StartRunActionResult>((resolve) => {
          startResolvers.set(nodeId, resolve);
        }),
    );
    const fetchRun = vi.fn(
      async (_ws: string, _wf: string, runId: string): Promise<GetRunActionResult> => ({
        kind: "ok",
        run: makeRunDetail(runId, runId.replace("run-", ""), "succeeded", {}),
      }),
    );

    const { result } = renderUseStepTests({ startStepTest, fetchRun });

    let pA!: Promise<unknown>;
    let pB!: Promise<unknown>;
    await act(async () => {
      pA = result.current.runStepTest("A", {}, null);
      pB = result.current.runStepTest("B", {}, null);
      await Promise.resolve();
    });

    expect(result.current.startingNodeIds.has("A")).toBe(true);
    expect(result.current.startingNodeIds.has("B")).toBe(true);

    await act(async () => {
      startResolvers.get("A")!({ kind: "ok", run: { id: "run-A", status: "queued" } });
      await pA;
    });

    expect(result.current.startingNodeIds.has("A")).toBe(false);
    expect(result.current.startingNodeIds.has("B")).toBe(true);

    await act(async () => {
      startResolvers.get("B")!({ kind: "ok", run: { id: "run-B", status: "queued" } });
      await pB;
    });

    expect(result.current.startingNodeIds.has("A")).toBe(false);
    expect(result.current.startingNodeIds.has("B")).toBe(false);
  });

  it("drops a late start answer that arrives after clearStaleStepTests, clears starting state, and allows a new test", async () => {
    let resolveLateStart!: (res: StartRunActionResult) => void;
    const startStepTest = vi
      .fn<
        (
          ws: string,
          wf: string,
          nodeId: string,
          input: Record<string, unknown>,
          sourceRunId: string | null,
        ) => Promise<StartRunActionResult>
      >()
      .mockImplementationOnce(
        () =>
          new Promise<StartRunActionResult>((resolve) => {
            resolveLateStart = resolve;
          }),
      )
      .mockResolvedValueOnce({ kind: "ok", run: { id: "run-fresh", status: "queued" } });

    const fetchRun = vi.fn(
      async (_ws: string, _wf: string, runId: string): Promise<GetRunActionResult> => ({
        kind: "ok",
        run: makeRunDetail(runId, "n1", "succeeded", { value: "fresh" }),
      }),
    );

    const { result } = renderUseStepTests({ startStepTest, fetchRun });

    let latePromise!: Promise<{ ok: boolean; errorMessage: string | null }>;
    await act(async () => {
      latePromise = result.current.runStepTest("n1", { old: true }, null);
      await Promise.resolve();
    });

    expect(result.current.startingNodeIds.has("n1")).toBe(true);

    // Restore changes n1's parameters while the start request is still in flight
    await act(async () => {
      result.current.clearStaleStepTests(
        {
          nodes: [
            {
              id: "n1",
              type: "set",
              name: "Tag",
              parameters: { values: { a: "old" } },
              position: { x: 0, y: 0 },
            },
          ],
          edges: [],
        },
        {
          nodes: [
            {
              id: "n1",
              type: "set",
              name: "Tag",
              parameters: { values: { a: "restored" } },
              position: { x: 0, y: 0 },
            },
          ],
          edges: [],
        },
      );
    });

    // Late response arrives after clearStaleStepTests
    let lateOutcome!: { ok: boolean; errorMessage: string | null };
    await act(async () => {
      resolveLateStart({ kind: "ok", run: { id: "run-stale", status: "queued" } });
      lateOutcome = await latePromise;
      await Promise.resolve();
    });

    expect(lateOutcome).toEqual({ ok: false, errorMessage: null });
    expect(result.current.stepTestsByNodeId.get("n1")).toBeUndefined();
    expect(result.current.activePolls).toHaveLength(0);
    expect(result.current.startingNodeIds.has("n1")).toBe(false);

    // A brand-new test on the restored step works normally
    await act(async () => {
      const freshOutcome = await result.current.runStepTest("n1", { fresh: true }, null);
      expect(freshOutcome.ok).toBe(true);
      await Promise.resolve();
    });

    expect(result.current.stepTestsByNodeId.get("n1")?.runId).toBe("run-fresh");
    expect(result.current.stepTestsByNodeId.get("n1")?.execution?.output).toEqual({
      value: "fresh",
    });
  });
});
