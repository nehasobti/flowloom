# ADR 0015: Workflow Run Execution, PostgreSQL Job Queue, Leases, and Fencing

- Status: Accepted
- Date: 2026-12-18

## Context

Flowloom's API must never execute workflow nodes inline: starting a run should persist durable state and return quickly, while a separate horizontally scalable worker process executes nodes step by step, survives crashes without losing or duplicating final results, and prevents stale workers from corrupting state.

## Decision

1. **Immutable graph snapshot per run:** Starting a run (`POST /api/v1/workspaces/{ws}/workflows/{wf}/runs`) validates the workflow draft, rejects invalid graphs / missing manual triggers / unsupported nodes (`httpRequest`) with `422`, and in one transaction snapshots the graph into `workflow_runs.graph` (`jsonb`) while enqueueing initial `node_executions` and `jobs` for all `MANUAL_TRIGGER` nodes (`RunPlanner.startNodes`). Subsequent draft edits never alter in-flight runs.
2. **One job per node execution, claimed with `FOR UPDATE SKIP LOCKED`:** `V5__runs_and_jobs.sql` models `workflow_runs`, `node_executions` (unique per `(run_id, node_id)`), and `jobs` (unique per `node_execution_id`, partial index on claimable statuses). Workers claim work in a single `UPDATE ... WHERE id = (SELECT ... FOR UPDATE SKIP LOCKED LIMIT 1) RETURNING ...` statement covering both queued jobs due (`run_after <= now()`) and expired running leases (`locked_until < now()`), incrementing `attempts`.
3. **Leases, heartbeats, and fencing tokens:** Each worker (`app-worker`, Spring Boot non-web application) runs a configurable thread pool (`flowloom.worker.*`, validated at startup so `lease > 2 * heartbeat-interval`), renewing `locked_until` periodically via `heartbeat` only while `(id, locked_by, attempts, status = 'running')` match. Every `completeSuccess` / `completeFailure` transaction first locks the `workflow_runs` row (`SELECT ... FOR UPDATE`) to serialize concurrent branch completions and then updates the job fenced by `(locked_by, attempts)`. If a crashed worker wakes up after another worker re-claimed the job, the fenced update affects 0 rows and returns `LOST_LEASE` without mutating any state.
4. **Retries and terminal failures:** Retryable node failures with `attempts < max_attempts` (default `3`) re-queue the job with linear backoff (`attempts * 2s`). Non-retryable failures (including `invalid_parameters` and `output_too_large` when serialized output exceeds 1 MiB) or exhausted attempts mark the node and run `FAILED`, set `finished_at`, and cancel all remaining queued jobs of that run (marking their `node_executions` `FAILED` with `error_code = 'run_failed'`).
5. **Single JSON object per node execution:** Nodes pass a single JSON-like `Map<String, Object>` between steps in this step. Multi-item lists (`List<Item>`), HTTP request execution, webhook triggers, and the outbox event table are deferred to Task 17 and subsequent Phase 2 steps.
6. **Pure domain boundaries:** `engine-core`, `node-sdk`, and `nodes-core` (`ManualTriggerNode`, `SetNode`, `IfNode`) remain pure Java with zero Spring, SQL, or Jackson imports, enforced by `HexagonalArchitectureTest`.

## Exhausted leases

An expired `running` job (`locked_until < now()`) is only re-claimable by `JdbcJobQueue.claim` when `attempts < max_attempts`, preventing a node that repeatedly crashes workers from looping forever. A periodic reaper (`JdbcJobQueue.failExhaustedJobs`, invoked by every worker on `flowloom.worker.reaper-interval`, default `10s`) locks each affected `workflow_runs` row `FOR UPDATE`, claims exhausted expired jobs with `FOR UPDATE SKIP LOCKED`, marks the job `done`, marks the node execution and run `FAILED` with `error_code = 'worker_lost'`, and cancels any remaining queued jobs of that run through the same shared failure path. Because every reaper locks `workflow_runs` first and uses `SKIP LOCKED`, running the reaper concurrently across multiple workers is safe and idempotent.

## Consequences

- Runs survive worker crashes automatically once a lease expires, and stale workers are fenced out by `(workerId, attempt)`.
- Concurrent completion of parallel branches (e.g. multiple targets from one port) serializes on the run row lock so the run transitions to `SUCCEEDED` exactly once.
- `app-worker` builds as a standalone non-web executable jar (`app-worker-0.1.0-SNAPSHOT.jar`) sharing the same PostgreSQL configuration variables as `app-api`.
