package io.flowloom.persistence.identity;

import io.flowloom.security.identity.EmailAddress;
import io.flowloom.security.identity.EmailAlreadyRegisteredException;
import io.flowloom.security.identity.NewUser;
import io.flowloom.security.identity.StoredCredentials;
import io.flowloom.security.identity.User;
import io.flowloom.security.identity.UserId;
import io.flowloom.security.identity.UserRepository;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.OffsetDateTime;
import java.util.Objects;
import java.util.Optional;
import java.util.UUID;
import org.postgresql.util.PSQLException;
import org.postgresql.util.ServerErrorMessage;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.jdbc.core.simple.JdbcClient;

public final class JdbcUserRepository implements UserRepository {

  private static final String EMAIL_UNIQUE_CONSTRAINT = "uq_users_email";

  private static final String INSERT_USER_SQL =
      """
      INSERT INTO users (email, password_hash, display_name)
      VALUES (:email, :passwordHash, :displayName)
      RETURNING id, email, display_name, created_at
      """;

  private static final String FIND_BY_ID_SQL =
      """
      SELECT id, email, display_name, created_at
      FROM users
      WHERE id = :id
      """;

  private static final String FIND_BY_EMAIL_SQL =
      """
      SELECT id, email, display_name, created_at
      FROM users
      WHERE email = :email
      """;

  private static final String FIND_CREDENTIALS_BY_EMAIL_SQL =
      """
      SELECT id, email, password_hash, display_name, created_at
      FROM users
      WHERE email = :email
      """;

  private final JdbcClient jdbcClient;

  public JdbcUserRepository(JdbcClient jdbcClient) {
    this.jdbcClient = Objects.requireNonNull(jdbcClient, "jdbcClient must not be null");
  }

  @Override
  public User create(NewUser newUser) {
    Objects.requireNonNull(newUser, "newUser must not be null");
    try {
      return jdbcClient
          .sql(INSERT_USER_SQL)
          .param("email", newUser.email().value())
          .param("passwordHash", newUser.passwordHash())
          .param("displayName", newUser.displayName())
          .query(JdbcUserRepository::mapUser)
          .single();
    } catch (DataIntegrityViolationException ex) {
      if (isEmailUniqueConstraintViolation(ex)) {
        throw new EmailAlreadyRegisteredException();
      }
      throw ex;
    }
  }

  @Override
  public Optional<User> findById(UserId id) {
    Objects.requireNonNull(id, "id must not be null");
    return jdbcClient
        .sql(FIND_BY_ID_SQL)
        .param("id", id.value())
        .query(JdbcUserRepository::mapUser)
        .optional();
  }

  @Override
  public Optional<User> findByEmail(EmailAddress email) {
    Objects.requireNonNull(email, "email must not be null");
    return jdbcClient
        .sql(FIND_BY_EMAIL_SQL)
        .param("email", email.value())
        .query(JdbcUserRepository::mapUser)
        .optional();
  }

  @Override
  public Optional<StoredCredentials> findCredentialsByEmail(EmailAddress email) {
    Objects.requireNonNull(email, "email must not be null");
    return jdbcClient
        .sql(FIND_CREDENTIALS_BY_EMAIL_SQL)
        .param("email", email.value())
        .query(JdbcUserRepository::mapStoredCredentials)
        .optional();
  }

  private static User mapUser(ResultSet rs, int rowNum) throws SQLException {
    UUID id = rs.getObject("id", UUID.class);
    String email = rs.getString("email");
    String displayName = rs.getString("display_name");
    OffsetDateTime createdAt = rs.getObject("created_at", OffsetDateTime.class);
    return new User(new UserId(id), EmailAddress.parse(email), displayName, createdAt.toInstant());
  }

  private static StoredCredentials mapStoredCredentials(ResultSet rs, int rowNum)
      throws SQLException {
    User user = mapUser(rs, rowNum);
    String passwordHash = rs.getString("password_hash");
    return new StoredCredentials(user, passwordHash);
  }

  private static boolean isEmailUniqueConstraintViolation(Throwable throwable) {
    Throwable current = throwable;
    while (current != null) {
      if (current instanceof PSQLException psqlEx) {
        ServerErrorMessage errorMessage = psqlEx.getServerErrorMessage();
        if (errorMessage != null && EMAIL_UNIQUE_CONSTRAINT.equals(errorMessage.getConstraint())) {
          return true;
        }
      }
      current = current.getCause();
    }
    return false;
  }
}
