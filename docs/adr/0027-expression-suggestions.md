# ADR 0027: Expression Autocomplete Suggestions

- **Status:** Accepted
- **Date:** 2026-12-21

## Context

Users writing `{{ }}` expressions in step settings had to remember root names (`$json`, `$node`, `$trigger`, `$run`), standard function names and signatures, other step names, and field keys from incoming data. Adding an external rich-text/code editor library is out of scope and unnecessary for single-line and small JSON settings fields.

## Decisions

1. **Function catalog endpoint (`GET /api/v1/expressions/functions`):**
   - Authenticated for any signed-in user; returns all functions from `StandardFunctions.registry()` sorted by name with `name`, `signature` (reusing `FunctionDocsGenerator.formatSignatureLine`), `description`, and `example`.
   - Cached with `Cache-Control: private, max-age=3600` and loaded once per canvas editor session via `listExpressionFunctionsAction`. If loading fails, the editor degrades gracefully and still offers roots, step names, and sample fields.

2. **Plain input + ARIA combobox listbox (`ExpressionInput` / `ExpressionSuggestions`):**
   - Pure helper module `lib/canvas/expression-suggest.ts` determines cursor context (`root`, `nodeName`, or `field`), ranks suggestions (case-insensitive prefix matches first, then contains, capped at 20), and applies insertions without external dependencies.
   - Inserting a function places the cursor between `(` and `)`. Inserting a step name formats `$node["Step name"]` with `"` and `\` escaped. Inserting into an unclosed `{{` with no trailing text automatically closes ` }}` while keeping the cursor at the insertion point.
   - Keyboard handling (`ArrowUp`/`ArrowDown`, `Enter`/`Tab` to insert, `Escape` to dismiss) runs on the input with `role="combobox"`, `aria-expanded`, `aria-controls`, and `aria-activedescendant`; mouse selection uses `onMouseDown` with `preventDefault` so focus stays in the input.

3. **Field suggestions from open/last-viewed run sample data:**
   - `WorkflowCanvasView` retains the most recently loaded run in editor state so field suggestions remain available when the user closes the run panel to edit step settings.
   - `$json.` reads keys from the selected step's input; `$node["X"].json.` reads keys from step `X`'s output; nested objects traverse one level at a time. Only field names and type labels (`text`, `number`, `boolean`, `object`, `list`, `null`) are shown — never sample values or internal step IDs.
   - When no run has been loaded, no field suggestions are shown, while roots, step names, and functions remain available.

## Deferred

- Static type inference and schema-based field suggestions without a prior run will follow when the expression type checker is added.
