# ADR 0034: Step Settings Data Panel and Field Insertion

## Status

Accepted

## Context

Users configuring expressions in step settings had to remember or manually type field paths such as `{{ $json.customer.city }}` or `{{ $node["Start"].json["first name"] }}`, and had no inline view of the selected step's input and output from the last run while editing settings. In addition, a hidden parameter with a stored invalid value (such as a `GET` HTTP request saved via the API with a `body`) surfaced as a workflow problem with no way to remove it from the settings panel.

## Decision

1. **Collapsible Data area inside `StepSettingsPanel` (`DataPanel.tsx`)**
   - Placed at the bottom of `StepSettingsPanel` for every step type behind a toggle button (`aria-expanded`), closed on first visit and persisted in `localStorage` (`flowloom.dataPanel.open`) with safe fallback when storage is blocked.
   - When open, the Data area takes at most `45%` of the panel height and scrolls independently from the settings form above, keeping both a setting and data fields visible together at `1024x768`.
   - `StepSettingsPanel` is keyed by `node.id` while the inner form remounts on `formResetKey` (`historyRevision`), so the Data panel's active tab, view, chosen source step, and expanded nodes survive edits, undo, and redo.

2. **Reusing `effectiveSampleRun` and on-demand `"Load last run"`**
   - Reads the same `effectiveSampleRun` already shared by expression suggestions and previews, using the latest attempt per node (`getLastAttemptByNodeId`).
   - When no sample run is loaded yet but the workflow has a finished run in `runs`, `"Load last run"` fetches it via `getRunAction` and sets it as `sampleRun` without opening run view or changing the URL, ignoring late responses if another run opens in the meantime.

3. **Input/Output tabs, lazy views, and pure expression builders (`data-fields.ts`, `data-insert.ts`)**
   - `Input` defaults to `"This step's input"` and offers every upstream step in the current draft (cycle-safe reverse traversal) that produced object output, using current draft names and never IDs. Triggers default to `Output` and show `"This step has no input"` on `Input`. `Output` is read-only and displays a failed step's error message.
   - `Fields` (default) builds nested object and first-list-item (`[0]`) rows lazily on expand, capped at 200 rows per level; `Table` shows top-level key/value pairs (compact JSON for objects/lists, truncated at 100 chars, capped at 200 rows); `JSON` reuses `JsonTree`.
   - `buildExpressionPath` uses `.name` only for `[A-Za-z_][A-Za-z0-9_]*`, bracket quoting with `\` and `"` escaped otherwise, and disables names containing line breaks or `}}`.

4. **Custom-MIME drag-and-drop and click-to-insert decided by field kind/format only**
   - Dragging uses only `application/x-flowloom-data-field` (never `text/plain`), preventing accidental drops onto the canvas, `Name`, keys, or non-accepting inputs.
   - `insertDataField` handles `text-expression` (at cursor; bare path inside `{{ }}`, auto-closing with `" }}"` and placing the cursor right after the path when no matching `}}` follows the selection, ignoring `}}` in quotes and treating a subsequent `{{` before `}}` as unclosed), `number-expression` (replace whole value), `json-expression` (decodes only the enclosing JSON string literal to detect `{{ }}` context so `\"` quotes work and `{{` in other strings are ignored; inserts only the JSON-escaped path inside `{{ }}` with the same auto-close rule, JSON-escaped `{{ path }}` inside a string outside `{{ }}`, and a quoted JSON string outside any string), and `field-path` (plain path from this step's input with no list item or dotted key).
   - All Data panel inserts (click and drop across text, number, JSON, and `fieldPath`) and expression suggestion acceptances route through one shared helper (`applyInputTextEdit`) that focuses the input, selects the replacement range, and calls `document.execCommand("insertText", false, insertedText)` so the browser's native `Ctrl+Z` undo stack stays in sync with React state instead of duplicating or skipping text. When `execCommand` is unavailable or returns `false` (such as in jsdom), the helper falls back to calling `onChange` directly, guaranteeing `onChange` runs once per insert.
   - Data insertions still pass `{ fromDataInsert: true }` → `{ merge: false }` to `UpdateStepCommand` so the app's Undo/Redo buttons treat each insert as its own discrete step. Viewers can inspect data but cannot drag or insert.

5. **Removing invalid hidden parameters (`SchemaForm.tsx`)**
   - When a hidden field has a validation error (such as `body` on a `GET` HTTP request), `SchemaForm` displays the error inline with an undoable `"Remove <label>"` button for editors (and the message alone for viewers).

## Consequences

- Users can build expression-driven workflows and `If` field paths without typing paths by hand, with zero backend changes and zero new npm dependencies.
- Invalid hidden parameters saved via the API can be resolved directly from the settings panel.
