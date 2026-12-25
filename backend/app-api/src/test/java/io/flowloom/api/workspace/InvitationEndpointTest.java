package io.flowloom.api.workspace;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;

import io.flowloom.api.auth.LoginResponse;
import io.flowloom.persistence.PostgresTestImages;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.List;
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
class InvitationEndpointTest {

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
  void endToEndInviteAcceptAndAccessWorkspace() {
    String tokenA = signUpAndLogin("a@example.com", "User A").accessToken();
    WorkspaceResponse workspace = createWorkspace(tokenA, "Acme Ops", "acme-ops");

    InvitationResponse invitation =
        client
            .post()
            .uri("/api/v1/workspaces/" + workspace.id() + "/invitations")
            .header(HttpHeaders.AUTHORIZATION, "Bearer " + tokenA)
            .contentType(MediaType.APPLICATION_JSON)
            .body("{\"email\":\"B@example.com\",\"role\":\"editor\"}")
            .exchange()
            .expectStatus()
            .isCreated()
            .expectHeader()
            .doesNotExist(HttpHeaders.LOCATION)
            .expectBody(InvitationResponse.class)
            .returnResult()
            .getResponseBody();

    assertNotNull(invitation);
    assertEquals("b@example.com", invitation.email());
    assertEquals("editor", invitation.role());
    assertEquals(43, invitation.token().length());
    assertFalse(invitation.toString().contains(invitation.token()));

    List<byte[]> storedHashes =
        jdbcTemplate.queryForList("SELECT token_hash FROM invitations", byte[].class);
    assertEquals(1, storedHashes.size());
    assertFalse(
        Arrays.equals(
            storedHashes.getFirst(), invitation.token().getBytes(StandardCharsets.UTF_8)));

    // C (different email) cannot accept A's invitation for B
    String tokenC = signUpAndLogin("c@example.com", "User C").accessToken();
    client
        .post()
        .uri("/api/v1/invitations/accept")
        .header(HttpHeaders.AUTHORIZATION, "Bearer " + tokenC)
        .contentType(MediaType.APPLICATION_JSON)
        .body("{\"token\":\"%s\"}".formatted(invitation.token()))
        .exchange()
        .expectStatus()
        .isForbidden()
        .expectHeader()
        .contentTypeCompatibleWith(MediaType.APPLICATION_PROBLEM_JSON)
        .expectBody()
        .jsonPath("$.title")
        .isEqualTo("Invitation is for a different email address");

    // B signs up with the invited email and accepts
    String tokenB = signUpAndLogin("b@example.com", "User B").accessToken();
    client
        .post()
        .uri("/api/v1/invitations/accept")
        .header(HttpHeaders.AUTHORIZATION, "Bearer " + tokenB)
        .contentType(MediaType.APPLICATION_JSON)
        .body("{\"token\":\"%s\"}".formatted(invitation.token()))
        .exchange()
        .expectStatus()
        .isOk()
        .expectBody()
        .jsonPath("$.id")
        .isEqualTo(workspace.id().toString())
        .jsonPath("$.name")
        .isEqualTo("Acme Ops")
        .jsonPath("$.slug")
        .isEqualTo("acme-ops")
        .jsonPath("$.role")
        .isEqualTo("editor");

    // B sees the workspace in list and can GET it by id
    client
        .get()
        .uri("/api/v1/workspaces")
        .header(HttpHeaders.AUTHORIZATION, "Bearer " + tokenB)
        .exchange()
        .expectStatus()
        .isOk()
        .expectBody()
        .jsonPath("$.items.length()")
        .isEqualTo(1)
        .jsonPath("$.items[0].id")
        .isEqualTo(workspace.id().toString())
        .jsonPath("$.items[0].role")
        .isEqualTo("editor");

    client
        .get()
        .uri("/api/v1/workspaces/" + workspace.id())
        .header(HttpHeaders.AUTHORIZATION, "Bearer " + tokenB)
        .exchange()
        .expectStatus()
        .isOk()
        .expectBody()
        .jsonPath("$.role")
        .isEqualTo("editor");

    // Using the same invitation token again fails with 400
    client
        .post()
        .uri("/api/v1/invitations/accept")
        .header(HttpHeaders.AUTHORIZATION, "Bearer " + tokenB)
        .contentType(MediaType.APPLICATION_JSON)
        .body("{\"token\":\"%s\"}".formatted(invitation.token()))
        .exchange()
        .expectStatus()
        .isBadRequest()
        .expectHeader()
        .contentTypeCompatibleWith(MediaType.APPLICATION_PROBLEM_JSON)
        .expectBody()
        .jsonPath("$.title")
        .isEqualTo("Invalid invitation");

    // B (editor) cannot invite others
    client
        .post()
        .uri("/api/v1/workspaces/" + workspace.id() + "/invitations")
        .header(HttpHeaders.AUTHORIZATION, "Bearer " + tokenB)
        .contentType(MediaType.APPLICATION_JSON)
        .body("{\"email\":\"d@example.com\",\"role\":\"viewer\"}")
        .exchange()
        .expectStatus()
        .isForbidden()
        .expectHeader()
        .contentTypeCompatibleWith(MediaType.APPLICATION_PROBLEM_JSON)
        .expectBody()
        .jsonPath("$.title")
        .isEqualTo("Forbidden");

    // Inviting B again after B joined returns 409
    client
        .post()
        .uri("/api/v1/workspaces/" + workspace.id() + "/invitations")
        .header(HttpHeaders.AUTHORIZATION, "Bearer " + tokenA)
        .contentType(MediaType.APPLICATION_JSON)
        .body("{\"email\":\"b@example.com\",\"role\":\"admin\"}")
        .exchange()
        .expectStatus()
        .isEqualTo(HttpStatus.CONFLICT)
        .expectHeader()
        .contentTypeCompatibleWith(MediaType.APPLICATION_PROBLEM_JSON)
        .expectBody()
        .jsonPath("$.title")
        .isEqualTo("Already a member");
  }

  @Test
  void nonMemberAndBadWorkspaceIdReturn404AndOwnerRoleReturns400() {
    String tokenA = signUpAndLogin("a@example.com", "User A").accessToken();
    String tokenOutsider = signUpAndLogin("outsider@example.com", "Outsider").accessToken();
    WorkspaceResponse workspace = createWorkspace(tokenA, "Acme", "acme");

    client
        .post()
        .uri("/api/v1/workspaces/" + workspace.id() + "/invitations")
        .header(HttpHeaders.AUTHORIZATION, "Bearer " + tokenOutsider)
        .contentType(MediaType.APPLICATION_JSON)
        .body("{\"email\":\"someone@example.com\",\"role\":\"viewer\"}")
        .exchange()
        .expectStatus()
        .isNotFound()
        .expectHeader()
        .contentTypeCompatibleWith(MediaType.APPLICATION_PROBLEM_JSON)
        .expectBody()
        .jsonPath("$.title")
        .isEqualTo("Workspace not found");

    client
        .post()
        .uri("/api/v1/workspaces/not-a-uuid/invitations")
        .header(HttpHeaders.AUTHORIZATION, "Bearer " + tokenA)
        .contentType(MediaType.APPLICATION_JSON)
        .body("{\"email\":\"someone@example.com\",\"role\":\"viewer\"}")
        .exchange()
        .expectStatus()
        .isNotFound();

    client
        .post()
        .uri("/api/v1/workspaces/" + workspace.id() + "/invitations")
        .header(HttpHeaders.AUTHORIZATION, "Bearer " + tokenA)
        .contentType(MediaType.APPLICATION_JSON)
        .body("{\"email\":\"someone@example.com\",\"role\":\"owner\"}")
        .exchange()
        .expectStatus()
        .isBadRequest()
        .expectHeader()
        .contentTypeCompatibleWith(MediaType.APPLICATION_PROBLEM_JSON)
        .expectBody()
        .jsonPath("$.errors[0].field")
        .isEqualTo("role")
        .jsonPath("$.errors[0].code")
        .isEqualTo("invalid_role");
  }

  @Test
  void unauthenticatedRequestsReturn401OnBothEndpointsAndRequestRedactsToken() {
    client
        .post()
        .uri("/api/v1/workspaces/" + UUID.randomUUID() + "/invitations")
        .contentType(MediaType.APPLICATION_JSON)
        .body("{\"email\":\"x@example.com\",\"role\":\"viewer\"}")
        .exchange()
        .expectStatus()
        .isUnauthorized();

    client
        .post()
        .uri("/api/v1/invitations/accept")
        .contentType(MediaType.APPLICATION_JSON)
        .body("{\"token\":\"AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA\"}")
        .exchange()
        .expectStatus()
        .isUnauthorized();

    String secretToken = "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";
    assertFalse(new AcceptInvitationRequest(secretToken).toString().contains(secretToken));
  }

  private LoginResponse signUpAndLogin(String email, String displayName) {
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
        .isCreated();

    LoginResponse login =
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
    assertNotNull(login);
    return login;
  }

  private WorkspaceResponse createWorkspace(String token, String name, String slug) {
    WorkspaceResponse response =
        client
            .post()
            .uri("/api/v1/workspaces")
            .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
            .contentType(MediaType.APPLICATION_JSON)
            .body("{\"name\":\"%s\",\"slug\":\"%s\"}".formatted(name, slug))
            .exchange()
            .expectStatus()
            .isCreated()
            .expectBody(WorkspaceResponse.class)
            .returnResult()
            .getResponseBody();
    assertNotNull(response);
    return response;
  }
}
