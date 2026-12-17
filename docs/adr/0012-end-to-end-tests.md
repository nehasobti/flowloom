# ADR 0012: End-to-End Tests with Playwright in CI

- Status: Accepted
- Date: 2026-12-17

## Context

Unit tests in `backend/` (JUnit + Testcontainers) and `web/` (Vitest + Testing Library) verify each layer independently, but they do not exercise the full browser-to-Next.js-to-Spring-Boot-to-PostgreSQL path together (including HttpOnly cookies, CSP nonces, hydration, Server Actions, URL-fragment invitations, and keyboard navigation). Phase 1's definition of done requires proving that a user signs up, creates a workspace, invites a member, and the member accepts in a real browser against the real backend and database in CI.

## Decision

1. **Test runner and browser:** Use `@playwright/test` `1.66.0` (exact pin) targeting Chromium only (`Desktop Chrome`), with `workers: 1`, `fullyParallel: false`, `retries: 0` locally and `1` in CI, and `forbidOnly` enabled in CI. Keep Playwright specs in `web/e2e/` so Vitest (`src/**/*.test.ts(x)`) does not execute them.
2. **Phase 1 journey:** Maintain one end-to-end spec (`web/e2e/phase1.spec.ts`) covering sign-up, first workspace creation with slug suggestion, member invitation, invitation acceptance in a second fresh browser context, reuse rejection, keyboard logout via the user menu, owner session isolation, and zero browser page/console errors.
3. **CI execution against real services:** Add a dedicated `e2e` job in `.github/workflows/ci.yml` backed by a `postgres:18.7` service container and the real `app-api` Spring Boot jar started on port `8080`. Playwright starts the built Next.js server (`next start -p 3000`) with `FLOWLOOM_API_URL=http://localhost:8080`.
4. **Per-run secret and failure artifacts:** Generate a fresh random base64 `FLOWLOOM_JWT_SECRET` per CI run masked with `::add-mask::` and written to `$GITHUB_ENV` without ever echoing it or committing a secret. Retain Playwright traces, failure screenshots, and `backend.log`, uploading them with `actions/upload-artifact` only when the job fails (`retention-days: 7`).

## Consequences

- Every pull request and push to `main` proves the full Phase 1 stack end to end against a real browser, Next.js production server, Spring Boot API, and PostgreSQL 18.7.
- Running Chromium only with one worker keeps CI fast and deterministic while still catching real CSP, hydration, cookie, and integration regressions.
- Failure artifacts provide Playwright traces, screenshots, and backend logs for debugging without storing artifacts on passing runs.
