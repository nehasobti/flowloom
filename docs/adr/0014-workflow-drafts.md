# ADR 0014: Workflow Draft Storage, Optimistic Revisions, and API Mapping

- Status: Accepted
- Date: 2026-12-18

## Context

Users editing workflows in the browser save work in progress frequently, often while the graph is incomplete or invalid (for example, right after creating a workflow with zero nodes, or while wiring branches). The backend needs a workspace-scoped API and PostgreSQL table to create, list, load, and save workflow drafts safely under concurrent edits, without coupling `engine-core` to Spring, SQL, or JSON libraries.

## Decision

1. **Drafts are saved even when invalid, with validator errors returned:** Structurally valid JSON graphs are always persisted on `PUT`, and both `GET` and `PUT` (as well as `POST`) return `GraphValidator.validate(graph)` errors alongside the workflow so the editor can highlight issues without losing user work. Publishing immutable versions (`workflow_versions`) is deferred to a later task (implemented in [ADR 0037](0037-publish.md)).
2. **Optimistic concurrency via `draft_revision`:** Each workflow starts at revision `1` with an empty graph. `saveDraft` executes a single atomic `UPDATE workflows SET name = ..., draft_graph = ..., draft_revision = draft_revision + 1, updated_at = now() WHERE id = ? AND workspace_id = ? AND draft_revision = ? RETURNING ...`. Only if zero rows match does a follow-up `SELECT` distinguish `NotFound` (`404`) from `StaleRevision(currentRevision)` (`409` with `currentRevision`).
3. **Graph stored as JSONB in one column:** Migration `V4__workflows.sql` stores the draft graph in a single `draft_graph jsonb NOT NULL` column serialized by `WorkflowGraphJson` in `persistence` using Jackson 3 (`tools.jackson.core:jackson-databind`, version managed by the Spring Boot BOM). `engine-core` remains completely free of JSON and framework dependencies.
4. **Module placement and permissions:** The workflow domain (`io.flowloom.security.workflow`) lives in `security` next to workspaces and roles (`security` declares `api(project(":engine-core"))` while remaining free of Spring, SQL, and JSON). `Permission` adds `WORKFLOW_VIEW` (all four roles) and `WORKFLOW_EDIT` (`owner`, `admin`, `editor`; `viewer` receives `403`). Non-members receive `404`.
5. **Strict API parsing and 1 MiB body limit:** `StrictWorkflowDraftParser` validates incoming `PUT` JSON against exact field allowlists, types, `NodeId` syntax, `NodeType` wire names, and object-only `parameters`, returning `400 application/problem+json` (`code: "invalid_graph"`) with `{path, message}` entries and never `500`. `WorkflowController.saveDraft` enforces a 1 MiB limit before parsing JSON by checking `Content-Length` upfront and reading the request `InputStream` through a bounded 1 MiB loop, returning `413 application/problem+json` (`code: "payload_too_large"`).

## Consequences

- Concurrent editors cannot silently overwrite each other's draft changes; stale saves receive `409` with `currentRevision`.
- Invalid-in-progress workflows are safely saved while the API continuously surfaces deterministic validation errors.
- `engine-core` keeps zero framework, database, or JSON imports, and the exact same wire format is shared between PostgreSQL JSONB and HTTP JSON.
