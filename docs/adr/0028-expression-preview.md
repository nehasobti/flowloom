# ADR 0028: Live Expression Preview from Open Run

- **Status:** Accepted
- **Date:** 2026-12-21

## Context

Users editing `{{ }}` expressions in step settings can see syntax errors (ADR 0026) and autocomplete suggestions (ADR 0027), but still had to re-run the entire workflow to verify what an expression evaluates to against real data.

## Decisions

1. **Shared pure template resolver (`io.flowloom.expression.template.TemplateResolver`):**
   - Extracted the pure evaluation context builder, recursive parameter tree resolver, single-template resolver, and data-free error formatter out of `app-worker`'s `ParameterResolver` into the `expression` domain module (`HexagonalArchitectureTest` remains green).
   - Both `app-worker` (during runs) and `app-api` (during editor preview) execute the exact same parser, evaluator, `StandardFunctions.registry()`, and `EvaluationLimits.DEFAULT`.

2. **Server-side preview endpoint (`POST /api/v1/workspaces/{ws}/workflows/{wf}/runs/{runId}/preview`):**
   - Requires the same authentication and workspace membership (`Permission.WORKFLOW_VIEW`) as `GET /runs/{runId}`: the data evaluated is the user's own run data already visible in run results.
   - Accepts `{ nodeId, texts }` (max 20 texts, each max 10,000 characters; else 400 `application/problem+json`). Returns 404 when the run does not belong to the workflow or the node did not execute in that run.
   - Builds `$json` from the node's input in that run, `$node` from succeeded step outputs keyed by their current draft step names, `$trigger`, `$run { id, startedAt }`, and empty `$env`/`$vars`.
   - Returns `{ results: [{ ok: true, value } | { ok: false, message }] }` with whole-field native types preserved. Neither expression texts, preview values, nor run data are logged.

3. **Debounced editor preview and priority rules:**
   - `useExpressionPreview` batches all eligible expression fields of the open `StepSettingsPanel` into one preview request 400 ms after typing stops, ignores stale responses, and hides previews on network failure without blocking the user.
   - Syntax errors (Task 27) take priority: no preview is requested or displayed while a field has an unclosed `{{` or syntax error.
   - When no run has been loaded (or the selected step did not execute in the loaded run), fields containing `{{ }}` show `"Run once to see a preview"`.
   - `ExpressionPreview` renders one line with `aria-live="polite"`, truncating display text at 200 characters (`title` up to 1,000 characters), showing `(empty text)` for `""`, and never displaying internal node IDs.
