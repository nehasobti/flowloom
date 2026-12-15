# ADR 0006: Opaque Refresh Tokens with Rotation, Reuse Detection, and Logout

- Status: Accepted
- Date: 2026-12-15

## Context

Access tokens expire after 15 minutes (ADR 0005). Users need long-lived sessions without re-entering credentials every 15 minutes, and they need a way to sign out. Storing opaque refresh tokens in PostgreSQL enables rotation, stolen-token reuse detection, and immediate session revocation without introducing server-side session state for normal API requests.

## Decision

1. **Opaque refresh tokens hashed with SHA-256:** Generate 32 random bytes from `SecureRandom`, encode as unpadded base64url (43 characters) for the client, and store only the 32-byte SHA-256 hash (`token_hash bytea`) in `refresh_tokens` (`V2__refresh_tokens.sql`). Use plain JDK classes (`SecureRandom`, `Base64`, `MessageDigest`) with no extra library.
2. **30-day lifetime:** Configured via `flowloom.security.refresh-token-ttl: 30d` and validated as positive at startup.
3. **Atomic rotation, reuse grace window, and family-wide reuse detection:** Each login creates a new `family_id`. `POST /api/v1/auth/refresh` atomically marks the presented token `used_at = now` via a single conditional `UPDATE ... RETURNING` and issues a fresh access token and refresh token in the same family. To handle concurrent multi-tab refreshes and client retries after a lost response without logging the user out, a token that was used within the configured grace window (`flowloom.security.refresh-token-reuse-grace: 10s`, validated as `>= 0` and `< refresh-token-ttl`) and is not revoked or expired may be refreshed again, issuing a new pair in the same family without revoking the family. Presenting a used token after the grace window (or immediately when grace is `0s`) revokes every token in its `family_id` and fails.
4. **Uniform error and logout responses:** All refresh failures (unknown, expired, used, revoked, malformed) return `400 application/problem+json` with title `"Invalid refresh token"` (OAuth 2.0 token endpoint convention, RFC 6749 section 5.2). `POST /api/v1/auth/logout` revokes the token's family and returns `204 No Content` even when the token is unknown or malformed.
5. **Accepted trade-offs and deferred work:**
   - Already-issued stateless access tokens remain valid until their natural expiry (at most 15 minutes) after logout or family revocation.
   - A stolen refresh token replayed within the 10-second grace window of the legitimate client's refresh is not detected as reuse.
   - Cleanup of expired and revoked rows from `refresh_tokens` is deferred to a later scheduled retention job.
   - Cookie transport, Google sign-in, and login/refresh rate limiting remain out of scope for this task.

## Consequences

- Raw refresh tokens are never persisted in PostgreSQL and never logged.
- Concurrent refreshes using the same token are serialized atomically in PostgreSQL so at most one caller succeeds.
- Replay of a previously rotated token immediately invalidates the entire login family without affecting other concurrent logins of the same user.
