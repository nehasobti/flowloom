import { describe, expect, it } from "vitest";
import { graphToFlow } from "@/lib/canvas/graph-to-flow";
import { applyRunToFlow, sortRunSteps } from "@/lib/canvas/run-to-flow";
import type { RunDetailResponse } from "@/lib/run-types";
import { EXAMPLE_LEAD_ROUTING_GRAPH } from "@/lib/workflow-types";

function buildRun(overrides: Partial<RunDetailResponse> = {}): RunDetailResponse {
  return {
    id: "run-1",
    workflowId: "wf-1",
    status: "succeeded",
    triggerType: "manual",
    payload: { name: "Dana", amount: 250 },
    createdAt: "2026-12-18T10:00:00Z",
    startedAt: "2026-12-18T10:00:00.100Z",
    finishedAt: "2026-12-18T10:00:00.500Z",
    error: null,
    nodes: [
      {
        nodeId: "start",
        name: "Start",
        type: "manualTrigger",
        status: "succeeded",
        attempt: 1,
        input: { name: "Dana", amount: 250 },
        output: { name: "Dana", amount: 250 },
        outputPort: "main",
        error: null,
        startedAt: "2026-12-18T10:00:00.100Z",
        finishedAt: "2026-12-18T10:00:00.150Z",
      },
      {
        nodeId: "add-source",
        name: "Add source",
        type: "set",
        status: "succeeded",
        attempt: 1,
        input: { name: "Dana", amount: 250 },
        output: { name: "Dana", amount: 250, source: "website" },
        outputPort: "main",
        error: null,
        startedAt: "2026-12-18T10:00:00.200Z",
        finishedAt: "2026-12-18T10:00:00.250Z",
      },
      {
        nodeId: "big-deal",
        name: "Big deal?",
        type: "if",
        status: "succeeded",
        attempt: 1,
        input: { name: "Dana", amount: 250, source: "website" },
        output: { name: "Dana", amount: 250, source: "website" },
        outputPort: "true",
        error: null,
        startedAt: "2026-12-18T10:00:00.300Z",
        finishedAt: "2026-12-18T10:00:00.350Z",
      },
      {
        nodeId: "mark-vip",
        name: "Mark VIP",
        type: "set",
        status: "succeeded",
        attempt: 1,
        input: { name: "Dana", amount: 250, source: "website" },
        output: { name: "Dana", amount: 250, source: "website", tier: "vip" },
        outputPort: "main",
        error: null,
        startedAt: "2026-12-18T10:00:00.400Z",
        finishedAt: "2026-12-18T10:00:00.450Z",
      },
    ],
    ...overrides,
  };
}

describe("applyRunToFlow", () => {
  it("maps succeeded, not_run, selected node states and travelled vs dimmed edges", () => {
    const base = graphToFlow(EXAMPLE_LEAD_ROUTING_GRAPH, []);
    const result = applyRunToFlow(base, buildRun(), "mark-vip");

    const byId = new Map(result.nodes.map((n) => [n.id, n.data.runState]));
    expect(byId.get("start")).toEqual({ status: "succeeded", errorMessage: null, selected: false });
    expect(byId.get("add-source")).toEqual({
      status: "succeeded",
      errorMessage: null,
      selected: false,
    });
    expect(byId.get("big-deal")).toEqual({
      status: "succeeded",
      errorMessage: null,
      selected: false,
    });
    expect(byId.get("mark-vip")).toEqual({
      status: "succeeded",
      errorMessage: null,
      selected: true,
    });
    expect(byId.get("mark-standard")).toEqual({
      status: "not_run",
      errorMessage: null,
      selected: false,
    });

    const edgeByTarget = new Map(result.edges.map((e) => [e.target, e.className]));
    expect(edgeByTarget.get("add-source")).toBe("flowloom-edge-travelled");
    expect(edgeByTarget.get("big-deal")).toBe("flowloom-edge-travelled");
    expect(edgeByTarget.get("mark-vip")).toBe("flowloom-edge-travelled");
    expect(edgeByTarget.get("mark-standard")).toBe("flowloom-edge-dimmed");
  });

  it("maps failed node error message and queued/running states", () => {
    const base = graphToFlow(EXAMPLE_LEAD_ROUTING_GRAPH, []);
    const run = buildRun({
      status: "failed",
      nodes: [
        {
          nodeId: "start",
          name: "Start",
          type: "manualTrigger",
          status: "succeeded",
          attempt: 1,
          input: {},
          output: {},
          outputPort: "main",
          error: null,
          startedAt: "2026-12-18T10:00:00.100Z",
          finishedAt: "2026-12-18T10:00:00.150Z",
        },
        {
          nodeId: "add-source",
          name: "Add source",
          type: "set",
          status: "failed",
          attempt: 2,
          input: {},
          output: null,
          outputPort: null,
          error: { code: "invalid_parameters", message: "Bad parameter value" },
          startedAt: "2026-12-18T10:00:00.200Z",
          finishedAt: "2026-12-18T10:00:00.250Z",
        },
        {
          nodeId: "big-deal",
          name: "Big deal?",
          type: "if",
          status: "running",
          attempt: 1,
          input: {},
          output: null,
          outputPort: null,
          error: null,
          startedAt: "2026-12-18T10:00:00.300Z",
          finishedAt: null,
        },
        {
          nodeId: "mark-vip",
          name: "Mark VIP",
          type: "set",
          status: "queued",
          attempt: 1,
          input: null,
          output: null,
          outputPort: null,
          error: null,
          startedAt: null,
          finishedAt: null,
        },
      ],
    });

    const result = applyRunToFlow(base, run, null);
    const byId = new Map(result.nodes.map((n) => [n.id, n.data.runState]));
    expect(byId.get("add-source")).toEqual({
      status: "failed",
      errorMessage: "Bad parameter value",
      selected: false,
    });
    expect(byId.get("big-deal")?.status).toBe("running");
    expect(byId.get("mark-vip")?.status).toBe("queued");
    expect(byId.get("mark-standard")?.status).toBe("not_run");

    const edgeToBigDeal = result.edges.find((e) => e.target === "big-deal");
    expect(edgeToBigDeal?.className).toBe("flowloom-edge-dimmed");
  });

  it("sorts steps by startedAt ascending with unstarted steps last", () => {
    const run = buildRun();
    const shuffled = [run.nodes[3]!, run.nodes[0]!, run.nodes[2]!, run.nodes[1]!];
    const sorted = sortRunSteps(shuffled);
    expect(sorted.map((s) => s.nodeId)).toEqual(["start", "add-source", "big-deal", "mark-vip"]);
  });
});
