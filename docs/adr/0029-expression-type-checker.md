# ADR 0029: Expression Type Checker and Step Output Types

- **Status:** Accepted
- **Date:** 2026-12-21

## Context

Syntax validation (ADR 0026) caught malformed `{{ }}` templates, but mistyped field names, wrong function argument types, unknown function names, and references to nonexistent or downstream steps were still only caught at run time.

## Decisions

1. **Gradual static type lattice (`io.flowloom.expression.types`):**
   - `Type` is a sealed lattice: `Any | Null | Bool | Num | Str | Arr(elem) | Obj(fields, open)`.
   - `open = true` means an object may contain additional unknown fields (reads of unlisted fields resolve to `Any` with no error); `open = false` means the field set is closed and unlisted fields are certain errors.
   - **Errors only when certain:** `Any` never produces an error. `TypeChecker.check(Template, TypeEnvironment, FunctionRegistry)` mirrors `TreeEvaluator`'s operator and function rules and emits `TypeDiagnostic(start, end, message)` with exact UTF-16 spans (e.g., field name only on unknown fields, function name on unknown functions with Levenshtein `<= 2` `"Did you mean ...?"` hints).

2. **Step output and input type propagation (`StepOutputTypes` in `security`):**
   - `ManualTrigger` -> `Any`.
   - `WebhookTrigger` -> closed `{ body: Any, query: open Obj, headers: open Obj }`.
   - `If` -> same as its input type.
   - `HttpRequest` -> closed `{ statusCode: Num, headers: open Obj, body: Any }`.
   - `Set` -> `keepInput = false` produces a closed `Obj` of its configured values (expressions infer `Any`); `keepInput = true` merges input fields with configured values (staying open when input is open or `Any`).
   - A node's `$json` input is its single predecessor's output, or `Any` for 0 or 2+ predecessors. `$node` exposes only ancestor steps reachable backwards along edges (never the step itself or downstream steps).

3. **Save-time, run-time, and live enforcement:**
   - `GraphErrorCode.EXPRESSION_TYPE_ERROR` is emitted by `ExpressionParameterValidator` (at most one error per field, after a successful syntax parse), so type errors appear in save responses and block manual and webhook runs on the server.
   - `POST /api/v1/workspaces/{ws}/workflows/{wf}/expressions/check` runs syntax + type checks against the editor's current draft graph (same membership rules as reading the workflow; same 50-text / 10,000-char limits; nothing logged).
   - `useExpressionCheck` / `useExpressionChecks` call the workflow check endpoint when editing a workflow (falling back to `/api/v1/expressions/validate` when no workflow context exists), surfacing type errors through `ExpressionErrorHint` and `onFormErrorChange` (`"Needs setup"`, Run disabled).
