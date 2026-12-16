# ADR 0008: Workspace Invitations and Shared Opaque Tokens

- Status: Accepted
- Date: 2026-12-16

## Context

Workspace owners and admins need to invite collaborators into a workspace with a specific role (`admin`, `editor`, or `viewer`). Invitations must be one-time, bound to the invited email address, safe against concurrent acceptance, and stored without keeping raw tokens in PostgreSQL. Because refresh tokens and invitation tokens share identical random generation and SHA-256 hashing mechanics, the token primitives should live in one shared package inside `security`.

## Decision

1. **Shared opaque token primitives (`io.flowloom.security.token`):** Extract `OpaqueToken` (32 bytes from `SecureRandom`, unpadded 43-character base64url, redacted `toString()`) and `TokenHash` (32-byte SHA-256 with defensive copies) into `io.flowloom.security.token` and share them between refresh tokens (`io.flowloom.security.session`) and invitations (`io.flowloom.security.workspace`).
2. **Database schema (`V3__invitations.sql`):** Store invitations in `invitations` with `token_hash` (unique 32-byte `bytea`), lower-case `email`, invitable `role` (`admin`, `editor`, `viewer`), `expires_at` (7 days, configured via `flowloom.security.invitation-ttl: 7d` and validated as positive at startup), and `accepted_at` / `accepted_by`. Deleting a workspace cascades to its invitations; deleting a user sets `invited_by` / `accepted_by` to `NULL`.
3. **Role and permission rules:** Extend `Permission` with `MEMBER_INVITE` in `WorkspacePolicy`: `OWNER` and `ADMIN` are allowed; `EDITOR` and `VIEWER` are denied (`403`). Inviting the `owner` role is never permitted (`400`). Non-members receive `404` to avoid disclosing workspace existence.
4. **Atomic one-time acceptance:** `JdbcInvitationRepository.accept` runs a single data-modifying CTE that updates `invitations.accepted_at` / `accepted_by` (matching `token_hash`, `email`, `accepted_at IS NULL`, and `expires_at > now`) and inserts the `members` row. A `pk_members` violation rolls back the entire statement and returns `AlreadyMember` (`409`), leaving the invitation unused. Multiple pending invitations for the same email may coexist; accepting any one succeeds and `pk_members` prevents duplicate membership.
5. **Temporary token return without email delivery:** Because SMTP delivery is not built yet, `POST /api/v1/workspaces/{id}/invitations` returns the raw invitation token once in the `201` response so the inviter can share it manually. Once SMTP delivery is introduced in a later phase, the token will be emailed to the invitee and removed from the HTTP response.
6. **Deferred items:** Listing and cancelling invitations, email delivery, rate limits and caps on pending invitations, and audit log entries are deferred to later tasks.

## Consequences

- Raw invitation tokens are never stored in PostgreSQL and never exposed by `toString()`.
- Concurrent acceptance requests for the same invitation are serialized atomically in PostgreSQL so at most one succeeds.
- Only the signed-in user whose email matches the invitation can accept it; a wrong-email attempt returns `403` without consuming the invitation.
