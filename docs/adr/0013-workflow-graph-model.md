# ADR 0013: Workflow Graph Model, Validation, and Property Testing in `engine-core`

- Status: Accepted
- Date: 2026-12-17

## Context

Phase 2 introduces Flowloom's workflow execution engine. Before scheduling, persistence, or HTTP API endpoints are built on top of workflows, `backend/engine-core` needs a pure, framework-free domain model of a workflow graph, deterministic validation of structural invariants, and deterministic topological ordering. Per ADR 0001 and `docs/SPEC.md`, `engine-core` must remain completely free of Spring, database, and JSON library dependencies.

## Decision

1. **Immutable Java 21 domain model (`io.flowloom.engine.graph`):** Represent workflows using Java records (`NodeId`, `Position`, `Node`, `Edge`, `WorkflowGraph`) and an enum (`NodeType`: `MANUAL_TRIGGER`, `WEBHOOK_TRIGGER`, `IF`, `SET`, `HTTP_REQUEST`) with stable wire names (`manualTrigger`, `webhookTrigger`, `if`, `set`, `httpRequest`), trigger flags, input counts, and ordered output port lists. Constructors enforce only shape/null checks and defensive unmodifiable copies; all domain rules live in `GraphValidator`.
2. **Comprehensive, deterministic validation (`GraphValidator`):** `validate(WorkflowGraph)` returns all `GraphError` entries sorted deterministically by `(code, nodeId, message)` and never throws for malformed graphs. Size limits (`TOO_LARGE`: >500 nodes or >2000 edges) short-circuit immediately. Node checks cover `EMPTY_GRAPH`, `DUPLICATE_NODE_ID`, `INVALID_NODE_NAME` (blank or >100 Unicode code points via `codePointCount`), `DUPLICATE_NODE_NAME` (case-insensitive after trim), and `NO_TRIGGER`. Edge checks cover `EDGE_UNKNOWN_SOURCE`, `EDGE_UNKNOWN_TARGET`, `EDGE_UNKNOWN_OUTPUT`, `EDGE_INTO_TRIGGER`, `SELF_LOOP`, `DUPLICATE_EDGE`, and `TOO_MANY_INPUTS`. Broken edges are skipped before running cycle detection (Tarjan's strongly connected components, reporting each node on a cycle once with `CYCLE`) and BFS trigger reachability (`UNREACHABLE_NODE`).
3. **Phase 2 structural limits (relaxed in Phase 6):** Graphs must be acyclic (`CYCLE` rejected) and non-trigger nodes accept at most one incoming edge (`TOO_MANY_INPUTS` rejected) until Phase 6 adds explicit `Loop` and `Merge` control-flow nodes.
4. **Deterministic topological order (`TopologicalOrder.of`):** Uses Kahn's algorithm for valid graphs only (throwing `IllegalArgumentException` otherwise), breaking ties by node declaration order in `WorkflowGraph.nodes()`.
5. **Property testing with seeded JUnit instead of jqwik:** Use seeded `SplittableRandom` property tests (500 seeds per property, reporting the failing seed) directly on JUnit 6 rather than adding jqwik, because jqwik `1.10.2` targets JUnit Platform 1.x while Flowloom uses JUnit 6 (`org.junit:junit-bom:6.1.3`).
6. **Hexagonal boundary enforcement:** A unit test (`HexagonalArchitectureTest`) scans `engine-core/src/main/java` to verify zero imports from `org.springframework.*`, `java.sql.*`, `javax.sql.*`, or `com.fasterxml.*`.

## Consequences

- The execution engine, persistence layer, API, and editor share one immutable, validated graph model with zero framework coupling.
- Validation errors are deterministic and exhaustive, making API error responses and UI diagnostics predictable.
- Property-based tests run natively on JUnit 6 with zero extra dependencies and reproducible seeds.
