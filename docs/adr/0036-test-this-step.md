# ADR 0036: Test This Step

## Status

Accepted

## Context

While authoring a workflow, users often need to verify a single step (such as a `Set` expression, an `If` branch condition, or an `HTTP request`) with sample input without running the entire workflow, even before the workflow has ever been run or while other steps are incomplete. Executing a step inline inside `app-api` would bypass the PostgreSQL job queue, worker isolation, expression limits, and SSRF protection (ADRs 0015, 0016, 0025).

## Decision

1. **Schema extension (`V7__step_tests.sql`)**
   - Extends `workflow_runs.trigger_type` to allow `'step_test'` alongside `'manual'` and `'webhook'`.
   - Adds nullable `workflow_runs.source_run_id uuid REFERENCES workflow_runs(id) ON DELETE SET NULL` with a check constraint guaranteeing only `'step_test'` rows may reference a source run.

2. **Single-step queue execution through the existing worker (`POST /api/v1/workspaces/{ws}/workflows/{wf}/steps/{nodeId}/test`)**
   - Enforces the same authentication, `WORKFLOW_EDIT` permission, 404, and 256 KiB payload limits as starting a normal run, logging neither input nor output.
   - Validates only the target step's parameter schema and expressions (`WorkflowValidation.validateStep`), so broken sibling steps, loose nodes, or missing triggers do not block testing. Trigger steps are rejected with `422` (`trigger_not_testable`); unknown steps return `404`; `sourceRunId` must refer to a non-test run of the same workflow (else `404`).
   - Snapshots the saved draft graph, inserts one `node_executions` row with the sample `input`, and inserts one `jobs` row with `max_attempts = 1` so failures and worker crashes surface immediately without retries.
   - Domain planning (`RunPlanner.nextNodes(graph, nodeId, outputPort, RunTriggerType)`) returns an empty list for `RunTriggerType.STEP_TEST` across every output port, so no downstream step is ever enqueued.
   - `JdbcJobQueue.loadContext` reads succeeded node outputs from `source_run_id` (when set) without copying them into the test run, filters strictly to nodes upstream of the tested step in the test's own graph (`RunPlanner.upstreamNodeIds`), and keys `$node` by the current step names in the test's graph so renamed steps resolve cleanly.

3. **Isolation from normal runs**
   - `JdbcRunRepository.listByWorkflow` filters out `trigger_type = 'step_test'`, keeping step tests out of `GET /runs`, the Runs menu, and `"Load last run"`.
   - `GET /runs/{runId}` still serves step tests with `triggerType = "step_test"` so the UI polls them via the existing `useRunPolling`.

4. **Editor UI (`StepSettingsPanel`, `JsonInputPopover`, `DataPanel`, `useStepTests`, `StepTestPollers`)**
   - A pinned header at the top of `StepSettingsPanel` keeps `"Test this step"` visible without scrolling (including at 1024×768 with the Data panel open), hidden for triggers (`NODE_TYPE_META[type].isTrigger`), viewers, and run view, and disabled with a tooltip and `aria-description` reason when the selected step has a problem.
   - Shares `JsonInputPopover` with `TestDataPopover` (same JSON object validation, 256 KiB cap, `Ctrl+Enter`, capture-phase `Escape`); for `"Test <step name>"`, `JsonInputPopover` renders in `floating` mode via a `document.body` portal (`position: fixed`, viewport-clamped, wrapping long step names) so the 320px settings panel never clips it at 1024×768 while `"Test data"` remains unchanged. Pre-fills sample input in order: (a) tab-stored input for this step, (b) this step's input in the loaded run, (c) the single direct predecessor's latest test output or loaded run output, (d) `{}`; `"Reset"` re-applies (b)→(d).
   - Flushes pending draft autosave before starting, guards against double-clicks with per-step `startingNodeIds`, mounts one `<StepTestPoller>` (calling `useRunPolling`) per active test via `StepTestPollers` so concurrent tests on different steps each complete independently, keeps results in page memory keyed by `nodeId` (ignoring late responses from superseded tests, never touching the URL, `localStorage`, canvas card colors, `effectiveSampleRun`, or editor undo history), and displays time limit (`"This test is taking too long. Try again."`) → polling/connection error (clearing on recovery) → `"Waiting to start…"` → `"Running…"` → output in `Fields`/`Table`/`JSON` (showing `"From a test …"` only while test output is on screen, plus branch outcome for multi-output steps and `"Show run data"`/`"Show test result"` when a run is loaded).

## Consequences

- Single-step tests reuse 100% of the worker's execution, expression evaluation, SSRF guard, and output size limits with zero new libraries.
- Step tests stay isolated from workflow run history, loaded sample runs, and canvas run-state styling.
