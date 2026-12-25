import type { Edge, Node } from "@xyflow/react";
import type { GraphErrorResponse, WorkflowGraph, WorkflowNodeType } from "@/lib/workflow-types";

export interface NodeTypeMeta {
  typeLabel: string;
  shortIcon: string;
  isTrigger: boolean;
  isWebhook?: boolean;
  outputs: readonly string[];
}

export const NODE_TYPE_META: Record<WorkflowNodeType, NodeTypeMeta> = {
  manualTrigger: {
    typeLabel: "Manual trigger",
    shortIcon: "▶",
    isTrigger: true,
    outputs: ["main"],
  },
  webhookTrigger: {
    typeLabel: "Webhook",
    shortIcon: "⚡",
    isTrigger: true,
    isWebhook: true,
    outputs: ["main"],
  },
  set: {
    typeLabel: "Set",
    shortIcon: "≡",
    isTrigger: false,
    outputs: ["main"],
  },
  if: {
    typeLabel: "If",
    shortIcon: "⑂",
    isTrigger: false,
    outputs: ["true", "false"],
  },
  httpRequest: {
    typeLabel: "HTTP request",
    shortIcon: "↗",
    isTrigger: false,
    outputs: ["main"],
  },
};

export type NodeRunVisualStatus = "queued" | "running" | "succeeded" | "failed" | "not_run";

export interface NodeRunVisualState {
  status: NodeRunVisualStatus;
  errorMessage: string | null;
  selected: boolean;
}

export interface WorkflowNodeData extends Record<string, unknown> {
  label: string;
  nodeType: WorkflowNodeType;
  typeLabel: string;
  shortIcon: string;
  isTrigger: boolean;
  outputs: readonly string[];
  errors: GraphErrorResponse[];
  needsSetup?: boolean;
  runState?: NodeRunVisualState;
}

export type FlowWorkflowNode = Node<WorkflowNodeData, "workflowNode">;

export interface FlowGraphResult {
  nodes: FlowWorkflowNode[];
  edges: Edge[];
  unattachedErrors: GraphErrorResponse[];
}

export function graphToFlow(graph: WorkflowGraph, errors: GraphErrorResponse[]): FlowGraphResult {
  const nodeTypeById = new Map<string, WorkflowNodeType>();
  const errorsByNodeId = new Map<string, GraphErrorResponse[]>();

  for (const node of graph.nodes) {
    nodeTypeById.set(node.id, node.type);
    errorsByNodeId.set(node.id, []);
  }

  const unattachedErrors: GraphErrorResponse[] = [];
  for (const err of errors) {
    if (err.nodeId !== null && errorsByNodeId.has(err.nodeId)) {
      errorsByNodeId.get(err.nodeId)?.push(err);
    } else {
      unattachedErrors.push(err);
    }
  }

  const nodes: FlowWorkflowNode[] = graph.nodes.map((node) => {
    const meta = NODE_TYPE_META[node.type];
    return {
      id: node.id,
      type: "workflowNode",
      position: { x: node.position.x, y: node.position.y },
      draggable: false,
      connectable: false,
      selectable: true,
      data: {
        label: node.name,
        nodeType: node.type,
        typeLabel: meta.typeLabel,
        shortIcon: meta.shortIcon,
        isTrigger: meta.isTrigger,
        outputs: meta.outputs,
        errors: errorsByNodeId.get(node.id) ?? [],
      },
    };
  });

  const edges: Edge[] = graph.edges.map((edge, idx) => {
    const sourceType = nodeTypeById.get(edge.source);
    const isIfSource = sourceType === "if";
    return {
      id: `${edge.source}:${edge.sourceOutput}->${edge.target}:${idx}`,
      source: edge.source,
      sourceHandle: edge.sourceOutput,
      target: edge.target,
      targetHandle: "in",
      type: "smoothstep",
      label: isIfSource ? edge.sourceOutput : undefined,
    };
  });

  return { nodes, edges, unattachedErrors };
}
