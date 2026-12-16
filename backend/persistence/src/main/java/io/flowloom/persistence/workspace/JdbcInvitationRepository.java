package io.flowloom.persistence.workspace;

import io.flowloom.security.identity.EmailAddress;
import io.flowloom.security.identity.UserId;
import io.flowloom.security.token.TokenHash;
import io.flowloom.security.workspace.AcceptResult;
import io.flowloom.security.workspace.InvitationRepository;
import io.flowloom.security.workspace.Membership;
import io.flowloom.security.workspace.NewInvitation;
import io.flowloom.security.workspace.Role;
import io.flowloom.security.workspace.Workspace;
import io.flowloom.security.workspace.WorkspaceId;
import io.flowloom.security.workspace.WorkspaceSlug;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.Objects;
import java.util.Optional;
import java.util.UUID;
import org.postgresql.util.PSQLException;
import org.postgresql.util.ServerErrorMessage;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.jdbc.core.simple.JdbcClient;

public final class JdbcInvitationRepository implements InvitationRepository {

  private static final String MEMBERS_PK_CONSTRAINT = "pk_members";

  private static final String INSERT_SQL =
      """
      INSERT INTO invitations (workspace_id, email, role, token_hash, invited_by, expires_at)
      VALUES (:workspaceId, :email, :role, :tokenHash, :invitedBy, :expiresAt)
      RETURNING id
      """;

  private static final String ACCEPT_SQL =
      """
      WITH i AS (
        UPDATE invitations
        SET accepted_at = :now, accepted_by = :userId
        WHERE token_hash = :hash
          AND email = :email
          AND accepted_at IS NULL
          AND expires_at > :now
        RETURNING workspace_id, role
      ),
      m AS (
        INSERT INTO members (workspace_id, user_id, role)
        SELECT workspace_id, :userId, role FROM i
      )
      SELECT w.id, w.name, w.slug, w.created_at, i.role
      FROM i
      JOIN workspaces w ON w.id = i.workspace_id
      """;

  private static final String INSPECT_BY_HASH_SQL =
      """
      SELECT email, accepted_at, expires_at
      FROM invitations
      WHERE token_hash = :hash
      """;

  private static final String IS_MEMBER_SQL =
      """
      SELECT EXISTS (
        SELECT 1
        FROM members m
        JOIN users u ON u.id = m.user_id
        WHERE m.workspace_id = :workspaceId AND u.email = :email
      )
      """;

  private final JdbcClient jdbcClient;

  public JdbcInvitationRepository(JdbcClient jdbcClient) {
    this.jdbcClient = Objects.requireNonNull(jdbcClient, "jdbcClient must not be null");
  }

  @Override
  public UUID store(NewInvitation newInvitation) {
    Objects.requireNonNull(newInvitation, "newInvitation must not be null");
    return jdbcClient
        .sql(INSERT_SQL)
        .param("workspaceId", newInvitation.workspaceId().value())
        .param("email", newInvitation.email().value())
        .param("role", newInvitation.role().databaseValue())
        .param("tokenHash", newInvitation.tokenHash().bytes())
        .param("invitedBy", newInvitation.invitedBy().value())
        .param("expiresAt", OffsetDateTime.ofInstant(newInvitation.expiresAt(), ZoneOffset.UTC))
        .query((rs, rowNum) -> rs.getObject("id", UUID.class))
        .single();
  }

  @Override
  public AcceptResult accept(TokenHash hash, UserId user, EmailAddress userEmail, Instant now) {
    Objects.requireNonNull(hash, "hash must not be null");
    Objects.requireNonNull(user, "user must not be null");
    Objects.requireNonNull(userEmail, "userEmail must not be null");
    Objects.requireNonNull(now, "now must not be null");

    byte[] hashBytes = hash.bytes();
    OffsetDateTime nowUtc = OffsetDateTime.ofInstant(now, ZoneOffset.UTC);

    try {
      Optional<Membership> accepted =
          jdbcClient
              .sql(ACCEPT_SQL)
              .param("now", nowUtc)
              .param("userId", user.value())
              .param("hash", hashBytes)
              .param("email", userEmail.value())
              .query(JdbcInvitationRepository::mapMembership)
              .optional();
      if (accepted.isPresent()) {
        return new AcceptResult.Accepted(accepted.get());
      }
    } catch (DataIntegrityViolationException ex) {
      if (MEMBERS_PK_CONSTRAINT.equals(extractConstraintName(ex))) {
        return new AcceptResult.AlreadyMember();
      }
      throw ex;
    }

    return jdbcClient
        .sql(INSPECT_BY_HASH_SQL)
        .param("hash", hashBytes)
        .query((rs, rowNum) -> {
          String email = rs.getString("email");
          OffsetDateTime acceptedAt = rs.getObject("accepted_at", OffsetDateTime.class);
          OffsetDateTime expiresAt = rs.getObject("expires_at", OffsetDateTime.class);
          if (acceptedAt == null
              && expiresAt.toInstant().isAfter(now)
              && !email.equals(userEmail.value())) {
            return (AcceptResult) new AcceptResult.EmailMismatch();
          }
          return (AcceptResult) new AcceptResult.Invalid();
        })
        .optional()
        .orElseGet(AcceptResult.Invalid::new);
  }

  @Override
  public boolean isMember(WorkspaceId workspaceId, EmailAddress email) {
    Objects.requireNonNull(workspaceId, "workspaceId must not be null");
    Objects.requireNonNull(email, "email must not be null");
    Boolean exists =
        jdbcClient
            .sql(IS_MEMBER_SQL)
            .param("workspaceId", workspaceId.value())
            .param("email", email.value())
            .query(Boolean.class)
            .single();
    return Boolean.TRUE.equals(exists);
  }

  private static Membership mapMembership(ResultSet rs, int rowNum) throws SQLException {
    UUID id = rs.getObject("id", UUID.class);
    String name = rs.getString("name");
    String slug = rs.getString("slug");
    OffsetDateTime createdAt = rs.getObject("created_at", OffsetDateTime.class);
    Role role = Role.fromDatabase(rs.getString("role"));
    return new Membership(
        new Workspace(new WorkspaceId(id), name, WorkspaceSlug.parse(slug), createdAt.toInstant()),
        role);
  }

  private static String extractConstraintName(Throwable throwable) {
    Throwable current = throwable;
    while (current != null) {
      if (current instanceof PSQLException psqlEx) {
        ServerErrorMessage errorMessage = psqlEx.getServerErrorMessage();
        if (errorMessage != null) {
          return errorMessage.getConstraint();
        }
      }
      current = current.getCause();
    }
    return null;
  }
}
