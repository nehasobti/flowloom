# ADR 0037: Workflow Publishing and Immutable Live Versions

- Status: Accepted
- Date: 2026-12-25

## Context

Previously, `POST /api/v1/hooks/{token}` executed the workflow's mutable `draft_graph` (ADR 0016), and the editor top bar displayed the draft revision (`v7`). Any in-progress draft edit immediately affected live webhook traffic, and a half-edited or broken draft could break production webhooks. ADR 0014 and ADR 0016 deferred immutable versions (`workflow_versions`) and switching live webhooks to published versions to a later task.

## Decision

1. **Immutable `workflow_versions` table (`V8__workflow_versions.sql`)**
   - `workflow_versions` stores `(id, workflow_id, version_number, graph, message, source_revision, published_by, published_at)` with `UNIQUE (workflow_id, version_number)` and `ON DELETE CASCADE` from `workflows`.
   - A `BEFORE UPDATE` trigger (`workflow_versions_immutable`) unconditionally raises an exception, so PostgreSQL itself refuses any modification to a published version row.
   - `workflows.published_version_id` and `workflow_runs.workflow_version_id` are protected by composite foreign keys `(workflow_id, published_version_id)` / `(workflow_id, workflow_version_id)` referencing `workflow_versions(workflow_id, id)` (`DEFERRABLE INITIALLY DEFERRED`), guaranteeing that a workflow or run can only point to a version of the same workflow while allowing cascading deletes of workflows and workspaces.
   - `workflow_runs` enforces `CHECK (workflow_version_id IS NULL OR trigger_type = 'webhook')` so only live webhook runs carry a version link.

2. **Atomic transactional publishing (`POST /api/v1/workspaces/{ws}/workflows/{wf}/publish`)**
   - Protected by the same login, `WORKFLOW_EDIT`, and `404` non-member rules as saving a draft.
   - In a single database transaction, `JdbcWorkflowRepository.publishVersion` locks the `workflows` row (`FOR UPDATE`), verifies `draft_revision == expectedRevision` (`409 revision_conflict`), validates the draft via `WorkflowValidation` plus requiring at least one trigger (`422 invalid_workflow`), compares `draft_graph` against the currently published version's `graph` using PostgreSQL `jsonb` equality (`409 nothing_to_publish`), computes `COALESCE(MAX(version_number), 0) + 1`, inserts the new `workflow_versions` row, and updates `workflows.published_version_id` without changing `draft_graph` or `draft_revision`.
   - `message` is trimmed, blank becomes `null`, at most 500 code points, line breaks (`\n`, `\r`) allowed, and other ISO control characters rejected with `400`. Neither the graph nor the message is logged.

3. **Reading publish status without extra queries**
   - `GET` and `PUT` of a workflow return `published: null` or `{ versionNumber, publishedAt, publishedBy: { id, displayName }, hasUnpublishedChanges, webhookNodeIds }`. `hasUnpublishedChanges` is computed by PostgreSQL `w.draft_graph <> v.graph` (`jsonb` comparison: ignores key order, counts node moves, and returns `false` when an edit is undone).
   - `GET /api/v1/workspaces/{ws}/workflows` joins `workflow_versions` in the same query to include `publishedVersionNumber` without N+1 queries.

4. **Live webhook calls execute only the published version**
   - `JdbcWebhookRepository.findTargetByTokenHash` joins `webhook_endpoints`, `workflows`, and `workflow_versions` in a single query, so a concurrent publish yields either the previous or the new version atomically.
   - If the workflow has never been published (`published_version_id IS NULL`) or the webhook node is absent from the published graph, `POST /api/v1/hooks/{token}` returns `409` with `code: "workflow_not_published"` and creates no run.
   - Manual runs (`Run` button) and single-step tests (`Test this step`) continue to run the draft with `workflow_version_id = NULL`. `GET /runs` and `GET /runs/{runId}` return `versionNumber` (or `null` for draft runs).

5. **Editor and UI**
   - The draft revision badge (`v7`) is replaced everywhere by `"Not published"`, `"Version N live"`, or `"Version N live · Unpublished changes"` (visible to viewers too; no draft revision number on screen). Below 1280px width, the unpublished-changes state compacts visually to `"Version N live"` with a coloured dot while preserving the full `"Version N live · Unpublished changes"` text in the `title` tooltip and a visually hidden screen-reader suffix, so the workflow name (minimum 88px), badge, Reload/Retry action, and all top-bar buttons fit without overlap at 1024×768.
   - A `"Publish"` button (and matching command palette action) flushes pending autosave edits first, publishes the flushed revision in `PublishDialog`, shows `"Live web address calls will use this version."` when step metadata indicates a webhook trigger, and does not create an undo step. `PublishDialog` shares `trapTabKeyInContainer` (`web/src/lib/focus-trap.ts`) with `NewWorkflowDialog` and `ExpressionEditorDialog` to keep `Tab`/`Shift+Tab` inside the dialog (including while submitting), and restores focus on close to the prior element (or to the canvas container when a successful publish disables the `Publish` button).
   - Webhook settings show `"Publish the workflow to make this address work."` when the workflow is unpublished or the step is not in the published version; the Workflows list shows `"Version N live"` or `"Not published"`; the Runs menu and Run results panel label runs `"Version N"` or `"Draft"`.

## Consequences

- Editing or breaking a draft never interrupts live webhook traffic.
- Pre-existing webhook addresses created before this change return `409 workflow_not_published` until their workflow is published once.
- Published versions are strictly append-only at the database level, ready for the Versions list and restore UI in Task 40.
