import { afterEach, describe, expect, it, vi } from "vitest";
import type { RunDetailResponse } from "@/lib/run-types";
import type { WorkflowGraph } from "@/lib/workflow-types";
import {
  getStepTestInputStorageKey,
  resolveDefaultStepTestInput,
  resolveInitialStepTestInput,
  writeStoredStepTestInput,
  type StepTestRecord,
} from "./step-test";

const GRAPH: WorkflowGraph = {
  nodes: [
    { id: "n1", type: "manualTrigger", name: "Start", parameters: {}, position: { x: 0, y: 0 } },
    { id: "n2", type: "set", name: "First", parameters: {}, position: { x: 100, y: 0 } },
    { id: "n3", type: "set", name: "Second", parameters: {}, position: { x: 200, y: 0 } },
    { id: "n4", type: "set", name: "FanIn", parameters: {}, position: { x: 300, y: 0 } },
  ],
  edges: [
    { source: "n1", sourceOutput: "main", target: "n2" },
    { source: "n2", sourceOutput: "main", target: "n3" },
    { source: "n2", sourceOutput: "main", target: "n4" },
    { source: "n3", sourceOutput: "main", target: "n4" },
  ],
};

function makeRun(
  nodes: Array<{
    nodeId: string;
    input: Record<string, unknown> | null;
    output: Record<string, unknown> | null;
  }>,
): RunDetailResponse {
  return {
    id: "01900000-0000-7000-8000-000000000001",
    workflowId: "01900000-0000-7000-8000-000000000010",
    status: "succeeded",
    triggerType: "manual",
    payload: {},
    createdAt: "2026-12-24T10:00:00Z",
    startedAt: "2026-12-24T10:00:00Z",
    finishedAt: "2026-12-24T10:00:01Z",
    error: null,
    nodes: nodes.map((n) => ({
      nodeId: n.nodeId,
      name: n.nodeId,
      type: "set",
      status: "succeeded",
      attempt: 1,
      input: n.input,
      output: n.output,
      outputPort: "main",
      error: null,
      startedAt: "2026-12-24T10:00:00Z",
      finishedAt: "2026-12-24T10:00:01Z",
    })),
  };
}

function makeStepTest(nodeId: string, output: Record<string, unknown>): StepTestRecord {
  return {
    runId: "01900000-0000-7000-8000-000000000099",
    nodeId,
    status: "succeeded",
    execution: {
      nodeId,
      name: nodeId,
      type: "set",
      status: "succeeded",
      attempt: 1,
      input: {},
      output,
      outputPort: "main",
      error: null,
      startedAt: "2026-12-24T10:00:00Z",
      finishedAt: "2026-12-24T10:00:01Z",
    },
    errorMessage: null,
    timedOut: false,
    startedAt: "2026-12-24T10:00:00Z",
    finishedAt: "2026-12-24T10:00:01Z",
  };
}

afterEach(() => {
  window.sessionStorage.clear();
  vi.restoreAllMocks();
});

describe("step-test input resolution", () => {
  it("follows exact priority a -> b -> c (test then run) -> d", () => {
    const wfId = "wf-1";
    const sampleRun = makeRun([
      { nodeId: "n2", input: { fromStart: 1 }, output: { fromRunPrev: 2 } },
      { nodeId: "n3", input: { fromRunSelf: 3 }, output: { done: true } },
    ]);
    const tests = new Map<string, StepTestRecord>([
      ["n2", makeStepTest("n2", { fromTestPrev: 99 })],
    ]);

    // a. stored value in this browser tab wins over b, c, d
    writeStoredStepTestInput(wfId, "n3", '{"stored":true}');
    expect(
      resolveInitialStepTestInput({
        workflowId: wfId,
        graph: GRAPH,
        nodeId: "n3",
        sampleRun,
        stepTestsByNodeId: tests,
      }),
    ).toBe('{"stored":true}');

    // Reset (resolveDefaultStepTestInput) skips a and picks b (step's input in loaded run)
    expect(
      resolveDefaultStepTestInput({
        graph: GRAPH,
        nodeId: "n3",
        sampleRun,
        stepTestsByNodeId: tests,
      }),
    ).toBe(JSON.stringify({ fromRunSelf: 3 }, null, 2));

    // Without b (step did not run in loaded run): c picks predecessor's latest test over run
    const runWithoutN3 = makeRun([
      { nodeId: "n2", input: { fromStart: 1 }, output: { fromRunPrev: 2 } },
    ]);
    expect(
      resolveDefaultStepTestInput({
        graph: GRAPH,
        nodeId: "n3",
        sampleRun: runWithoutN3,
        stepTestsByNodeId: tests,
      }),
    ).toBe(JSON.stringify({ fromTestPrev: 99 }, null, 2));

    // Without predecessor test: c picks predecessor's run output
    expect(
      resolveDefaultStepTestInput({
        graph: GRAPH,
        nodeId: "n3",
        sampleRun: runWithoutN3,
        stepTestsByNodeId: new Map(),
      }),
    ).toBe(JSON.stringify({ fromRunPrev: 2 }, null, 2));

    // Multiple predecessors (n4 has n2 and n3): c does not apply -> d returns {}
    expect(
      resolveDefaultStepTestInput({
        graph: GRAPH,
        nodeId: "n4",
        sampleRun: runWithoutN3,
        stepTestsByNodeId: tests,
      }),
    ).toBe("{}");

    // Nothing available -> d returns {}
    expect(
      resolveDefaultStepTestInput({
        graph: GRAPH,
        nodeId: "n2",
        sampleRun: null,
        stepTestsByNodeId: new Map(),
      }),
    ).toBe("{}");
  });

  it("handles blocked sessionStorage gracefully", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("Blocked");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("Blocked");
    });

    expect(() => writeStoredStepTestInput("wf-1", "n2", '{"a":1}')).not.toThrow();
    expect(getStepTestInputStorageKey("wf-1", "n2")).toContain("n2");
    expect(
      resolveInitialStepTestInput({
        workflowId: "wf-1",
        graph: GRAPH,
        nodeId: "n2",
        sampleRun: null,
      }),
    ).toBe("{}");
  });
});
