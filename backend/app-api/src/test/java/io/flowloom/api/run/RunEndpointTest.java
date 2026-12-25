package io.flowloom.api.run;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import io.flowloom.api.auth.LoginResponse;
import io.flowloom.api.workflow.WorkflowResponse;
import io.flowloom.api.workspace.InvitationResponse;
import io.flowloom.api.workspace.WorkspaceResponse;
import io.flowloom.engine.graph.NodeType;
import io.flowloom.node.NodeContext;
import io.flowloom.node.NodeExecutor;
import io.flowloom.node.NodeResult;
import io.flowloom.nodes.core.CoreNodes;
import io.flowloom.persistence.PostgresTestImages;
import io.flowloom.persistence.run.ClaimedJob;
import io.flowloom.persistence.run.JdbcJobQueue;
import io.flowloom.persistence.run.LoadedJobContext;
import java.time.Duration;
import java.util.Map;
import java.util.Optional;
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
class RunEndpointTest {

  @Container @ServiceConnection
  static final PostgreSQLContainer postgres =
      new PostgreSQLContainer(PostgresTestImages.POSTGRES_IMAGE);

  @LocalServerPort private int port;

  @Autowired private JdbcTemplate jdbcTemplate;
  @Autowired private JdbcJobQueue jobQueue;

  private RestTestClient client;

  @BeforeEach
  void setUp() {
    jdbcTemplate.execute(
        "TRUNCATE TABLE outbox_events, webhook_endpoints, jobs, node_executions, workflow_runs, workflow_versions, workflows, invitations, refresh_tokens, members, workspaces, users");
    client = RestTestClient.bindToServer().baseUrl("http://localhost:" + port).build();
  }

  private void drainQueueWithCoreNodes() {
    Map<NodeType, NodeExecutor> executors = CoreNodes.executors();
    Optional<ClaimedJob> next;
    while ((next = jobQueue.claim("test-worker", Duration.ofSeconds(30))).isPresent()) {
      ClaimedJob job = next.get();
      LoadedJobContext ctx = jobQueue.loadContext(job);
      NodeExecutor executor = executors.get(ctx.node().type());
      NodeResult result =
          executor.execute(new NodeContext(ctx.node(), ctx.input(), job.runId(), job.attempt()));
      switch (result) {
        case NodeResult.Success(String portName, Map<String, Object> output) ->
            jobQueue.completeSuccess(job, portName, output);
        case NodeResult.Failure(String code, String message, boolean retryable) ->
            jobQueue.completeFailure(job, code, message, retryable);
      }
    }
  }

  @Test
  void startRunDrainQueueAndReadFinishedRunAndList() {
    String ownerToken = signUpAndLogin("owner@example.com", "Owner").accessToken();
    UUID wsId = createWorkspace(ownerToken, "Acme", "acme");
    UUID wfId = createWorkflow(ownerToken, wsId, "Branch Flow");

    saveDraft(
        ownerToken,
        wsId,
        wfId,
        "Branch Flow",
        1L,
        """
        {
          "nodes": [
            {"id":"m1","type":"manualTrigger","name":"Start","parameters":{},"position":{"x":0,"y":0}},
            {"id":"s1","type":"set","name":"Tag","parameters":{"values":{"tagged":true}},"position":{"x":100,"y":0}},
            {"id":"if1","type":"if","name":"Check","parameters":{"path":"score","operator":"greaterThan","value":50},"position":{"x":200,"y":0}},
            {"id":"hi","type":"set","name":"High","parameters":{"values":{"bucket":"high"}},"position":{"x":300,"y":-50}},
            {"id":"lo","type":"set","name":"Low","parameters":{"values":{"bucket":"low"}},"position":{"x":300,"y":50}}
          ],
          "edges": [
            {"source":"m1","sourceOutput":"main","target":"s1"},
            {"source":"s1","sourceOutput":"main","target":"if1"},
            {"source":"if1","sourceOutput":"true","target":"hi"},
            {"source":"if1","sourceOutput":"false","target":"lo"}
          ]
        }
        """);

    StartRunResponse started =
        client
            .post()
            .uri("/api/v1/workspaces/" + wsId + "/workflows/" + wfId + "/runs")
            .header(HttpHeaders.AUTHORIZATION, "Bearer " + ownerToken)
            .contentType(MediaType.APPLICATION_JSON)
            .body(
                """
                {"payload":{"score":88}}
                """)
            .exchange()
            .expectStatus()
            .isAccepted()
            .expectHeader()
            .value(
                HttpHeaders.LOCATION,
                loc ->
                    assertTrue(
                        loc != null
                            && loc.startsWith(
                                "/api/v1/workspaces/" + wsId + "/workflows/" + wfId + "/runs/")))
            .expectBody(StartRunResponse.class)
            .returnResult()
            .getResponseBody();

    assertNotNull(started);
    assertEquals("queued", started.status());

    drainQueueWithCoreNodes();

    client
        .get()
        .uri("/api/v1/workspaces/" + wsId + "/workflows/" + wfId + "/runs/" + started.id())
        .header(HttpHeaders.AUTHORIZATION, "Bearer " + ownerToken)
        .exchange()
        .expectStatus()
        .isOk()
        .expectBody()
        .jsonPath("$.status")
        .isEqualTo("succeeded")
        .jsonPath("$.triggerType")
        .isEqualTo("manual")
        .jsonPath("$.nodes.length()")
        .isEqualTo(4)
        .jsonPath("$.nodes[0].nodeId")
        .isEqualTo("m1")
        .jsonPath("$.nodes[3].nodeId")
        .isEqualTo("hi")
        .jsonPath("$.nodes[3].output.bucket")
        .isEqualTo("high");

    client
        .get()
        .uri("/api/v1/workspaces/" + wsId + "/workflows/" + wfId + "/runs")
        .header(HttpHeaders.AUTHORIZATION, "Bearer " + ownerToken)
        .exchange()
        .expectStatus()
        .isOk()
        .expectBody()
        .jsonPath("$.runs.length()")
        .isEqualTo(1)
        .jsonPath("$.runs[0].id")
        .isEqualTo(started.id().toString())
        .jsonPath("$.runs[0].status")
        .isEqualTo("succeeded");
  }

  @Test
  void startRunReturns422ForInvalidWorkflowAndNoManualTriggerAndAllowsHttpRequest() {
    String ownerToken = signUpAndLogin("owner@example.com", "Owner").accessToken();
    UUID wsId = createWorkspace(ownerToken, "Acme", "acme");

    // 1. Empty draft -> invalid_workflow
    UUID emptyWf = createWorkflow(ownerToken, wsId, "Empty");
    client
        .post()
        .uri("/api/v1/workspaces/" + wsId + "/workflows/" + emptyWf + "/runs")
        .header(HttpHeaders.AUTHORIZATION, "Bearer " + ownerToken)
        .contentType(MediaType.APPLICATION_JSON)
        .body("{}")
        .exchange()
        .expectStatus()
        .isEqualTo(422)
        .expectHeader()
        .contentTypeCompatibleWith(MediaType.APPLICATION_PROBLEM_JSON)
        .expectBody()
        .jsonPath("$.code")
        .isEqualTo("invalid_workflow")
        .jsonPath("$.errors[0].code")
        .isEqualTo("EMPTY_GRAPH");

    // 2. Webhook-only trigger -> accepted via startWebhookRun with wrapped {body, query, headers}
    UUID webhookWf = createWorkflow(ownerToken, wsId, "Webhook Only");
    saveDraft(
        ownerToken,
        wsId,
        webhookWf,
        "Webhook Only",
        1L,
        """
        {
          "nodes": [
            {"id":"w1","type":"webhookTrigger","name":"Hook","parameters":{},"position":{"x":0,"y":0}},
            {"id":"s1","type":"set","name":"Tag","parameters":{"values":{"source":"hook"},"keepInput":true},"position":{"x":200,"y":0}}
          ],
          "edges": [
            {"source":"w1","sourceOutput":"main","target":"s1"}
          ]
        }
        """);
    StartRunResponse webhookStarted =
        client
            .post()
            .uri("/api/v1/workspaces/" + wsId + "/workflows/" + webhookWf + "/runs")
            .header(HttpHeaders.AUTHORIZATION, "Bearer " + ownerToken)
            .contentType(MediaType.APPLICATION_JSON)
            .body(
                """
                {"payload":{"amount":250}}
                """)
            .exchange()
            .expectStatus()
            .isAccepted()
            .expectBody(StartRunResponse.class)
            .returnResult()
            .getResponseBody();

    assertNotNull(webhookStarted);
    assertEquals("queued", webhookStarted.status());

    drainQueueWithCoreNodes();

    client
        .get()
        .uri(
            "/api/v1/workspaces/"
                + wsId
                + "/workflows/"
                + webhookWf
                + "/runs/"
                + webhookStarted.id())
        .header(HttpHeaders.AUTHORIZATION, "Bearer " + ownerToken)
        .exchange()
        .expectStatus()
        .isOk()
        .expectBody()
        .jsonPath("$.status")
        .isEqualTo("succeeded")
        .jsonPath("$.triggerType")
        .isEqualTo("webhook")
        .jsonPath("$.nodes[1].output.source")
        .isEqualTo("hook")
        .jsonPath("$.nodes[1].output.body.amount")
        .isEqualTo(250);

    // 3. Contains httpRequest -> supported in Phase 2 Step 4 (202 Accepted)
    UUID httpWf = createWorkflow(ownerToken, wsId, "Http Flow");
    saveDraft(
        ownerToken,
        wsId,
        httpWf,
        "Http Flow",
        1L,
        """
        {
          "nodes": [
            {"id":"m1","type":"manualTrigger","name":"Start","parameters":{},"position":{"x":0,"y":0}},
            {"id":"h1","type":"httpRequest","name":"Call","parameters":{"url":"https://example.com"},"position":{"x":100,"y":0}}
          ],
          "edges": [
            {"source":"m1","sourceOutput":"main","target":"h1"}
          ]
        }
        """);
    client
        .post()
        .uri("/api/v1/workspaces/" + wsId + "/workflows/" + httpWf + "/runs")
        .header(HttpHeaders.AUTHORIZATION, "Bearer " + ownerToken)
        .contentType(MediaType.APPLICATION_JSON)
        .body("{}")
        .exchange()
        .expectStatus()
        .isAccepted()
        .expectBody()
        .jsonPath("$.status")
        .isEqualTo("queued");
  }

  @Test
  void viewerPermissionsNonMemberPayloadLimitAndUnauthenticated() {
    String ownerToken = signUpAndLogin("owner@example.com", "Owner").accessToken();
    String outsiderToken = signUpAndLogin("outsider@example.com", "Outsider").accessToken();
    UUID wsId = createWorkspace(ownerToken, "Acme", "acme");
    UUID wfId = createWorkflow(ownerToken, wsId, "Flow");

    String inviteToken = invite(ownerToken, wsId, "viewer@example.com", "viewer");
    String viewerToken = signUpAndLogin("viewer@example.com", "Viewer").accessToken();
    acceptInvitation(viewerToken, inviteToken);

    // Viewer can GET list, cannot POST start
    client
        .get()
        .uri("/api/v1/workspaces/" + wsId + "/workflows/" + wfId + "/runs")
        .header(HttpHeaders.AUTHORIZATION, "Bearer " + viewerToken)
        .exchange()
        .expectStatus()
        .isOk();

    client
        .post()
        .uri("/api/v1/workspaces/" + wsId + "/workflows/" + wfId + "/runs")
        .header(HttpHeaders.AUTHORIZATION, "Bearer " + viewerToken)
        .contentType(MediaType.APPLICATION_JSON)
        .body("{}")
        .exchange()
        .expectStatus()
        .isForbidden();

    // Non-member -> 404
    client
        .get()
        .uri("/api/v1/workspaces/" + wsId + "/workflows/" + wfId + "/runs")
        .header(HttpHeaders.AUTHORIZATION, "Bearer " + outsiderToken)
        .exchange()
        .expectStatus()
        .isNotFound();

    // Payload > 256 KiB -> 413
    String hugePayload =
        "{\"payload\":{\"data\":\""
            + "a".repeat(RunController.MAX_PAYLOAD_BODY_BYTES + 100)
            + "\"}}";
    client
        .post()
        .uri("/api/v1/workspaces/" + wsId + "/workflows/" + wfId + "/runs")
        .header(HttpHeaders.AUTHORIZATION, "Bearer " + ownerToken)
        .contentType(MediaType.APPLICATION_JSON)
        .body(hugePayload)
        .exchange()
        .expectStatus()
        .isEqualTo(413)
        .expectBody()
        .jsonPath("$.code")
        .isEqualTo("payload_too_large");

    // Unauthenticated -> 401
    client
        .get()
        .uri("/api/v1/workspaces/" + wsId + "/workflows/" + wfId + "/runs")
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
