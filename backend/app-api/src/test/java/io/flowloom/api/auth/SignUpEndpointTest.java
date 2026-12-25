package io.flowloom.api.auth;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import io.flowloom.persistence.PostgresTestImages;
import io.flowloom.security.identity.AccessTokenIssuer;
import io.flowloom.security.identity.EmailAddress;
import io.flowloom.security.identity.User;
import io.flowloom.security.identity.UserId;
import java.time.Instant;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.boot.testcontainers.service.connection.ServiceConnection;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.web.servlet.client.RestTestClient;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.postgresql.PostgreSQLContainer;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@Testcontainers
class SignUpEndpointTest {

  @Container @ServiceConnection
  static final PostgreSQLContainer postgres =
      new PostgreSQLContainer(PostgresTestImages.POSTGRES_IMAGE);

  @LocalServerPort private int port;

  @Autowired private JdbcTemplate jdbcTemplate;
  @Autowired private AccessTokenIssuer accessTokenIssuer;

  private RestTestClient client;

  @BeforeEach
  void setUp() {
    jdbcTemplate.execute(
        "TRUNCATE TABLE outbox_events, webhook_endpoints, jobs, node_executions, workflow_runs, workflow_versions, workflows, invitations, refresh_tokens, members, workspaces, users");
    client = RestTestClient.bindToServer().baseUrl("http://localhost:" + port).build();
  }

  @Test
  void happyPathCreatesUserWithArgon2idHashAndOmitsPasswordFromResponse() {
    String rawPassword = "correct-horse-battery";
    String requestJson =
        """
        {
          "email": "  Alice@Example.COM ",
          "password": "%s",
          "displayName": "  Alice  "
        }
        """
            .formatted(rawPassword);

    client
        .post()
        .uri("/api/v1/auth/signup")
        .contentType(MediaType.APPLICATION_JSON)
        .body(requestJson)
        .exchange()
        .expectStatus()
        .isCreated()
        .expectBody()
        .jsonPath("$.id")
        .value(id -> assertNotNull(UUID.fromString(id.toString())))
        .jsonPath("$.email")
        .isEqualTo("alice@example.com")
        .jsonPath("$.displayName")
        .isEqualTo("Alice")
        .jsonPath("$.createdAt")
        .value(createdAt -> {
          String text = createdAt.toString();
          assertTrue(text.endsWith("Z"));
          assertNotNull(Instant.parse(text));
        })
        .jsonPath("$.password")
        .doesNotExist()
        .jsonPath("$.passwordHash")
        .doesNotExist();

    String storedHash =
        jdbcTemplate.queryForObject(
            "SELECT password_hash FROM users WHERE email = ?", String.class, "alice@example.com");
    assertNotNull(storedHash);
    assertTrue(storedHash.startsWith("$argon2id$"));
    assertNotEquals(rawPassword, storedHash);
  }

  @Test
  void allThreeInvalidFieldsReturn400ProblemJsonWithThreeErrors() {
    String requestJson =
        """
        {
          "email": "bad-email",
          "password": "short",
          "displayName": "   "
        }
        """;

    client
        .post()
        .uri("/api/v1/auth/signup")
        .contentType(MediaType.APPLICATION_JSON)
        .body(requestJson)
        .exchange()
        .expectStatus()
        .isBadRequest()
        .expectHeader()
        .contentTypeCompatibleWith(MediaType.APPLICATION_PROBLEM_JSON)
        .expectBody()
        .jsonPath("$.errors.length()")
        .isEqualTo(3)
        .jsonPath("$.errors[0].field")
        .isEqualTo("email")
        .jsonPath("$.errors[0].code")
        .isEqualTo("invalid_email")
        .jsonPath("$.errors[1].field")
        .isEqualTo("password")
        .jsonPath("$.errors[1].code")
        .isEqualTo("invalid_password")
        .jsonPath("$.errors[2].field")
        .isEqualTo("displayName")
        .jsonPath("$.errors[2].code")
        .isEqualTo("invalid_display_name");
  }

  @Test
  void duplicateEmailInDifferentCaseReturns409ProblemJsonAndKeepsSingleRow() {
    String first =
        """
        {
          "email": "alice@example.com",
          "password": "valid-password-1234",
          "displayName": "Alice"
        }
        """;
    String second =
        """
        {
          "email": "ALICE@EXAMPLE.COM",
          "password": "another-password-5678",
          "displayName": "Alice Two"
        }
        """;

    client
        .post()
        .uri("/api/v1/auth/signup")
        .contentType(MediaType.APPLICATION_JSON)
        .body(first)
        .exchange()
        .expectStatus()
        .isCreated();

    client
        .post()
        .uri("/api/v1/auth/signup")
        .contentType(MediaType.APPLICATION_JSON)
        .body(second)
        .exchange()
        .expectStatus()
        .isEqualTo(HttpStatus.CONFLICT)
        .expectHeader()
        .contentTypeCompatibleWith(MediaType.APPLICATION_PROBLEM_JSON)
        .expectBody()
        .jsonPath("$.status")
        .isEqualTo(409);

    Integer count = jdbcTemplate.queryForObject("SELECT COUNT(*) FROM users", Integer.class);
    assertEquals(1, count);
  }

  @Test
  void malformedJsonReturns400ProblemJson() {
    client
        .post()
        .uri("/api/v1/auth/signup")
        .contentType(MediaType.APPLICATION_JSON)
        .body("{ not valid json")
        .exchange()
        .expectStatus()
        .isBadRequest()
        .expectHeader()
        .contentTypeCompatibleWith(MediaType.APPLICATION_PROBLEM_JSON)
        .expectBody(String.class)
        .value(body -> {
          assertNotNull(body);
          assertFalse(body.contains("Exception"));
        });
  }

  @Test
  void unknownExtraJsonFieldIsIgnoredAndSignUpSucceeds() {
    String requestJson =
        """
        {
          "email": "extra@example.com",
          "password": "valid-password-1234",
          "displayName": "Extra User",
          "unexpectedField": "ignored"
        }
        """;

    client
        .post()
        .uri("/api/v1/auth/signup")
        .contentType(MediaType.APPLICATION_JSON)
        .body(requestJson)
        .exchange()
        .expectStatus()
        .isCreated()
        .expectBody()
        .jsonPath("$.email")
        .isEqualTo("extra@example.com");
  }

  @Test
  void displayNameWithNullByteReturns400ProblemJsonAndCreatesNoRow() {
    String requestJson =
        """
        {
          "email": "valid@example.com",
          "password": "valid-password-1234",
          "displayName": "a\\u0000b"
        }
        """;

    client
        .post()
        .uri("/api/v1/auth/signup")
        .contentType(MediaType.APPLICATION_JSON)
        .body(requestJson)
        .exchange()
        .expectStatus()
        .isBadRequest()
        .expectHeader()
        .contentTypeCompatibleWith(MediaType.APPLICATION_PROBLEM_JSON)
        .expectBody()
        .jsonPath("$.errors.length()")
        .isEqualTo(1)
        .jsonPath("$.errors[0].field")
        .isEqualTo("displayName")
        .jsonPath("$.errors[0].code")
        .isEqualTo("invalid_display_name");

    Integer count = jdbcTemplate.queryForObject("SELECT COUNT(*) FROM users", Integer.class);
    assertEquals(0, count);
  }

  @Test
  void emailWithNullByteReturns400ProblemJson() {
    String requestJson =
        """
        {
          "email": "nu\\u0000l@example.com",
          "password": "valid-password-1234",
          "displayName": "Valid Name"
        }
        """;

    client
        .post()
        .uri("/api/v1/auth/signup")
        .contentType(MediaType.APPLICATION_JSON)
        .body(requestJson)
        .exchange()
        .expectStatus()
        .isBadRequest()
        .expectHeader()
        .contentTypeCompatibleWith(MediaType.APPLICATION_PROBLEM_JSON)
        .expectBody()
        .jsonPath("$.errors.length()")
        .isEqualTo(1)
        .jsonPath("$.errors[0].field")
        .isEqualTo("email")
        .jsonPath("$.errors[0].code")
        .isEqualTo("invalid_email");
  }

  @Test
  void textPlainContentTypeReturns415ProblemJson() {
    client
        .post()
        .uri("/api/v1/auth/signup")
        .contentType(MediaType.TEXT_PLAIN)
        .body("plain text")
        .exchange()
        .expectStatus()
        .isEqualTo(HttpStatus.UNSUPPORTED_MEDIA_TYPE)
        .expectHeader()
        .contentTypeCompatibleWith(MediaType.APPLICATION_PROBLEM_JSON)
        .expectBody()
        .jsonPath("$.status")
        .isEqualTo(415);
  }

  @Test
  void getOnSignUpPathReturns405ProblemJson() {
    String token =
        accessTokenIssuer
            .issue(
                new User(
                    new UserId(UUID.randomUUID()),
                    EmailAddress.parse("method-check@example.com"),
                    "Method Check",
                    Instant.now()))
            .value();

    client
        .get()
        .uri("/api/v1/auth/signup")
        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
        .exchange()
        .expectStatus()
        .isEqualTo(HttpStatus.METHOD_NOT_ALLOWED)
        .expectHeader()
        .contentTypeCompatibleWith(MediaType.APPLICATION_PROBLEM_JSON)
        .expectBody()
        .jsonPath("$.status")
        .isEqualTo(405);
  }

  @Test
  void signUpRequestToStringDoesNotExposePassword() {
    String secret = "top-secret-password-42";
    SignUpRequest request = new SignUpRequest("user@example.com", secret, "User");
    assertFalse(request.toString().contains(secret));
  }
}
