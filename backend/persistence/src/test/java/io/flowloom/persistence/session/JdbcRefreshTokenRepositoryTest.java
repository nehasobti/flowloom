package io.flowloom.persistence.session;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertInstanceOf;
import static org.junit.jupiter.api.Assertions.assertTrue;

import io.flowloom.persistence.PostgresTestImages;
import io.flowloom.persistence.identity.JdbcUserRepository;
import io.flowloom.security.identity.EmailAddress;
import io.flowloom.security.identity.NewUser;
import io.flowloom.security.identity.User;
import io.flowloom.security.session.NewRefreshToken;
import io.flowloom.security.session.RotationResult;
import io.flowloom.security.token.OpaqueToken;
import io.flowloom.security.token.TokenHash;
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
class JdbcRefreshTokenRepositoryTest {

  private static final Duration GRACE_10S = Duration.ofSeconds(10);

  @Container
  static final PostgreSQLContainer postgres =
      new PostgreSQLContainer(PostgresTestImages.POSTGRES_IMAGE);

  private static JdbcClient jdbcClient;
  private static JdbcUserRepository userRepository;
  private static JdbcRefreshTokenRepository refreshTokenRepository;
  private static final SecureRandom RANDOM = new SecureRandom();

  private User alice;

  @BeforeAll
  static void setUpDatabase() {
    DriverManagerDataSource dataSource =
        new DriverManagerDataSource(
            postgres.getJdbcUrl(), postgres.getUsername(), postgres.getPassword());

    Flyway.configure().dataSource(dataSource).locations("classpath:db/migration").load().migrate();

    jdbcClient = JdbcClient.create(dataSource);
    userRepository = new JdbcUserRepository(jdbcClient);
    refreshTokenRepository = new JdbcRefreshTokenRepository(jdbcClient);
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
  }

  @Test
  void storeThenConsumeReturnsConsumedAndReuseRespectsGraceWindow() {
    UUID familyId = UUID.randomUUID();
    TokenHash hash = TokenHash.sha256(OpaqueToken.generate(RANDOM));
    Instant t0 = Instant.now();

    refreshTokenRepository.store(
        new NewRefreshToken(alice.id(), familyId, hash, t0.plus(Duration.ofDays(30))));

    assertEquals(familyId, refreshTokenRepository.findFamilyByHash(hash).orElseThrow());

    RotationResult first = refreshTokenRepository.consumeForRotation(hash, t0, GRACE_10S);
    RotationResult.Consumed consumed = assertInstanceOf(RotationResult.Consumed.class, first);
    assertEquals(alice.id(), consumed.userId());
    assertEquals(familyId, consumed.familyId());

    RotationResult withinGrace =
        refreshTokenRepository.consumeForRotation(hash, t0.plusSeconds(5), GRACE_10S);
    RotationResult.ReusedWithinGrace reused =
        assertInstanceOf(RotationResult.ReusedWithinGrace.class, withinGrace);
    assertEquals(alice.id(), reused.userId());
    assertEquals(familyId, reused.familyId());

    RotationResult afterGrace =
        refreshTokenRepository.consumeForRotation(hash, t0.plusSeconds(11), GRACE_10S);
    RotationResult.AlreadyUsed alreadyUsed =
        assertInstanceOf(RotationResult.AlreadyUsed.class, afterGrace);
    assertEquals(familyId, alreadyUsed.familyId());

    RotationResult withZeroGrace =
        refreshTokenRepository.consumeForRotation(hash, t0, Duration.ZERO);
    assertInstanceOf(RotationResult.AlreadyUsed.class, withZeroGrace);
  }

  @Test
  void expiredTokenReturnsInvalid() {
    UUID familyId = UUID.randomUUID();
    TokenHash hash = TokenHash.sha256(OpaqueToken.generate(RANDOM));
    Instant now = Instant.now();
    Instant expiresAt = now.plus(Duration.ofMinutes(10));

    refreshTokenRepository.store(new NewRefreshToken(alice.id(), familyId, hash, expiresAt));

    RotationResult result =
        refreshTokenRepository.consumeForRotation(hash, expiresAt.plusSeconds(1), GRACE_10S);
    assertInstanceOf(RotationResult.Invalid.class, result);
  }

  @Test
  void revokeFamilyRevokesOnlyThatFamilyAndRevokedTokenReturnsInvalid() {
    UUID familyA = UUID.randomUUID();
    UUID familyB = UUID.randomUUID();
    TokenHash hashA1 = TokenHash.sha256(OpaqueToken.generate(RANDOM));
    TokenHash hashA2 = TokenHash.sha256(OpaqueToken.generate(RANDOM));
    TokenHash hashB1 = TokenHash.sha256(OpaqueToken.generate(RANDOM));
    Instant now = Instant.now();
    Instant expiresAt = now.plus(Duration.ofDays(30));

    refreshTokenRepository.store(new NewRefreshToken(alice.id(), familyA, hashA1, expiresAt));
    refreshTokenRepository.store(new NewRefreshToken(alice.id(), familyA, hashA2, expiresAt));
    refreshTokenRepository.store(new NewRefreshToken(alice.id(), familyB, hashB1, expiresAt));

    refreshTokenRepository.revokeFamily(familyA, now);

    assertInstanceOf(
        RotationResult.Invalid.class,
        refreshTokenRepository.consumeForRotation(hashA1, now, GRACE_10S));
    assertInstanceOf(
        RotationResult.Invalid.class,
        refreshTokenRepository.consumeForRotation(hashA2, now, GRACE_10S));
    assertInstanceOf(
        RotationResult.Consumed.class,
        refreshTokenRepository.consumeForRotation(hashB1, now, GRACE_10S));
  }

  @Test
  void deletingUserCascadesToRefreshTokens() {
    UUID familyId = UUID.randomUUID();
    TokenHash hash = TokenHash.sha256(OpaqueToken.generate(RANDOM));
    Instant now = Instant.now();

    refreshTokenRepository.store(
        new NewRefreshToken(alice.id(), familyId, hash, now.plus(Duration.ofDays(30))));

    jdbcClient.sql("DELETE FROM users WHERE id = :id").param("id", alice.id().value()).update();

    assertTrue(refreshTokenRepository.findFamilyByHash(hash).isEmpty());
  }

  @Test
  void concurrentConsumeAllowsOneConsumedAndRemainingReusedWithinGrace() throws Exception {
    UUID familyId = UUID.randomUUID();
    TokenHash hash = TokenHash.sha256(OpaqueToken.generate(RANDOM));
    Instant now = Instant.now();
    refreshTokenRepository.store(
        new NewRefreshToken(alice.id(), familyId, hash, now.plus(Duration.ofDays(30))));

    int threads = 8;
    CountDownLatch ready = new CountDownLatch(threads);
    CountDownLatch start = new CountDownLatch(1);
    List<Future<RotationResult>> futures = new ArrayList<>();

    try (ExecutorService executor = Executors.newFixedThreadPool(threads)) {
      for (int i = 0; i < threads; i++) {
        futures.add(
            executor.submit(() -> {
              ready.countDown();
              start.await();
              return refreshTokenRepository.consumeForRotation(hash, now, GRACE_10S);
            }));
      }
      ready.await();
      start.countDown();

      int consumedCount = 0;
      int reusedWithinGraceCount = 0;
      for (Future<RotationResult> future : futures) {
        RotationResult result = future.get();
        if (result instanceof RotationResult.Consumed) {
          consumedCount++;
        } else if (result instanceof RotationResult.ReusedWithinGrace) {
          reusedWithinGraceCount++;
        }
      }

      assertEquals(1, consumedCount);
      assertEquals(threads - 1, reusedWithinGraceCount);
    }
  }
}
