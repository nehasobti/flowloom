# ADR 0024: Shown-Once Webhook Address and Webhook Test Runs

## Status

Accepted

## Context

Phase 3's definition of done requires building a `Webhook -> Set -> If -> HTTP` workflow entirely in the UI, running it from the UI, and seeing every step's result. The backend already hashes webhook tokens with SHA-256 on creation and exposes `POST/GET/DELETE /api/v1/workspaces/{ws}/workflows/{wf}/webhooks` plus the public `POST /api/v1/hooks/{token}` endpoint, but the web UI had no way to create/rotate a webhook address or test-run a webhook-triggered workflow from the Run button.

## Decision

1. **Shown-once webhook URL**
   - Because the backend stores only the SHA-256 hash of each webhook token, the full URL is returned only by `POST .../webhooks` (create or rotate) and is held strictly in transient React component state until the step settings panel closes. It is never logged, never included in error messages, and never persisted to `localStorage`, `sessionStorage`, or the browser URL.
   - Reopening the panel loads `GET .../webhooks`, showing when the address was created (`"Web address created <relative date>. It is hidden for safety."`) with a confirmed `"Get a new address"` rotation flow.
   - Before creating or rotating an address, the panel flushes draft autosave so the Webhook node exists in the saved draft.

2. **Public base URL configuration (`FLOWLOOM_PUBLIC_API_URL`)**
   - `web/src/lib/server/config.ts` adds an optional server-only `FLOWLOOM_PUBLIC_API_URL` environment variable for composing the external webhook URL shown to users, falling back to `FLOWLOOM_API_URL` when unset. This allows internal Docker/Kubernetes service URLs (`FLOWLOOM_API_URL`) to differ from the externally reachable webhook origin.

3. **Test runs for Webhook-triggered workflows**
   - `RunService.startManualRun` now accepts workflows that have a `WEBHOOK_TRIGGER` when no `MANUAL_TRIGGER` is present, delegating to `runRepository.startWebhookRun` with the test payload wrapped in the exact public webhook shape `{"body": payload, "query": {}, "headers": {}}`.
   - In the UI, the Run button is enabled for either trigger type; for Webhook workflows the popover switches its title to `"Test request body"` with a hint that downstream steps read fields under `body.<field>`.

## Consequences

- Users can create, copy, and rotate webhook addresses and test-run webhook workflows end-to-end from the editor with the exact same payload shape as live HTTP calls.
- Public webhook token storage and authentication remain unchanged.
