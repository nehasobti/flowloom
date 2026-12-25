import type { NodeExecutionResponse, RunDetailResponse, RunStatus } from "@/lib/run-types";
import type { WorkflowGraph } from "@/lib/workflow-types";
import { getLastAttemptByNodeId } from "./data-fields";

export interface StepTestRecord {
  runId: string;
  nodeId: string;
  status: RunStatus;
  execution: NodeExecutionResponse | null;
  errorMessage: string | null;
  timedOut: boolean;
  startedAt: string | null;
  finishedAt: string | null;
}

export function getStepTestInputStorageKey(workflowId: string, nodeId: string): string {
  return `flowloom-step-test-input:${workflowId}:${nodeId}`;
}

export function readStoredStepTestInput(workflowId: string, nodeId: string): string | null {
  if (typeof window === "undefined") {
    return null;
  }
  try {
    return window.sessionStorage.getItem(getStepTestInputStorageKey(workflowId, nodeId));
  } catch {
    return null;
  }
}

export function writeStoredStepTestInput(workflowId: string, nodeId: string, value: string): void {
  if (typeof window === "undefined") {
    return;
  }
  try {
    window.sessionStorage.setItem(getStepTestInputStorageKey(workflowId, nodeId), value);
  } catch {
    // Ignore storage quota or blocked storage errors.
  }
}

function isJsonObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export interface ResolveStepTestInputParams {
  workflowId: string;
  graph?: WorkflowGraph;
  nodeId: string;
  sampleRun: RunDetailResponse | null;
  stepTestsByNodeId?: ReadonlyMap<string, StepTestRecord>;
}

/**
 * Resolves the default sample input (priority b -> c -> d, used by Reset and as fallback):
 *   b. this step's input in the loaded run
 *   c. output of the single direct predecessor step (latest succeeded test, else loaded run)
 *   d. {}
 */
export function resolveDefaultStepTestInput({
  graph,
  nodeId,
  sampleRun,
  stepTestsByNodeId,
}: Omit<ResolveStepTestInputParams, "workflowId">): string {
  const attemptsByNode = sampleRun ? getLastAttemptByNodeId(sampleRun) : null;

  // b. This step's input in the loaded run
  const ownExec = attemptsByNode?.get(nodeId) ?? null;
  if (ownExec && isJsonObject(ownExec.input)) {
    return JSON.stringify(ownExec.input, null, 2);
  }

  // c. Output of the step before it, if there is exactly one direct predecessor
  if (graph) {
    const predecessorIds = new Set<string>();
    for (const edge of graph.edges) {
      if (edge.target === nodeId && edge.source !== nodeId) {
        predecessorIds.add(edge.source);
      }
    }
    if (predecessorIds.size === 1) {
      const [prevId] = Array.from(predecessorIds);
      if (prevId) {
        const prevTest = stepTestsByNodeId?.get(prevId) ?? null;
        if (
          prevTest &&
          prevTest.status === "succeeded" &&
          prevTest.execution &&
          isJsonObject(prevTest.execution.output)
        ) {
          return JSON.stringify(prevTest.execution.output, null, 2);
        }
        const prevExec = attemptsByNode?.get(prevId) ?? null;
        if (prevExec && prevExec.status === "succeeded" && isJsonObject(prevExec.output)) {
          return JSON.stringify(prevExec.output, null, 2);
        }
      }
    }
  }

  // d. Empty object
  return "{}";
}

/**
 * Resolves the initial sample input (priority a -> b -> c -> d):
 *   a. what was last used for this step in this browser tab
 *   b..d. resolveDefaultStepTestInput
 */
export function resolveInitialStepTestInput(params: ResolveStepTestInputParams): string {
  const stored = readStoredStepTestInput(params.workflowId, params.nodeId);
  if (stored !== null) {
    return stored;
  }
  return resolveDefaultStepTestInput(params);
}
