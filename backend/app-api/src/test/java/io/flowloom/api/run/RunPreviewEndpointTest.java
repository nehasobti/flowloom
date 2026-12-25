package io.flowloom.api.run;

import static org.junit.jupiter.api.Assertions.assertNotNull;

import io.flowloom.api.auth.LoginResponse;
import io.flowloom.api.workflow.WorkflowResponse;
import io.flowloom.api.workspace.WorkspaceResponse;
import io.flowloom.persistence.PostgresTestImages;
import io.flowloom.persistence.run.ClaimedJob;
import io.flowloom.persistence.run.JdbcJobQueue;
import java.time.Duration;
import java.util.Collections;
import java.util.List;
import java.util.Map;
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
class RunPreviewEndpointTest {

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

  @Test
  void previewsTemplatesTypedValuesErrorsRenamedStepsAndEnforcesAuthAndLimits() {
    String ownerToken = signUpAndLogin("preview-owner@example.com", "Owner").accessToken();
    String outsiderToken = signUpAndLogin("preview-outsider@example.com", "Outsider").accessToken();
    UUID wsId = createWorkspace(ownerToken, "Preview WS", "preview-ws");
    UUID wfId = createManualToSetWorkflow(ownerToken, wsId, "Preview Flow");
    UUID otherWfId = createManualToSetWorkflow(ownerToken, wsId, "Other Flow");

    StartRunResponse started =
        client
            .post()
            .uri("/api/v1/workspaces/" + wsId + "/workflows/" + wfId + "/runs")
            .header(HttpHeaders.AUTHORIZATION, "Bearer " + ownerToken)
            .contentType(MediaType.APPLICATION_JSON)
            .body(Map.of("payload", Map.of("name", "Dana", "amount", 250)))
            .exchange()
            .expectStatus()
            .isAccepted()
            .expectBody(StartRunResponse.class)
            .returnResult()
            .getResponseBody();
    assertNotNull(started);
    UUID runId = started.id();

    // Complete manual trigger (m1) and Set (s1) via JdbcJobQueue
    ClaimedJob m1 = jobQueue.claim("test-worker", Duration.ofSeconds(30)).orElseThrow();
    jobQueue.completeSuccess(m1, "main", Map.of("name", "Dana", "amount", 250));
    ClaimedJob s1 = jobQueue.claim("test-worker", Duration.ofSeconds(30)).orElseThrow();
    jobQueue.completeSuccess(s1, "main", Map.of("name", "Dana", "amount", 250, "tag", "ok"));

    // Rename the trigger in the draft to "Renamed Start" to prove preview uses CURRENT step names
    client
        .put()
        .uri("/api/v1/workspaces/" + wsId + "/workflows/" + wfId)
        .header(HttpHeaders.AUTHORIZATION, "Bearer " + ownerToken)
        .contentType(MediaType.APPLICATION_JSON)
        .body(
            """
            {
              "name": "Preview Flow",
              "revision": 2,
              "graph": {
                "nodes": [
                  {
                    "id": "m1",
                    "type": "manualTrigger",
                    "name": "Renamed Start",
                    "parameters": {},
                    "position": {"x": 0, "y": 0}
                  },
                  {
                    "id": "s1",
                    "type": "set",
                    "name": "Set",
                    "parameters": {"values": {"greeting": "ok"}, "keepInput": true},
                    "position": {"x": 200, "y": 0}
                  }
                ],
                "edges": [
                  {"source": "m1", "sourceOutput": "main", "target": "s1"}
                ]
              }
            }
            """)
        .exchange()
        .expectStatus()
        .isOk();

    String previewUri =
        "/api/v1/workspaces/" + wsId + "/workflows/" + wfId + "/runs/" + runId + "/preview";

    // 1. Happy path: template string, whole-field number, renamed $node, eval error
    client
        .post()
        .uri(previewUri)
        .header(HttpHeaders.AUTHORIZATION, "Bearer " + ownerToken)
        .contentType(MediaType.APPLICATION_JSON)
        .body(
            Map.of(
                "nodeId",
                "s1",
                "texts",
                List.of(
                    "Hi {{ $json.name }}",
                    "{{ $json.amount * 2 }}",
                    "{{ $node[\"Renamed Start\"].json.name }}",
                    "{{ $json.name * 2 }}")))
        .exchange()
        .expectStatus()
        .isOk()
        .expectBody()
        .jsonPath("$.results.length()")
        .isEqualTo(4)
        .jsonPath("$.results[0].ok")
        .isEqualTo(true)
        .jsonPath("$.results[0].value")
        .isEqualTo("Hi Dana")
        .jsonPath("$.results[1].ok")
        .isEqualTo(true)
        .jsonPath("$.results[1].value")
        .isEqualTo(500)
        .jsonPath("$.results[2].ok")
        .isEqualTo(true)
        .jsonPath("$.results[2].value")
        .isEqualTo("Dana")
        .jsonPath("$.results[3].ok")
        .isEqualTo(false)
        .jsonPath("$.results[3].message")
        .value(
            String.class,
            msg -> {
              if (!msg.contains("$json.name") || msg.contains("Dana")) {
                throw new AssertionError("Unexpected preview error message: " + msg);
              }
            });

    // 2. 404 when node did not run in this run
    client
        .post()
        .uri(previewUri)
        .header(HttpHeaders.AUTHORIZATION, "Bearer " + ownerToken)
        .contentType(MediaType.APPLICATION_JSON)
        .body(Map.of("nodeId", "did-not-run", "texts", List.of("{{ $json.name }}")))
        .exchange()
        .expectStatus()
        .isNotFound();

    // 3. 404 when run does not belong to that workflow
    client
        .post()
        .uri(
            "/api/v1/workspaces/"
                + wsId
                + "/workflows/"
                + otherWfId
                + "/runs/"
                + runId
                + "/preview")
        .header(HttpHeaders.AUTHORIZATION, "Bearer " + ownerToken)
        .contentType(MediaType.APPLICATION_JSON)
        .body(Map.of("nodeId", "s1", "texts", List.of("{{ $json.name }}")))
        .exchange()
        .expectStatus()
        .isNotFound();

    // 4. 404 for non-member (matching existing run endpoints)
    client
        .post()
        .uri(previewUri)
        .header(HttpHeaders.AUTHORIZATION, "Bearer " + outsiderToken)
        .contentType(MediaType.APPLICATION_JSON)
        .body(Map.of("nodeId", "s1", "texts", List.of("{{ $json.name }}")))
        .exchange()
        .expectStatus()
        .isNotFound();

    // 5. 401 unauthenticated
    client
        .post()
        .uri(previewUri)
        .contentType(MediaType.APPLICATION_JSON)
        .body(Map.of("nodeId", "s1", "texts", List.of("{{ $json.name }}")))
        .exchange()
        .expectStatus()
        .isUnauthorized();

    // 6. 400 limits: > 20 texts, > 10,000 chars
    client
        .post()
        .uri(previewUri)
        .header(HttpHeaders.AUTHORIZATION, "Bearer " + ownerToken)
        .contentType(MediaType.APPLICATION_JSON)
        .body(Map.of("nodeId", "s1", "texts", Collections.nCopies(21, "ok")))
        .exchange()
        .expectStatus()
        .isBadRequest()
        .expectHeader()
        .contentTypeCompatibleWith(MediaType.APPLICATION_PROBLEM_JSON)
        .expectBody()
        .jsonPath("$.errors[0].code")
        .isEqualTo("too_many_texts");

    client
        .post()
        .uri(previewUri)
        .header(HttpHeaders.AUTHORIZATION, "Bearer " + ownerToken)
        .contentType(MediaType.APPLICATION_JSON)
        .body(Map.of("nodeId", "s1", "texts", List.of("x".repeat(10_001))))
        .exchange()
        .expectStatus()
        .isBadRequest()
        .expectHeader()
        .contentTypeCompatibleWith(MediaType.APPLICATION_PROBLEM_JSON)
        .expectBody()
        .jsonPath("$.errors[0].code")
        .isEqualTo("text_too_long");
  }

  private UUID createManualToSetWorkflow(String token, UUID wsId, String name) {
    WorkflowResponse created =
        client
            .post()
            .uri("/api/v1/workspaces/" + wsId + "/workflows")
            .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
            .contentType(MediaType.APPLICATION_JSON)
            .body(Map.of("name", name))
            .exchange()
            .expectStatus()
            .isCreated()
            .expectBody(WorkflowResponse.class)
            .returnResult()
            .getResponseBody();
    assertNotNull(created);

    client
        .put()
        .uri("/api/v1/workspaces/" + wsId + "/workflows/" + created.id())
        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
        .contentType(MediaType.APPLICATION_JSON)
        .body(
            """
            {
              "name": "%s",
              "revision": 1,
              "graph": {
                "nodes": [
                  {
                    "id": "m1",
                    "type": "manualTrigger",
                    "name": "Start",
                    "parameters": {},
                    "position": {"x": 0, "y": 0}
                  },
                  {
                    "id": "s1",
                    "type": "set",
                    "name": "Set",
                    "parameters": {"values": {"greeting": "ok"}, "keepInput": true},
                    "position": {"x": 200, "y": 0}
                  }
                ],
                "edges": [
                  {"source": "m1", "sourceOutput": "main", "target": "s1"}
                ]
              }
            }
            """
                .formatted(name))
        .exchange()
        .expectStatus()
        .isOk();
    return created.id();
  }

  private LoginResponse signUpAndLogin(String email, String displayName) {
    client
        .post()
        .uri("/api/v1/auth/signup")
        .contentType(MediaType.APPLICATION_JSON)
        .body(
            Map.of(
                "email",
                email,
                "password",
                "correct horse battery staple",
                "displayName",
                displayName))
        .exchange()
        .expectStatus()
        .isCreated();

    LoginResponse login =
        client
            .post()
            .uri("/api/v1/auth/login")
            .contentType(MediaType.APPLICATION_JSON)
            .body(Map.of("email", email, "password", "correct horse battery staple"))
            .exchange()
            .expectStatus()
            .isOk()
            .expectBody(LoginResponse.class)
            .returnResult()
            .getResponseBody();
    assertNotNull(login);
    return login;
  }

  private UUID createWorkspace(String accessToken, String name, String slug) {
    WorkspaceResponse ws =
        client
            .post()
            .uri("/api/v1/workspaces")
            .header(HttpHeaders.AUTHORIZATION, "Bearer " + accessToken)
            .contentType(MediaType.APPLICATION_JSON)
            .body(Map.of("name", name, "slug", slug))
            .exchange()
            .expectStatus()
            .isCreated()
            .expectBody(WorkspaceResponse.class)
            .returnResult()
            .getResponseBody();
    assertNotNull(ws);
    return ws.id();
  }
}
