"use server";

import { cookies } from "next/headers";
import type { RunDetailResponse, RunSummaryResponse, StartRunResponse } from "@/lib/run-types";
import { getRun, listRuns, startRun, startStepTest } from "@/lib/server/backend";
import { ACCESS_TOKEN_COOKIE } from "@/lib/server/session-cookies";
import { isUuid } from "@/lib/workflow-types";

export type StartRunActionResult =
  | { kind: "ok"; run: StartRunResponse }
  | { kind: "error"; message: string }
  | { kind: "unauthorized" };

export type GetRunActionResult =
  | { kind: "ok"; run: RunDetailResponse }
  | { kind: "notFound" }
  | { kind: "forbidden" }
  | { kind: "unauthorized" }
  | { kind: "unavailable" };

export type ListRunsActionResult =
  { kind: "ok"; runs: RunSummaryResponse[] } | { kind: "unauthorized" } | { kind: "unavailable" };

export async function startRunAction(
  workspaceId: string,
  workflowId: string,
  payload: Record<string, unknown>,
): Promise<StartRunActionResult> {
  if (!isUuid(workspaceId) || !isUuid(workflowId)) {
    return { kind: "error", message: "Workflow not found." };
  }
  const accessToken = (await cookies()).get(ACCESS_TOKEN_COOKIE)?.value;
  if (!accessToken) {
    return { kind: "unauthorized" };
  }

  const result = await startRun(accessToken, workspaceId, workflowId, payload);
  if (result.kind === "ok") {
    return { kind: "ok", run: result.data };
  }
  if (result.kind === "unauthorized") {
    return { kind: "unauthorized" };
  }
  return { kind: "error", message: result.message };
}

export async function startStepTestAction(
  workspaceId: string,
  workflowId: string,
  nodeId: string,
  input: Record<string, unknown>,
  sourceRunId: string | null,
): Promise<StartRunActionResult> {
  if (!isUuid(workspaceId) || !isUuid(workflowId) || !nodeId.trim()) {
    return { kind: "error", message: "Step not found." };
  }
  if (sourceRunId !== null && !isUuid(sourceRunId)) {
    return { kind: "error", message: "Source run not found." };
  }
  const accessToken = (await cookies()).get(ACCESS_TOKEN_COOKIE)?.value;
  if (!accessToken) {
    return { kind: "unauthorized" };
  }

  const result = await startStepTest(
    accessToken,
    workspaceId,
    workflowId,
    nodeId,
    input,
    sourceRunId,
  );
  if (result.kind === "ok") {
    return { kind: "ok", run: result.data };
  }
  if (result.kind === "unauthorized") {
    return { kind: "unauthorized" };
  }
  return { kind: "error", message: result.message };
}

export async function getRunAction(
  workspaceId: string,
  workflowId: string,
  runId: string,
): Promise<GetRunActionResult> {
  if (!isUuid(workspaceId) || !isUuid(workflowId) || !isUuid(runId)) {
    return { kind: "notFound" };
  }
  const accessToken = (await cookies()).get(ACCESS_TOKEN_COOKIE)?.value;
  if (!accessToken) {
    return { kind: "unauthorized" };
  }

  const result = await getRun(accessToken, workspaceId, workflowId, runId);
  if (result.kind === "ok") {
    return { kind: "ok", run: result.data };
  }
  if (result.kind === "unauthorized") {
    return { kind: "unauthorized" };
  }
  if (result.kind === "notFound") {
    return { kind: "notFound" };
  }
  if (result.kind === "forbidden") {
    return { kind: "forbidden" };
  }
  return { kind: "unavailable" };
}

export async function listRunsAction(
  workspaceId: string,
  workflowId: string,
): Promise<ListRunsActionResult> {
  if (!isUuid(workspaceId) || !isUuid(workflowId)) {
    return { kind: "unavailable" };
  }
  const accessToken = (await cookies()).get(ACCESS_TOKEN_COOKIE)?.value;
  if (!accessToken) {
    return { kind: "unauthorized" };
  }

  const result = await listRuns(accessToken, workspaceId, workflowId);
  if (result.kind === "ok") {
    return { kind: "ok", runs: result.data };
  }
  if (result.kind === "unauthorized") {
    return { kind: "unauthorized" };
  }
  return { kind: "unavailable" };
}
