package io.flowloom.api.error;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;

import io.flowloom.persistence.PostgresTestImages;
import io.flowloom.security.identity.EmailAddress;
import io.flowloom.security.identity.NewUser;
import io.flowloom.security.identity.StoredCredentials;
import io.flowloom.security.identity.User;
import io.flowloom.security.identity.UserId;
import io.flowloom.security.identity.UserRepository;
import java.util.Optional;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.boot.testcontainers.service.connection.ServiceConnection;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.context.annotation.Primary;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.client.RestTestClient;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.postgresql.PostgreSQLContainer;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@Import(UnexpectedExceptionHandlingTest.FailingRepositoryConfig.class)
@Testcontainers
class UnexpectedExceptionHandlingTest {

  @Container @ServiceConnection
  static final PostgreSQLContainer postgres =
      new PostgreSQLContainer(PostgresTestImages.POSTGRES_IMAGE);

  @LocalServerPort private int port;

  private RestTestClient client;

  @BeforeEach
  void setUp() {
    client = RestTestClient.bindToServer().baseUrl("http://localhost:" + port).build();
  }

  @Test
  void unexpectedRepositoryFailureReturns500ProblemJsonWithoutInternalDetails() {
    String requestJson =
        """
        {
          "email": "alice@example.com",
          "password": "valid-password-1234",
          "displayName": "Alice"
        }
        """;

    client
        .post()
        .uri("/api/v1/auth/signup")
        .contentType(MediaType.APPLICATION_JSON)
        .body(requestJson)
        .exchange()
        .expectStatus()
        .isEqualTo(HttpStatus.INTERNAL_SERVER_ERROR)
        .expectHeader()
        .contentTypeCompatibleWith(MediaType.APPLICATION_PROBLEM_JSON)
        .expectBody()
        .jsonPath("$.status")
        .isEqualTo(500)
        .jsonPath("$.title")
        .isEqualTo("Internal error")
        .jsonPath("$.detail")
        .doesNotExist();

    client
        .post()
        .uri("/api/v1/auth/signup")
        .contentType(MediaType.APPLICATION_JSON)
        .body(requestJson)
        .exchange()
        .expectStatus()
        .isEqualTo(HttpStatus.INTERNAL_SERVER_ERROR)
        .expectHeader()
        .contentTypeCompatibleWith(MediaType.APPLICATION_PROBLEM_JSON)
        .expectBody(String.class)
        .value(body -> {
          assertNotNull(body);
          assertFalse(body.contains("boom-internal-detail"));
          assertFalse(body.contains("Exception"));
        });
  }

  @TestConfiguration
  static class FailingRepositoryConfig {

    @Bean
    @Primary
    UserRepository failingUserRepository() {
      return new UserRepository() {
        @Override
        public User create(NewUser newUser) {
          throw new IllegalStateException("boom-internal-detail");
        }

        @Override
        public Optional<User> findById(UserId id) {
          return Optional.empty();
        }

        @Override
        public Optional<User> findByEmail(EmailAddress email) {
          return Optional.empty();
        }

        @Override
        public Optional<StoredCredentials> findCredentialsByEmail(EmailAddress email) {
          return Optional.empty();
        }
      };
    }
  }
}
