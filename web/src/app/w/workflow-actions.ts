"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import {
  checkWorkflowExpressions,
  createWebhook,
  createWorkflow,
  getWorkflowExpressionFields,
  getWorkflowVersion,
  listExpressionFunctions,
  listWebhooks,
  listWorkflowVersions,
  listWorkspaces,
  previewExpressions,
  publishWorkflow,
  saveWorkflowDraft,
  validateExpressions,
  type PublishWorkflowErrorCode,
  type WebhookEndpointSummary,
} from "@/lib/server/backend";
import { getPublicApiBaseUrl } from "@/lib/server/config";
import { ACCESS_TOKEN_COOKIE } from "@/lib/server/session-cookies";
import {
  EXAMPLE_LEAD_ROUTING_GRAPH,
  isUuid,
  type CreateWorkflowActionState,
  type ExpressionFieldsResponse,
  type ExpressionFunctionInfo,
  type ExpressionPreviewItem,
  type ExpressionValidationItem,
  type PublishWorkflowResponse,
  type SaveWorkflowDraftInput,
  type WorkflowGraph,
  type WorkflowResponse,
  type WorkflowTemplateChoice,
  type WorkflowVersionDetail,
  type WorkflowVersionListResponse,
} from "@/lib/workflow-types";

const UNAVAILABLE_MESSAGE = "Flowloom is unavailable. Try again in a moment.";

function parseTemplateChoice(raw: string): WorkflowTemplateChoice {
  return raw === "lead-routing" ? "lead-routing" : "blank";
}

export async function createWorkflowAction(
  prevState: CreateWorkflowActionState,
  formData: FormData,
): Promise<CreateWorkflowActionState> {
  const workspaceId = String(formData.get("workspaceId") ?? "");
  const workspaceSlug = String(formData.get("workspaceSlug") ?? "");
  const rawName = String(formData.get("name") ?? "");
  const trimmedName = rawName.trim();
  const template = parseTemplateChoice(String(formData.get("template") ?? "blank"));

  const accessToken = (await cookies()).get(ACCESS_TOKEN_COOKIE)?.value;
  if (!accessToken) {
    redirect("/login");
  }

  const codePointLength = Array.from(trimmedName).length;
  if (codePointLength < 1 || codePointLength > 100) {
    return {
      name: rawName,
      template,
      fieldError: "Workflow name must be between 1 and 100 characters.",
      submissionId: prevState.submissionId + 1,
    };
  }

  const created = await createWorkflow(accessToken, workspaceId, trimmedName);

  if (created.kind === "unauthorized") {
    redirect("/auth/clear-session");
  }
  if (created.kind === "fieldErrors") {
    const nameErr = created.errors.find((e) => e.field === "name" || e.code === "invalid_name");
    return {
      name: rawName,
      template,
      fieldError: nameErr?.message ?? "Enter a valid workflow name.",
      submissionId: prevState.submissionId + 1,
    };
  }
  if (created.kind === "forbidden") {
    return {
      name: rawName,
      template,
      formError: "You do not have permission to create workflows in this workspace.",
      submissionId: prevState.submissionId + 1,
    };
  }
  if (created.kind === "notFound") {
    return {
      name: rawName,
      template,
      formError: "Workspace not found.",
      submissionId: prevState.submissionId + 1,
    };
  }
  if (created.kind !== "ok") {
    return {
      name: rawName,
      template,
      formError: UNAVAILABLE_MESSAGE,
      submissionId: prevState.submissionId + 1,
    };
  }

  if (template === "lead-routing") {
    const saved = await saveWorkflowDraft(accessToken, workspaceId, created.data.id, {
      name: created.data.name,
      revision: created.data.revision,
      graph: EXAMPLE_LEAD_ROUTING_GRAPH,
    });
    if (saved.kind === "unauthorized") {
      redirect("/auth/clear-session");
    }
    if (saved.kind !== "ok") {
      return {
        name: rawName,
        template,
        formError: UNAVAILABLE_MESSAGE,
        submissionId: prevState.submissionId + 1,
      };
    }
  }

  redirect(`/w/${encodeURIComponent(workspaceSlug)}/workflows/${created.data.id}`);
}

export type SaveWorkflowDraftActionResult =
  | { ok: true; workflow: WorkflowResponse }
  | { ok: false; kind: "conflict" | "invalid" | "unavailable" | "forbidden" | "unauthorized" };

export async function saveWorkflowDraftAction(
  workspaceSlug: string,
  workflowId: string,
  input: SaveWorkflowDraftInput,
): Promise<SaveWorkflowDraftActionResult> {
  if (!isUuid(workflowId)) {
    return { ok: false, kind: "invalid" };
  }

  const accessToken = (await cookies()).get(ACCESS_TOKEN_COOKIE)?.value;
  if (!accessToken) {
    return { ok: false, kind: "unauthorized" };
  }

  const workspacesResult = await listWorkspaces(accessToken);
  if (workspacesResult.kind === "unauthorized") {
    return { ok: false, kind: "unauthorized" };
  }
  if (workspacesResult.kind !== "ok") {
    return { ok: false, kind: "unavailable" };
  }

  const workspace = workspacesResult.data.find((w) => w.slug === workspaceSlug);
  if (!workspace) {
    return { ok: false, kind: "forbidden" };
  }

  const saved = await saveWorkflowDraft(accessToken, workspace.id, workflowId, input);
  if (saved.kind === "ok") {
    return { ok: true, workflow: saved.data };
  }
  if (saved.kind === "unauthorized") {
    return { ok: false, kind: "unauthorized" };
  }
  if (saved.kind === "conflict") {
    return { ok: false, kind: "conflict" };
  }
  if (saved.kind === "forbidden") {
    return { ok: false, kind: "forbidden" };
  }
  if (saved.kind === "fieldErrors" || saved.kind === "invalid") {
    return { ok: false, kind: "invalid" };
  }
  return { ok: false, kind: "unavailable" };
}

export type PublishWorkflowActionResult =
  | { ok: true; published: PublishWorkflowResponse }
  | { ok: false; kind: "unauthorized" }
  | { ok: false; kind: "error"; code: PublishWorkflowErrorCode; message: string };

export async function publishWorkflowAction(
  workspaceSlug: string,
  workflowId: string,
  revision: number,
  message: string | null,
): Promise<PublishWorkflowActionResult> {
  if (!isUuid(workflowId)) {
    return {
      ok: false,
      kind: "error",
      code: "not_found",
      message: "This workflow could not be found.",
    };
  }

  const accessToken = (await cookies()).get(ACCESS_TOKEN_COOKIE)?.value;
  if (!accessToken) {
    return { ok: false, kind: "unauthorized" };
  }

  const workspacesResult = await listWorkspaces(accessToken);
  if (workspacesResult.kind === "unauthorized") {
    return { ok: false, kind: "unauthorized" };
  }
  if (workspacesResult.kind !== "ok") {
    return {
      ok: false,
      kind: "error",
      code: "unavailable",
      message: UNAVAILABLE_MESSAGE,
    };
  }

  const workspace = workspacesResult.data.find((w) => w.slug === workspaceSlug);
  if (!workspace) {
    return {
      ok: false,
      kind: "error",
      code: "forbidden",
      message: "You don't have permission to publish this workflow.",
    };
  }

  const result = await publishWorkflow(accessToken, workspace.id, workflowId, revision, message);
  if (result.kind === "ok") {
    return { ok: true, published: result.data };
  }
  if (result.kind === "unauthorized") {
    return { ok: false, kind: "unauthorized" };
  }
  return { ok: false, kind: "error", code: result.code, message: result.message };
}

export type ListWorkflowVersionsActionResult =
  | { ok: true; data: WorkflowVersionListResponse }
  | { ok: false; kind: "unauthorized" | "not_found" | "unavailable" };

export async function listWorkflowVersionsAction(
  workspaceSlug: string,
  workflowId: string,
  options: { limit?: number; before?: number | null } = {},
): Promise<ListWorkflowVersionsActionResult> {
  if (!isUuid(workflowId)) {
    return { ok: false, kind: "not_found" };
  }

  const accessToken = (await cookies()).get(ACCESS_TOKEN_COOKIE)?.value;
  if (!accessToken) {
    return { ok: false, kind: "unauthorized" };
  }

  const workspacesResult = await listWorkspaces(accessToken);
  if (workspacesResult.kind === "unauthorized") {
    return { ok: false, kind: "unauthorized" };
  }
  if (workspacesResult.kind !== "ok") {
    return { ok: false, kind: "unavailable" };
  }

  const workspace = workspacesResult.data.find((w) => w.slug === workspaceSlug);
  if (!workspace) {
    return { ok: false, kind: "not_found" };
  }

  const result = await listWorkflowVersions(accessToken, workspace.id, workflowId, options);
  if (result.kind === "ok") {
    return { ok: true, data: result.data };
  }
  if (result.kind === "unauthorized") {
    return { ok: false, kind: "unauthorized" };
  }
  if (result.kind === "notFound") {
    return { ok: false, kind: "not_found" };
  }
  return { ok: false, kind: "unavailable" };
}

export type GetWorkflowVersionActionResult =
  | { ok: true; version: WorkflowVersionDetail }
  | { ok: false; kind: "unauthorized" | "not_found" | "unavailable" };

export async function getWorkflowVersionAction(
  workspaceSlug: string,
  workflowId: string,
  versionNumber: number,
): Promise<GetWorkflowVersionActionResult> {
  if (!isUuid(workflowId) || !Number.isInteger(versionNumber) || versionNumber < 1) {
    return { ok: false, kind: "not_found" };
  }

  const accessToken = (await cookies()).get(ACCESS_TOKEN_COOKIE)?.value;
  if (!accessToken) {
    return { ok: false, kind: "unauthorized" };
  }

  const workspacesResult = await listWorkspaces(accessToken);
  if (workspacesResult.kind === "unauthorized") {
    return { ok: false, kind: "unauthorized" };
  }
  if (workspacesResult.kind !== "ok") {
    return { ok: false, kind: "unavailable" };
  }

  const workspace = workspacesResult.data.find((w) => w.slug === workspaceSlug);
  if (!workspace) {
    return { ok: false, kind: "not_found" };
  }

  const result = await getWorkflowVersion(accessToken, workspace.id, workflowId, versionNumber);
  if (result.kind === "ok") {
    return { ok: true, version: result.data };
  }
  if (result.kind === "unauthorized") {
    return { ok: false, kind: "unauthorized" };
  }
  if (result.kind === "notFound") {
    return { ok: false, kind: "not_found" };
  }
  return { ok: false, kind: "unavailable" };
}

export type WebhookActionErrorKind =
  "invalid" | "forbidden" | "unauthorized" | "not_found" | "unavailable";

export type ListWebhooksActionResult =
  { ok: true; endpoints: WebhookEndpointSummary[] } | { ok: false; kind: WebhookActionErrorKind };

export type CreateWebhookActionResult =
  { ok: true; url: string } | { ok: false; kind: WebhookActionErrorKind };

export async function listWebhooksAction(
  workspaceSlug: string,
  workflowId: string,
): Promise<ListWebhooksActionResult> {
  if (!isUuid(workflowId)) {
    return { ok: false, kind: "invalid" };
  }
  const accessToken = (await cookies()).get(ACCESS_TOKEN_COOKIE)?.value;
  if (!accessToken) {
    return { ok: false, kind: "unauthorized" };
  }

  const workspacesResult = await listWorkspaces(accessToken);
  if (workspacesResult.kind === "unauthorized") {
    return { ok: false, kind: "unauthorized" };
  }
  if (workspacesResult.kind !== "ok") {
    return { ok: false, kind: "unavailable" };
  }

  const workspace = workspacesResult.data.find((w) => w.slug === workspaceSlug);
  if (!workspace) {
    return { ok: false, kind: "forbidden" };
  }

  const result = await listWebhooks(accessToken, workspace.id, workflowId);
  if (result.kind === "ok") {
    return { ok: true, endpoints: result.data };
  }
  if (result.kind === "unauthorized") {
    return { ok: false, kind: "unauthorized" };
  }
  if (result.kind === "forbidden") {
    return { ok: false, kind: "forbidden" };
  }
  if (result.kind === "notFound") {
    return { ok: false, kind: "not_found" };
  }
  return { ok: false, kind: "unavailable" };
}

export async function createWebhookAction(
  workspaceSlug: string,
  workflowId: string,
  nodeId: string,
): Promise<CreateWebhookActionResult> {
  if (!isUuid(workflowId) || nodeId.trim().length === 0) {
    return { ok: false, kind: "invalid" };
  }
  const accessToken = (await cookies()).get(ACCESS_TOKEN_COOKIE)?.value;
  if (!accessToken) {
    return { ok: false, kind: "unauthorized" };
  }

  const workspacesResult = await listWorkspaces(accessToken);
  if (workspacesResult.kind === "unauthorized") {
    return { ok: false, kind: "unauthorized" };
  }
  if (workspacesResult.kind !== "ok") {
    return { ok: false, kind: "unavailable" };
  }

  const workspace = workspacesResult.data.find((w) => w.slug === workspaceSlug);
  if (!workspace) {
    return { ok: false, kind: "forbidden" };
  }

  const result = await createWebhook(accessToken, workspace.id, workflowId, nodeId);
  if (result.kind === "ok") {
    const base = getPublicApiBaseUrl();
    const rel = result.data.url.startsWith("/") ? result.data.url : `/${result.data.url}`;
    return { ok: true, url: `${base}${rel}` };
  }
  if (result.kind === "unauthorized") {
    return { ok: false, kind: "unauthorized" };
  }
  if (result.kind === "forbidden") {
    return { ok: false, kind: "forbidden" };
  }
  if (result.kind === "notFound") {
    return { ok: false, kind: "not_found" };
  }
  if (result.kind === "invalid") {
    return { ok: false, kind: "invalid" };
  }
  return { ok: false, kind: "unavailable" };
}

export type ValidateExpressionsActionResult =
  | { ok: true; results: ExpressionValidationItem[] }
  | { ok: false; kind: "invalid" | "unauthorized" | "unavailable" };

export async function validateExpressionsAction(
  texts: string[],
): Promise<ValidateExpressionsActionResult> {
  if (!Array.isArray(texts) || texts.length === 0) {
    return { ok: true, results: [] };
  }
  const accessToken = (await cookies()).get(ACCESS_TOKEN_COOKIE)?.value;
  if (!accessToken) {
    return { ok: false, kind: "unauthorized" };
  }
  const result = await validateExpressions(accessToken, texts);
  if (result.kind === "ok") {
    return { ok: true, results: result.data };
  }
  if (result.kind === "unauthorized") {
    return { ok: false, kind: "unauthorized" };
  }
  if (result.kind === "invalid") {
    return { ok: false, kind: "invalid" };
  }
  return { ok: false, kind: "unavailable" };
}

export type ListExpressionFunctionsActionResult =
  | { ok: true; functions: ExpressionFunctionInfo[] }
  | { ok: false; kind: "unauthorized" | "unavailable" };

export async function listExpressionFunctionsAction(): Promise<ListExpressionFunctionsActionResult> {
  const accessToken = (await cookies()).get(ACCESS_TOKEN_COOKIE)?.value;
  if (!accessToken) {
    return { ok: false, kind: "unauthorized" };
  }
  const result = await listExpressionFunctions(accessToken);
  if (result.kind === "ok") {
    return { ok: true, functions: result.data };
  }
  if (result.kind === "unauthorized") {
    return { ok: false, kind: "unauthorized" };
  }
  return { ok: false, kind: "unavailable" };
}

export type PreviewExpressionsActionResult =
  | { ok: true; results: ExpressionPreviewItem[] }
  | { ok: false; kind: "invalid" | "unauthorized" | "forbidden" | "not_found" | "unavailable" };

export async function previewExpressionsAction(
  workspaceSlug: string,
  workflowId: string,
  runId: string,
  nodeId: string,
  texts: string[],
): Promise<PreviewExpressionsActionResult> {
  if (!isUuid(workflowId) || !isUuid(runId) || nodeId.trim().length === 0) {
    return { ok: false, kind: "invalid" };
  }
  if (!Array.isArray(texts) || texts.length === 0) {
    return { ok: true, results: [] };
  }

  const accessToken = (await cookies()).get(ACCESS_TOKEN_COOKIE)?.value;
  if (!accessToken) {
    return { ok: false, kind: "unauthorized" };
  }

  const workspacesResult = await listWorkspaces(accessToken);
  if (workspacesResult.kind === "unauthorized") {
    return { ok: false, kind: "unauthorized" };
  }
  if (workspacesResult.kind !== "ok") {
    return { ok: false, kind: "unavailable" };
  }

  const workspace = workspacesResult.data.find((w) => w.slug === workspaceSlug);
  if (!workspace) {
    return { ok: false, kind: "forbidden" };
  }

  const result = await previewExpressions(
    accessToken,
    workspace.id,
    workflowId,
    runId,
    nodeId,
    texts,
  );
  if (result.kind === "ok") {
    return { ok: true, results: result.data };
  }
  if (result.kind === "unauthorized") {
    return { ok: false, kind: "unauthorized" };
  }
  if (result.kind === "forbidden") {
    return { ok: false, kind: "forbidden" };
  }
  if (result.kind === "notFound") {
    return { ok: false, kind: "not_found" };
  }
  if (result.kind === "invalid") {
    return { ok: false, kind: "invalid" };
  }
  return { ok: false, kind: "unavailable" };
}

export async function checkExpressionsAction(
  workspaceSlug: string,
  workflowId: string,
  graph: WorkflowGraph,
  nodeId: string,
  texts: string[],
): Promise<ValidateExpressionsActionResult> {
  if (!isUuid(workflowId) || nodeId.trim().length === 0) {
    return { ok: false, kind: "invalid" };
  }
  if (!Array.isArray(texts) || texts.length === 0) {
    return { ok: true, results: [] };
  }

  const accessToken = (await cookies()).get(ACCESS_TOKEN_COOKIE)?.value;
  if (!accessToken) {
    return { ok: false, kind: "unauthorized" };
  }

  const workspacesResult = await listWorkspaces(accessToken);
  if (workspacesResult.kind === "unauthorized") {
    return { ok: false, kind: "unauthorized" };
  }
  if (workspacesResult.kind !== "ok") {
    return { ok: false, kind: "unavailable" };
  }

  const workspace = workspacesResult.data.find((w) => w.slug === workspaceSlug);
  if (!workspace) {
    return { ok: false, kind: "unavailable" };
  }

  const result = await checkWorkflowExpressions(
    accessToken,
    workspace.id,
    workflowId,
    graph,
    nodeId,
    texts,
  );
  if (result.kind === "ok") {
    return { ok: true, results: result.data };
  }
  if (result.kind === "unauthorized") {
    return { ok: false, kind: "unauthorized" };
  }
  if (result.kind === "invalid") {
    return { ok: false, kind: "invalid" };
  }
  return { ok: false, kind: "unavailable" };
}

export type ExpressionFieldsActionResult =
  | { ok: true; fields: ExpressionFieldsResponse }
  | { ok: false; kind: "invalid" | "unauthorized" | "unavailable" };

export async function getWorkflowExpressionFieldsAction(
  workspaceSlug: string,
  workflowId: string,
  graph: WorkflowGraph,
  nodeId: string,
): Promise<ExpressionFieldsActionResult> {
  if (!isUuid(workflowId) || nodeId.trim().length === 0) {
    return { ok: false, kind: "invalid" };
  }

  const accessToken = (await cookies()).get(ACCESS_TOKEN_COOKIE)?.value;
  if (!accessToken) {
    return { ok: false, kind: "unauthorized" };
  }

  const workspacesResult = await listWorkspaces(accessToken);
  if (workspacesResult.kind === "unauthorized") {
    return { ok: false, kind: "unauthorized" };
  }
  if (workspacesResult.kind !== "ok") {
    return { ok: false, kind: "unavailable" };
  }

  const workspace = workspacesResult.data.find((w) => w.slug === workspaceSlug);
  if (!workspace) {
    return { ok: false, kind: "unavailable" };
  }

  const result = await getWorkflowExpressionFields(
    accessToken,
    workspace.id,
    workflowId,
    graph,
    nodeId,
  );
  if (result.kind === "ok") {
    return { ok: true, fields: result.data };
  }
  if (result.kind === "unauthorized") {
    return { ok: false, kind: "unauthorized" };
  }
  if (result.kind === "invalid") {
    return { ok: false, kind: "invalid" };
  }
  return { ok: false, kind: "unavailable" };
}
