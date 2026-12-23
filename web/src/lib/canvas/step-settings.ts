import type { GraphErrorResponse, WorkflowNode } from "@/lib/workflow-types";

export const MAX_NODE_NAME_CODE_POINTS = 100;

export function validateNodeName(
  name: string,
  nodeId: string,
  nodes: readonly WorkflowNode[],
): string | null {
  const trimmed = name.trim();
  if (trimmed.length === 0) {
    return "Give this step a name";
  }
  const codePoints = Array.from(trimmed).length;
  if (codePoints > MAX_NODE_NAME_CODE_POINTS) {
    return "Use 100 characters or fewer";
  }
  const normalized = trimmed.toLowerCase();
  const duplicate = nodes.some(
    (node) => node.id !== nodeId && node.name.trim().toLowerCase() === normalized,
  );
  if (duplicate) {
    return "Another step already uses this name";
  }
  return null;
}

export interface NodeSettingsProblem {
  nodeId: string;
  nodeName: string;
  firstMessage: string;
  fields: Record<string, string>;
}

const SHADOWED_SERVER_ERROR_CODES = new Set([
  "PARAMETER_INVALID",
  "EXPRESSION_INVALID",
  "EXPRESSION_TYPE_ERROR",
]);

/**
 * Hides server PARAMETER_INVALID, EXPRESSION_INVALID, and EXPRESSION_TYPE_ERROR problems for any
 * step that already has a local browser settings problem. Structural graph errors (such as
 * UNREACHABLE_NODE) are never hidden.
 */
export function dedupeServerNodeErrors(
  draftErrors: readonly GraphErrorResponse[],
  settingsProblems: ReadonlyMap<string, NodeSettingsProblem>,
): GraphErrorResponse[] {
  return draftErrors.filter(
    (err) =>
      !(
        SHADOWED_SERVER_ERROR_CODES.has(err.code) &&
        err.nodeId !== null &&
        settingsProblems.has(err.nodeId)
      ),
  );
}
