# Flowloom progress

Handoff file. Update it at the end of every task. `docs/SPEC.md` is the source of truth; `DECISIONS.md`
and `docs/adr/` hold the reasons behind choices. Last updated: 2026-12-25.

## Current state

- **Current phase:** Phase 5, Editor complete.
- **Last completed task:** Task 40, Versions (2026-12-25; pending review and merge).
- **Next task:** Task 41, Phase 5 "Done when" check (see Remaining tasks below).
- **Working method:** one small task at a time. The lead writes the task, the developer builds it, the
  lead reviews the real diff and runs every check plus a real browser run, the owner runs all git and
  deploy commands. Every task must change something visible in the app (rule since 2026-12-18).

## Completed phases

| Phase | How "Done when" was checked |
| --- | --- |
| 1. Foundation | Sign-up, workspaces, invitations, web app shell and CI merged (PRs #1–#12, ADRs 0001–0012). Exact check run: UNVERIFIED – check (earlier conversation; only a summary survives). |
| 2. Engine core and queue | Graph model, drafts, runs, job queue with leases and fencing, Manual/Webhook triggers, If, Set, HTTP request merged (PRs #13–#16, ADRs 0013–0016). The "worker killed mid-run" and property-test checks: UNVERIFIED – check. |
| 3. Editor first slice | Workflows page, canvas, run button and results, editing with autosave, settings forms for all 5 nodes, webhook address (PRs #20–#24). Each task was checked in a real browser run; the webhook test runs were checked with `phase3-webhook.spec.ts` against a real stack. One single run of the full chain webhook → Set → If → HTTP built only in the UI: UNVERIFIED – check. |

The parser, evaluator and function library (original Phase 3 work) were done before the reorder:
PRs #17–#19, ADRs 0017–0019.

## Completed tasks in the current phase (Phase 4)

Task numbers before 23 are not certain in this file; from Task 23 on, Task N = PR #(N−1).

| Task | Name | PR | Main files |
| --- | --- | --- | --- |
| 26 | Resolve `{{ }}` expressions in step settings when steps run | #25 | `backend/app-worker/.../worker/ParameterResolver.java`, `WorkerRunner.java`, `LoadedJobContext.java`, `persistence/.../run/JdbcJobQueue.java` (loads earlier step outputs), `web/src/lib/canvas/step-settings.ts` (unclosed-expression check, fx badge), `web/e2e/phase4-expressions.spec.ts`, ADR 0025 |
| 27 | Check expressions while typing and when saving | #26 | `backend/app-api/.../expression/ExpressionController.java` (`POST /api/v1/expressions/validate`), `security/.../workflow/ExpressionParameterValidator.java`, `WorkflowValidation.java`, `GraphErrorCode.EXPRESSION_INVALID`, `web/src/lib/canvas/use-expression-check.ts`, `web/src/components/canvas/ExpressionErrorHint.tsx`, `web/e2e/phase4-expression-errors.spec.ts`, ADR 0026. Fix 1 and Fix 2: `web/e2e/phase3-editor.spec.ts` `waitForStableBox` (flaky handle drag) |
| 28 | Suggest functions, step names and fields while typing | #27 | `GET /api/v1/expressions/functions` in `ExpressionController.java`, `FunctionDocsGenerator.formatSignatureLine` (made public), `web/src/lib/canvas/expression-suggest.ts`, `web/src/components/canvas/ExpressionSuggestions.tsx` (`ExpressionInput` combobox), `web/e2e/phase4-expression-suggest.spec.ts`, ADR 0027 |
| 30 | Type checker: wrong fields, wrong function arguments, unknown functions and steps | #29 | `backend/expression/.../types/` (`Type`, `TypeEnvironment`, `TypeDiagnostic`, `TypeChecker`), `security/.../workflow/StepOutputTypes.java`, `ExpressionParameterValidator.java` (adds `EXPRESSION_TYPE_ERROR`), `app-api/.../expression/WorkflowExpressionController.java` (`POST /api/v1/workspaces/{ws}/workflows/{wf}/expressions/check`), `StrictWorkflowDraftParser.parseGraph`, `web/src/lib/canvas/use-expression-check.ts` (uses the draft graph), `web/e2e/phase4-type-check.spec.ts`, ADR 0029. `security` now exposes `:expression` as `api` |
| 29 | Live preview of expressions from the last run (+ `.json` after a step name, If Number type remembered) | #28 | `backend/expression/.../template/TemplateResolver.java` (shared by worker and API), `RunController.java` (`POST .../runs/{runId}/preview`), `web/src/lib/canvas/use-expression-preview.ts`, `web/src/components/canvas/ExpressionPreview.tsx`, `web/e2e/phase4-expression-preview.spec.ts`, ADR 0028 |

## Completed tasks in the current phase (Phase 5)

| Task | Name | PR | Main files |
| --- | --- | --- | --- |
| 31 | Undo and redo | #30 | `web/src/lib/canvas/history.ts` (incl. `renameStepCommand`), `web/src/lib/canvas/use-editor-history.ts`, `web/src/lib/canvas/editor-commands.ts`, `web/src/lib/canvas/step-settings.ts`, `web/src/components/canvas/WorkflowCanvasView.tsx`, `web/src/components/canvas/CanvasTopBar.tsx`, `web/e2e/phase5-undo.spec.ts`, ADR 0030. Fix 1: trim step names on rename (`renameStepCommand`) and remove unused graph mutation helpers |
| 32 | Step list from the server, recent and favourites | #31 | `backend/node-sdk/.../node/NodeDescriptor.java`, `NodeGroup.java`, `nodes-core/.../CoreNodes.java` (`descriptors()`), `app-api/.../node/NodeTypeController.java` (`GET /api/v1/node-types`), `web/src/lib/node-types.ts`, `web/src/app/w/node-type-actions.ts`, `web/src/lib/canvas/step-preferences.ts`, `web/src/components/canvas/AddStepPanel.tsx`, `WorkflowCanvasView.tsx`, `web/e2e/phase5-node-panel.spec.ts`, ADR 0031. Fix 1: keep search box fixed at 2rem while only `.addStepList` scrolls, scroll highlighted row into view on arrow nav, move focus to search when removing a favourite, block Delete/Backspace while panel is open, and manage Retry/search focus on error/load |
| 33 | Command palette and shortcuts | #32 | `web/src/lib/search-rank.ts`, `web/src/lib/theme-preference.ts`, `web/src/lib/canvas/command-registry.ts`, `web/src/components/canvas/CommandPalette.tsx`, `web/src/components/canvas/ShortcutsDialog.tsx`, `web/src/components/ThemeToggle.tsx`, `web/src/components/canvas/WorkflowCanvasView.tsx`, `web/e2e/phase5-palette.spec.ts`, ADR 0032. Fix 1: modal backdrop z-index (`var(--z-modal)`), capture-phase Escape/Tab isolation, focus retention on clicks inside modals (and cancel pending focus-restore RAF on reopen), preserve pre-palette focus across palette -> shortcuts -> Escape, `"Open <step>"` focus handoff to StepSettingsPanel/RunResultsPanel, and best-match group ordering for non-empty search queries. Fix 2: one-shot consumption of `"Open <step>"` focus requests (`onFocusRequestHandled`), stop modal `mousedown` propagation to document outside-click listeners behind modals, and ignore `event.repeat` for `Ctrl/Cmd+K` and `?` (while undo/redo keep repeating) |
| 34 | Settings forms from node schemas (part 1) | #33 | `backend/node-sdk/.../node/ParameterSchema.java`, `ParameterField.java`, `ParameterProblem.java`, `ParameterValidator.java`, `NodeDescriptor.java`, `backend/nodes-core/.../HttpRequestNode.java` (+ Manual/Webhook/Set/If descriptors & `http-request-parameter-cases.json`), `backend/engine-core/.../GraphErrorCode.java` (`PARAMETER_INVALID`), `backend/security/.../workflow/NodeParameterValidator.java`, `WorkflowValidation.java`, `backend/app-api/.../node/ParameterSchemaJson.java`, `NodeTypeResponse.java`, `web/src/lib/canvas/parameter-schema.ts`, `web/src/components/canvas/SchemaForm.tsx`, `StepSettingsPanel.tsx`, `WorkflowCanvasView.tsx`, `web/e2e/phase5-schema-forms.spec.ts`, ADR 0033 |
| 35 | Settings forms from node schemas (part 2) | #34 | `backend/node-sdk/.../node/ParameterField.java` (`TypedMapField`, `TypedValueField`, `SelectOption`, `FIELD_PATH`), `ParameterValidator.java`, `NodeDescriptor.java` (non-null `parameters`), `backend/nodes-core/.../SetNode.java` & `IfNode.java` (+ `set-parameter-cases.json`, `if-parameter-cases.json`), `backend/app-api/.../node/ParameterSchemaJson.java` (+ `node-types.json` verified in `NodeTypeControllerTest`), `web/src/lib/canvas/expression-text.ts`, `typed-value.ts`, `parameter-schema.ts`, `step-settings.ts` (`dedupeServerNodeErrors`), `web/src/components/canvas/schema-fields/` (1 widget per file + shared `TypedValueInput`), `SchemaForm.tsx`, `StepSettingsPanel.tsx` (server `PARAMETER_INVALID` alert), `web/e2e/phase5-schema-forms-set-if.spec.ts`, ADR 0033 Part 2. Fix 1: `SchemaForm.tsx` `commit()` writes only touched or newly visible fields and deletes only fields that become hidden; text JSON bodies render with quotes (`JSON.stringify`); `SelectFieldWidget.tsx` shows disabled `"Choose…"` for invalid or missing required values; `TestDataPopover.tsx` handles `Escape` in capture phase so first `Escape` closes only `TestDataPopover`; restored missing-schema Retry test in `SchemaForm.test.tsx` |
| 36 | Data panel | #35 | `web/src/lib/canvas/data-fields.ts`, `web/src/lib/canvas/data-insert.ts`, `web/src/components/canvas/DataPanel.tsx`, `StepSettingsPanel.tsx`, `SchemaForm.tsx` (incl. hidden-field `"Remove <label>"`), `schema-fields/*`, `ExpressionSuggestions.tsx`, `WorkflowCanvasView.tsx`, `WorkflowCanvas.module.css`, `web/e2e/phase5-data-panel.spec.ts`, ADR 0034. Fix 1: decoded single-string JSON `{{ }}` detection in `data-insert.ts`, auto-closing half-typed `{{` expressions with cursor before `" }}"`, and shared `applyInputTextEdit` (`document.execCommand("insertText")` with fallback) for native `Ctrl+Z` in Data panel inserts and expression suggestions |
| 37 | Expression editor complete | #36 | `backend/app-api/.../expression/WorkflowExpressionController.java` (`POST .../expressions/fields`), `ExpressionController.java` (`params` on `GET /api/v1/expressions/functions`), `backend/expression/.../FunctionDocsGenerator.java` (`formatParamType`), `web/src/lib/canvas/use-expression-fields.ts`, `expression-suggest.ts` (static+run merge, JSON escaping, `getActiveFunctionCall`), `web/src/components/canvas/ExpressionEditorDialog.tsx`, `ExpressionSuggestions.tsx`, `schema-fields/*`, `StepSettingsPanel.tsx`, `WorkflowCanvasView.tsx`, `web/e2e/phase5-expression-editor.spec.ts`, ADR 0035. Fix 1: preserve small-box native `Ctrl+Z`/`Ctrl+Y` across larger editor close via snapshot + minimal diff `applyInputTextEdit` with suppressed extra `onChange`; capture-phase Escape isolation on `ExpressionEditorDialog` (suggestions → help line → dialog, never closing Step settings from Done); in-flow scrollable suggestions inside fixed-height dialog so Done is never covered; split `phase5-expression-editor.spec.ts` into 4 fast tests. Fix 2: update `dialogOpenValue` inside the suppressed `onChange` branch so closing via native `document` `Escape` listener does not trigger React controlled-input restoration and preserves native `Ctrl+Z`/`Ctrl+Y` identically for Done click, Done Enter, and Escape |
| 38 | Test this step | #37 | `backend/persistence/.../db/migration/V7__step_tests.sql`, `engine-core/.../run/RunTriggerType.java`, `RunPlanner.java` (`nextNodes` with `RunTriggerType`, `upstreamNodeIds`), `security/.../workflow/WorkflowValidation.java` (`validateStep`), `NodeParameterValidator.java`, `ExpressionParameterValidator.java`, `security/.../run/RunService.java` (`startStepTest`), `RunRepository.java`, `persistence/.../run/JdbcRunRepository.java`, `JdbcJobQueue.java`, `app-api/.../run/StepTestController.java`, `ApiExceptionHandler.java`, `web/src/lib/canvas/step-test.ts`, `use-step-tests.ts`, `web/src/components/canvas/StepTestPollers.tsx`, `TestDataPopover.tsx` (`JsonInputPopover`), `StepSettingsPanel.tsx`, `DataPanel.tsx`, `WorkflowCanvasView.tsx`, `web/e2e/phase5-test-step.spec.ts`, ADR 0036. Fix 1: portal `JsonInputPopover` (`floating`) so `"Test <step name>"` is never clipped at 1024×768; poll every active step test independently via `StepTestPollers` (`useRunPolling`) with per-step `startingNodeIds`; prioritize `timedOut` (`"This test is taking too long. Try again."`) and polling errors ahead of `queued`/`running` in `DataPanel`; show `"From a test …"` only while the test result is on screen |
| 39 | Publish | #38 | `backend/persistence/.../db/migration/V8__workflow_versions.sql`, `security/.../workflow/` (`PublishedBy`, `PublishedInfo`, `PublishedWorkflowVersion`, `PublishWorkflowResult`, `WorkflowNothingToPublishException`, `WorkflowService.publish`), `security/.../webhook/WebhookWorkflowNotPublishedException.java` & `WebhookService.trigger`, `persistence/.../workflow/JdbcWorkflowRepository.java`, `persistence/.../webhook/JdbcWebhookRepository.java`, `persistence/.../run/JdbcRunRepository.java`, `app-api/.../workflow/` (`PublishWorkflowRequest`, `PublishWorkflowResponse`, `PublishedByResponse`, `PublishedWorkflowInfoResponse`, `WorkflowController.publish`), `app-api/.../run/RunSummaryResponse.java` & `RunDetailResponse.java`, `web/src/lib/focus-trap.ts`, `web/src/components/canvas/PublishDialog.tsx`, `CanvasTopBar.tsx`, `WorkflowCanvasView.tsx`, `CommandPalette.tsx`, `RunsDropdown.tsx`, `RunResultsPanel.tsx`, `StepSettingsPanel.tsx`, `WorkflowsView.tsx`, `web/e2e/phase5-publish.spec.ts`, ADR 0037. Fix 1: shared `trapTabKeyInContainer` (`web/src/lib/focus-trap.ts`) across `PublishDialog`, `NewWorkflowDialog`, and `ExpressionEditorDialog` (including while publishing), restore focus on close (falling back to canvas container when Publish disables on success), compact `<1280px` unpublished-changes badge dot + tooltip/SR suffix so widest `1024x768` top bar keeps >=80px name + Reload/Retry + all buttons visible without overlap, made `RunRepository.startLiveWebhookRun` abstract, and removed the 2-arg `JdbcWorkflowRepository` constructor |
| 40 | Versions | (pending) | `backend/security/.../workflow/` (`WorkflowVersionSummary`, `WorkflowVersionList`, `WorkflowVersionDetail`, `WorkflowVersionNotFoundException`, `WorkflowService.listVersions`/`getVersion`), `backend/persistence/.../workflow/JdbcWorkflowRepository.java` (single-query keyset pagination without `graph`), `backend/app-api/.../workflow/` (`WorkflowVersionSummaryResponse`, `WorkflowVersionListResponse`, `WorkflowVersionDetailResponse`, `WorkflowController.listVersions`/`getVersion`), `backend/app-api/.../error/ApiExceptionHandler.java`, `web/src/lib/canvas/canonical-json.ts`, `history.ts` (`ReplaceGraphCommand`), `use-step-tests.ts` (`clearStaleStepTests`), `command-registry.ts` (`"Show versions"`), `web/src/app/w/[slug]/workflows/[workflowId]/page.tsx` (`?version=` SSR), `web/src/components/canvas/VersionsDropdown.tsx`, `VersionBanner.tsx`, `RestoreVersionDialog.tsx`, `CanvasTopBar.tsx`, `DataPanel.tsx`, `StepSettingsPanel.tsx`, `WorkflowCanvasView.tsx`, `web/e2e/phase5-versions.spec.ts`, ADR 0038. Fix 1: restored `latestSeqByNodeRef` staleness check after `startStepTest` in `use-step-tests.ts` (preserving `unauthorized` logout and original `testStartSeq` increment), split not-found vs server-error `?version=` notice via `resolveInitialVersionNotice` in `page.tsx`, added hydration-safe `formatFullDateTime` tooltip in `VersionsDropdown` & `VersionBanner`, and added E2E coverage for mouse drag in read-only view, double-click Restore, last-click-wins version switch, failed save before opening, and conflict on restore |

Phase 3 tasks for reference: 21 workflows page and canvas (#20), 22 run view (#21), 23 canvas editing
(#22), 24 step settings panel (#23), 25 webhook address (#24). The numbers for 21 and 22: UNVERIFIED – check.

## Remaining tasks in the current phase

Phase 4 has no remaining tasks. Phase 5 (Editor complete) tasks, in order:

| Task | Name | Goal |
| --- | --- | --- |
| 41 | Phase 5 "Done when" check | The lead workflow is built, tested, published and run from a real webhook only through the UI, checked by an end-to-end test. |

Phase 4 "Done when" check (2026-12-21 review of Task 30): all backend tests pass, including
`TypeCheckerTest` and the JaCoCo gate on `expression`; type errors show exact positions in the editor
(checked by hand: the underline sits on `totl` only); node settings accept `{{ }}` and run (checked by
hand: `"doubled": "10 via "`). Main CI after the merge: UNVERIFIED – check.

## Key interfaces

Backend (paths under `backend/`):

- Graph: `engine-core/src/main/java/io/flowloom/engine/graph/WorkflowGraph.java`, `NodeType.java`,
  `GraphValidator.java` (names trimmed, ≤100 code points, unique case-insensitive), `GraphError.java`,
  `GraphErrorCode.java` (incl. `PARAMETER_INVALID`, `EXPRESSION_INVALID`, `EXPRESSION_TYPE_ERROR`).
- Module rules: `engine-core/src/test/java/io/flowloom/engine/graph/HexagonalArchitectureTest.java`
  (domain modules `engine-core`, `expression`, `node-sdk` must not import Spring, database or HTTP code).
- Nodes: `node-sdk/src/main/java/io/flowloom/node/NodeExecutor.java`, `NodeDescriptor.java`,
  `NodeGroup.java`, `ParameterSchema.java`, `ParameterField.java`, `ParameterProblem.java`,
  `ParameterValidator.java`, `NodeContext.java`, `NodeResult.java`, `HttpTransport.java`;
  implementations and `DESCRIPTOR` constants in `nodes-core/src/main/java/io/flowloom/nodes/core/`
  (`ManualTriggerNode`, `WebhookTriggerNode` → `{body, query, headers}`, `SetNode`, `IfNode`,
  `HttpRequestNode` → `{statusCode, headers, body}`), catalog via `CoreNodes.descriptors()` and
  `GET /api/v1/node-types` (JSON Schema draft 2020-12 `parameters` via `ParameterSchemaJson`).
- Validation entry point for save, manual run and webhook run:
  `security/src/main/java/io/flowloom/security/workflow/WorkflowValidation.java` (graph errors, then
  `NodeParameterValidator`, then `ExpressionParameterValidator`). Use it, not `GraphValidator` directly.
- Services: `security/.../workflow/WorkflowService.java`, `security/.../run/RunService.java`
  (`startManualRun`, `getRun`; manual run falls back to a webhook run when only a webhook trigger
  exists), `security/.../webhook/WebhookService.java` (token stored as SHA-256; URL shown once).
- Queue and worker: `persistence/src/main/java/io/flowloom/persistence/run/JdbcJobQueue.java`
  (`SKIP LOCKED`, leases, fencing; `LOAD_CONTEXT_SQL` loads earlier step outputs),
  `app-worker/src/main/java/io/flowloom/worker/WorkerRunner.java`, `ParameterResolver.java`.
- Expressions: `expression/src/main/java/io/flowloom/expression/TemplateParser.java`, `Evaluator.java`,
  `EvaluationContext.java` (roots `$json`, `$node`, `$trigger`, `$run`, `$env`, `$vars`),
  `FunctionRegistry.java`, `FunctionSignature.java`, `ParamSpec.java`, `Span.java` (UTF-16 offsets),
  `functions/StandardFunctions.java` (82 functions), `template/TemplateResolver.java`
  (build context + resolve; data-free error format `"<field path>: <message> (at position N) in {{ … }}"`).
- API errors: `app-api/src/main/java/io/flowloom/api/error/ApiExceptionHandler.java`
  (`application/problem+json`).
- Endpoints added in Phase 4/5: `POST /api/v1/expressions/validate`, `GET /api/v1/expressions/functions` (incl. `params`),
  `POST /api/v1/workspaces/{ws}/workflows/{wf}/runs/{runId}/preview`,
  `POST /api/v1/workspaces/{ws}/workflows/{wf}/expressions/check`,
  `POST /api/v1/workspaces/{ws}/workflows/{wf}/expressions/fields`,
  `POST /api/v1/workspaces/{ws}/workflows/{wf}/steps/{nodeId}/test`,
  `POST /api/v1/workspaces/{ws}/workflows/{wf}/publish`,
  `GET /api/v1/workspaces/{ws}/workflows/{wf}/versions`,
  `GET /api/v1/workspaces/{ws}/workflows/{wf}/versions/{versionNumber}`.
- Type checker: `expression/src/main/java/io/flowloom/expression/types/TypeChecker.java` (errors only when
  certain; unknown = `Any`), `security/.../workflow/StepOutputTypes.java` (output type per node type).

Web (paths under `web/src/`):

- Server calls only through server actions: `app/w/workflow-actions.ts`, `app/w/run-actions.ts`,
  `app/w/node-type-actions.ts`, `lib/server/backend.ts` (the CSP blocks in-page fetch to the API
  origin; HttpOnly access-token cookie).
- Types: `lib/workflow-types.ts`, `lib/run-types.ts`, `lib/node-types.ts`.
- Canvas: `components/canvas/WorkflowCanvasView.tsx` (state, autosave, active run, sample run, publish, version view),
  `PublishDialog.tsx`, `VersionsDropdown.tsx`, `VersionBanner.tsx`, `RestoreVersionDialog.tsx`, `CommandPalette.tsx`, `ShortcutsDialog.tsx`, `StepSettingsPanel.tsx` (all 5 step types via
  `SchemaForm` + server `PARAMETER_INVALID` alert + bottom `DataPanel`), `DataPanel.tsx`,
  `SchemaForm.tsx` (incl. hidden-field `"Remove <label>"`), `schema-fields/` (1 file per
  widget + shared `TypedValueInput`), `ExpressionSuggestions.tsx` (incl. function help line),
  `ExpressionEditorDialog.tsx`, `ExpressionErrorHint.tsx`,
  `ExpressionPreview.tsx`, `RunResultsPanel.tsx`, `TestDataPopover.tsx`.
- Logic: `lib/search-rank.ts`, `lib/theme-preference.ts`, `lib/canvas/command-registry.ts`
  (`buildEditorActions`, `findMatchingAction`, `formatShortcutCombos`), `lib/canvas/data-fields.ts`
  (`DATA_FIELD_DRAG_MIME`, `buildFieldLevel`, `buildTableRows`, `getEarlierStepsWithOutput`,
  `getLastAttemptByNodeId`), `lib/canvas/data-insert.ts` (`insertDataField`, `DataInsertTargetHandle`),
  `lib/canvas/expression-text.ts`,
  `lib/canvas/typed-value.ts`, `lib/canvas/parameter-schema.ts` (`parseParameterSchema`,
  `validateParameters`, `collectSchemaSettingsProblems`), `lib/canvas/step-settings.ts`
  (`validateNodeName`, `dedupeServerNodeErrors`), `connection-rules.ts`, `editor-commands.ts`,
  `step-preferences.ts` (`flowloom.steps.favourites` / `flowloom.steps.recent` via `useSyncExternalStore`),
  `history.ts` (`EditorCommand`, 200-step undo/redo), `use-editor-history.ts` (1 s edit merging),
  `use-draft-autosave.ts`, `use-run-polling.ts`, `use-expression-check.ts`, `use-expression-fields.ts`, `use-expression-preview.ts`,
  `expression-suggest.ts` (static+run merge, JSON string mode, `getActiveFunctionCall`), `graph-error-text.ts` (plain text for error codes; never show node IDs).

## Deviations from spec

- **Build order:** changed on 2026-12-18 to product screens first (recorded in `DECISIONS.md` and the
  SPEC's build phases). Reason: after about 20 tasks the app showed only sign-up, workspaces and invites.
- **Editor expression support:** the SPEC says the same ANTLR grammar is generated for TypeScript for
  highlighting, autocomplete, errors and preview. We use backend endpoints instead (validate, functions,
  preview, and check in Task 30), with a plain input and listbox. There is no syntax highlighting.
  Reason: one parser and evaluator, no new web dependency. ADRs 0026–0028.
- **Type checker input (Task 30):** the SPEC says upstream nodes' JSON output schemas. We use
  hand-coded output types per node type (`StepOutputTypes`), because nodes do not yet declare output
  schemas. ADR 0029.
- **Not done yet from the SPEC's expression section:** caching parsed and type-checked expressions per
  workflow version; `$node.<Name>.items[i]` support (UNVERIFIED – check); `$env` and `$vars` are empty at
  run time (ADR 0025).
- **Property tests:** seeded JUnit 6 tests instead of jqwik (ADR 0013).
- **Next.js pinned to 16.5.1** and **TypeScript 6.0.3** for supply-chain and peer-range reasons
  (see `DECISIONS.md`).

## Known issues / TODO

- `docs/SPEC.md` is never edited by the developer (`GEMINI.md`); phase status lives in this file. The
  Task 30 report said SPEC.md was changed, but it was not.
- When one field has two expression errors, only the first is shown.
- **Stray files:** test runs can leave `e2e-api.*.log` and `e2e-worker.*.log` in the repo root (seen during
  Task 30, removed since). Never commit them; add them to `.gitignore` in a later task.
- **Old GitHub branch:** `expression-checks` still exists on GitHub. Delete it.
- An evaluator function failure message may include a short, truncated part of a data value (noted in
  the Task 26 review). Minor.
- The preview endpoint's `$node` map includes the step itself; the worker's does not. Minor difference.
- CI sometimes fails with Maven `429 Too Many Requests`; re-run the failed jobs.
- End-to-end tests that drag on the canvas must wait for positions to settle (`waitForStableBox` in
  `web/e2e/phase3-editor.spec.ts`).
- Small UI gaps were fixed in Task 29 (If Number type, `.json` suggestion). No skipped tests are known.
- The test data box does not close when the user clicks the empty canvas.
- **Pre-existing webhook addresses (Task 39):** webhook addresses made before Task 39 answer `409` (`workflow_not_published`) until their workflow is published once.
- **Runs of old versions (Task 40):** a run of an old version is still drawn on the current draft, as before.
