package io.flowloom.api.workflow;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import io.flowloom.api.auth.LoginResponse;
import io.flowloom.api.workspace.InvitationResponse;
import io.flowloom.api.workspace.WorkspaceResponse;
import io.flowloom.persistence.PostgresTestImages;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.boot.testcontainers.service.connection.ServiceConnection;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.web.servlet.client.RestTestClient;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.postgresql.PostgreSQLContainer;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@Testcontainers
class WorkflowEndpointTest {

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
  void createListGetAndSaveDraftHappyPathReturnsNewRevisionAndValidatorErrors() {
    String ownerToken = signUpAndLogin("owner@example.com", "Owner").accessToken();
    UUID wsId = createWorkspace(ownerToken, "Acme", "acme");

    WorkflowResponse created =
        client
            .post()
            .uri("/api/v1/workspaces/" + wsId + "/workflows")
            .header(HttpHeaders.AUTHORIZATION, "Bearer " + ownerToken)
            .contentType(MediaType.APPLICATION_JSON)
            .body(
                """
                {"name": "  Lead Flow  "}
                """)
            .exchange()
            .expectStatus()
            .isCreated()
            .expectHeader()
            .value(
                HttpHeaders.LOCATION,
                loc ->
                    assertTrue(
                        loc != null
                            && loc.startsWith("/api/v1/workspaces/" + wsId + "/workflows/")))
            .expectBody(WorkflowResponse.class)
            .returnResult()
            .getResponseBody();

    assertNotNull(created);
    assertEquals("Lead Flow", created.name());
    assertEquals(1L, created.revision());
    assertEquals(1, created.errors().size());
    assertEquals("EMPTY_GRAPH", created.errors().getFirst().code());

    client
        .get()
        .uri("/api/v1/workspaces/" + wsId + "/workflows")
        .header(HttpHeaders.AUTHORIZATION, "Bearer " + ownerToken)
        .exchange()
        .expectStatus()
        .isOk()
        .expectBody()
        .jsonPath("$.workflows.length()")
        .isEqualTo(1)
        .jsonPath("$.workflows[0].id")
        .isEqualTo(created.id().toString())
        .jsonPath("$.workflows[0].name")
        .isEqualTo("Lead Flow");

    // Save an invalid draft (missing trigger -> NO_TRIGGER + UNREACHABLE_NODE)
    WorkflowResponse saved =
        client
            .put()
            .uri("/api/v1/workspaces/" + wsId + "/workflows/" + created.id())
            .header(HttpHeaders.AUTHORIZATION, "Bearer " + ownerToken)
            .contentType(MediaType.APPLICATION_JSON)
            .body(
                """
                {
                  "name": "Lead Flow v2",
                  "revision": 1,
                  "graph": {
                    "nodes": [
                      {
                        "id": "n1",
                        "type": "set",
                        "name": "Transform",
                        "parameters": {"k": "v", "nested": [1, true, null]},
                        "position": {"x": 100, "y": 50}
                      }
                    ],
                    "edges": []
                  }
                }
                """)
            .exchange()
            .expectStatus()
            .isOk()
            .expectBody(WorkflowResponse.class)
            .returnResult()
            .getResponseBody();

    assertNotNull(saved);
    assertEquals(2L, saved.revision());
    assertEquals("Lead Flow v2", saved.name());
    assertTrue(saved.errors().stream().anyMatch(e -> "NO_TRIGGER".equals(e.code())));
    assertTrue(saved.errors().stream().anyMatch(e -> "UNREACHABLE_NODE".equals(e.code())));

    // GET reflects saved revision and errors
    client
        .get()
        .uri("/api/v1/workspaces/" + wsId + "/workflows/" + created.id())
        .header(HttpHeaders.AUTHORIZATION, "Bearer " + ownerToken)
        .exchange()
        .expectStatus()
        .isOk()
        .expectBody()
        .jsonPath("$.revision")
        .isEqualTo(2)
        .jsonPath("$.name")
        .isEqualTo("Lead Flow v2")
        .jsonPath("$.graph.nodes[0].id")
        .isEqualTo("n1")
        .jsonPath("$.errors[0].code")
        .isEqualTo("NO_TRIGGER");
  }

  @Test
  void viewerCanReadButCannotCreateOrSave() {
    String ownerToken = signUpAndLogin("owner@example.com", "Owner").accessToken();
    UUID wsId = createWorkspace(ownerToken, "Acme", "acme");
    UUID wfId = createWorkflow(ownerToken, wsId, "Flow 1");

    String inviteToken = invite(ownerToken, wsId, "viewer@example.com", "viewer");
    String viewerToken = signUpAndLogin("viewer@example.com", "Viewer").accessToken();
    acceptInvitation(viewerToken, inviteToken);

    client
        .get()
        .uri("/api/v1/workspaces/" + wsId + "/workflows")
        .header(HttpHeaders.AUTHORIZATION, "Bearer " + viewerToken)
        .exchange()
        .expectStatus()
        .isOk();

    client
        .get()
        .uri("/api/v1/workspaces/" + wsId + "/workflows/" + wfId)
        .header(HttpHeaders.AUTHORIZATION, "Bearer " + viewerToken)
        .exchange()
        .expectStatus()
        .isOk();

    client
        .post()
        .uri("/api/v1/workspaces/" + wsId + "/workflows")
        .header(HttpHeaders.AUTHORIZATION, "Bearer " + viewerToken)
        .contentType(MediaType.APPLICATION_JSON)
        .body(
            """
            {"name": "Blocked"}
            """)
        .exchange()
        .expectStatus()
        .isForbidden()
        .expectHeader()
        .contentTypeCompatibleWith(MediaType.APPLICATION_PROBLEM_JSON)
        .expectBody()
        .jsonPath("$.code")
        .isEqualTo("forbidden");

    client
        .put()
        .uri("/api/v1/workspaces/" + wsId + "/workflows/" + wfId)
        .header(HttpHeaders.AUTHORIZATION, "Bearer " + viewerToken)
        .contentType(MediaType.APPLICATION_JSON)
        .body(
            """
            {"name": "Blocked", "revision": 1, "graph": {"nodes": [], "edges": []}}
            """)
        .exchange()
        .expectStatus()
        .isForbidden()
        .expectHeader()
        .contentTypeCompatibleWith(MediaType.APPLICATION_PROBLEM_JSON)
        .expectBody()
        .jsonPath("$.code")
        .isEqualTo("forbidden");
  }

  @Test
  void nonMemberAndOtherWorkspaceWorkflowAndBadUuidsReturn404() {
    String ownerToken = signUpAndLogin("owner@example.com", "Owner").accessToken();
    String outsiderToken = signUpAndLogin("outsider@example.com", "Outsider").accessToken();
    UUID wsA = createWorkspace(ownerToken, "WS A", "ws-a");
    UUID wsB = createWorkspace(ownerToken, "WS B", "ws-b");
    UUID wfA = createWorkflow(ownerToken, wsA, "Flow A");

    // Non-member
    client
        .get()
        .uri("/api/v1/workspaces/" + wsA + "/workflows")
        .header(HttpHeaders.AUTHORIZATION, "Bearer " + outsiderToken)
        .exchange()
        .expectStatus()
        .isNotFound();

    // Other workspace's workflow id
    client
        .get()
        .uri("/api/v1/workspaces/" + wsB + "/workflows/" + wfA)
        .header(HttpHeaders.AUTHORIZATION, "Bearer " + ownerToken)
        .exchange()
        .expectStatus()
        .isNotFound()
        .expectBody()
        .jsonPath("$.code")
        .isEqualTo("not_found");

    // Bad UUIDs
    client
        .get()
        .uri("/api/v1/workspaces/not-a-uuid/workflows")
        .header(HttpHeaders.AUTHORIZATION, "Bearer " + ownerToken)
        .exchange()
        .expectStatus()
        .isNotFound();

    client
        .get()
        .uri("/api/v1/workspaces/" + wsA + "/workflows/not-a-uuid")
        .header(HttpHeaders.AUTHORIZATION, "Bearer " + ownerToken)
        .exchange()
        .expectStatus()
        .isNotFound()
        .expectBody()
        .jsonPath("$.code")
        .isEqualTo("not_found");
  }

  @Test
  void staleRevisionReturns409WithCurrentRevision() {
    String ownerToken = signUpAndLogin("owner@example.com", "Owner").accessToken();
    UUID wsId = createWorkspace(ownerToken, "Acme", "acme");
    UUID wfId = createWorkflow(ownerToken, wsId, "Flow 1");

    client
        .put()
        .uri("/api/v1/workspaces/" + wsId + "/workflows/" + wfId)
        .header(HttpHeaders.AUTHORIZATION, "Bearer " + ownerToken)
        .contentType(MediaType.APPLICATION_JSON)
        .body(
            """
            {"name": "Rev 2", "revision": 1, "graph": {"nodes": [], "edges": []}}
            """)
        .exchange()
        .expectStatus()
        .isOk();

    client
        .put()
        .uri("/api/v1/workspaces/" + wsId + "/workflows/" + wfId)
        .header(HttpHeaders.AUTHORIZATION, "Bearer " + ownerToken)
        .contentType(MediaType.APPLICATION_JSON)
        .body(
            """
            {"name": "Stale", "revision": 1, "graph": {"nodes": [], "edges": []}}
            """)
        .exchange()
        .expectStatus()
        .isEqualTo(409)
        .expectHeader()
        .contentTypeCompatibleWith(MediaType.APPLICATION_PROBLEM_JSON)
        .expectBody()
        .jsonPath("$.code")
        .isEqualTo("revision_conflict")
        .jsonPath("$.currentRevision")
        .isEqualTo(2);
  }

  @Test
  void invalidGraphJsonReturns400WithExactPaths() {
    String ownerToken = signUpAndLogin("owner@example.com", "Owner").accessToken();
    UUID wsId = createWorkspace(ownerToken, "Acme", "acme");
    UUID wfId = createWorkflow(ownerToken, wsId, "Flow 1");

    client
        .put()
        .uri("/api/v1/workspaces/" + wsId + "/workflows/" + wfId)
        .header(HttpHeaders.AUTHORIZATION, "Bearer " + ownerToken)
        .contentType(MediaType.APPLICATION_JSON)
        .body(
            """
            {
              "name": "Bad Graph",
              "revision": 1,
              "extraTopLevel": true,
              "graph": {
                "nodes": [
                  {
                    "id": "bad id!",
                    "type": "doesNotExist",
                    "name": 42,
                    "parameters": ["not", "an", "object"],
                    "position": {"x": "oops"}
                  }
                ],
                "edges": []
              }
            }
            """)
        .exchange()
        .expectStatus()
        .isBadRequest()
        .expectHeader()
        .contentTypeCompatibleWith(MediaType.APPLICATION_PROBLEM_JSON)
        .expectBody()
        .jsonPath("$.code")
        .isEqualTo("invalid_graph")
        .jsonPath("$.errors[?(@.path == 'extraTopLevel')]")
        .exists()
        .jsonPath("$.errors[?(@.path == 'nodes[0].id')]")
        .exists()
        .jsonPath("$.errors[?(@.path == 'nodes[0].type')]")
        .exists()
        .jsonPath("$.errors[?(@.path == 'nodes[0].name')]")
        .exists()
        .jsonPath("$.errors[?(@.path == 'nodes[0].parameters')]")
        .exists()
        .jsonPath("$.errors[?(@.path == 'nodes[0].position.x')]")
        .exists()
        .jsonPath("$.errors[?(@.path == 'nodes[0].position.y')]")
        .exists();
  }

  @Test
  void payloadOverOneMiBReturns413PayloadTooLarge() {
    String ownerToken = signUpAndLogin("owner@example.com", "Owner").accessToken();
    UUID wsId = createWorkspace(ownerToken, "Acme", "acme");
    UUID wfId = createWorkflow(ownerToken, wsId, "Flow 1");

    String hugePayload =
        "{\"name\":\"Big\",\"revision\":1,\"graph\":{\"nodes\":[],\"edges\":[]},\"pad\":\""
            + "a".repeat(WorkflowController.MAX_DRAFT_BODY_BYTES + 100)
            + "\"}";

    client
        .put()
        .uri("/api/v1/workspaces/" + wsId + "/workflows/" + wfId)
        .header(HttpHeaders.AUTHORIZATION, "Bearer " + ownerToken)
        .contentType(MediaType.APPLICATION_JSON)
        .body(hugePayload)
        .exchange()
        .expectStatus()
        .isEqualTo(413)
        .expectHeader()
        .contentTypeCompatibleWith(MediaType.APPLICATION_PROBLEM_JSON)
        .expectBody()
        .jsonPath("$.code")
        .isEqualTo("payload_too_large");
  }

  @Test
  void unauthenticatedRequestsReturn401() {
    UUID wsId = UUID.randomUUID();
    UUID wfId = UUID.randomUUID();

    client
        .get()
        .uri("/api/v1/workspaces/" + wsId + "/workflows")
        .exchange()
        .expectStatus()
        .isUnauthorized();
    client
        .post()
        .uri("/api/v1/workspaces/" + wsId + "/workflows")
        .contentType(MediaType.APPLICATION_JSON)
        .body("{\"name\":\"X\"}")
        .exchange()
        .expectStatus()
        .isUnauthorized();
    client
        .get()
        .uri("/api/v1/workspaces/" + wsId + "/workflows/" + wfId)
        .exchange()
        .expectStatus()
        .isUnauthorized();
    client
        .put()
        .uri("/api/v1/workspaces/" + wsId + "/workflows/" + wfId)
        .contentType(MediaType.APPLICATION_JSON)
        .body("{}")
        .exchange()
        .expectStatus()
        .isUnauthorized();
  }

  private LoginResponse signUpAndLogin(String email, String displayName) {
    client
        .post()
        .uri("/api/v1/auth/signup")
        .contentType(MediaType.APPLICATION_JSON)
        .body(
            """
            {"email":"%s","password":"correct-horse-battery","displayName":"%s"}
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
                {"email":"%s","password":"correct-horse-battery"}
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

  private UUID createWorkspace(String token, String name, String slug) {
    WorkspaceResponse ws =
        client
            .post()
            .uri("/api/v1/workspaces")
            .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
            .contentType(MediaType.APPLICATION_JSON)
            .body(
                """
                {"name":"%s","slug":"%s"}
                """
                    .formatted(name, slug))
            .exchange()
            .expectStatus()
            .isCreated()
            .expectBody(WorkspaceResponse.class)
            .returnResult()
            .getResponseBody();
    assertNotNull(ws);
    return ws.id();
  }

  private UUID createWorkflow(String token, UUID wsId, String name) {
    WorkflowResponse wf =
        client
            .post()
            .uri("/api/v1/workspaces/" + wsId + "/workflows")
            .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
            .contentType(MediaType.APPLICATION_JSON)
            .body(
                """
                {"name":"%s"}
                """
                    .formatted(name))
            .exchange()
            .expectStatus()
            .isCreated()
            .expectBody(WorkflowResponse.class)
            .returnResult()
            .getResponseBody();
    assertNotNull(wf);
    return wf.id();
  }

  private String invite(String token, UUID wsId, String email, String role) {
    InvitationResponse resp =
        client
            .post()
            .uri("/api/v1/workspaces/" + wsId + "/invitations")
            .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
            .contentType(MediaType.APPLICATION_JSON)
            .body(
                """
                {"email":"%s","role":"%s"}
                """
                    .formatted(email, role))
            .exchange()
            .expectStatus()
            .isCreated()
            .expectBody(InvitationResponse.class)
            .returnResult()
            .getResponseBody();
    assertNotNull(resp);
    return resp.token();
  }

  private void acceptInvitation(String token, String invitationToken) {
    client
        .post()
        .uri("/api/v1/invitations/accept")
        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
        .contentType(MediaType.APPLICATION_JSON)
        .body(
            """
            {"token":"%s"}
            """
                .formatted(invitationToken))
        .exchange()
        .expectStatus()
        .isOk();
  }
}
