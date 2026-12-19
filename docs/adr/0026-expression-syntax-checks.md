# ADR 0026: Live and Save-Time Expression Syntax Checks

- **Status:** Accepted
- **Date:** 2026-12-19

## Context

Task 26 added runtime expression evaluation in the worker, but syntax mistakes inside `{{ ... }}` (other than unclosed braces) were only discovered after starting a run. Users need immediate feedback with the exact offending span underlined while editing step settings, and the backend must also catch expression syntax errors whenever a workflow draft is saved or a run is triggered.

## Decisions

1. **Single parser for live checks, draft validation, and execution:**
   - Both live validation and save/run validation call `TemplateParser.parse(String)` from the `expression` module, guaranteeing identical syntax rules and UTF-16 `Span` offsets (matching JavaScript string indexes).
   - `GraphErrorCode.EXPRESSION_INVALID` is added to `engine-core`.
   - `ExpressionParameterValidator` in `security` walks every node's parameter tree (maps, lists, string values only; max one error per field) and `WorkflowValidation.validate(graphValidator, graph)` combines structural graph errors with expression syntax errors across `WorkflowService`, `RunService`, and `WebhookService`.
   - Draft saves still succeed and return the validation errors; manual and webhook runs remain blocked with 422 `invalid_workflow` when any error is present.

2. **Authenticated batch syntax endpoint (`POST /api/v1/expressions/validate`):**
   - Any signed-in user can validate up to 50 template strings (each at most 10,000 characters) in a single request; violations return 400 `application/problem+json`.
   - Strings without `{{` return empty error lists immediately. No expression texts or parameter values are logged.

3. **Debounced editor feedback and accessibility:**
   - The web client calls `validateExpressionsAction` via `useExpressionCheck` / `useExpressionChecks` 400 ms after typing stops (for fields containing `{{` with no unclosed `{{`), ignoring stale out-of-order responses and degrading silently on network failure so the user is never blocked.
   - `ExpressionErrorHint` renders a ~30-character monospace window around `[start, end)` with a wavy red `<mark>` underline (or a vertical caret when `start == end`) and links the input via `aria-invalid="true"` and `aria-describedby`.
   - Any live expression error counts as a step form error (`onFormErrorChange`), marking the step `"Needs setup"` and disabling Run until fixed.
   - Server-reported `EXPRESSION_INVALID` errors render in the problems list as `<Step name>: expression problem — <message>`, never exposing internal node IDs.

## Deferred

- Static type checking (unknown fields, wrong function argument types, mismatched root shapes) and autocomplete are deferred to a later task.
