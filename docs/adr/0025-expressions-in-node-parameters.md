# ADR 0025: Expressions in Node Parameters

- **Status:** Accepted
- **Date:** 2026-12-19

## Context

Workflow steps previously accepted only literal values in their parameters. Users need to reference data from the current step's input (`$json`), earlier steps in the same run (`$node`), the trigger output (`$trigger`), and run metadata (`$run`) inside any text parameter, such as Set values, If comparison values, or HTTP URLs, headers, query parameters, and JSON bodies.

## Decisions

1. **Resolve in the worker before node execution:**
   - `JdbcJobQueue.loadContext` fetches the run's `id`, `started_at`, graph snapshot, current node input, and all prior `succeeded` node outputs for that run in a single read-only SQL query.
   - `ParameterResolver` in `app-worker` walks the node's parameter tree recursively (maps and lists; only string values are evaluated as templates, never map keys) before `NodeExecutor.execute` runs.
   - `WorkerRunner` constructs a copy of the `Node` with the resolved parameter map and passes it in `NodeContext`, so node executors (`SetNode`, `IfNode`, `HttpRequestNode`, and future nodes) remain completely unaware of the expression language.
   - On parse or evaluation error, `WorkerRunner` fails the step with non-retryable code `expression_error` and a plain message `<fieldPath>: <error> (at position N) in {{ <expression> }}`. Neither resolved parameter values nor input data are logged or included in error messages.

2. **Whole-field expressions preserve native types:**
   - A string without `{{` is returned unchanged.
   - A string that consists of a single `{{ expr }}` with only optional surrounding whitespace is evaluated via `Evaluator.render` and preserves its native value type (`BigDecimal`, `Boolean`, `Map`, `List`, `String`, or `null`).
   - Mixed templates (`"Hi {{ $json.body.name }}"`) render to a `String`.

3. **Available roots and safety boundaries:**
   - `$json`: the current step's input map.
   - `$node`: `{ "<Step name>": { "json": <output> } }` for earlier steps in the same run that succeeded. Step names with spaces or punctuation are addressed with bracket string indexing: `$node["Step name"].json.field` (simple identifier names also work as `$node.StepName.json.field`).
   - `$trigger`: the trigger node's output for this run (empty map if none has succeeded yet).
   - `$run`: `{ "id": "<uuid>", "startedAt": "<ISO-8601 UTC>" }`.
   - `$env` and `$vars`: empty maps (`Map.of()`) until workspace variables and secrets are introduced; host process environment variables are never exposed.
   - Evaluation uses `StandardFunctions.registry()`, `EvaluationLimits.DEFAULT`, and `Clock.systemUTC()`.

4. **Editor validation and indicators:**
   - Single-expression strings are accepted in numeric fields (Set Number values and If `greaterThan`/`lessThan` values) and stored as strings so the worker evaluates them to numbers at run time.
   - Unclosed `{{` templates are caught immediately in the settings panel (`"Close the expression with }}"`) and mark the step `"Needs setup"`.
   - Fields containing `{{ }}` display an `fx` badge next to their label.

## Deferred

- Static type checking, expression validation endpoint, and live editor preview / autocomplete are planned for subsequent tasks.
- Workspace variables (`$vars`) and secrets/environment (`$env`) will be populated when workspace configuration is implemented.
