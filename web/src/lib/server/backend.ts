import { parseParameterSchema } from "@/lib/canvas/parameter-schema";
import type { NodeGroup, NodeTypeDescriptor } from "@/lib/node-types";
import type {
  NodeExecutionResponse,
  NodeExecutionStatus,
  RunDetailResponse,
  RunErrorDetail,
  RunStatus,
  RunSummaryResponse,
  StartRunResponse,
} from "@/lib/run-types";
import type {
  ExpressionFieldEntry,
  ExpressionFieldShape,
  ExpressionFieldShapeType,
  ExpressionFieldsResponse,
  ExpressionFunctionInfo,
  ExpressionFunctionParam,
  ExpressionPreviewItem,
  ExpressionStepFields,
  ExpressionSyntaxError,
  ExpressionValidationItem,
  GraphErrorResponse,
  PublishWorkflowResponse,
  PublishedByResponse,
  PublishedWorkflowInfo,
  SaveWorkflowDraftInput,
  WorkflowEdge,
  WorkflowGraph,
  WorkflowNode,
  WorkflowNodeType,
  WorkflowResponse,
  WorkflowSummaryResponse,
  WorkflowVersionDetail,
  WorkflowVersionListResponse,
  WorkflowVersionSummary,
} from "@/lib/workflow-types";
import type {
  CreatedInvitationData,
  InvitableRole,
  WorkspaceItem,
  WorkspaceRole,
} from "@/lib/workspace-types";
import { getApiBaseUrl } from "./config";
import type { SessionTokens } from "./session-cookies";

export type FetchLike = typeof globalThis.fetch;

export const DEFAULT_REFRESH_TIMEOUT_MS = 5_000;

export interface FieldError {
  field: string;
  code: string;
  message: string;
}

export interface UserProfile {
  id: string;
  email: string;
  displayName: string;
  createdAt: string;
}

export type BackendResult<T> =
  | { kind: "ok"; data: T }
  | { kind: "fieldErrors"; errors: FieldError[] }
  | { kind: "invalid" }
  | { kind: "conflict" }
  | { kind: "unauthorized" }
  | { kind: "forbidden" }
  | { kind: "notFound" }
  | { kind: "unavailable" };

export interface SignUpInput {
  email: string;
  password: string;
  displayName: string;
}

export interface LoginInput {
  email: string;
  password: string;
}

export interface CreateWorkspaceInput {
  name: string;
  slug: string;
}

export interface InviteMemberInput {
  email: string;
  role: InvitableRole;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isWorkspaceRole(value: unknown): value is WorkspaceRole {
  return value === "owner" || value === "admin" || value === "editor" || value === "viewer";
}

function isInvitableRole(value: unknown): value is InvitableRole {
  return value === "admin" || value === "editor" || value === "viewer";
}

function isWorkflowNodeType(value: unknown): value is WorkflowNodeType {
  return (
    value === "manualTrigger" ||
    value === "webhookTrigger" ||
    value === "if" ||
    value === "set" ||
    value === "httpRequest"
  );
}

function parsePublishedBy(body: unknown): PublishedByResponse | null {
  if (!isRecord(body) || typeof body.id !== "string" || typeof body.displayName !== "string") {
    return null;
  }
  return { id: body.id, displayName: body.displayName };
}

function parsePublishedWorkflowInfo(body: unknown): PublishedWorkflowInfo | null | undefined {
  if (body === null || body === undefined) {
    return null;
  }
  if (
    !isRecord(body) ||
    typeof body.versionNumber !== "number" ||
    typeof body.publishedAt !== "string" ||
    typeof body.hasUnpublishedChanges !== "boolean"
  ) {
    return undefined;
  }
  const publishedBy = parsePublishedBy(body.publishedBy);
  if (!publishedBy) {
    return undefined;
  }
  let webhookNodeIds: string[] | undefined;
  if (body.webhookNodeIds !== undefined) {
    if (
      !Array.isArray(body.webhookNodeIds) ||
      !body.webhookNodeIds.every((id): id is string => typeof id === "string")
    ) {
      return undefined;
    }
    webhookNodeIds = body.webhookNodeIds;
  }
  return {
    versionNumber: body.versionNumber,
    publishedAt: body.publishedAt,
    publishedBy,
    hasUnpublishedChanges: body.hasUnpublishedChanges,
    ...(webhookNodeIds !== undefined ? { webhookNodeIds } : {}),
  };
}

function parsePublishWorkflowResponse(body: unknown): PublishWorkflowResponse | null {
  if (
    !isRecord(body) ||
    typeof body.versionNumber !== "number" ||
    (body.message !== null && body.message !== undefined && typeof body.message !== "string") ||
    typeof body.publishedAt !== "string"
  ) {
    return null;
  }
  const publishedBy = parsePublishedBy(body.publishedBy);
  if (!publishedBy) {
    return null;
  }
  return {
    versionNumber: body.versionNumber,
    message: typeof body.message === "string" ? body.message : null,
    publishedAt: body.publishedAt,
    publishedBy,
  };
}

function parseWorkflowVersionSummary(body: unknown): WorkflowVersionSummary | null {
  if (
    !isRecord(body) ||
    typeof body.versionNumber !== "number" ||
    (body.message !== null && body.message !== undefined && typeof body.message !== "string") ||
    typeof body.publishedAt !== "string" ||
    typeof body.isLive !== "boolean"
  ) {
    return null;
  }
  const publishedBy = parsePublishedBy(body.publishedBy);
  if (!publishedBy) {
    return null;
  }
  return {
    versionNumber: body.versionNumber,
    message: typeof body.message === "string" ? body.message : null,
    publishedAt: body.publishedAt,
    publishedBy,
    isLive: body.isLive,
  };
}

function parseWorkflowVersionList(body: unknown): WorkflowVersionListResponse | null {
  if (!isRecord(body) || !Array.isArray(body.versions)) {
    return null;
  }
  if (
    body.nextBefore !== null &&
    body.nextBefore !== undefined &&
    typeof body.nextBefore !== "number"
  ) {
    return null;
  }
  const versions: WorkflowVersionSummary[] = [];
  for (const entry of body.versions) {
    const parsed = parseWorkflowVersionSummary(entry);
    if (!parsed) {
      return null;
    }
    versions.push(parsed);
  }
  return {
    versions,
    nextBefore: typeof body.nextBefore === "number" ? body.nextBefore : null,
  };
}

function parseWorkflowVersionDetail(body: unknown): WorkflowVersionDetail | null {
  const summary = parseWorkflowVersionSummary(body);
  if (!summary || !isRecord(body)) {
    return null;
  }
  const graph = parseWorkflowGraph(body.graph);
  if (!graph) {
    return null;
  }
  return { ...summary, graph };
}

function parseWorkflowSummary(body: unknown): WorkflowSummaryResponse | null {
  if (
    !isRecord(body) ||
    typeof body.id !== "string" ||
    typeof body.name !== "string" ||
    typeof body.updatedAt !== "string"
  ) {
    return null;
  }
  if (
    body.publishedVersionNumber !== undefined &&
    body.publishedVersionNumber !== null &&
    typeof body.publishedVersionNumber !== "number"
  ) {
    return null;
  }
  return {
    id: body.id,
    name: body.name,
    updatedAt: body.updatedAt,
    publishedVersionNumber:
      typeof body.publishedVersionNumber === "number" ? body.publishedVersionNumber : null,
  };
}

function parseWorkflowList(body: unknown): WorkflowSummaryResponse[] | null {
  if (!isRecord(body) || !Array.isArray(body.workflows)) {
    return null;
  }
  const workflows: WorkflowSummaryResponse[] = [];
  for (const entry of body.workflows) {
    const parsed = parseWorkflowSummary(entry);
    if (!parsed) {
      return null;
    }
    workflows.push(parsed);
  }
  return workflows;
}

function parseWorkflowNode(body: unknown): WorkflowNode | null {
  if (
    !isRecord(body) ||
    typeof body.id !== "string" ||
    !isWorkflowNodeType(body.type) ||
    typeof body.name !== "string" ||
    !isRecord(body.parameters) ||
    !isRecord(body.position) ||
    typeof body.position.x !== "number" ||
    typeof body.position.y !== "number"
  ) {
    return null;
  }
  return {
    id: body.id,
    type: body.type,
    name: body.name,
    parameters: body.parameters,
    position: { x: body.position.x, y: body.position.y },
  };
}

function parseWorkflowEdge(body: unknown): WorkflowEdge | null {
  if (
    !isRecord(body) ||
    typeof body.source !== "string" ||
    typeof body.sourceOutput !== "string" ||
    typeof body.target !== "string"
  ) {
    return null;
  }
  return {
    source: body.source,
    sourceOutput: body.sourceOutput,
    target: body.target,
  };
}

function parseWorkflowGraph(body: unknown): WorkflowGraph | null {
  if (!isRecord(body) || !Array.isArray(body.nodes) || !Array.isArray(body.edges)) {
    return null;
  }
  const nodes: WorkflowNode[] = [];
  for (const entry of body.nodes) {
    const parsed = parseWorkflowNode(entry);
    if (!parsed) {
      return null;
    }
    nodes.push(parsed);
  }
  const edges: WorkflowEdge[] = [];
  for (const entry of body.edges) {
    const parsed = parseWorkflowEdge(entry);
    if (!parsed) {
      return null;
    }
    edges.push(parsed);
  }
  return { nodes, edges };
}

function parseGraphError(body: unknown): GraphErrorResponse | null {
  if (
    !isRecord(body) ||
    typeof body.code !== "string" ||
    (body.nodeId !== null && typeof body.nodeId !== "string") ||
    typeof body.message !== "string"
  ) {
    return null;
  }
  return {
    code: body.code,
    nodeId: body.nodeId,
    message: body.message,
  };
}

function parseWorkflowResponse(body: unknown): WorkflowResponse | null {
  if (
    !isRecord(body) ||
    typeof body.id !== "string" ||
    typeof body.workspaceId !== "string" ||
    typeof body.name !== "string" ||
    typeof body.revision !== "number" ||
    !Array.isArray(body.errors) ||
    typeof body.createdAt !== "string" ||
    typeof body.updatedAt !== "string"
  ) {
    return null;
  }
  const graph = parseWorkflowGraph(body.graph);
  if (!graph) {
    return null;
  }
  const errors: GraphErrorResponse[] = [];
  for (const entry of body.errors) {
    const parsed = parseGraphError(entry);
    if (!parsed) {
      return null;
    }
    errors.push(parsed);
  }
  const published = parsePublishedWorkflowInfo(body.published);
  if (published === undefined) {
    return null;
  }
  return {
    id: body.id,
    workspaceId: body.workspaceId,
    name: body.name,
    revision: body.revision,
    graph,
    errors,
    createdAt: body.createdAt,
    updatedAt: body.updatedAt,
    published,
  };
}

async function readJsonSafely(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

function parseFieldErrors(body: unknown): FieldError[] {
  if (!isRecord(body) || !Array.isArray(body.errors)) {
    return [];
  }
  const result: FieldError[] = [];
  for (const entry of body.errors) {
    if (
      isRecord(entry) &&
      typeof entry.field === "string" &&
      typeof entry.code === "string" &&
      typeof entry.message === "string"
    ) {
      result.push({
        field: entry.field,
        code: entry.code,
        message: entry.message,
      });
    }
  }
  return result;
}

function parseUserProfile(body: unknown): UserProfile | null {
  if (
    !isRecord(body) ||
    typeof body.id !== "string" ||
    typeof body.email !== "string" ||
    typeof body.displayName !== "string" ||
    typeof body.createdAt !== "string"
  ) {
    return null;
  }
  return {
    id: body.id,
    email: body.email,
    displayName: body.displayName,
    createdAt: body.createdAt,
  };
}

function parseSessionTokens(body: unknown): SessionTokens | null {
  if (
    !isRecord(body) ||
    typeof body.accessToken !== "string" ||
    typeof body.expiresAt !== "string" ||
    typeof body.refreshToken !== "string" ||
    typeof body.refreshTokenExpiresAt !== "string"
  ) {
    return null;
  }
  return {
    accessToken: body.accessToken,
    expiresAt: body.expiresAt,
    refreshToken: body.refreshToken,
    refreshTokenExpiresAt: body.refreshTokenExpiresAt,
  };
}

function parseWorkspaceItem(body: unknown): WorkspaceItem | null {
  if (
    !isRecord(body) ||
    typeof body.id !== "string" ||
    typeof body.name !== "string" ||
    typeof body.slug !== "string" ||
    !isWorkspaceRole(body.role) ||
    typeof body.createdAt !== "string"
  ) {
    return null;
  }
  return {
    id: body.id,
    name: body.name,
    slug: body.slug,
    role: body.role,
    createdAt: body.createdAt,
  };
}

function parseWorkspaceList(body: unknown): WorkspaceItem[] | null {
  if (!isRecord(body) || !Array.isArray(body.items)) {
    return null;
  }
  const items: WorkspaceItem[] = [];
  for (const entry of body.items) {
    const parsed = parseWorkspaceItem(entry);
    if (!parsed) {
      return null;
    }
    items.push(parsed);
  }
  return items;
}

function parseCreatedInvitation(body: unknown): CreatedInvitationData | null {
  if (
    !isRecord(body) ||
    typeof body.id !== "string" ||
    typeof body.email !== "string" ||
    !isInvitableRole(body.role) ||
    typeof body.expiresAt !== "string" ||
    typeof body.token !== "string"
  ) {
    return null;
  }
  return {
    id: body.id,
    email: body.email,
    role: body.role,
    expiresAt: body.expiresAt,
    token: body.token,
  };
}

export async function signUp(
  input: SignUpInput,
  fetchImpl: FetchLike = globalThis.fetch,
  baseUrl: string = getApiBaseUrl(),
): Promise<BackendResult<UserProfile>> {
  let response: Response;
  try {
    response = await fetchImpl(`${baseUrl}/api/v1/auth/signup`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(input),
      cache: "no-store",
    });
  } catch {
    return { kind: "unavailable" };
  }

  if (response.status === 201) {
    const profile = parseUserProfile(await readJsonSafely(response));
    return profile ? { kind: "ok", data: profile } : { kind: "unavailable" };
  }
  if (response.status === 400) {
    const errors = parseFieldErrors(await readJsonSafely(response));
    return { kind: "fieldErrors", errors };
  }
  if (response.status === 409) {
    return { kind: "conflict" };
  }
  return { kind: "unavailable" };
}

export async function login(
  input: LoginInput,
  fetchImpl: FetchLike = globalThis.fetch,
  baseUrl: string = getApiBaseUrl(),
): Promise<BackendResult<SessionTokens>> {
  let response: Response;
  try {
    response = await fetchImpl(`${baseUrl}/api/v1/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(input),
      cache: "no-store",
    });
  } catch {
    return { kind: "unavailable" };
  }

  if (response.status === 200) {
    const tokens = parseSessionTokens(await readJsonSafely(response));
    return tokens ? { kind: "ok", data: tokens } : { kind: "unavailable" };
  }
  if (response.status === 401) {
    return { kind: "unauthorized" };
  }
  return { kind: "unavailable" };
}

export async function refreshSession(
  refreshToken: string,
  fetchImpl: FetchLike = globalThis.fetch,
  baseUrl: string = getApiBaseUrl(),
  timeoutMs: number = DEFAULT_REFRESH_TIMEOUT_MS,
): Promise<BackendResult<SessionTokens>> {
  let response: Response;
  try {
    response = await fetchImpl(`${baseUrl}/api/v1/auth/refresh`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ refreshToken }),
      cache: "no-store",
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch {
    return { kind: "unavailable" };
  }

  if (response.status === 200) {
    const tokens = parseSessionTokens(await readJsonSafely(response));
    return tokens ? { kind: "ok", data: tokens } : { kind: "unavailable" };
  }
  if (response.status === 400 || response.status === 401) {
    return { kind: "unauthorized" };
  }
  return { kind: "unavailable" };
}

export async function logout(
  refreshToken: string,
  fetchImpl: FetchLike = globalThis.fetch,
  baseUrl: string = getApiBaseUrl(),
): Promise<void> {
  try {
    await fetchImpl(`${baseUrl}/api/v1/auth/logout`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ refreshToken }),
      cache: "no-store",
    });
  } catch {
    // Ignore network failures on logout; local cookies are still cleared.
  }
}

export async function getMe(
  accessToken: string,
  fetchImpl: FetchLike = globalThis.fetch,
  baseUrl: string = getApiBaseUrl(),
): Promise<BackendResult<UserProfile>> {
  let response: Response;
  try {
    response = await fetchImpl(`${baseUrl}/api/v1/me`, {
      method: "GET",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        Accept: "application/json",
      },
      cache: "no-store",
    });
  } catch {
    return { kind: "unavailable" };
  }

  if (response.status === 200) {
    const profile = parseUserProfile(await readJsonSafely(response));
    return profile ? { kind: "ok", data: profile } : { kind: "unavailable" };
  }
  if (response.status === 401) {
    return { kind: "unauthorized" };
  }
  return { kind: "unavailable" };
}

export async function listWorkspaces(
  accessToken: string,
  fetchImpl: FetchLike = globalThis.fetch,
  baseUrl: string = getApiBaseUrl(),
): Promise<BackendResult<WorkspaceItem[]>> {
  let response: Response;
  try {
    response = await fetchImpl(`${baseUrl}/api/v1/workspaces`, {
      method: "GET",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        Accept: "application/json",
      },
      cache: "no-store",
    });
  } catch {
    return { kind: "unavailable" };
  }

  if (response.status === 200) {
    const items = parseWorkspaceList(await readJsonSafely(response));
    return items ? { kind: "ok", data: items } : { kind: "unavailable" };
  }
  if (response.status === 401) {
    return { kind: "unauthorized" };
  }
  return { kind: "unavailable" };
}

export async function createWorkspace(
  accessToken: string,
  input: CreateWorkspaceInput,
  fetchImpl: FetchLike = globalThis.fetch,
  baseUrl: string = getApiBaseUrl(),
): Promise<BackendResult<WorkspaceItem>> {
  let response: Response;
  try {
    response = await fetchImpl(`${baseUrl}/api/v1/workspaces`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify(input),
      cache: "no-store",
    });
  } catch {
    return { kind: "unavailable" };
  }

  if (response.status === 201) {
    const item = parseWorkspaceItem(await readJsonSafely(response));
    return item ? { kind: "ok", data: item } : { kind: "unavailable" };
  }
  if (response.status === 400) {
    const errors = parseFieldErrors(await readJsonSafely(response));
    return { kind: "fieldErrors", errors };
  }
  if (response.status === 401) {
    return { kind: "unauthorized" };
  }
  if (response.status === 409) {
    return { kind: "conflict" };
  }
  return { kind: "unavailable" };
}

export async function getWorkspace(
  accessToken: string,
  workspaceId: string,
  fetchImpl: FetchLike = globalThis.fetch,
  baseUrl: string = getApiBaseUrl(),
): Promise<BackendResult<WorkspaceItem>> {
  let response: Response;
  try {
    response = await fetchImpl(`${baseUrl}/api/v1/workspaces/${encodeURIComponent(workspaceId)}`, {
      method: "GET",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        Accept: "application/json",
      },
      cache: "no-store",
    });
  } catch {
    return { kind: "unavailable" };
  }

  if (response.status === 200) {
    const item = parseWorkspaceItem(await readJsonSafely(response));
    return item ? { kind: "ok", data: item } : { kind: "unavailable" };
  }
  if (response.status === 401) {
    return { kind: "unauthorized" };
  }
  if (response.status === 404) {
    return { kind: "notFound" };
  }
  return { kind: "unavailable" };
}

export async function createInvitation(
  accessToken: string,
  workspaceId: string,
  input: InviteMemberInput,
  fetchImpl: FetchLike = globalThis.fetch,
  baseUrl: string = getApiBaseUrl(),
): Promise<BackendResult<CreatedInvitationData>> {
  let response: Response;
  try {
    response = await fetchImpl(
      `${baseUrl}/api/v1/workspaces/${encodeURIComponent(workspaceId)}/invitations`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify(input),
        cache: "no-store",
      },
    );
  } catch {
    return { kind: "unavailable" };
  }

  if (response.status === 201) {
    const created = parseCreatedInvitation(await readJsonSafely(response));
    return created ? { kind: "ok", data: created } : { kind: "unavailable" };
  }
  if (response.status === 400) {
    const errors = parseFieldErrors(await readJsonSafely(response));
    return { kind: "fieldErrors", errors };
  }
  if (response.status === 401) {
    return { kind: "unauthorized" };
  }
  if (response.status === 403) {
    return { kind: "forbidden" };
  }
  if (response.status === 404) {
    return { kind: "notFound" };
  }
  if (response.status === 409) {
    return { kind: "conflict" };
  }
  return { kind: "unavailable" };
}

export async function acceptInvitation(
  accessToken: string,
  token: string,
  fetchImpl: FetchLike = globalThis.fetch,
  baseUrl: string = getApiBaseUrl(),
): Promise<BackendResult<WorkspaceItem>> {
  let response: Response;
  try {
    response = await fetchImpl(`${baseUrl}/api/v1/invitations/accept`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({ token }),
      cache: "no-store",
    });
  } catch {
    return { kind: "unavailable" };
  }

  if (response.status === 200) {
    const item = parseWorkspaceItem(await readJsonSafely(response));
    return item ? { kind: "ok", data: item } : { kind: "unavailable" };
  }
  if (response.status === 400) {
    return { kind: "invalid" };
  }
  if (response.status === 401) {
    return { kind: "unauthorized" };
  }
  if (response.status === 403) {
    return { kind: "forbidden" };
  }
  if (response.status === 409) {
    return { kind: "conflict" };
  }
  return { kind: "unavailable" };
}

export async function listWorkflows(
  accessToken: string,
  workspaceId: string,
  fetchImpl: FetchLike = globalThis.fetch,
  baseUrl: string = getApiBaseUrl(),
): Promise<BackendResult<WorkflowSummaryResponse[]>> {
  let response: Response;
  try {
    response = await fetchImpl(
      `${baseUrl}/api/v1/workspaces/${encodeURIComponent(workspaceId)}/workflows`,
      {
        method: "GET",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          Accept: "application/json",
        },
        cache: "no-store",
      },
    );
  } catch {
    return { kind: "unavailable" };
  }

  if (response.status === 200) {
    const workflows = parseWorkflowList(await readJsonSafely(response));
    return workflows ? { kind: "ok", data: workflows } : { kind: "unavailable" };
  }
  if (response.status === 401) {
    return { kind: "unauthorized" };
  }
  if (response.status === 403) {
    return { kind: "forbidden" };
  }
  if (response.status === 404) {
    return { kind: "notFound" };
  }
  return { kind: "unavailable" };
}

export async function createWorkflow(
  accessToken: string,
  workspaceId: string,
  name: string,
  fetchImpl: FetchLike = globalThis.fetch,
  baseUrl: string = getApiBaseUrl(),
): Promise<BackendResult<WorkflowResponse>> {
  let response: Response;
  try {
    response = await fetchImpl(
      `${baseUrl}/api/v1/workspaces/${encodeURIComponent(workspaceId)}/workflows`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify({ name }),
        cache: "no-store",
      },
    );
  } catch {
    return { kind: "unavailable" };
  }

  if (response.status === 201) {
    const workflow = parseWorkflowResponse(await readJsonSafely(response));
    return workflow ? { kind: "ok", data: workflow } : { kind: "unavailable" };
  }
  if (response.status === 400) {
    const errors = parseFieldErrors(await readJsonSafely(response));
    return { kind: "fieldErrors", errors };
  }
  if (response.status === 401) {
    return { kind: "unauthorized" };
  }
  if (response.status === 403) {
    return { kind: "forbidden" };
  }
  if (response.status === 404) {
    return { kind: "notFound" };
  }
  return { kind: "unavailable" };
}

export async function getWorkflow(
  accessToken: string,
  workspaceId: string,
  workflowId: string,
  fetchImpl: FetchLike = globalThis.fetch,
  baseUrl: string = getApiBaseUrl(),
): Promise<BackendResult<WorkflowResponse>> {
  let response: Response;
  try {
    response = await fetchImpl(
      `${baseUrl}/api/v1/workspaces/${encodeURIComponent(workspaceId)}/workflows/${encodeURIComponent(workflowId)}`,
      {
        method: "GET",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          Accept: "application/json",
        },
        cache: "no-store",
      },
    );
  } catch {
    return { kind: "unavailable" };
  }

  if (response.status === 200) {
    const workflow = parseWorkflowResponse(await readJsonSafely(response));
    return workflow ? { kind: "ok", data: workflow } : { kind: "unavailable" };
  }
  if (response.status === 401) {
    return { kind: "unauthorized" };
  }
  if (response.status === 403) {
    return { kind: "forbidden" };
  }
  if (response.status === 404) {
    return { kind: "notFound" };
  }
  return { kind: "unavailable" };
}

export async function saveWorkflowDraft(
  accessToken: string,
  workspaceId: string,
  workflowId: string,
  input: SaveWorkflowDraftInput,
  fetchImpl: FetchLike = globalThis.fetch,
  baseUrl: string = getApiBaseUrl(),
): Promise<BackendResult<WorkflowResponse>> {
  let response: Response;
  try {
    response = await fetchImpl(
      `${baseUrl}/api/v1/workspaces/${encodeURIComponent(workspaceId)}/workflows/${encodeURIComponent(workflowId)}`,
      {
        method: "PUT",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify(input),
        cache: "no-store",
      },
    );
  } catch {
    return { kind: "unavailable" };
  }

  if (response.status === 200) {
    const workflow = parseWorkflowResponse(await readJsonSafely(response));
    return workflow ? { kind: "ok", data: workflow } : { kind: "unavailable" };
  }
  if (response.status === 400) {
    const errors = parseFieldErrors(await readJsonSafely(response));
    return { kind: "fieldErrors", errors };
  }
  if (response.status === 401) {
    return { kind: "unauthorized" };
  }
  if (response.status === 403) {
    return { kind: "forbidden" };
  }
  if (response.status === 404) {
    return { kind: "notFound" };
  }
  if (response.status === 409) {
    return { kind: "conflict" };
  }
  return { kind: "unavailable" };
}

export type PublishWorkflowErrorCode =
  | "invalid_message"
  | "revision_conflict"
  | "nothing_to_publish"
  | "invalid_workflow"
  | "forbidden"
  | "not_found"
  | "unavailable";

export type PublishWorkflowResult =
  | { kind: "ok"; data: PublishWorkflowResponse }
  | { kind: "unauthorized" }
  | { kind: "error"; code: PublishWorkflowErrorCode; message: string };

export async function publishWorkflow(
  accessToken: string,
  workspaceId: string,
  workflowId: string,
  revision: number,
  message: string | null,
  fetchImpl: FetchLike = globalThis.fetch,
  baseUrl: string = getApiBaseUrl(),
): Promise<PublishWorkflowResult> {
  let response: Response;
  try {
    response = await fetchImpl(
      `${baseUrl}/api/v1/workspaces/${encodeURIComponent(workspaceId)}/workflows/${encodeURIComponent(workflowId)}/publish`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify({ revision, message }),
        cache: "no-store",
      },
    );
  } catch {
    return {
      kind: "error",
      code: "unavailable",
      message: "Flowloom is unavailable. Try again in a moment.",
    };
  }

  const body = await readJsonSafely(response);
  if (response.status === 201) {
    const published = parsePublishWorkflowResponse(body);
    return published
      ? { kind: "ok", data: published }
      : {
          kind: "error",
          code: "unavailable",
          message: "Flowloom is unavailable. Try again in a moment.",
        };
  }
  if (response.status === 401) {
    return { kind: "unauthorized" };
  }
  if (response.status === 400) {
    const fieldErrors = parseFieldErrors(body);
    const firstMsg =
      fieldErrors[0]?.message ??
      (isRecord(body) && typeof body.detail === "string"
        ? body.detail
        : "Message must be at most 500 characters.");
    return { kind: "error", code: "invalid_message", message: firstMsg };
  }
  if (response.status === 403) {
    return {
      kind: "error",
      code: "forbidden",
      message: "You don't have permission to publish this workflow.",
    };
  }
  if (response.status === 404) {
    return {
      kind: "error",
      code: "not_found",
      message: "This workflow could not be found.",
    };
  }
  if (response.status === 409) {
    const problemCode = isRecord(body) && typeof body.code === "string" ? body.code : null;
    if (problemCode === "nothing_to_publish") {
      return {
        kind: "error",
        code: "nothing_to_publish",
        message: "No changes to publish.",
      };
    }
    return {
      kind: "error",
      code: "revision_conflict",
      message: "Edited elsewhere – Reload",
    };
  }
  if (response.status === 422) {
    return {
      kind: "error",
      code: "invalid_workflow",
      message: "Fix the workflow problems before publishing.",
    };
  }
  return {
    kind: "error",
    code: "unavailable",
    message: "Flowloom is unavailable. Try again in a moment.",
  };
}

export async function listWorkflowVersions(
  accessToken: string,
  workspaceId: string,
  workflowId: string,
  options: { limit?: number; before?: number | null } = {},
  fetchImpl: FetchLike = globalThis.fetch,
  baseUrl: string = getApiBaseUrl(),
): Promise<BackendResult<WorkflowVersionListResponse>> {
  const params = new URLSearchParams();
  if (options.limit !== undefined) {
    params.set("limit", String(options.limit));
  }
  if (options.before !== undefined && options.before !== null) {
    params.set("before", String(options.before));
  }
  const qs = params.toString();
  const url = `${baseUrl}/api/v1/workspaces/${encodeURIComponent(workspaceId)}/workflows/${encodeURIComponent(workflowId)}/versions${qs ? `?${qs}` : ""}`;

  let response: Response;
  try {
    response = await fetchImpl(url, {
      method: "GET",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        Accept: "application/json",
      },
      cache: "no-store",
    });
  } catch {
    return { kind: "unavailable" };
  }

  if (response.status === 200) {
    const parsed = parseWorkflowVersionList(await readJsonSafely(response));
    return parsed ? { kind: "ok", data: parsed } : { kind: "unavailable" };
  }
  if (response.status === 400) {
    return { kind: "invalid" };
  }
  if (response.status === 401) {
    return { kind: "unauthorized" };
  }
  if (response.status === 403) {
    return { kind: "forbidden" };
  }
  if (response.status === 404) {
    return { kind: "notFound" };
  }
  return { kind: "unavailable" };
}

export async function getWorkflowVersion(
  accessToken: string,
  workspaceId: string,
  workflowId: string,
  versionNumber: number,
  fetchImpl: FetchLike = globalThis.fetch,
  baseUrl: string = getApiBaseUrl(),
): Promise<BackendResult<WorkflowVersionDetail>> {
  let response: Response;
  try {
    response = await fetchImpl(
      `${baseUrl}/api/v1/workspaces/${encodeURIComponent(workspaceId)}/workflows/${encodeURIComponent(workflowId)}/versions/${encodeURIComponent(String(versionNumber))}`,
      {
        method: "GET",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          Accept: "application/json",
        },
        cache: "no-store",
      },
    );
  } catch {
    return { kind: "unavailable" };
  }

  if (response.status === 200) {
    const parsed = parseWorkflowVersionDetail(await readJsonSafely(response));
    return parsed ? { kind: "ok", data: parsed } : { kind: "unavailable" };
  }
  if (response.status === 401) {
    return { kind: "unauthorized" };
  }
  if (response.status === 403) {
    return { kind: "forbidden" };
  }
  if (response.status === 404) {
    return { kind: "notFound" };
  }
  return { kind: "unavailable" };
}

export type StartRunErrorCode =
  | "invalid_workflow"
  | "no_manual_trigger"
  | "unsupported_node"
  | "payload_too_large"
  | "invalid_payload"
  | "forbidden"
  | "not_found"
  | "unavailable";

export type StartRunResult =
  | { kind: "ok"; data: StartRunResponse }
  | { kind: "unauthorized" }
  | { kind: "error"; code: StartRunErrorCode; message: string };

function isRunStatus(value: unknown): value is RunStatus {
  return value === "queued" || value === "running" || value === "succeeded" || value === "failed";
}

function isNodeExecutionStatus(value: unknown): value is NodeExecutionStatus {
  return value === "queued" || value === "running" || value === "succeeded" || value === "failed";
}

function isNullableString(value: unknown): value is string | null {
  return value === null || typeof value === "string";
}

function isNullableRecord(value: unknown): value is Record<string, unknown> | null {
  return value === null || (isRecord(value) && !Array.isArray(value));
}

function parseRunErrorDetail(body: unknown): RunErrorDetail | null | undefined {
  if (body === null || body === undefined) {
    return null;
  }
  if (!isRecord(body) || typeof body.code !== "string" || typeof body.message !== "string") {
    return undefined;
  }
  return { code: body.code, message: body.message };
}

function parseStartRunResponse(body: unknown): StartRunResponse | null {
  if (!isRecord(body) || typeof body.id !== "string" || !isRunStatus(body.status)) {
    return null;
  }
  return { id: body.id, status: body.status };
}

function parseRunSummary(body: unknown): RunSummaryResponse | null {
  if (
    !isRecord(body) ||
    typeof body.id !== "string" ||
    !isRunStatus(body.status) ||
    typeof body.createdAt !== "string" ||
    !isNullableString(body.startedAt) ||
    !isNullableString(body.finishedAt)
  ) {
    return null;
  }
  if (
    body.versionNumber !== undefined &&
    body.versionNumber !== null &&
    typeof body.versionNumber !== "number"
  ) {
    return null;
  }
  return {
    id: body.id,
    status: body.status,
    createdAt: body.createdAt,
    startedAt: body.startedAt,
    finishedAt: body.finishedAt,
    versionNumber: typeof body.versionNumber === "number" ? body.versionNumber : null,
  };
}

function parseRunList(body: unknown): RunSummaryResponse[] | null {
  if (!isRecord(body) || !Array.isArray(body.runs)) {
    return null;
  }
  const runs: RunSummaryResponse[] = [];
  for (const entry of body.runs) {
    const parsed = parseRunSummary(entry);
    if (!parsed) {
      return null;
    }
    runs.push(parsed);
  }
  return runs;
}

function parseNodeExecution(body: unknown): NodeExecutionResponse | null {
  if (
    !isRecord(body) ||
    typeof body.nodeId !== "string" ||
    typeof body.name !== "string" ||
    !isWorkflowNodeType(body.type) ||
    !isNodeExecutionStatus(body.status) ||
    typeof body.attempt !== "number" ||
    !isNullableRecord(body.input) ||
    !isNullableRecord(body.output) ||
    !isNullableString(body.outputPort) ||
    !isNullableString(body.startedAt) ||
    !isNullableString(body.finishedAt)
  ) {
    return null;
  }
  const error = parseRunErrorDetail(body.error);
  if (error === undefined) {
    return null;
  }
  return {
    nodeId: body.nodeId,
    name: body.name,
    type: body.type,
    status: body.status,
    attempt: body.attempt,
    input: body.input,
    output: body.output,
    outputPort: body.outputPort,
    error,
    startedAt: body.startedAt,
    finishedAt: body.finishedAt,
  };
}

function parseRunDetail(body: unknown): RunDetailResponse | null {
  if (
    !isRecord(body) ||
    typeof body.id !== "string" ||
    typeof body.workflowId !== "string" ||
    !isRunStatus(body.status) ||
    typeof body.triggerType !== "string" ||
    !isRecord(body.payload) ||
    Array.isArray(body.payload) ||
    typeof body.createdAt !== "string" ||
    !isNullableString(body.startedAt) ||
    !isNullableString(body.finishedAt) ||
    !Array.isArray(body.nodes)
  ) {
    return null;
  }
  const error = parseRunErrorDetail(body.error);
  if (error === undefined) {
    return null;
  }
  const nodes: NodeExecutionResponse[] = [];
  for (const entry of body.nodes) {
    const parsed = parseNodeExecution(entry);
    if (!parsed) {
      return null;
    }
    nodes.push(parsed);
  }
  if (
    body.versionNumber !== undefined &&
    body.versionNumber !== null &&
    typeof body.versionNumber !== "number"
  ) {
    return null;
  }
  return {
    id: body.id,
    workflowId: body.workflowId,
    status: body.status,
    triggerType: body.triggerType,
    payload: body.payload,
    createdAt: body.createdAt,
    startedAt: body.startedAt,
    finishedAt: body.finishedAt,
    error,
    nodes,
    versionNumber: typeof body.versionNumber === "number" ? body.versionNumber : null,
  };
}

export function mapStartRunError(
  status: number,
  body: unknown,
): { code: StartRunErrorCode; message: string } {
  const problemCode = isRecord(body) && typeof body.code === "string" ? body.code : null;

  if (status === 422) {
    if (problemCode === "invalid_workflow") {
      return {
        code: "invalid_workflow",
        message: "Fix the workflow validation problems before running.",
      };
    }
    if (problemCode === "no_manual_trigger") {
      return {
        code: "no_manual_trigger",
        message: "Add a Manual trigger to run this workflow from here.",
      };
    }
    if (problemCode === "unsupported_node") {
      return {
        code: "unsupported_node",
        message: "This workflow includes a step type that cannot be run yet.",
      };
    }
    if (problemCode === "trigger_not_testable") {
      return {
        code: "invalid_workflow",
        message: "Trigger steps cannot be tested.",
      };
    }
  }
  if (status === 413) {
    return {
      code: "payload_too_large",
      message: "Test data is too large. Maximum size is 256 KiB.",
    };
  }
  if (status === 400) {
    return {
      code: "invalid_payload",
      message: "Test data must be a valid JSON object.",
    };
  }
  if (status === 403) {
    return {
      code: "forbidden",
      message: "You do not have permission to run this workflow.",
    };
  }
  if (status === 404) {
    return {
      code: "not_found",
      message: "Workflow not found.",
    };
  }
  return {
    code: "unavailable",
    message: "Flowloom is unavailable. Try again in a moment.",
  };
}

export async function startRun(
  accessToken: string,
  workspaceId: string,
  workflowId: string,
  payload: Record<string, unknown>,
  fetchImpl: FetchLike = globalThis.fetch,
  baseUrl: string = getApiBaseUrl(),
): Promise<StartRunResult> {
  let response: Response;
  try {
    response = await fetchImpl(
      `${baseUrl}/api/v1/workspaces/${encodeURIComponent(workspaceId)}/workflows/${encodeURIComponent(workflowId)}/runs`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify({ payload }),
        cache: "no-store",
      },
    );
  } catch {
    return {
      kind: "error",
      code: "unavailable",
      message: "Flowloom is unavailable. Try again in a moment.",
    };
  }

  if (response.status === 202 || response.status === 201 || response.status === 200) {
    const started = parseStartRunResponse(await readJsonSafely(response));
    return started
      ? { kind: "ok", data: started }
      : {
          kind: "error",
          code: "unavailable",
          message: "Flowloom is unavailable. Try again in a moment.",
        };
  }
  if (response.status === 401) {
    return { kind: "unauthorized" };
  }
  const body = await readJsonSafely(response);
  const mapped = mapStartRunError(response.status, body);
  return { kind: "error", code: mapped.code, message: mapped.message };
}

export async function startStepTest(
  accessToken: string,
  workspaceId: string,
  workflowId: string,
  nodeId: string,
  input: Record<string, unknown>,
  sourceRunId: string | null,
  fetchImpl: FetchLike = globalThis.fetch,
  baseUrl: string = getApiBaseUrl(),
): Promise<StartRunResult> {
  let response: Response;
  try {
    response = await fetchImpl(
      `${baseUrl}/api/v1/workspaces/${encodeURIComponent(workspaceId)}/workflows/${encodeURIComponent(workflowId)}/steps/${encodeURIComponent(nodeId)}/test`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify({ input, sourceRunId }),
        cache: "no-store",
      },
    );
  } catch {
    return {
      kind: "error",
      code: "unavailable",
      message: "Flowloom is unavailable. Try again in a moment.",
    };
  }

  const body = await readJsonSafely(response);
  if (response.status === 202) {
    const started = parseStartRunResponse(body);
    return started
      ? { kind: "ok", data: started }
      : {
          kind: "error",
          code: "unavailable",
          message: "Flowloom is unavailable. Try again in a moment.",
        };
  }
  if (response.status === 401) {
    return { kind: "unauthorized" };
  }
  if (response.status === 422) {
    const problemCode = isRecord(body) && typeof body.code === "string" ? body.code : null;
    if (problemCode === "invalid_workflow") {
      return {
        kind: "error",
        code: "invalid_workflow",
        message: "Fix this step's problems before testing.",
      };
    }
  }
  const mapped = mapStartRunError(response.status, body);
  return { kind: "error", code: mapped.code, message: mapped.message };
}

export async function listRuns(
  accessToken: string,
  workspaceId: string,
  workflowId: string,
  fetchImpl: FetchLike = globalThis.fetch,
  baseUrl: string = getApiBaseUrl(),
): Promise<BackendResult<RunSummaryResponse[]>> {
  let response: Response;
  try {
    response = await fetchImpl(
      `${baseUrl}/api/v1/workspaces/${encodeURIComponent(workspaceId)}/workflows/${encodeURIComponent(workflowId)}/runs`,
      {
        method: "GET",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          Accept: "application/json",
        },
        cache: "no-store",
      },
    );
  } catch {
    return { kind: "unavailable" };
  }

  if (response.status === 200) {
    const runs = parseRunList(await readJsonSafely(response));
    return runs ? { kind: "ok", data: runs } : { kind: "unavailable" };
  }
  if (response.status === 401) {
    return { kind: "unauthorized" };
  }
  if (response.status === 403) {
    return { kind: "forbidden" };
  }
  if (response.status === 404) {
    return { kind: "notFound" };
  }
  return { kind: "unavailable" };
}

export async function getRun(
  accessToken: string,
  workspaceId: string,
  workflowId: string,
  runId: string,
  fetchImpl: FetchLike = globalThis.fetch,
  baseUrl: string = getApiBaseUrl(),
): Promise<BackendResult<RunDetailResponse>> {
  let response: Response;
  try {
    response = await fetchImpl(
      `${baseUrl}/api/v1/workspaces/${encodeURIComponent(workspaceId)}/workflows/${encodeURIComponent(workflowId)}/runs/${encodeURIComponent(runId)}`,
      {
        method: "GET",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          Accept: "application/json",
        },
        cache: "no-store",
      },
    );
  } catch {
    return { kind: "unavailable" };
  }

  if (response.status === 200) {
    const detail = parseRunDetail(await readJsonSafely(response));
    return detail ? { kind: "ok", data: detail } : { kind: "unavailable" };
  }
  if (response.status === 401) {
    return { kind: "unauthorized" };
  }
  if (response.status === 403) {
    return { kind: "forbidden" };
  }
  if (response.status === 404) {
    return { kind: "notFound" };
  }
  return { kind: "unavailable" };
}

export interface WebhookEndpointSummary {
  nodeId: string;
  createdAt: string;
}

export interface CreatedWebhookData {
  nodeId: string;
  url: string;
}

function parseWebhookSummary(body: unknown): WebhookEndpointSummary | null {
  if (!isRecord(body) || typeof body.nodeId !== "string" || typeof body.createdAt !== "string") {
    return null;
  }
  return { nodeId: body.nodeId, createdAt: body.createdAt };
}

function parseWebhookList(body: unknown): WebhookEndpointSummary[] | null {
  if (!Array.isArray(body)) {
    return null;
  }
  const result: WebhookEndpointSummary[] = [];
  for (const entry of body) {
    const parsed = parseWebhookSummary(entry);
    if (!parsed) {
      return null;
    }
    result.push(parsed);
  }
  return result;
}

function parseCreatedWebhook(body: unknown): CreatedWebhookData | null {
  if (!isRecord(body) || typeof body.nodeId !== "string" || typeof body.url !== "string") {
    return null;
  }
  return { nodeId: body.nodeId, url: body.url };
}

export async function listWebhooks(
  accessToken: string,
  workspaceId: string,
  workflowId: string,
  fetchImpl: FetchLike = globalThis.fetch,
  baseUrl: string = getApiBaseUrl(),
): Promise<BackendResult<WebhookEndpointSummary[]>> {
  let response: Response;
  try {
    response = await fetchImpl(
      `${baseUrl}/api/v1/workspaces/${encodeURIComponent(workspaceId)}/workflows/${encodeURIComponent(workflowId)}/webhooks`,
      {
        method: "GET",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          Accept: "application/json",
        },
        cache: "no-store",
      },
    );
  } catch {
    return { kind: "unavailable" };
  }

  if (response.status === 200) {
    const endpoints = parseWebhookList(await readJsonSafely(response));
    return endpoints ? { kind: "ok", data: endpoints } : { kind: "unavailable" };
  }
  if (response.status === 401) {
    return { kind: "unauthorized" };
  }
  if (response.status === 403) {
    return { kind: "forbidden" };
  }
  if (response.status === 404) {
    return { kind: "notFound" };
  }
  return { kind: "unavailable" };
}

export async function createWebhook(
  accessToken: string,
  workspaceId: string,
  workflowId: string,
  nodeId: string,
  fetchImpl: FetchLike = globalThis.fetch,
  baseUrl: string = getApiBaseUrl(),
): Promise<BackendResult<CreatedWebhookData>> {
  let response: Response;
  try {
    response = await fetchImpl(
      `${baseUrl}/api/v1/workspaces/${encodeURIComponent(workspaceId)}/workflows/${encodeURIComponent(workflowId)}/webhooks`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify({ nodeId }),
        cache: "no-store",
      },
    );
  } catch {
    return { kind: "unavailable" };
  }

  if (response.status === 201 || response.status === 200) {
    const created = parseCreatedWebhook(await readJsonSafely(response));
    return created ? { kind: "ok", data: created } : { kind: "unavailable" };
  }
  if (response.status === 400 || response.status === 422) {
    return { kind: "invalid" };
  }
  if (response.status === 401) {
    return { kind: "unauthorized" };
  }
  if (response.status === 403) {
    return { kind: "forbidden" };
  }
  if (response.status === 404) {
    return { kind: "notFound" };
  }
  return { kind: "unavailable" };
}

function parseExpressionValidationResults(body: unknown): ExpressionValidationItem[] | null {
  if (!isRecord(body) || !Array.isArray(body.results)) {
    return null;
  }
  const results: ExpressionValidationItem[] = [];
  for (const item of body.results) {
    if (!isRecord(item) || !Array.isArray(item.errors)) {
      return null;
    }
    const errors: ExpressionSyntaxError[] = [];
    for (const err of item.errors) {
      if (
        !isRecord(err) ||
        typeof err.start !== "number" ||
        typeof err.end !== "number" ||
        typeof err.message !== "string"
      ) {
        return null;
      }
      errors.push({ start: err.start, end: err.end, message: err.message });
    }
    results.push({ errors });
  }
  return results;
}

export async function validateExpressions(
  accessToken: string,
  texts: readonly string[],
  fetchImpl: FetchLike = globalThis.fetch,
  baseUrl: string = getApiBaseUrl(),
): Promise<BackendResult<ExpressionValidationItem[]>> {
  let response: Response;
  try {
    response = await fetchImpl(`${baseUrl}/api/v1/expressions/validate`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({ texts }),
      cache: "no-store",
    });
  } catch {
    return { kind: "unavailable" };
  }

  if (response.status === 200) {
    const parsed = parseExpressionValidationResults(await readJsonSafely(response));
    return parsed ? { kind: "ok", data: parsed } : { kind: "unavailable" };
  }
  if (response.status === 400) {
    return { kind: "invalid" };
  }
  if (response.status === 401) {
    return { kind: "unauthorized" };
  }
  return { kind: "unavailable" };
}

function parseExpressionFunctionParams(raw: unknown): ExpressionFunctionParam[] | undefined {
  if (!Array.isArray(raw)) {
    return undefined;
  }
  const params: ExpressionFunctionParam[] = [];
  for (const entry of raw) {
    if (
      !isRecord(entry) ||
      typeof entry.name !== "string" ||
      typeof entry.type !== "string" ||
      typeof entry.optional !== "boolean" ||
      typeof entry.variadic !== "boolean"
    ) {
      return undefined;
    }
    params.push({
      name: entry.name,
      type: entry.type,
      optional: entry.optional,
      variadic: entry.variadic,
    });
  }
  return params;
}

function parseExpressionFunctions(body: unknown): ExpressionFunctionInfo[] | null {
  if (!isRecord(body) || !Array.isArray(body.functions)) {
    return null;
  }
  const functions: ExpressionFunctionInfo[] = [];
  for (const item of body.functions) {
    if (
      !isRecord(item) ||
      typeof item.name !== "string" ||
      typeof item.signature !== "string" ||
      typeof item.description !== "string" ||
      typeof item.example !== "string"
    ) {
      return null;
    }
    const params = parseExpressionFunctionParams(item.params);
    functions.push(
      params !== undefined
        ? {
            name: item.name,
            signature: item.signature,
            description: item.description,
            example: item.example,
            params,
          }
        : {
            name: item.name,
            signature: item.signature,
            description: item.description,
            example: item.example,
          },
    );
  }
  return functions;
}

export async function listExpressionFunctions(
  accessToken: string,
  fetchImpl: FetchLike = globalThis.fetch,
  baseUrl: string = getApiBaseUrl(),
): Promise<BackendResult<ExpressionFunctionInfo[]>> {
  let response: Response;
  try {
    response = await fetchImpl(`${baseUrl}/api/v1/expressions/functions`, {
      method: "GET",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        Accept: "application/json",
      },
      cache: "no-store",
    });
  } catch {
    return { kind: "unavailable" };
  }

  if (response.status === 200) {
    const parsed = parseExpressionFunctions(await readJsonSafely(response));
    return parsed ? { kind: "ok", data: parsed } : { kind: "unavailable" };
  }
  if (response.status === 401) {
    return { kind: "unauthorized" };
  }
  return { kind: "unavailable" };
}

function parseExpressionPreviewResults(body: unknown): ExpressionPreviewItem[] | null {
  if (!isRecord(body) || !Array.isArray(body.results)) {
    return null;
  }
  const results: ExpressionPreviewItem[] = [];
  for (const item of body.results) {
    if (!isRecord(item) || typeof item.ok !== "boolean") {
      return null;
    }
    if (item.ok) {
      results.push({ ok: true, value: item.value ?? null });
    } else if (typeof item.message === "string") {
      results.push({ ok: false, message: item.message });
    } else {
      return null;
    }
  }
  return results;
}

export async function previewExpressions(
  accessToken: string,
  workspaceId: string,
  workflowId: string,
  runId: string,
  nodeId: string,
  texts: readonly string[],
  fetchImpl: FetchLike = globalThis.fetch,
  baseUrl: string = getApiBaseUrl(),
): Promise<BackendResult<ExpressionPreviewItem[]>> {
  let response: Response;
  try {
    response = await fetchImpl(
      `${baseUrl}/api/v1/workspaces/${encodeURIComponent(workspaceId)}/workflows/${encodeURIComponent(workflowId)}/runs/${encodeURIComponent(runId)}/preview`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify({ nodeId, texts }),
        cache: "no-store",
      },
    );
  } catch {
    return { kind: "unavailable" };
  }

  if (response.status === 200) {
    const parsed = parseExpressionPreviewResults(await readJsonSafely(response));
    return parsed ? { kind: "ok", data: parsed } : { kind: "unavailable" };
  }
  if (response.status === 400) {
    return { kind: "invalid" };
  }
  if (response.status === 401) {
    return { kind: "unauthorized" };
  }
  if (response.status === 403) {
    return { kind: "forbidden" };
  }
  if (response.status === 404) {
    return { kind: "notFound" };
  }
  return { kind: "unavailable" };
}

export async function checkWorkflowExpressions(
  accessToken: string,
  workspaceId: string,
  workflowId: string,
  graph: WorkflowGraph,
  nodeId: string,
  texts: readonly string[],
  fetchImpl: FetchLike = globalThis.fetch,
  baseUrl: string = getApiBaseUrl(),
): Promise<BackendResult<ExpressionValidationItem[]>> {
  let response: Response;
  try {
    response = await fetchImpl(
      `${baseUrl}/api/v1/workspaces/${encodeURIComponent(workspaceId)}/workflows/${encodeURIComponent(workflowId)}/expressions/check`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify({ graph, nodeId, texts }),
        cache: "no-store",
      },
    );
  } catch {
    return { kind: "unavailable" };
  }

  if (response.status === 200) {
    const parsed = parseExpressionValidationResults(await readJsonSafely(response));
    return parsed ? { kind: "ok", data: parsed } : { kind: "unavailable" };
  }
  if (response.status === 400) {
    return { kind: "invalid" };
  }
  if (response.status === 401) {
    return { kind: "unauthorized" };
  }
  if (response.status === 403) {
    return { kind: "forbidden" };
  }
  if (response.status === 404) {
    return { kind: "notFound" };
  }
  return { kind: "unavailable" };
}

function isFieldShapeType(value: unknown): value is ExpressionFieldShapeType {
  return (
    value === "any" ||
    value === "null" ||
    value === "boolean" ||
    value === "number" ||
    value === "text" ||
    value === "list" ||
    value === "object"
  );
}

function parseFieldShape(raw: unknown): ExpressionFieldShape | null {
  if (!isRecord(raw) || !isFieldShapeType(raw.type)) {
    return null;
  }
  if (raw.type !== "object") {
    return { type: raw.type };
  }
  const open = typeof raw.open === "boolean" ? raw.open : true;
  const fields: ExpressionFieldEntry[] = [];
  if (Array.isArray(raw.fields)) {
    for (const entry of raw.fields) {
      if (!isRecord(entry) || typeof entry.name !== "string") {
        return null;
      }
      const childShape = parseFieldShape(entry.shape);
      if (!childShape) {
        return null;
      }
      fields.push({ name: entry.name, shape: childShape });
    }
  }
  return { type: "object", open, fields };
}

function parseExpressionFieldsResponse(body: unknown): ExpressionFieldsResponse | null {
  if (!isRecord(body) || !Array.isArray(body.steps)) {
    return null;
  }
  const input = parseFieldShape(body.input);
  const trigger = parseFieldShape(body.trigger);
  if (!input || !trigger) {
    return null;
  }
  const steps: ExpressionStepFields[] = [];
  for (const step of body.steps) {
    if (!isRecord(step) || typeof step.name !== "string") {
      return null;
    }
    const output = parseFieldShape(step.output);
    if (!output) {
      return null;
    }
    steps.push({ name: step.name, output });
  }
  return { input, steps, trigger };
}

export async function getWorkflowExpressionFields(
  accessToken: string,
  workspaceId: string,
  workflowId: string,
  graph: WorkflowGraph,
  nodeId: string,
  fetchImpl: FetchLike = globalThis.fetch,
  baseUrl: string = getApiBaseUrl(),
): Promise<BackendResult<ExpressionFieldsResponse>> {
  let response: Response;
  try {
    response = await fetchImpl(
      `${baseUrl}/api/v1/workspaces/${encodeURIComponent(workspaceId)}/workflows/${encodeURIComponent(workflowId)}/expressions/fields`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify({ graph, nodeId }),
        cache: "no-store",
      },
    );
  } catch {
    return { kind: "unavailable" };
  }

  if (response.status === 200) {
    const parsed = parseExpressionFieldsResponse(await readJsonSafely(response));
    return parsed ? { kind: "ok", data: parsed } : { kind: "unavailable" };
  }
  if (response.status === 400) {
    return { kind: "invalid" };
  }
  if (response.status === 401) {
    return { kind: "unauthorized" };
  }
  if (response.status === 403) {
    return { kind: "forbidden" };
  }
  if (response.status === 404) {
    return { kind: "notFound" };
  }
  return { kind: "unavailable" };
}

function isNodeGroup(value: unknown): value is NodeGroup {
  return value === "triggers" || value === "actions";
}

function parseNodeTypeList(body: unknown): NodeTypeDescriptor[] | null {
  if (!isRecord(body) || !Array.isArray(body.nodeTypes)) {
    return null;
  }
  const items: NodeTypeDescriptor[] = [];
  for (const raw of body.nodeTypes) {
    if (
      !isRecord(raw) ||
      !isWorkflowNodeType(raw.type) ||
      typeof raw.version !== "number" ||
      typeof raw.label !== "string" ||
      typeof raw.defaultName !== "string" ||
      typeof raw.description !== "string" ||
      !isNodeGroup(raw.group) ||
      typeof raw.icon !== "string" ||
      typeof raw.trigger !== "boolean" ||
      typeof raw.inputs !== "number" ||
      !Array.isArray(raw.outputs) ||
      !raw.outputs.every((out) => typeof out === "string")
    ) {
      return null;
    }
    items.push({
      type: raw.type,
      version: raw.version,
      label: raw.label,
      defaultName: raw.defaultName,
      description: raw.description,
      group: raw.group,
      icon: raw.icon,
      trigger: raw.trigger,
      inputs: raw.inputs,
      outputs: raw.outputs,
      parameters:
        raw.parameters === null || raw.parameters === undefined
          ? null
          : parseParameterSchema(raw.parameters),
    });
  }
  return items;
}

export async function listNodeTypes(
  accessToken: string,
  fetchImpl: FetchLike = globalThis.fetch,
  baseUrl: string = getApiBaseUrl(),
): Promise<BackendResult<NodeTypeDescriptor[]>> {
  let response: Response;
  try {
    response = await fetchImpl(`${baseUrl}/api/v1/node-types`, {
      method: "GET",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        Accept: "application/json",
      },
      cache: "no-store",
    });
  } catch {
    return { kind: "unavailable" };
  }

  if (response.status === 200) {
    const parsed = parseNodeTypeList(await readJsonSafely(response));
    return parsed ? { kind: "ok", data: parsed } : { kind: "unavailable" };
  }
  if (response.status === 401) {
    return { kind: "unauthorized" };
  }
  return { kind: "unavailable" };
}
