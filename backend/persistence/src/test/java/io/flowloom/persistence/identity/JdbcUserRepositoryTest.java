package io.flowloom.persistence.identity;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import io.flowloom.persistence.PostgresTestImages;
import io.flowloom.security.identity.EmailAddress;
import io.flowloom.security.identity.EmailAlreadyRegisteredException;
import io.flowloom.security.identity.NewUser;
import io.flowloom.security.identity.StoredCredentials;
import io.flowloom.security.identity.User;
import io.flowloom.security.identity.UserId;
import java.util.Optional;
import java.util.UUID;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.postgresql.util.PSQLException;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.postgresql.PostgreSQLContainer;

@Testcontainers
class JdbcUserRepositoryTest {

  @Container
  static final PostgreSQLContainer postgres =
      new PostgreSQLContainer(PostgresTestImages.POSTGRES_IMAGE);

  private static JdbcClient jdbcClient;
  private static JdbcUserRepository repository;

  @BeforeAll
  static void setUpDatabase() {
    DriverManagerDataSource dataSource =
        new DriverManagerDataSource(
            postgres.getJdbcUrl(), postgres.getUsername(), postgres.getPassword());

    Flyway.configure().dataSource(dataSource).locations("classpath:db/migration").load().migrate();

    jdbcClient = JdbcClient.create(dataSource);
    repository = new JdbcUserRepository(jdbcClient);
  }

  @BeforeEach
  void cleanTables() {
    jdbcClient
        .sql(
            "TRUNCATE TABLE outbox_events, webhook_endpoints, jobs, node_executions, workflow_runs, workflow_versions, workflows, invitations, refresh_tokens, members, workspaces, users")
        .update();
  }

  @Test
  void createPersistsUserWithGeneratedIdCreatedAtAndPasswordHash() {
    EmailAddress email = EmailAddress.parse("alice@example.com");
    String hash = "$argon2id$v=19$m=16384,t=2,p=1$salt$hash";

    User created = repository.create(new NewUser(email, hash, "Alice"));

    assertNotNull(created.id());
    assertEquals(7, created.id().value().version());
    assertEquals(email, created.email());
    assertEquals("Alice", created.displayName());
    assertNotNull(created.createdAt());

    String storedHash =
        jdbcClient
            .sql("SELECT password_hash FROM users WHERE id = :id")
            .param("id", created.id().value())
            .query(String.class)
            .single();
    assertEquals(hash, storedHash);

    Optional<User> found = repository.findByEmail(email);
    assertTrue(found.isPresent());
    assertEquals(created, found.get());
  }

  @Test
  void findByEmailReturnsEmptyWhenUnknown() {
    Optional<User> found = repository.findByEmail(EmailAddress.parse("nobody@example.com"));
    assertTrue(found.isEmpty());
  }

  @Test
  void createDuplicateEmailThrowsEmailAlreadyRegisteredException() {
    EmailAddress email = EmailAddress.parse("dup@example.com");
    repository.create(new NewUser(email, "$argon2id$hash1", "First"));

    assertThrows(
        EmailAlreadyRegisteredException.class,
        () -> repository.create(new NewUser(email, "$argon2id$hash2", "Second")));
  }

  @Test
  void nonEmailConstraintViolationIsNotReportedAsEmailAlreadyRegistered() {
    EmailAddress email = EmailAddress.parse("longname@example.com");
    String tooLongDisplayName = "x".repeat(201);

    DataIntegrityViolationException ex =
        assertThrows(
            DataIntegrityViolationException.class,
            () -> repository.create(new NewUser(email, "$argon2id$hash", tooLongDisplayName)));

    PSQLException psqlEx = (PSQLException) ex.getMostSpecificCause();
    assertNotNull(psqlEx.getServerErrorMessage());
    assertEquals("ck_users_display_name_length", psqlEx.getServerErrorMessage().getConstraint());
  }

  @Test
  void findByIdReturnsUserWhenFoundAndEmptyWhenNotFound() {
    User created =
        repository.create(
            new NewUser(EmailAddress.parse("byid@example.com"), "$argon2id$hash", "ById User"));

    assertEquals(Optional.of(created), repository.findById(created.id()));
    assertTrue(repository.findById(new UserId(UUID.randomUUID())).isEmpty());
  }

  @Test
  void findCredentialsByEmailReturnsStoredHashOrEmptyOrNullHash() {
    EmailAddress email = EmailAddress.parse("creds@example.com");
    String hash = "$argon2id$v=19$m=16384,t=2,p=1$salt$hash";
    User created = repository.create(new NewUser(email, hash, "Creds User"));

    Optional<StoredCredentials> found = repository.findCredentialsByEmail(email);
    assertTrue(found.isPresent());
    assertEquals(created, found.get().user());
    assertEquals(hash, found.get().passwordHash());

    assertTrue(
        repository.findCredentialsByEmail(EmailAddress.parse("missing@example.com")).isEmpty());

    jdbcClient
        .sql("INSERT INTO users (email, password_hash, display_name) VALUES (:email, NULL, :name)")
        .param("email", "oauth@example.com")
        .param("name", "OAuth User")
        .update();

    Optional<StoredCredentials> nullHashCreds =
        repository.findCredentialsByEmail(EmailAddress.parse("oauth@example.com"));
    assertTrue(nullHashCreds.isPresent());
    assertEquals("oauth@example.com", nullHashCreds.get().user().email().value());
    assertNull(nullHashCreds.get().passwordHash());
  }
}
