# ADR 0005: Stateless HS256 JWT Access Tokens

- Status: Accepted
- Date: 2026-12-15

## Context

Flowloom's HTTP API needs an authentication mechanism for signed-in users (`POST /api/v1/auth/login` and `GET /api/v1/me`) while keeping all other API endpoints protected by default. Authentication must be stateless so API instances can scale horizontally without shared session storage, fail closed on misconfiguration, and avoid leaking account existence or token-verification internals.

## Decision

1. **Stateless HS256 JWT access tokens:** Issue signed JWTs using HMAC-SHA256 (`HS256`) with a 15-minute lifetime (`flowloom.security.jwt.access-token-ttl: 15m`) and issuer `"flowloom"`. Tokens carry only the minimal standard claims: `iss`, `sub` (user UUID), `iat`, and `exp`.
2. **Mandatory environment-provided signing secret:** Read the base64-encoded signing key from `FLOWLOOM_JWT_SECRET` with no default value in `src/main`. `JwtProperties` validates at startup that the secret is present, valid base64, and decodes to at least 32 bytes, refusing to start otherwise.
3. **Spring Security OAuth2 Resource Server:** Validate bearer tokens via `spring-boot-starter-security` and `spring-boot-starter-security-oauth2-resource-server` (versions from the Spring Boot BOM), enforcing `HS256` only, issuer `"flowloom"`, and expiry using an injectable UTC `Clock`. Sessions are stateless, CSRF/form-login/HTTP-Basic are disabled, only `POST /api/v1/auth/signup`, `POST /api/v1/auth/login`, and `GET /actuator/health` are public, and all 401/403 responses use RFC 9457 `application/problem+json` without revealing why a token failed.
4. **Uniform login failure and timing mitigation:** Unknown email, null stored hash, and wrong password all return the same `401 application/problem+json` response (`title: "Invalid credentials"`). When a user is unknown or has a null password hash, `LoginService` still performs one Argon2id verification against a dummy hash generated at startup so failure latency is comparable to a wrong-password check.
5. **Deferred items:** Login attempt rate limiting, refresh tokens, logout/revocation, and OAuth/OIDC sign-in are intentionally out of scope for this task and will be addressed in later tasks.

## Consequences

- Every non-public API route is protected by default with zero server-side session state.
- Any unsigned (`alg: none`), tampered, wrong-issuer, wrong-key, or expired token is rejected uniformly with `401 application/problem+json`.
- Misconfigured deployments fail immediately at startup rather than silently using an insecure fallback key.
- Login brute-force protection must be added before exposing the service publicly.
