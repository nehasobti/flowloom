package io.flowloom.api.workspace;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;

import io.flowloom.api.auth.LoginResponse;
import io.flowloom.api.auth.SignUpResponse;
import io.flowloom.persistence.PostgresTestImages;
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
class WorkspaceEndpointTest {

  @Container @ServiceConnection
  static final PostgreSQLContainer postgres =
      new PostgreSQLContainer(PostgresTestImages.POSTGRES_IMAGE);

  @LocalServerPort private int port;

  @Autowired private JdbcTemplate jdbcTemplate;

  private RestTestClient client;

  @BeforeEach
  void setUp() {
    jdbcTemplate.execute(
        "TRUNCATE TABLE outbox_events, webhook_endpoints, jobs, node_executions, workflow_runs, workflow_versions, workflows, invitations, refresh_tokens, members, workspaces, users");
    client = RestTestClient.bindToServer().baseUrl("http://localhost:" + port).build();
  }

  @Test
  void createListAndGetAsOwnerWithNormalizedSlug() {
    String token = signUpAndLogin("alice@example.com", "Alice").accessToken();

    WorkspaceResponse created =
        client
            .post()
            .uri("/api/v1/workspaces")
            .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
            .contentType(MediaType.APPLICATION_JSON)
            .body(
                """
                {
                  "name": "  Acme Ops  ",
                  "slug": "  Acme-Ops "
                }
                """)
            .exchange()
            .expectStatus()
            .isCreated()
            .expectHeader()
            .value(
                HttpHeaders.LOCATION,
                location -> {
                  assertNotNull(location);
                  assertEquals(true, location.startsWith("/api/v1/workspaces/"));
                })
            .expectBody(WorkspaceResponse.class)
            .returnResult()
            .getResponseBody();

    assertNotNull(created);
    assertEquals("Acme Ops", created.name());
    assertEquals("acme-ops", created.slug());
    assertEquals("owner", created.role());
    assertNotNull(created.createdAt());

    client
        .get()
        .uri("/api/v1/workspaces")
        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
        .exchange()
        .expectStatus()
        .isOk()
        .expectBody()
        .jsonPath("$.items.length()")
        .isEqualTo(1)
        .jsonPath("$.items[0].id")
        .isEqualTo(created.id().toString())
        .jsonPath("$.items[0].slug")
        .isEqualTo("acme-ops")
        .jsonPath("$.items[0].role")
        .isEqualTo("owner");

    client
        .get()
        .uri("/api/v1/workspaces/" + created.id())
        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
        .exchange()
        .expectStatus()
        .isOk()
        .expectBody()
        .jsonPath("$.id")
        .isEqualTo(created.id().toString())
        .jsonPath("$.name")
        .isEqualTo("Acme Ops")
        .jsonPath("$.slug")
        .isEqualTo("acme-ops")
        .jsonPath("$.role")
        .isEqualTo("owner");
  }

  @Test
  void duplicateSlugReturns409ForSameUserAndDifferentUser() {
    String aliceToken = signUpAndLogin("alice@example.com", "Alice").accessToken();
    String bobToken = signUpAndLogin("bob@example.com", "Bob").accessToken();

    String body =
        """
        {
          "name": "Acme",
          "slug": "acme"
        }
        """;

    client
        .post()
        .uri("/api/v1/workspaces")
        .header(HttpHeaders.AUTHORIZATION, "Bearer " + aliceToken)
        .contentType(MediaType.APPLICATION_JSON)
        .body(body)
        .exchange()
        .expectStatus()
        .isCreated();

    for (String token : new String[] {aliceToken, bobToken}) {
      client
          .post()
          .uri("/api/v1/workspaces")
          .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
          .contentType(MediaType.APPLICATION_JSON)
          .body(body)
          .exchange()
          .expectStatus()
          .isEqualTo(HttpStatus.CONFLICT)
          .expectHeader()
          .contentTypeCompatibleWith(MediaType.APPLICATION_PROBLEM_JSON)
          .expectBody()
          .jsonPath("$.title")
          .isEqualTo("Slug already taken");
    }
  }

  @Test
  void nonMemberGets404AndDoesNotSeeWorkspaceInList() {
    String aliceToken = signUpAndLogin("alice@example.com", "Alice").accessToken();
    String bobToken = signUpAndLogin("bob@example.com", "Bob").accessToken();

    WorkspaceResponse aliceWorkspace =
        client
            .post()
            .uri("/api/v1/workspaces")
            .header(HttpHeaders.AUTHORIZATION, "Bearer " + aliceToken)
            .contentType(MediaType.APPLICATION_JSON)
            .body("{\"name\":\"Alice Secret\",\"slug\":\"alice-secret\"}")
            .exchange()
            .expectStatus()
            .isCreated()
            .expectBody(WorkspaceResponse.class)
            .returnResult()
            .getResponseBody();
    assertNotNull(aliceWorkspace);

    client
        .get()
        .uri("/api/v1/workspaces/" + aliceWorkspace.id())
        .header(HttpHeaders.AUTHORIZATION, "Bearer " + bobToken)
        .exchange()
        .expectStatus()
        .isNotFound()
        .expectHeader()
        .contentTypeCompatibleWith(MediaType.APPLICATION_PROBLEM_JSON)
        .expectBody()
        .jsonPath("$.title")
        .isEqualTo("Workspace not found");

    client
        .get()
        .uri("/api/v1/workspaces")
        .header(HttpHeaders.AUTHORIZATION, "Bearer " + bobToken)
        .exchange()
        .expectStatus()
        .isOk()
        .expectBody()
        .jsonPath("$.items.length()")
        .isEqualTo(0);
  }

  @Test
  void getWithRandomUuidAndInvalidUuidReturn404ProblemJson() {
    String token = signUpAndLogin("alice@example.com", "Alice").accessToken();

    for (String id : new String[] {UUID.randomUUID().toString(), "not-a-uuid"}) {
      client
          .get()
          .uri("/api/v1/workspaces/" + id)
          .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
          .exchange()
          .expectStatus()
          .isNotFound()
          .expectHeader()
          .contentTypeCompatibleWith(MediaType.APPLICATION_PROBLEM_JSON)
          .expectBody()
          .jsonPath("$.title")
          .isEqualTo("Workspace not found");
    }
  }

  @Test
  void unauthenticatedRequestsReturn401OnAllWorkspaceEndpoints() {
    client
        .post()
        .uri("/api/v1/workspaces")
        .contentType(MediaType.APPLICATION_JSON)
        .body("{\"name\":\"Acme\",\"slug\":\"acme\"}")
        .exchange()
        .expectStatus()
        .isUnauthorized();

    client.get().uri("/api/v1/workspaces").exchange().expectStatus().isUnauthorized();

    client
        .get()
        .uri("/api/v1/workspaces/" + UUID.randomUUID())
        .exchange()
        .expectStatus()
        .isUnauthorized();
  }

  @Test
  void invalidNameAndSlugReturn400WithBothErrors() {
    String token = signUpAndLogin("alice@example.com", "Alice").accessToken();

    client
        .post()
        .uri("/api/v1/workspaces")
        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
        .contentType(MediaType.APPLICATION_JSON)
        .body("{\"name\":\"   \",\"slug\":\"Bad_Slug\"}")
        .exchange()
        .expectStatus()
        .isBadRequest()
        .expectHeader()
        .contentTypeCompatibleWith(MediaType.APPLICATION_PROBLEM_JSON)
        .expectBody()
        .jsonPath("$.title")
        .isEqualTo("Validation failed")
        .jsonPath("$.errors.length()")
        .isEqualTo(2)
        .jsonPath("$.errors[0].field")
        .isEqualTo("name")
        .jsonPath("$.errors[0].code")
        .isEqualTo("invalid_name")
        .jsonPath("$.errors[1].field")
        .isEqualTo("slug")
        .jsonPath("$.errors[1].code")
        .isEqualTo("invalid_slug");
  }

  @Test
  void deletedUserCreatingWorkspaceReturns401AndWritesNoWorkspaceRow() {
    SignUpResponse user = signUp("deleted@example.com", "Deleted User");
    LoginResponse login = login("deleted@example.com");

    jdbcTemplate.update("DELETE FROM users WHERE id = ?", user.id());

    client
        .post()
        .uri("/api/v1/workspaces")
        .header(HttpHeaders.AUTHORIZATION, "Bearer " + login.accessToken())
        .contentType(MediaType.APPLICATION_JSON)
        .body("{\"name\":\"Ghost WS\",\"slug\":\"ghost-ws\"}")
        .exchange()
        .expectStatus()
        .isUnauthorized()
        .expectHeader()
        .valueEquals(HttpHeaders.WWW_AUTHENTICATE, "Bearer")
        .expectHeader()
        .contentTypeCompatibleWith(MediaType.APPLICATION_PROBLEM_JSON);

    Integer workspaceCount =
        jdbcTemplate.queryForObject("SELECT COUNT(*) FROM workspaces", Integer.class);
    assertEquals(0, workspaceCount);
  }

  private SignUpResponse signUp(String email, String displayName) {
    SignUpResponse response =
        client
            .post()
            .uri("/api/v1/auth/signup")
            .contentType(MediaType.APPLICATION_JSON)
            .body(
                """
                {
                  "email": "%s",
                  "password": "correct-horse-battery",
                  "displayName": "%s"
                }
                """
                    .formatted(email, displayName))
            .exchange()
            .expectStatus()
            .isCreated()
            .expectBody(SignUpResponse.class)
            .returnResult()
            .getResponseBody();
    assertNotNull(response);
    return response;
  }

  private LoginResponse login(String email) {
    LoginResponse response =
        client
            .post()
            .uri("/api/v1/auth/login")
            .contentType(MediaType.APPLICATION_JSON)
            .body(
                """
                {
                  "email": "%s",
                  "password": "correct-horse-battery"
                }
                """
                    .formatted(email))
            .exchange()
            .expectStatus()
            .isOk()
            .expectBody(LoginResponse.class)
            .returnResult()
            .getResponseBody();
    assertNotNull(response);
    return response;
  }

  private LoginResponse signUpAndLogin(String email, String displayName) {
    signUp(email, displayName);
    return login(email);
  }
}
