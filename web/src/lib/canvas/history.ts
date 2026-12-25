import { edgeIdentityKey } from "@/lib/canvas/editor-commands";
import type {
  WorkflowEdge,
  WorkflowGraph,
  WorkflowNode,
  WorkflowNodePosition,
} from "@/lib/workflow-types";

export const MAX_HISTORY_STEPS = 200;

export interface EditorCommand {
  readonly label: string;
  apply(graph: WorkflowGraph): WorkflowGraph;
  invert(): EditorCommand;
}

export interface IndexedNode {
  readonly index: number;
  readonly node: WorkflowNode;
}

export interface IndexedEdge {
  readonly index: number;
  readonly edge: WorkflowEdge;
}

export interface NodePositionMove {
  readonly nodeId: string;
  readonly before: WorkflowNodePosition;
  readonly after: WorkflowNodePosition;
}

export interface StepSnapshot {
  readonly name: string;
  readonly parameters: Record<string, unknown>;
}

function cloneNode(node: WorkflowNode): WorkflowNode {
  return {
    id: node.id,
    type: node.type,
    name: node.name,
    parameters: structuredClone(node.parameters),
    position: { x: node.position.x, y: node.position.y },
  };
}

function cloneEdge(edge: WorkflowEdge): WorkflowEdge {
  return {
    source: edge.source,
    sourceOutput: edge.sourceOutput,
    target: edge.target,
  };
}

function cloneGraph(graph: WorkflowGraph): WorkflowGraph {
  return {
    nodes: graph.nodes.map(cloneNode),
    edges: graph.edges.map(cloneEdge),
  };
}

function insertIndexedNodes(
  nodes: readonly WorkflowNode[],
  entries: readonly IndexedNode[],
): WorkflowNode[] {
  const existingIds = new Set(nodes.map((n) => n.id));
  const next = [...nodes];
  const sorted = [...entries].sort((a, b) => a.index - b.index);
  for (const entry of sorted) {
    if (existingIds.has(entry.node.id)) {
      continue;
    }
    const clampedIndex = Math.max(0, Math.min(entry.index, next.length));
    next.splice(clampedIndex, 0, cloneNode(entry.node));
    existingIds.add(entry.node.id);
  }
  return next;
}

function insertIndexedEdges(
  edges: readonly WorkflowEdge[],
  entries: readonly IndexedEdge[],
): WorkflowEdge[] {
  const existingKeys = new Set(edges.map((e) => edgeIdentityKey(e)));
  const next = [...edges];
  const sorted = [...entries].sort((a, b) => a.index - b.index);
  for (const entry of sorted) {
    const key = edgeIdentityKey(entry.edge);
    if (existingKeys.has(key)) {
      continue;
    }
    const clampedIndex = Math.max(0, Math.min(entry.index, next.length));
    next.splice(clampedIndex, 0, cloneEdge(entry.edge));
    existingKeys.add(key);
  }
  return next;
}

export class AddNodesCommand implements EditorCommand {
  readonly label: string;
  private readonly nodes: readonly WorkflowNode[];

  constructor(nodes: readonly WorkflowNode[], label = "Add step") {
    this.label = label;
    this.nodes = nodes.map(cloneNode);
  }

  apply(graph: WorkflowGraph): WorkflowGraph {
    const existingIds = new Set(graph.nodes.map((n) => n.id));
    const toAdd = this.nodes.filter((n) => !existingIds.has(n.id)).map(cloneNode);
    if (toAdd.length === 0) {
      return graph;
    }
    return {
      nodes: [...graph.nodes, ...toAdd],
      edges: graph.edges,
    };
  }

  invert(): EditorCommand {
    const indexed = this.nodes.map((node, offset) => ({
      index: Number.MAX_SAFE_INTEGER - (this.nodes.length - offset),
      node: cloneNode(node),
    }));
    return new RemoveNodesCommand(indexed, [], this.label);
  }
}

export class RestoreNodesCommand implements EditorCommand {
  readonly label: string;
  private readonly nodes: readonly IndexedNode[];
  private readonly edges: readonly IndexedEdge[];

  constructor(nodes: readonly IndexedNode[], edges: readonly IndexedEdge[], label = "Delete step") {
    this.label = label;
    this.nodes = nodes.map((entry) => ({ index: entry.index, node: cloneNode(entry.node) }));
    this.edges = edges.map((entry) => ({ index: entry.index, edge: cloneEdge(entry.edge) }));
  }

  apply(graph: WorkflowGraph): WorkflowGraph {
    return {
      nodes: insertIndexedNodes(graph.nodes, this.nodes),
      edges: insertIndexedEdges(graph.edges, this.edges),
    };
  }

  invert(): EditorCommand {
    return new RemoveNodesCommand(this.nodes, this.edges, this.label);
  }
}

export class RemoveNodesCommand implements EditorCommand {
  readonly label: string;
  private readonly nodes: readonly IndexedNode[];
  private readonly edges: readonly IndexedEdge[];

  constructor(nodes: readonly IndexedNode[], edges: readonly IndexedEdge[], label = "Delete step") {
    this.label = label;
    this.nodes = nodes.map((entry) => ({ index: entry.index, node: cloneNode(entry.node) }));
    this.edges = edges.map((entry) => ({ index: entry.index, edge: cloneEdge(entry.edge) }));
  }

  apply(graph: WorkflowGraph): WorkflowGraph {
    const removedIds = new Set(this.nodes.map((entry) => entry.node.id));
    const removedEdgeKeys = new Set(this.edges.map((entry) => edgeIdentityKey(entry.edge)));
    return {
      nodes: graph.nodes.filter((n) => !removedIds.has(n.id)),
      edges: graph.edges.filter(
        (e) =>
          !removedIds.has(e.source) &&
          !removedIds.has(e.target) &&
          !removedEdgeKeys.has(edgeIdentityKey(e)),
      ),
    };
  }

  invert(): EditorCommand {
    return new RestoreNodesCommand(this.nodes, this.edges, this.label);
  }
}

export class MoveNodesCommand implements EditorCommand {
  readonly label: string;
  private readonly moves: readonly NodePositionMove[];

  constructor(moves: readonly NodePositionMove[], label = "Move step") {
    this.label = label;
    this.moves = moves.map((m) => ({
      nodeId: m.nodeId,
      before: { x: m.before.x, y: m.before.y },
      after: { x: m.after.x, y: m.after.y },
    }));
  }

  apply(graph: WorkflowGraph): WorkflowGraph {
    const byId = new Map(this.moves.map((m) => [m.nodeId, m.after]));
    let changed = false;
    const nodes = graph.nodes.map((node) => {
      const target = byId.get(node.id);
      if (!target || (target.x === node.position.x && target.y === node.position.y)) {
        return node;
      }
      changed = true;
      return { ...node, position: { x: target.x, y: target.y } };
    });
    return changed ? { nodes, edges: graph.edges } : graph;
  }

  invert(): EditorCommand {
    return new MoveNodesCommand(
      this.moves.map((m) => ({
        nodeId: m.nodeId,
        before: m.after,
        after: m.before,
      })),
      this.label,
    );
  }
}

export class AddEdgeCommand implements EditorCommand {
  readonly label: string;
  private readonly edge: WorkflowEdge;

  constructor(edge: WorkflowEdge, label = "Connect steps") {
    this.label = label;
    this.edge = cloneEdge(edge);
  }

  apply(graph: WorkflowGraph): WorkflowGraph {
    const key = edgeIdentityKey(this.edge);
    if (graph.edges.some((e) => edgeIdentityKey(e) === key)) {
      return graph;
    }
    return {
      nodes: graph.nodes,
      edges: [...graph.edges, cloneEdge(this.edge)],
    };
  }

  invert(): EditorCommand {
    return new RemoveEdgesCommand(
      [{ index: Number.MAX_SAFE_INTEGER, edge: cloneEdge(this.edge) }],
      this.label,
    );
  }
}

export class RestoreEdgesCommand implements EditorCommand {
  readonly label: string;
  private readonly edges: readonly IndexedEdge[];

  constructor(edges: readonly IndexedEdge[], label = "Delete connection") {
    this.label = label;
    this.edges = edges.map((entry) => ({ index: entry.index, edge: cloneEdge(entry.edge) }));
  }

  apply(graph: WorkflowGraph): WorkflowGraph {
    return {
      nodes: graph.nodes,
      edges: insertIndexedEdges(graph.edges, this.edges),
    };
  }

  invert(): EditorCommand {
    return new RemoveEdgesCommand(this.edges, this.label);
  }
}

export class RemoveEdgesCommand implements EditorCommand {
  readonly label: string;
  private readonly edges: readonly IndexedEdge[];

  constructor(edges: readonly IndexedEdge[], label = "Delete connection") {
    this.label = label;
    this.edges = edges.map((entry) => ({ index: entry.index, edge: cloneEdge(entry.edge) }));
  }

  apply(graph: WorkflowGraph): WorkflowGraph {
    const removedKeys = new Set(this.edges.map((entry) => edgeIdentityKey(entry.edge)));
    return {
      nodes: graph.nodes,
      edges: graph.edges.filter((e) => !removedKeys.has(edgeIdentityKey(e))),
    };
  }

  invert(): EditorCommand {
    return new RestoreEdgesCommand(this.edges, this.label);
  }
}

export class UpdateStepCommand implements EditorCommand {
  readonly label: string;
  readonly nodeId: string;
  readonly before: StepSnapshot;
  readonly after: StepSnapshot;
  readonly mergeKey?: string;

  constructor(
    nodeId: string,
    before: StepSnapshot,
    after: StepSnapshot,
    label: string,
    mergeKey?: string,
  ) {
    this.nodeId = nodeId;
    this.before = {
      name: before.name,
      parameters: structuredClone(before.parameters),
    };
    this.after = {
      name: after.name,
      parameters: structuredClone(after.parameters),
    };
    this.label = label;
    this.mergeKey = mergeKey;
  }

  apply(graph: WorkflowGraph): WorkflowGraph {
    let changed = false;
    const nodes = graph.nodes.map((node) => {
      if (node.id !== this.nodeId) {
        return node;
      }
      changed = true;
      return {
        ...node,
        name: this.after.name,
        parameters: structuredClone(this.after.parameters),
      };
    });
    return changed ? { nodes, edges: graph.edges } : graph;
  }

  invert(): EditorCommand {
    return new UpdateStepCommand(this.nodeId, this.after, this.before, this.label, this.mergeKey);
  }
}

export function mergeUpdateStepCommands(
  previous: UpdateStepCommand,
  next: UpdateStepCommand,
): UpdateStepCommand {
  return new UpdateStepCommand(
    previous.nodeId,
    previous.before,
    next.after,
    next.label,
    next.mergeKey,
  );
}

export class BatchCommand implements EditorCommand {
  readonly label: string;
  private readonly commands: readonly EditorCommand[];

  constructor(commands: readonly EditorCommand[], label: string) {
    this.commands = [...commands];
    this.label = label;
  }

  apply(graph: WorkflowGraph): WorkflowGraph {
    let current = graph;
    for (const command of this.commands) {
      current = command.apply(current);
    }
    return current;
  }

  invert(): EditorCommand {
    const inverted = [...this.commands].reverse().map((command) => command.invert());
    return new BatchCommand(inverted, this.label);
  }
}

export function renameStepCommand(
  graph: WorkflowGraph,
  nodeId: string,
  rawName: string,
): UpdateStepCommand | null {
  const trimmed = rawName.trim();
  const existing = graph.nodes.find((n) => n.id === nodeId);
  if (!existing || existing.name === trimmed) {
    return null;
  }
  return new UpdateStepCommand(
    nodeId,
    { name: existing.name, parameters: existing.parameters },
    { name: trimmed, parameters: existing.parameters },
    "Rename step",
    `rename:${nodeId}`,
  );
}

export function removeNodesCommand(
  graph: WorkflowGraph,
  nodeIds: readonly string[],
  label = "Delete step",
): RemoveNodesCommand {
  const targetIds = new Set(nodeIds);
  const removedNodes: IndexedNode[] = [];
  graph.nodes.forEach((node, index) => {
    if (targetIds.has(node.id)) {
      removedNodes.push({ index, node });
    }
  });
  const removedEdges: IndexedEdge[] = [];
  graph.edges.forEach((edge, index) => {
    if (targetIds.has(edge.source) || targetIds.has(edge.target)) {
      removedEdges.push({ index, edge });
    }
  });
  return new RemoveNodesCommand(removedNodes, removedEdges, label);
}

export function removeEdgesCommand(
  graph: WorkflowGraph,
  edgeKeys: readonly string[],
  label = "Delete connection",
): RemoveEdgesCommand {
  const targetKeys = new Set(edgeKeys);
  const removedEdges: IndexedEdge[] = [];
  graph.edges.forEach((edge, index) => {
    if (targetKeys.has(edgeIdentityKey(edge))) {
      removedEdges.push({ index, edge });
    }
  });
  return new RemoveEdgesCommand(removedEdges, label);
}

export function deleteSelectionCommand(
  graph: WorkflowGraph,
  nodeIds: readonly string[],
  edgeKeys: readonly string[],
): EditorCommand | null {
  const targetNodeIds = new Set(nodeIds);
  const targetEdgeKeys = new Set(edgeKeys);

  const removedNodes: IndexedNode[] = [];
  graph.nodes.forEach((node, index) => {
    if (targetNodeIds.has(node.id)) {
      removedNodes.push({ index, node });
    }
  });

  const removedEdges: IndexedEdge[] = [];
  graph.edges.forEach((edge, index) => {
    const incident = targetNodeIds.has(edge.source) || targetNodeIds.has(edge.target);
    if (incident || targetEdgeKeys.has(edgeIdentityKey(edge))) {
      removedEdges.push({ index, edge });
    }
  });

  if (removedNodes.length === 0 && removedEdges.length === 0) {
    return null;
  }
  if (removedNodes.length === 0) {
    return new RemoveEdgesCommand(removedEdges, "Delete connection");
  }
  return new RemoveNodesCommand(removedNodes, removedEdges, "Delete step");
}

export interface HistoryState {
  readonly undoStack: readonly EditorCommand[];
  readonly redoStack: readonly EditorCommand[];
}

export const EMPTY_HISTORY: HistoryState = {
  undoStack: [],
  redoStack: [],
};

export function pushHistory(
  state: HistoryState,
  command: EditorCommand,
  maxSteps: number = MAX_HISTORY_STEPS,
): HistoryState {
  const nextUndo = [...state.undoStack, command];
  const trimmed =
    nextUndo.length > maxSteps ? nextUndo.slice(nextUndo.length - maxSteps) : nextUndo;
  return {
    undoStack: trimmed,
    redoStack: [],
  };
}

export function replaceTopHistory(state: HistoryState, command: EditorCommand): HistoryState {
  if (state.undoStack.length === 0) {
    return { undoStack: [command], redoStack: [] };
  }
  return {
    undoStack: [...state.undoStack.slice(0, -1), command],
    redoStack: [],
  };
}

export function undoHistory(
  state: HistoryState,
  graph: WorkflowGraph,
): { state: HistoryState; graph: WorkflowGraph; command: EditorCommand } | null {
  if (state.undoStack.length === 0) {
    return null;
  }
  const command = state.undoStack[state.undoStack.length - 1]!;
  const nextGraph = command.invert().apply(graph);
  return {
    graph: nextGraph,
    command,
    state: {
      undoStack: state.undoStack.slice(0, -1),
      redoStack: [...state.redoStack, command],
    },
  };
}

export function redoHistory(
  state: HistoryState,
  graph: WorkflowGraph,
): { state: HistoryState; graph: WorkflowGraph; command: EditorCommand } | null {
  if (state.redoStack.length === 0) {
    return null;
  }
  const command = state.redoStack[state.redoStack.length - 1]!;
  const nextGraph = command.apply(graph);
  return {
    graph: nextGraph,
    command,
    state: {
      undoStack: [...state.undoStack, command],
      redoStack: state.redoStack.slice(0, -1),
    },
  };
}

export class ReplaceGraphCommand implements EditorCommand {
  readonly label: string;
  private readonly before: WorkflowGraph;
  private readonly after: WorkflowGraph;

  constructor(before: WorkflowGraph, after: WorkflowGraph, label = "Restore version") {
    this.label = label;
    this.before = cloneGraph(before);
    this.after = cloneGraph(after);
  }

  apply(): WorkflowGraph {
    return cloneGraph(this.after);
  }

  invert(): EditorCommand {
    return new ReplaceGraphCommand(this.after, this.before, this.label);
  }
}
