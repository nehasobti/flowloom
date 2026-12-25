import { canEditWorkflows, type WorkflowGraph, type WorkflowNodeType } from "./workflow-types";
import type { WorkspaceRole } from "./workspace-types";

export type RunStatus = "queued" | "running" | "succeeded" | "failed";

export type NodeExecutionStatus = "queued" | "running" | "succeeded" | "failed";

export interface RunErrorDetail {
  code: string;
  message: string;
}

export interface StartRunResponse {
  id: string;
  status: RunStatus;
}

export interface RunSummaryResponse {
  id: string;
  status: RunStatus;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
  versionNumber?: number | null;
}

export interface RunListResponse {
  runs: RunSummaryResponse[];
}

export interface NodeExecutionResponse {
  nodeId: string;
  name: string;
  type: WorkflowNodeType;
  status: NodeExecutionStatus;
  attempt: number;
  input: Record<string, unknown> | null;
  output: Record<string, unknown> | null;
  outputPort: string | null;
  error: RunErrorDetail | null;
  startedAt: string | null;
  finishedAt: string | null;
}

export interface RunDetailResponse {
  id: string;
  workflowId: string;
  status: RunStatus;
  triggerType: string;
  payload: Record<string, unknown>;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
  error: RunErrorDetail | null;
  nodes: NodeExecutionResponse[];
  versionNumber?: number | null;
}

export const MAX_RUN_PAYLOAD_BYTES = 256 * 1024;

export const DEFAULT_TEST_PAYLOAD_TEXT = JSON.stringify({ name: "Dana", amount: 250 }, null, 2);

export function isRunTerminal(status: RunStatus): boolean {
  return status === "succeeded" || status === "failed";
}

export function canStartRuns(role: WorkspaceRole): boolean {
  return canEditWorkflows(role);
}

export function hasManualTrigger(graph: WorkflowGraph): boolean {
  return graph.nodes.some((node) => node.type === "manualTrigger");
}

export function hasWebhookTrigger(graph: WorkflowGraph): boolean {
  return graph.nodes.some((node) => node.type === "webhookTrigger");
}

export function hasRunnableTrigger(graph: WorkflowGraph): boolean {
  return hasManualTrigger(graph) || hasWebhookTrigger(graph);
}

export function formatRunStatus(status: RunStatus | NodeExecutionStatus): string {
  switch (status) {
    case "queued":
      return "Queued";
    case "running":
      return "Running";
    case "succeeded":
      return "Succeeded";
    case "failed":
      return "Failed";
  }
}

export function formatDurationMs(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) {
    return "0 ms";
  }
  if (ms < 1000) {
    return `${Math.round(ms)} ms`;
  }
  if (ms < 60_000) {
    return `${(ms / 1000).toFixed(1)} s`;
  }
  const totalSeconds = Math.floor(ms / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}m ${seconds}s`;
}

export function computeDurationMs(
  startedAt: string | null,
  finishedAt: string | null,
  nowMs: number = Date.now(),
): number | null {
  if (!startedAt) {
    return null;
  }
  const startMs = Date.parse(startedAt);
  if (Number.isNaN(startMs)) {
    return null;
  }
  const endMs = finishedAt ? Date.parse(finishedAt) : nowMs;
  if (Number.isNaN(endMs)) {
    return null;
  }
  return Math.max(0, endMs - startMs);
}

export function formatRunRelativeTime(isoDate: string, now: Date = new Date()): string {
  const timestamp = Date.parse(isoDate);
  if (Number.isNaN(timestamp)) {
    return isoDate;
  }
  const diffSeconds = Math.max(0, Math.floor((now.getTime() - timestamp) / 1000));
  if (diffSeconds < 60) {
    return `${diffSeconds} sec ago`;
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
  return `${diffDays} days ago`;
}

export type PayloadValidationResult =
  { ok: true; payload: Record<string, unknown> } | { ok: false; error: string };

export function validateTestPayload(raw: string): PayloadValidationResult {
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return { ok: false, error: "Test data must be a JSON object." };
  }

  const rawBytes = new TextEncoder().encode(raw).length;
  if (rawBytes > MAX_RUN_PAYLOAD_BYTES) {
    return { ok: false, error: "Test data exceeds the 256 KiB limit." };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return { ok: false, error: "Invalid JSON. Enter a valid JSON object." };
  }

  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    return {
      ok: false,
      error: 'Test data must be a JSON object (for example {"name": "Dana"}).',
    };
  }

  const wrappedBytes = new TextEncoder().encode(JSON.stringify({ payload: parsed })).length;
  if (wrappedBytes > MAX_RUN_PAYLOAD_BYTES) {
    return { ok: false, error: "Test data exceeds the 256 KiB limit." };
  }

  return { ok: true, payload: parsed as Record<string, unknown> };
}
