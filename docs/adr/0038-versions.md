# ADR 0038: Workflow Versions History, Read-Only Viewing, and Draft Restore

- Status: Accepted
- Date: 2026-12-25

## Context

Task 39 (ADR 0037) introduced immutable `workflow_versions` rows and publishing so live webhooks run fixed versions. Users now need to browse all published versions, inspect any older version read-only on the canvas, and restore an older version back into the draft without altering what is live and with full undo support.

## Decision

1. **Read-only backend endpoints (`GET .../versions` and `GET .../versions/{versionNumber}`)**
   - `GET /api/v1/workspaces/{ws}/workflows/{wf}/versions?limit=&before=` returns `{ versions: [{ versionNumber, message, publishedAt, publishedBy: { id, displayName }, isLive }], nextBefore }` newest first.
   - `limit` defaults to `20` and is validated to `1..50`; `before` is an optional positive integer version number (keyset pagination). Invalid query values return `400`.
   - `JdbcWorkflowRepository.listVersions` executes a single `LEFT JOIN` query from `workflows` to `workflow_versions` (filtering `v.version_number < :before` when provided, fetching `limit + 1` rows, and never selecting `v.graph`), distinguishing an unknown workflow (`404`) from an unpublished workflow (`200` with empty list).
   - `GET /api/v1/workspaces/{ws}/workflows/{wf}/versions/{versionNumber}` executes a single joined query returning the same summary fields plus `graph`. Unknown or invalid version numbers return `404`.
   - Both endpoints require `WORKFLOW_VIEW`, allowing viewers to browse and inspect versions.
   - **No new database migration:** `V8__workflow_versions.sql` already created `UNIQUE (workflow_id, version_number)` (`uq_workflow_versions_workflow_number`), whose B-tree index covers both descending keyset pagination (`WHERE workflow_id = ? AND version_number < ? ORDER BY version_number DESC`) and point lookups (`WHERE workflow_id = ? AND version_number = ?`).
   - **No restore endpoint:** restoring a version is a client-side draft edit saved through the existing `PUT /api/v1/workspaces/{ws}/workflows/{wf}` draft endpoint with optimistic revision checks.

2. **Versions list in the top bar and command palette**
   - Because the `1024×768` top bar has no room for an extra button, the publish status badge (`"Not published"`, `"Version N live"`, `"Version N live · Unpublished changes"`) becomes a clickable button opening `VersionsDropdown` (keeping its text, compact `<1280px` unpublished-changes dot, tooltip, and screen-reader suffix).
   - `"Show versions"` is added to `command-registry.ts` under `"View"` for both editors and viewers.
   - `VersionsDropdown` fetches fresh data on open and after publish, deduplicates by `versionNumber` across `"Show older"` pages, renders messages as plain text, and returns focus to the trigger button on `Escape` or outside click.

3. **Read-only version view (`?version=N`)**
   - Opening a version flushes pending draft edits first (staying on the draft with an error notice if saving fails), tracks a request sequence number so the last click wins, fits the version graph on screen, updates the URL to `?version=N` (mutually exclusive with `?run=`), and shows `VersionBanner` (`"Version N · by <author> · <relativeTime>"`, `"Live"` pill, full plain-text message preserving line breaks, `"Restore this version"`, and `"Back to draft"`).
   - In version view, `isEditable` and `autosaveEnabled` are `false`, `command-registry.ts` omits mutating/run/publish actions, the draft's problem list is hidden, and `StepSettingsPanel` / `DataPanel` run in `versionReadOnly` mode (no expression previews, no insert buttons, no `"Load last run"`, no `"Test this step"`).
   - Reloading or opening a shared `?version=N` link renders that version server-side in `page.tsx`; an unknown or invalid `?version=` opens the draft with a short notice. `"Back to draft"` or `Escape` (when no modal/menu/panel is open) returns to the exact draft and undo history without triggering a save.

4. **Restoring via `ReplaceGraphCommand`**
   - `"Restore this version"` is shown only to editors and disabled with `"The draft is already the same"` when the version graph equals the current draft graph (canonical JSON equality).
   - `RestoreVersionDialog` uses the shared focus trap (`web/src/lib/focus-trap.ts`), focuses `"Cancel"` first, and guards against double clicks.
   - Confirming executes `ReplaceGraphCommand` (`web/src/lib/canvas/history.ts`) through `useEditorHistory` and immediately saves through `useDraftAutosave` (preserving step IDs and workflow name, clearing stale per-step test results via `clearStaleStepTests`, and surfacing `"Edited elsewhere – Reload"` on a `409` conflict). One `Undo` reverts the entire restore; `Redo` restores it again; live webhook traffic stays on the published version until the user publishes a new version.

## Consequences

- Users can inspect any historical version safely without risking draft edits or live traffic.
- Restoring reuses the exact same optimistic concurrency, undo/redo, and autosave guarantees as every other canvas edit.
- Visual side-by-side version diffing remains deferred to Phase 10.
