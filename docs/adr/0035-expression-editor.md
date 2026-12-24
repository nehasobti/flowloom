# ADR 0035: Expression Editor Complete (Static Fields, Signature Help, Larger Editor)

## Status

Accepted

## Context

Previously, expression field suggestions only worked after a workflow had been run (ADR 0027), typing inside a function call gave no live parameter reminder, choosing a step or field name inside a JSON body string inserted unescaped quotes, and long expressions were cramped inside single-line settings inputs.

## Decision

1. **Static field shapes without a run (`POST /api/v1/workspaces/{ws}/workflows/{wf}/expressions/fields`)**
   - Reuses the exact same authentication, workspace membership, 404, body size (`MAX_DRAFT_BODY_BYTES`), and `nodeId` validation as `/expressions/check`, logging nothing.
   - Delegates directly to `StepOutputTypes.forGraph(graph)` (ADR 0029) so output rules are never duplicated in Java or TypeScript. Returns `{ input, steps, trigger }` with deterministically sorted object `fields` and never includes any setting values.
   - `useExpressionFields` debounces requests 400 ms after graph changes, ignores late responses, and keeps the last good answer silently on failure.
   - `buildSuggestions` merges static shapes with run sample data (`$json`, `$node["X"].json`, `$node.X.json`, `$trigger`), preferring the draft's static type label unless it is `"any"`, supporting non-identifier field names (replacing `.` with `["..."]` using `data-fields.ts` quoting and safety rules), and continuing after bracketed names and run-only `[0]` list indices.

2. **JSON body string-aware suggestions and escaping**
   - `getSuggestionContext` and `getActiveFunctionCall` accept `jsonStringMode` and reuse `findEnclosingJsonString` from `data-insert.ts` (with decoded-to-raw offset mapping) so `\"` inside JSON strings is understood, `{{` in other strings is ignored, and inserted suggestions are escaped for JSON strings via `escapeForJsonString`.

3. **Structured function parameters and inline signature help line**
   - `GET /api/v1/expressions/functions` adds `params: [{ name, type, optional, variadic }]` derived from `FunctionSignature` via `FunctionDocsGenerator.formatParamType`, keeping all existing fields intact.
   - `getActiveFunctionCall` tracks nested parentheses, brackets, braces, and quoted strings to find the innermost known function call and active parameter index (keeping a variadic last parameter highlighted for further arguments).
   - `ExpressionInput` renders a polite `role="status"` help line directly under the input (above the suggestion listbox so they never overlap), links it via `aria-describedby` alongside any error hint, and enforces the Escape order: suggestion list → help line (staying hidden until entering another call) → outer handler.

4. **Shared larger expression editor dialog (`ExpressionEditorDialog.tsx`)**
   - Every expression-accepting widget (decided by schema field kind/expressions, never node type or field key) shows an `"Open larger editor"` button beside the input.
   - Opens one shared modal dialog titled `"<setting label> — <step name>"` wrapping `ExpressionInput` in a monospace wrapped textarea with the same suggestions, help line, error hint, live preview, and `"Done"` button.
   - Preserves cursor position on open and restores focus and cursor to the small input on close, enforces one-line behavior (blocking `Enter`, turning pasted line breaks into spaces) for single-line settings while preserving line breaks for JSON bodies, traps Tab focus, blocks canvas shortcuts while open, and allows viewers to open and read without editing.
   - **Small-box native undo preservation**: While the dialog is open, the small box continues to display the snapshot text it held when opened so React never overwrites its DOM value and its browser undo stack stays intact. Edits in the dialog still flow immediately to the setting via `onChange`. On close, if the final text differs from the snapshot, `ExpressionInput` computes the minimal differing span (`computeMinimalTextReplacement`) and syncs it into the small box via `applyInputTextEdit` (`document.execCommand("insertText")`) while suppressing any extra `onChange` call so the dialog's edit lands as a single native undo step without adding an app undo step or extra save. During that suppressed `onChange`, `dialogOpenValue` is updated to the box's new text so React's controlled value stays equal to the DOM value and never restores the old snapshot when closing from a native `document` listener (such as `Escape`). If nothing changed in the dialog, the small box's DOM text is untouched.
   - **Capture-phase Escape isolation**: `ExpressionEditorDialog` registers a capture-phase `document` `keydown` listener for `Escape` (matching `ShortcutsDialog.tsx`) that stops propagation and immediate propagation, delegates first to the inner `ExpressionInput` escape handler (suggestion list → function help line), and otherwise closes only the dialog and restores focus to the small box — preventing `StepSettingsPanel`'s bubble-phase Escape listener from closing when pressing `Escape` on `"Done"`.
   - **In-flow suggestions inside the dialog**: Inside `ExpressionEditorDialog`, the suggestion list renders in normal document flow (`.suggestListInline` with its own scrolling) inside a fixed-height scrollable `.exprDialogBody` above a pinned `.exprDialogFooter`, so `"Done"` is never covered by suggestions and never shifts position when clicked at 1024×768.

## Consequences

- Authors get field autocomplete before running a workflow, live parameter guidance while writing function calls, valid JSON-escaped insertions in HTTP bodies, and a spacious editor for complex expressions, with no new dependencies and no syntax-highlighting editor library.
