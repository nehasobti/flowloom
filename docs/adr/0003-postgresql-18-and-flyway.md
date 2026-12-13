# ADR 0003: PostgreSQL 18, Flyway Migrations, and UUIDv7 Keys

- Status: Accepted
- Date: 2026-12-13

## Context

Flowloom uses PostgreSQL as its single source of truth for multi-tenant workspaces, users, workflows, runs, and the job queue. PostgreSQL 18 is the mature production line (18.7 as of December 2026), whereas PostgreSQL 19 is a brand-new major release. Schema changes must be versioned, repeatable, and tested directly against PostgreSQL rather than an in-memory substitute.

## Decision

1. **PostgreSQL 18 (`postgres:18.7`):** Pin the exact minor release tag `postgres:18.7` rather than adopting PostgreSQL 19 immediately. Mount persistent data at `/var/lib/postgresql` per the PostgreSQL 18 official image layout.
2. **Flyway migrations owned by `persistence`, applied by `app-api`:** Versioned SQL migrations live in `backend/persistence/src/main/resources/db/migration/` and are applied automatically on startup by `app-api` via `spring-boot-starter-flyway`. Flyway, the PostgreSQL JDBC driver, and Testcontainers inherit their versions from the Spring Boot BOM.
3. **Database-generated UUIDv7 primary keys:** Primary keys use `uuid NOT NULL DEFAULT uuidv7()` using PostgreSQL 18's built-in `uuidv7()` function for time-ordered, index-friendly identifiers without application-side generator drift.
4. **Database-enforced invariants:** Lower-case email normalization (`email = lower(email)`), slug format, role membership, and referential integrity (`ON DELETE CASCADE` on workspaces, `ON DELETE RESTRICT` on users) are enforced by explicitly named database constraints.
5. **JVM default time zone set to UTC at startup:** Every Flowloom JVM process sets its default time zone to `UTC` in code before initializing Spring or opening database connections. On some hosts (for example Windows in IST), the JVM defaults to legacy IANA aliases such as `Asia/Calcutta`, which PostgreSQL 18 on Debian Trixie rejects (`FATAL: invalid value for parameter "TimeZone"`). Setting UTC in code guarantees consistent timestamps and prevents host-dependent connection failures.

## Consequences

- Every environment (local Docker Compose, Testcontainers tests, and production) runs the exact same PostgreSQL 18.7 engine and SQL migrations.
- Keeping the pinned image tag in sync across `deploy/compose.yaml` and Testcontainers tests is required when upgrading PostgreSQL minor versions.
- Invalid data (mixed-case emails, malformed slugs, unknown roles, or deleting a user who still belongs to a workspace) is rejected even if a bug bypasses application validation.
