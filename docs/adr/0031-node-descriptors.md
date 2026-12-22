# ADR 0031: Server-Driven Node Descriptors, Favourites, and Recently Used Steps

## Status

Accepted

## Context

Phase 5 ("Editor complete") moves the step catalog out of hardcoded frontend constants so the backend is the single source of truth for available node types, display metadata, grouping, and ports. At the same time, the Add Step panel gains Favourites, Recently used, and Tab-insert auto-connection across `If` branches (`true`, then `false`).

## Decision

1. **Descriptors are separate from `NodeExecutor` (`node-sdk`)**
   - `NodeExecutor` stays unchanged (`type()` and `execute(NodeContext)`).
   - `NodeDescriptor` (Java record) and `NodeGroup` (`TRIGGERS`, `ACTIONS`) live in `node-sdk` with zero framework, database, or JSON imports (preserving `HexagonalArchitectureTest`).
   - Inputs and outputs remain on `engine-core`'s `NodeType` and are not duplicated on `NodeDescriptor`.
   - Each node class in `nodes-core` exposes `public static final NodeDescriptor DESCRIPTOR`, and `CoreNodes.descriptors()` returns all descriptors in a fixed display order. `CoreNodesDescriptorTest` guarantees every `NodeType` and every `NodeExecutor` has exactly one descriptor.

2. **Authenticated catalog endpoint (`GET /api/v1/node-types`)**
   - `app-api` depends on `nodes-core` only to read `CoreNodes.descriptors()` and never calls `execute()`.
   - Any signed-in user can call `GET /api/v1/node-types` (`401` otherwise), returning `{ nodeTypes: [...] }` in `CoreNodes` order with `Cache-Control: private, max-age=3600`.

3. **No built-in frontend fallback list**
   - The workflow canvas server page loads `GET /api/v1/node-types` via `lib/server/backend.ts` and passes the result (or `null` on failure) to `WorkflowCanvasView`.
   - If loading fails, `AddStepPanel` renders `"Could not load steps"` with a `Retry` button (`listNodeTypesAction`). `STEP_CATALOG` is removed so the UI can never silently drift from the server's supported step set.

4. **Client-only `localStorage` for Favourites and Recently used**
   - `flowloom.steps.favourites` stores an array of starred step type wire names; `flowloom.steps.recent` stores up to 5 recently added step type wire names, newest first, without duplicates. No secrets, workflow data, or node IDs are stored.
   - Read via `useSyncExternalStore` (matching `ThemeToggle`) so SSR HTML and the first client render match without hydration warnings. Unknown type names and malformed JSON are ignored.

5. **Tab-insert auto-connection across branches**
   - `findAutoConnectEdge` selects the first unused output port in `NODE_TYPE_META[type].outputs` order (`main` for single-output steps; `true`, then `false` for `If`).
   - When the selected step has no free output, the new step is added unconnected and a 4-second `role="status"` notice (`"No free output on <step name>"`) appears near the top bar without showing any node ID.

## Consequences

- Adding a new node type in a later phase automatically surfaces it in `GET /api/v1/node-types` and the Add Step panel without duplicating catalog metadata in the frontend.
- `app-api` remains decoupled from execution runtime concerns, and `node-sdk` stays pure Java.
- Favourites and Recently used persist across reloads per browser without adding backend tables.
