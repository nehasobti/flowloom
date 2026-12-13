# ADR 0004: Identity Layering, Data Access, and Password Hashing

- Status: Accepted
- Date: 2026-12-13

## Context

Sign-up introduces Flowloom's first domain use case, repository implementation, password hashing, and HTTP API endpoint. The module boundaries must keep identity domain logic independent of Spring Boot and database libraries, data access must support explicit PostgreSQL features (such as `RETURNING` and later `FOR UPDATE SKIP LOCKED`) without build-time code generation, and passwords must be hashed with a modern memory-hard algorithm.

## Decision

1. **Hexagonal layering across `security`, `persistence`, and `app-api`:**
   - `security` owns the identity domain types (`EmailAddress`, `UserId`, `User`, `NewUser`), ports (`UserRepository`, `PasswordHasher`), and use case (`SignUpService`). It has zero framework and library dependencies beyond the standard test libraries provided by the convention plugin.
   - `persistence` implements the database port (`JdbcUserRepository`) and owns the SQL migrations and PostgreSQL test fixtures (`PostgresTestImages`).
   - `app-api` implements the password-hashing adapter (`io.flowloom.api.security.Argon2PasswordHasher`), owns the HTTP layer (`AuthController`, `ApiExceptionHandler`, request/response DTOs), and provides explicit bean wiring (`IdentityConfiguration`) without component scanning `security` or `persistence`. Placing `Argon2PasswordHasher` in `app-api` rather than `security` keeps `security` completely free of Spring dependencies, because `spring-security-crypto` classes reference Spring Framework annotations (`org.springframework.lang.Contract`) that require `spring-core` on the compile classpath under `-Xlint:all -Werror`.
2. **Hand-written SQL via Spring `JdbcClient` (`spring-jdbc`):** Use explicit SQL through `JdbcClient` rather than jOOQ or Spring Data JDBC for now, keeping the build free of code-generation steps and giving direct control over PostgreSQL-specific SQL needed by the job queue and outbox.
3. **Argon2id password hashing:** Use `Argon2PasswordEncoder.defaultsForSpringSecurity_v5_8()` from `spring-security-crypto` (BOM-managed) backed by `org.bouncycastle:bcprov-jdk18on` (pinned in `libs.versions.toml`).
4. **Constraint-driven uniqueness conflict detection:** Detect duplicate email addresses by inspecting PostgreSQL's `uq_users_email` constraint violation on `INSERT ... RETURNING`, never by a racy select-then-insert check.
5. **Control-character rejection:** `EmailAddress` and trimmed display names reject any code point matching `Character.isISOControl` (including `U+0000`), while passwords remain unrestricted beyond code-point length.
6. **Single `application/problem+json` error format:** `spring.mvc.problemdetails.enabled=true` and `io.flowloom.api.error.ApiExceptionHandler` ensure every API error (including 4xx framework errors and 500 fallback responses) is returned as RFC 9457 `application/problem+json` without leaking internal exception details.

## Consequences

- `security` has zero third-party runtime or compile dependencies and its unit tests run instantaneously with plain JUnit.
- `persistence` tests exercise real SQL and constraints against PostgreSQL 18 via Testcontainers.
- `app-api` wires all adapters explicitly and maps domain exceptions cleanly to RFC 9457 `application/problem+json` responses without leaking passwords, hashes, or stack traces, while `-Xlint:all` and `-Werror` remain intact in every module.
