package io.flowloom.persistence.workspace;

import io.flowloom.security.identity.UserId;
import io.flowloom.security.workspace.Membership;
import io.flowloom.security.workspace.NewWorkspace;
import io.flowloom.security.workspace.Role;
import io.flowloom.security.workspace.SlugAlreadyTakenException;
import io.flowloom.security.workspace.UserNotFoundException;
import io.flowloom.security.workspace.Workspace;
import io.flowloom.security.workspace.WorkspaceId;
import io.flowloom.security.workspace.WorkspaceRepository;
import io.flowloom.security.workspace.WorkspaceSlug;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Objects;
import java.util.Optional;
import java.util.UUID;
import org.postgresql.util.PSQLException;
import org.postgresql.util.ServerErrorMessage;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.jdbc.core.simple.JdbcClient;

public final class JdbcWorkspaceRepository implements WorkspaceRepository {

  private static final String SLUG_UNIQUE_CONSTRAINT = "uq_workspaces_slug";
  private static final String MEMBER_USER_FK_CONSTRAINT = "fk_members_user";

  private static final String CREATE_WITH_OWNER_SQL =
      """
      WITH w AS (
        INSERT INTO workspaces (name, slug)
        VALUES (:name, :slug)
        RETURNING id, name, slug, created_at
      ),
      m AS (
        INSERT INTO members (workspace_id, user_id, role)
        SELECT id, :userId, 'owner' FROM w
      )
      SELECT id, name, slug, created_at FROM w
      """;

  private static final String FIND_MEMBERSHIPS_OF_SQL =
      """
      SELECT w.id, w.name, w.slug, w.created_at, m.role
      FROM members m
      JOIN workspaces w ON w.id = m.workspace_id
      WHERE m.user_id = :userId
      ORDER BY w.created_at, w.id
      """;

  private static final String FIND_MEMBERSHIP_SQL =
      """
      SELECT w.id, w.name, w.slug, w.created_at, m.role
      FROM members m
      JOIN workspaces w ON w.id = m.workspace_id
      WHERE m.workspace_id = :workspaceId AND m.user_id = :userId
      """;

  private final JdbcClient jdbcClient;

  public JdbcWorkspaceRepository(JdbcClient jdbcClient) {
    this.jdbcClient = Objects.requireNonNull(jdbcClient, "jdbcClient must not be null");
  }

  @Override
  public Membership createWithOwner(NewWorkspace newWorkspace, UserId owner) {
    Objects.requireNonNull(newWorkspace, "newWorkspace must not be null");
    Objects.requireNonNull(owner, "owner must not be null");

    try {
      Workspace workspace =
          jdbcClient
              .sql(CREATE_WITH_OWNER_SQL)
              .param("name", newWorkspace.name())
              .param("slug", newWorkspace.slug().value())
              .param("userId", owner.value())
              .query(JdbcWorkspaceRepository::mapWorkspace)
              .single();
      return new Membership(workspace, Role.OWNER);
    } catch (DataIntegrityViolationException ex) {
      String constraint = extractConstraintName(ex);
      if (SLUG_UNIQUE_CONSTRAINT.equals(constraint)) {
        throw new SlugAlreadyTakenException();
      }
      if (MEMBER_USER_FK_CONSTRAINT.equals(constraint)) {
        throw new UserNotFoundException();
      }
      throw ex;
    }
  }

  @Override
  public List<Membership> findMembershipsOf(UserId user) {
    Objects.requireNonNull(user, "user must not be null");
    return jdbcClient
        .sql(FIND_MEMBERSHIPS_OF_SQL)
        .param("userId", user.value())
        .query(JdbcWorkspaceRepository::mapMembership)
        .list();
  }

  @Override
  public Optional<Membership> findMembership(WorkspaceId id, UserId user) {
    Objects.requireNonNull(id, "id must not be null");
    Objects.requireNonNull(user, "user must not be null");
    return jdbcClient
        .sql(FIND_MEMBERSHIP_SQL)
        .param("workspaceId", id.value())
        .param("userId", user.value())
        .query(JdbcWorkspaceRepository::mapMembership)
        .optional();
  }

  private static Workspace mapWorkspace(ResultSet rs, int rowNum) throws SQLException {
    UUID id = rs.getObject("id", UUID.class);
    String name = rs.getString("name");
    String slug = rs.getString("slug");
    OffsetDateTime createdAt = rs.getObject("created_at", OffsetDateTime.class);
    return new Workspace(
        new WorkspaceId(id), name, WorkspaceSlug.parse(slug), createdAt.toInstant());
  }

  private static Membership mapMembership(ResultSet rs, int rowNum) throws SQLException {
    Workspace workspace = mapWorkspace(rs, rowNum);
    Role role = Role.fromDatabase(rs.getString("role"));
    return new Membership(workspace, role);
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
