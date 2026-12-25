# ADR 0016: Outbound HTTP, Webhook Triggers, and Transactional Outbox

## Status

Accepted

## Context

Completing Phase 2 requires workflows to interact with external systems in both directions — triggering runs from incoming HTTP webhooks and making outbound HTTP requests — while emitting durable lifecycle events for future live-run streaming and integrations. This must preserve the hexagonal architecture (`engine-core`, `node-sdk`, and `nodes-core` stay free of Spring, JDBC, JSON, and HTTP client libraries) and defend against SSRF, secret leakage, and lost events on worker crashes.

## Decision

1. **Pure-Java HTTP and JSON ports with an Apache HttpClient 5 adapter**
   - `node-sdk` defines `HttpTransport`, `HttpRequestData`, `HttpResponseData`, `HttpTransportException`, and `JsonCodec` on `NodeContext`.
   - `nodes-core` implements `HttpRequestNode` and `WebhookTriggerNode` strictly against those ports.
   - `app-worker` provides `ApacheHttpTransport` using `org.apache.httpcomponents.client5:httpclient5` (version 5.6.5, managed by the Spring Boot 4.2.0 BOM) and `JacksonJsonCodec`.

2. **Defense-in-depth SSRF protection**
   - `SsrfGuard` restricts requests to `http` and `https`, rejects embedded `userinfo` (`user:pass@host`), validates IP-literal hosts directly, and enforces a custom `DnsResolver` on Apache's connection manager so every resolved IP address is checked before connecting.
   - Blocked ranges include loopback, any-local (`0.0.0.0`, `::`), link-local (`169.254.0.0/16` including cloud metadata `169.254.169.254`, `fe80::/10`), RFC 1918 private networks (`10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`), CGNAT (`100.64.0.0/10`), unique-local IPv6 (`fc00::/7`), multicast, broadcast, `192.0.0.0/24`, `198.18.0.0/15`, and IPv4-mapped/compatible IPv6 encodings of all of these.
   - Redirects are disabled inside Apache HttpClient and followed manually up to 5 hops, validating every redirect target (scheme, userinfo, IP/DNS) before the next hop.
   - Connect timeout is fixed at 5 seconds; per-request read timeout is bounded to 1..30000 ms (default 10000 ms); request and response bodies are capped at 1 MiB.
   - `flowloom.worker.http.allowed-cidrs` defaults to empty; configuring non-empty CIDRs logs a startup `WARN` and is intended only for local integration tests or explicit private-network allowlists.
   - Worker logs record only the target host and HTTP status — never full URLs, query strings, headers, or bodies.

3. **At-least-once HTTP execution**
   - Because workers recover crashed leases, an `httpRequest` node interrupted mid-flight by a worker crash is retried by another worker after lease expiry (at-least-once execution).
   - Outbound idempotency keys and deduplication headers are deferred to a later phase.

4. **Webhook endpoints and capability tokens**
   - `webhook_endpoints` stores at most one active endpoint per `(workflow_id, node_id)` identified by the SHA-256 hash (`TokenHash`) of a 32-byte `OpaqueToken`.
   - The raw capability token is returned once on creation. Re-creating for the same `(workflow_id, node_id)` rotates the token by atomically replacing the stored hash.
   - `POST /api/v1/hooks/{token}` is public (`permitAll`), enforces a 256 KiB JSON object body limit, and captures only the `content-type` and `user-agent` headers (never `Authorization`, `Cookie`, or arbitrary headers).
   - Webhooks currently execute the workflow's `draft_graph` (validated at invocation time). Switching webhooks to published workflow versions is deferred to Phase 4 (implemented in [ADR 0037](0037-publish.md)); per-endpoint rate limiting is deferred to Phase 6.

5. **Transactional outbox**
   - `outbox_events` records `run.queued`, `run.started`, `node.started`, `node.succeeded`, `node.failed`, `run.succeeded`, and `run.failed` in the same PostgreSQL transaction as the state transition that produces each event.
   - Outbox payloads carry only metadata (run/workflow/workspace IDs, node ID, attempt, status, error code, timestamp) — never node inputs, outputs, or webhook bodies.
   - A background outbox publisher/relay (for live UI streaming and external consumers) is deferred to Phase 5.

## Consequences

- `engine-core`, `node-sdk`, and `nodes-core` remain pure Java with zero framework or network dependencies, verified by `HexagonalArchitectureTest`.
- Outbound HTTP requests are protected against SSRF across IPv4, IPv6, IPv4-mapped IPv6, DNS resolution, and multi-hop redirects.
- Webhook tokens can be rotated cleanly without leaving stale tokens active, and sensitive caller headers are never persisted.
- Every run and node lifecycle transition is durably recorded in `outbox_events` without dual-write races, ready for Phase 5 event publishing.
- Side-effecting HTTP calls may execute more than once if a worker crashes after sending a request and before recording completion.
