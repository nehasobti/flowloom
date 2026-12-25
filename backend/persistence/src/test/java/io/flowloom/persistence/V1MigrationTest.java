package io.flowloom.persistence;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertThrows;

import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Statement;
import java.util.UUID;
import org.flywaydb.core.Flyway;
import org.flywaydb.core.api.output.MigrateResult;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.postgresql.util.PSQLException;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.postgresql.PostgreSQLContainer;

@Testcontainers
class V1MigrationTest {

  @Container
  static final PostgreSQLContainer postgres =
      new PostgreSQLContainer(PostgresTestImages.POSTGRES_IMAGE);

  private static Flyway flyway;

  @BeforeAll
  static void migrateOnce() {
    flyway =
        Flyway.configure()
            .dataSource(postgres.getJdbcUrl(), postgres.getUsername(), postgres.getPassword())
            .locations("classpath:db/migration")
            .load();

    MigrateResult firstRun = flyway.migrate();
    assertEquals(8, firstRun.migrationsExecuted);
    assertEquals("8", firstRun.targetSchemaVersion);
  }

  @BeforeEach
  void cleanTables() throws SQLException {
    try (Connection conn = openConnection();
        Statement stmt = conn.createStatement()) {
      stmt.execute(
          "TRUNCATE TABLE outbox_events, webhook_endpoints, jobs, node_executions, workflow_runs, workflow_versions, workflows, invitations, refresh_tokens, members, workspaces, users");
    }
  }

  @Test
  void migratingAgainAppliesNothing() {
    MigrateResult secondRun = flyway.migrate();
    assertEquals(0, secondRun.migrationsExecuted);
    assertEquals("8", flyway.info().current().getVersion().getVersion());
  }

  @Test
  void userInsertWithoutIdGeneratesUuidV7() throws SQLException {
    try (Connection conn = openConnection()) {
      UUID id = insertUser(conn, "alice@example.com", "Alice");
      assertNotNull(id);
      assertEquals(7, id.version());
    }
  }

  @Test
  void duplicateUserEmailIsRejected() throws SQLException {
    try (Connection conn = openConnection()) {
      insertUser(conn, "dup@example.com", "First");
      PSQLException ex =
          assertThrows(PSQLException.class, () -> insertUser(conn, "dup@example.com", "Second"));
      assertConstraintViolation(ex, "23505", "uq_users_email");
    }
  }

  @Test
  void uppercaseUserEmailIsRejected() throws SQLException {
    try (Connection conn = openConnection()) {
      PSQLException ex =
          assertThrows(PSQLException.class, () -> insertUser(conn, "Alice@example.com", "Alice"));
      assertConstraintViolation(ex, "23514", "ck_users_email_lowercase");
    }
  }

  @Test
  void duplicateWorkspaceSlugIsRejected() throws SQLException {
    try (Connection conn = openConnection()) {
      insertWorkspace(conn, "Team One", "team-1");
      PSQLException ex =
          assertThrows(PSQLException.class, () -> insertWorkspace(conn, "Team One Copy", "team-1"));
      assertConstraintViolation(ex, "23505", "uq_workspaces_slug");
    }
  }

  @ParameterizedTest
  @ValueSource(strings = {"Bad", "a--b", "-a", "a_b"})
  void invalidWorkspaceSlugIsRejected(String invalidSlug) throws SQLException {
    try (Connection conn = openConnection()) {
      PSQLException ex =
          assertThrows(
              PSQLException.class, () -> insertWorkspace(conn, "Invalid Team", invalidSlug));
      assertConstraintViolation(ex, "23514", "ck_workspaces_slug_format");
    }
  }

  @Test
  void validWorkspaceSlugIsAccepted() throws SQLException {
    try (Connection conn = openConnection()) {
      UUID id = insertWorkspace(conn, "Team 1", "team-1");
      assertNotNull(id);
      assertEquals(7, id.version());
    }
  }

  @Test
  void unknownMemberRoleIsRejected() throws SQLException {
    try (Connection conn = openConnection()) {
      UUID userId = insertUser(conn, "role@example.com", "Role User");
      UUID workspaceId = insertWorkspace(conn, "Role WS", "role-ws");
      PSQLException ex =
          assertThrows(
              PSQLException.class, () -> insertMember(conn, workspaceId, userId, "superadmin"));
      assertConstraintViolation(ex, "23514", "ck_members_role");
    }
  }

  @Test
  void memberForMissingUserIsRejected() throws SQLException {
    try (Connection conn = openConnection()) {
      UUID workspaceId = insertWorkspace(conn, "Missing User WS", "missing-user-ws");
      UUID missingUserId = UUID.randomUUID();
      PSQLException ex =
          assertThrows(
              PSQLException.class, () -> insertMember(conn, workspaceId, missingUserId, "editor"));
      assertConstraintViolation(ex, "23503", "fk_members_user");
    }
  }

  @Test
  void duplicateMemberInSameWorkspaceIsRejected() throws SQLException {
    try (Connection conn = openConnection()) {
      UUID userId = insertUser(conn, "twice@example.com", "Twice User");
      UUID workspaceId = insertWorkspace(conn, "Twice WS", "twice-ws");
      insertMember(conn, workspaceId, userId, "owner");
      PSQLException ex =
          assertThrows(PSQLException.class, () -> insertMember(conn, workspaceId, userId, "admin"));
      assertConstraintViolation(ex, "23505", "pk_members");
    }
  }

  @Test
  void deletingWorkspaceCascadesToMembers() throws SQLException {
    try (Connection conn = openConnection()) {
      UUID userId = insertUser(conn, "cascade@example.com", "Cascade User");
      UUID workspaceId = insertWorkspace(conn, "Cascade WS", "cascade-ws");
      insertMember(conn, workspaceId, userId, "owner");

      try (PreparedStatement deleteStmt =
          conn.prepareStatement("DELETE FROM workspaces WHERE id = ?")) {
        deleteStmt.setObject(1, workspaceId);
        assertEquals(1, deleteStmt.executeUpdate());
      }

      try (PreparedStatement countStmt =
          conn.prepareStatement("SELECT COUNT(*) FROM members WHERE workspace_id = ?")) {
        countStmt.setObject(1, workspaceId);
        try (ResultSet rs = countStmt.executeQuery()) {
          rs.next();
          assertEquals(0, rs.getInt(1));
        }
      }
    }
  }

  @Test
  void deletingUserWhoIsMemberIsRejected() throws SQLException {
    try (Connection conn = openConnection()) {
      UUID userId = insertUser(conn, "restrict@example.com", "Restrict User");
      UUID workspaceId = insertWorkspace(conn, "Restrict WS", "restrict-ws");
      insertMember(conn, workspaceId, userId, "viewer");

      try (PreparedStatement deleteStmt = conn.prepareStatement("DELETE FROM users WHERE id = ?")) {
        deleteStmt.setObject(1, userId);
        PSQLException ex = assertThrows(PSQLException.class, deleteStmt::executeUpdate);
        assertConstraintViolation(ex, "23001", "fk_members_user");
      }
    }
  }

  private static Connection openConnection() throws SQLException {
    return DriverManager.getConnection(
        postgres.getJdbcUrl(), postgres.getUsername(), postgres.getPassword());
  }

  private static UUID insertUser(Connection conn, String email, String displayName)
      throws SQLException {
    try (PreparedStatement stmt =
        conn.prepareStatement(
            "INSERT INTO users (email, display_name) VALUES (?, ?) RETURNING id")) {
      stmt.setString(1, email);
      stmt.setString(2, displayName);
      try (ResultSet rs = stmt.executeQuery()) {
        rs.next();
        return rs.getObject(1, UUID.class);
      }
    }
  }

  private static UUID insertWorkspace(Connection conn, String name, String slug)
      throws SQLException {
    try (PreparedStatement stmt =
        conn.prepareStatement("INSERT INTO workspaces (name, slug) VALUES (?, ?) RETURNING id")) {
      stmt.setString(1, name);
      stmt.setString(2, slug);
      try (ResultSet rs = stmt.executeQuery()) {
        rs.next();
        return rs.getObject(1, UUID.class);
      }
    }
  }

  private static void insertMember(Connection conn, UUID workspaceId, UUID userId, String role)
      throws SQLException {
    try (PreparedStatement stmt =
        conn.prepareStatement(
            "INSERT INTO members (workspace_id, user_id, role) VALUES (?, ?, ?)")) {
      stmt.setObject(1, workspaceId);
      stmt.setObject(2, userId);
      stmt.setString(3, role);
      stmt.executeUpdate();
    }
  }

  private static void assertConstraintViolation(
      PSQLException ex, String expectedSqlState, String expectedConstraint) {
    assertEquals(expectedSqlState, ex.getSQLState());
    assertNotNull(ex.getServerErrorMessage());
    assertEquals(expectedConstraint, ex.getServerErrorMessage().getConstraint());
  }
}
