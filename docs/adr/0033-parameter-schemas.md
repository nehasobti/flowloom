# ADR 0033: Node Parameter Schemas and Schema-Driven Settings Forms

## Status

Accepted

## Context

Previously, each node's settings form and parameter validation rules were hand-written in the web app (`StepSettingsPanel.tsx`, `step-settings.ts`) while the backend only checked node parameters at execution time inside `execute()`. As a result, parameter rules were duplicated between Java and TypeScript, and invalid settings that the browser accepted (such as `http://my_host/items`, which WHATWG `URL` accepts but `java.net.URI` rejects) were not caught until run time.

## Decision

1. **Pure Java schema model and validator (`node-sdk`)**
   - `ParameterSchema(String note, List<ParameterField> fields)` defines a node's display order, optional explanatory note, and unique parameter field keys.
   - `ParameterField` is a sealed interface permitting only the six field kinds needed today: `TextField`, `SelectField`, `KeyValueField`, `JsonField`, `DurationField`, and `BooleanField`.
   - `NodeDescriptor` gains a trailing `ParameterSchema parameters` component. In Part 1 (Task 34), `ManualTriggerNode`, `WebhookTriggerNode`, and `HttpRequestNode` publish schemas (`SetNode` and `IfNode` remain `null` until Task 35). `NodeExecutor` does not change.
   - `ParameterValidator.validate(schema, parameters)` returns at most one `ParameterProblem(field, message)` per field, skips expression-bearing strings (`"{{"`) on fields that allow expressions, ignores unknown extra keys, and accepts everything `HttpRequestNode.execute()` accepts.
   - `node-sdk` keeps zero framework, database, or JSON library imports (`HexagonalArchitectureTest`).

2. **Server-side validation (`engine-core` + `security`)**
   - `GraphErrorCode.PARAMETER_INVALID` reports schema validation failures using the plain message only (never parameter values).
   - `security` adds `implementation(project(":nodes-core"))` solely so `NodeParameterValidator` can read `CoreNodes.descriptors()`; `security` never invokes `NodeExecutor.execute()`.
   - `WorkflowValidation.validate` runs structural graph validation, then `NodeParameterValidator`, then `ExpressionParameterValidator`. Draft saves still succeed with errors; manual and webhook runs refuse invalid workflows with `PARAMETER_INVALID` just like other errors.

3. **JSON Schema draft 2020-12 transport (`app-api`)**
   - `GET /api/v1/node-types` includes `"parameters"` on each `NodeTypeResponse`, built exclusively by `ParameterSchemaJson`.
   - Standard JSON Schema draft 2020-12 keywords (`$schema`, `type`, `properties`, `required`, `title`, `default`, `enum`, `minimum`, `maximum`, `additionalProperties`) carry structural metadata; Flowloom UI and message metadata live under a single `"x-flowloom"` object (`order`, `note`, `widget`, `format`, `placeholder`, `unit`, `displayMin`, `displayMax`, `visibleWhen`, `labels`, `messages`, `expressions`, `caseInsensitive`).

4. **Schema-driven web form and single-source-of-truth tests (`web`)**
   - `parameter-schema.ts` parses the server JSON safely (returning `null` on unknown shapes) and validates parameters using the schema's rules and messages. There is no built-in fallback copy of any schema in the web app; if `/api/v1/node-types` fails to load, `StepSettingsPanel` shows `"Could not load settings"` with a `Retry` button sharing the same `listNodeTypesAction` state as `AddStepPanel`.
   - `SchemaForm.tsx` renders any schema purely by widget kind without referencing node type names or field keys, preserves unknown extra keys on edit, never mutates the draft on open, and retains typed JSON text in local state when a `visibleWhen` condition temporarily hides the field.
   - To avoid double-counting problems, `dedupeServerParameterErrors` hides server `PARAMETER_INVALID` errors for any step that already has a local browser problem, while server-only `PARAMETER_INVALID` problems appear in the problems list, mark the step card, and disable Run / `Ctrl+Enter`.
   - Both Java (`CoreNodesDescriptorTest`) and Vitest (`parameter-schema.test.ts`) read the shared fixture `backend/nodes-core/src/test/resources/http-request-parameter-cases.json` to keep validation rules aligned.

## Consequences

- Adding or updating parameters on schema-backed nodes changes one Java definition and automatically updates server validation, `GET /api/v1/node-types`, and the editor settings form.
- Task 35 can migrate `Set` and `If` onto the same mechanism and remove the remaining hand-built settings forms.
