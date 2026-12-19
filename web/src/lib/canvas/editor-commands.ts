import { canConnect } from "@/lib/canvas/connection-rules";
import { NODE_TYPE_META } from "@/lib/canvas/graph-to-flow";
import type {
  WorkflowEdge,
  WorkflowGraph,
  WorkflowNode,
  WorkflowNodePosition,
  WorkflowNodeType,
} from "@/lib/workflow-types";

export const GRID_SIZE = 20;
export const PLACEMENT_STEP_X = 300;
export const PLACEMENT_COLLISION_Y = 120;
export const PLACEMENT_GAP_PX = 20;
export const DEFAULT_NODE_WIDTH = 216;
export const DEFAULT_NODE_HEIGHT = 80;
export const DUPLICATE_OFFSET_PX = 40;

export interface NodeBoxSize {
  width: number;
  height: number;
}

export interface StepCatalogItem {
  type: WorkflowNodeType;
  group: "triggers" | "actions";
  label: string;
  defaultName: string;
  description: string;
  shortIcon: string;
}

export const STEP_CATALOG: readonly StepCatalogItem[] = [
  {
    type: "manualTrigger",
    group: "triggers",
    label: "Manual trigger",
    defaultName: "Manual trigger",
    description: "Run this workflow on demand with test data",
    shortIcon: NODE_TYPE_META.manualTrigger.shortIcon,
  },
  {
    type: "webhookTrigger",
    group: "triggers",
    label: "Webhook trigger",
    defaultName: "Webhook",
    description: "Start when an external HTTP request arrives",
    shortIcon: NODE_TYPE_META.webhookTrigger.shortIcon,
  },
  {
    type: "set",
    group: "actions",
    label: "Set",
    defaultName: "Set",
    description: "Set or add fields on the current item",
    shortIcon: NODE_TYPE_META.set.shortIcon,
  },
  {
    type: "if",
    group: "actions",
    label: "If",
    defaultName: "If",
    description: "Branch into true or false paths by a condition",
    shortIcon: NODE_TYPE_META.if.shortIcon,
  },
  {
    type: "httpRequest",
    group: "actions",
    label: "HTTP request",
    defaultName: "HTTP request",
    description: "Call an external HTTP endpoint",
    shortIcon: NODE_TYPE_META.httpRequest.shortIcon,
  },
];

export function defaultParametersFor(type: WorkflowNodeType): Record<string, unknown> {
  switch (type) {
    case "manualTrigger":
      return {};
    case "webhookTrigger":
      return {};
    case "set":
      return { values: {}, keepInput: true };
    case "if":
      return { path: "", operator: "equals", value: "" };
    case "httpRequest":
      return { method: "GET", url: "" };
  }
}

export function defaultNameFor(type: WorkflowNodeType): string {
  const item = STEP_CATALOG.find((entry) => entry.type === type);
  return item ? item.defaultName : NODE_TYPE_META[type].typeLabel;
}

export function uniqueNodeName(baseName: string, existingNodes: readonly WorkflowNode[]): string {
  const taken = new Set(existingNodes.map((n) => n.name.trim().toLowerCase()));
  const trimmed = baseName.trim();
  if (!taken.has(trimmed.toLowerCase())) {
    return trimmed;
  }
  let suffix = 2;
  while (taken.has(`${trimmed} ${suffix}`.toLowerCase())) {
    suffix += 1;
  }
  return `${trimmed} ${suffix}`;
}

export function hasTriggerNode(graph: WorkflowGraph): boolean {
  return graph.nodes.some((node) => NODE_TYPE_META[node.type].isTrigger);
}

export function snapPositionToGrid(pos: WorkflowNodePosition): WorkflowNodePosition {
  return {
    x: Math.round(pos.x / GRID_SIZE) * GRID_SIZE,
    y: Math.round(pos.y / GRID_SIZE) * GRID_SIZE,
  };
}

export interface NewNodePlacementOptions {
  selectedNodeId: string | null;
  viewportCenter: WorkflowNodePosition;
  nodeSizes?: ReadonlyMap<string, NodeBoxSize>;
  newNodeSize?: NodeBoxSize;
}

function boxesOverlapWithGap(
  ax: number,
  ay: number,
  aw: number,
  ah: number,
  bx: number,
  by: number,
  bw: number,
  bh: number,
  gap: number,
): boolean {
  return ax < bx + bw + gap && ax + aw + gap > bx && ay < by + bh + gap && ay + ah + gap > by;
}

export function computeNewNodePosition(
  graph: WorkflowGraph,
  options: NewNodePlacementOptions,
): WorkflowNodePosition {
  const { selectedNodeId, viewportCenter, nodeSizes, newNodeSize } = options;
  const targetWidth = newNodeSize?.width ?? DEFAULT_NODE_WIDTH;
  const targetHeight = newNodeSize?.height ?? DEFAULT_NODE_HEIGHT;

  let base: WorkflowNodePosition;
  const selected = selectedNodeId
    ? graph.nodes.find((node) => node.id === selectedNodeId)
    : undefined;

  if (selected) {
    base = {
      x: selected.position.x + PLACEMENT_STEP_X,
      y: selected.position.y,
    };
  } else if (graph.nodes.length > 0) {
    let rightmost = graph.nodes[0]!;
    for (const node of graph.nodes) {
      if (node.position.x > rightmost.position.x) {
        rightmost = node;
      }
    }
    base = {
      x: rightmost.position.x + PLACEMENT_STEP_X,
      y: rightmost.position.y,
    };
  } else {
    base = viewportCenter;
  }

  let candidate = snapPositionToGrid(base);
  let guard = 0;
  while (guard < 100) {
    const collides = graph.nodes.some((node) => {
      const size = nodeSizes?.get(node.id);
      const w = size?.width ?? DEFAULT_NODE_WIDTH;
      const h = size?.height ?? DEFAULT_NODE_HEIGHT;
      return boxesOverlapWithGap(
        candidate.x,
        candidate.y,
        targetWidth,
        targetHeight,
        node.position.x,
        node.position.y,
        w,
        h,
        PLACEMENT_GAP_PX,
      );
    });
    if (!collides) {
      break;
    }
    candidate = snapPositionToGrid({
      x: candidate.x,
      y: candidate.y + PLACEMENT_COLLISION_Y,
    });
    guard += 1;
  }

  return candidate;
}

export function tryAutoConnectNewNode(
  graph: WorkflowGraph,
  selectedNodeId: string | null,
  newNodeId: string,
): WorkflowGraph {
  if (!selectedNodeId) {
    return graph;
  }
  const sourceNode = graph.nodes.find((node) => node.id === selectedNodeId);
  if (!sourceNode) {
    return graph;
  }
  const meta = NODE_TYPE_META[sourceNode.type];
  if (meta.outputs.length !== 1 || meta.outputs[0] !== "main") {
    return graph;
  }
  const alreadyConnected = graph.edges.some(
    (edge) => edge.source === selectedNodeId && edge.sourceOutput === "main",
  );
  if (alreadyConnected) {
    return graph;
  }
  const check = canConnect(graph, {
    source: selectedNodeId,
    sourceOutput: "main",
    target: newNodeId,
  });
  if (!check.valid) {
    return graph;
  }
  return addEdgeToGraph(graph, {
    source: selectedNodeId,
    sourceOutput: "main",
    target: newNodeId,
  });
}

export function edgeIdentityKey(
  edge: Pick<WorkflowEdge, "source" | "sourceOutput" | "target">,
): string {
  return `${edge.source}:${edge.sourceOutput}->${edge.target}`;
}

export function addNodeToGraph(
  graph: WorkflowGraph,
  type: WorkflowNodeType,
  position: WorkflowNodePosition,
  id?: string,
): { graph: WorkflowGraph; node: WorkflowNode } {
  const node: WorkflowNode = {
    id: id ?? crypto.randomUUID(),
    type,
    name: uniqueNodeName(defaultNameFor(type), graph.nodes),
    parameters: defaultParametersFor(type),
    position: snapPositionToGrid(position),
  };
  return {
    node,
    graph: {
      nodes: [...graph.nodes, node],
      edges: graph.edges,
    },
  };
}

export function duplicateNodeInGraph(
  graph: WorkflowGraph,
  nodeId: string,
  newId?: string,
): { graph: WorkflowGraph; node: WorkflowNode } | null {
  const source = graph.nodes.find((n) => n.id === nodeId);
  if (!source) {
    return null;
  }
  if (NODE_TYPE_META[source.type].isTrigger && hasTriggerNode(graph)) {
    return null;
  }
  const clonedParams = structuredClone(source.parameters);
  const copy: WorkflowNode = {
    id: newId ?? crypto.randomUUID(),
    type: source.type,
    name: uniqueNodeName(source.name, graph.nodes),
    parameters: clonedParams,
    position: snapPositionToGrid({
      x: source.position.x + DUPLICATE_OFFSET_PX,
      y: source.position.y + DUPLICATE_OFFSET_PX,
    }),
  };
  return {
    node: copy,
    graph: {
      nodes: [...graph.nodes, copy],
      edges: graph.edges,
    },
  };
}

export function deleteSelectionFromGraph(
  graph: WorkflowGraph,
  nodeIds: readonly string[],
  edgeKeys: readonly string[],
): WorkflowGraph {
  const removedNodes = new Set(nodeIds);
  const removedEdges = new Set(edgeKeys);
  const nodes = graph.nodes.filter((node) => !removedNodes.has(node.id));
  const edges = graph.edges.filter(
    (edge) =>
      !removedNodes.has(edge.source) &&
      !removedNodes.has(edge.target) &&
      !removedEdges.has(edgeIdentityKey(edge)),
  );
  return { nodes, edges };
}

export function addEdgeToGraph(graph: WorkflowGraph, edge: WorkflowEdge): WorkflowGraph {
  return {
    nodes: graph.nodes,
    edges: [...graph.edges, edge],
  };
}

export function updateNodePositionsInGraph(
  graph: WorkflowGraph,
  positions: ReadonlyMap<string, WorkflowNodePosition>,
): WorkflowGraph {
  let changed = false;
  const nodes = graph.nodes.map((node) => {
    const nextPos = positions.get(node.id);
    if (!nextPos) {
      return node;
    }
    const snapped = snapPositionToGrid(nextPos);
    if (snapped.x === node.position.x && snapped.y === node.position.y) {
      return node;
    }
    changed = true;
    return { ...node, position: snapped };
  });
  return changed ? { nodes, edges: graph.edges } : graph;
}
