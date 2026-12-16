# ADR 0007: Workspaces, Roles, and Tenant-Scoped Queries

- Status: Accepted
- Date: 2026-12-15

## Context

Flowloom is multi-tenant: every workflow, credential, and run belongs to a workspace, and users access workspaces according to their membership role (`owner`, `admin`, `editor`, `viewer`). Creating a workspace must atomically make the creator its `owner`, and every read must prevent cross-tenant disclosure.

## Decision

1. **Domain placement in `security` (`io.flowloom.security.workspace`):** Keep workspace domain types (`WorkspaceId`, `WorkspaceSlug`, `Workspace`, `Role`, `Permission`, `WorkspacePolicy`, `Membership`), port (`WorkspaceRepository`), and use case (`WorkspaceService`) in the zero-dependency `security` module rather than adding a new Gradle module.
2. **Existing V1 schema, no new migration:** Use the `workspaces` and `members` tables introduced in `V1__users_workspaces_members.sql`.
3. **Atomic creation via a single data-modifying CTE:** `JdbcWorkspaceRepository.createWithOwner` inserts the workspace and its `owner` membership row in one PostgreSQL `WITH ... INSERT ... RETURNING` statement so creation is atomic without needing a transaction manager. Constraint violations on `uq_workspaces_slug` map to `SlugAlreadyTakenException` (`409`) and `fk_members_user` map to `UserNotFoundException` (`401`).
4. **Membership-scoped reads and uniform 404:** Every workspace read joins `members` filtered by the authenticated caller's `user_id`. A workspace that does not exist, a workspace the caller is not a member of, and a non-UUID path parameter all return `404 application/problem+json` (`title: "Workspace not found"`).
5. **Centralized authorization policy (`WorkspacePolicy`):** Role permissions are decided in `WorkspacePolicy.allows(Role, Permission)` using exhaustive `switch` expressions with no `default` branch so every new permission must be decided explicitly for every role.
6. **Deferred items:**
   - PostgreSQL Row-Level Security (RLS) as a second tenant-isolation guard is deferred to a later phase.
   - Per-user workspace creation quotas are deferred alongside API rate limiting.

## Consequences

- Workspace creation never leaves an orphaned workspace without an owner membership, even if the user row was deleted concurrently.
- Non-members cannot probe workspace existence by UUID.
- Adding new permissions in future tasks produces a compile-time error until every role's allowance is explicitly defined in `WorkspacePolicy`.
