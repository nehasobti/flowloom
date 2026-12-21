# ADR 0030: Canvas Undo and Redo (Command Pattern)

## Status

Accepted

## Context

Phase 5 ("Editor complete") requires instant, reliable undo and redo for every workflow editor change — adding, duplicating, moving, connecting, disconnecting, deleting, renaming, and editing step settings — without adding a new frontend dependency or changing the backend draft API.

## Decision

1. **Command pattern in pure TypeScript (`web/src/lib/canvas/history.ts`)**
   - Every graph mutation is represented as an `EditorCommand` with `{ label, apply(graph), invert() }`.
   - Concrete commands: `AddNodesCommand`, `RemoveNodesCommand` (capturing removed nodes and their incident edges with original indices so `invert()` restores the exact graph), `MoveNodesCommand` (one command per drag end, never per pointer-move pixel), `AddEdgeCommand`, `RemoveEdgesCommand`, `UpdateStepCommand` (before/after name and deep-cloned parameters), and `BatchCommand` (grouping multi-part actions such as adding a step with auto-connect into a single undoable step).
   - Every mutation in `WorkflowCanvasView` goes through one `execute(command)` function; nothing mutates `draftGraph` outside history.

2. **Bounded 200-step history and redo clearing**
   - The undo stack holds at most `200` commands; pushing past the cap drops the oldest command.
   - Executing any new command clears the redo stack.

3. **1-second merging for typing and renaming (`use-editor-history.ts`)**
   - Consecutive `UpdateStepCommand` edits with the same `mergeKey` (`settings:<nodeId>` or `rename:<nodeId>`) within `1000 ms` merge into a single undo step by keeping the first command's `before` snapshot and the latest command's `after` snapshot.
   - Edits to different steps, edits of different kinds (rename vs. settings), edits separated by more than `1000 ms`, or edits after an undo/redo start a new undo step.

4. **Keyboard and focus rules**
   - `Ctrl+Z` / `Cmd+Z` triggers undo; `Ctrl+Shift+Z` / `Cmd+Shift+Z` and `Ctrl+Y` / `Cmd+Y` trigger redo.
   - Whenever focus is inside an editable target (`isEditableFocusTarget`: inputs, textareas, selects, contenteditable elements, dialogs, menus, or side panels), the canvas shortcut handler does nothing so native browser text undo/redo works normally.

5. **Page-session scope, read-only states, and selection hygiene**
   - History lives only in client memory for the current page session; reloading the page starts with an empty stack.
   - Undo and redo are hidden for viewers and disabled in run view or after a `409` ("Edited elsewhere") revision conflict.
   - After an undo or redo, if the currently selected step no longer exists in the graph, selection is cleared and the step settings panel closes; if it still exists, the settings panel re-syncs to the undone/redone step state.

6. **No backend change**
   - Undo and redo simply produce the restored `WorkflowGraph` and pass it into the existing `useDraftAutosave` queue (`PUT /api/v1/workspaces/{ws}/workflows/{id}`), reusing optimistic revision handling and server-side validation with no new endpoint or storage.

## Consequences

- Every structural and settings edit on the canvas is cleanly reversible with descriptive tooltips (`"Undo Move step"`, `"Redo Rename step"`) and persisted automatically through draft autosave.
- No new npm package and no backend changes are required.
- Multi-user collaborative undo (scoped per user over Yjs) remains deferred to Phase 10.
