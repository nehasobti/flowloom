import { NODE_TYPE_META } from "@/lib/canvas/graph-to-flow";
import type { WorkflowGraph } from "@/lib/workflow-types";

export interface ConnectionCandidate {
  source: string;
  sourceOutput: string;
  target: string;
}

export type ConnectionRejectReason =
  | "unknown_node"
  | "invalid_output"
  | "self_loop"
  | "edge_into_trigger"
  | "duplicate_edge"
  | "too_many_inputs"
  | "cycle";

export type ConnectionCheckResult =
  { valid: true } | { valid: false; reason: ConnectionRejectReason };

function createsCycle(graph: WorkflowGraph, source: string, target: string): boolean {
  const adjacency = new Map<string, string[]>();
  for (const edge of graph.edges) {
    const list = adjacency.get(edge.source);
    if (list) {
      list.push(edge.target);
    } else {
      adjacency.set(edge.source, [edge.target]);
    }
  }

  const visited = new Set<string>();
  const queue: string[] = [target];
  while (queue.length > 0) {
    const current = queue.shift()!;
    if (current === source) {
      return true;
    }
    if (visited.has(current)) {
      continue;
    }
    visited.add(current);
    const nextNodes = adjacency.get(current);
    if (nextNodes) {
      for (const next of nextNodes) {
        if (!visited.has(next)) {
          queue.push(next);
        }
      }
    }
  }
  return false;
}

export function canConnect(
  graph: WorkflowGraph,
  candidate: ConnectionCandidate,
): ConnectionCheckResult {
  const { source, sourceOutput, target } = candidate;
  const sourceNode = graph.nodes.find((n) => n.id === source);
  const targetNode = graph.nodes.find((n) => n.id === target);
  if (!sourceNode || !targetNode) {
    return { valid: false, reason: "unknown_node" };
  }

  const sourceMeta = NODE_TYPE_META[sourceNode.type];
  if (!sourceMeta.outputs.includes(sourceOutput)) {
    return { valid: false, reason: "invalid_output" };
  }

  if (source === target) {
    return { valid: false, reason: "self_loop" };
  }

  if (NODE_TYPE_META[targetNode.type].isTrigger) {
    return { valid: false, reason: "edge_into_trigger" };
  }

  const isDuplicate = graph.edges.some(
    (edge) =>
      edge.source === source && edge.sourceOutput === sourceOutput && edge.target === target,
  );
  if (isDuplicate) {
    return { valid: false, reason: "duplicate_edge" };
  }

  const hasIncoming = graph.edges.some((edge) => edge.target === target);
  if (hasIncoming) {
    return { valid: false, reason: "too_many_inputs" };
  }

  if (createsCycle(graph, source, target)) {
    return { valid: false, reason: "cycle" };
  }

  return { valid: true };
}

export function isValidGraphConnection(
  graph: WorkflowGraph,
  candidate: ConnectionCandidate,
): boolean {
  return canConnect(graph, candidate).valid;
}
