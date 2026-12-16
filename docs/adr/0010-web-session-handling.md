# ADR 0010: Web Session Handling and Server-Side Token Storage

- Status: Accepted
- Date: 2026-12-16

## Context

Flowloom's backend API issues short-lived stateless JWT access tokens (15 minutes) and rotating opaque refresh tokens (30 days). Storing either token in `localStorage` or browser-readable cookies would expose user sessions to any XSS bug and require the browser to call backend auth endpoints directly. The Next.js web application needs sign-up, login, logout, and authenticated server-side rendering while keeping all tokens inaccessible to browser JavaScript.

## Decision

1. **Backend-for-frontend (BFF) server boundary:** Browser code never calls the backend API directly and never sees an access or refresh token. Server-side code in `web/src/lib/server/` calls the backend at `FLOWLOOM_API_URL` (a server-only environment variable, never `NEXT_PUBLIC_`, configured in `web/.env.example` and validated at request time). An automated test enforces that `"use client"` modules never import from `web/src/lib/server/`.
2. **HttpOnly session cookies:** Store the access token in `fl_at` and the refresh token in `fl_rt`. Both cookies are defined in one module (`web/src/lib/server/session-cookies.ts`) with `HttpOnly`, `Secure`, `SameSite=Lax`, `Path=/`, and `Expires` equal to the respective token's expiry (`expiresAt` / `refreshTokenExpiresAt`).
3. **Server Actions for mutations and CSRF protection:** Sign-up, login, and logout are implemented as Next.js Server Actions (`web/src/app/auth/actions.ts`). No API route accepts tokens from the browser. CSRF is mitigated by `SameSite=Lax` cookies combined with Next.js's built-in `Origin` vs `Host` verification on Server Actions.
4. **Proactive refresh in `proxy.ts`:** Before rendering a page, `web/src/proxy.ts` inspects `fl_at` and `fl_rt`. The JWT payload is base64url-decoded only to read its `exp` claim (never trusted for authorization). If `fl_rt` is present and `fl_at` is missing or within 60 seconds of expiry, `proxy.ts` calls `POST /api/v1/auth/refresh` (with a 5-second `AbortSignal.timeout`), writes both rotated cookies to the outgoing response, and updates the forwarded request `cookie` header so the current render immediately sees the new access token. **Only an explicit rejection ends a session; outages never do:** cookies are cleared only when `/refresh` returns HTTP `400` or `401`. When `/refresh` fails due to a network error, timeout, or `5xx`, both cookies stay untouched and `proxy.ts` marks the session degraded (`hasSession: true, degraded: true`) without redirecting to `/login`, allowing the page to show an unavailable message with a Retry link so backend restarts never log users out.
5. **Concurrent tabs:** If two browser tabs trigger a refresh with the same `fl_rt` at the same time, the backend's 10-second refresh-token reuse grace window (ADR 0006) allows both requests to succeed without revoking the token family.
6. **Route protection and safe redirects:** Protected routes (including `/`) redirect unauthenticated `GET` requests to `/login?next=<path>`, while `/login` and `/signup` redirect authenticated `GET` requests to `/`. `/design-system` remains public. The `next` parameter is sanitized by a single tested function (`sanitizeRedirectTarget`) that accepts only single-slash relative paths without backslashes, control characters, or schemes. If `GET /api/v1/me` returns `401` during render of `/`, the page redirects to `/auth/clear-session` (a cookie-clearing Route Handler that accepts no tokens) to clear both cookies and redirect to `/login` without a redirect loop.
7. **Sign-up and logout flows:** Successful sign-up immediately logs the user in with the same credentials, sets both cookies, and redirects. Logout calls `POST /api/v1/auth/logout` with `fl_rt` (ignoring network failures), clears both cookies, and redirects to `/login`.

## Consequences

- Browser JavaScript can never read, exfiltrate, or tamper with access or refresh tokens.
- Server Components always receive a fresh access token on the first render after expiry without an extra client round-trip.
- Pages remain dynamically rendered, matching the per-request CSP nonce design in ADR 0009.
- Adding future authenticated pages only requires calling `web/src/lib/server/backend.ts` with the `fl_at` cookie; `proxy.ts` protects new non-public routes automatically.
