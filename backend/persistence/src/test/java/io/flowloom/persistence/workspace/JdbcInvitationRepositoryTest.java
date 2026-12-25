package io.flowloom.persistence.workspace;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertInstanceOf;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import io.flowloom.persistence.PostgresTestImages;
import io.flowloom.persistence.identity.JdbcUserRepository;
import io.flowloom.security.identity.EmailAddress;
import io.flowloom.security.identity.NewUser;
import io.flowloom.security.identity.User;
import io.flowloom.security.token.OpaqueToken;
import io.flowloom.security.token.TokenHash;
import io.flowloom.security.workspace.AcceptResult;
import io.flowloom.security.workspace.NewInvitation;
import io.flowloom.security.workspace.NewWorkspace;
import io.flowloom.security.workspace.Role;
import io.flowloom.security.workspace.Workspace;
import io.flowloom.security.workspace.WorkspaceSlug;
import java.security.SecureRandom;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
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
class JdbcInvitationRepositoryTest {

  private static final SecureRandom RANDOM = new SecureRandom();

  @Container
  static final PostgreSQLContainer postgres =
      new PostgreSQLContainer(PostgresTestImages.POSTGRES_IMAGE);

  private static JdbcClient jdbcClient;
  private static JdbcUserRepository userRepository;
  private static JdbcWorkspaceRepository workspaceRepository;
  private static JdbcInvitationRepository invitationRepository;

  private User owner;
  private User invitee;
  private User other;
  private Workspace workspace;

  @BeforeAll
  static void setUpDatabase() {
    DriverManagerDataSource dataSource =
        new DriverManagerDataSource(
            postgres.getJdbcUrl(), postgres.getUsername(), postgres.getPassword());

    Flyway.configure().dataSource(dataSource).locations("classpath:db/migration").load().migrate();

    jdbcClient = JdbcClient.create(dataSource);
    userRepository = new JdbcUserRepository(jdbcClient);
    workspaceRepository = new JdbcWorkspaceRepository(jdbcClient);
    invitationRepository = new JdbcInvitationRepository(jdbcClient);
  }

  @BeforeEach
  void setUp() {
    jdbcClient
        .sql(
            "TRUNCATE TABLE outbox_events, webhook_endpoints, jobs, node_executions, workflow_runs, workflow_versions, workflows, invitations, refresh_tokens, members, workspaces, users")
        .update();
    owner =
        userRepository.create(
            new NewUser(EmailAddress.parse("owner@example.com"), "$argon2id$hash", "Owner"));
    invitee =
        userRepository.create(
            new NewUser(EmailAddress.parse("invitee@example.com"), "$argon2id$hash", "Invitee"));
    other =
        userRepository.create(
            new NewUser(EmailAddress.parse("other@example.com"), "$argon2id$hash", "Other"));
    workspace =
        workspaceRepository
            .createWithOwner(new NewWorkspace("Acme", WorkspaceSlug.parse("acme")), owner.id())
            .workspace();
  }

  @Test
  void storeThenAcceptReturnsAcceptedAndSecondAcceptReturnsInvalid() {
    TokenHash hash = TokenHash.sha256(OpaqueToken.generate(RANDOM));
    Instant now = Instant.now();

    UUID id =
        invitationRepository.store(
            new NewInvitation(
                workspace.id(),
                invitee.email(),
                Role.EDITOR,
                hash,
                owner.id(),
                now.plus(Duration.ofDays(7))));
    assertNotNull(id);
    assertEquals(7, id.version());
    assertFalse(invitationRepository.isMember(workspace.id(), invitee.email()));

    AcceptResult first = invitationRepository.accept(hash, invitee.id(), invitee.email(), now);
    AcceptResult.Accepted accepted = assertInstanceOf(AcceptResult.Accepted.class, first);
    assertEquals(workspace.id(), accepted.membership().workspace().id());
    assertEquals(Role.EDITOR, accepted.membership().role());
    assertTrue(invitationRepository.isMember(workspace.id(), invitee.email()));

    AcceptResult second =
        invitationRepository.accept(hash, invitee.id(), invitee.email(), now.plusSeconds(1));
    assertInstanceOf(AcceptResult.Invalid.class, second);
  }

  @Test
  void expiredInvitationReturnsInvalid() {
    TokenHash hash = TokenHash.sha256(OpaqueToken.generate(RANDOM));
    Instant now = Instant.now();
    Instant expiresAt = now.plus(Duration.ofMinutes(10));

    invitationRepository.store(
        new NewInvitation(
            workspace.id(), invitee.email(), Role.VIEWER, hash, owner.id(), expiresAt));

    AcceptResult result =
        invitationRepository.accept(hash, invitee.id(), invitee.email(), expiresAt.plusSeconds(1));
    assertInstanceOf(AcceptResult.Invalid.class, result);
  }

  @Test
  void differentEmailReturnsEmailMismatchAndLeavesInvitationUnused() {
    TokenHash hash = TokenHash.sha256(OpaqueToken.generate(RANDOM));
    Instant now = Instant.now();

    invitationRepository.store(
        new NewInvitation(
            workspace.id(),
            invitee.email(),
            Role.ADMIN,
            hash,
            owner.id(),
            now.plus(Duration.ofDays(7))));

    AcceptResult mismatch = invitationRepository.accept(hash, other.id(), other.email(), now);
    assertInstanceOf(AcceptResult.EmailMismatch.class, mismatch);
    assertFalse(invitationRepository.isMember(workspace.id(), other.email()));

    AcceptResult accepted = invitationRepository.accept(hash, invitee.id(), invitee.email(), now);
    assertInstanceOf(AcceptResult.Accepted.class, accepted);
  }

  @Test
  void alreadyMemberReturnsAlreadyMemberAndLeavesInvitationUnused() {
    TokenHash hash1 = TokenHash.sha256(OpaqueToken.generate(RANDOM));
    TokenHash hash2 = TokenHash.sha256(OpaqueToken.generate(RANDOM));
    Instant now = Instant.now();
    Instant expiresAt = now.plus(Duration.ofDays(7));

    invitationRepository.store(
        new NewInvitation(
            workspace.id(), invitee.email(), Role.EDITOR, hash1, owner.id(), expiresAt));
    UUID secondId =
        invitationRepository.store(
            new NewInvitation(
                workspace.id(), invitee.email(), Role.ADMIN, hash2, owner.id(), expiresAt));

    assertInstanceOf(
        AcceptResult.Accepted.class,
        invitationRepository.accept(hash1, invitee.id(), invitee.email(), now));

    AcceptResult already = invitationRepository.accept(hash2, invitee.id(), invitee.email(), now);
    assertInstanceOf(AcceptResult.AlreadyMember.class, already);

    Integer acceptedCount =
        jdbcClient
            .sql("SELECT COUNT(*) FROM invitations WHERE id = :id AND accepted_at IS NOT NULL")
            .param("id", secondId)
            .query(Integer.class)
            .single();
    assertEquals(0, acceptedCount);
  }

  @Test
  void deletingWorkspaceCascadesToInvitations() {
    TokenHash hash = TokenHash.sha256(OpaqueToken.generate(RANDOM));
    Instant now = Instant.now();

    invitationRepository.store(
        new NewInvitation(
            workspace.id(),
            invitee.email(),
            Role.EDITOR,
            hash,
            owner.id(),
            now.plus(Duration.ofDays(7))));

    jdbcClient
        .sql("DELETE FROM workspaces WHERE id = :id")
        .param("id", workspace.id().value())
        .update();

    Integer count =
        jdbcClient.sql("SELECT COUNT(*) FROM invitations").query(Integer.class).single();
    assertEquals(0, count);
  }

  @Test
  void concurrentAcceptAllowsExactlyOneWinnerAndOneMemberRow() throws Exception {
    TokenHash hash = TokenHash.sha256(OpaqueToken.generate(RANDOM));
    Instant now = Instant.now();

    invitationRepository.store(
        new NewInvitation(
            workspace.id(),
            invitee.email(),
            Role.EDITOR,
            hash,
            owner.id(),
            now.plus(Duration.ofDays(7))));

    int threads = 8;
    CountDownLatch ready = new CountDownLatch(threads);
    CountDownLatch start = new CountDownLatch(1);
    List<Future<AcceptResult>> futures = new ArrayList<>();

    try (ExecutorService executor = Executors.newFixedThreadPool(threads)) {
      for (int i = 0; i < threads; i++) {
        futures.add(
            executor.submit(() -> {
              ready.countDown();
              start.await();
              return invitationRepository.accept(hash, invitee.id(), invitee.email(), now);
            }));
      }
      ready.await();
      start.countDown();

      int acceptedCount = 0;
      for (Future<AcceptResult> future : futures) {
        if (future.get() instanceof AcceptResult.Accepted) {
          acceptedCount++;
        }
      }
      assertEquals(1, acceptedCount);
    }

    Integer memberRows =
        jdbcClient
            .sql("SELECT COUNT(*) FROM members WHERE workspace_id = :wsId AND user_id = :userId")
            .param("wsId", workspace.id().value())
            .param("userId", invitee.id().value())
            .query(Integer.class)
            .single();
    assertEquals(1, memberRows);
  }
}
