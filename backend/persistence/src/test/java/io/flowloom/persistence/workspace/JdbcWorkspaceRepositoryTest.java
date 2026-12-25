package io.flowloom.persistence.workspace;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import io.flowloom.persistence.PostgresTestImages;
import io.flowloom.persistence.identity.JdbcUserRepository;
import io.flowloom.security.identity.EmailAddress;
import io.flowloom.security.identity.NewUser;
import io.flowloom.security.identity.User;
import io.flowloom.security.identity.UserId;
import io.flowloom.security.workspace.Membership;
import io.flowloom.security.workspace.NewWorkspace;
import io.flowloom.security.workspace.Role;
import io.flowloom.security.workspace.SlugAlreadyTakenException;
import io.flowloom.security.workspace.UserNotFoundException;
import io.flowloom.security.workspace.WorkspaceSlug;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.postgresql.PostgreSQLContainer;

@Testcontainers
class JdbcWorkspaceRepositoryTest {

  @Container
  static final PostgreSQLContainer postgres =
      new PostgreSQLContainer(PostgresTestImages.POSTGRES_IMAGE);

  private static JdbcClient jdbcClient;
  private static JdbcUserRepository userRepository;
  private static JdbcWorkspaceRepository workspaceRepository;

  private User alice;
  private User bob;

  @BeforeAll
  static void setUpDatabase() {
    DriverManagerDataSource dataSource =
        new DriverManagerDataSource(
            postgres.getJdbcUrl(), postgres.getUsername(), postgres.getPassword());

    Flyway.configure().dataSource(dataSource).locations("classpath:db/migration").load().migrate();

    jdbcClient = JdbcClient.create(dataSource);
    userRepository = new JdbcUserRepository(jdbcClient);
    workspaceRepository = new JdbcWorkspaceRepository(jdbcClient);
  }

  @BeforeEach
  void setUp() {
    jdbcClient
        .sql(
            "TRUNCATE TABLE outbox_events, webhook_endpoints, jobs, node_executions, workflow_runs, workflow_versions, workflows, invitations, refresh_tokens, members, workspaces, users")
        .update();
    alice =
        userRepository.create(
            new NewUser(EmailAddress.parse("alice@example.com"), "$argon2id$hash", "Alice"));
    bob =
        userRepository.create(
            new NewUser(EmailAddress.parse("bob@example.com"), "$argon2id$hash", "Bob"));
  }

  @Test
  void createWithOwnerInsertsWorkspaceAndOwnerMemberRow() {
    Membership created =
        workspaceRepository.createWithOwner(
            new NewWorkspace("Acme Ops", WorkspaceSlug.parse("acme-ops")), alice.id());

    assertNotNull(created.workspace().id());
    assertEquals(7, created.workspace().id().value().version());
    assertEquals("Acme Ops", created.workspace().name());
    assertEquals("acme-ops", created.workspace().slug().value());
    assertEquals(Role.OWNER, created.role());
    assertNotNull(created.workspace().createdAt());

    String roleInDb =
        jdbcClient
            .sql("SELECT role FROM members WHERE workspace_id = :wsId AND user_id = :userId")
            .param("wsId", created.workspace().id().value())
            .param("userId", alice.id().value())
            .query(String.class)
            .single();
    assertEquals("owner", roleInDb);
  }

  @Test
  void duplicateSlugThrowsSlugAlreadyTakenAndLeavesNoExtraRows() {
    workspaceRepository.createWithOwner(
        new NewWorkspace("First", WorkspaceSlug.parse("shared-slug")), alice.id());

    assertThrows(
        SlugAlreadyTakenException.class,
        () ->
            workspaceRepository.createWithOwner(
                new NewWorkspace("Second", WorkspaceSlug.parse("shared-slug")), bob.id()));

    assertEquals(
        1, jdbcClient.sql("SELECT COUNT(*) FROM workspaces").query(Integer.class).single());
    assertEquals(1, jdbcClient.sql("SELECT COUNT(*) FROM members").query(Integer.class).single());
  }

  @Test
  void createForMissingUserThrowsUserNotFoundAndLeavesNoWorkspaceRow() {
    UserId missingUser = new UserId(UUID.randomUUID());

    assertThrows(
        UserNotFoundException.class,
        () ->
            workspaceRepository.createWithOwner(
                new NewWorkspace("Orphan WS", WorkspaceSlug.parse("orphan-ws")), missingUser));

    assertEquals(
        0, jdbcClient.sql("SELECT COUNT(*) FROM workspaces").query(Integer.class).single());
    assertEquals(0, jdbcClient.sql("SELECT COUNT(*) FROM members").query(Integer.class).single());
  }

  @Test
  void findMembershipsOfReturnsOnlyThatUsersWorkspacesInCreationOrder() {
    Membership first =
        workspaceRepository.createWithOwner(
            new NewWorkspace("First WS", WorkspaceSlug.parse("first-ws")), alice.id());
    workspaceRepository.createWithOwner(
        new NewWorkspace("Bob WS", WorkspaceSlug.parse("bob-ws")), bob.id());
    Membership second =
        workspaceRepository.createWithOwner(
            new NewWorkspace("Second WS", WorkspaceSlug.parse("second-ws")), alice.id());

    List<Membership> aliceMemberships = workspaceRepository.findMembershipsOf(alice.id());
    assertEquals(List.of(first, second), aliceMemberships);
  }

  @Test
  void workspaceNamedWithTwoHundredEmojiIsStoredAndReadBackUnchanged() {
    String emojiName = "\uD83D\uDE00".repeat(200);

    Membership created =
        workspaceRepository.createWithOwner(
            new NewWorkspace(emojiName, WorkspaceSlug.parse("emoji-200")), alice.id());

    assertEquals(emojiName, created.workspace().name());
    Optional<Membership> loaded =
        workspaceRepository.findMembership(created.workspace().id(), alice.id());
    assertTrue(loaded.isPresent());
    assertEquals(emojiName, loaded.get().workspace().name());
  }

  @Test
  void findMembershipForAnotherUsersWorkspaceIsEmpty() {
    Membership aliceWs =
        workspaceRepository.createWithOwner(
            new NewWorkspace("Alice Private", WorkspaceSlug.parse("alice-private")), alice.id());

    assertEquals(
        Optional.of(aliceWs),
        workspaceRepository.findMembership(aliceWs.workspace().id(), alice.id()));
    assertTrue(workspaceRepository.findMembership(aliceWs.workspace().id(), bob.id()).isEmpty());
  }
}
