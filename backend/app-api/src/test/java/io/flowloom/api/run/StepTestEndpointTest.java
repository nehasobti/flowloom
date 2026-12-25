package io.flowloom.api.run;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import io.flowloom.api.auth.LoginResponse;
import io.flowloom.api.workflow.WorkflowResponse;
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
class StepTestEndpointTest {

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

  private void drainQueueWithExpressions() {
    Map<NodeType, NodeExecutor> executors = CoreNodes.executors();
    Optional<ClaimedJob> next;
    while ((next = jobQueue.claim("test-worker", Duration.ofSeconds(30))).isPresent()) {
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
          NodeExecutor executor = executors.get(ctx.node().type());
          NodeResult result =
              executor.execute(
                  new NodeContext(resolvedNode, ctx.input(), job.runId(), job.attempt()));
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
  void testsSingleSetAndBothIfBranchesWithoutPlanningNextNodesAndExcludesFromRunsList() {
    String ownerToken = signUpAndLogin("owner@example.com", "Owner").accessToken();
    UUID wsId = createWorkspace(ownerToken, "Acme", "acme");
    UUID wfId = createWorkflow(ownerToken, wsId, "Branch Flow");

    // Draft has no trigger, a loose broken step, and a Set -> If -> (High, Low) chain.
    saveDraft(
        ownerToken,
        wsId,
        wfId,
        "Branch Flow",
        1L,
        """
        {
          "nodes": [
            {"id":"broken","type":"httpRequest","name":"Broken","parameters":{"method":"GET","url":"not-a-url"},"position":{"x":0,"y":200}},
            {"id":"s1","type":"set","name":"Tag","parameters":{"values":{"greeting":"Hi {{ $json.name }}"}},"position":{"x":100,"y":0}},
            {"id":"if1","type":"if","name":"Check","parameters":{"path":"score","operator":"greaterThan","value":50},"position":{"x":200,"y":0}},
            {"id":"hi","type":"set","name":"High","parameters":{"values":{"bucket":"high"}},"position":{"x":300,"y":-50}},
            {"id":"lo","type":"set","name":"Low","parameters":{"values":{"bucket":"low"}},"position":{"x":300,"y":50}}
          ],
          "edges": [
            {"source":"s1","sourceOutput":"main","target":"if1"},
            {"source":"if1","sourceOutput":"true","target":"hi"},
            {"source":"if1","sourceOutput":"false","target":"lo"}
          ]
        }
        """);

    // 1. Test Set step s1 (other broken step + missing trigger must NOT block it)
    StartRunResponse setTest =
        client
            .post()
            .uri("/api/v1/workspaces/" + wsId + "/workflows/" + wfId + "/steps/s1/test")
            .header(HttpHeaders.AUTHORIZATION, "Bearer " + ownerToken)
            .contentType(MediaType.APPLICATION_JSON)
            .body("{\"input\":{\"name\":\"Ada\"},\"sourceRunId\":null}")
            .exchange()
            .expectStatus()
            .isAccepted()
            .expectHeader()
            .exists(HttpHeaders.LOCATION)
            .expectBody(StartRunResponse.class)
            .returnResult()
            .getResponseBody();
    assertNotNull(setTest);
    assertEquals("queued", setTest.status());

    Integer maxAttempts =
        jdbcTemplate.queryForObject(
            "SELECT max_attempts FROM jobs WHERE run_id = ?", Integer.class, setTest.id());
    assertEquals(1, maxAttempts);

    drainQueueWithExpressions();

    RunDetailResponse setDetail = getRun(ownerToken, wsId, wfId, setTest.id());
    assertEquals("succeeded", setDetail.status());
    assertEquals("step_test", setDetail.triggerType());
    assertEquals(1, setDetail.nodes().size());
    assertEquals("s1", setDetail.nodes().getFirst().nodeId());
    assertEquals("Hi Ada", setDetail.nodes().getFirst().output().get("greeting"));

    // 2. Test If step (true branch) -> only if1 runs, hi does NOT run
    StartRunResponse ifTrueTest =
        startStepTest(ownerToken, wsId, wfId, "if1", "{\"input\":{\"score\":80}}");
    drainQueueWithExpressions();
    RunDetailResponse ifTrueDetail = getRun(ownerToken, wsId, wfId, ifTrueTest.id());
    assertEquals("succeeded", ifTrueDetail.status());
    assertEquals(1, ifTrueDetail.nodes().size());
    assertEquals("true", ifTrueDetail.nodes().getFirst().outputPort());

    // 3. Test If step (false branch) -> only if1 runs, lo does NOT run
    StartRunResponse ifFalseTest =
        startStepTest(ownerToken, wsId, wfId, "if1", "{\"input\":{\"score\":10}}");
    drainQueueWithExpressions();
    RunDetailResponse ifFalseDetail = getRun(ownerToken, wsId, wfId, ifFalseTest.id());
    assertEquals("succeeded", ifFalseDetail.status());
    assertEquals(1, ifFalseDetail.nodes().size());
    assertEquals("false", ifFalseDetail.nodes().getFirst().outputPort());

    // 4. Step tests must NOT appear in GET /runs
    RunListResponse list =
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
    assertNotNull(list);
    assertTrue(list.runs().isEmpty());

    // 5. Testing the broken step itself gives 422 in the same form as a run
    client
        .post()
        .uri("/api/v1/workspaces/" + wsId + "/workflows/" + wfId + "/steps/broken/test")
        .header(HttpHeaders.AUTHORIZATION, "Bearer " + ownerToken)
        .contentType(MediaType.APPLICATION_JSON)
        .body("{\"input\":{}}")
        .exchange()
        .expectStatus()
        .isEqualTo(422)
        .expectBody()
        .jsonPath("$.code")
        .isEqualTo("invalid_workflow")
        .jsonPath("$.errors[0].nodeId")
        .isEqualTo("broken");
  }

  @Test
  void readsEarlierNodeAndTriggerFromSourceRunRespectingRenamesAndHidingLaterSteps() {
    String ownerToken = signUpAndLogin("owner2@example.com", "Owner 2").accessToken();
    UUID wsId = createWorkspace(ownerToken, "Beta", "beta");
    UUID wfId = createWorkflow(ownerToken, wsId, "Chain Flow");
    UUID otherWfId = createWorkflow(ownerToken, wsId, "Other Flow");

    saveDraft(
        ownerToken,
        wsId,
        wfId,
        "Chain Flow",
        1L,
        """
        {
          "nodes": [
            {"id":"m1","type":"manualTrigger","name":"Start","parameters":{},"position":{"x":0,"y":0}},
            {"id":"s1","type":"set","name":"First","parameters":{"values":{"city":"Paris"}},"position":{"x":100,"y":0}},
            {"id":"s2","type":"set","name":"Middle","parameters":{"values":{"out":"{{ $node[\\"First\\"].json.city }}-{{ $trigger.env }}"}},"position":{"x":200,"y":0}},
            {"id":"s3","type":"set","name":"Later","parameters":{"values":{"secret":"later-val"}},"position":{"x":300,"y":0}}
          ],
          "edges": [
            {"source":"m1","sourceOutput":"main","target":"s1"},
            {"source":"s1","sourceOutput":"main","target":"s2"},
            {"source":"s2","sourceOutput":"main","target":"s3"}
          ]
        }
        """);

    // Run full workflow to produce a normal source run
    StartRunResponse normalRun =
        client
            .post()
            .uri("/api/v1/workspaces/" + wsId + "/workflows/" + wfId + "/runs")
            .header(HttpHeaders.AUTHORIZATION, "Bearer " + ownerToken)
            .contentType(MediaType.APPLICATION_JSON)
            .body("{\"payload\":{\"env\":\"prod\"}}")
            .exchange()
            .expectStatus()
            .isAccepted()
            .expectBody(StartRunResponse.class)
            .returnResult()
            .getResponseBody();
    assertNotNull(normalRun);
    drainQueueWithExpressions();

    // Rename s1 from "First" -> "Renamed First" and update s2 to reference the new name
    saveDraft(
        ownerToken,
        wsId,
        wfId,
        "Chain Flow",
        2L,
        """
        {
          "nodes": [
            {"id":"m1","type":"manualTrigger","name":"Start","parameters":{},"position":{"x":0,"y":0}},
            {"id":"s1","type":"set","name":"Renamed First","parameters":{"values":{"city":"Paris"}},"position":{"x":100,"y":0}},
            {"id":"s2","type":"set","name":"Middle","parameters":{"values":{"out":"{{ $node[\\"Renamed First\\"].json.city }}-{{ $trigger.env }}"}},"position":{"x":200,"y":0}},
            {"id":"s3","type":"set","name":"Later","parameters":{"values":{"secret":"later-val"}},"position":{"x":300,"y":0}}
          ],
          "edges": [
            {"source":"m1","sourceOutput":"main","target":"s1"},
            {"source":"s1","sourceOutput":"main","target":"s2"},
            {"source":"s2","sourceOutput":"main","target":"s3"}
          ]
        }
        """);

    // Test s2 with sourceRunId -> gets Renamed First & $trigger from source run
    StartRunResponse testWithSource =
        startStepTest(
            ownerToken,
            wsId,
            wfId,
            "s2",
            "{\"input\":{\"k\":1},\"sourceRunId\":\"" + normalRun.id() + "\"}");
    drainQueueWithExpressions();
    RunDetailResponse detailWithSource = getRun(ownerToken, wsId, wfId, testWithSource.id());
    assertEquals("succeeded", detailWithSource.status());
    assertEquals("Paris-prod", detailWithSource.nodes().getFirst().output().get("out"));
    // Source run data was NOT copied into test run's node_executions
    assertEquals(1, detailWithSource.nodes().size());

    // Using a step test as sourceRunId -> 404
    client
        .post()
        .uri("/api/v1/workspaces/" + wsId + "/workflows/" + wfId + "/steps/s2/test")
        .header(HttpHeaders.AUTHORIZATION, "Bearer " + ownerToken)
        .contentType(MediaType.APPLICATION_JSON)
        .body("{\"input\":{},\"sourceRunId\":\"" + testWithSource.id() + "\"}")
        .exchange()
        .expectStatus()
        .isNotFound();

    // Using a sourceRunId from another workflow -> 404
    saveDraft(
        ownerToken,
        wsId,
        otherWfId,
        "Other Flow",
        1L,
        """
        {
          "nodes": [
            {"id":"x1","type":"set","name":"Step","parameters":{"values":{"a":1}},"position":{"x":0,"y":0}}
          ],
          "edges": []
        }
        """);
    client
        .post()
        .uri("/api/v1/workspaces/" + wsId + "/workflows/" + otherWfId + "/steps/x1/test")
        .header(HttpHeaders.AUTHORIZATION, "Bearer " + ownerToken)
        .contentType(MediaType.APPLICATION_JSON)
        .body("{\"input\":{},\"sourceRunId\":\"" + normalRun.id() + "\"}")
        .exchange()
        .expectStatus()
        .isNotFound();

    // Without sourceRunId: $node and $trigger are empty -> missing property evaluates to null/empty
    StartRunResponse testNoSource =
        startStepTest(ownerToken, wsId, wfId, "s2", "{\"input\":{},\"sourceRunId\":null}");
    drainQueueWithExpressions();
    RunDetailResponse detailNoSource = getRun(ownerToken, wsId, wfId, testNoSource.id());
    assertEquals("failed", detailNoSource.status());
    assertEquals("expression_error", detailNoSource.nodes().getFirst().error().code());

    // Later step s3 is NOT visible when testing s2 (even with sourceRunId):
    // s2 references $node["Later"] via optional chaining so type check allows it? Actually
    // type checker blocks unknown/later step names, so verify at queue level via loadContext:
    StartRunResponse testCheckContext =
        startStepTest(
            ownerToken,
            wsId,
            wfId,
            "s2",
            "{\"input\":{},\"sourceRunId\":\"" + normalRun.id() + "\"}");
    ClaimedJob claimed = jobQueue.claim("ctx-worker", Duration.ofSeconds(30)).orElseThrow();
    LoadedJobContext loaded = jobQueue.loadContext(claimed);
    assertTrue(loaded.nodeOutputs().containsKey("Renamed First"));
    assertTrue(!loaded.nodeOutputs().containsKey("Later"));
    assertTrue(!loaded.nodeOutputs().containsKey("Middle"));
    jobQueue.completeSuccess(claimed, "main", Map.of("ok", true));
    assertEquals("succeeded", getRun(ownerToken, wsId, wfId, testCheckContext.id()).status());
  }

  @Test
  void enforcesAuthPermissionsTriggerAndNotFoundRules() {
    String ownerToken = signUpAndLogin("owner3@example.com", "Owner 3").accessToken();
    String viewerToken = signUpAndLogin("viewer3@example.com", "Viewer 3").accessToken();
    String outsiderToken = signUpAndLogin("outsider3@example.com", "Outsider 3").accessToken();

    UUID wsId = createWorkspace(ownerToken, "Gamma", "gamma");
    UUID otherWsId = createWorkspace(outsiderToken, "Delta", "delta");
    inviteAndAccept(ownerToken, wsId, "viewer3@example.com", "viewer", viewerToken);

    UUID wfId = createWorkflow(ownerToken, wsId, "Auth Flow");
    saveDraft(
        ownerToken,
        wsId,
        wfId,
        "Auth Flow",
        1L,
        """
        {
          "nodes": [
            {"id":"m1","type":"manualTrigger","name":"Start","parameters":{},"position":{"x":0,"y":0}},
            {"id":"s1","type":"set","name":"Step","parameters":{"values":{"a":1}},"position":{"x":100,"y":0}}
          ],
          "edges": [
            {"source":"m1","sourceOutput":"main","target":"s1"}
          ]
        }
        """);

    // No login -> 401
    client
        .post()
        .uri("/api/v1/workspaces/" + wsId + "/workflows/" + wfId + "/steps/s1/test")
        .contentType(MediaType.APPLICATION_JSON)
        .body("{\"input\":{}}")
        .exchange()
        .expectStatus()
        .isUnauthorized();

    // Viewer -> 403
    client
        .post()
        .uri("/api/v1/workspaces/" + wsId + "/workflows/" + wfId + "/steps/s1/test")
        .header(HttpHeaders.AUTHORIZATION, "Bearer " + viewerToken)
        .contentType(MediaType.APPLICATION_JSON)
        .body("{\"input\":{}}")
        .exchange()
        .expectStatus()
        .isForbidden();

    // Another workspace -> 404
    client
        .post()
        .uri("/api/v1/workspaces/" + otherWsId + "/workflows/" + wfId + "/steps/s1/test")
        .header(HttpHeaders.AUTHORIZATION, "Bearer " + outsiderToken)
        .contentType(MediaType.APPLICATION_JSON)
        .body("{\"input\":{}}")
        .exchange()
        .expectStatus()
        .isNotFound();

    // Trigger step -> 422
    client
        .post()
        .uri("/api/v1/workspaces/" + wsId + "/workflows/" + wfId + "/steps/m1/test")
        .header(HttpHeaders.AUTHORIZATION, "Bearer " + ownerToken)
        .contentType(MediaType.APPLICATION_JSON)
        .body("{\"input\":{}}")
        .exchange()
        .expectStatus()
        .isEqualTo(422)
        .expectBody()
        .jsonPath("$.code")
        .isEqualTo("trigger_not_testable");

    // Unknown step -> 404
    client
        .post()
        .uri("/api/v1/workspaces/" + wsId + "/workflows/" + wfId + "/steps/unknown_step/test")
        .header(HttpHeaders.AUTHORIZATION, "Bearer " + ownerToken)
        .contentType(MediaType.APPLICATION_JSON)
        .body("{\"input\":{}}")
        .exchange()
        .expectStatus()
        .isNotFound();
  }

  private StartRunResponse startStepTest(
      String token, UUID wsId, UUID wfId, String nodeId, String jsonBody) {
    StartRunResponse started =
        client
            .post()
            .uri("/api/v1/workspaces/" + wsId + "/workflows/" + wfId + "/steps/" + nodeId + "/test")
            .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
            .contentType(MediaType.APPLICATION_JSON)
            .body(jsonBody)
            .exchange()
            .expectStatus()
            .isAccepted()
            .expectBody(StartRunResponse.class)
            .returnResult()
            .getResponseBody();
    assertNotNull(started);
    return started;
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
        .body(
            """
            {"token":"%s"}
            """
                .formatted(invite.token()))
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
}
