# ADR 0022: Interactive Canvas Editing and Draft Autosave

## Status

Accepted

## Context

Phase 3 Step 3 turns the workflow canvas from a read-only viewer into an interactive editor where workspace editors, admins, and owners can add, move, connect, duplicate, and delete steps with automatic draft persistence, while viewers and the run view remain strictly read-only.

## Decision

1. **Sequential autosave queue with 800 ms debounce**
   - `useDraftAutosave` debounces edits by 800 ms before calling `saveWorkflowDraftAction(workspaceSlug, workflowId, { name, revision, graph })` (a Next.js Server Action that resolves the workspace slug and forwards the HttpOnly `fl_at` token to `PUT /api/v1/workspaces/{ws}/workflows/{id}`).
   - At most one `PUT` request is ever in flight. Edits arriving while a save is in flight are marked dirty/queued and immediately sent in a follow-up save using the updated `revision` returned by the previous response.
   - Before starting a run (`Run` / `Run again`) or switching to run view (`?run=`), `flush()` cancels any pending debounce timer and awaits the active/queued save. If the save fails, the run is aborted and an error is shown.
   - A `beforeunload` warning is registered only while a save is pending (`dirty` / `saving`) or failed (`error`).

2. **Optimistic revision conflict handling (409)**
   - When the backend returns `409` (`revision_conflict`), autosaving stops permanently for the current page session and the top bar shows an `"Edited elsewhere – Reload"` button. This prevents silently overwriting another tab's or collaborator's changes until real-time Yjs co-editing arrives in Phase 10.

3. **One input per node and client-side connection rules**
   - `lib/canvas/connection-rules.ts` mirrors `engine-core`'s `GraphValidator` rules directly in the browser: rejecting self-loops, edges into triggers, duplicate edges, a second incoming edge (`TOO_MANY_INPUTS`), and edges that introduce cycles.
   - While dragging a connection, invalid target nodes are dimmed and `isValidConnection` refuses the drop. The backend `GraphValidator` remains the source of truth on every save, returning `errors[]` which are rendered on node cards and in the top-bar Problems popover.

4. **No undo/redo yet**
   - Command-pattern undo/redo (200 steps) is intentionally deferred to Phase 5 ("Editor complete") so this slice stays focused on direct graph manipulation and reliable autosave without introducing a separate client history stack before node settings forms (Task 24) exist.

## Consequences

- Editors can build, rearrange, connect, validate, and run workflows directly from a blank canvas using mouse or keyboard, with zero new npm packages and no backend changes.
- Viewers and the run view stay completely read-only.
- Every structural edit is persisted automatically without a manual Save button, and stale-revision overwrites are prevented cleanly.
