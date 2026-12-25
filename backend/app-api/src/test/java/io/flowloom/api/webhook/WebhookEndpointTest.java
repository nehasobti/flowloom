package io.flowloom.api.webhook;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import io.flowloom.api.auth.LoginResponse;
import io.flowloom.api.workflow.WorkflowResponse;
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
class WebhookEndpointTest {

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
  void createRotateListDeleteAndPublicHookTriggerAndSecurityChecks() {
    String ownerToken = signUpAndLogin("owner@example.com", "Owner").accessToken();
    String outsiderToken = signUpAndLogin("outsider@example.com", "Outsider").accessToken();
    UUID wsId = createWorkspace(ownerToken, "Acme", "acme");
    UUID wfId = createWorkflow(ownerToken, wsId, "Webhook Flow");

    saveDraft(
        ownerToken,
        wsId,
        wfId,
        "Webhook Flow",
        1L,
        """
        {
          "nodes": [
            {"id":"w1","type":"webhookTrigger","name":"Hook","parameters":{},"position":{"x":0,"y":0}},
            {"id":"s1","type":"set","name":"Set","parameters":{"values":{"a":1}},"position":{"x":100,"y":0}}
          ],
          "edges": [
            {"source":"w1","sourceOutput":"main","target":"s1"}
          ]
        }
        """);

    // Non-webhook node -> 422 invalid_node
    client
        .post()
        .uri("/api/v1/workspaces/" + wsId + "/workflows/" + wfId + "/webhooks")
        .header(HttpHeaders.AUTHORIZATION, "Bearer " + ownerToken)
        .contentType(MediaType.APPLICATION_JSON)
        .body("{\"nodeId\":\"s1\"}")
        .exchange()
        .expectStatus()
        .isEqualTo(422)
        .expectBody()
        .jsonPath("$.code")
        .isEqualTo("invalid_node");

    // Non-member -> 404
    client
        .post()
        .uri("/api/v1/workspaces/" + wsId + "/workflows/" + wfId + "/webhooks")
        .header(HttpHeaders.AUTHORIZATION, "Bearer " + outsiderToken)
        .contentType(MediaType.APPLICATION_JSON)
        .body("{\"nodeId\":\"w1\"}")
        .exchange()
        .expectStatus()
        .isNotFound();

    // Viewer -> 403
    String inviteToken = invite(ownerToken, wsId, "viewer@example.com", "viewer");
    String viewerToken = signUpAndLogin("viewer@example.com", "Viewer").accessToken();
    acceptInvitation(viewerToken, inviteToken);
    client
        .post()
        .uri("/api/v1/workspaces/" + wsId + "/workflows/" + wfId + "/webhooks")
        .header(HttpHeaders.AUTHORIZATION, "Bearer " + viewerToken)
        .contentType(MediaType.APPLICATION_JSON)
        .body("{\"nodeId\":\"w1\"}")
        .exchange()
        .expectStatus()
        .isForbidden();

    // Create webhook
    CreatedWebhookResponse first =
        client
            .post()
            .uri("/api/v1/workspaces/" + wsId + "/workflows/" + wfId + "/webhooks")
            .header(HttpHeaders.AUTHORIZATION, "Bearer " + ownerToken)
            .contentType(MediaType.APPLICATION_JSON)
            .body("{\"nodeId\":\"w1\"}")
            .exchange()
            .expectStatus()
            .isCreated()
            .expectBody(CreatedWebhookResponse.class)
            .returnResult()
            .getResponseBody();
    assertNotNull(first);
    assertTrue(first.url().startsWith("/api/v1/hooks/"));

    // List never returns token
    client
        .get()
        .uri("/api/v1/workspaces/" + wsId + "/workflows/" + wfId + "/webhooks")
        .header(HttpHeaders.AUTHORIZATION, "Bearer " + viewerToken)
        .exchange()
        .expectStatus()
        .isOk()
        .expectBody()
        .jsonPath("$.length()")
        .isEqualTo(1)
        .jsonPath("$[0].nodeId")
        .isEqualTo("w1")
        .jsonPath("$[0].url")
        .doesNotExist()
        .jsonPath("$[0].token")
        .doesNotExist();

    // Rotate webhook -> old token returns 404
    CreatedWebhookResponse rotated =
        client
            .post()
            .uri("/api/v1/workspaces/" + wsId + "/workflows/" + wfId + "/webhooks")
            .header(HttpHeaders.AUTHORIZATION, "Bearer " + ownerToken)
            .contentType(MediaType.APPLICATION_JSON)
            .body("{\"nodeId\":\"w1\"}")
            .exchange()
            .expectStatus()
            .isCreated()
            .expectBody(CreatedWebhookResponse.class)
            .returnResult()
            .getResponseBody();
    assertNotNull(rotated);
    assertNotEquals(first.url(), rotated.url());

    client
        .post()
        .uri(first.url())
        .contentType(MediaType.APPLICATION_JSON)
        .body("{\"amount\":10}")
        .exchange()
        .expectStatus()
        .isNotFound();

    // Calling before publishing -> 409 workflow_not_published
    client
        .post()
        .uri(rotated.url())
        .contentType(MediaType.APPLICATION_JSON)
        .body("{\"amount\":10}")
        .exchange()
        .expectStatus()
        .isEqualTo(409)
        .expectBody()
        .jsonPath("$.code")
        .isEqualTo("workflow_not_published");

    // Publish draft (revision 2) so live webhook runs version 1
    client
        .post()
        .uri("/api/v1/workspaces/" + wsId + "/workflows/" + wfId + "/publish")
        .header(HttpHeaders.AUTHORIZATION, "Bearer " + ownerToken)
        .contentType(MediaType.APPLICATION_JSON)
        .body("{\"revision\":2,\"message\":\"Initial live release\"}")
        .exchange()
        .expectStatus()
        .isCreated();

    // Public hook happy path (no JWT; Authorization header MUST NOT be stored!)
    WebhookTriggerResponse triggered =
        client
            .post()
            .uri(rotated.url() + "?src=crm")
            .contentType(MediaType.APPLICATION_JSON)
            .header(HttpHeaders.AUTHORIZATION, "Bearer secret-caller-token")
            .header(HttpHeaders.USER_AGENT, "flowloom-test-agent")
            .body("{\"amount\":250}")
            .exchange()
            .expectStatus()
            .isAccepted()
            .expectBody(WebhookTriggerResponse.class)
            .returnResult()
            .getResponseBody();
    assertNotNull(triggered);
    assertNotNull(triggered.runId());

    String storedPayload =
        jdbcTemplate.queryForObject(
            "SELECT trigger_payload::text FROM workflow_runs WHERE id = ?",
            String.class,
            triggered.runId());
    assertNotNull(storedPayload);
    assertTrue(storedPayload.contains("\"amount\""));
    assertTrue(storedPayload.contains("\"src\""));
    assertTrue(storedPayload.contains("flowloom-test-agent"));
    assertFalse(storedPayload.contains("secret-caller-token"));
    assertFalse(storedPayload.toLowerCase().contains("authorization"));

    // Non-object body -> 400
    client
        .post()
        .uri(rotated.url())
        .contentType(MediaType.APPLICATION_JSON)
        .body("[1, 2, 3]")
        .exchange()
        .expectStatus()
        .isBadRequest();

    // >256 KiB -> 413
    String huge =
        "{\"pad\":\"" + "a".repeat(PublicHookController.MAX_HOOK_BODY_BYTES + 100) + "\"}";
    client
        .post()
        .uri(rotated.url())
        .contentType(MediaType.APPLICATION_JSON)
        .body(huge)
        .exchange()
        .expectStatus()
        .isEqualTo(413);

    // Breaking the draft does NOT affect the live published version -> still 202
    saveDraft(
        ownerToken,
        wsId,
        wfId,
        "Webhook Flow",
        2L,
        """
        {"nodes":[],"edges":[]}
        """);
    client
        .post()
        .uri(rotated.url())
        .contentType(MediaType.APPLICATION_JSON)
        .body("{\"amount\":10}")
        .exchange()
        .expectStatus()
        .isAccepted();

    // Delete webhook -> 204, then token returns 404
    client
        .delete()
        .uri("/api/v1/workspaces/" + wsId + "/workflows/" + wfId + "/webhooks/w1")
        .header(HttpHeaders.AUTHORIZATION, "Bearer " + ownerToken)
        .exchange()
        .expectStatus()
        .isNoContent();

    client
        .post()
        .uri(rotated.url())
        .contentType(MediaType.APPLICATION_JSON)
        .body("{\"amount\":10}")
        .exchange()
        .expectStatus()
        .isNotFound();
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

  private void saveDraft(
      String token, UUID wsId, UUID wfId, String name, long revision, String graphJson) {
    client
        .put()
        .uri("/api/v1/workspaces/" + wsId + "/workflows/" + wfId)
        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
        .contentType(MediaType.APPLICATION_JSON)
        .body(
            """
            {"name":"%s","revision":%d,"graph":%s}
            """
                .formatted(name, revision, graphJson))
        .exchange()
        .expectStatus()
        .isOk();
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
