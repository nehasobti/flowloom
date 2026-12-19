# ADR 0021: Canvas Run Trigger and Run Results View

## Status

Accepted

## Context

Under Phase 3's product-screens-first delivery rule, users need to trigger a workflow directly from the canvas with test data and inspect every step's execution state, branch path, input, output, and errors in real time, without waiting for Phase 6's WebSocket live-event infrastructure.

## Decision

1. **Polling now, WebSocket in Phase 6**
   - While a run is `queued` or `running`, the canvas polls `getRunAction` (Next.js Server Action -> `GET /api/v1/workspaces/{workspaceId}/workflows/{workflowId}/runs/{runId}`) every **1 s** for the first 30 s and every **3 s** thereafter.
   - Requests are scheduled sequentially via `setTimeout` after each response (no overlapping requests), and a monotonic sequence counter prevents stale responses from overwriting newer state.
   - Polling stops automatically when the run reaches a terminal status (`succeeded` or `failed`), pauses while `document.visibilityState === "hidden"` (resuming on visibility), and stops after **5 minutes** with a `"Still running — refresh to check again"` banner.
   - Phase 6 will replace polling with server-pushed live run events over WebSocket/SSE.

2. **Shareable, reload-safe run view URL**
   - Entering run view updates the canvas URL to `/w/[slug]/workflows/[workflowId]?run=<runId>`.
   - On page load, the Server Component reads `?run` (validated as a UUID), fetches the initial run detail and recent runs list, and renders the run view immediately. `"Back to editor view"` clears `?run`.

3. **Node and edge visual states (token-based, light & dark)**
   - **Running:** accent border (`--color-accent`) with a subtle pulse animation disabled under `prefers-reduced-motion: reduce`.
   - **Succeeded:** green border and check badge (`--color-success`).
   - **Failed:** red border, cross badge (`--color-danger`), and error message tooltip.
   - **Queued:** neutral border and clock badge (`--color-border-strong`).
   - **Not run** (e.g. an untaken `If` branch): dimmed to `opacity: 0.45`.
   - **Edges:** edges whose source node succeeded with `outputPort === edge.sourceHandle` are highlighted in `--color-success`; untaken edges are dimmed.

4. **Truncation and payload limits**
   - Test data submitted from the Run popover must be a valid JSON object of at most **256 KiB** (checked in the browser before calling the server action, matching `RunController.MAX_PAYLOAD_BODY_BYTES`).
   - In the results panel JSON tree, strings longer than 180 characters are truncated with a `"show more"` toggle, and any input/output value whose serialized JSON exceeds **200 KB** renders the first 200 KB with a `"truncated"` badge to keep the browser responsive.

5. **Worker requirement for local development and CI**
   - `app-api` only enqueues runs; `app-worker` claims and executes jobs from PostgreSQL. **With no worker running, runs remain `Queued`.**
   - Local development commands (Windows PowerShell, from repository root, with `.env` populated):
     - **Database:** `docker compose --env-file .env -f deploy/compose.yaml up -d`
     - **API:** `cd backend; .\gradlew.bat :app-api:bootRun` (with `FLOWLOOM_DB_URL`, `FLOWLOOM_DB_USER`, `FLOWLOOM_DB_PASSWORD`, `FLOWLOOM_JWT_SECRET` set)
     - **Worker:** `cd backend; .\gradlew.bat :app-worker:bootRun --args="--flowloom.worker.id=local-worker"` (with the same `FLOWLOOM_DB_*` variables)
     - **Web:** `cd web; pnpm dev` (with `FLOWLOOM_API_URL=http://localhost:8080`)
   - The CI `e2e` job builds and starts both `app-api` and `app-worker` (`FLOWLOOM_WORKER_ID=ci-worker`) and uploads both `backend.log` and `worker.log` on failure.

## Consequences

- Users can run workflows from the UI, inspect inputs/outputs/branches/errors, and share or reload `?run=<id>` URLs in both light and dark themes.
- Polling introduces up to ~1 s of latency for live state transitions until Phase 6 adds WebSocket streaming.
- No new frontend or backend dependencies are required.
