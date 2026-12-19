import type { Edge } from "@xyflow/react";
import type { NodeExecutionResponse, RunDetailResponse } from "@/lib/run-types";
import type {
  FlowGraphResult,
  FlowWorkflowNode,
  NodeRunVisualState,
} from "@/lib/canvas/graph-to-flow";

export interface RunFlowResult {
  nodes: FlowWorkflowNode[];
  edges: Edge[];
}

export function sortRunSteps(nodes: readonly NodeExecutionResponse[]): NodeExecutionResponse[] {
  return [...nodes].sort((a, b) => {
    const aTime = a.startedAt ? Date.parse(a.startedAt) : Number.POSITIVE_INFINITY;
    const bTime = b.startedAt ? Date.parse(b.startedAt) : Number.POSITIVE_INFINITY;
    if (aTime !== bTime) {
      return aTime - bTime;
    }
    if (a.attempt !== b.attempt) {
      return a.attempt - b.attempt;
    }
    return a.nodeId.localeCompare(b.nodeId);
  });
}

function indexLatestExecutionByNodeId(
  nodes: readonly NodeExecutionResponse[],
): Map<string, NodeExecutionResponse> {
  const byId = new Map<string, NodeExecutionResponse>();
  for (const exec of nodes) {
    const existing = byId.get(exec.nodeId);
    if (!existing) {
      byId.set(exec.nodeId, exec);
      continue;
    }
    if (exec.attempt > existing.attempt) {
      byId.set(exec.nodeId, exec);
      continue;
    }
    if (exec.attempt === existing.attempt) {
      const existingTime = existing.startedAt ? Date.parse(existing.startedAt) : -1;
      const nextTime = exec.startedAt ? Date.parse(exec.startedAt) : -1;
      if (nextTime >= existingTime) {
        byId.set(exec.nodeId, exec);
      }
    }
  }
  return byId;
}

export function applyRunToFlow(
  base: FlowGraphResult,
  run: RunDetailResponse | null,
  selectedNodeId: string | null,
): RunFlowResult {
  if (!run) {
    return {
      nodes: base.nodes,
      edges: base.edges,
    };
  }

  const execByNodeId = indexLatestExecutionByNodeId(run.nodes);

  const nodes: FlowWorkflowNode[] = base.nodes.map((node) => {
    const exec = execByNodeId.get(node.id);
    const runState: NodeRunVisualState = exec
      ? {
          status: exec.status,
          errorMessage: exec.error?.message ?? null,
          selected: node.id === selectedNodeId,
        }
      : {
          status: "not_run",
          errorMessage: null,
          selected: node.id === selectedNodeId,
        };

    return {
      ...node,
      data: {
        ...node.data,
        runState,
      },
    };
  });

  const edges: Edge[] = base.edges.map((edge) => {
    const sourceExec = execByNodeId.get(edge.source);
    const travelled =
      sourceExec !== undefined &&
      sourceExec.status === "succeeded" &&
      sourceExec.outputPort !== null &&
      sourceExec.outputPort === (edge.sourceHandle ?? "main");

    return {
      ...edge,
      className: travelled ? "flowloom-edge-travelled" : "flowloom-edge-dimmed",
    };
  });

  return { nodes, edges };
}
