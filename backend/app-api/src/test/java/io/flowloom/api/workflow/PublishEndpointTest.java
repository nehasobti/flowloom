package io.flowloom.api.workflow;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import io.flowloom.api.auth.LoginResponse;
import io.flowloom.api.run.RunDetailResponse;
import io.flowloom.api.run.RunListResponse;
import io.flowloom.api.run.StartRunResponse;
import io.flowloom.api.webhook.CreatedWebhookResponse;
import io.flowloom.api.webhook.WebhookTriggerResponse;
import io.flowloom.api.workspace.InvitationResponse;
import io.flowloom.api.workspace.WorkspaceResponse;
import io.flowloom.engine.graph.Node;
import io.flowloom.engine.graph.NodeType;
import io.flowloom.expression.EvaluationContext;
import io.flowloom.expression.template.TemplateResolver;
import io.flowloom.node.NodeContext;
import io.flowloom.node.NodeExecutor;
import io.flowloom.node.NodeResult;
import io.flowloom.nodes.core.CoreNodes;
import io.flowloom.persistence.PostgresTestImages;
import io.flowloom.persistence.run.ClaimedJob;
import io.flowloom.persistence.run.JdbcJobQueue;
import io.flowloom.persistence.run.LoadedJobContext;
import java.time.Clock;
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
class PublishEndpointTest {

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

  private void drainQueue() {
    Map<NodeType, NodeExecutor> executors = CoreNodes.executors();
    Optional<ClaimedJob> next;
    while ((next = jobQueue.claim("publish-test-worker", Duration.ofSeconds(30))).isPresent()) {
      ClaimedJob job = next.get();
      LoadedJobContext ctx = jobQueue.loadContext(job);
      EvaluationContext evalCtx =
          TemplateResolver.buildContext(
              ctx.input(),
              ctx.nodeOutputs(),
              ctx.triggerOutput(),
              ctx.runId(),
              ctx.runStartedAt(),
              Clock.systemUTC());
      switch (TemplateResolver.resolveTree(ctx.node().parameters(), evalCtx)) {
        case TemplateResolver.TreeResult.Error(String fieldPath, String message) ->
            jobQueue.completeFailure(job, "expression_error", fieldPath + ": " + message, false);
        case TemplateResolver.TreeResult.Ok(Map<String, Object> resolvedParams) -> {
          Node resolvedNode =
              new Node(
                  ctx.node().id(),
                  ctx.node().type(),
                  ctx.node().name(),
                  resolvedParams,
                  ctx.node().position());
          NodeResult result =
              executors
                  .get(ctx.node().type())
                  .execute(new NodeContext(resolvedNode, ctx.input(), job.runId(), job.attempt()));
          switch (result) {
            case NodeResult.Success(String portName, Map<String, Object> output) ->
                jobQueue.completeSuccess(job, portName, output);
            case NodeResult.Failure(String code, String message, boolean retryable) ->
                jobQueue.completeFailure(job, code, message, retryable);
          }
        }
      }
    }
  }

  @Test
  void publishValidationPermissionsMessageRulesAndUnpublishedTracking() {
    String ownerToken = signUpAndLogin("owner@example.com", "Owner Name").accessToken();
    String viewerToken = signUpAndLogin("viewer@example.com", "Viewer").accessToken();
    String outsiderToken = signUpAndLogin("outsider@example.com", "Outsider").accessToken();

    UUID wsId = createWorkspace(ownerToken, "Acme", "acme");
    UUID otherWsId = createWorkspace(outsiderToken, "Other", "other");
    inviteAndAccept(ownerToken, wsId, "viewer@example.com", "viewer", viewerToken);

    UUID wfId = createWorkflow(ownerToken, wsId, "Publish Flow");

    // Empty workflow (no trigger) -> 422
    client
        .post()
        .uri("/api/v1/workspaces/" + wsId + "/workflows/" + wfId + "/publish")
        .header(HttpHeaders.AUTHORIZATION, "Bearer " + ownerToken)
        .contentType(MediaType.APPLICATION_JSON)
        .body("{\"revision\":1,\"message\":null}")
        .exchange()
        .expectStatus()
        .isEqualTo(422)
        .expectBody()
        .jsonPath("$.code")
        .isEqualTo("invalid_workflow");

    // Draft with problem (bad URL) -> 422
    saveDraft(
        ownerToken,
        wsId,
        wfId,
        "Publish Flow",
        1L,
        """
        {
          "nodes": [
            {"id":"m1","type":"manualTrigger","name":"Start","parameters":{},"position":{"x":0,"y":0}},
            {"id":"h1","type":"httpRequest","name":"Fetch","parameters":{"method":"GET","url":"not-a-url"},"position":{"x":100,"y":0}}
          ],
          "edges": [{"source":"m1","sourceOutput":"main","target":"h1"}]
        }
        """);
    client
        .post()
        .uri("/api/v1/workspaces/" + wsId + "/workflows/" + wfId + "/publish")
        .header(HttpHeaders.AUTHORIZATION, "Bearer " + ownerToken)
        .contentType(MediaType.APPLICATION_JSON)
        .body("{\"revision\":2,\"message\":null}")
        .exchange()
        .expectStatus()
        .isEqualTo(422)
        .expectBody()
        .jsonPath("$.code")
        .isEqualTo("invalid_workflow");

    // Save valid draft (revision 3)
    String v1Graph =
        """
        {
          "nodes": [
            {"id":"m1","type":"manualTrigger","name":"Start","parameters":{},"position":{"x":0,"y":0}},
            {"id":"s1","type":"set","name":"Tag","parameters":{"values":{"label":"v1"}},"position":{"x":100,"y":0}}
          ],
          "edges": [{"source":"m1","sourceOutput":"main","target":"s1"}]
        }
        """;
    saveDraft(ownerToken, wsId, wfId, "Publish Flow", 2L, v1Graph);

    // Auth / permission / workspace isolation checks
    client
        .post()
        .uri("/api/v1/workspaces/" + wsId + "/workflows/" + wfId + "/publish")
        .contentType(MediaType.APPLICATION_JSON)
        .body("{\"revision\":3,\"message\":null}")
        .exchange()
        .expectStatus()
        .isUnauthorized();

    client
        .post()
        .uri("/api/v1/workspaces/" + wsId + "/workflows/" + wfId + "/publish")
        .header(HttpHeaders.AUTHORIZATION, "Bearer " + viewerToken)
        .contentType(MediaType.APPLICATION_JSON)
        .body("{\"revision\":3,\"message\":null}")
        .exchange()
        .expectStatus()
        .isForbidden();

    client
        .post()
        .uri("/api/v1/workspaces/" + otherWsId + "/workflows/" + wfId + "/publish")
        .header(HttpHeaders.AUTHORIZATION, "Bearer " + outsiderToken)
        .contentType(MediaType.APPLICATION_JSON)
        .body("{\"revision\":3,\"message\":null}")
        .exchange()
        .expectStatus()
        .isNotFound();

    // Wrong revision -> 409 revision_conflict with currentRevision
    client
        .post()
        .uri("/api/v1/workspaces/" + wsId + "/workflows/" + wfId + "/publish")
        .header(HttpHeaders.AUTHORIZATION, "Bearer " + ownerToken)
        .contentType(MediaType.APPLICATION_JSON)
        .body("{\"revision\":2,\"message\":null}")
        .exchange()
        .expectStatus()
        .isEqualTo(409)
        .expectBody()
        .jsonPath("$.code")
        .isEqualTo("revision_conflict")
        .jsonPath("$.currentRevision")
        .isEqualTo(3);

    // Message rules: >500 chars or disallowed control char -> 400
    String tooLong = "a".repeat(501);
    client
        .post()
        .uri("/api/v1/workspaces/" + wsId + "/workflows/" + wfId + "/publish")
        .header(HttpHeaders.AUTHORIZATION, "Bearer " + ownerToken)
        .contentType(MediaType.APPLICATION_JSON)
        .body("{\"revision\":3,\"message\":\"" + tooLong + "\"}")
        .exchange()
        .expectStatus()
        .isBadRequest();

    client
        .post()
        .uri("/api/v1/workspaces/" + wsId + "/workflows/" + wfId + "/publish")
        .header(HttpHeaders.AUTHORIZATION, "Bearer " + ownerToken)
        .contentType(MediaType.APPLICATION_JSON)
        .body("{\"revision\":3,\"message\":\"bad\\u0007bell\"}")
        .exchange()
        .expectStatus()
        .isBadRequest();

    // First publish with trimmed multiline message -> 201, version 1
    PublishWorkflowResponse pub1 =
        client
            .post()
            .uri("/api/v1/workspaces/" + wsId + "/workflows/" + wfId + "/publish")
            .header(HttpHeaders.AUTHORIZATION, "Bearer " + ownerToken)
            .contentType(MediaType.APPLICATION_JSON)
            .body("{\"revision\":3,\"message\":\"  Line 1\\nLine 2  \"}")
            .exchange()
            .expectStatus()
            .isCreated()
            .expectBody(PublishWorkflowResponse.class)
            .returnResult()
            .getResponseBody();
    assertNotNull(pub1);
    assertEquals(1, pub1.versionNumber());
    assertEquals("Line 1\nLine 2", pub1.message());
    assertEquals("Owner Name", pub1.publishedBy().displayName());

    // Publishing again with no changes -> 409 nothing_to_publish
    client
        .post()
        .uri("/api/v1/workspaces/" + wsId + "/workflows/" + wfId + "/publish")
        .header(HttpHeaders.AUTHORIZATION, "Bearer " + ownerToken)
        .contentType(MediaType.APPLICATION_JSON)
        .body("{\"revision\":3,\"message\":\"dup\"}")
        .exchange()
        .expectStatus()
        .isEqualTo(409)
        .expectBody()
        .jsonPath("$.code")
        .isEqualTo("nothing_to_publish");

    // GET workflow shows published v1, hasUnpublishedChanges=false, revision unchanged (3)
    WorkflowResponse wfAfter1 = getWorkflow(ownerToken, wsId, wfId);
    assertEquals(3L, wfAfter1.revision());
    assertNotNull(wfAfter1.published());
    assertEquals(1, wfAfter1.published().versionNumber());
    assertFalse(wfAfter1.published().hasUnpublishedChanges());

    // List workflows returns publishedVersionNumber=1
    WorkflowListResponse list =
        client
            .get()
            .uri("/api/v1/workspaces/" + wsId + "/workflows")
            .header(HttpHeaders.AUTHORIZATION, "Bearer " + ownerToken)
            .exchange()
            .expectStatus()
            .isOk()
            .expectBody(WorkflowListResponse.class)
            .returnResult()
            .getResponseBody();
    assertNotNull(list);
    assertEquals(1, list.workflows().getFirst().publishedVersionNumber());

    // Edit draft -> hasUnpublishedChanges=true; undo back to v1Graph -> false
    String v2Graph =
        """
        {
          "nodes": [
            {"id":"m1","type":"manualTrigger","name":"Start","parameters":{},"position":{"x":0,"y":0}},
            {"id":"s1","type":"set","name":"Tag","parameters":{"values":{"label":"v2"}},"position":{"x":100,"y":0}}
          ],
          "edges": [{"source":"m1","sourceOutput":"main","target":"s1"}]
        }
        """;
    WorkflowResponse edited = saveDraft(ownerToken, wsId, wfId, "Publish Flow", 3L, v2Graph);
    assertTrue(edited.published().hasUnpublishedChanges());

    WorkflowResponse undone = saveDraft(ownerToken, wsId, wfId, "Publish Flow", 4L, v1Graph);
    assertFalse(undone.published().hasUnpublishedChanges());

    // Edit again and publish v2 with blank message -> message becomes null
    saveDraft(ownerToken, wsId, wfId, "Publish Flow", 5L, v2Graph);
    PublishWorkflowResponse pub2 =
        client
            .post()
            .uri("/api/v1/workspaces/" + wsId + "/workflows/" + wfId + "/publish")
            .header(HttpHeaders.AUTHORIZATION, "Bearer " + ownerToken)
            .contentType(MediaType.APPLICATION_JSON)
            .body("{\"revision\":6,\"message\":\"   \"}")
            .exchange()
            .expectStatus()
            .isCreated()
            .expectBody(PublishWorkflowResponse.class)
            .returnResult()
            .getResponseBody();
    assertNotNull(pub2);
    assertEquals(2, pub2.versionNumber());
    assertNull(pub2.message());
  }

  @Test
  void liveWebhookUsesPublishedVersionEvenWhenDraftChangesOrBreaksAndTracksVersionNumber() {
    String ownerToken = signUpAndLogin("hookowner@example.com", "Hook Owner").accessToken();
    UUID wsId = createWorkspace(ownerToken, "HookWs", "hookws");
    UUID wfId = createWorkflow(ownerToken, wsId, "Live Hook Flow");

    String v1Graph =
        """
        {
          "nodes": [
            {"id":"w1","type":"webhookTrigger","name":"Hook","parameters":{},"position":{"x":0,"y":0}},
            {"id":"s1","type":"set","name":"Tag","parameters":{"values":{"release":"v1"}},"position":{"x":100,"y":0}}
          ],
          "edges": [{"source":"w1","sourceOutput":"main","target":"s1"}]
        }
        """;
    saveDraft(ownerToken, wsId, wfId, "Live Hook Flow", 1L, v1Graph);

    CreatedWebhookResponse hook =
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
    assertNotNull(hook);

    // 1. Never published -> 409 workflow_not_published
    client
        .post()
        .uri(hook.url())
        .contentType(MediaType.APPLICATION_JSON)
        .body("{\"x\":1}")
        .exchange()
        .expectStatus()
        .isEqualTo(409)
        .expectBody()
        .jsonPath("$.code")
        .isEqualTo("workflow_not_published");

    // 2. Publish v1
    client
        .post()
        .uri("/api/v1/workspaces/" + wsId + "/workflows/" + wfId + "/publish")
        .header(HttpHeaders.AUTHORIZATION, "Bearer " + ownerToken)
        .contentType(MediaType.APPLICATION_JSON)
        .body("{\"revision\":2,\"message\":\"v1\"}")
        .exchange()
        .expectStatus()
        .isCreated();

    // 3. Edit draft to "v2-broken" (invalid HTTP node) WITHOUT publishing
    saveDraft(
        ownerToken,
        wsId,
        wfId,
        "Live Hook Flow",
        2L,
        """
        {
          "nodes": [
            {"id":"w1","type":"webhookTrigger","name":"Hook","parameters":{},"position":{"x":0,"y":0}},
            {"id":"s1","type":"set","name":"Tag","parameters":{"values":{"release":"v2-draft"}},"position":{"x":100,"y":0}},
            {"id":"h1","type":"httpRequest","name":"Bad","parameters":{"method":"GET","url":"bad"},"position":{"x":200,"y":0}}
          ],
          "edges": [{"source":"w1","sourceOutput":"main","target":"s1"}]
        }
        """);

    // 4. Live webhook STILL runs published v1!
    WebhookTriggerResponse live1 =
        client
            .post()
            .uri(hook.url())
            .contentType(MediaType.APPLICATION_JSON)
            .body("{\"x\":1}")
            .exchange()
            .expectStatus()
            .isAccepted()
            .expectBody(WebhookTriggerResponse.class)
            .returnResult()
            .getResponseBody();
    assertNotNull(live1);
    drainQueue();

    RunDetailResponse liveDetail = getRun(ownerToken, wsId, wfId, live1.runId());
    assertEquals("succeeded", liveDetail.status());
    assertEquals(1, liveDetail.versionNumber());
    assertEquals("v1", liveDetail.nodes().get(1).output().get("release"));

    // 5. Step test has versionNumber = null
    StartRunResponse stepTest =
        client
            .post()
            .uri("/api/v1/workspaces/" + wsId + "/workflows/" + wfId + "/steps/s1/test")
            .header(HttpHeaders.AUTHORIZATION, "Bearer " + ownerToken)
            .contentType(MediaType.APPLICATION_JSON)
            .body("{\"input\":{}}")
            .exchange()
            .expectStatus()
            .isAccepted()
            .expectBody(StartRunResponse.class)
            .returnResult()
            .getResponseBody();
    assertNotNull(stepTest);
    assertNull(getRun(ownerToken, wsId, wfId, stepTest.id()).versionNumber());

    // 6. Publish a v2 WITHOUT webhook node w1 (replaced by manualTrigger) -> live hook gets 409
    saveDraft(
        ownerToken,
        wsId,
        wfId,
        "Live Hook Flow",
        3L,
        """
        {
          "nodes": [
            {"id":"m1","type":"manualTrigger","name":"Start","parameters":{},"position":{"x":0,"y":0}},
            {"id":"s1","type":"set","name":"Tag","parameters":{"values":{"release":"v2"}},"position":{"x":100,"y":0}}
          ],
          "edges": [{"source":"m1","sourceOutput":"main","target":"s1"}]
        }
        """);
    client
        .post()
        .uri("/api/v1/workspaces/" + wsId + "/workflows/" + wfId + "/publish")
        .header(HttpHeaders.AUTHORIZATION, "Bearer " + ownerToken)
        .contentType(MediaType.APPLICATION_JSON)
        .body("{\"revision\":4,\"message\":\"manual only\"}")
        .exchange()
        .expectStatus()
        .isCreated();

    client
        .post()
        .uri(hook.url())
        .contentType(MediaType.APPLICATION_JSON)
        .body("{\"x\":2}")
        .exchange()
        .expectStatus()
        .isEqualTo(409)
        .expectBody()
        .jsonPath("$.code")
        .isEqualTo("workflow_not_published")
        .jsonPath("$.title")
        .isEqualTo("Webhook step is not in the published version");

    // 7. Manual run has versionNumber = null; GET /runs shows versionNumber=1 for live run and null
    // for manual run
    StartRunResponse manualRun =
        client
            .post()
            .uri("/api/v1/workspaces/" + wsId + "/workflows/" + wfId + "/runs")
            .header(HttpHeaders.AUTHORIZATION, "Bearer " + ownerToken)
            .contentType(MediaType.APPLICATION_JSON)
            .body("{\"payload\":{}}")
            .exchange()
            .expectStatus()
            .isAccepted()
            .expectBody(StartRunResponse.class)
            .returnResult()
            .getResponseBody();
    assertNotNull(manualRun);
    assertNull(getRun(ownerToken, wsId, wfId, manualRun.id()).versionNumber());

    RunListResponse runs =
        client
            .get()
            .uri("/api/v1/workspaces/" + wsId + "/workflows/" + wfId + "/runs")
            .header(HttpHeaders.AUTHORIZATION, "Bearer " + ownerToken)
            .exchange()
            .expectStatus()
            .isOk()
            .expectBody(RunListResponse.class)
            .returnResult()
            .getResponseBody();
    assertNotNull(runs);
    assertEquals(2, runs.runs().size());
    assertNull(
        runs.runs().stream()
            .filter(r -> r.id().equals(manualRun.id()))
            .findFirst()
            .orElseThrow()
            .versionNumber());
    assertEquals(
        1,
        runs.runs().stream()
            .filter(r -> r.id().equals(live1.runId()))
            .findFirst()
            .orElseThrow()
            .versionNumber());
  }

  private WorkflowResponse getWorkflow(String token, UUID wsId, UUID wfId) {
    WorkflowResponse wf =
        client
            .get()
            .uri("/api/v1/workspaces/" + wsId + "/workflows/" + wfId)
            .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
            .exchange()
            .expectStatus()
            .isOk()
            .expectBody(WorkflowResponse.class)
            .returnResult()
            .getResponseBody();
    assertNotNull(wf);
    return wf;
  }

  private RunDetailResponse getRun(String token, UUID wsId, UUID wfId, UUID runId) {
    RunDetailResponse detail =
        client
            .get()
            .uri("/api/v1/workspaces/" + wsId + "/workflows/" + wfId + "/runs/" + runId)
            .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
            .exchange()
            .expectStatus()
            .isOk()
            .expectBody(RunDetailResponse.class)
            .returnResult()
            .getResponseBody();
    assertNotNull(detail);
    return detail;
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

  private void inviteAndAccept(
      String ownerToken, UUID wsId, String email, String role, String inviteeToken) {
    InvitationResponse invite =
        client
            .post()
            .uri("/api/v1/workspaces/" + wsId + "/invitations")
            .header(HttpHeaders.AUTHORIZATION, "Bearer " + ownerToken)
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
    assertNotNull(invite);
    client
        .post()
        .uri("/api/v1/invitations/accept")
        .header(HttpHeaders.AUTHORIZATION, "Bearer " + inviteeToken)
        .contentType(MediaType.APPLICATION_JSON)
        .body("{\"token\":\"" + invite.token() + "\"}")
        .exchange()
        .expectStatus()
        .isOk();
  }

  private UUID createWorkflow(String token, UUID wsId, String name) {
    WorkflowResponse wf =
        client
            .post()
            .uri("/api/v1/workspaces/" + wsId + "/workflows")
            .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
            .contentType(MediaType.APPLICATION_JSON)
            .body("{\"name\":\"" + name + "\"}")
            .exchange()
            .expectStatus()
            .isCreated()
            .expectBody(WorkflowResponse.class)
            .returnResult()
            .getResponseBody();
    assertNotNull(wf);
    return wf.id();
  }

  private WorkflowResponse saveDraft(
      String token, UUID wsId, UUID wfId, String name, long revision, String graphJson) {
    WorkflowResponse resp =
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
            .isOk()
            .expectBody(WorkflowResponse.class)
            .returnResult()
            .getResponseBody();
    assertNotNull(resp);
    return resp;
  }
}
