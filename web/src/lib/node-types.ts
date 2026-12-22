import type { WorkflowNodeType } from "./workflow-types";

export type NodeGroup = "triggers" | "actions";

export interface NodeTypeDescriptor {
  type: WorkflowNodeType;
  version: number;
  label: string;
  defaultName: string;
  description: string;
  group: NodeGroup;
  icon: string;
  trigger: boolean;
  inputs: number;
  outputs: string[];
}

export interface NodeTypeListResponse {
  nodeTypes: NodeTypeDescriptor[];
}
