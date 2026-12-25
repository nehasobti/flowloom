import type { WorkspaceRole } from "./workspace-types";

export type WorkflowNodeType = "manualTrigger" | "webhookTrigger" | "if" | "set" | "httpRequest";

export interface WorkflowNodePosition {
  x: number;
  y: number;
}

export interface WorkflowNode {
  id: string;
  type: WorkflowNodeType;
  name: string;
  parameters: Record<string, unknown>;
  position: WorkflowNodePosition;
}

export interface WorkflowEdge {
  source: string;
  sourceOutput: string;
  target: string;
}

export interface WorkflowGraph {
  nodes: WorkflowNode[];
  edges: WorkflowEdge[];
}

export interface GraphErrorResponse {
  code: string;
  nodeId: string | null;
  message: string;
}

export interface ExpressionSyntaxError {
  start: number;
  end: number;
  message: string;
}

export interface ExpressionValidationItem {
  errors: ExpressionSyntaxError[];
}

export interface ExpressionFunctionParam {
  name: string;
  type: string;
  optional: boolean;
  variadic: boolean;
}

export interface ExpressionFunctionInfo {
  name: string;
  signature: string;
  description: string;
  example: string;
  params?: ExpressionFunctionParam[];
}

export type ExpressionFieldShapeType =
  "any" | "null" | "boolean" | "number" | "text" | "list" | "object";

export interface ExpressionFieldEntry {
  name: string;
  shape: ExpressionFieldShape;
}

export interface ExpressionFieldShape {
  type: ExpressionFieldShapeType;
  open?: boolean;
  fields?: ExpressionFieldEntry[];
}

export interface ExpressionStepFields {
  name: string;
  output: ExpressionFieldShape;
}

export interface ExpressionFieldsResponse {
  input: ExpressionFieldShape;
  steps: ExpressionStepFields[];
  trigger: ExpressionFieldShape;
}

export type ExpressionPreviewItem = { ok: true; value: unknown } | { ok: false; message: string };

export interface PublishedByResponse {
  id: string;
  displayName: string;
}

export interface PublishedWorkflowInfo {
  versionNumber: number;
  publishedAt: string;
  publishedBy: PublishedByResponse;
  hasUnpublishedChanges: boolean;
  webhookNodeIds?: string[];
}

export interface PublishWorkflowResponse {
  versionNumber: number;
  message: string | null;
  publishedAt: string;
  publishedBy: PublishedByResponse;
}

export interface WorkflowVersionSummary {
  versionNumber: number;
  message: string | null;
  publishedAt: string;
  publishedBy: PublishedByResponse;
  isLive: boolean;
}

export interface WorkflowVersionListResponse {
  versions: WorkflowVersionSummary[];
  nextBefore: number | null;
}

export interface WorkflowVersionDetail extends WorkflowVersionSummary {
  graph: WorkflowGraph;
}

export interface WorkflowSummaryResponse {
  id: string;
  name: string;
  updatedAt: string;
  publishedVersionNumber?: number | null;
}

export interface WorkflowListResponse {
  workflows: WorkflowSummaryResponse[];
}

export interface WorkflowResponse {
  id: string;
  workspaceId: string;
  name: string;
  revision: number;
  graph: WorkflowGraph;
  errors: GraphErrorResponse[];
  createdAt: string;
  updatedAt: string;
  published?: PublishedWorkflowInfo | null;
}

export interface SaveWorkflowDraftInput {
  name: string;
  revision: number;
  graph: WorkflowGraph;
}

export type WorkflowTemplateChoice = "blank" | "lead-routing";

export interface CreateWorkflowActionState {
  name: string;
  template: WorkflowTemplateChoice;
  fieldError?: string;
  formError?: string;
  submissionId: number;
}

const UUID_REGEX = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;

export function isUuid(value: string): boolean {
  return UUID_REGEX.test(value);
}

export function canEditWorkflows(role: WorkspaceRole): boolean {
  return role === "owner" || role === "admin" || role === "editor";
}

export const EXAMPLE_LEAD_ROUTING_GRAPH: WorkflowGraph = {
  nodes: [
    {
      id: "start",
      type: "manualTrigger",
      name: "Start",
      parameters: {},
      position: { x: 40, y: 140 },
    },
    {
      id: "add-source",
      type: "set",
      name: "Add source",
      parameters: {
        values: { source: "website" },
        keepInput: true,
      },
      position: { x: 320, y: 140 },
    },
    {
      id: "big-deal",
      type: "if",
      name: "Big deal?",
      parameters: {
        path: "amount",
        operator: "greaterThan",
        value: 100,
      },
      position: { x: 600, y: 140 },
    },
    {
      id: "mark-vip",
      type: "set",
      name: "Mark VIP",
      parameters: {
        values: { tier: "vip" },
        keepInput: true,
      },
      position: { x: 920, y: 40 },
    },
    {
      id: "mark-standard",
      type: "set",
      name: "Mark standard",
      parameters: {
        values: { tier: "standard" },
        keepInput: true,
      },
      position: { x: 920, y: 240 },
    },
  ],
  edges: [
    { source: "start", sourceOutput: "main", target: "add-source" },
    { source: "add-source", sourceOutput: "main", target: "big-deal" },
    { source: "big-deal", sourceOutput: "true", target: "mark-vip" },
    { source: "big-deal", sourceOutput: "false", target: "mark-standard" },
  ],
};

export function formatRelativeTime(isoDate: string, now: Date = new Date()): string {
  const timestamp = Date.parse(isoDate);
  if (Number.isNaN(timestamp)) {
    return isoDate;
  }
  const diffSeconds = Math.max(0, Math.floor((now.getTime() - timestamp) / 1000));
  if (diffSeconds < 60) {
    return "just now";
  }
  const diffMinutes = Math.floor(diffSeconds / 60);
  if (diffMinutes < 60) {
    return `${diffMinutes} min ago`;
  }
  const diffHours = Math.floor(diffMinutes / 60);
  if (diffHours < 24) {
    return `${diffHours} hr ago`;
  }
  const diffDays = Math.floor(diffHours / 24);
  if (diffDays === 1) {
    return "1 day ago";
  }
  if (diffDays < 30) {
    return `${diffDays} days ago`;
  }
  const diffMonths = Math.floor(diffDays / 30);
  if (diffMonths === 1) {
    return "1 mo ago";
  }
  if (diffMonths < 12) {
    return `${diffMonths} mo ago`;
  }
  const diffYears = Math.floor(diffDays / 365);
  return diffYears === 1 ? "1 yr ago" : `${diffYears} yr ago`;
}

export function formatFullDateTime(isoDate: string): string {
  const timestamp = Date.parse(isoDate);
  if (Number.isNaN(timestamp)) {
    return isoDate;
  }
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "medium",
  }).format(new Date(timestamp));
}

export function resolveInitialVersionNotice(
  hasVersionParam: boolean,
  parsedVersionNumber: number | null,
  resultKind: string | null,
): string | null {
  if (!hasVersionParam) {
    return null;
  }
  if (parsedVersionNumber === null || resultKind === "notFound") {
    return "Version not found. Showing the current draft.";
  }
  if (resultKind === "ok") {
    return null;
  }
  return "Couldn't load version. Showing the current draft.";
}
